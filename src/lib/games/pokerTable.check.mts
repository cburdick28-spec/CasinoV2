/* eslint-disable @typescript-eslint/no-explicit-any */
// Proof script for pokerTable.ts. Run from the repo root:
//   node --experimental-strip-types src/lib/games/pokerTable.check.mts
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
const P: any = await import("./pokerTable.ts");
// @ts-expect-error -- same
const T: any = await import("./roundTable.ts");

let failed = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  " + detail : ""}`);
  if (!ok) failed++;
};

/** "As" -> ace of spades, "10h" -> ten of hearts. */
const c = (s: string) => ({ rank: s.slice(0, -1), suit: s.slice(-1).toUpperCase() });
/** A deck that deals exactly `seq` first (the engine pops from the end). */
const rigged = (seq: string[]) => {
  const all: any[] = [];
  for (const suit of ["S", "H", "D", "C"]) for (const rank of ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"]) all.push({ rank, suit });
  const used = new Set(seq.map((x) => JSON.stringify(c(x))));
  const rest = all.filter((x) => !used.has(JSON.stringify(x)));
  return [...rest, ...seq.map(c).reverse()];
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

let NOW = 1_000_000;
/** A table with players seated at the given seats and bought in. Returns the table and a ledger of chips in/out. */
function setup(players: { uid: number; seat: number; chips: number }[]) {
  const t = P.newTable();
  const ledger = { in: 0, out: 0 };
  for (const p of players) {
    P.join(t, p.uid, `p${p.uid}`, p.seat, NOW);
    const r = P.buyin(t, p.uid, p.chips);
    if (!r.ok) throw new Error(r.error);
    ledger.in += r.money.debit.amount;
  }
  return { t, ledger };
}
const out = (ledger: { out: number }, m: any) => {
  for (const x of m.credits) ledger.out += x.amount;
  return m;
};
const stacks = (t: any) => t.seats.map((s: any) => (s ? s.stack : null));
const touchAll = (t: any) => t.seats.forEach((s: any) => s && (s.seenAt = NOW));
const advanceTo = (t: any, rng: any, ledger: any, ms: number) => {
  NOW += ms;
  touchAll(t);
  return out(ledger, P.tick(t, rng, NOW));
};
const act = (t: any, ledger: any, uid: number, kind: string, amount = 0) => {
  const r = P.act(t, uid, kind, amount, NOW);
  if (r.ok) out(ledger, r.money);
  return r;
};
const chipsAt = (t: any) => t.seats.reduce((n: number, s: any) => n + (s ? s.stack + (t.phase === "hand" ? s.total : 0) : 0), 0);

/* ------------------------------ sitting and buying in ------------------------------ */
{
  const t = P.newTable();
  check("join gives the wanted seat", P.join(t, 1, "a", 2, NOW).seat === 2);
  check("joining twice keeps the seat", P.join(t, 1, "a", 0, NOW).seat === 2);
  check("a second player wanting the same seat gets a neighbour", [1, 3].includes(P.join(t, 2, "b", 2, NOW).seat));
  for (let u = 3; u <= 5; u++) P.join(t, u, `p${u}`, 2, NOW);
  check("a sixth player is turned away", P.join(t, 6, "f", 2, NOW).ok === false);
  check("buy-in below the minimum is refused", P.buyin(t, 1, P.MIN_BUYIN - 1).ok === false);
  check("buy-in above the maximum is refused", P.buyin(t, 1, P.MAX_BUYIN + 1).ok === false);
  const r = P.buyin(t, 1, 500);
  check("a buy-in debits exactly that much and seats the chips", r.ok && r.money.debit.amount === 500 && t.seats[2].stack === 500);
  check("top-ups can be any size up to the cap", P.buyin(t, 1, 50).ok && t.seats[2].stack === 550);
  check("you can't go over the cap by topping up", P.buyin(t, 1, P.MAX_BUYIN).ok === false);
  check("a stranger can't buy in", P.buyin(t, 99, 500).ok === false);
  const m = P.leave(t, 1, NOW);
  check("standing up hands the whole stack back", m.credits.length === 1 && m.credits[0].amount === 550 && t.seats[2] === null);
}

/* ------------------------------ heads-up: blinds, folding ------------------------------ */
{
  const { t, ledger } = setup([{ uid: 1, seat: 0, chips: 1000 }, { uid: 2, seat: 1, chips: 1000 }]);
  const rng = rngWith(rigged(["Ks", "As", "Kh", "Ah", "2c", "7d", "9h", "3c", "Jd", "4c", "5d"]));
  advanceTo(t, rng, ledger, 100);
  check("no hand until the start delay has passed", t.phase === "wait" && t.deadline !== null);
  advanceTo(t, rng, ledger, P.START_MS + 10);
  check("the hand starts", t.phase === "hand" && t.hand === 1);
  check("heads-up: the button posts the small blind, the other the big blind", t.button === 0 && t.seats[0].bet === 10 && t.seats[1].bet === 20, JSON.stringify([t.button, t.seats[0].bet, t.seats[1].bet]));
  check("heads-up: the button acts first pre-flop", t.toAct === 0);
  check("hole cards dealt left of the button first", t.seats[1].cards[0].rank === "K" && t.seats[0].cards[0].rank === "A");
  const v0 = P.viewFor(t, 1, NOW);
  const v1 = P.viewFor(t, 2, NOW);
  check("a player sees their own cards and only card backs for the other", v0.seats[0].cards[0].rank === "A" && v0.seats[1].cards.every((x: any) => x === null));
  check("the deck never reaches a view", !JSON.stringify(v0).includes("deck") && !JSON.stringify(v1).includes("deck"));
  check("toCall is the shortfall for the player to act, 0 for the other", v0.toCall === 10 && v1.toCall === 0, `${v0.toCall}/${v1.toCall}`);
  check("not your turn is refused", act(t, ledger, 2, "check").ok === false);
  check("you can't check facing a bet", act(t, ledger, 1, "check").ok === false);
  check("a raise under the minimum is refused", act(t, ledger, 1, "raise", 30).ok === false);
  check("a raise above the stack is refused", act(t, ledger, 1, "raise", 5000).ok === false);
  check("folding out of the small blind ends the hand", act(t, ledger, 1, "fold").ok && t.phase === "showdown");
  check("the big blind takes the pot (30)", t.seats[1].stack === 1010 && t.seats[0].stack === 990, JSON.stringify(stacks(t)));
  check("nobody has to show a hand nobody called", t.shown.length === 0 && P.viewFor(t, 1, NOW).seats[1].cards.every((x: any) => x === null));
  check("chips balance after the hand", chipsAt(t) + 0 === 2000 && ledger.in - ledger.out === 2000);
  advanceTo(t, rng, ledger, P.FOLD_WIN_MS + 10);
  check("the table clears and waits for the next deal", t.phase === "wait" && t.board.length === 0 && t.seats[0].cards.length === 0);
}

/* ------------------------------ heads-up showdown ------------------------------ */
{
  const { t, ledger } = setup([{ uid: 1, seat: 0, chips: 1000 }, { uid: 2, seat: 1, chips: 1000 }]);
  const rng = rngWith(rigged(["Ks", "As", "Kh", "Ah", "2c", "7d", "9h", "3c", "Jd", "4c", "5d", "8h"]));
  advanceTo(t, rng, ledger, 100);
  advanceTo(t, rng, ledger, P.START_MS + 10);
  check("small blind completes", act(t, ledger, 1, "call").ok && t.toAct === 1, String(t.toAct));
  check("the big blind has the option to check", act(t, ledger, 2, "check").ok && t.stage === "flop" && t.board.length === 3);
  check("post-flop the big blind (first left of the button) acts first", t.toAct === 1);
  act(t, ledger, 2, "check");
  act(t, ledger, 1, "check");
  check("turn dealt", t.stage === "turn" && t.board.length === 4);
  act(t, ledger, 2, "raise", 100);
  check("a raise is answered by the caller", t.toAct === 0 && t.currentBet === 100);
  check("calling a bet moves on to the river", act(t, ledger, 1, "call").ok && t.stage === "river" && t.board.length === 5);
  act(t, ledger, 2, "check");
  act(t, ledger, 1, "check");
  check("river over: showdown with the right winner", t.phase === "showdown" && t.winners.length === 1 && t.winners[0].seat === 0 && t.winners[0].hand === "Pair", JSON.stringify(t.winners));
  check("winner takes the pot (240), both hands are turned over", t.seats[0].stack === 1120 && t.seats[1].stack === 880 && t.shown.length === 2, JSON.stringify(stacks(t)));
  const v = P.viewFor(t, 2, NOW);
  check("at the showdown everybody sees both hands", v.seats[0].cards[0] && v.seats[0].cards[0].rank === "A");
  check("settled entries: loser bets 120 gets 0, winner bets 120 gets 240", t.seats[0].won === 240 && t.seats[1].won === 0);
  check("chips balance", chipsAt(t) === 2000 - 0 || stacks(t).reduce((a: number, b: number) => a + (b ?? 0), 0) === 2000);
}

/* ------------------------------ folded hands are turned face-up ------------------------------ */
{
  const { t, ledger } = setup([{ uid: 1, seat: 0, chips: 1000 }, { uid: 2, seat: 1, chips: 1000 }, { uid: 3, seat: 2, chips: 1000 }]);
  const rng = rngWith(null, 7);
  advanceTo(t, rng, ledger, 100);
  advanceTo(t, rng, ledger, P.START_MS + 10);
  const folder = t.toAct;
  const folderUid = t.seats[folder].uid;
  const others = t.seats.map((s: any, i: number) => (s && i !== folder ? s.uid : null)).filter((u: any) => u !== null);
  check("before folding nobody sees the other hands", others.every((u: number) => P.viewFor(t, u, NOW).seats[folder].cards.every((x: any) => x === null)));
  check("the player to act folds", act(t, ledger, folderUid, "fold").ok && t.seats[folder].folded);
  const seeFold = P.viewFor(t, others[0], NOW).seats[folder].cards;
  check("a folded hand is face-up to the others", P.REVEAL_FOLDED && seeFold.length === 2 && seeFold.every((x: any) => x && x.rank && x.suit));
  const live = t.seats.findIndex((s: any, i: number) => s && i !== folder && s.uid !== others[0]);
  check("a hand still in play stays face-down", P.viewFor(t, others[0], NOW).seats[live].cards.every((x: any) => x === null));
}

/* ------------------------------ three all-in stacks: side pots ------------------------------ */
{
  const { t, ledger } = setup([{ uid: 1, seat: 0, chips: 200 }, { uid: 2, seat: 1, chips: 400 }, { uid: 3, seat: 2, chips: 600 }]);
  // deal order from the seat left of the button (seat 1): 1, 2, 0, then again
  const rng = rngWith(rigged(["Ks", "Qs", "As", "Kh", "Qh", "Ah", "2c", "7d", "9h", "Jc", "3d", "4c", "5d", "8h"]));
  advanceTo(t, rng, ledger, 100);
  advanceTo(t, rng, ledger, P.START_MS + 10);
  check("three-handed: blinds from the two seats left of the button", t.seats[1].bet === 10 && t.seats[2].bet === 20 && t.toAct === 0, JSON.stringify([t.seats[1].bet, t.seats[2].bet, t.toAct]));
  check("A shoves 200", act(t, ledger, 1, "allin").ok && t.seats[0].allIn && t.currentBet === 200);
  check("B shoves 400 (a raise)", act(t, ledger, 2, "allin").ok && t.currentBet === 400);
  check("C shoves 600", act(t, ledger, 3, "allin").ok);
  check("everyone is all-in: the board runs out to a showdown", t.phase === "showdown" && t.board.length === 5, t.phase);
  // A has aces (best), B kings, C queens
  check("main pot (600) to the best hand, side pot (400) to the next, the uncalled 200 back to C", JSON.stringify(stacks(t).slice(0, 3)) === JSON.stringify([600, 400, 200]), JSON.stringify(stacks(t)));
  check("winners list matches", t.winners.length === 3, JSON.stringify(t.winners));
  check("chips balance", stacks(t).reduce((a: number, b: number) => a + (b ?? 0), 0) === 1200);
}

/* ------------------------------ a chopped pot ------------------------------ */
{
  const { t, ledger } = setup([{ uid: 1, seat: 0, chips: 1000 }, { uid: 2, seat: 1, chips: 1000 }]);
  const rng = rngWith(rigged(["2c", "4c", "3d", "5d", "9d", "As", "Ks", "Qs", "8d", "Js", "8c", "10s"]));
  advanceTo(t, rng, ledger, 100);
  advanceTo(t, rng, ledger, P.START_MS + 10);
  act(t, ledger, 1, "call");
  act(t, ledger, 2, "check");
  for (let k = 0; k < 3; k++) {
    act(t, ledger, 2, "check");
    act(t, ledger, 1, "check");
  }
  check("the royal flush on the board is a split", t.phase === "showdown" && t.winners.length === 2 && t.winners[0].amount === 20 && t.winners[1].amount === 20, JSON.stringify(t.winners));
  check("both stacks unchanged", t.seats[0].stack === 1000 && t.seats[1].stack === 1000);
}

/* ------------------------------ time: time-outs, stale players, leaving ------------------------------ */
{
  const { t, ledger } = setup([{ uid: 1, seat: 0, chips: 1000 }, { uid: 2, seat: 1, chips: 1000 }]);
  const rng = rngWith(null, 7);
  advanceTo(t, rng, ledger, 100);
  advanceTo(t, rng, ledger, P.START_MS + 10);
  check("the player to act has a deadline", t.deadline !== null && t.toAct === 0);
  advanceTo(t, rng, ledger, P.ACTION_MS + 10);
  check("running out of time folds when facing a bet", t.phase === "showdown" && t.seats[0].folded && t.seats[1].stack === 1010, JSON.stringify(stacks(t)));
  advanceTo(t, rng, ledger, P.FOLD_WIN_MS + 10);
  advanceTo(t, rng, ledger, P.START_MS + 10);
  check("next hand dealt with the button moved", t.phase === "hand" && t.hand === 2 && t.button === 1, JSON.stringify([t.phase, t.hand, t.button]));
}
{
  const { t, ledger } = setup([{ uid: 1, seat: 0, chips: 1000 }, { uid: 2, seat: 1, chips: 1000 }]);
  const rng = rngWith(null, 9);
  advanceTo(t, rng, ledger, 100);
  advanceTo(t, rng, ledger, P.START_MS + 10);
  // player 2 goes quiet: only player 1 keeps checking in
  const before = ledger.out;
  NOW += T.STALE_MS + 1000;
  t.seats[0].seenAt = NOW;
  out(ledger, P.tick(t, rng, NOW));
  check("a stale player folds, the pot goes to the other, and the seat is emptied of its stack", t.seats[1] === null || t.seats[1].leaving, JSON.stringify(t.seats[1]));
  check("the stale player's stack is credited back to them (minus what was in the pot)", ledger.out > before, `${before} -> ${ledger.out}`);
  check("the other player won the blinds", t.phase === "showdown" && t.winners[0].seat === 0);
  advanceTo(t, rng, ledger, P.FOLD_WIN_MS + 10);
  check("then the ghost seat is cleared", t.seats[1] === null && t.phase === "wait");
  check("chips balance", chipsAt(t) === ledger.in - ledger.out);
}
{
  const { t, ledger } = setup([{ uid: 1, seat: 0, chips: 1000 }, { uid: 2, seat: 1, chips: 1000 }, { uid: 3, seat: 2, chips: 1000 }]);
  const rng = rngWith(null, 3);
  advanceTo(t, rng, ledger, 100);
  advanceTo(t, rng, ledger, P.START_MS + 10);
  const who = t.toAct;
  const uid = t.seats[who].uid;
  out(ledger, P.leave(t, uid, NOW));
  check("standing up mid-hand: stack credited at once, hand goes on without them", t.seats[who].leaving && t.seats[who].folded && t.seats[who].stack === 0 && t.phase === "hand");
  check("the seat can't be acted from any more", P.act(t, uid, "check", 0, NOW).ok === false);
  check("the view shows them as not seated", P.viewFor(t, uid, NOW).you === null);
  check("chips balance mid-hand", chipsAt(t) === ledger.in - ledger.out, `${chipsAt(t)} vs ${ledger.in - ledger.out}`);
}

/* ------------------------------ random play: chips are never made or lost ------------------------------ */
{
  for (const seed of [1, 2, 3, 4]) {
    const rng = rngWith(null, seed);
    const t = P.newTable();
    const ledger = { in: 0, out: 0 };
    let hands = 0, shows = 0, sidePots = 0;
    let bad = "";
    const pick = <X,>(a: X[]) => a[Math.floor(rng.float() * a.length)];
    for (let step = 0; step < 6000 && !bad; step++) {
      NOW += pick([0, 50, 500, 2000, 9000, 26000]);
      for (const s of t.seats) if (s && rng.float() < 0.97) s.seenAt = NOW; // the odd player goes quiet and goes stale
      out(ledger, P.tick(t, rng, NOW));
      const uid = 1 + Math.floor(rng.float() * 6);
      const r = rng.float();
      if (r < 0.12) P.join(t, uid, `p${uid}`, Math.floor(rng.float() * 5), NOW);
      else if (r < 0.3) {
        const b = P.buyin(t, uid, pick([20, 200, 500, 1000, 2000]));
        if (b.ok) ledger.in += b.money.debit.amount;
      } else if (r < 0.34) out(ledger, P.leave(t, uid, NOW));
      else if (t.phase === "hand" && t.toAct >= 0) {
        const s = t.seats[t.toAct];
        const kind = pick(["fold", "check", "call", "raise", "raise", "allin", "call", "check"]);
        const to = t.currentBet + pick([0, 1, t.minRaise, t.minRaise * 2, 100, 700]);
        const res = P.act(t, s.uid, kind, to, NOW);
        if (res.ok) out(ledger, res.money);
      }
      // invariants
      const held = chipsAt(t);
      if (held !== ledger.in - ledger.out) bad = `step ${step}: chips ${held} != in ${ledger.in} - out ${ledger.out} (phase ${t.phase})`;
      for (const s of t.seats) {
        if (!s) continue;
        if (s.stack < 0 || s.bet < 0 || s.total < s.bet) bad = `step ${step}: bad seat ${JSON.stringify({ ...s, cards: 0 })}`;
        if (s.stack > P.MAX_BUYIN * 8) bad = `step ${step}: absurd stack`;
      }
      if (t.phase === "hand") {
        const s = t.seats[t.toAct];
        if (!s || !s.inHand || s.folded || s.allIn) bad = `step ${step}: toAct ${t.toAct} is not able to act`;
        if (contenders(t).length < 2) bad = `step ${step}: hand running with <2 contenders`;
      }
      // (every chip paid out is covered by the ledger check above: Σ stacks must equal buy-ins minus credits at every step)
      if (t.phase === "showdown" && t.hand !== hands) {
        hands = t.hand;
        if (t.shown.length > 1) shows += 1;
        if (new Set(t.seats.map((s: any) => (s ? s.total : 0)).filter((n: number) => n > 0)).size > 2) sidePots += 1;
      }
      if (JSON.stringify(P.viewFor(t, 1, NOW)).includes('"deck"')) bad = `step ${step}: deck in a view`;
      // a view never shows someone else's face-down cards
      const v = P.viewFor(t, 1, NOW);
      v.seats.forEach((s: any, i: number) => {
        if (s && i !== v.you && s.cards.some((x: any) => x) && !t.shown.includes(i) && !(s.folded && P.REVEAL_FOLDED)) bad = `step ${step}: leaked cards of seat ${i}`;
      });
    }
    // everybody goes home: all chips come back
    for (let u = 1; u <= 6; u++) out(ledger, P.leave(t, u, NOW));
    for (let k = 0; k < 6; k++) out(ledger, P.tick(t, rng, (NOW += 10000)));
    for (let u = 1; u <= 6; u++) out(ledger, P.leave(t, u, NOW));
    check(`random play (seed ${seed}): ${hands} hands, ${shows} showdowns, ${sidePots} with side pots, invariants hold`, !bad && hands > 30, bad || `${hands} hands`);
    check(`random play (seed ${seed}): after everybody leaves every chip is back in a balance`, ledger.in === ledger.out && t.seats.every((s: any) => s === null), `in ${ledger.in} out ${ledger.out} seats ${JSON.stringify(t.seats.map((s: any) => s && s.stack))}`);
  }
}

function contenders(t: any) {
  return t.seats.flatMap((s: any, i: number) => (s && s.inHand && !s.folded ? [i] : []));
}

console.log(failed ? `\n${failed} CHECK(S) FAILED` : "\nALL CHECKS PASSED");
process.exit(failed ? 1 : 0);
