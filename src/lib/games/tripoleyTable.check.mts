/* eslint-disable @typescript-eslint/no-explicit-any */
// Proof script for tripoleyTable.ts. Run from the repo root:
//   node --experimental-strip-types src/lib/games/tripoleyTable.check.mts
import { register } from "node:module";
register(
  "data:text/javascript," +
    encodeURIComponent(`export async function resolve(s, c, n) {
      try { return await n(s, c); } catch (e) {
        if (s.startsWith(".") && !/\\.[mc]?[tj]s$/.test(s)) return n(s + ".ts", c);
        throw e;
      }
    }`),
  import.meta.url,
);
// @ts-expect-error -- node resolves the .ts file directly; tsc (bundler resolution) does not allow the extension
const P: any = await import("./tripoleyTable.ts");
// @ts-expect-error -- same
const T: any = await import("./roundTable.ts");

let failed = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  " + detail : ""}`);
  if (!ok) failed++;
};

/** "As" -> ace of spades, "10h" -> ten of hearts. */
const C = (s: string) => ({ rank: s.slice(0, -1), suit: s.slice(-1).toUpperCase() });
const cs = (l: string) => l.split(" ").filter(Boolean).map(C);
const key = (c: any) => `${c.rank}${c.suit}`;
const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
const ALL = ["S", "H", "D", "C"].flatMap((suit) => RANKS.map((rank) => ({ rank, suit })));

/**
 * A deck where hand h (h-th in deal order, the spare is the last hand) holds the listed cards. Hand h gets deck positions
 * h, h+n, h+2n, ... The rest is filled in with the remaining cards in a fixed scattered order.
 */
const rig = (n: number, spec: string[]) => {
  const slots: any[] = Array(52).fill(null);
  const used = new Set<string>();
  const next = Array(n).fill(0);
  spec.forEach((list, h) => {
    for (const x of cs(list)) {
      const idx = h + next[h]++ * n;
      if (idx >= 52) throw new Error("rig: hand too big");
      if (used.has(key(x))) throw new Error("rig: duplicate " + key(x));
      slots[idx] = x;
      used.add(key(x));
    }
  });
  const rest = ALL.filter((x) => !used.has(key(x)));
  // scatter the filler so it doesn't make accidental runs in one hand
  const scattered = rest.filter((_, i) => i % 2 === 0).concat(rest.filter((_, i) => i % 2 === 1).reverse());
  for (let i = 0; i < 52; i++) if (!slots[i]) slots[i] = scattered.shift();
  return slots;
};
const rngWith = (deck: any[] | null, seed = 1) => {
  let s = seed;
  const rnd = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
  return {
    int: (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1)),
    float: rnd,
    shuffle: (arr: any[]) => {
      if (deck) return [...deck];
      const out = [...arr];
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
  };
};

/* ------------------------------ bookkeeping ------------------------------ */

type Ledger = { in: number; out: number; settled: any[] };
let NOW = 1_000_000;
let invChecks = 0;
const invBad: string[] = [];
let cardCheck = true;

const boardSum = (t: any) => (Object.values(t.board) as number[]).reduce((n, v) => n + v, 0);
const total = (t: any) => t.seats.reduce((n: number, s: any) => n + (s ? s.stack : 0), 0) + boardSum(t);
/** The properties that must hold after EVERY step. */
function inv(t: any, ledger: Ledger, where: string) {
  invChecks++;
  const bad: string[] = [];
  if (total(t) !== ledger.in - ledger.out + t.house) bad.push(`conservation ${total(t)} != ${ledger.in - ledger.out + t.house}`);
  for (const s of t.seats) {
    if (!s) continue;
    if (!Number.isInteger(s.stack) || s.stack < 0 || s.stack % P.CHIP !== 0) bad.push(`bad stack ${s.stack}`);
  }
  for (const [k, v] of Object.entries(t.board) as [string, number][]) if (!Number.isInteger(v) || v < 0 || v % P.CHIP !== 0) bad.push(`bad board ${k}=${v}`);
  if (t.phase !== "wait" && t.deadline === null) bad.push("running phase without a deadline");
  if (cardCheck && t.phase !== "wait") {
    const all = [...t.order.flatMap((i: number) => t.seats[i].hand), ...t.spare, ...t.played];
    if (all.length !== 52 || new Set(all.map(key)).size !== 52) bad.push(`cards ${all.length}/${new Set(all.map(key)).size}`);
  }
  if (cardCheck && t.phase === "wait" && t.seats.some((s: any) => s && (s.hand.length || s.inDeal))) bad.push("wait phase with cards");
  if (t.phase === "bet") {
    const s = t.seats[t.toAct];
    if (!s || s.folded || !s.inDeal) bad.push("bad toAct");
    else {
      const cont = t.order.filter((i: number) => !t.seats[i].folded);
      const cap = Math.min(...cont.map((i: number) => t.seats[i].bet + t.seats[i].stack));
      if (t.currentBet > cap) bad.push("bet above cap");
    }
  }
  if (t.phase === "michigan") {
    if (t.mode === "lead") {
      const s = t.seats[t.toLead];
      if (!s || s.hand.length === 0) bad.push("bad toLead");
    } else if (t.mode === "play") {
      if (!t.need || !t.order.some((i: number) => t.seats[i].hand.some((h: any) => key(h) === key(t.need)))) bad.push("need not held");
    } else bad.push("michigan without a mode");
  }
  if (bad.length) invBad.push(`${where}: ${bad.join("; ")}`);
}
const absorb = (ledger: Ledger, m: any) => {
  for (const x of m.credits) ledger.out += x.amount;
  ledger.settled.push(...m.settled);
  return m;
};
const touchAll = (t: any) => t.seats.forEach((s: any) => s && !s.bot && (s.seenAt = NOW));
const tick = (t: any, rng: any, ledger: Ledger, ms = 0, touch = true) => {
  NOW += ms;
  if (touch) touchAll(t);
  const m = absorb(ledger, P.tick(t, rng, NOW));
  inv(t, ledger, "tick");
  return m;
};
const act = (t: any, ledger: Ledger, uid: number, action: string, body: any = {}) => {
  const r = P.act(t, uid, action, body, NOW);
  if (r.ok) absorb(ledger, r.money);
  inv(t, ledger, `act ${action}`);
  return r;
};
const leave = (t: any, ledger: Ledger, uid: number) => {
  absorb(ledger, P.leave(t, uid, NOW));
  inv(t, ledger, "leave");
};
/** Humans at the given seats, each bought in. */
function table(players: { uid: number; seat: number; chips?: number }[]) {
  const t = P.newTable();
  const ledger: Ledger = { in: 0, out: 0, settled: [] };
  for (const p of players) {
    const j = P.join(t, p.uid, `p${p.uid}`, p.seat, NOW);
    if (!j.ok) throw new Error(j.error);
    const b = P.buyin(t, p.uid, p.chips ?? 1000);
    if (!b.ok) throw new Error(b.error);
    ledger.in += b.money.debit.amount;
  }
  return { t, ledger };
}
const four = (chips = 1000) => table([1, 2, 3, 4].map((u) => ({ uid: u, seat: u - 1, chips })));
/** Waits out the start delay; the deal has been made when this returns (phase swap). */
function deal(t: any, rng: any, ledger: Ledger) {
  tick(t, rng, ledger, 100);
  tick(t, rng, ledger, P.START_MS + 10);
}
const seat = (t: any, uid: number) => t.seats.findIndex((s: any) => s && !s.leaving && s.uid === uid);
const S = (t: any, uid: number) => t.seats[seat(t, uid)];
const ords = (t: any, idx: number) => t.seats[t.order[idx]];
const setStack = (t: any, ledger: Ledger, idx: number, v: number) => {
  const s = t.seats[idx];
  ledger.in += v - s.stack;
  s.stack = v;
};
const view = (t: any, uid: number) => P.viewFor(t, uid, NOW);

/** Plays one step for whoever must act with a dull policy (keep, autopick, check/call, first lead), or lets time pass. */
function dullMove(t: any, rng: any, ledger: Ledger): boolean {
  if (t.phase === "swap") {
    const d = t.seats[t.dealer];
    if (!d.bot && !d.leaving) return act(t, ledger, d.uid, "keep").ok;
  } else if (t.phase === "pick") {
    for (const i of t.order) {
      const s = t.seats[i];
      if (!s.bot && !s.leaving && !s.five) return act(t, ledger, s.uid, "autopick").ok;
    }
  } else if (t.phase === "bet") {
    const s = t.seats[t.toAct];
    if (!s.bot && !s.leaving) return act(t, ledger, s.uid, t.currentBet - s.bet > 0 ? "call" : "check").ok;
  } else if (t.phase === "michigan" && t.mode === "lead") {
    const s = t.seats[t.toLead];
    if (!s.bot && !s.leaving) return act(t, ledger, s.uid, "lead", { suit: view(t, s.uid).leadOptions[0].suit }).ok;
  }
  tick(t, rng, ledger, 300);
  return false;
}
function finish(t: any, rng: any, ledger: Ledger, until = "result", max = 3000) {
  for (let i = 0; i < max && t.phase !== until; i++) dullMove(t, rng, ledger);
  return t.phase === until;
}

/** Every card object anywhere in a view. */
function cardsIn(x: any, out: any[] = []): any[] {
  if (!x || typeof x !== "object") return out;
  if (typeof x.rank === "string" && typeof x.suit === "string") out.push(x);
  for (const v of Array.isArray(x) ? x : Object.values(x)) cardsIn(v, out);
  return out;
}
/** What `uid` must not be able to see at the table right now. */
function hiddenFrom(t: any, uid: number) {
  const hidden = new Set<string>();
  if (t.phase === "wait" || t.phase === "result") return hidden;
  const you = seat(t, uid);
  t.spare.forEach((c: any) => hidden.add(key(c)));
  for (const i of t.order) {
    const s = t.seats[i];
    const mine = i === you;
    const own = mine && !(t.phase === "swap" && t.dealer === i);
    if (!own) s.hand.forEach((c: any) => hidden.add(key(c)));
    if (t.phase === "showdown" && (s.shown || mine) && s.five) s.five.forEach((c: any) => hidden.delete(key(c)));
  }
  return hidden;
}
function leaks(t: any, uid: number): string[] {
  const v = view(t, uid);
  const hidden = hiddenFrom(t, uid);
  const bad = cardsIn(v).filter((c) => hidden.has(key(c))).map(key);
  const s = JSON.stringify(v);
  if (/"deck"/.test(s)) bad.push("deck");
  if (v.spare && t.phase !== "result") bad.push("spare");
  return bad;
}

/* ------------------------------ sitting, buying in, standing ------------------------------ */
{
  const t = P.newTable();
  check("join gives the wanted seat", P.join(t, 1, "a", 2, NOW).seat === 2);
  check("joining twice keeps the seat", P.join(t, 1, "a", 0, NOW).seat === 2);
  check("a second player wanting the same seat gets a neighbour", [1, 3].includes(P.join(t, 2, "b", 2, NOW).seat));
  for (let u = 3; u <= 5; u++) P.join(t, u, `p${u}`, 2, NOW);
  check("a sixth player is turned away", P.join(t, 6, "f", 2, NOW).ok === false);
  check("buy-in below the minimum is refused", P.buyin(t, 1, P.MIN_BUYIN - 5).ok === false);
  check("buy-in above the maximum is refused", P.buyin(t, 1, P.MAX_BUYIN + 5).ok === false);
  check("buy-in that isn't whole chips is refused", P.buyin(t, 1, 503).ok === false);
  const r = P.buyin(t, 1, 500);
  check("a buy-in debits exactly that much and seats the chips", r.ok && r.money.debit.amount === 500 && t.seats[2].stack === 500);
  check("top-ups can be any size up to the cap", P.buyin(t, 1, 50).ok && t.seats[2].stack === 550);
  check("you can't go over the cap by topping up", P.buyin(t, 1, P.MAX_BUYIN).ok === false);
  check("a stranger can't buy in", P.buyin(t, 99, 500).ok === false);
  const m = P.leave(t, 1, NOW);
  check("standing up hands the whole stack back", m.credits.length === 1 && m.credits[0].amount === 550 && t.seats[2] === null);
  check("a stranger standing up changes nothing", P.leave(t, 77, NOW).credits.length === 0);
  const v = view(t, 99);
  check("a spectator gets a view without a seat", v.you === null && v.game === "tripoley" && v.phase === "wait" && v.dealer === -1 && v.deal === 0);
  check("the view carries the config", v.config.chip === 5 && v.config.ante === 45 && v.config.minPlayers === 4 && v.config.buyin[0] === 300);
  check("the empty board shows nine spaces at zero", Object.keys(v.board).length === 9 && boardSum(t) === 0);
  check("actions from a stranger are refused", P.act(t, 99, "keep", {}, NOW).ok === false);
}

/* ------------------------------ one human: bots fill the table ------------------------------ */
{
  const { t, ledger } = table([{ uid: 1, seat: 2, chips: 1000 }]);
  const rng = rngWith(null, 11);
  tick(t, rng, ledger, 100);
  check("nothing starts before the delay, but a deadline is set", t.phase === "wait" && t.deadline !== null);
  const dl = t.deadline;
  tick(t, rng, ledger, 500);
  check("polling while waiting doesn't move the deadline", t.deadline === dl);
  tick(t, rng, ledger, P.START_MS);
  check("after the delay a deal starts", t.phase === "swap" && t.deal === 1);
  const bots = t.seats.filter((s: any) => s && s.bot);
  check("bots fill up to MIN_PLAYERS (1 human + 3 bots)", bots.length === 3 && t.order.length === P.MIN_PLAYERS, String(bots.length));
  check("bots take the seats nearest the middle", [0, 1, 3].every((k) => t.seats[k]?.bot) && t.seats[4] === null);
  check("bot names come from the seat", t.seats[1].name === P.BOT_NAMES[1]);
  check("bots got BOT_STACK and the house counter knows", t.house === 3 * P.BOT_STACK);
  check("each player paid the ante and every space got one chip each", S(t, 1).stack === 1000 - P.ANTE && t.seats[0].stack === P.BOT_STACK - P.ANTE && P.SPACES.every((sp: string) => t.board[sp] === 4 * P.CHIP));
  check("the dealer is the first player from seat 0 and is last in the order", t.dealer === 0 && t.order.join() === "1,2,3,0");
  check("5 hands: 11, 11, 10, 10 for the players and 10 in the spare", [11, 11, 10, 10].every((n, k) => ords(t, k).hand.length === n) && t.spare.length === 10);
  const v = view(t, 1);
  check("the human sees own 11 cards (seat 2 is second in the deal, so one of the two big hands)", v.you === 2 && v.seats[2].hand.length === 11 && v.seats[2].hand.every((c: any) => c && c.rank));
  check("the bots' hands are card backs", v.seats[1].hand.length === 11 && v.seats[1].hand.every((c: any) => c === null));
  check("nothing leaks to the human", leaks(t, 1).length === 0, leaks(t, 1).join());
  check("the dealer is a bot: it keeps its hand after a moment", (() => {
    tick(t, rng, ledger, P.BOT_MS + 50);
    return t.phase === "pick" && t.seats[0].last === "kept";
  })());
  check("a bot dealer is never billed or credited (Money has only the human)", ledger.settled.length === 0 && ledger.in === 1000 && ledger.out === 0);
  finish(t, rng, ledger, "result");
  check("a whole deal with three bots plays through to the result", t.phase === "result" && t.outcome !== null);
  check("only the human appears in the settled list", ledger.settled.length === 1 && ledger.settled[0].uid === 1 && ledger.settled[0].bet >= P.ANTE);
  const rv = view(t, 1);
  check("in the result everyone's hand and the spare are turned over", rv.spare.length === 10 && rv.seats.every((s: any) => !s || s.hand.every((c: any) => c === null || c.rank)));
  check("the result shows every dealt-in seat's net", [0, 1, 2, 3].every((k) => typeof rv.seats[k].net === "number"));
  check("nets add up: human net equals the stack change", rv.seats[2].net === S(t, 1).stack - 1000);
  check("the history has the deal", t.history.length === 1 && t.history[0].startsWith("#1 "));
  tick(t, rng, ledger, P.RESULT_MS + 10);
  check("then the table waits again and the human keeps their seat", t.phase === "wait" && seat(t, 1) === 2 && t.seats[2].hand.length === 0);
  leave(t, ledger, 1);
  tick(t, rng, ledger, 100);
  check("when the last human leaves the bots go home", t.seats.every((s: any) => s === null));
  check("the leftover board chips stay for the next people", boardSum(t) > 0 && ledger.in - ledger.out + t.house === boardSum(t));
}

/* ------------------------------ deal sizes ------------------------------ */
for (const n of [2, 3, 5]) {
  const { t, ledger } = table(Array.from({ length: n }, (_, k) => ({ uid: k + 1, seat: k, chips: 1000 })));
  const rng = rngWith(null, 5 + n);
  deal(t, rng, ledger);
  const sizes = t.order.map((i: number) => t.seats[i].hand.length);
  const bots = t.seats.filter((s: any) => s?.bot).length;
  const players = n + bots;
  check(`${n} humans: ${players} players and a spare, sizes add to 52 and differ by at most one`,
    players === Math.max(n, P.MIN_PLAYERS) && sizes.reduce((a: number, b: number) => a + b, 0) + t.spare.length === 52 && Math.max(...sizes, t.spare.length) - Math.min(...sizes, t.spare.length) <= 1,
    `${sizes.join("/")} + ${t.spare.length}`);
}
{
  const { t, ledger } = table([5, 6, 7, 8].map((u, k) => ({ uid: u, seat: k, chips: 1000 })));
  const deck = rig(5, ["As Ks", "Qs Js", "10s 9s", "8s 7s", "6s 5s"]);
  deal(t, rngWith(deck), ledger);
  check("the first card goes to the player left of the dealer, the spare is last in the rotation", ords(t, 0).hand.some((c: any) => key(c) === "AS") && t.spare.some((c: any) => key(c) === "6S") && ords(t, 3).hand.some((c: any) => key(c) === "8S"));
  check("hands come sorted by suit then rank", ords(t, 0).hand.every((c: any, k: number, a: any[]) => k === 0 || "SHDC".indexOf(a[k - 1].suit) < "SHDC".indexOf(c.suit) || (a[k - 1].suit === c.suit && P_rank(a[k - 1]) < P_rank(c))));
}
function P_rank(c: any) {
  return RANKS.indexOf(c.rank);
}

/* ------------------------------ the dealer's choice, and the pay cards ------------------------------ */
{
  const { t, ledger } = four();
  // order: uid2, uid3, uid4, dealer uid1, spare
  const deck = rig(5, ["Ah Kh Qh 8h", "Jh 10h 9c", "8s 9s 10s", "9h 8c", "8d 9d 10d"]);
  deal(t, rngWith(deck), ledger);
  const d = S(t, 1);
  const before = d.hand.map(key).join();
  check("a human dealer is to choose before anything else", t.phase === "swap" && t.dealer === seat(t, 1) && view(t, 1).seats[seat(t, 1)].turn === true);
  check("the dealer's own hand is hidden from them while deciding", view(t, 1).seats[0].hand.length === 10 && view(t, 1).seats[0].hand.every((c: any) => c === null));
  check("everyone else still sees their own cards", view(t, 2).seats[1].hand.every((c: any) => c && c.rank));
  check("nobody sees the spare or the dealer's cards", [1, 2, 3, 4].every((u) => leaks(t, u).length === 0), [1, 2, 3, 4].map((u) => leaks(t, u).join()).join("|"));
  check("only the dealer may swap or keep", act(t, ledger, 2, "swap").ok === false && act(t, ledger, 3, "keep").ok === false);
  check("a swap replaces the dealer's hand with the spare", act(t, ledger, 1, "swap").ok && d.hand.length === 10 && d.hand.some((c: any) => key(c) === "8D") && d.last === "swapped");
  check("the swap is final: no second swap", act(t, ledger, 1, "swap").ok === false);
  check("then the pay cards are resolved and the pick starts", t.phase === "pick" && t.pays.length > 0);
  // A K Q were in uid2's hand; J 10 in uid3's; 8-9-10 of spades in uid4's; 8-9-10 of diamonds went to the dealer with the swap
  const line = (sp: string) => t.pays.filter((p: any) => p.space === sp);
  check("A, K, Q and K-Q go to the holder of the hearts", ["A", "K", "Q", "KQ"].every((sp) => line(sp).length === 1 && line(sp)[0].seat === seat(t, 2) && line(sp)[0].amount === 20));
  check("J and 10 go to their holder", line("J")[0].seat === seat(t, 3) && line("T")[0].seat === seat(t, 3) && line("J")[0].amount === 20);
  check("8-9-10 of spades holder takes the space (and the dealer's diamonds 8-9-10 split it after the swap)",
    line("S").length === 2 && line("S").every((p: any) => p.amount === 10) && line("S").map((p: any) => p.card).join() === "8-9-10 (♠),8-9-10 (♦)", JSON.stringify(line("S")));
  check("the pay lines come in the space order", t.pays.map((p: any) => p.space).join() === "A,K,Q,J,T,KQ,S,S");
  check("paid spaces are empty; kitty and pot are untouched", ["A", "K", "Q", "J", "T", "KQ", "S"].every((sp) => t.board[sp] === 0) && t.board.kitty === 20 && t.board.pot === 20);
  check("stacks got the pay", S(t, 2).stack === 1000 - 45 + 80 && S(t, 3).stack === 1000 - 45 + 40 && S(t, 4).stack === 1000 - 45 + 10 && d.stack === 1000 - 45 + 10);
  check("the old dealer hand is the spare now (and stays hidden until the result)", t.spare.map(key).join() !== "" && before !== d.hand.map(key).join() && t.spare.map(key).join() === before);
  check("the same view for a spectator hides it all", (() => {
    const v = view(t, 99);
    return v.seats.every((s: any) => !s || s.hand.every((c: any) => c === null));
  })());
}
{
  // keep: the spare's cards stay out of play, so the pay cards it holds carry over
  const { t, ledger } = four();
  const deck = rig(5, ["Kh 8s", "Qh 9s", "Jh 10s", "9h 8h", "Ah 10h 8d 9d 10d"]);
  const rng = rngWith(deck);
  deal(t, rng, ledger);
  check("keep is accepted", act(t, ledger, 1, "keep").ok && S(t, 1).last === "kept");
  check("A and T stayed in the spare: unclaimed, they keep their chips", t.board.A === 20 && t.board.T === 20 && t.pays.every((p: any) => p.space !== "A" && p.space !== "T"));
  check("K-Q needs both cards: split across two hands it isn't claimed", t.board.KQ === 20 && t.pays.every((p: any) => p.space !== "KQ"));
  check("K, Q and J were paid to their holders", S(t, 2).stack === 955 + 20 && S(t, 3).stack === 955 + 20 && S(t, 4).stack === 955 + 20);
  finish(t, rng, ledger, "result");
  tick(t, rng, ledger, P.RESULT_MS + 10);
  check("the board survives into the wait (unclaimed chips stay)", t.phase === "wait" && t.board.A === 20 && t.board.KQ === 20 && t.board.T === 20);
  tick(t, rng, ledger, P.START_MS + 10);
  check("next deal: another ante lands on top of the carried chips", t.phase === "swap" && t.board.A === 40 && t.board.T === 40 && t.board.KQ === 40, JSON.stringify(t.board));
}
{
  // several holders of 8-9-10 of different suits: whole chips each, the remainder stays on S
  const { t, ledger } = four();
  const deck = rig(5, ["8s 9s 10s", "8h 9h 10h", "8d 9d 10d", "8c 10c", "9c"]);
  const rng = rngWith(deck);
  deal(t, rng, ledger);
  act(t, ledger, 1, "keep");
  const sl = t.pays.filter((p: any) => p.space === "S");
  check("three holders share 4 chips: one chip each, one stays", sl.length === 3 && sl.every((p: any) => p.amount === 5) && t.board.S === 5, JSON.stringify(t.board));
  check("each line names the suit it was claimed with", sl.map((p: any) => p.card).join() === "8-9-10 (♠),8-9-10 (♥),8-9-10 (♦)");
  finish(t, rng, ledger, "result");
  tick(t, rng, ledger, P.RESULT_MS + 10);
  tick(t, rng, ledger, P.START_MS + 10);
  check("the leftover chip is still there for the next deal (plus 4 antes)", t.board.S === 25, String(t.board.S));
}

/* ------------------------------ picking five ------------------------------ */
{
  const { t, ledger } = four();
  const deck = rig(5, ["As Ah Ad Ac Ks 2h", "3h 4h", "5h 6h", "7h 8h", "9h"]);
  const rng = rngWith(deck);
  deal(t, rng, ledger);
  act(t, ledger, 1, "keep");
  const h = S(t, 2).hand;
  const five = (l: string) => cs(l);
  check("picking before the pick phase is refused", (() => { const t2 = four(); deal(t2.t, rngWith(deck), t2.ledger); return act(t2.t, t2.ledger, 2, "pick", { cards: h.slice(0, 5) }).ok === false; })());
  check("four cards are refused", act(t, ledger, 2, "pick", { cards: h.slice(0, 4) }).ok === false);
  check("six cards are refused", act(t, ledger, 2, "pick", { cards: h.slice(0, 6) }).ok === false);
  check("the same card twice is refused", act(t, ledger, 2, "pick", { cards: [h[0], h[0], h[1], h[2], h[3]] }).ok === false);
  check("a card that isn't in your hand is refused", (() => {
    const other = S(t, 3).hand.find((c: any) => !h.some((x: any) => key(x) === key(c)));
    return act(t, ledger, 2, "pick", { cards: [...h.slice(0, 4), other] }).ok === false;
  })());
  check("garbage in the cards is refused", act(t, ledger, 2, "pick", { cards: ["x", 1, null, {}, { rank: "Z", suit: "S" }] }).ok === false && act(t, ledger, 2, "pick", {}).ok === false);
  check("a fine pick is accepted and marks you ready", act(t, ledger, 2, "pick", { cards: h.slice(0, 5) }).ok && view(t, 2).seats[seat(t, 2)].ready === true);
  check("you can pick again until the bets start", act(t, ledger, 2, "pick", { cards: h.slice(1, 6) }).ok && [...S(t, 2).five.map(key)].sort().join() === h.slice(1, 6).map(key).sort().join());
  check("your own five are visible to you, the others see five card backs", view(t, 2).seats[seat(t, 2)].five.every((c: any) => c && c.rank) && view(t, 3).seats[seat(t, 2)].five.length === 5 && view(t, 3).seats[seat(t, 2)].five.every((c: any) => c === null));
  check("a player who hasn't picked isn't ready", view(t, 3).seats[seat(t, 3)].ready === false);
  check("nothing leaks during the pick", [1, 2, 3, 4].every((u) => leaks(t, u).length === 0));
  check("autopick takes the best five (four aces are in there)", act(t, ledger, 2, "autopick").ok && S(t, 2).five.filter((c: any) => c.rank === "A").length === 4, S(t, 2).five.map(key).join());
  check("autopick of the dealer works too", act(t, ledger, 1, "autopick").ok);
  void five;
  check("the bets wait for the last player", t.phase === "pick" && act(t, ledger, 3, "autopick").ok && t.phase === "pick");
  check("the last pick starts the betting", act(t, ledger, 4, "autopick").ok && t.phase === "bet" && t.toAct === t.order[0] && t.currentBet === 0);
  check("in the betting, picks are refused", act(t, ledger, 2, "pick", { cards: h.slice(0, 5) }).ok === false);
}
{
  // nobody picks: the clock runs out, everyone gets their best five and a strike
  const { t, ledger } = four();
  const rng = rngWith(null, 3);
  deal(t, rng, ledger);
  act(t, ledger, 1, "keep");
  check("the pick phase has a deadline of PICK_MS", t.phase === "pick" && t.deadline - NOW <= P.PICK_MS && t.deadline - NOW > P.PICK_MS - 50);
  tick(t, rng, ledger, P.PICK_MS - 100);
  check("nothing happens before the clock runs out", t.phase === "pick");
  tick(t, rng, ledger, 200);
  check("on the timeout everybody's best five is used and the betting opens", t.phase === "bet" && t.order.every((i: number) => t.seats[i].five.length === 5 && t.seats[i].timeouts === 1));
}

/* ------------------------------ betting ------------------------------ */
const BETDECK = rig(5, [
  "As Ad 9s 5d 2c 7h",           // uid2 (first left of the dealer): pair of aces
  "Ks Kd 9h 5h 3c 6s",           // uid3: pair of kings
  "Qs Qd 8s 4d 3d 6h",           // uid4: pair of queens
  "2s 4h 6d 8c 10s 7s",           // dealer uid1: nothing
  "Jc 9c",
]);
const FIVES: Record<number, string> = { 2: "As Ad 9s 5d 2c", 3: "Ks Kd 9h 5h 3c", 4: "Qs Qd 8s 4d 3d", 1: "2s 4h 6d 8c 10s" };
/** Everybody on the same chips behind whatever the pay cards did, so the betting numbers are easy to read. */
const flatten = (t: any, ledger: Ledger, v = 955) => t.order.forEach((i: number) => setStack(t, ledger, i, v));
function toBetting(t: any, ledger: Ledger, rng: any, fives = FIVES, stack = 955) {
  deal(t, rng, ledger);
  act(t, ledger, 1, "keep");
  flatten(t, ledger, stack);
  for (const u of [2, 3, 4, 1]) if (!act(t, ledger, u, "pick", { cards: cs(fives[u]) }).ok) throw new Error("pick failed " + u);
}
{
  const { t, ledger } = four();
  const rng = rngWith(BETDECK);
  toBetting(t, ledger, rng);
  check("the betting opens with the player left of the dealer", t.phase === "bet" && t.toAct === seat(t, 2) && t.currentBet === 0);
  const st0 = [1, 2, 3, 4].map((u) => S(t, u).stack);
  check("out of turn is refused", act(t, ledger, 3, "check").ok === false && act(t, ledger, 1, "raise", { amount: 5 }).ok === false);
  check("nothing to call when nobody has bet", act(t, ledger, 2, "call").ok === false);
  check("bets are whole chips", act(t, ledger, 2, "raise", { amount: 3 }).ok === false && act(t, ledger, 2, "raise", { amount: 7.5 }).ok === false);
  check("a bet has to be something", act(t, ledger, 2, "raise", { amount: 0 }).ok === false && act(t, ledger, 2, "raise", {}).ok === false);
  const v2 = view(t, 2);
  check("the bettor's view: nothing to call, min raise a chip, max is the smallest stack", v2.toCall === 0 && v2.minRaiseTo === 5 && v2.maxRaiseTo === 955, `${v2.toCall}/${v2.minRaiseTo}/${v2.maxRaiseTo}`);
  check("the others get no raise numbers until their turn", view(t, 3).toCall === 0 && view(t, 3).minRaiseTo === 0 && view(t, 3).maxRaiseTo === 0);
  check("more than the smallest stack is refused", act(t, ledger, 2, "raise", { amount: 960 }).ok === false);
  check("a bet of one chip", act(t, ledger, 2, "raise", { amount: 5 }).ok && S(t, 2).last === "bet 5" && t.currentBet === 5 && t.board.pot === 25 && t.toAct === seat(t, 3));
  const v3 = view(t, 3);
  check("next player: 5 to call, min raise to 10", v3.toCall === 5 && v3.minRaiseTo === 10 && v3.currentBet === 5, `${v3.toCall}/${v3.minRaiseTo}`);
  check("you can't check facing a bet", act(t, ledger, 3, "check").ok === false);
  check("a raise that isn't above the bet is refused", act(t, ledger, 3, "raise", { amount: 5 }).ok === false);
  check("a raise smaller than the last bet (5 on top of 5) is refused", act(t, ledger, 3, "raise", { amount: 9 }).ok === false);
  check("raising to 15", act(t, ledger, 3, "raise", { amount: 15 }).ok && S(t, 3).last === "raise to 15" && t.currentBet === 15 && t.lastRaise === 10);
  check("a raise re-opens it for the first bettor", t.toAct === seat(t, 4) && !S(t, 2).acted);
  check("the next raise has to be at least the last raise (10) on top: to 25", view(t, 4).minRaiseTo === 25 && view(t, 4).toCall === 15 && act(t, ledger, 4, "raise", { amount: 20 }).ok === false);
  check("uid4 folds", act(t, ledger, 4, "fold").ok && S(t, 4).folded && t.toAct === seat(t, 1));
  check("the dealer calls", act(t, ledger, 1, "call").ok && S(t, 1).last === "call 15" && t.toAct === seat(t, 2));
  check("folded players can't act any more", act(t, ledger, 4, "check").ok === false);
  check("the bettor calls the raise: the round is over", act(t, ledger, 2, "call").ok && t.phase === "showdown");
  // pot: 20 antes + 15 * 3 = 65
  const st1 = [1, 2, 3, 4].map((u) => S(t, u).stack);
  check("the best five (aces) take the pot of 65", t.pokerWinners.length === 1 && t.pokerWinners[0].seat === seat(t, 2) && t.pokerWinners[0].amount === 65 && t.pokerWinners[0].hand === "Pair" && t.board.pot === 0);
  check("stack changes during the betting", st1[1] - st0[1] === -15 + 65 && st1[2] - st0[2] === -15 && st1[0] - st0[0] === -15 && st1[3] === st0[3], `${st1.map((x, k) => x - st0[k]).join()}`);
  check("contenders' fives are shown with a hand name, the folded one's is hidden", (() => {
    const v = view(t, 3);
    return v.seats[seat(t, 2)].five.every((c: any) => c && c.rank) && v.seats[seat(t, 2)].handName === "Pair" && v.seats[seat(t, 4)].five.every((c: any) => c === null) && v.seats[seat(t, 4)].handName === null && v.seats[seat(t, 4)].folded;
  })());
  check("the showdown hides every hand that isn't in the five", [1, 2, 3, 4].every((u) => leaks(t, u).length === 0), [1, 2, 3, 4].map((u) => leaks(t, u).join()).join("|"));
  check("the poker winner leads the Michigan", t.pokerLeader === seat(t, 2) && t.deadline - NOW === P.SHOWDOWN_MS);
  tick(t, rng, ledger, P.SHOWDOWN_MS + 10);
  check("after the showdown the Michigan begins with a lead", t.phase === "michigan" && t.mode === "lead" && t.toLead === seat(t, 2));
}
{
  // everybody folds to a bet: nobody has to show anything
  const { t, ledger } = four();
  const rng = rngWith(BETDECK);
  toBetting(t, ledger, rng);
  act(t, ledger, 2, "raise", { amount: 5 });
  act(t, ledger, 3, "fold");
  act(t, ledger, 4, "fold");
  const before = S(t, 2).stack;
  act(t, ledger, 1, "fold");
  check("folds to one player end the poker at once with the pot (25)", t.phase === "showdown" && S(t, 2).stack === before + 25 && t.board.pot === 0);
  check("the winner doesn't have to show: the hand name is empty and the others see card backs", t.pokerWinners[0].hand === null && view(t, 3).seats[seat(t, 2)].five.every((c: any) => c === null) && view(t, 2).seats[seat(t, 2)].five.every((c: any) => c && c.rank) && view(t, 3).seats[seat(t, 2)].handName === null);
  check("it only takes UNCONTESTED_MS before the Michigan", t.deadline - NOW === P.UNCONTESTED_MS);
  check("nothing leaks after a fold-out", [1, 2, 3, 4].every((u) => leaks(t, u).length === 0));
}
{
  // a three-way tie: whole chips only, the odd chip stays on the pot
  const fives: Record<number, string> = { 2: "As Ks 7h 4d 2c", 3: "Ah Kh 7s 4c 2d", 4: "Ad Kd 7c 4s 2h", 1: "Qs Js 9h 6d 3c" };
  const deck = rig(5, [fives[2] + " 9s", fives[3] + " 9d", fives[4] + " 9c", fives[1] + " 8s", "Jc"]);
  const { t, ledger } = four();
  const rng = rngWith(deck);
  toBetting(t, ledger, rng, fives);
  const st0 = [2, 3, 4, 1].map((u) => S(t, u).stack);
  for (const u of [2, 3, 4, 1]) act(t, ledger, u, "check");
  check("all check: the pot (4 chips) is split three ways", t.phase === "showdown" && t.pokerWinners.length === 3 && t.pokerWinners.every((w: any) => w.amount === 5), JSON.stringify(t.pokerWinners));
  check("the odd chips stay on the pot space", t.board.pot === 5);
  check("the winners are listed in seat order from the dealer's left and the first one leads", t.pokerWinners.map((w: any) => w.seat).join() === [2, 3, 4].map((u) => seat(t, u)).join() && t.pokerLeader === seat(t, 2));
  check("each winner got one chip", [2, 3, 4].every((u, k) => S(t, u).stack === st0[k] + 5) && S(t, 1).stack === st0[3]);
  check("the dealer's lower hand is also on show", view(t, 2).seats[seat(t, 1)].five.every((c: any) => c && c.rank) && view(t, 2).seats[seat(t, 1)].handName === "High Card");
}
{
  // table stakes: nobody can bet more than the shortest stack among the players still in
  const { t, ledger } = four();
  const rng = rngWith(BETDECK);
  deal(t, rng, ledger);
  act(t, ledger, 1, "keep");
  flatten(t, ledger);
  setStack(t, ledger, seat(t, 3), 15); // uid3 has 15 chips behind
  for (const u of [2, 3, 4, 1]) act(t, ledger, u, "pick", { cards: cs(FIVES[u]) });
  const v = view(t, 2);
  check("the max raise is the shortest stack (15)", t.phase === "bet" && v.maxRaiseTo === 15 && v.minRaiseTo === 5, `${v.minRaiseTo}/${v.maxRaiseTo}`);
  check("20 is refused", act(t, ledger, 2, "raise", { amount: 20 }).ok === false);
  check("15 is fine", act(t, ledger, 2, "raise", { amount: 15 }).ok);
  check("the short stack can call with everything", act(t, ledger, 3, "call").ok && S(t, 3).stack === 0);
  check("the others are capped at the same 15 (they can't raise)", view(t, 4).toCall === 15 && view(t, 4).maxRaiseTo === 0 && view(t, 4).minRaiseTo === 0 && act(t, ledger, 4, "raise", { amount: 20 }).ok === false);
  act(t, ledger, 4, "call");
  act(t, ledger, 1, "call");
  check("the betting is over and the pot is 20 + 4 * 15 = 80", t.phase === "showdown" && t.pokerWinners[0].amount === 80, JSON.stringify(t.pokerWinners));
}
{
  // a player who can't bet at all (nothing left after the ante): the poker goes straight to the showdown
  const { t, ledger } = four();
  const rng = rngWith(BETDECK);
  deal(t, rng, ledger);
  act(t, ledger, 1, "keep");
  flatten(t, ledger);
  setStack(t, ledger, seat(t, 4), 0);
  for (const u of [2, 3, 4, 1]) act(t, ledger, u, "pick", { cards: cs(FIVES[u]) });
  check("with a player on 0 there is nothing to bet: straight to the showdown", t.phase === "showdown" && t.pokerWinners.length === 1 && t.pokerWinners[0].seat === seat(t, 2) && t.pokerWinners[0].amount === 20);
}
{
  // a player can only be dealt in with at least the ante
  const { t, ledger } = table([{ uid: 1, seat: 0, chips: 300 }, { uid: 2, seat: 1, chips: 300 }, { uid: 3, seat: 2, chips: 300 }, { uid: 4, seat: 3, chips: 300 }]);
  setStack(t, ledger, 3, 40);
  const rng = rngWith(null, 2);
  deal(t, rng, ledger);
  check("a player who can't cover the ante sits this one out", t.order.length === 4 && S(t, 4).inDeal === false && S(t, 4).stack === 40 && t.seats.filter((s: any) => s?.bot).length === 1);
  check("their view has no hand and they can't act", view(t, 4).seats[3].hand.length === 0 && view(t, 4).seats[3].inDeal === false && act(t, ledger, 4, "keep").ok === false);
  check("somebody sitting this deal out can top up, and then plays the next one", P.buyin(t, 4, 300).ok === true && (ledger.in += 300) > 0 && S(t, 4).stack === 340);
  check("a player who is in the deal can't buy in mid-deal", P.buyin(t, 2, 100).ok === false);
}

/* ------------------------------ Michigan ------------------------------ */
cardCheck = false;
/** A deal paused at the end of the poker with the hands made up: hands by order index, the last argument is who leads. */
function mich(hands: string[], spare: string, leader: number, stacks: Record<number, number> = {}) {
  const { t, ledger } = four();
  const rng = rngWith(null, 21);
  deal(t, rng, ledger);
  hands.forEach((h, k) => (ords(t, k).hand = cs(h)));
  t.spare = cs(spare);
  t.phase = "showdown";
  t.deadline = NOW;
  t.pokerLeader = t.order[leader];
  t.toAct = -1;
  for (const [k, v] of Object.entries(stacks)) setStack(t, ledger, t.order[Number(k)], v);
  tick(t, rng, ledger, 0);
  return { t, ledger, rng, uid: (k: number) => ords(t, k).uid };
}
{
  const { t, ledger, rng, uid } = mich(["2s 9h", "3s 2h", "4s 6s 3h", "2d 3d"], "5s", 0);
  check("the poker winner is asked to lead", t.phase === "michigan" && t.mode === "lead" && t.toLead === t.order[0]);
  const v = view(t, uid(0));
  check("they're offered the lowest card of each suit they hold", v.leadOptions.map((o: any) => key(o.card)).join() === "2S,9H" && v.toLead === t.order[0] && v.seats[t.order[0]].turn);
  check("nobody else gets lead options", view(t, uid(1)).leadOptions === null && view(t, uid(1)).toLead === t.order[0]);
  check("only the one to lead may lead", act(t, ledger, uid(1), "lead", { suit: "S" }).ok === false);
  check("a suit you don't hold is refused", act(t, ledger, uid(0), "lead", { suit: "D" }).ok === false && act(t, ledger, uid(0), "lead", { suit: "X" }).ok === false && act(t, ledger, uid(0), "lead", {}).ok === false);
  check("leading spades plays the lowest spade", act(t, ledger, uid(0), "lead", { suit: "S" }).ok && t.played.map(key).join() === "2S" && t.run.suit === "S" && t.lastPlay.seat === t.order[0]);
  check("the next card up must be played by its holder, after a pause", t.mode === "play" && key(t.need) === "3S" && t.deadline - NOW === P.PLAY_MS);
  tick(t, rng, ledger, P.PLAY_MS - 1);
  check("nothing happens before the pause is over", t.played.length === 1);
  tick(t, rng, ledger, 1);
  check("the holder's 3 of spades goes down by itself", t.played.map(key).join() === "2S,3S" && t.lastPlay.seat === t.order[1]);
  tick(t, rng, ledger, P.PLAY_MS + 10);
  check("then the 4: the 5 is in the spare, that's a stop", t.played.map(key).join() === "2S,3S,4S" && t.mode === "lead" && t.toLead === t.order[2] && t.banSuit === "S", `${t.played.map(key)} ${t.mode} ${t.banSuit}`);
  check("the one who played the stop leads next, but not spades (even though they hold another)", view(t, uid(2)).leadOptions.map((o: any) => o.suit).join() === "H" && act(t, ledger, uid(2), "lead", { suit: "S" }).ok === false);
  check("the run so far is in the view for everyone", view(t, uid(3)).played.length === 3 && view(t, uid(3)).run.suit === "S" && view(t, uid(3)).run.cards.length === 3 && view(t, uid(3)).lastPlay.card.rank === "4");
  check("no privacy leaks in the Michigan", [0, 1, 2, 3].every((k) => leaks(t, uid(k)).length === 0), [0, 1, 2, 3].map((k) => leaks(t, uid(k)).join()).join("|"));
}
{
  // a stop because the next card was already played, the lead passing on, and going out
  const { t, ledger, rng, uid } = mich(["7d 8d 10d", "3c 4d 5d 6d 9s", "4c 2d 3d 4h", "2s 3s"], "5c 9d", 0);
  act(t, ledger, uid(0), "lead", { suit: "D" });
  tick(t, rng, ledger, P.PLAY_MS + 10);
  check("7, 8 of diamonds by the same player, the 9 is in the spare: stop", t.played.map(key).join() === "7D,8D" && t.mode === "lead" && t.banSuit === "D");
  check("the player only holds diamonds so the lead passes to the left", t.toLead === t.order[1] && view(t, uid(1)).leadOptions.map((o: any) => key(o.card)).join() === "9S,3C", `${t.toLead}`);
  act(t, ledger, uid(1), "lead", { suit: "C" });
  tick(t, rng, ledger, P.PLAY_MS + 10);
  check("3 then 4 of clubs: the 5 is the spare's, so a stop", t.played.map(key).join() === "7D,8D,3C,4C" && t.toLead === t.order[2] && t.banSuit === "C");
  act(t, ledger, uid(2), "lead", { suit: "D" });
  tick(t, rng, ledger, 5 * P.PLAY_MS + 10);
  check("2-3 by the same player, 4-5-6 by another, and the 7 was played earlier: stop at the 6", t.played.slice(4).map(key).join() === "2D,3D,4D,5D,6D" && t.mode === "lead" && t.toLead === t.order[1] && t.banSuit === "D", `${t.played.map(key)} ${t.mode}`);
  const stackBefore = ords(t, 1).stack;
  const others = [0, 2, 3].map((k) => ords(t, k).hand.length);
  act(t, ledger, uid(1), "lead", { suit: "S" });
  check("playing your last card ends the deal", t.phase === "result" && t.outcome.kind === "out" && t.outcome.seat === t.order[1], JSON.stringify(t.outcome));
  check("the winner takes the kitty and a chip for each card left in the others' hands: 20 + 5 + 5 + 10", t.outcome.amount === 20 + 5 * others.reduce((a, b) => a + b, 0) && t.outcome.amount === 40 && ords(t, 1).stack === stackBefore + 40 && t.board.kitty === 0, `${t.outcome.amount}`);
  check("conservation after the payout", total(t) === ledger.in - ledger.out + t.house);
  const rv = view(t, uid(0));
  check("the result shows the outcome, nets and the hidden hands", rv.outcome.kind === "out" && rv.outcome.amount === 40 && rv.seats[t.order[1]].net === 40 - 45 + 0 + (ords(t, 1).got - 40) && rv.seats[t.order[0]].net === -50 && rv.seats[t.order[3]].net === -55 && rv.spare.length === 2);
  check("the settled list has each human with what they paid and got", ledger.settled.length === 4 && ledger.settled.find((x: any) => x.uid === uid(0)).bet === 50 && ledger.settled.find((x: any) => x.uid === uid(1)).payout === ords(t, 1).got);
  check("the history line names the winner", t.history[0].includes(ords(t, 1).name) && t.history[0].startsWith("#1 "));
}
{
  // an ace ends a run
  const { t, ledger, rng, uid } = mich(["10s Js 2h", "Qs Ks As 3h", "4d 5d", "6d 7d"], "", 0);
  act(t, ledger, uid(0), "lead", { suit: "S" });
  tick(t, rng, ledger, 4 * P.PLAY_MS + 10);
  check("10, J, Q, K, A in order, the ace ends the run", t.played.map(key).join() === "10S,JS,QS,KS,AS" && t.mode === "lead" && t.toLead === t.order[1] && t.banSuit === "S");
  check("the ace's owner leads again, not in spades", view(t, uid(1)).leadOptions.map((o: any) => o.suit).join() === "H");
  const w = ords(t, 1).stack;
  act(t, ledger, uid(1), "lead", { suit: "H" });
  check("their last card wins: 20 kitty + 5 + 10 + 10", t.phase === "result" && t.outcome.amount === 45 && ords(t, 1).stack === w + 45, JSON.stringify(t.outcome));
}
{
  // blocked: nobody can lead any more
  const { t, ledger, rng, uid } = mich(["7d 8d 10d", "Jd", "Qd", "Kd"], "9d", 0);
  act(t, ledger, uid(0), "lead", { suit: "D" });
  tick(t, rng, ledger, P.PLAY_MS + 10);
  check("everybody is stuck with diamonds: the deal is blocked", t.phase === "result" && t.outcome.kind === "blocked" && t.outcome.seat === null && t.outcome.amount === 20, JSON.stringify(t.outcome));
  check("each player put a chip per card into the kitty", t.board.kitty === 40 && ledger.settled.every((x: any) => x.bet === 50 && x.payout === 0));
  check("the view says blocked with no winner", view(t, uid(2)).outcome.kind === "blocked" && view(t, uid(2)).outcome.seat === null);
  check("conservation after blocked", total(t) === ledger.in - ledger.out + t.house);
  tick(t, rng, ledger, P.RESULT_MS + 10);
  check("the kitty carries into the next deal", t.phase === "wait" && t.board.kitty === 40);
}
{
  // going out when a payer is short
  const { t, ledger, uid } = mich(["2s", "9h 10h 2d", "4c 5c 6c 7c", "2h 3h"], "", 0, { 2: 10 });
  const w = ords(t, 0).stack;
  const s1 = ords(t, 1).stack;
  act(t, ledger, uid(0), "lead", { suit: "S" });
  check("going out on the lead: the payer with 10 chips only pays 10 of the 20 owed", t.phase === "result" && ords(t, 2).stack === 0 && ords(t, 1).stack === s1 - 15 && t.outcome.amount === 20 + 15 + 10 + 10, JSON.stringify(t.outcome));
  check("the winner got exactly that", ords(t, 0).stack === w + 55);
  check("conservation with a short payer", total(t) === ledger.in - ledger.out + t.house);
  check("the short payer's loss is in the settled list as what they really paid", ledger.settled.find((x: any) => x.uid === uid(2)).bet === 45 + 10);
}
{
  // the lead clock: a human who doesn't lead gets a random allowed suit (the lowest card of it) and a strike
  const { t, ledger, rng, uid } = mich(["2s 9h", "3s 2h", "4s 6s 3h", "2d 3d"], "5s", 0);
  tick(t, rng, ledger, P.LEAD_MS - 100);
  check("before the clock runs out nothing is led", t.played.length === 0 && t.mode === "lead");
  tick(t, rng, ledger, 200);
  check("after LEAD_MS the lowest card of an allowed suit is led", t.played.length >= 1 && ["2S", "9H"].includes(key(t.played[0])) && ords(t, 0).timeouts === 1, t.played.map(key).join());
  void uid;
}
cardCheck = true;

/* ------------------------------ timeouts, strikes, stale, leaving ------------------------------ */
{
  // the dealer's clock
  const { t, ledger } = four();
  const rng = rngWith(null, 9);
  deal(t, rng, ledger);
  check("the swap has a deadline of SWAP_MS", t.phase === "swap" && t.deadline - NOW <= P.SWAP_MS && t.deadline - NOW > P.SWAP_MS - 100);
  tick(t, rng, ledger, P.SWAP_MS - 200);
  check("still the dealer's choice", t.phase === "swap");
  tick(t, rng, ledger, 300);
  check("the dealer times out: they keep, it's a strike", t.phase === "pick" && S(t, 1).last === "kept" && S(t, 1).timeouts === 1);
  // second strike in a row: pick times out too -> stood up
  for (const u of [2, 3, 4]) act(t, ledger, u, "autopick");
  const credit = ledger.out;
  tick(t, rng, ledger, P.PICK_MS + 10);
  check("two strikes in a row stand the player up: their whole stack goes back to the balance at once", seat(t, 1) === -1 && ledger.out - credit > 0 && t.seats.some((s: any) => s?.leaving && s.uid === 1 && s.stack === 0), `${ledger.out - credit}`);
  check("their seat lingers as a ghost until the deal is over and plays itself", t.seats.some((s: any) => s?.leaving && s.uid === 1) && t.phase === "bet");
  check("a ghost folds out of the betting and the others play on", t.seats.find((s: any) => s?.leaving).folded === true && [2, 3, 4].includes(t.seats[t.toAct].uid));
  check("a ghost never sees a view of itself", view(t, 1).you === null);
  finish(t, rng, ledger, "result");
  check("the ghost still plays Michigan and the deal ends", t.phase === "result");
  tick(t, rng, ledger, P.RESULT_MS + 10);
  check("then the ghost seat is cleared and anything it won goes to the balance", t.seats.every((s: any) => !s || !s.leaving) && t.seats.filter((s: any) => s && !s.bot).length === 3);
  check("chips still balance", total(t) === ledger.in - ledger.out + t.house);
}
{
  // voluntary actions clear the strikes
  const { t, ledger } = four();
  const rng = rngWith(BETDECK);
  deal(t, rng, ledger);
  tick(t, rng, ledger, P.SWAP_MS + 10);
  check("a strike for the dealer", S(t, 1).timeouts === 1);
  act(t, ledger, 1, "autopick");
  check("picking by hand clears it", S(t, 1).timeouts === 0);
}
{
  // the betting clock: check when you can, fold when you can't
  const { t, ledger } = four();
  const rng = rngWith(BETDECK);
  toBetting(t, ledger, rng);
  tick(t, rng, ledger, P.BET_MS + 10);
  check("no bet and the clock runs out: an automatic check", S(t, 2).last === "check" && S(t, 2).timeouts === 1 && t.toAct === seat(t, 3));
  act(t, ledger, 3, "raise", { amount: 10 });
  act(t, ledger, 4, "call");
  act(t, ledger, 1, "call");
  tick(t, rng, ledger, P.BET_MS + 10);
  check("facing a bet the clock runs out: a fold, and with a second strike in a row the player is stood up", seat(t, 2) === -1 && t.seats.some((s: any) => s?.leaving && s.uid === 2 && s.folded) && t.phase === "showdown");
  check("the stood-up player got their chips back", ledger.out === 955, String(ledger.out));
}
{
  // catch-up is deterministic: polling every 250 ms and one big tick give the same table
  const run = (poll: boolean) => {
    const { t, ledger } = table([{ uid: 1, seat: 2, chips: 1000 }]);
    const rng = rngWith(null, 77);
    tick(t, rng, ledger, 100);
    const end = NOW + 400000;
    if (poll) while (NOW < end) tick(t, rng, ledger, 250);
    else tick(t, rng, ledger, end - NOW);
    for (const s of t.seats) if (s) s.seenAt = 0;
    return { json: JSON.stringify(t), out: ledger.out, deal: t.deal, ledger };
  };
  const a = run(true);
  const b = run(false);
  check("polling often and one big tick end in exactly the same state", a.json === b.json && a.out === b.out, `${a.deal} vs ${b.deal} deals`);
  check("that scenario went through whole deals (the human timed out, bots played on)", a.deal >= 1, `${a.deal}`);
  const { t, ledger } = table([{ uid: 1, seat: 2, chips: 1000 }]);
  const rng = rngWith(null, 78);
  tick(t, rng, ledger, 100);
  tick(t, rng, ledger, P.START_MS + 10);
  tick(t, rng, ledger, 10 * 60 * 1000);
  check("an hour-long gap after a deal starts: the absent human is stood up, the money is back, the table is clean", t.seats.every((s: any) => !s) && ledger.out > 0 && ledger.in - ledger.out + t.house === boardSum(t));
}
{
  // stale
  const { t, ledger } = four();
  const rng = rngWith(null, 4);
  tick(t, rng, ledger, 100);
  touchAll(t);
  NOW += T.STALE_MS + 1000;
  for (const u of [1, 2, 4]) S(t, u).seenAt = NOW;
  absorb(ledger, P.tick(t, rng, NOW));
  inv(t, ledger, "stale");
  check("a player who stopped polling is stood up in the wait, with their chips back", seat(t, 3) === -1 && ledger.out === 1000);
}
{
  // standing up during each phase
  const mk = () => {
    const x = four();
    return { ...x, rng: rngWith(BETDECK) };
  };
  {
    const { t, ledger, rng } = mk();
    deal(t, rng, ledger);
    leave(t, ledger, 1);
    check("the dealer leaves during the swap: stack credited at once and the hand is kept", ledger.out === 955 && t.seats.some((s: any) => s?.leaving));
    tick(t, rng, ledger, 10);
    check("the deal carries on at once", t.phase === "pick" && ords(t, 3).last === "kept");
    finish(t, rng, ledger, "result");
    tick(t, rng, ledger, P.RESULT_MS + 10);
    check("and the ghost is gone afterwards", t.phase === "wait" && t.seats.filter((s: any) => s).length === 3 && total(t) === ledger.in - ledger.out + t.house);
  }
  {
    const { t, ledger, rng } = mk();
    deal(t, rng, ledger);
    act(t, ledger, 1, "keep");
    act(t, ledger, 2, "pick", { cards: cs(FIVES[2]) });
    for (const u of [3, 4]) act(t, ledger, u, "pick", { cards: cs(FIVES[u]) });
    leave(t, ledger, 1);
    check("the last player to pick leaves: their best five is used and the bets start", t.phase === "bet" && ords(t, 3).leaving && ords(t, 3).five.length === 5 && ords(t, 3).folded);
    check("a ghost in the betting has folded before it starts", t.toAct === seat(t, 2));
  }
  {
    const { t, ledger, rng } = mk();
    toBetting(t, ledger, rng);
    leave(t, ledger, 2);
    check("leaving on your turn to bet folds you and moves on", t.phase === "bet" && t.toAct === seat(t, 3) && ledger.out === 955);
    leave(t, ledger, 4);
    leave(t, ledger, 1);
    check("the last one standing wins without a fight, their winnings wait for the end", t.phase === "showdown" && t.pokerWinners[0].seat === seat(t, 3) && t.pokerWinners[0].hand === null);
  }
  {
    const { t, ledger, rng } = mk();
    toBetting(t, ledger, rng);
    act(t, ledger, 2, "check");
    leave(t, ledger, 4);
    check("leaving when it isn't your turn folds you quietly", t.phase === "bet" && t.toAct === seat(t, 3));
  }
  {
    // everyone who was in the deal walks out: the deal is played by the table alone, then it's empty
    const { t, ledger, rng } = mk();
    toBetting(t, ledger, rng);
    for (const u of [1, 2, 3, 4]) leave(t, ledger, u);
    tick(t, rng, ledger, 120000);
    check("all four left mid-deal: it plays out (bots/ghosts) and the table ends empty with every chip returned", t.phase === "wait" && t.seats.every((s: any) => s === null) && ledger.out > 0 && ledger.in - ledger.out + t.house === boardSum(t), JSON.stringify([t.phase, ledger.in, ledger.out]));
  }
  {
    const { t, ledger, rng } = mk();
    deal(t, rng, ledger);
    leave(t, ledger, 1);
    const r = P.join(t, 1, "p1", 0, NOW);
    check("a player who just left can sit again right away, in another seat (their old one is still finishing)", r.ok && r.seat === 4, JSON.stringify(r));
    void rng;
  }
}

/* ------------------------------ bots and seats ------------------------------ */
{
  const { t, ledger } = table([{ uid: 1, seat: 2 }, { uid: 2, seat: 0 }]);
  const rng = rngWith(null, 31);
  deal(t, rng, ledger);
  check("two humans: two bots", t.order.length === 4 && t.seats.filter((s: any) => s?.bot).length === 2);
  const j = P.join(t, 3, "p3", 1, NOW);
  check("a seat that's free during a deal can be taken (not dealt in)", j.ok && t.seats[j.seat].inDeal === false);
  const j2 = P.join(t, 4, "p4", 1, NOW);
  check("with every seat full (bots included) the last person is told to wait for the deal to finish", j2.ok === false && /full/i.test(j2.error));
  finish(t, rng, ledger, "result");
  check("while the result is on show the bots stay (so the result stays readable)", P.join(t, 4, "p4", 1, NOW).ok === false);
  tick(t, rng, ledger, P.RESULT_MS + 10);
  const j3 = P.join(t, 4, "p4", 1, NOW);
  check("between deals a bot gives up its seat to a person", j3.ok === true && t.seats.filter((s: any) => s?.bot).length === 1);
  check("the house counter follows the bots' stacks", ledger.in - ledger.out + t.house === total(t));
  const bots = t.seats.filter((s: any) => s?.bot).length;
  tick(t, rng, ledger, P.START_MS + 10);
  check("the next deal only has room for as many bots as there are free seats (chipless people keep theirs)", t.phase === "swap" && t.order.length === 3 && S(t, 4).inDeal === false && S(t, 3).inDeal === false && t.seats.filter((s: any) => s?.bot).length === 1 && bots >= 1, `${t.order.length}`);
}
{
  // five humans: no bots, and the dealer moves on every deal
  const { t, ledger } = table([1, 2, 3, 4, 5].map((u) => ({ uid: u, seat: u - 1 })));
  const rng = rngWith(null, 41);
  deal(t, rng, ledger);
  check("five humans: no bots and nine cards or eight each", t.seats.every((s: any) => s && !s.bot) && t.order.length === 5);
  const d1 = t.dealer;
  finish(t, rng, ledger, "result");
  tick(t, rng, ledger, P.RESULT_MS + 10);
  tick(t, rng, ledger, P.START_MS + 10);
  check("the dealer button moves one seat clockwise each deal", t.phase === "swap" && t.dealer === (d1 + 1) % 5, `${d1} -> ${t.dealer}`);
  check("everybody's hand is private to them", [1, 2, 3, 4, 5].every((u) => leaks(t, u).length === 0));
}
{
  // leftover board chips outlive everybody leaving and are there for the next person
  const { t, ledger } = table([{ uid: 1, seat: 2 }]);
  const rng = rngWith(null, 55);
  deal(t, rng, ledger);
  leave(t, ledger, 1);
  tick(t, rng, ledger, 200000);
  const kept = boardSum(t);
  const { t: t2 } = { t };
  const b = P.join(t2, 9, "nine", 2, NOW);
  check("the board keeps its chips with nobody at the table", kept > 0 && t.seats.every((s: any) => s === null || s.uid === 9) && b.ok);
}

/* ------------------------------ the engine wrapper ------------------------------ */
{
  // @ts-expect-error -- same
  const E: any = await import("../tableEngines.ts");
  const rng = rngWith(null, 2);
  const e = E.engineFor("tripoley", rng);
  const t = e.init();
  check("engineFor knows tripoley", !!e && e.slug === "tripoley" && e.actions.includes("autopick") && e.actions.includes("lead") && e.valid(t) && !e.valid({ seats: [] }));
  const who = (id: number, money = 5000) => ({ id, name: `u${id}`, dev: false, money, maxBet: 1e9 });
  check("join through the engine", e.act(t, who(1), "join", { seat: 2 }, NOW).ok && t.seats[2].uid === 1);
  check("a buy-in you can't afford is a 402", (() => { const r = e.act(t, who(1, 100), "buyin", { amount: 500 }, NOW); return !r.ok && r.status === 402; })());
  const b = e.act(t, who(1), "buyin", { amount: 500 }, NOW);
  check("a buy-in through the engine debits", b.ok && b.money.debit.amount === 500);
  check("touch ignores strangers and returns the last stamp for a seated player", e.touch(t, 99, NOW) === null && e.touch(t, 1, NOW + 5) === NOW);
  check("a full table is a 409", (() => { for (let u = 2; u <= 5; u++) e.act(t, who(u), "join", { seat: 0 }, NOW); const r = e.act(t, who(6), "join", {}, NOW); return !r.ok && r.status === 409; })());
  check("unknown actions are errors, not crashes", e.act(t, who(1), "dance", {}, NOW).ok === false && e.act(t, who(1), "pick", null, NOW).ok === false);
  check("view goes through the engine", e.view(t, 1, NOW).game === "tripoley");
  const m = e.act(t, who(1), "leave", {}, NOW);
  check("leaving through the engine returns the chips", m.ok && m.money.credits[0].amount === 500);
}

/* ------------------------------ thousands of random deals ------------------------------ */
function fuzz(seed: number, deals: number) {
  const rng = rngWith(null, seed);
  const pick = rngWith(null, seed * 31 + 7);
  const r = (a: number, b: number) => pick.int(a, b);
  const t = P.newTable();
  const ledger: Ledger = { in: 0, out: 0, settled: [] };
  const uids = [1, 2, 3, 4, 5, 6];
  const bad: string[] = [];
  const phases: Record<string, number> = {};
  const outcomes: Record<string, number> = { out: 0, blocked: 0 };
  let steps = 0;
  let leakChecks = 0;
  let lastDeal = 0;
  const note = (s: string) => bad.length < 8 && bad.push(`seed ${seed} step ${steps}: ${s}`);
  const guard = () => {
    const before = invBad.length;
    inv(t, ledger, `fuzz ${seed}`);
    return invBad.length === before;
  };
  const leakCheck = (uid: number) => {
    leakChecks++;
    const l = leaks(t, uid);
    if (l.length) note(`leak to ${uid} (${t.phase}): ${l.join()}`);
  };
  const move = (uid: number) => {
    const i = seat(t, uid);
    if (i < 0) {
      if (r(0, 9) < 4) {
        const j = P.join(t, uid, `u${uid}`, r(0, 4), NOW);
        if (j.ok) {
          const b = P.buyin(t, uid, 5 * r(60, 600));
          if (b.ok) ledger.in += b.money.debit.amount;
        }
      }
      return;
    }
    const s = t.seats[i];
    const roll = r(0, 99);
    if (roll < 2) return leave(t, ledger, uid);
    if (roll < 7) {
      const b = P.buyin(t, uid, r(0, 1) ? 5 * r(1, 700) : r(-5, 9000));
      if (b.ok) ledger.in += b.money.debit.amount;
      return;
    }
    if (roll < 12) {
      const names = ["swap", "keep", "pick", "autopick", "fold", "check", "call", "raise", "lead", "bogus", "join", "buyin"];
      const body = [{}, { cards: ["x"] }, { amount: "7" }, { amount: NaN }, { suit: "Z" }, null, { cards: s.hand.slice(0, 5) }, { amount: 1e9 }, { amount: -5 }][r(0, 8)];
      act(t, ledger, uid, names[r(0, names.length - 1)], body);
      return;
    }
    if (roll < 20) return; // thinking
    if (t.phase === "swap" && t.dealer === i) act(t, ledger, uid, r(0, 1) ? "swap" : "keep");
    else if (t.phase === "pick" && s.inDeal) {
      if (r(0, 2) === 0) act(t, ledger, uid, "autopick");
      else {
        const hand = [...s.hand];
        const cards: any[] = [];
        while (cards.length < 5) cards.push(hand.splice(r(0, hand.length - 1), 1)[0]);
        act(t, ledger, uid, "pick", { cards });
      }
    } else if (t.phase === "bet" && t.toAct === i) {
      const v = view(t, uid);
      const k = r(0, 9);
      if (k < 2) act(t, ledger, uid, "fold");
      else if (k < 5) act(t, ledger, uid, v.toCall > 0 ? "call" : "check");
      else if (v.maxRaiseTo > 0) act(t, ledger, uid, "raise", { amount: r(0, 1) ? v.minRaiseTo : v.minRaiseTo + P.CHIP * r(0, Math.max(0, (v.maxRaiseTo - v.minRaiseTo) / P.CHIP)) });
      else act(t, ledger, uid, v.toCall > 0 ? "call" : "check");
    } else if (t.phase === "michigan" && t.mode === "lead" && t.toLead === i) {
      const o = view(t, uid).leadOptions;
      if (o && o.length) act(t, ledger, uid, "lead", { suit: o[r(0, o.length - 1)].suit });
    }
  };
  for (; steps < 600000 && t.deal < deals; steps++) {
    NOW += [30, 200, 700, 1300, 3000, 9000, 16000, 26000][r(0, 7)];
    for (const s of t.seats) if (s && !s.bot && r(0, 99) < 96) s.seenAt = NOW;
    const was = t.phase;
    absorb(ledger, P.tick(t, rng, NOW));
    if (!guard()) break;
    phases[t.phase] = (phases[t.phase] ?? 0) + 1;
    if (was !== "result" && t.phase === "result") outcomes[t.outcome.kind]++;
    for (const uid of [...uids].sort(() => r(-1, 1))) {
      if (r(0, 99) < 55) {
        move(uid);
        if (!guard()) return { bad, steps, ledger, t, phases, outcomes, leakChecks };
        if (t.deal !== lastDeal) lastDeal = t.deal;
      }
    }
    for (const u of uids) if (r(0, 99) < 25 || t.phase === "michigan") leakCheck(u);
    if (bad.length) break;
  }
  return { bad, steps, ledger, t, phases, outcomes, leakChecks };
}
{
  let deals = 0;
  let steps = 0;
  let leakChecks = 0;
  const badAll: string[] = [];
  const phases: Record<string, number> = {};
  const outcomes: Record<string, number> = { out: 0, blocked: 0 };
  const t0 = Date.now();
  for (const seed of [101, 202, 303, 404]) {
    const before = invBad.length;
    const r = fuzz(seed, 600);
    deals += r.t.deal;
    steps += r.steps;
    leakChecks += r.leakChecks;
    badAll.push(...r.bad, ...invBad.slice(before, before + 4));
    for (const [k, v] of Object.entries(r.phases)) phases[k] = (phases[k] ?? 0) + (v as number);
    outcomes.out += r.outcomes.out;
    outcomes.blocked += r.outcomes.blocked;
  }
  check(`random play over ${deals} deals (${steps} steps, ${((Date.now() - t0) / 1000).toFixed(0)}s): no invariant ever broke`, badAll.length === 0 && deals >= 2400, badAll.slice(0, 5).join(" | ") || `${deals} deals`);
  check("...and both kinds of ending showed up", outcomes.out > 100 && outcomes.blocked > 0 && phases.michigan > 0 && phases.showdown > 0, JSON.stringify(outcomes));
  check(`...and no hidden card was ever in anybody's view (${leakChecks} view checks)`, !badAll.some((b) => /leak/.test(b)) && leakChecks > 10000);
}
check(`chips were conserved after every one of ${invChecks} checked steps`, invBad.length === 0, invBad.slice(0, 3).join(" | "));

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
