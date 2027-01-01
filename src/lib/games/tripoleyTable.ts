import { RANKS, RANK_VALUE, SUITS, SUIT_SYMBOL } from "../cards";
import { compareScores, evaluateHand, handName } from "../poker";
import type { Card, Rank, Suit } from "../types";
import { STALE_MS, noMoney, type Money, type Rng } from "./roundTable";

/**
 * TRIPOLEY (a.k.a. Three-in-One / Michigan Rummy), for up to five people at one table, bots filling the empty seats.
 *
 * THIS FILE IS THE CONTRACT between the engine, the server route and the client. The exported constants, the `Phase`/`Space`
 * types, the `viewFor` return type (`TripoleyView`) and the action names are frozen: additive changes only. Everything else
 * (the internals of `TripoleyState`, helper functions) belongs to the engine author.
 *
 * Rules implemented (pagat.com "Three in One", with the house choices noted):
 *  - Board: nine spaces A♥ K♥ Q♥ J♥ 10♥ K-Q♥ 8-9-10 (`S`) kitty pot. Each deal EVERY player puts one chip (CHIP dollars) on
 *    each space (ANTE = 9 chips). Unclaimed chips stay on the board and grow (a progressive jackpot, it is never paid out
 *    to the house).
 *  - Deal: one card at a time clockwise from the dealer's left into one hand per player plus a SPARE hand nobody owns. At
 *    least MIN_PLAYERS play: the bots fill empty seats. The dealer (button rotates) may SWAP hands with the unseen spare or keep
 *    (no auction). The dealer's own cards stay hidden from the dealer until they decide.
 *  - Stage 1, pay cards: holders of A♥ K♥ Q♥ J♥ 10♥ take those spaces, the holder of both K♥ and Q♥ also takes K-Q, anybody
 *    holding 8-9-10 of one suit takes `S` (several holders split equally, the remainder stays). Resolved automatically.
 *  - Stage 2, poker: each player picks exactly five cards from their hand (auto = best five on timeout), then ONE betting
 *    round from the dealer's left: check/bet, then fold/call/raise until everyone left has put in the same. Bets go to the pot
 *    space. Nobody can bet more than the smallest stack among the players still in (table stakes without side pots). Best five
 *    takes the pot (ties split, odd chips stay on the pot space). Everyone else's five stay hidden unless it reaches a showdown.
 *  - Stage 3, Michigan: all cards back in the hands. The poker winner leads (first winner clockwise from the dealer's left on a
 *    tie): they choose a suit and must lead the LOWEST card they hold in it. The holder of the next card up in that suit must
 *    play it (automatically, paced by PLAY_MS), on up to the ace or a stop (next card is in the spare hand or already played).
 *    Whoever played the ace/stop leads again in any suit except the one just played; if they only hold that suit the lead
 *    passes clockwise; if nobody can lead the deal ends BLOCKED: everyone puts $CHIP per card left into the kitty. The first
 *    player to run out of cards ends the deal at once and takes the whole kitty plus $CHIP per card still held by each other
 *    player (limited by what each of them has).
 *  - Money: chips only cross the casino balance at the door, exactly like pokerTable.ts: `buyin` debits the player's balance,
 *    standing up / being stale hands the stack back via Money.credits. Bots have an endless stack, are never in Money, and
 *    what they win just leaves the game. A player who can't cover a full ANTE sits out until they top up.
 */

export const SEATS = 5;
/** Bots fill the table up to this many players when fewer humans are in the deal. */
export const MIN_PLAYERS = 4;
export const CHIP = 5;
export const SPACES = ["A", "K", "Q", "J", "T", "KQ", "S", "kitty", "pot"] as const;
export type Space = (typeof SPACES)[number];
export const SPACE_LABEL: Record<Space, string> = { A: "A\u2665", K: "K\u2665", Q: "Q\u2665", J: "J\u2665", T: "10\u2665", KQ: "K-Q\u2665", S: "8-9-10", kitty: "Kitty", pot: "Pot" };
export const ANTE = SPACES.length * CHIP;
export const MIN_BUYIN = 300;
export const MAX_BUYIN = 3000;

export const START_MS = 3000;
export const SWAP_MS = 10000;
export const PICK_MS = 25000;
export const BET_MS = 20000;
export const SHOWDOWN_MS = 6000;
export const LEAD_MS = 15000;
/** Pause between automatic Michigan plays, so everyone can follow the sequence. */
export const PLAY_MS = 1100;
export const RESULT_MS = 8000;
export const BOT_MS = 1200;
export const MAX_TIMEOUTS = 2;
/** An uncontested poker pot (everybody else folded) is shown for less time than a showdown. */
export const UNCONTESTED_MS = 2500;
/** Bots never run out: they are topped up to this at every deal, and the difference is tracked in `TripoleyState.house`. */
export const BOT_STACK = 100000;
export const BOT_NAMES = ["Ace", "Duke", "Lucky", "Rosie", "Sly"];

export type Phase = "wait" | "swap" | "pick" | "bet" | "showdown" | "michigan" | "result";
/** Action names the route accepts (besides join/leave/buyin). `pick` carries `{cards: Card[5]}`, `raise` carries `{amount}` (the total bet this round), `lead` carries `{suit}`. */
export const ACTIONS = ["join", "leave", "buyin", "swap", "keep", "pick", "autopick", "fold", "check", "call", "raise", "lead"] as const;
export type ActionName = (typeof ACTIONS)[number];

/** What each player may see of a seat. Hidden cards are `null` placeholders so the client knows how many there are. */
export interface TSeatView {
  uid: number;
  name: string;
  bot: boolean;
  stack: number;
  /** Dealt into the current deal. */
  inDeal: boolean;
  /** Poker betting: chips put in this round / in the whole betting. */
  bet: number;
  total: number;
  folded: boolean;
  /** Has chosen their five for the poker stage. */
  ready: boolean;
  last: string | null;
  /** Dollars won in the last finished deal minus what they paid (net), null until the deal is over. */
  net: number | null;
  handName: string | null;
  dealer: boolean;
  /** It is this seat's turn to decide (swap, bet, or lead). */
  turn: boolean;
  cardsLeft: number;
  /** Your own hand, sorted by suit then rank; others: `null`s (or cards once revealed: none until `result`). */
  hand: (Card | null)[];
  /** The five chosen for poker: yours always; others' only after a showdown (contenders) ; `null`s otherwise. */
  five: (Card | null)[];
}

export interface PayLine {
  space: Space;
  seat: number;
  amount: number;
  /** e.g. "A\u2665" or "8-9-10 (\u2660)". */
  card: string;
}

export interface TripoleyView {
  game: "tripoley";
  now: number;
  you: number | null;
  phase: Phase;
  deal: number;
  dealer: number;
  /** wait: next deal; swap/pick/bet/michigan: the current player's clock (or the next auto-play); showdown/result: when it clears. */
  deadline: number | null;
  /** Dollars on each space of the board. */
  board: Record<Space, number>;
  seats: (TSeatView | null)[];
  /** Stage 1 results of the current deal. */
  pays: PayLine[];
  /** Poker: what you still need to put in to stay (0 if not your turn), the smallest legal total bet (raise-to) and the cap (raise-to). */
  toCall: number;
  currentBet: number;
  minRaiseTo: number;
  maxRaiseTo: number;
  pokerWinners: { seat: number; amount: number; hand: string | null }[];
  /** Michigan: every card played so far in order (public), the run in progress, the last play. */
  played: Card[];
  run: { suit: Suit | null; cards: Card[] };
  lastPlay: { seat: number; card: Card } | null;
  /** When it is YOUR lead: the suits you may lead and the card that would be led. */
  leadOptions: { suit: Suit; card: Card }[] | null;
  /** Seat due to lead (or -1). */
  toLead: number;
  /** How the deal ended (result phase): who went out / blocked, and what it paid. */
  outcome: { kind: "out" | "blocked"; seat: number | null; amount: number } | null;
  /** The spare hand, shown once the deal is over. */
  spare: Card[] | null;
  history: string[];
  config: { chip: number; ante: number; buyin: [number, number]; minPlayers: number };
}


/* ------------------------------ state ------------------------------ */

export interface TSeat {
  uid: number;
  name: string;
  seenAt: number;
  bot: boolean;
  /** Chips behind, in dollars. */
  stack: number;
  /** Dealt into the current deal. */
  inDeal: boolean;
  hand: Card[];
  /** The five picked for the poker stage (null until picked). */
  five: Card[] | null;
  /** Poker betting: put in this round / in the whole betting. */
  bet: number;
  total: number;
  folded: boolean;
  acted: boolean;
  /** Raises made this round (bots raise at most once). */
  raises: number;
  /** Stood up while in a deal: their stack is already back in their balance, the seat plays itself out and goes at the end. */
  leaving: boolean;
  timeouts: number;
  last: string | null;
  handName: string | null;
  /** Five turned over at the showdown. */
  shown: boolean;
  /** Dollars put in / received during this deal (for the history and stats). */
  paid: number;
  got: number;
  net: number | null;
}

export interface PokerWin {
  seat: number;
  amount: number;
  hand: string | null;
}

/**
 * The whole table. Board chips (the nine spaces) are kept across deals: whatever nobody claims stays on the layout and grows,
 * like a progressive jackpot. It never goes back to the house, not even when everybody leaves (the next people who sit down
 * play for it). `house` is the chips bots have put into the system (their stacks are endless), so
 *   sum(all stacks) + sum(board) === sum(human buy-ins) - sum(human credits) + house
 * holds after every step (the proof script checks it).
 */
export interface TripoleyState {
  phase: Phase;
  deal: number;
  dealer: number;
  seats: (TSeat | null)[];
  /** Server only until the deal is over. */
  spare: Card[];
  board: Record<Space, number>;
  /** In-deal seats clockwise from the dealer's left (the dealer is last). */
  order: number[];
  pays: PayLine[];
  toAct: number;
  currentBet: number;
  lastRaise: number;
  /** When the next thing happens: a clock running out on a human, or a bot / automatic play being due. */
  deadline: number | null;
  pokerWinners: PokerWin[];
  /** Who leads Michigan first. */
  pokerLeader: number;
  played: Card[];
  run: { suit: Suit | null; cards: Card[] };
  lastPlay: { seat: number; card: Card } | null;
  /** Michigan: waiting for a lead, or for the holder of `need` to play it. */
  mode: "lead" | "play" | "";
  toLead: number;
  banSuit: Suit | null;
  need: Card | null;
  outcome: { kind: "out" | "blocked"; seat: number | null; amount: number } | null;
  history: string[];
  house: number;
}

const emptyBoard = () => Object.fromEntries(SPACES.map((sp) => [sp, 0])) as Record<Space, number>;

export function newTable(): TripoleyState {
  return {
    phase: "wait",
    deal: 0,
    dealer: -1,
    seats: Array.from({ length: SEATS }, () => null),
    spare: [],
    board: emptyBoard(),
    order: [],
    pays: [],
    toAct: -1,
    currentBet: 0,
    lastRaise: 0,
    deadline: null,
    pokerWinners: [],
    pokerLeader: -1,
    played: [],
    run: { suit: null, cards: [] },
    lastPlay: null,
    mode: "",
    toLead: -1,
    banSuit: null,
    need: null,
    outcome: null,
    history: [],
    house: 0,
  };
}

/* ------------------------------ small helpers ------------------------------ */

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

const rv = (c: Card) => RANK_VALUE[c.rank];
const same = (a: Card, b: Card) => a.rank === b.rank && a.suit === b.suit;
const sortHand = (h: Card[]) => h.sort((a, b) => SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit) || rv(a) - rv(b));
const nulls = (n: number): null[] => Array.from({ length: n }, () => null);

const seatOf = (t: TripoleyState, uid: number) => t.seats.findIndex((s) => !!s && !s.leaving && s.uid === uid);
const isAuto = (s: TSeat) => s.bot || s.leaving;
/** A deal is running (chips of the seats in it are tied up). */
const inProgress = (t: TripoleyState) => t.phase !== "wait" && t.phase !== "result";
const contenders = (t: TripoleyState) => t.order.filter((i) => !t.seats[i]!.folded);
const hasHumans = (t: TripoleyState) => t.seats.some((s) => !!s && !s.bot && !s.leaving);

/** Next seat clockwise after index `from` (exclusive) among `list` (clockwise from the dealer's left); -1 if none. */
function nextIn(t: TripoleyState, from: number, pred: (s: TSeat, i: number) => boolean): number {
  const n = t.order.length;
  const at = t.order.indexOf(from);
  for (let k = 1; k <= n; k++) {
    const i = t.order[(((at < 0 ? -1 : at) + k) % n + n) % n];
    if (pred(t.seats[i]!, i)) return i;
  }
  return -1;
}

const delay = (s: TSeat, humanMs: number) => (isAuto(s) ? BOT_MS : humanMs);

function newSeat(uid: number, name: string, now: number, bot = false): TSeat {
  return {
    uid,
    name,
    seenAt: now,
    bot,
    stack: bot ? BOT_STACK : 0,
    inDeal: false,
    hand: [],
    five: null,
    bet: 0,
    total: 0,
    folded: false,
    acted: false,
    raises: 0,
    leaving: false,
    timeouts: 0,
    last: null,
    handName: null,
    shown: false,
    paid: 0,
    got: 0,
    net: null,
  };
}


/* ------------------------------ sitting down and leaving ------------------------------ */

export function join(t: TripoleyState, uid: number, name: string, want: number, now: number): Result<{ seat: number }> {
  const had = seatOf(t, uid);
  if (had >= 0) return { ok: true, seat: had };
  const order = Array.from({ length: SEATS }, (_, k) => k).sort((a, b) => Math.abs(a - want) - Math.abs(b - want) || a - b);
  let free = order.find((k) => !t.seats[k]);
  if (free === undefined) {
    // between deals (not while the result is on show) a bot gives up its seat
    if (t.phase === "wait") free = order.find((k) => t.seats[k]?.bot);
    if (free === undefined) return fail("The table is full, a bot leaves after this deal");
    const b = t.seats[free]!;
    t.house -= b.stack;
    t.seats[free] = null;
  }
  t.seats[free] = newSeat(uid, name, now);
  return { ok: true, seat: free };
}

/** Takes chips to the table (the caller has checked the balance). Not while the seat's chips are tied up in a deal. */
export function buyin(t: TripoleyState, uid: number, amount: number): Result<{ money: Money }> {
  const i = seatOf(t, uid);
  if (i < 0) return fail("Take a seat first");
  const s = t.seats[i]!;
  const a = Math.floor(Number(amount));
  if (!Number.isFinite(a) || a < 1) return fail("Invalid buy-in");
  if (a % CHIP !== 0) return fail(`Buy-ins go in whole $${CHIP} chips`);
  if (inProgress(t) && s.inDeal) return fail("Wait for this deal to finish");
  if (s.stack === 0 && a < MIN_BUYIN) return fail(`The minimum buy-in is $${MIN_BUYIN}`);
  if (s.stack + a > MAX_BUYIN) return fail(`The most you can have at this table is $${MAX_BUYIN}`);
  s.stack += a;
  const m = noMoney();
  m.debit = { uid, amount: a };
  return { ok: true, money: m };
}

/**
 * Takes a human off the table: their stack goes back to their balance at once. If they are in the deal they become a "ghost":
 * they fold out of the poker, their hand plays itself like a bot's, and the seat goes when the deal is over.
 */
function dropPlayer(t: TripoleyState, i: number, m: Money, now: number) {
  const s = t.seats[i]!;
  // (while the result is on show the seat stays too, so the result stays readable for everybody)
  if (!(t.phase !== "wait" && s.inDeal)) {
    if (s.stack > 0) m.credits.push({ uid: s.uid, amount: s.stack });
    t.seats[i] = null;
    return;
  }
  s.leaving = true;
  if (s.stack > 0) {
    m.credits.push({ uid: s.uid, amount: s.stack });
    s.stack = 0;
  }
  // whatever was waiting for them now happens straight away
  if (t.phase === "swap" && t.dealer === i) t.deadline = Math.min(t.deadline ?? now, now);
  else if (t.phase === "pick") {
    if (!s.five) s.five = bestFive(s.hand);
    if (allReady(t)) beginBet(t, now, m);
  } else if (t.phase === "bet") {
    if (!s.folded) {
      s.folded = true;
      s.acted = true;
      s.last = "fold";
      const cont = contenders(t);
      if (cont.length === 1) uncontested(t, cont[0], now, m);
      else if (t.toAct === i) advanceBet(t, i, now, m);
    }
  } else if (t.phase === "michigan" && t.mode === "lead" && t.toLead === i) t.deadline = Math.min(t.deadline ?? now, now);
}

export function leave(t: TripoleyState, uid: number, now: number): Money {
  const m = noMoney();
  const i = seatOf(t, uid);
  if (i >= 0) dropPlayer(t, i, m, now);
  return m;
}

/* ------------------------------ bots ------------------------------ */

function addBots(t: TripoleyState, n: number, now: number) {
  const free = Array.from({ length: SEATS }, (_, k) => k)
    .filter((k) => !t.seats[k])
    .sort((a, b) => Math.abs(a - 2) - Math.abs(b - 2) || a - b);
  for (const k of free.slice(0, n)) {
    t.seats[k] = newSeat(-(k + 1), BOT_NAMES[k] ?? `Bot ${k + 1}`, now, true);
    t.house += BOT_STACK;
  }
}

function removeBots(t: TripoleyState) {
  for (let k = 0; k < SEATS; k++) {
    const s = t.seats[k];
    if (s?.bot) {
      t.house -= s.stack;
      t.seats[k] = null;
    }
  }
}

/** The best five cards of a hand (by poker rank). */
function bestFive(hand: Card[]): Card[] {
  if (hand.length <= 5) return [...hand];
  let best: Card[] = hand.slice(0, 5);
  let bestScore = evaluateHand(best);
  const idx = [0, 1, 2, 3, 4];
  const n = hand.length;
  for (;;) {
    const combo = idx.map((k) => hand[k]);
    const sc = evaluateHand(combo);
    if (compareScores(sc, bestScore) > 0) {
      best = combo;
      bestScore = sc;
    }
    let k = 4;
    while (k >= 0 && idx[k] === n - 5 + k) k--;
    if (k < 0) break;
    idx[k]++;
    for (let j = k + 1; j < 5; j++) idx[j] = idx[j - 1] + 1;
  }
  return sortHand([...best]);
}

/* ------------------------------ starting a deal ------------------------------ */

/** Humans who can cover the ante, and whether a deal is possible with the bots that would fit. */
function dealPlan(t: TripoleyState): { humans: number[]; bots: number } | null {
  const humans = t.seats.flatMap((s, i) => (s && !s.bot && !s.leaving && s.stack >= ANTE ? [i] : []));
  if (humans.length === 0) return null;
  const taken = t.seats.filter((s) => !!s && !s.bot).length;
  const bots = Math.min(Math.max(0, MIN_PLAYERS - humans.length), SEATS - taken);
  if (humans.length + bots < 2) return null;
  return { humans, bots };
}

function startDeal(t: TripoleyState, rng: Rng, at: number) {
  const plan = dealPlan(t);
  if (!plan) {
    t.phase = "wait";
    t.deadline = null;
    return;
  }
  removeBots(t);
  addBots(t, plan.bots, at);
  t.deal += 1;
  t.pays = [];
  t.pokerWinners = [];
  t.pokerLeader = -1;
  t.played = [];
  t.run = { suit: null, cards: [] };
  t.lastPlay = null;
  t.mode = "";
  t.toLead = -1;
  t.banSuit = null;
  t.need = null;
  t.outcome = null;
  t.toAct = -1;
  t.currentBet = 0;
  t.lastRaise = 0;
  for (let i = 0; i < SEATS; i++) {
    const s = t.seats[i];
    if (!s) continue;
    s.inDeal = s.bot || plan.humans.includes(i);
    s.hand = [];
    s.five = null;
    s.bet = 0;
    s.total = 0;
    s.folded = false;
    s.acted = false;
    s.raises = 0;
    s.last = null;
    s.handName = null;
    s.shown = false;
    s.paid = 0;
    s.got = 0;
    s.net = null;
  }
  // the dealer moves clockwise each deal
  let dealer = -1;
  for (let k = 1; k <= SEATS; k++) {
    const i = (((t.dealer + k) % SEATS) + SEATS) % SEATS;
    if (t.seats[i]?.inDeal) {
      dealer = i;
      break;
    }
  }
  t.dealer = dealer;
  t.order = [];
  for (let k = 1; k <= SEATS; k++) {
    const i = (dealer + k) % SEATS;
    if (t.seats[i]?.inDeal) t.order.push(i);
  }
  // everybody puts one chip on each of the nine spaces
  for (const i of t.order) {
    const s = t.seats[i]!;
    s.stack -= ANTE;
    s.paid += ANTE;
    for (const sp of SPACES) t.board[sp] += CHIP;
  }
  // one card at a time clockwise from the dealer's left; the spare hand is last in the rotation
  // an ordered deck through the route's shuffle (buildDeck() shuffles with its own randomness, which would defeat the seeded rng)
  const deck = rng.shuffle(SUITS.flatMap((suit) => RANKS.map((rank): Card => ({ rank, suit }))));
  const hands: Card[][] = Array.from({ length: t.order.length + 1 }, () => []);
  deck.forEach((c, k) => hands[k % hands.length].push(c));
  t.order.forEach((i, k) => (t.seats[i]!.hand = sortHand(hands[k])));
  t.spare = sortHand(hands[t.order.length]);
  t.phase = "swap";
  t.deadline = at + delay(t.seats[dealer]!, SWAP_MS);
}

/* ------------------------------ stage 1: the pay cards ------------------------------ */

function resolvePays(t: TripoleyState) {
  t.pays = [];
  const holder = (c: Card) => t.order.find((i) => t.seats[i]!.hand.some((h) => same(h, c))) ?? -1;
  const pay = (space: Space, seat: number, amount: number, card: string) => {
    if (amount <= 0) return;
    const s = t.seats[seat]!;
    s.stack += amount;
    s.got += amount;
    t.board[space] -= amount;
    t.pays.push({ space, seat, amount, card });
  };
  const singles: [Space, Rank][] = [
    ["A", "A"],
    ["K", "K"],
    ["Q", "Q"],
    ["J", "J"],
    ["T", "10"],
  ];
  for (const [space, rank] of singles) {
    const i = holder({ rank, suit: "H" });
    if (i >= 0) pay(space, i, t.board[space], SPACE_LABEL[space]);
  }
  const k = holder({ rank: "K", suit: "H" });
  if (k >= 0 && k === holder({ rank: "Q", suit: "H" })) pay("KQ", k, t.board.KQ, SPACE_LABEL.KQ);
  // 8-9-10 of one suit: everybody holding one shares the space in whole chips, the remainder stays
  const winners: { seat: number; suit: Suit }[] = [];
  for (const i of t.order) {
    const h = t.seats[i]!.hand;
    const suit = SUITS.find((su) => ["8", "9", "10"].every((r) => h.some((c) => c.suit === su && c.rank === r)));
    if (suit) winners.push({ seat: i, suit });
  }
  if (winners.length > 0) {
    const share = Math.floor(t.board.S / CHIP / winners.length) * CHIP;
    for (const w of winners) pay("S", w.seat, share, `8-9-10 (${SUIT_SYMBOL[w.suit]})`);
  }
}

function afterSwap(t: TripoleyState, at: number, m: Money) {
  resolvePays(t);
  t.phase = "pick";
  t.deadline = at + PICK_MS;
  for (const i of t.order) {
    const s = t.seats[i]!;
    if (isAuto(s) && !s.five) s.five = bestFive(s.hand);
  }
  if (allReady(t)) beginBet(t, at, m);
}

const allReady = (t: TripoleyState) => t.order.every((i) => !!t.seats[i]!.five);

/* ------------------------------ stage 2: poker ------------------------------ */

/** The most anybody can have in the betting this round (the smallest stack among those still in), so nobody is ever short. */
function capOf(t: TripoleyState): number {
  let cap = Infinity;
  for (const i of contenders(t)) {
    const s = t.seats[i]!;
    cap = Math.min(cap, s.bet + s.stack);
  }
  return Number.isFinite(cap) ? Math.floor(cap / CHIP) * CHIP : 0;
}

const minRaiseTo = (t: TripoleyState) => Math.min(t.currentBet + Math.max(CHIP, t.lastRaise), capOf(t));

function beginBet(t: TripoleyState, at: number, m: Money) {
  t.phase = "bet";
  t.currentBet = 0;
  t.lastRaise = 0;
  for (const i of t.order) {
    const s = t.seats[i]!;
    s.bet = 0;
    s.acted = false;
    s.raises = 0;
    s.last = null;
    // somebody who already stood up forfeits the pot (their chips are gone); their hand still plays Michigan
    if (s.leaving) {
      s.folded = true;
      s.acted = true;
      s.last = "fold";
    }
  }
  const cont = contenders(t);
  if (cont.length <= 1) {
    uncontested(t, cont[0] ?? t.order[0], at, m);
    return;
  }
  if (capOf(t) <= 0) {
    showdown(t, at, m); // somebody has no chips left: nothing to bet about
    return;
  }
  t.toAct = cont[0];
  t.deadline = at + delay(t.seats[cont[0]]!, BET_MS);
}

function advanceBet(t: TripoleyState, from: number, at: number, m: Money) {
  const cont = contenders(t);
  if (cont.length === 1) {
    uncontested(t, cont[0], at, m);
    return;
  }
  const next = nextIn(t, from, (s) => !s.folded && (!s.acted || s.bet !== t.currentBet));
  if (next < 0) {
    showdown(t, at, m);
    return;
  }
  t.toAct = next;
  t.deadline = at + delay(t.seats[next]!, BET_MS);
}

type BetKind = "fold" | "check" | "call" | "raise";

function applyBet(t: TripoleyState, i: number, kind: BetKind, to: number, at: number, m: Money) {
  const s = t.seats[i]!;
  s.acted = true;
  if (kind === "fold") {
    s.folded = true;
    s.last = "fold";
  } else if (kind === "check") {
    s.last = "check";
  } else {
    const target = kind === "call" ? t.currentBet : to;
    const put = target - s.bet;
    s.stack -= put;
    s.bet = target;
    s.total += put;
    s.paid += put;
    t.board.pot += put;
    if (kind === "call") s.last = `call ${put}`;
    else {
      s.last = t.currentBet === 0 ? `bet ${target}` : `raise to ${target}`;
      t.lastRaise = target - t.currentBet;
      t.currentBet = target;
      s.raises += 1;
      for (const o of t.seats) if (o && o !== s && o.inDeal && !o.folded) o.acted = false;
    }
  }
  advanceBet(t, i, at, m);
}

function botBet(t: TripoleyState, i: number, at: number, m: Money) {
  const s = t.seats[i]!;
  const toCall = t.currentBet - s.bet;
  const cap = capOf(t);
  const score = evaluateHand(s.five!);
  const cat = score[0];
  const canRaise = cap > t.currentBet && s.raises < 1;
  const step = Math.max(CHIP, t.lastRaise);
  if (canRaise && (cat >= 2 || (cat === 1 && score[1] >= 11 && toCall === 0))) {
    const size = cat >= 2 ? step * cat : step;
    applyBet(t, i, "raise", Math.min(cap, Math.max(minRaiseTo(t), t.currentBet + size)), at, m);
    return;
  }
  if (toCall === 0) {
    applyBet(t, i, "check", 0, at, m);
    return;
  }
  const limit = cat === 0 ? 2 * CHIP : cat === 1 ? (score[1] >= 10 ? 6 * CHIP : 3 * CHIP) : Infinity;
  applyBet(t, i, toCall <= limit ? "call" : "fold", 0, at, m);
}

function uncontested(t: TripoleyState, winner: number, at: number, m: Money) {
  void m;
  const s = t.seats[winner]!;
  const amount = t.board.pot;
  t.board.pot = 0;
  s.stack += amount;
  s.got += amount;
  t.pokerWinners = [{ seat: winner, amount, hand: null }];
  t.pokerLeader = winner;
  t.phase = "showdown";
  t.toAct = -1;
  t.deadline = at + UNCONTESTED_MS;
}

function showdown(t: TripoleyState, at: number, m: Money) {
  void m;
  const cont = contenders(t);
  const score = new Map(cont.map((i) => [i, evaluateHand(t.seats[i]!.five!)] as const));
  let best = score.get(cont[0])!;
  for (const i of cont) if (compareScores(score.get(i)!, best) > 0) best = score.get(i)!;
  const winners = cont.filter((i) => compareScores(score.get(i)!, best) === 0);
  // whole chips only; an odd chip stays on the pot space for the next deal
  const share = Math.floor(t.board.pot / CHIP / winners.length) * CHIP;
  t.pokerWinners = winners.map((i) => ({ seat: i, amount: share, hand: handName(best) }));
  for (const i of winners) {
    const s = t.seats[i]!;
    s.stack += share;
    s.got += share;
    t.board.pot -= share;
  }
  for (const i of cont) {
    const s = t.seats[i]!;
    s.shown = true;
    s.handName = handName(score.get(i)!);
  }
  t.pokerLeader = winners[0];
  t.phase = "showdown";
  t.toAct = -1;
  t.deadline = at + SHOWDOWN_MS;
}

/* ------------------------------ stage 3: Michigan ------------------------------ */

const lowest = (hand: Card[], suit: Suit) => hand.filter((c) => c.suit === suit).sort((a, b) => rv(a) - rv(b))[0];

function leadOptionsOf(hand: Card[], ban: Suit | null): { suit: Suit; card: Card }[] {
  const out: { suit: Suit; card: Card }[] = [];
  for (const su of SUITS) {
    if (su === ban) continue;
    const c = lowest(hand, su);
    if (c) out.push({ suit: su, card: c });
  }
  return out;
}

function startMichigan(t: TripoleyState, at: number, m: Money) {
  t.phase = "michigan";
  t.played = [];
  t.run = { suit: null, cards: [] };
  t.lastPlay = null;
  t.banSuit = null;
  t.need = null;
  t.toAct = -1;
  pickLeader(t, t.pokerLeader, at, m);
}

/** Who leads next: `from` first, else clockwise; nobody able to lead ends the deal blocked. */
function pickLeader(t: TripoleyState, from: number, at: number, m: Money) {
  const n = t.order.length;
  const start = Math.max(0, t.order.indexOf(from));
  for (let k = 0; k < n; k++) {
    const i = t.order[(start + k) % n];
    if (leadOptionsOf(t.seats[i]!.hand, t.banSuit).length > 0) {
      t.mode = "lead";
      t.toLead = i;
      t.need = null;
      t.deadline = at + delay(t.seats[i]!, LEAD_MS);
      return;
    }
  }
  blocked(t, at, m);
}

/** The lead with the most of the player's own cards in an unbroken run from the lowest one (then the lowest start). */
function botLead(t: TripoleyState, i: number): Suit {
  const hand = t.seats[i]!.hand;
  const opts = leadOptionsOf(hand, t.banSuit);
  let bestOpt = opts[0];
  let bestKey = -1;
  for (const o of opts) {
    let chain = 1;
    let v = rv(o.card);
    while (hand.some((c) => c.suit === o.suit && rv(c) === v + 1)) {
      chain++;
      v++;
    }
    const key = chain * 100 - rv(o.card);
    if (key > bestKey) {
      bestKey = key;
      bestOpt = o;
    }
  }
  return bestOpt.suit;
}

function holderOf(t: TripoleyState, c: Card): number {
  return t.order.find((i) => t.seats[i]!.hand.some((h) => same(h, c))) ?? -1;
}

function playCard(t: TripoleyState, i: number, card: Card, at: number, m: Money) {
  const s = t.seats[i]!;
  s.hand = s.hand.filter((h) => !same(h, card));
  t.played.push(card);
  t.run.cards.push(card);
  t.lastPlay = { seat: i, card };
  if (s.hand.length === 0) {
    goOut(t, i, at, m);
    return;
  }
  if (card.rank !== "A") {
    const nextRank = RANKS[RANKS.indexOf(card.rank) + 1];
    const need: Card = { rank: nextRank, suit: card.suit };
    if (holderOf(t, need) >= 0) {
      t.mode = "play";
      t.need = need;
      t.toLead = -1;
      t.deadline = at + PLAY_MS;
      return;
    }
  }
  // an ace or a stop: the last player to play leads again, in any other suit
  t.banSuit = card.suit;
  t.toLead = -1;
  pickLeader(t, i, at, m);
}

function leadWith(t: TripoleyState, i: number, suit: Suit, at: number, m: Money) {
  const card = lowest(t.seats[i]!.hand, suit)!;
  t.banSuit = null;
  t.run = { suit, cards: [] };
  playCard(t, i, card, at, m);
}

/** Chips owed when somebody goes out are limited by what the payer has. */
function goOut(t: TripoleyState, i: number, at: number, m: Money) {
  const w = t.seats[i]!;
  let total = t.board.kitty;
  t.board.kitty = 0;
  for (const j of t.order) {
    if (j === i) continue;
    const s = t.seats[j]!;
    const pay = Math.min(s.stack, CHIP * s.hand.length);
    s.stack -= pay;
    s.paid += pay;
    total += pay;
  }
  w.stack += total;
  w.got += total;
  w.last = "out!";
  t.outcome = { kind: "out", seat: i, amount: total };
  finishDeal(t, at, m);
}

function blocked(t: TripoleyState, at: number, m: Money) {
  let put = 0;
  for (const i of t.order) {
    const s = t.seats[i]!;
    const pay = Math.min(s.stack, CHIP * s.hand.length);
    s.stack -= pay;
    s.paid += pay;
    t.board.kitty += pay;
    put += pay;
  }
  t.outcome = { kind: "blocked", seat: null, amount: put };
  finishDeal(t, at, m);
}

function finishDeal(t: TripoleyState, at: number, m: Money) {
  t.phase = "result";
  t.mode = "";
  t.toLead = -1;
  t.toAct = -1;
  t.need = null;
  t.deadline = at + RESULT_MS;
  for (const i of t.order) {
    const s = t.seats[i]!;
    s.net = s.got - s.paid;
    if (!s.bot) m.settled.push({ uid: s.uid, bet: s.paid, payout: s.got, push: s.paid > 0 && s.paid === s.got });
  }
  const o = t.outcome!;
  const text = o.kind === "out" ? `${t.seats[o.seat!]!.name} went out and took $${o.amount.toLocaleString()}` : `Blocked: $${o.amount.toLocaleString()} into the kitty`;
  t.history = [`#${t.deal} ${text}`, ...t.history].slice(0, 8);
}

/** Back to waiting: ghosts go (their winnings to their balance), bots go if nobody is left to play with. */
function cleanup(t: TripoleyState, m: Money, at: number) {
  for (let i = 0; i < SEATS; i++) {
    const s = t.seats[i];
    if (!s) continue;
    if (s.leaving) {
      if (s.stack > 0) m.credits.push({ uid: s.uid, amount: s.stack });
      t.seats[i] = null;
      continue;
    }
    s.inDeal = false;
    s.hand = [];
    s.five = null;
    s.bet = 0;
    s.total = 0;
    s.folded = false;
    s.acted = false;
    s.last = null;
    s.handName = null;
    s.shown = false;
    s.net = null;
  }
  if (!hasHumans(t)) removeBots(t);
  t.spare = [];
  t.order = [];
  t.pays = [];
  t.pokerWinners = [];
  t.played = [];
  t.run = { suit: null, cards: [] };
  t.lastPlay = null;
  t.outcome = null;
  t.phase = "wait";
  t.deadline = dealPlan(t) ? at + START_MS : null;
}

/* ------------------------------ acting ------------------------------ */

function cardFrom(x: unknown): Card | null {
  if (!x || typeof x !== "object") return null;
  const { rank, suit } = x as { rank?: unknown; suit?: unknown };
  if (typeof rank !== "string" || typeof suit !== "string") return null;
  if (!RANKS.includes(rank as Rank) || !SUITS.includes(suit as Suit)) return null;
  return { rank: rank as Rank, suit: suit as Suit };
}

export function act(t: TripoleyState, uid: number, action: ActionName, body: Record<string, unknown>, now: number): Result<{ money: Money }> {
  const i = seatOf(t, uid);
  if (i < 0) return fail("Take a seat first");
  if (!body || typeof body !== "object") body = {};
  const s = t.seats[i]!;
  const m = noMoney();
  if (action === "swap" || action === "keep") {
    if (t.phase !== "swap" || t.dealer !== i) return fail("Only the dealer chooses, before the cards are looked at");
    s.timeouts = 0;
    if (action === "swap") {
      [s.hand, t.spare] = [t.spare, s.hand];
      s.last = "swapped";
    } else s.last = "kept";
    afterSwap(t, now, m);
    return { ok: true, money: m };
  }
  if (action === "pick" || action === "autopick") {
    if (t.phase !== "pick" || !s.inDeal) return fail("Nothing to pick right now");
    let five: Card[];
    if (action === "autopick") five = bestFive(s.hand);
    else {
      const raw = Array.isArray(body.cards) ? body.cards : [];
      const cards = raw.map(cardFrom);
      if (cards.length !== 5 || cards.some((c) => !c)) return fail("Pick exactly five cards");
      five = cards as Card[];
      if (five.some((c, k) => five.findIndex((d) => same(c, d)) !== k)) return fail("Pick five different cards");
      if (!five.every((c) => s.hand.some((h) => same(h, c)))) return fail("Those cards are not in your hand");
      five = sortHand(five);
    }
    s.timeouts = 0;
    s.five = five;
    if (allReady(t)) beginBet(t, now, m);
    return { ok: true, money: m };
  }
  if (action === "fold" || action === "check" || action === "call" || action === "raise") {
    if (t.phase !== "bet" || t.toAct !== i) return fail("It is not your turn");
    const toCall = t.currentBet - s.bet;
    let to = 0;
    if (action === "check" && toCall > 0) return fail(`You have to call $${toCall} or fold`);
    if (action === "call" && toCall <= 0) return fail("There is nothing to call");
    if (action === "raise") {
      const cap = capOf(t);
      to = Math.floor(Number(body.amount));
      if (!Number.isFinite(to) || to % CHIP !== 0) return fail(`Bets go in whole $${CHIP} chips`);
      if (to <= t.currentBet) return fail(`A raise has to go above $${t.currentBet}`);
      if (to > cap) return fail(`The most anybody can put in here is $${cap}`);
      if (to < minRaiseTo(t)) return fail(`The smallest raise is to $${minRaiseTo(t)}`);
    }
    s.timeouts = 0;
    applyBet(t, i, action, to, now, m);
    return { ok: true, money: m };
  }
  if (action === "lead") {
    if (t.phase !== "michigan" || t.mode !== "lead" || t.toLead !== i) return fail("It is not your turn to lead");
    const suit = String(body.suit) as Suit;
    if (!leadOptionsOf(s.hand, t.banSuit).some((o) => o.suit === suit)) return fail("You can't lead that suit");
    s.timeouts = 0;
    leadWith(t, i, suit, now, m);
    return { ok: true, money: m };
  }
  return fail("Unknown action");
}

/* ------------------------------ time ------------------------------ */

/** A human let their clock run out: count it, and stand them up on the second time in a row. Returns true if they were stood up. */
function timedOut(t: TripoleyState, i: number, at: number, m: Money): boolean {
  const s = t.seats[i]!;
  if (isAuto(s)) return false;
  s.timeouts += 1;
  if (s.timeouts >= MAX_TIMEOUTS) {
    dropPlayer(t, i, m, at);
    return true;
  }
  return false;
}

/** Handles the one thing due at `t.deadline` (an auto-play, a bot's move, a human's clock, or a timer between phases). */
function step(t: TripoleyState, rng: Rng, now: number, m: Money): boolean {
  if (t.phase === "wait") {
    if (!dealPlan(t)) {
      t.deadline = null;
      return false;
    }
    if (t.deadline === null) {
      t.deadline = now + START_MS;
      return false;
    }
    if (now < t.deadline) return false;
    startDeal(t, rng, t.deadline);
    return true;
  }
  if (t.phase === "pick" && allReady(t)) {
    beginBet(t, t.deadline !== null ? Math.min(now, t.deadline) : now, m);
    return true;
  }
  if (t.deadline === null || now < t.deadline) return false;
  const at = t.deadline;
  switch (t.phase) {
    case "swap": {
      const d = t.dealer;
      if (timedOut(t, d, at, m)) return true;
      t.seats[d]!.last = "kept";
      afterSwap(t, at, m);
      return true;
    }
    case "pick": {
      for (const i of t.order) {
        const s = t.seats[i]!;
        if (s.five) continue;
        if (!isAuto(s) && timedOut(t, i, at, m)) continue;
        s.five = bestFive(s.hand);
      }
      if (t.phase === "pick") beginBet(t, at, m);
      return true;
    }
    case "bet": {
      const i = t.toAct;
      const s = t.seats[i]!;
      if (isAuto(s)) botBet(t, i, at, m);
      else {
        if (timedOut(t, i, at, m)) return true;
        applyBet(t, i, t.currentBet - s.bet <= 0 ? "check" : "fold", 0, at, m);
      }
      return true;
    }
    case "showdown":
      startMichigan(t, at, m);
      return true;
    case "michigan": {
      if (t.mode === "play") {
        const need = t.need!;
        const h = holderOf(t, need);
        if (h < 0) {
          // cannot happen (a play is only scheduled for a held card); treat it as a stop rather than hang
          t.banSuit = need.suit;
          pickLeader(t, t.lastPlay?.seat ?? t.order[0], at, m);
        } else playCard(t, h, need, at, m);
        return true;
      }
      const i = t.toLead;
      const s = t.seats[i]!;
      const opts = leadOptionsOf(s.hand, t.banSuit);
      let suit: Suit;
      if (isAuto(s)) suit = botLead(t, i);
      else {
        if (timedOut(t, i, at, m)) return true;
        suit = opts[rng.int(0, opts.length - 1)].suit;
      }
      leadWith(t, i, suit, at, m);
      return true;
    }
    case "result":
      cleanup(t, m, at);
      return true;
  }
  return false;
}

/** Catches the table up to `now`. Returns the chips that went back to balances (stood-up or stale players) and finished deals. */
export function tick(t: TripoleyState, rng: Rng, now: number): Money {
  const m = noMoney();
  for (let k = 0; k < SEATS; k++) {
    const s = t.seats[k];
    if (s && !s.bot && !s.leaving && now - s.seenAt > STALE_MS) dropPlayer(t, k, m, now);
  }
  // an empty table keeps its board chips but sends the bots home
  if (!hasHumans(t) && !inProgress(t)) {
    if (t.phase === "result") cleanup(t, m, now);
    removeBots(t);
    t.deadline = null;
    return m;
  }
  for (let guard = 0; guard < 400; guard++) if (!step(t, rng, now, m)) break;
  return m;
}

/* ------------------------------ what a player may see ------------------------------ */

export function viewFor(t: TripoleyState, uid: number, now: number): TripoleyView {
  const you = seatOf(t, uid);
  const me = you >= 0 ? t.seats[you]! : null;
  const result = t.phase === "result";
  const dealt = t.phase !== "wait";
  const mine = !!me && t.phase === "bet" && t.toAct === you;
  const cap = t.phase === "bet" ? capOf(t) : 0;
  return {
    game: "tripoley",
    now,
    you: you >= 0 ? you : null,
    phase: t.phase,
    deal: t.deal,
    dealer: dealt ? t.dealer : -1,
    deadline: t.deadline,
    board: { ...t.board },
    seats: t.seats.map((s, i): TSeatView | null => {
      if (!s) return null;
      const n = s.inDeal ? s.hand.length : 0;
      let hand: (Card | null)[] = [];
      if (s.inDeal) {
        if (i === you) hand = t.phase === "swap" && t.dealer === i ? nulls(n) : s.hand;
        else hand = result ? s.hand : nulls(n);
      }
      let five: (Card | null)[] = [];
      if (s.inDeal && s.five) {
        if (t.phase === "pick" || t.phase === "bet") five = i === you ? s.five : nulls(5);
        else if (t.phase === "showdown") five = i === you || s.shown ? s.five : nulls(5);
      }
      return {
        uid: s.uid,
        name: s.name,
        bot: s.bot,
        stack: s.stack,
        inDeal: s.inDeal,
        bet: s.bet,
        total: s.total,
        folded: s.inDeal && s.folded,
        ready: s.inDeal && !!s.five,
        last: s.last,
        net: result && s.inDeal ? s.net : null,
        handName: t.phase === "showdown" && s.shown ? s.handName : null,
        dealer: dealt && i === t.dealer,
        turn: (t.phase === "swap" && t.dealer === i) || (t.phase === "bet" && t.toAct === i) || (t.phase === "michigan" && t.mode === "lead" && t.toLead === i),
        cardsLeft: n,
        hand,
        five,
      };
    }),
    pays: t.pays,
    toCall: mine ? t.currentBet - me!.bet : 0,
    currentBet: t.currentBet,
    minRaiseTo: mine && cap > t.currentBet ? minRaiseTo(t) : 0,
    maxRaiseTo: mine && cap > t.currentBet ? cap : 0,
    pokerWinners: t.pokerWinners,
    played: t.played,
    run: t.run,
    lastPlay: t.lastPlay,
    leadOptions: me && t.phase === "michigan" && t.mode === "lead" && t.toLead === you ? leadOptionsOf(me.hand, t.banSuit) : null,
    toLead: t.phase === "michigan" && t.mode === "lead" ? t.toLead : -1,
    outcome: result ? t.outcome : null,
    spare: result ? t.spare : null,
    history: t.history,
    config: { chip: CHIP, ante: ANTE, buyin: [MIN_BUYIN, MAX_BUYIN], minPlayers: MIN_PLAYERS },
  };
}
