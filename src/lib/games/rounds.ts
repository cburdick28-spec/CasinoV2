import { baccaratHandTotal, buildDeck } from "../cards";
import type { Card } from "../types";
import { crashPointFrom, msUntilMultiplier, multiplierAt } from "./crash";
import { HORSES, runRace } from "./horses";
import { KENO_DRAW_COUNT, KENO_MAX_NUMBER, KENO_MAX_PICKS, multiplierFor } from "./keno";
import { evaluate as sicboEvaluate, type SicBoBetType } from "./sicbo";
import { WHEEL_ORDER, payoutFor } from "./wheel";
import type { Payment, RoundPlugin, Rng } from "./roundTable";

/**
 * The games that run on shared-round tables (see roundTable.ts). Each plugin says what a wager looks like, how the
 * round's outcome is drawn and what a wager pays. Payout rules are the same as the solo games' (the 2D pages' routes).
 */

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const int = (v: unknown) => Math.floor(Number(v));
const isAmount = (n: number) => Number.isFinite(n) && n >= 1;

/** A list of `{amount, ...}` bets (a slip). Returns the cleaned slip and total, or an error. */
function slip<T extends { amount: number }>(raw: unknown, key: string, max: number, clean: (b: Record<string, unknown>) => Omit<T, "amount"> | null, maxBet: number): { bets: T[]; total: number } | string {
  const list = rec(raw)[key];
  if (!Array.isArray(list) || list.length === 0) return "Place at least one bet";
  if (list.length > max) return `At most ${max} bets per round`;
  let total = 0;
  const bets: T[] = [];
  for (const item of list) {
    const b = rec(item);
    const amount = int(b.amount);
    if (!isAmount(amount)) return "Invalid bet amount";
    const c = clean(b);
    if (!c) return "Invalid bet";
    bets.push({ ...c, amount } as T);
    total += amount;
  }
  if (total > maxBet) return "That is over the table limit";
  return { bets, total };
}

/* ------------------------------- roulette ------------------------------- */

const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
export const rouletteColor = (n: number): "red" | "black" | "green" => (n === 0 ? "green" : RED.has(n) ? "red" : "black");
export type RouletteBetType = "straight" | "red" | "black" | "odd" | "even" | "low" | "high" | "dozen1" | "dozen2" | "dozen3" | "col1" | "col2" | "col3";
export interface RouletteBet {
  type: RouletteBetType;
  amount: number;
  number?: number;
}
const R_PAY: Record<RouletteBetType, number> = { straight: 35, red: 1, black: 1, odd: 1, even: 1, low: 1, high: 1, dozen1: 2, dozen2: 2, dozen3: 2, col1: 2, col2: 2, col3: 2 };
function rouletteWins(b: RouletteBet, n: number): boolean {
  switch (b.type) {
    case "straight": return n === b.number;
    case "red": return rouletteColor(n) === "red";
    case "black": return rouletteColor(n) === "black";
    case "odd": return n !== 0 && n % 2 === 1;
    case "even": return n !== 0 && n % 2 === 0;
    case "low": return n >= 1 && n <= 18;
    case "high": return n >= 19 && n <= 36;
    case "dozen1": return n >= 1 && n <= 12;
    case "dozen2": return n >= 13 && n <= 24;
    case "dozen3": return n >= 25 && n <= 36;
    case "col1": return n !== 0 && n % 3 === 1;
    case "col2": return n !== 0 && n % 3 === 2;
    case "col3": return n !== 0 && n % 3 === 0;
  }
}

export const roulette: RoundPlugin = {
  slug: "roulette",
  name: "\u{1F3A1} Roulette",
  seats: 5,
  betMs: 15000,
  resultMs: 7000,
  parse(raw, { maxBet }) {
    const r = slip<RouletteBet>(raw, "bets", 20, (b) => {
      const type = b.type as RouletteBetType;
      if (!(type in R_PAY)) return null;
      if (type !== "straight") return { type };
      const number = int(b.number);
      return Number.isInteger(number) && number >= 0 && number <= 36 ? { type, number } : null;
    }, maxBet);
    return typeof r === "string" ? r : { wager: { bets: r.bets }, stake: r.total };
  },
  draw: (rng) => ({ n: rng.int(0, 36) }),
  pay(wager, outcome) {
    const n = (outcome as { n: number }).n;
    let payout = 0;
    for (const b of (wager as { bets: RouletteBet[] }).bets) if (rouletteWins(b, n)) payout += b.amount + b.amount * R_PAY[b.type];
    return { payout };
  },
  summary: (o) => (o as { n: number }).n,
};

/* -------------------------------- wheel -------------------------------- */

export const wheel: RoundPlugin = {
  slug: "wheel",
  name: "\u{1F3A1} Wheel",
  seats: 5,
  betMs: 12000,
  resultMs: 7000,
  parse(raw, { maxBet }) {
    const amount = int(rec(raw).amount);
    if (!isAmount(amount)) return "Invalid bet amount";
    if (amount > maxBet) return "That is over the table limit";
    return { wager: { amount }, stake: amount };
  },
  draw(rng) {
    const index = rng.int(0, WHEEL_ORDER.length - 1);
    return { index, mult: WHEEL_ORDER[index] };
  },
  pay: (wager, outcome) => ({ payout: payoutFor((wager as { amount: number }).amount, (outcome as { mult: number }).mult) }),
  summary: (o) => (o as { mult: number }).mult,
};

/* -------------------------------- sic bo -------------------------------- */

interface SicBoSlipBet {
  type: SicBoBetType;
  number?: number;
  amount: number;
}
const SICBO_TYPES: SicBoBetType[] = ["big", "small", "anyTriple", "specificTriple", "number"];

export const sicbo: RoundPlugin = {
  slug: "sicbo",
  name: "\u{1F3B2} Sic Bo",
  seats: 5,
  betMs: 15000,
  resultMs: 6000,
  parse(raw, { maxBet }) {
    const r = slip<SicBoSlipBet>(raw, "bets", 12, (b) => {
      const type = b.type as SicBoBetType;
      if (!SICBO_TYPES.includes(type)) return null;
      if (type !== "number" && type !== "specificTriple") return { type };
      const number = int(b.number);
      return number >= 1 && number <= 6 ? { type, number } : null;
    }, maxBet);
    return typeof r === "string" ? r : { wager: { bets: r.bets }, stake: r.total };
  },
  draw: (rng) => ({ dice: [rng.int(1, 6), rng.int(1, 6), rng.int(1, 6)] }),
  pay(wager, outcome) {
    const dice = (outcome as { dice: number[] }).dice;
    let payout = 0;
    for (const b of (wager as { bets: SicBoSlipBet[] }).bets) payout += Math.floor(b.amount * sicboEvaluate({ type: b.type, number: b.number }, dice));
    return { payout };
  },
  summary: (o) => (o as { dice: number[] }).dice.reduce((a, b) => a + b, 0),
};

/* --------------------------------- keno --------------------------------- */

export const keno: RoundPlugin = {
  slug: "keno",
  name: "\u{1F3B1} Keno",
  seats: 5,
  betMs: 15000,
  resultMs: 8000,
  parse(raw, { maxBet }) {
    const w = rec(raw);
    const amount = int(w.amount);
    if (!isAmount(amount)) return "Invalid bet amount";
    if (amount > maxBet) return "That is over the table limit";
    const picks = [...new Set((Array.isArray(w.picks) ? w.picks : []).map((n) => int(n)))].sort((a, b) => a - b);
    if (picks.length < 1 || picks.length > KENO_MAX_PICKS) return `Pick between 1 and ${KENO_MAX_PICKS} numbers`;
    if (picks.some((n) => !Number.isInteger(n) || n < 1 || n > KENO_MAX_NUMBER)) return `Numbers must be between 1 and ${KENO_MAX_NUMBER}`;
    return { wager: { picks, amount }, stake: amount };
  },
  draw(rng) {
    const pool = Array.from({ length: KENO_MAX_NUMBER }, (_, i) => i + 1);
    return { drawn: rng.shuffle(pool).slice(0, KENO_DRAW_COUNT).sort((a, b) => a - b) };
  },
  pay(wager, outcome) {
    const w = wager as { picks: number[]; amount: number };
    const drawn = new Set((outcome as { drawn: number[] }).drawn);
    const hits = w.picks.filter((n) => drawn.has(n)).length;
    return { payout: Math.floor(w.amount * multiplierFor(w.picks.length, hits)) };
  },
  summary: (o) => (o as { drawn: number[] }).drawn.slice(0, 3),
};

/* ------------------------------- baccarat ------------------------------- */

type BacSide = "player" | "banker" | "tie";
const SIDES: BacSide[] = ["player", "banker", "tie"];

function bankerShouldDraw(bankerTotal: number, playerThird: number | null): boolean {
  if (playerThird === null) return bankerTotal <= 5;
  if (bankerTotal <= 2) return true;
  if (bankerTotal === 3) return playerThird !== 8;
  if (bankerTotal === 4) return playerThird >= 2 && playerThird <= 7;
  if (bankerTotal === 5) return playerThird >= 4 && playerThird <= 7;
  if (bankerTotal === 6) return playerThird === 6 || playerThird === 7;
  return false;
}

export const baccarat: RoundPlugin = {
  slug: "baccarat",
  name: "\u{1F0CF} Baccarat",
  seats: 5,
  betMs: 15000,
  resultMs: 8000,
  parse(raw, { maxBet }) {
    const w = rec(rec(raw).bets);
    const bets: Partial<Record<BacSide, number>> = {};
    let total = 0;
    for (const side of SIDES) {
      if (w[side] === undefined || w[side] === null || w[side] === 0) continue;
      const a = int(w[side]);
      if (!isAmount(a)) return "Invalid bet amount";
      bets[side] = a;
      total += a;
    }
    if (total < 1) return "Place at least one bet";
    if (total > maxBet) return "That is over the table limit";
    return { wager: { bets }, stake: total };
  },
  draw(rng) {
    const deck: Card[] = rng.shuffle(buildDeck());
    const player: Card[] = [deck.pop()!, deck.pop()!];
    const banker: Card[] = [deck.pop()!, deck.pop()!];
    let playerTotal = baccaratHandTotal(player);
    let bankerTotal = baccaratHandTotal(banker);
    let playerThird: number | null = null;
    if (!(playerTotal >= 8 || bankerTotal >= 8)) {
      if (playerTotal <= 5) {
        const card = deck.pop()!;
        player.push(card);
        playerThird = baccaratHandTotal([card]);
        playerTotal = baccaratHandTotal(player);
      }
      if (bankerShouldDraw(bankerTotal, playerThird)) {
        banker.push(deck.pop()!);
        bankerTotal = baccaratHandTotal(banker);
      }
    }
    const winner: BacSide = playerTotal > bankerTotal ? "player" : bankerTotal > playerTotal ? "banker" : "tie";
    return { player, banker, playerTotal, bankerTotal, winner };
  },
  pay(wager, outcome) {
    const bets = (wager as { bets: Partial<Record<BacSide, number>> }).bets;
    const winner = (outcome as { winner: BacSide }).winner;
    let payout = 0;
    let stake = 0;
    for (const side of SIDES) {
      const a = bets[side];
      if (!a) continue;
      stake += a;
      if (winner === side) payout += side === "player" ? a * 2 : side === "banker" ? Math.floor(a * 1.95) : a * 9;
      else if (winner === "tie" && side !== "tie") payout += a; // tie pushes player/banker bets
    }
    const pay: Payment = { payout, push: payout === stake };
    return pay;
  },
  summary: (o) => (o as { winner: BacSide }).winner,
};

/* ------------------------------- coin flip ------------------------------- */

export const coinflip: RoundPlugin = {
  slug: "coinflip",
  name: "\u{1FA99} Coin Flip",
  seats: 5,
  betMs: 12000,
  resultMs: 5000,
  parse(raw, { maxBet }) {
    const w = rec(raw);
    const amount = int(w.amount);
    if (!isAmount(amount)) return "Invalid bet amount";
    if (amount > maxBet) return "That is over the table limit";
    return { wager: { side: w.side === "tails" ? "tails" : "heads", amount }, stake: amount };
  },
  draw: (rng) => ({ result: rng.int(0, 1) === 0 ? "heads" : "tails" }),
  pay(wager, outcome) {
    const w = wager as { side: string; amount: number };
    return { payout: w.side === (outcome as { result: string }).result ? Math.floor(w.amount * 1.95) : 0 };
  },
  summary: (o) => (o as { result: string }).result,
};

/* ----------------------------- horse racing ----------------------------- */

interface HorseBet {
  horse: number;
  amount: number;
}

export const horseRacing: RoundPlugin = {
  slug: "horse-racing",
  name: "\u{1F407} Horse Racing",
  seats: 5,
  betMs: 18000,
  resultMs: 14000,
  parse(raw, { maxBet }) {
    const r = slip<HorseBet>(raw, "bets", 6, (b) => {
      const horse = int(b.horse);
      return Number.isInteger(horse) && horse >= 0 && horse < HORSES.length ? { horse } : null;
    }, maxBet);
    return typeof r === "string" ? r : { wager: { bets: r.bets }, stake: r.total };
  },
  draw: (rng) => runRace(rng.int),
  pay(wager, outcome) {
    const winner = (outcome as { winnerIdx: number }).winnerIdx;
    let payout = 0;
    for (const b of (wager as { bets: HorseBet[] }).bets) if (b.horse === winner) payout += Math.floor(b.amount * HORSES[b.horse].odds);
    return { payout };
  },
  summary: (o) => (o as { winnerIdx: number }).winnerIdx,
};

/* --------------------------------- craps --------------------------------- */

const ODDS_PAYOUT: Record<number, number> = { 4: 2, 10: 2, 5: 1.5, 9: 1.5, 6: 1.2, 8: 1.2 };
const ODDS_CAP = 5; // odds can be at most five times the line bet
interface CrapsHeld {
  line: number;
  odds: number;
}
interface CrapsWager {
  pass: number;
  field: number;
  odds: number;
}
interface CrapsShared {
  point: number | null;
}

export const craps: RoundPlugin = {
  slug: "craps",
  name: "\u{1F3B2} Craps",
  seats: 5,
  betMs: 15000,
  resultMs: 5000,
  init: (): CrapsShared => ({ point: null }),
  parse(raw, { shared, held, maxBet }) {
    const w = rec(raw);
    const point = (shared as CrapsShared).point;
    const h = held as CrapsHeld | null;
    const pass = w.pass ? int(w.pass) : 0;
    const field = w.field ? int(w.field) : 0;
    const odds = w.odds ? int(w.odds) : 0;
    for (const n of [pass, field, odds]) if (!Number.isInteger(n) || n < 0) return "Invalid bet amount";
    if (pass > 0 && (point !== null || h)) return "The pass line only takes bets on the come-out roll";
    if (odds > 0 && (point === null || !h)) return "Odds need a pass line bet and a point";
    if (h && odds > 0 && h.odds + odds > h.line * ODDS_CAP) return `Odds can be at most ${ODDS_CAP}x your pass line bet`;
    const stake = pass + field + odds;
    if (stake === 0 && !h) return "Place a bet";
    if (stake > maxBet) return "That is over the table limit";
    return { wager: { pass, field, odds } satisfies CrapsWager, stake };
  },
  draw: (rng) => {
    const dice = [rng.int(1, 6), rng.int(1, 6)];
    return { dice, total: dice[0] + dice[1] };
  },
  pay(wager, outcome, shared, held) {
    const w = (wager as CrapsWager | null) ?? { pass: 0, field: 0, odds: 0 }; // a held line bet is still paid if its owner didn't lock
    const total = (outcome as { total: number }).total;
    const point = (shared as CrapsShared).point;
    let payout = 0;
    // Field: one roll. 2 and 12 pay 2:1, 3 4 9 10 11 pay 1:1.
    if (w.field > 0) {
      if (total === 2 || total === 12) payout += w.field * 3;
      else if ([3, 4, 9, 10, 11].includes(total)) payout += w.field * 2;
    }
    let line = 0;
    let odds = 0;
    let carry: CrapsHeld | null = null;
    if (point === null) {
      if (w.pass > 0) {
        line = w.pass;
        if (total === 7 || total === 11) payout += w.pass * 2;
        else if (total === 2 || total === 3 || total === 12) payout += 0; // craps: the line bet loses
        else carry = { line: w.pass, odds: 0 };
      }
    } else {
      const h = held as CrapsHeld | null;
      if (h) {
        line = h.line;
        odds = h.odds + w.odds;
        if (total === point) payout += h.line * 2 + odds + Math.floor(odds * (ODDS_PAYOUT[point] ?? 1));
        else if (total === 7) payout += 0;
        else carry = { line: h.line, odds };
      }
    }
    return { payout, held: carry, bet: line + odds + w.field };
  },
  next(outcome, shared) {
    const total = (outcome as { total: number }).total;
    const point = (shared as CrapsShared).point;
    if (point === null) return { point: [4, 5, 6, 8, 9, 10].includes(total) ? total : null } satisfies CrapsShared;
    return { point: total === point || total === 7 ? null : point } satisfies CrapsShared;
  },
  summary: (o) => (o as { total: number }).total,
  refund: (held) => {
    const h = held as CrapsHeld | null;
    return h ? h.line + h.odds : 0;
  },
};

/* --------------------------------- crash --------------------------------- */

const LAUNCH_MS = 2000;
interface CrashHidden {
  crashPoint: number;
}

export const crash: RoundPlugin = {
  slug: "crash",
  name: "\u{1F680} Crash",
  seats: 5,
  betMs: 12000,
  resultMs: 5000,
  parse(raw, { maxBet }) {
    const amount = int(rec(raw).amount);
    if (!isAmount(amount)) return "Invalid bet amount";
    if (amount > maxBet) return "That is over the table limit";
    return { wager: { amount }, stake: amount };
  },
  draw: () => null,
  pay: () => ({ payout: 0 }),
  summary: (o) => (o as { crashPoint: number }).crashPoint,
  live: {
    begin: (rng: Rng): CrashHidden => ({ crashPoint: crashPointFrom(rng.float()) }),
    // The multiplier sits at 1.00x for LAUNCH_MS, then climbs; the engine's `startedAt` is the moment of launch.
    endsAt: (hidden, startedAt) => startedAt + LAUNCH_MS + msUntilMultiplier((hidden as CrashHidden).crashPoint),
    cash(stake, hidden, startedAt, now) {
      const cp = (hidden as CrashHidden).crashPoint;
      const mult = multiplierAt(Math.max(0, now - startedAt - LAUNCH_MS));
      if (now >= startedAt + LAUNCH_MS + msUntilMultiplier(cp) || mult >= cp) return null;
      return { payout: Math.floor(stake * mult), mult, ach: mult >= 10 ? ["crash_10x"] : undefined };
    },
    finish: (hidden) => ({ crashPoint: (hidden as CrashHidden).crashPoint }),
  },
};

export const ROUND_PLUGINS: Record<string, RoundPlugin> = {
  roulette,
  wheel,
  sicbo,
  keno,
  baccarat,
  coinflip,
  "horse-racing": horseRacing,
  craps,
  crash,
};

export const CRASH_LAUNCH_MS = LAUNCH_MS;
