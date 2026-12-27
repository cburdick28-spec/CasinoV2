import type { Card } from "../types";
import { SUITS, RANKS, handValueBlackjack, isBlackjack } from "../cards";

/**
 * The shared blackjack table. One dealer and one shoe for everybody sitting down; each player bets and plays their own
 * hand against the dealer, turn by turn, left to right.
 *
 * This file is pure: it takes the table state and the time and returns the new state plus the money that has to move.
 * It never touches the database, and the clock is always passed in, so a serverless function can run it from any request
 * (there is no background timer: whoever polls next after a deadline moves the table on). Every rule lives here and is
 * covered by bjTable.check.mts.
 *
 * Simplified rules on purpose: hit, stand and double on two cards. No split, insurance or surrender at the shared table.
 * Blackjack pays 3:2, the dealer stands on all 17s, and the dealer peeks for blackjack before anyone plays.
 */

export const SEATS = 5;
export const BET_MS = 12_000;
export const TURN_MS = 15_000;
export const SETTLE_MS = 6_500;
/** A player who stops polling for this long is stood up. */
export const STALE_MS = 20_000;
/** Skipping this many rounds in a row (idle, or timing out) also stands you up. */
export const MAX_MISSED = 2;
const DECKS = 4;

export type Phase = "betting" | "playing" | "settle";
export type SeatStatus = "idle" | "ready" | "playing" | "stand" | "bust" | "bj";
export type Result = "win" | "lose" | "push" | "bj";

export interface Seat {
  uid: number;
  name: string;
  bet: number;
  cards: Card[];
  doubled: boolean;
  status: SeatStatus;
  result: Result | null;
  /** Chips paid back to the player at settlement (their bet is taken when they place it). */
  payout: number;
  /** Last time this player polled. */
  seenAt: number;
  /** Rounds in a row with no bet or a timed-out turn. */
  missed: number;
  /** Asked to stand up, but still in the middle of a round, so the seat goes at the end of it. */
  leaving: boolean;
}

export interface TableState {
  round: number;
  phase: Phase;
  /** End of the current betting window, turn or results pause. null while nobody has bet yet. */
  deadline: number | null;
  shoe: Card[];
  dealer: Card[];
  /** Index of the seat whose turn it is (phase "playing"). */
  turn: number;
  seats: (Seat | null)[];
}

/** Money the database has to move together with the new state. */
export interface Money {
  /** Taken from the player right now (bet, double). Only ever one entry. */
  debit: { uid: number; amount: number } | null;
  /** Paid out to players. */
  credits: { uid: number; amount: number }[];
  /** One entry per finished hand, for stats and history. */
  settled: { uid: number; bet: number; payout: number; result: Result }[];
}

export const noMoney = (): Money => ({ debit: null, credits: [], settled: [] });

export type Shuffle = <T>(a: T[]) => T[];

export function buildShoe(shuffle: Shuffle): Card[] {
  const cards: Card[] = [];
  for (let d = 0; d < DECKS; d++) for (const suit of SUITS) for (const rank of RANKS) cards.push({ rank, suit });
  return shuffle(cards);
}

export function newTable(shuffle: Shuffle): TableState {
  return { round: 1, phase: "betting", deadline: null, shoe: buildShoe(shuffle), dealer: [], turn: -1, seats: Array(SEATS).fill(null) };
}

const value = (cards: Card[]) => handValueBlackjack(cards);

function draw(t: TableState, shuffle: Shuffle): Card {
  if (t.shoe.length < 12) t.shoe = buildShoe(shuffle);
  return t.shoe.pop()!;
}

const seatOf = (t: TableState, uid: number): number => t.seats.findIndex((s) => s?.uid === uid);

/* ------------------------------------------------------------------ seating */

export type Fail = { ok: false; error: string };

/** Sits `uid` at the free seat nearest to `preferred`. Sitting again just returns the seat you already have. */
export function sit(t: TableState, uid: number, name: string, preferred: number, now: number): { ok: true; seat: number } | Fail {
  const have = seatOf(t, uid);
  if (have >= 0) {
    const s = t.seats[have]!;
    s.leaving = false;
    s.seenAt = now;
    s.name = name;
    return { ok: true, seat: have };
  }
  const want = Math.max(0, Math.min(SEATS - 1, Math.round(preferred)));
  let best = -1;
  for (let i = 0; i < SEATS; i++) {
    if (t.seats[i]) continue;
    if (best < 0 || Math.abs(i - want) < Math.abs(best - want)) best = i;
  }
  if (best < 0) return { ok: false, error: "The table is full" };
  t.seats[best] = { uid, name, bet: 0, cards: [], doubled: false, status: "idle", result: null, payout: 0, seenAt: now, missed: 0, leaving: false };
  return { ok: true, seat: best };
}

/**
 * Stand up. Before the deal your bet comes back. Once cards are out your hand stands as it is (and plays out normally),
 * and the seat is freed at the end of the round. If it was your turn the table moves on straight away.
 */
export function leave(t: TableState, uid: number, now: number, shuffle: Shuffle): Money {
  const m = noMoney();
  const i = seatOf(t, uid);
  if (i < 0) return m;
  const s = t.seats[i]!;
  if (t.phase === "betting" || s.status === "idle") {
    if (s.bet > 0 && s.status === "ready") m.credits.push({ uid, amount: s.bet });
    t.seats[i] = null;
    if (t.phase === "betting" && !t.seats.some((x) => x?.status === "ready")) t.deadline = null;
    return m;
  }
  s.leaving = true;
  if (s.status === "playing") {
    s.status = "stand";
    if (t.phase === "playing" && t.turn === i) nextTurn(t, now, now, shuffle, m);
  }
  return m;
}

/* -------------------------------------------------------------------- bets */

export function placeBet(t: TableState, uid: number, amount: number, now: number): { ok: true; money: Money } | Fail {
  const i = seatOf(t, uid);
  if (i < 0) return { ok: false, error: "Take a seat first" };
  const s = t.seats[i]!;
  if (t.phase !== "betting") return { ok: false, error: "Betting is closed. Next round soon." };
  if (s.status !== "idle") return { ok: false, error: "You already bet this round" };
  if (!Number.isFinite(amount) || amount < 1) return { ok: false, error: "Invalid bet" };
  s.bet = Math.floor(amount);
  s.status = "ready";
  s.missed = 0;
  s.seenAt = now;
  if (t.deadline === null) t.deadline = now + BET_MS;
  const m = noMoney();
  m.debit = { uid, amount: s.bet };
  return { ok: true, money: m };
}

/* ------------------------------------------------------------------ actions */

export type Action = "hit" | "stand" | "double";

export function act(t: TableState, uid: number, action: Action, now: number, shuffle: Shuffle): { ok: true; money: Money } | Fail {
  const i = seatOf(t, uid);
  if (i < 0) return { ok: false, error: "Take a seat first" };
  if (t.phase !== "playing" || t.turn !== i) return { ok: false, error: "It is not your turn" };
  const s = t.seats[i]!;
  if (s.status !== "playing") return { ok: false, error: "It is not your turn" };
  s.seenAt = now;
  const m = noMoney();
  if (action === "stand") {
    s.status = "stand";
  } else if (action === "hit") {
    s.cards.push(draw(t, shuffle));
    const v = value(s.cards);
    if (v > 21) s.status = "bust";
    else if (v === 21) s.status = "stand";
  } else {
    if (s.cards.length !== 2 || s.doubled) return { ok: false, error: "You can only double on your first two cards" };
    m.debit = { uid, amount: s.bet };
    s.bet *= 2;
    s.doubled = true;
    s.cards.push(draw(t, shuffle));
    s.status = value(s.cards) > 21 ? "bust" : "stand";
  }
  s.missed = 0;
  if (s.status === "playing") {
    // Hit without busting or reaching 21: still your hand, with a fresh turn clock.
    t.deadline = now + TURN_MS;
    return { ok: true, money: m };
  }
  nextTurn(t, now, now, shuffle, m);
  return { ok: true, money: m };
}

/** Moves to the next seat that still has a hand to play, or on to the dealer. `from` is when the last turn ended. */
function nextTurn(t: TableState, now: number, from: number, shuffle: Shuffle, m: Money) {
  let n = t.turn + 1;
  while (n < SEATS && t.seats[n]?.status !== "playing") n++;
  if (n < SEATS) {
    t.turn = n;
    // A fresh turn starts when the last one actually ended, so a table that nobody polled catches up in order.
    t.deadline = from + TURN_MS;
    return;
  }
  finishRound(t, now, shuffle, m);
}

/* -------------------------------------------------------------- the round */

function deal(t: TableState, now: number, shuffle: Shuffle, m: Money) {
  const players = t.seats.filter((s): s is Seat => !!s && s.status === "ready");
  for (const s of players) s.cards = [];
  t.dealer = [];
  // two passes around the table, dealer last, like the real thing
  for (let pass = 0; pass < 2; pass++) {
    for (const s of players) s.cards.push(draw(t, shuffle));
    t.dealer.push(draw(t, shuffle));
  }
  for (const s of players) s.status = isBlackjack(s.cards) ? "bj" : "playing";
  t.phase = "playing";
  t.turn = -1;
  if (isBlackjack(t.dealer)) {
    // the dealer peeks: nobody plays a hand the dealer has already won
    finishRound(t, now, shuffle, m);
    return;
  }
  nextTurn(t, now, now, shuffle, m);
}

/** Dealer plays, hands are scored, money is owed. Runs exactly once per round (the caller commits the state with the money). */
function finishRound(t: TableState, now: number, shuffle: Shuffle, m: Money) {
  for (const s of t.seats) if (s?.status === "playing") s.status = "stand";
  const anyLive = t.seats.some((s) => s?.status === "stand");
  if (anyLive) while (value(t.dealer) < 17) t.dealer.push(draw(t, shuffle));
  const d = value(t.dealer);
  const dealerBJ = isBlackjack(t.dealer);
  for (const s of t.seats) {
    if (!s || s.bet <= 0 || s.cards.length === 0) continue;
    const v = value(s.cards);
    let result: Result;
    let payout = 0;
    if (s.status === "bj") {
      if (dealerBJ) [result, payout] = ["push", s.bet];
      else [result, payout] = ["bj", Math.floor(s.bet * 2.5)];
    } else if (s.status === "bust" || v > 21 || dealerBJ) {
      [result, payout] = ["lose", 0];
    } else if (d > 21 || v > d) {
      [result, payout] = ["win", s.bet * 2];
    } else if (v === d) {
      [result, payout] = ["push", s.bet];
    } else {
      [result, payout] = ["lose", 0];
    }
    s.result = result;
    s.payout = payout;
    if (payout > 0) m.credits.push({ uid: s.uid, amount: payout });
    m.settled.push({ uid: s.uid, bet: s.bet, payout, result });
  }
  t.phase = "settle";
  t.turn = -1;
  t.deadline = now + SETTLE_MS;
}

function newRound(t: TableState, now: number, shuffle: Shuffle) {
  for (let i = 0; i < SEATS; i++) {
    const s = t.seats[i];
    if (!s) continue;
    if (s.leaving || s.missed >= MAX_MISSED) {
      t.seats[i] = null;
      continue;
    }
    s.missed = s.bet > 0 ? s.missed : s.missed + 1;
    s.bet = 0;
    s.cards = [];
    s.doubled = false;
    s.status = "idle";
    s.result = null;
    s.payout = 0;
  }
  t.dealer = [];
  t.round += 1;
  t.phase = "betting";
  t.deadline = null;
  t.turn = -1;
  if (t.shoe.length < 40) t.shoe = buildShoe(shuffle);
  void now;
}

/* -------------------------------------------------------------------- time */

/**
 * Moves the table along to `now`: stands up players who stopped polling, closes the betting window, times out slow
 * turns, and starts the next round after the results pause. Loops so a table nobody polled for a while catches up.
 */
export function tick(t: TableState, now: number, shuffle: Shuffle): Money {
  const m = noMoney();
  for (let guard = 0; guard < 60; guard++) {
    let changed = false;

    // players who vanished
    for (let i = 0; i < SEATS; i++) {
      const s = t.seats[i];
      if (!s || s.leaving || now - s.seenAt <= STALE_MS) continue;
      const out = leave(t, s.uid, now, shuffle);
      m.credits.push(...out.credits);
      m.settled.push(...out.settled);
      changed = true;
    }

    if (t.phase === "betting") {
      const ready = t.seats.filter((s) => s?.status === "ready").length;
      const seated = t.seats.filter((s) => s && !s.leaving).length;
      if (ready > 0 && (ready >= seated || (t.deadline !== null && now >= t.deadline))) {
        deal(t, now, shuffle, m);
        changed = true;
      } else if (ready === 0 && t.deadline !== null) {
        t.deadline = null;
        changed = true;
      }
    } else if (t.phase === "playing") {
      if (t.deadline !== null && now >= t.deadline) {
        const i = t.turn;
        const s = t.seats[i];
        const endedAt = t.deadline;
        if (s && s.status === "playing") {
          s.status = "stand";
          s.missed += 1;
        }
        nextTurn(t, now, endedAt, shuffle, m);
        changed = true;
      }
    } else if (t.phase === "settle") {
      if (t.deadline !== null && now >= t.deadline) {
        newRound(t, now, shuffle);
        changed = true;
      }
    }
    if (!changed) break;
  }
  return m;
}

/* -------------------------------------------------------------------- view */

export interface SeatView {
  uid: number;
  name: string;
  bet: number;
  cards: Card[];
  value: number;
  status: SeatStatus;
  doubled: boolean;
  result: Result | null;
  payout: number;
  leaving: boolean;
}

export interface TableView {
  serverNow: number;
  round: number;
  phase: Phase;
  deadline: number | null;
  /** The dealer's hole card is null (face down) until the dealer plays. */
  dealer: (Card | null)[];
  dealerValue: number | null;
  seats: (SeatView | null)[];
  /** Seat of the player asking, or null if they are not seated. */
  you: number | null;
  turn: number;
  limits: { turnMs: number; betMs: number; settleMs: number };
}

/** What a client may see. The shoe never leaves the server, and the hole card stays hidden until the dealer reveals it. */
export function viewFor(t: TableState, uid: number | null, now: number): TableView {
  const hide = t.phase === "playing" && t.dealer.length >= 2;
  const dealer: (Card | null)[] = hide ? [t.dealer[0], null] : [...t.dealer];
  return {
    serverNow: now,
    round: t.round,
    phase: t.phase,
    deadline: t.deadline,
    dealer,
    dealerValue: t.dealer.length === 0 ? null : hide ? value([t.dealer[0]]) : value(t.dealer),
    seats: t.seats.map((s) =>
      s
        ? { uid: s.uid, name: s.name, bet: s.bet, cards: s.cards, value: s.cards.length ? value(s.cards) : 0, status: s.status, doubled: s.doubled, result: s.result, payout: s.payout, leaving: s.leaving }
        : null,
    ),
    you: uid === null ? null : seatOf(t, uid) >= 0 ? seatOf(t, uid) : null,
    turn: t.phase === "playing" ? t.turn : -1,
    limits: { turnMs: TURN_MS, betMs: BET_MS, settleMs: SETTLE_MS },
  };
}
