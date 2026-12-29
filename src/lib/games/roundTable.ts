/**
 * Shared-round tables: roulette, wheel, keno, sic bo, baccarat, coin flip, horse racing, craps and crash.
 *
 * Everyone at a table plays the SAME round (one wheel spin, one roll, one race) with their own wager. The flow is:
 *
 *   idle  --(first player locks a wager)-->  bet  --(everyone locked, or the window ran out)-->  result  -->  idle
 *                                                         \--(live games, i.e. crash)-->  run  -->  result
 *
 * This file is pure: no database, no clock, no randomness of its own. Callers hand in `now` and an `Rng`, and move the
 * chips described by the returned `Money`. The server route does that in one atomic statement, so a wager can't be taken
 * without the seat being updated and a payout can't be paid twice. A game is a `RoundPlugin` (what a wager looks like,
 * how the outcome is drawn, what a wager pays). Nothing secret is ever put in a view: crash's hidden crash point stays
 * server side until the run is over.
 */

export type Rng = { int(min: number, max: number): number; float(): number; shuffle<T>(a: T[]): T[] };

/** Players that haven't polled for this long are stood up (unless they have chips in a round that is still running). */
export const STALE_MS = 20000;
export const MAX_HISTORY = 14;

export interface Settled {
  uid: number;
  bet: number;
  payout: number;
  push?: boolean;
  ach?: string[];
}

/** The chips a call moved. `debit` is at most one player's (the one who just locked a wager). */
export interface Money {
  debit: { uid: number; amount: number } | null;
  credits: { uid: number; amount: number }[];
  settled: Settled[];
}
export const noMoney = (): Money => ({ debit: null, credits: [], settled: [] });

export interface Seat {
  uid: number;
  name: string;
  seenAt: number;
  /** Has a wager in the current round. */
  locked: boolean;
  /** The clean wager (public to the whole table once locked). */
  wager: unknown;
  /** Chips put in this round. */
  stake: number;
  /** What the round paid this player; null until it has been paid. */
  payout: number | null;
  /** Bets that carry from round to round (craps line bets). */
  held: unknown;
  /** Crash: the multiplier this player cashed out at. */
  cash: number | null;
  /** Asked to leave while chips were in play: the seat goes when the round ends. */
  leaving: boolean;
}

export interface RoundState {
  phase: "idle" | "bet" | "run" | "result";
  /** bet: when the window closes. result: when the next round may start. */
  deadline: number | null;
  round: number;
  seats: (Seat | null)[];
  /** Game state that outlives a round (the craps point). */
  shared: unknown;
  /** The last round's outcome (null while a live round is running). */
  outcome: unknown;
  /** Server-only secrets of a running live round. */
  hidden: unknown;
  startedAt: number | null;
  history: unknown[];
}

export interface Payment {
  payout: number;
  /** Bets to carry into the next round. Omit (or null) when the wager is finished. */
  held?: unknown;
  push?: boolean;
  ach?: string[];
  /** Total wagered for the history entry (defaults to this round's stake). */
  bet?: number;
}

export interface RoundPlugin {
  slug: string;
  /** History name, with its emoji. */
  name: string;
  seats: number;
  betMs: number;
  resultMs: number;
  init?(): unknown;
  /** Clean up a client's wager. Returns it with the chips it costs, or an error message. */
  parse(raw: unknown, ctx: { shared: unknown; held: unknown; maxBet: number }): { wager: unknown; stake: number } | string;
  draw(rng: Rng, shared: unknown): unknown;
  /** What one wager pays out (stake included, 0 on a loss). */
  pay(wager: unknown, outcome: unknown, shared: unknown, held: unknown, stake: number): Payment;
  next?(outcome: unknown, shared: unknown): unknown;
  /** A small, public line for the history strip. */
  summary(outcome: unknown): unknown;
  /** Chips to give back when a player leaves with bets still carried. */
  refund?(held: unknown): number;
  /** Live games (crash): the result comes later, while players act. */
  live?: {
    begin(rng: Rng, now: number): unknown;
    endsAt(hidden: unknown, startedAt: number): number;
    /** A player cashes out at `now`. Null means too late. */
    cash(stake: number, hidden: unknown, startedAt: number, now: number): { payout: number; mult: number; ach?: string[] } | null;
    finish(hidden: unknown): unknown;
  };
}

export function newRound(p: RoundPlugin): RoundState {
  return { phase: "idle", deadline: null, round: 0, seats: Array.from({ length: p.seats }, () => null), shared: p.init ? p.init() : null, outcome: null, hidden: null, startedAt: null, history: [] };
}

const merge = (a: Money, b: Money): Money => ({ debit: a.debit ?? b.debit, credits: [...a.credits, ...b.credits], settled: [...a.settled, ...b.settled] });

const seatOf = (t: RoundState, uid: number) => t.seats.findIndex((s) => s?.uid === uid);

export function join(t: RoundState, p: RoundPlugin, uid: number, name: string, want: number, now: number): { ok: true } | { ok: false; error: string } {
  const at = seatOf(t, uid);
  if (at >= 0) {
    t.seats[at]!.leaving = false;
    t.seats[at]!.seenAt = now;
    return { ok: true };
  }
  const n = t.seats.length;
  const pref = Math.max(0, Math.min(n - 1, Math.floor(want)));
  let pick = -1;
  for (let d = 0; d < n && pick < 0; d++) {
    for (const i of [pref - d, pref + d]) {
      if (i >= 0 && i < n && !t.seats[i]) {
        pick = i;
        break;
      }
    }
  }
  if (pick < 0) return { ok: false, error: "The table is full" };
  t.seats[pick] = { uid, name, seenAt: now, locked: false, wager: null, stake: 0, payout: null, held: null, cash: null, leaving: false };
  void p;
  return { ok: true };
}

/** Stand up. Chips already in play stay in play (the round is still paid), and the seat goes when it ends. */
export function leave(t: RoundState, p: RoundPlugin, uid: number): Money {
  const i = seatOf(t, uid);
  if (i < 0) return noMoney();
  const s = t.seats[i]!;
  const m = noMoney();
  if (s.held != null && p.refund && !(s.locked && t.phase !== "result")) {
    const back = p.refund(s.held);
    if (back > 0) m.credits.push({ uid, amount: back });
    s.held = null;
  }
  if (s.locked && t.phase !== "idle") s.leaving = true;
  else t.seats[i] = null;
  return m;
}

/** Locks a player's wager for the coming round and takes the chips. */
export function lock(t: RoundState, p: RoundPlugin, uid: number, raw: unknown, maxBet: number, now: number): { ok: true; money: Money } | { ok: false; error: string } {
  const i = seatOf(t, uid);
  if (i < 0) return { ok: false, error: "Take a seat first" };
  const s = t.seats[i]!;
  if (t.phase === "run" || t.phase === "result") return { ok: false, error: "Wait for the next round" };
  if (s.locked) return { ok: false, error: "Your wager is already in" };
  const r = p.parse(raw, { shared: t.shared, held: s.held, maxBet });
  if (typeof r === "string") return { ok: false, error: r };
  if (!Number.isInteger(r.stake) || r.stake < 0) return { ok: false, error: "Invalid wager" };
  if (r.stake > maxBet) return { ok: false, error: "That is over the table limit" };
  s.locked = true;
  s.wager = r.wager;
  s.stake = r.stake;
  s.payout = null;
  s.cash = null;
  s.leaving = false;
  if (t.phase === "idle") {
    t.phase = "bet";
    t.deadline = now + p.betMs;
  }
  const m = noMoney();
  if (r.stake > 0) m.debit = { uid, amount: r.stake };
  return { ok: true, money: m };
}

/** Crash: a player takes their winnings before the crash. */
export function cash(t: RoundState, p: RoundPlugin, uid: number, now: number): { ok: true; money: Money } | { ok: false; error: string } {
  if (!p.live) return { ok: false, error: "Nothing to cash out" };
  const i = seatOf(t, uid);
  const s = i < 0 ? null : t.seats[i]!;
  if (!s || t.phase !== "run" || !s.locked || s.cash !== null || s.payout !== null) return { ok: false, error: "Nothing to cash out" };
  const c = p.live.cash(s.stake, t.hidden, t.startedAt ?? now, now);
  if (!c) return { ok: false, error: "Too late, it crashed" };
  s.cash = c.mult;
  s.payout = c.payout;
  const m = noMoney();
  m.credits.push({ uid, amount: c.payout });
  m.settled.push({ uid, bet: s.stake, payout: c.payout, ach: c.ach });
  return { ok: true, money: m };
}

function close(t: RoundState, p: RoundPlugin, rng: Rng, now: number): Money {
  const m = noMoney();
  t.round += 1;
  if (p.live) {
    t.hidden = p.live.begin(rng, now);
    t.startedAt = now;
    t.outcome = null;
    t.phase = "run";
    t.deadline = null;
    return m;
  }
  const outcome = p.draw(rng, t.shared);
  for (const s of t.seats) {
    if (!s || (!s.locked && s.held == null)) continue; // bets carried from an earlier round are still in play
    const pay = p.pay(s.wager, outcome, t.shared, s.held, s.stake);
    s.payout = pay.payout;
    s.held = pay.held ?? null;
    if (pay.payout > 0) m.credits.push({ uid: s.uid, amount: pay.payout });
    if (pay.held == null) m.settled.push({ uid: s.uid, bet: pay.bet ?? s.stake, payout: pay.payout, push: pay.push, ach: pay.ach });
  }
  if (p.next) t.shared = p.next(outcome, t.shared);
  t.outcome = outcome;
  t.history = [p.summary(outcome), ...t.history].slice(0, MAX_HISTORY);
  t.phase = "result";
  t.deadline = now + p.resultMs;
  return m;
}

function finishRun(t: RoundState, p: RoundPlugin, now: number): Money {
  const m = noMoney();
  for (const s of t.seats) {
    if (s && s.locked && s.payout === null) {
      s.payout = 0;
      m.settled.push({ uid: s.uid, bet: s.stake, payout: 0 });
    }
  }
  t.outcome = p.live!.finish(t.hidden);
  t.history = [p.summary(t.outcome), ...t.history].slice(0, MAX_HISTORY);
  t.hidden = null;
  t.phase = "result";
  t.deadline = now + p.resultMs;
  return m;
}

/** Moves the table along to `now`: closes the betting window, ends a live run, starts the next round, stands up stale players. */
export function tick(t: RoundState, p: RoundPlugin, rng: Rng, now: number): Money {
  let m = noMoney();
  for (let guard = 0; guard < 6; guard++) {
    if (t.phase === "bet") {
      const locked = t.seats.filter((s) => s?.locked).length;
      const everyone = locked > 0 && t.seats.every((s) => !s || s.locked || s.leaving || now - s.seenAt > STALE_MS);
      if (everyone || (t.deadline !== null && now >= t.deadline)) {
        m = merge(m, close(t, p, rng, now));
        continue;
      }
    } else if (t.phase === "run") {
      if (now >= p.live!.endsAt(t.hidden, t.startedAt ?? now)) {
        m = merge(m, finishRun(t, p, now));
        continue;
      }
    } else if (t.phase === "result") {
      if (t.deadline !== null && now >= t.deadline) {
        t.phase = "idle";
        t.deadline = null;
        for (let i = 0; i < t.seats.length; i++) {
          const s = t.seats[i];
          if (!s) continue;
          s.locked = false;
          s.wager = null;
          s.stake = 0;
          s.payout = null;
          s.cash = null;
          if (s.leaving) {
            if (s.held != null && p.refund) {
              const back = p.refund(s.held);
              if (back > 0) m.credits.push({ uid: s.uid, amount: back });
            }
            t.seats[i] = null;
          }
        }
        continue;
      }
    }
    break;
  }
  // Stale players go (a locked wager in a round that is still running is theirs until it is paid).
  for (let i = 0; i < t.seats.length; i++) {
    const s = t.seats[i];
    if (!s || now - s.seenAt <= STALE_MS) continue;
    if (s.locked && t.phase !== "idle") continue;
    if (s.held != null && p.refund) {
      const back = p.refund(s.held);
      if (back > 0) m.credits.push({ uid: s.uid, amount: back });
    }
    t.seats[i] = null;
  }
  return m;
}

/* ------------------------------ what clients see ------------------------------ */

export interface SeatView {
  uid: number;
  name: string;
  locked: boolean;
  stake: number;
  wager: unknown;
  payout: number | null;
  cash: number | null;
  /** Bets carried between rounds (craps line bets). Public, like chips on a real table. */
  held: unknown;
}

export interface RoundView {
  game: string;
  /** Server time, so countdowns agree with the table's own deadlines. */
  now: number;
  you: number | null;
  phase: RoundState["phase"];
  deadline: number | null;
  round: number;
  seats: (SeatView | null)[];
  shared: unknown;
  outcome: unknown;
  startedAt: number | null;
  history: unknown[];
}

export function viewFor(t: RoundState, p: RoundPlugin, uid: number, now: number): RoundView {
  return {
    game: p.slug,
    now,
    you: seatOf(t, uid) < 0 ? null : seatOf(t, uid),
    phase: t.phase,
    deadline: t.deadline,
    round: t.round,
    seats: t.seats.map((s) => (s ? { uid: s.uid, name: s.name, locked: s.locked, stake: s.stake, wager: s.locked ? s.wager : null, payout: s.payout, cash: s.cash, held: s.held ?? null } : null)),
    shared: t.shared,
    outcome: t.phase === "run" ? null : t.outcome,
    startedAt: t.phase === "run" ? t.startedAt : null,
    history: t.history,
  };
}
