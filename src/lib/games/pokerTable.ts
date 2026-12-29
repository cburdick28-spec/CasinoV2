import { buildDeck } from "../cards";
import { compareScores, evaluateHand, handName, type HandScore } from "../poker";
import type { Card } from "../types";
import { STALE_MS, noMoney, type Money, type Rng } from "./roundTable";

/**
 * Texas Hold'em for up to five players, played against each other (no dealer to beat, no rake).
 *
 * Pure, like roundTable.ts: no database, no clock, no randomness of its own. The route hands in `now` and an `Rng` and moves
 * the chips this returns. Chips only cross the casino's balance sheet at the door:
 *   - buying in (or topping up) takes chips from the player's balance (`Money.debit`);
 *   - standing up, being timed out or going stale hands the stack back (`Money.credits`).
 * Everything between those two is bookkeeping inside the table, so a hand can't create or destroy chips (the proof script
 * checks that after every step of thousands of random hands).
 *
 * Nothing runs on a timer: `tick` catches the table up to `now` (start the hand, fold whoever ran out of time, clear the
 * showdown) and is called by whoever polls next. A player's hole cards and the deck never leave the server: `viewFor`
 * only shows a seat's cards to its owner, or to everybody once they are turned over at a showdown.
 */

export const SEATS = 5;
export const SMALL_BLIND = 10;
export const BIG_BLIND = 20;
export const MIN_BUYIN = 200;
export const MAX_BUYIN = 2000;
/** How long a player has to act before the table checks (or folds) for them. */
export const ACTION_MS = 25000;
/** From the second player sitting down with chips to the first deal. */
export const START_MS = 3000;
/** How long a showdown stays on the table before the next hand. */
export const SHOWDOWN_MS = 7000;
/** A hand everyone else folded out of is over faster. */
export const FOLD_WIN_MS = 3500;
/** Two time-outs in a row and the player is stood up (their stack goes back to their balance). */
export const MAX_TIMEOUTS = 2;
/** Folded hands are turned face-up for everyone at the table (house rule for this casino; real poker keeps them hidden). */
export const REVEAL_FOLDED = true;

export type Stage = "preflop" | "flop" | "turn" | "river";
export type Phase = "wait" | "hand" | "showdown";
export type Kind = "fold" | "check" | "call" | "raise" | "allin";
export const KINDS: Kind[] = ["fold", "check", "call", "raise", "allin"];

export interface PSeat {
  uid: number;
  name: string;
  seenAt: number;
  /** Chips behind (not in the pot). */
  stack: number;
  /** Chips put in during the current betting round. */
  bet: number;
  /** Chips put in during the whole hand (the pot is the sum of these). */
  total: number;
  cards: Card[];
  /** Dealt into the current hand. */
  inHand: boolean;
  folded: boolean;
  allIn: boolean;
  /** Has acted since the last raise. */
  acted: boolean;
  /** Stood up while chips were in the pot: the seat goes at the end of the hand. */
  leaving: boolean;
  timeouts: number;
  won: number | null;
  last: string | null;
  handName: string | null;
}

export interface Win {
  seat: number;
  amount: number;
  hand: string | null;
}

export interface PokerState {
  phase: Phase;
  hand: number;
  button: number;
  stage: Stage;
  board: Card[];
  /** Server only. */
  deck: Card[];
  seats: (PSeat | null)[];
  toAct: number;
  currentBet: number;
  minRaise: number;
  /** wait: when the next hand is dealt. hand: when the player to act runs out of time. showdown: when it clears. */
  deadline: number | null;
  winners: Win[];
  /** Seats whose hole cards are turned over. */
  shown: number[];
  history: string[];
}

export function newTable(): PokerState {
  return {
    phase: "wait",
    hand: 0,
    button: -1,
    stage: "preflop",
    board: [],
    deck: [],
    seats: Array.from({ length: SEATS }, () => null),
    toAct: -1,
    currentBet: 0,
    minRaise: BIG_BLIND,
    deadline: null,
    winners: [],
    shown: [],
    history: [],
  };
}

/* ------------------------------ small helpers ------------------------------ */

const seatOf = (t: PokerState, uid: number) => t.seats.findIndex((s) => !!s && !s.leaving && s.uid === uid);
const canAct = (s: PSeat | null): s is PSeat => !!s && s.inHand && !s.folded && !s.allIn;
const contenders = (t: PokerState) => t.seats.flatMap((s, i) => (s && s.inHand && !s.folded ? [i] : []));
export const potOf = (t: PokerState) => t.seats.reduce((n, s) => n + (s ? s.total : 0), 0);

/** The first seat clockwise after `from` that satisfies `pred` (-1 if none). */
function after(t: PokerState, from: number, pred: (s: PSeat) => boolean): number {
  for (let k = 1; k <= SEATS; k++) {
    const i = (((from + k) % SEATS) + SEATS) % SEATS;
    const s = t.seats[i];
    if (s && pred(s)) return i;
  }
  return -1;
}

const needsToAct = (t: PokerState, s: PSeat) => canAct(s) && (!s.acted || s.bet !== t.currentBet);

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

function newSeat(uid: number, name: string, now: number): PSeat {
  return { uid, name, seenAt: now, stack: 0, bet: 0, total: 0, cards: [], inHand: false, folded: false, allIn: false, acted: false, leaving: false, timeouts: 0, won: null, last: null, handName: null };
}

/* ------------------------------ sitting down and leaving ------------------------------ */

export function join(t: PokerState, uid: number, name: string, want: number, now: number): Result<{ seat: number }> {
  const had = seatOf(t, uid);
  if (had >= 0) return { ok: true, seat: had };
  const order = Array.from({ length: SEATS }, (_, k) => k).sort((a, b) => Math.abs(a - want) - Math.abs(b - want) || a - b);
  const free = order.find((k) => !t.seats[k]);
  if (free === undefined) return fail("The table is full");
  t.seats[free] = newSeat(uid, name, now);
  return { ok: true, seat: free };
}

/** Takes chips to the table (the caller has already checked the balance). Only between hands, or after folding. */
export function buyin(t: PokerState, uid: number, amount: number): Result<{ money: Money }> {
  const i = seatOf(t, uid);
  if (i < 0) return fail("Take a seat first");
  const s = t.seats[i]!;
  const a = Math.floor(Number(amount));
  if (!Number.isFinite(a) || a < 1) return fail("Invalid buy-in");
  if (t.phase === "hand" && s.inHand && !s.folded) return fail("Wait for this hand to finish");
  if (s.stack === 0 && a < MIN_BUYIN) return fail(`The minimum buy-in is $${MIN_BUYIN}`);
  if (s.stack + a > MAX_BUYIN) return fail(`The most you can have at this table is $${MAX_BUYIN}`);
  s.stack += a;
  const m = noMoney();
  m.debit = { uid, amount: a };
  return { ok: true, money: m };
}

/**
 * Takes a player off the table: their stack goes back to their balance. If their chips are in the pot they fold first and the
 * (empty) seat stays until the hand is over, so the pot still adds up.
 */
function dropPlayer(t: PokerState, i: number, m: Money, now: number) {
  const s = t.seats[i]!;
  if (!(t.phase === "hand" && s.inHand)) {
    if (s.stack > 0) m.credits.push({ uid: s.uid, amount: s.stack });
    t.seats[i] = null;
    return;
  }
  s.leaving = true;
  if (s.stack > 0) {
    m.credits.push({ uid: s.uid, amount: s.stack });
    s.stack = 0;
  }
  if (!s.folded && !s.allIn) fold(t, i, now, m);
}

export function leave(t: PokerState, uid: number, now: number): Money {
  const m = noMoney();
  const i = seatOf(t, uid);
  if (i >= 0) dropPlayer(t, i, m, now);
  return m;
}

/* ------------------------------ the hand ------------------------------ */

function post(s: PSeat, amount: number, label: string) {
  const a = Math.min(s.stack, amount);
  s.stack -= a;
  s.bet += a;
  s.total += a;
  s.allIn = s.stack === 0;
  s.last = `${label} ${a}`;
}

function startHand(t: PokerState, rng: Rng, now: number, m: Money) {
  const elig = t.seats.flatMap((s, i) => (s && !s.leaving && s.stack > 0 ? [i] : []));
  if (elig.length < 2) {
    t.phase = "wait";
    t.deadline = null;
    return;
  }
  t.hand += 1;
  t.stage = "preflop";
  t.board = [];
  t.deck = rng.shuffle(buildDeck());
  t.winners = [];
  t.shown = [];
  t.currentBet = 0;
  t.minRaise = BIG_BLIND;
  for (let i = 0; i < SEATS; i++) {
    const s = t.seats[i];
    if (!s) continue;
    s.bet = 0;
    s.total = 0;
    s.cards = [];
    s.folded = false;
    s.allIn = false;
    s.acted = false;
    s.won = null;
    s.last = null;
    s.handName = null;
    s.inHand = elig.includes(i);
  }
  t.button = after(t, t.button, (s) => s.inHand);
  // seats in dealing order, starting left of the button
  const order: number[] = [];
  for (let k = 1; k <= SEATS; k++) {
    const i = (t.button + k) % SEATS;
    if (t.seats[i]?.inHand) order.push(i);
  }
  const headsUp = order.length === 2;
  const sb = headsUp ? t.button : order[0];
  const bb = headsUp ? order[0] : order[1];
  post(t.seats[sb]!, SMALL_BLIND, "small blind");
  post(t.seats[bb]!, BIG_BLIND, "big blind");
  t.currentBet = Math.max(t.seats[sb]!.bet, t.seats[bb]!.bet);
  for (let round = 0; round < 2; round++) for (const i of order) t.seats[i]!.cards.push(t.deck.pop()!);
  t.phase = "hand";
  const able = order.filter((i) => canAct(t.seats[i]));
  if (able.length <= 1 && (able.length === 0 || t.seats[able[0]]!.bet >= t.currentBet)) {
    closeRound(t, now, m); // the blinds put everyone all-in: nothing to bet about
    return;
  }
  const first = headsUp ? t.button : order[2 % order.length];
  t.toAct = canAct(t.seats[first]) ? first : after(t, first, (s) => canAct(s));
  t.deadline = now + ACTION_MS;
}

function fold(t: PokerState, i: number, now: number, m: Money) {
  const s = t.seats[i]!;
  s.folded = true;
  s.last = "fold";
  s.acted = true;
  const cont = contenders(t);
  if (cont.length === 1) {
    endUncontested(t, cont[0], now, m);
    return;
  }
  if (t.toAct === i) advance(t, i, now, m);
}

/** Moves the action on from seat `i`, or ends the betting round. */
function advance(t: PokerState, i: number, now: number, m: Money) {
  const cont = contenders(t);
  if (cont.length === 1) {
    endUncontested(t, cont[0], now, m);
    return;
  }
  const next = after(t, i, (s) => needsToAct(t, s));
  if (next < 0) {
    closeRound(t, now, m);
    return;
  }
  t.toAct = next;
  t.deadline = now + ACTION_MS;
}

function burnAndDeal(t: PokerState, n: number) {
  t.deck.pop();
  for (let k = 0; k < n; k++) t.board.push(t.deck.pop()!);
}

function closeRound(t: PokerState, now: number, m: Money) {
  for (const s of t.seats) {
    if (!s) continue;
    s.bet = 0;
    s.acted = false;
  }
  t.currentBet = 0;
  t.minRaise = BIG_BLIND;
  for (;;) {
    if (t.stage === "river") {
      showdown(t, now, m);
      return;
    }
    if (t.stage === "preflop") {
      burnAndDeal(t, 3);
      t.stage = "flop";
    } else if (t.stage === "flop") {
      burnAndDeal(t, 1);
      t.stage = "turn";
    } else {
      burnAndDeal(t, 1);
      t.stage = "river";
    }
    const able = t.seats.flatMap((s, i) => (canAct(s) ? [i] : []));
    if (able.length >= 2) {
      t.toAct = after(t, t.button, (s) => canAct(s));
      t.deadline = now + ACTION_MS;
      return;
    }
    // everybody left is all-in (or alone with chips): no more betting, the board runs out
  }
}

function finish(t: PokerState, won: number[], winners: Win[], shown: number[], now: number, m: Money, quick: boolean) {
  for (let i = 0; i < SEATS; i++) {
    const s = t.seats[i];
    if (!s || !s.inHand) continue;
    s.stack += won[i];
    s.won = won[i];
    if (!shown.includes(i)) s.handName = null;
    m.settled.push({ uid: s.uid, bet: s.total, payout: won[i], push: s.total > 0 && won[i] === s.total, ach: winners.some((w) => w.seat === i && w.hand === "Royal Flush") ? ["royal_flush"] : undefined });
  }
  t.winners = winners;
  t.shown = shown;
  const text = winners.map((w) => `${t.seats[w.seat]?.name ?? "?"} won $${w.amount.toLocaleString()}${w.hand ? ` with ${w.hand}` : ""}`).join(", ");
  t.history = [`#${t.hand} ${text}`, ...t.history].slice(0, 8);
  t.phase = "showdown";
  t.toAct = -1;
  t.deadline = now + (quick ? FOLD_WIN_MS : SHOWDOWN_MS);
}

function endUncontested(t: PokerState, winner: number, now: number, m: Money) {
  const won = new Array<number>(SEATS).fill(0);
  won[winner] = potOf(t);
  finish(t, won, [{ seat: winner, amount: won[winner], hand: null }], [], now, m, true);
}

function showdown(t: PokerState, now: number, m: Money) {
  const cont = contenders(t);
  const score = new Map<number, HandScore>();
  for (const i of cont) score.set(i, evaluateHand([...t.seats[i]!.cards, ...t.board]));
  // Side pots: one pot per contribution level, open to the contenders who reached that level.
  const levels = [...new Set(t.seats.flatMap((s) => (s && s.total > 0 ? [s.total] : [])))].sort((a, b) => a - b);
  const pots: { amount: number; elig: number[] }[] = [];
  let prev = 0;
  for (const level of levels) {
    let amount = 0;
    for (const s of t.seats) if (s) amount += Math.max(0, Math.min(s.total, level) - prev);
    const elig = cont.filter((i) => t.seats[i]!.total >= level);
    prev = level;
    if (elig.length === 0) {
      // chips from someone who folded beyond what any contender matched: they ride with the last pot
      if (pots.length) pots[pots.length - 1].amount += amount;
      continue;
    }
    pots.push({ amount, elig });
  }
  const won = new Array<number>(SEATS).fill(0);
  const hands = new Map<number, string>();
  for (const pot of pots) {
    let best = score.get(pot.elig[0])!;
    for (const i of pot.elig) if (compareScores(score.get(i)!, best) > 0) best = score.get(i)!;
    const winners = pot.elig.filter((i) => compareScores(score.get(i)!, best) === 0);
    // odd chips go to the winners closest to the left of the button
    winners.sort((a, b) => ((a - t.button + SEATS - 1) % SEATS) - ((b - t.button + SEATS - 1) % SEATS));
    const share = Math.floor(pot.amount / winners.length);
    let extra = pot.amount - share * winners.length;
    for (const i of winners) {
      won[i] += share + (extra > 0 ? 1 : 0);
      if (extra > 0) extra -= 1;
      hands.set(i, handName(best));
    }
  }
  const winners: Win[] = [];
  for (let i = 0; i < SEATS; i++) if (won[i] > 0) winners.push({ seat: i, amount: won[i], hand: hands.get(i) ?? null });
  for (const i of cont) t.seats[i]!.handName = handName(score.get(i)!);
  finish(t, won, winners, cont, now, m, false);
}

/** Back to waiting: seats that stood up during the hand go, the table is cleared. */
function cleanup(t: PokerState, m: Money) {
  for (let i = 0; i < SEATS; i++) {
    const s = t.seats[i];
    if (!s) continue;
    if (s.leaving) {
      if (s.stack > 0) m.credits.push({ uid: s.uid, amount: s.stack });
      t.seats[i] = null;
      continue;
    }
    s.cards = [];
    s.inHand = false;
    s.folded = false;
    s.allIn = false;
    s.acted = false;
    s.bet = 0;
    s.total = 0;
    s.won = null;
    s.last = null;
    s.handName = null;
  }
  t.board = [];
  t.deck = [];
  t.winners = [];
  t.shown = [];
  t.toAct = -1;
  t.currentBet = 0;
  t.phase = "wait";
  t.deadline = null;
}

/* ------------------------------ acting ------------------------------ */

function apply(t: PokerState, i: number, kind: Kind, to: number, now: number, m: Money) {
  const s = t.seats[i]!;
  const toCall = t.currentBet - s.bet;
  if (kind === "fold") {
    fold(t, i, now, m);
    return;
  }
  s.acted = true;
  if (kind === "check") {
    s.last = "check";
  } else if (kind === "call" || (kind === "allin" && s.bet + s.stack <= t.currentBet)) {
    const pay = Math.min(toCall, s.stack);
    s.stack -= pay;
    s.bet += pay;
    s.total += pay;
    s.allIn = s.stack === 0;
    s.last = s.allIn ? `all-in ${s.bet}` : `call ${pay}`;
  } else {
    // a raise (or a bet): `to` is the total this player will have in this round
    const target = kind === "allin" ? s.bet + s.stack : to;
    const delta = target - s.bet;
    const fullRaise = target - t.currentBet >= t.minRaise;
    if (fullRaise) t.minRaise = target - t.currentBet;
    s.stack -= delta;
    s.bet = target;
    s.total += delta;
    s.allIn = s.stack === 0;
    s.last = s.allIn ? `all-in ${target}` : t.currentBet === 0 ? `bet ${target}` : `raise to ${target}`;
    t.currentBet = target;
    // everybody else still in has to answer the raise (a short all-in reopens the betting too, to keep this simple)
    for (const o of t.seats) if (o && o !== s && canAct(o)) o.acted = false;
  }
  advance(t, i, now, m);
}

export function act(t: PokerState, uid: number, kind: Kind, amount: number, now: number): Result<{ money: Money }> {
  const i = seatOf(t, uid);
  if (i < 0) return fail("Take a seat first");
  if (t.phase !== "hand" || t.toAct !== i) return fail("It is not your turn");
  const s = t.seats[i]!;
  const toCall = t.currentBet - s.bet;
  if (kind === "check" && toCall > 0) return fail(`You have to call $${Math.min(toCall, s.stack)} or fold`);
  if (kind === "call" && toCall <= 0) return fail("There is nothing to call");
  let to = 0;
  if (kind === "raise") {
    to = Math.floor(Number(amount));
    if (!Number.isFinite(to)) return fail("Invalid raise");
    if (to <= t.currentBet) return fail(`A raise has to go above $${t.currentBet}`);
    if (to > s.bet + s.stack) return fail("You do not have that many chips");
    if (to < t.currentBet + t.minRaise && to < s.bet + s.stack) return fail(`The smallest raise is to $${t.currentBet + t.minRaise}`);
  }
  if (kind === "allin" && s.stack <= 0) return fail("You have no chips left");
  s.timeouts = 0;
  const m = noMoney();
  apply(t, i, kind, to, now, m);
  return { ok: true, money: m };
}

/* ------------------------------ time ------------------------------ */

/** The player to act ran out of time: check if they can, otherwise fold; the second time in a row they are stood up. */
function timeout(t: PokerState, now: number, m: Money) {
  const i = t.toAct;
  const s = t.seats[i]!;
  s.timeouts += 1;
  if (s.timeouts >= MAX_TIMEOUTS) {
    dropPlayer(t, i, m, now);
    return;
  }
  apply(t, i, t.currentBet - s.bet <= 0 ? "check" : "fold", 0, now, m);
}

/** Catches the table up to `now`. Returns the chips that went back to balances (stood-up or stale players). */
export function tick(t: PokerState, rng: Rng, now: number): Money {
  const m = noMoney();
  for (let guard = 0; guard < 40; guard++) {
    let again = false;
    for (let i = 0; i < SEATS; i++) {
      const s = t.seats[i];
      if (s && !s.leaving && now - s.seenAt > STALE_MS) {
        dropPlayer(t, i, m, now);
        again = true;
      }
    }
    if (t.phase === "wait") {
      const ready = t.seats.filter((s) => s && !s.leaving && s.stack > 0).length >= 2;
      if (!ready) t.deadline = null;
      else if (t.deadline === null) t.deadline = now + START_MS;
      else if (now >= t.deadline) {
        startHand(t, rng, now, m);
        again = true;
      }
    } else if (t.phase === "hand") {
      if (t.toAct >= 0 && t.deadline !== null && now >= t.deadline) {
        timeout(t, now, m);
        again = true;
      }
    } else if (t.deadline !== null && now >= t.deadline) {
      cleanup(t, m);
      again = true;
    }
    if (!again) break;
  }
  return m;
}

/* ------------------------------ what a player may see ------------------------------ */

export interface PSeatView {
  uid: number;
  name: string;
  stack: number;
  bet: number;
  total: number;
  inHand: boolean;
  folded: boolean;
  allIn: boolean;
  last: string | null;
  won: number | null;
  handName: string | null;
  /** Hole cards as this viewer may see them: their own, turned-over or folded ones, otherwise face-down (null). */
  cards: (Card | null)[];
  button: boolean;
  turn: boolean;
}

export interface PokerView {
  game: "poker";
  now: number;
  you: number | null;
  phase: Phase;
  stage: Stage;
  hand: number;
  deadline: number | null;
  board: Card[];
  pot: number;
  currentBet: number;
  minRaise: number;
  /** What the viewer still has to put in to stay in the hand (0 when it is not their turn). */
  toCall: number;
  seats: (PSeatView | null)[];
  winners: Win[];
  history: string[];
  blinds: [number, number];
  buyin: [number, number];
}

export function viewFor(t: PokerState, uid: number, now: number): PokerView {
  const you = seatOf(t, uid);
  const me = you >= 0 ? t.seats[you]! : null;
  return {
    game: "poker",
    now,
    you: you >= 0 ? you : null,
    phase: t.phase,
    stage: t.stage,
    hand: t.hand,
    deadline: t.deadline,
    board: t.board,
    pot: potOf(t),
    currentBet: t.currentBet,
    minRaise: t.minRaise,
    toCall: me && t.phase === "hand" && t.toAct === you ? Math.min(t.currentBet - me.bet, me.stack) : 0,
    seats: t.seats.map((s, i) => {
      if (!s) return null;
      let cards: (Card | null)[] = [];
      if (i === you) cards = s.cards;
      else if (s.inHand && s.folded) cards = REVEAL_FOLDED ? s.cards : [];
      else if (s.inHand) cards = t.shown.includes(i) ? s.cards : s.cards.map(() => null);
      return {
        uid: s.uid,
        name: s.name,
        stack: s.stack,
        bet: s.bet,
        total: s.total,
        inHand: s.inHand,
        folded: s.folded,
        allIn: s.allIn,
        last: s.last,
        won: s.won,
        handName: s.handName,
        cards,
        button: t.phase !== "wait" && i === t.button,
        turn: t.phase === "hand" && t.toAct === i,
      };
    }),
    winners: t.winners,
    history: t.history,
    blinds: [SMALL_BLIND, BIG_BLIND],
    buyin: [MIN_BUYIN, MAX_BUYIN],
  };
}
