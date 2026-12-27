/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars, prefer-const */
// Proof script for bjTable.ts. Run from the repo root:
//   node --experimental-strip-types src/lib/games/bjTable.check.mts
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
const T = await import("./bjTable.ts");
type Card = { rank: string; suit: string };

let failed = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  " + detail : ""}`);
  if (!ok) failed++;
};
const c = (rank: string, suit = "S"): Card => ({ rank, suit });
/** A shoe that deals exactly these cards, in this order (pop() takes from the end). */
const rig = (t: any, ...cards: Card[]) => {
  t.shoe = [...Array(60)].map(() => c("2", "D")).concat([...cards].reverse());
};
const ident = <X,>(a: X[]) => a.slice();
const fresh = () => T.newTable(ident as any);
const total = (m: any) => m.credits.reduce((s: number, x: any) => s + x.amount, 0);

// helper: two players bet, round dealt (order dealt: p1,p2? seats left to right, two passes, dealer second)
function setup(bets: [number, number][], cards: Card[], t = fresh()) {
  let now = 1000;
  bets.forEach(([uid], i) => T.sit(t, uid, "p" + uid, i, now));
  rig(t, ...cards);
  const debits: number[] = [];
  for (const [uid, amt] of bets) {
    const r: any = T.placeBet(t, uid, amt, now);
    debits.push(r.money.debit.amount);
  }
  const m = T.tick(t, now, ident as any); // everyone bet: deals immediately
  return { t, now, m, debits };
}

// 1. seating -------------------------------------------------------------------------
{
  const t = fresh();
  const a: any = T.sit(t, 1, "a", 2, 0);
  const b: any = T.sit(t, 2, "b", 2, 0);
  const again: any = T.sit(t, 1, "a", 0, 0);
  check("first player gets the seat they asked for, next gets the nearest free one", a.seat === 2 && b.seat === 1 || b.seat === 3, `a=${a.seat} b=${b.seat}`);
  check("sitting twice keeps your seat", again.seat === a.seat);
  for (let u = 3; u <= 5; u++) T.sit(t, u, "x", 0, 0);
  const full: any = T.sit(t, 99, "z", 0, 0);
  check("a full table says so", !full.ok && /full/i.test(full.error));
}

// 2. betting window + deal order + hidden hole card ------------------------------------
{
  // deal order: pass 1: p1, p2, dealer; pass 2: p1, p2, dealer
  const { t, m, debits } = setup([[1, 100], [2, 50]], [c("10"), c("9"), c("7"), c("8"), c("9", "H"), c("6")]);
  // p1: 10 8 = 18; p2: 9 9 = 18; dealer: 7 + 6(hole)
  check("everyone betting deals straight away", t.phase === "playing" && t.turn === 0);
  check("bets are debited exactly once each", debits[0] === 100 && debits[1] === 50);
  const v1 = T.viewFor(t, 1, 5000);
  check("hole card is hidden from every viewer while playing", v1.dealer.length === 2 && v1.dealer[1] === null && v1.dealerValue === 7);
  check("the shoe is never in the view", !("shoe" in (v1 as any)) && !JSON.stringify(v1).includes("shoe"));
  check("view knows which seat is yours", v1.you === 0 && T.viewFor(t, 2, 0).you === 1 && T.viewFor(t, null, 0).you === null, `you=${v1.you}/${T.viewFor(t, 2, 0).you}`);
  const bad: any = T.act(t, 2, "hit", 2000, ident as any);
  check("acting out of turn is refused", !bad.ok);
  const s1: any = T.act(t, 1, "stand", 2000, ident as any);
  check("stand passes the turn to the next player", s1.ok && t.turn === 1, `turn=${t.turn}`);
}

// 3. payouts ---------------------------------------------------------------------------
{
  // single player vs dealer; deal order: p1, dealer, p1, dealer (hole)
  const cases: [string, Card[], string[], number, string][] = [
    // name, cards [p1a, dealerUp, p1b, dealerHole, ...draws], actions, expected credit, expected result
    ["win: player 20 vs dealer 18", [c("10"), c("10", "H"), c("10", "D"), c("8")], ["stand"], 200, "win"],
    ["lose: player 17 vs dealer 18", [c("10"), c("10", "H"), c("7"), c("8")], ["stand"], 0, "lose"],
    ["push: 18 vs 18", [c("10"), c("10", "H"), c("8"), c("8")], ["stand"], 100, "push"],
    ["blackjack pays 3:2 (bet 100 -> 250 back)", [c("A"), c("9", "H"), c("K"), c("8")], [], 250, "bj"],
    ["both blackjack push", [c("A"), c("A", "H"), c("K"), c("K", "H")], [], 100, "push"],
    ["dealer blackjack beats a 20 and ends the round at once", [c("10"), c("A", "H"), c("10", "D"), c("K")], [], 0, "lose"],
    ["bust loses even if the dealer busts too", [c("10"), c("6", "H"), c("6"), c("10", "D"), c("K"), c("K", "D")], ["hit"], 0, "lose"],
    ["dealer draws to 17 then busts: player wins", [c("10"), c("6", "H"), c("8"), c("10", "D"), c("K")], ["stand"], 200, "win"],
    ["dealer stands on soft 17", [c("10"), c("A", "H"), c("8"), c("6", "D")], ["stand"], 200, "win"],
  ];
  for (const [name, cards, actions, credit, result] of cases) {
    const { t, m } = setup([[1, 100]], cards);
    let money = m;
    for (const a of actions) money = (T.act(t, 1, a as any, 3000, ident as any) as any).money;
    const seat = t.seats.find((s: any) => s?.uid === 1)!;
    check(name, t.phase === "settle" && seat.result === result && total(money) === credit, `phase=${t.phase} result=${seat.result} credit=${total(money)} dealer=${t.dealer.map((x: Card) => x.rank).join(",")}`);
  }
}

// 3b. hitting without busting keeps your turn --------------------------------------------
{
  // p1: 2+3 = 5, then hits 4, 3, 8 -> 5, 9, 12, 20; p2 waits. Dealer 10+7.
  const { t } = setup([[1, 100], [2, 100]], [c("2"), c("9"), c("10", "H"), c("3"), c("9", "D"), c("7"), c("4"), c("3", "D"), c("8")]);
  const r1: any = T.act(t, 1, "hit", 2000, ident as any);
  check("a hit that doesn't bust keeps the turn and resets the clock", r1.ok && t.turn === 0 && t.deadline === 2000 + T.TURN_MS && t.seats[0]!.status === "playing", `turn=${t.turn} status=${t.seats[0]!.status}`);
  const other: any = T.act(t, 2, "stand", 2100, ident as any);
  check("the next player still can't act while you keep hitting", !other.ok);
  T.act(t, 1, "hit", 2200, ident as any); T.act(t, 1, "hit", 2300, ident as any);
  check("three hits in a row are all yours (5 -> 9 -> 12 -> 20)", t.turn === 0 && t.seats[0]!.cards.length === 5 && T.viewFor(t, 1, 0).seats[0]!.value === 20, `cards=${t.seats[0]!.cards.length}`);
  T.act(t, 1, "stand", 2400, ident as any);
  check("standing then passes play to the next player", t.turn === 1 && t.deadline === 2400 + T.TURN_MS);
  // reaching 21 by hitting ends the hand automatically
  const { t: t2 } = setup([[1, 100]], [c("10"), c("9", "H"), c("5"), c("8"), c("6", "D")]);
  T.act(t2, 1, "hit", 2000, ident as any);
  check("hitting to exactly 21 stands automatically and the round moves on", t2.phase === "settle" && t2.seats[0]!.result === "win", `phase=${t2.phase} result=${t2.seats[0]!.result}`);
}

// 4. double down -----------------------------------------------------------------------
{
  const { t } = setup([[1, 100]], [c("5"), c("10", "H"), c("6"), c("7"), c("10", "D")]);
  const r: any = T.act(t, 1, "double", 3000, ident as any);
  const s = t.seats.find((x: any) => x?.uid === 1)!;
  check("double debits the bet again, takes one card, bets double", r.ok && r.money.debit.amount === 100 && s.bet === 200 && s.cards.length === 3 && s.doubled);
  check("double on 5+6+10 = 21 beats dealer 17: pays 400", total(r.money) === 400 && s.result === "win", `credit=${total(r.money)} result=${s.result}`);
  const { t: t2 } = setup([[1, 100]], [c("5"), c("10", "H"), c("6"), c("7"), c("2"), c("2")]);
  T.act(t2, 1, "hit", 3000, ident as any);
  const r2: any = T.act(t2, 1, "double", 3000, ident as any);
  check("cannot double after hitting", !r2.ok);
}

// 5. timers ----------------------------------------------------------------------------
{
  const t = fresh();
  const poll = (now: number) => { for (const x of t.seats) if (x) x.seenAt = now; };
  T.sit(t, 1, "a", 1, 0); T.sit(t, 2, "b", 3, 0);
  rig(t, c("10"), c("9"), c("7"), c("8"), c("9", "H"), c("6"));
  T.placeBet(t, 1, 100, 0);
  check("first bet opens the betting window", t.deadline === T.BET_MS && t.phase === "betting");
  poll(T.BET_MS - 1);
  T.tick(t, T.BET_MS - 1, ident as any); check("still betting just before the deadline", t.phase === "betting");
  poll(T.BET_MS + 1);
  T.tick(t, T.BET_MS + 1, ident as any);
  check("deadline deals the players who bet; the idle one sits out", t.phase === "playing" && t.seats[3]?.status === "idle" && t.seats[1]?.cards.length === 2);
  // nobody acts: auto-stand after the turn window, then the dealer plays and it settles
  const t1 = T.BET_MS + 1 + T.TURN_MS + 5;
  poll(t1 - 1000);
  const m = T.tick(t, t1, ident as any);
  check("a slow turn is stood automatically and the round settles", t.phase === "settle" && m.settled.length === 1, `phase=${t.phase} settled=${m.settled.length}`);
  check("auto-stand counts as a missed turn", (t.seats[1]?.missed ?? 0) === 1);
  const before = t.round;
  const t2 = t1 + T.SETTLE_MS + 5;
  poll(t2 - 1000);
  T.tick(t, t2, ident as any);
  check("after the results pause the next round opens with cleared hands", t.phase === "betting" && t.round === before + 1 && t.seats[1]?.cards.length === 0 && t.dealer.length === 0 && t.seats[1]?.bet === 0);

  // a table nobody polled for a long time still catches up in order and never double-pays
  const u = fresh();
  T.sit(u, 1, "a", 1, 0); T.sit(u, 2, "b", 3, 0);
  rig(u, c("10"), c("9"), c("7"), c("8"), c("9", "H"), c("6"));
  T.placeBet(u, 1, 100, 0); T.placeBet(u, 2, 100, 0);
  const keep = (now: number) => { for (const x of u.seats) if (x) x.seenAt = now; };
  keep(0); const m0 = T.tick(u, 1, ident as any);
  keep(40_000);
  const late = T.tick(u, 40_000, ident as any);
  check("a table that nobody polled for 40 s runs both turns out in one catch-up, paid once", u.phase === "settle" && late.settled.length === 2, `phase=${u.phase} settled=${late.settled.length}`);
}

// 6. leaving and disappearing ----------------------------------------------------------
{
  const t = fresh();
  T.sit(t, 1, "a", 1, 0); T.sit(t, 2, "b", 3, 0);
  T.placeBet(t, 1, 100, 0);
  const out = T.leave(t, 1, 10, ident as any);
  check("leaving before the deal refunds the bet and frees the seat", total(out) === 100 && !t.seats[1] && t.deadline === null);

  const { t: t2 } = setup([[1, 100], [2, 100]], [c("10"), c("9"), c("7"), c("8"), c("9", "H"), c("6")]);
  const out2 = T.leave(t2, 1, 2000, ident as any);
  check("leaving on your own turn stands your hand and passes play on", t2.turn === 1 && t2.seats[0]?.leaving === true && total(out2) === 0);
  T.act(t2, 2, "stand", 2100, ident as any);
  check("a player who left still gets paid for the hand they left behind", t2.phase === "settle" && t2.seats[0]?.result != null);
  T.tick(t2, 2100 + T.SETTLE_MS + 1, ident as any);
  check("their seat is freed at the end of the round", !t2.seats[0] && !!t2.seats[1]);

  const { t: t3 } = setup([[1, 100]], [c("10"), c("9"), c("8"), c("8")]);
  const m3 = T.tick(t3, 1000 + T.STALE_MS + T.TURN_MS * 3, ident as any);
  check("a player who stops polling mid-hand is stood, scored and paid", t3.phase === "settle" && m3.settled.length === 1, `phase=${t3.phase} settled=${m3.settled.length}`);
  T.tick(t3, 1000 + T.STALE_MS + T.TURN_MS * 3 + T.SETTLE_MS + 5, ident as any);
  check("…and then their seat is freed", t3.seats.every((x: any) => !x));
}

// 7. money never duplicates: simulate many random rounds and audit every chip ----------------
{
  let seed = 7;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const shuffle = (a: any[]) => { const x = a.slice(); for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; };
  const t = T.newTable(shuffle as any);
  const START = 10000;
  const bal: Record<number, number> = { 1: START, 2: START, 3: START, 4: START };
  let netSettled = 0, badPayout = 0, bjs = 0, rounds = 0, doubles = 0;
  const apply = (m: any) => {
    // the database refuses a debit the player cannot cover; the sim has to respect that too, before calling the engine
    if (m.debit) bal[m.debit.uid] -= m.debit.amount;
    for (const cr of m.credits) bal[cr.uid] += cr.amount;
    for (const st of m.settled) {
      netSettled += st.payout - st.bet;
      const ok = st.payout === 0 ? st.result === "lose" : st.result === "push" ? st.payout === st.bet : st.result === "win" ? st.payout === st.bet * 2 : st.payout === Math.floor(st.bet * 2.5);
      if (!ok) badPayout++;
      if (st.result === "bj") bjs++;
    }
  };
  let now = 0;
  for (const u of [1, 2, 3, 4]) T.sit(t, u, "p" + u, u, now);
  for (let step = 0; step < 6000; step++) {
    now += 1500 + Math.floor(rnd() * 4000);
    for (const u of [1, 2, 3, 4]) {
      let s = t.seats.find((x: any) => x?.uid === u);
      if (!s) { if (bal[u] >= 10) T.sit(t, u, "p" + u, u, now); continue; }
      s.seenAt = now; // everyone keeps polling
      if (t.phase === "betting" && s.status === "idle" && rnd() < 0.8) {
        const amt = 10 + Math.floor(rnd() * 90);
        if (bal[u] >= amt) { const r: any = T.placeBet(t, u, amt, now); if (r.ok) apply(r.money); }
      } else if (t.phase === "playing" && t.turn >= 0 && t.seats[t.turn]?.uid === u) {
        const roll = rnd();
        const a = roll < 0.4 ? "hit" : roll < 0.8 || bal[u] < s.bet ? "stand" : "double";
        if (a === "double") doubles++;
        const r: any = T.act(t, u, a as any, now, shuffle as any);
        if (r.ok) apply(r.money);
      }
    }
    const before = t.round;
    apply(T.tick(t, now, shuffle as any));
    if (t.round > before) rounds++;
    if (rnd() < 0.01) { const u = 1 + Math.floor(rnd() * 4); apply(T.leave(t, u, now, shuffle as any)); }
    // a player that is sat and idle in the bet phase can't hold a bet
    for (const s of t.seats) if (s && s.status === "idle" && s.bet !== 0) badPayout++;
  }
  const onTable = t.seats.reduce((sum: number, s: any) => sum + (s && t.phase !== "settle" && s.bet > 0 && s.status !== "idle" ? s.bet : 0), 0);
  const sum = Object.values(bal).reduce((a: number, b: number) => a + b, 0);
  check("6000 random steps: rounds ran, nobody went negative, shoe never ran dry", rounds > 100 && Object.values(bal).every((b) => b >= 0) && t.shoe.length > 0, `rounds=${rounds} blackjacks=${bjs} doubles=${doubles} balances=${JSON.stringify(bal)}`);
  check("every payout is exactly 0, 1x, 2x or 2.5x the bet", badPayout === 0, `bad=${badPayout}`);
  check("chip audit: balances + chips on the table = start + sum of every settled hand's net, to the chip", sum + onTable === START * 4 + netSettled, `balances ${sum} + table ${onTable} vs ${START * 4} + settled net ${netSettled}`);
}

console.log(failed === 0 ? "\nALL CHECKS PASSED" : `\n${failed} CHECK(S) FAILED`);
process.exit(failed === 0 ? 0 : 1);
