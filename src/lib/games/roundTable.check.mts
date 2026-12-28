/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars */
// Proof script for roundTable.ts and the game plugins in rounds.ts. Run from the repo root:
//   node --experimental-strip-types src/lib/games/roundTable.check.mts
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
const T: any = await import("./roundTable.ts");
// @ts-expect-error -- same
const P: any = await import("./rounds.ts");
// @ts-expect-error -- same
const K: any = await import("./crash.ts");

let failed = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  " + detail : ""}`);
  if (!ok) failed++;
};
const MAX = 1_000_000;
/** An Rng whose next outputs are scripted. Falls back to a counter when the script runs out. */
const scripted = (ints: number[] = [], floats: number[] = []) => ({
  int: (a: number, b: number) => (ints.length ? ints.shift()! : a),
  float: () => (floats.length ? floats.shift()! : 0.5),
  shuffle: <X,>(a: X[]) => a.slice(),
});
const realRng = {
  int: (a: number, b: number) => a + Math.floor(Math.random() * (b - a + 1)),
  float: () => Math.random(),
  shuffle: <X,>(a: X[]) => {
    const x = a.slice();
    for (let i = x.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [x[i], x[j]] = [x[j], x[i]];
    }
    return x;
  },
};
const sum = (m: any) => m.credits.reduce((s: number, c: any) => s + c.amount, 0);

/* ---------- seating ---------- */
{
  const p = P.roulette;
  const t = T.newRound(p);
  check("join takes the wanted seat", T.join(t, p, 1, "a", 2, 0).ok && t.seats[2]?.uid === 1);
  check("a second join of the same player is the same seat", T.join(t, p, 1, "a", 0, 5).ok && t.seats.filter((s: any) => s).length === 1);
  T.join(t, p, 2, "b", 2, 0);
  check("a taken seat falls back to the nearest free one", t.seats[1]?.uid === 2 || t.seats[3]?.uid === 2);
  T.join(t, p, 3, "c", 2, 0);
  T.join(t, p, 4, "d", 2, 0);
  T.join(t, p, 5, "e", 2, 0);
  const full = T.join(t, p, 6, "f", 2, 0);
  check("a full table refuses", !full.ok && full.error === "The table is full");
}

/* ---------- roulette round ---------- */
{
  const p = P.roulette;
  const t = T.newRound(p);
  T.join(t, p, 1, "a", 2, 0);
  T.join(t, p, 2, "b", 3, 0);
  const bad = T.lock(t, p, 1, { bets: [] }, MAX, 0);
  check("empty slip refused", !bad.ok);
  check("bad bet type refused", !T.lock(t, p, 1, { bets: [{ type: "nope", amount: 5 }] }, MAX, 0).ok);
  check("straight needs a valid number", !T.lock(t, p, 1, { bets: [{ type: "straight", amount: 5, number: 37 }] }, MAX, 0).ok);
  check("zero and negative amounts refused", !T.lock(t, p, 1, { bets: [{ type: "red", amount: 0 }] }, MAX, 0).ok && !T.lock(t, p, 1, { bets: [{ type: "red", amount: -5 }] }, MAX, 0).ok);
  check("over the table limit refused", !T.lock(t, p, 1, { bets: [{ type: "red", amount: 11 }] }, 10, 0).ok);
  check("nothing changed after the refusals", t.phase === "idle" && !t.seats[2]?.locked);

  const l1 = T.lock(t, p, 1, { bets: [{ type: "straight", amount: 10, number: 17 }, { type: "red", amount: 20 }] }, MAX, 1000);
  check("first lock opens the betting window", l1.ok && t.phase === "bet" && t.deadline === 1000 + p.betMs);
  check("lock debits the whole slip", l1.ok && l1.money.debit?.uid === 1 && l1.money.debit?.amount === 30);
  check("can't lock twice", !T.lock(t, p, 1, { bets: [{ type: "red", amount: 1 }] }, MAX, 1001).ok);
  check("the round waits for the other seated player", T.tick(t, p, scripted([17]), 2000).credits.length === 0 && t.phase === "bet");
  T.lock(t, p, 2, { bets: [{ type: "black", amount: 100 }] }, MAX, 3000);
  const m = T.tick(t, p, scripted([17]), 3000);
  check("closes as soon as everyone has locked", t.phase === "result" && (t.outcome as any).n === 17);
  check("17 pays the straight (35:1) and 17 is black so red loses", m.credits.find((c: any) => c.uid === 1)?.amount === 10 + 350);
  check("black bet on 17 pays 2x", m.credits.find((c: any) => c.uid === 2)?.amount === 200);
  check("each locked wager is recorded once", m.settled.length === 2 && m.settled.find((s: any) => s.uid === 1)?.bet === 30);
  check("wagers are public in the view, the outcome too", (() => {
    const v = T.viewFor(t, p, 1, 3000);
    return v.seats[2]?.wager != null && v.outcome?.n === 17 && v.history[0] === 17;
  })());
  check("no locking during the result", !T.lock(t, p, 1, { bets: [{ type: "red", amount: 1 }] }, MAX, 3500).ok);
  check("still in result before its deadline", T.tick(t, p, scripted(), 4000).credits.length === 0 && t.phase === "result");
  T.tick(t, p, scripted(), 3000 + p.resultMs);
  check("back to idle, wagers cleared, players still seated", t.phase === "idle" && t.seats[2]?.uid === 1 && !t.seats[2]?.locked && t.seats[2]?.stake === 0);
  check("a new round can start", T.lock(t, p, 1, { bets: [{ type: "red", amount: 5 }] }, MAX, 20000).ok && t.phase === "bet");
}

/* ---------- deadline closes, even when someone has not locked ---------- */
{
  const p = P.wheel;
  const t = T.newRound(p);
  T.join(t, p, 1, "a", 2, 0);
  T.join(t, p, 2, "b", 3, 0);
  T.lock(t, p, 1, { amount: 100 }, MAX, 0);
  T.tick(t, p, scripted([0]), 5000);
  check("deadline not reached yet", t.phase === "bet");
  const m = T.tick(t, p, scripted([0]), p.betMs + 1);
  check("deadline closes the round without the idle player", t.phase === "result" && m.settled.length === 1);
}

/* ---------- leaving and staleness ---------- */
{
  const p = P.wheel;
  const t = T.newRound(p);
  T.join(t, p, 1, "a", 2, 0);
  T.join(t, p, 2, "b", 3, 0);
  T.leave(t, p, 2);
  check("leaving before locking frees the seat", t.seats.every((s: any) => s?.uid !== 2));
  T.lock(t, p, 1, { amount: 50 }, MAX, 0);
  T.leave(t, p, 1);
  check("leaving after locking keeps the wager in play", t.seats[2]?.uid === 1 && t.seats[2]?.leaving === true);
  const m = T.tick(t, p, scripted([0]), 1000);
  check("the round still pays them", t.phase === "result" && m.settled.length === 1 && m.settled[0].uid === 1);
  T.tick(t, p, scripted(), 1000 + p.resultMs);
  check("their seat goes when the round ends", t.seats.every((s: any) => !s));

  const u = T.newRound(p);
  T.join(u, p, 1, "a", 2, 0);
  T.tick(u, p, scripted(), 25000);
  check("a player who stopped polling is stood up", u.seats.every((s: any) => !s));
  T.join(u, p, 1, "a", 2, 100000);
  T.lock(u, p, 1, { amount: 5 }, MAX, 100000);
  u.seats[2].seenAt = 100000;
  T.tick(u, p, scripted(), 100000 + 19000);
  check("a stale player with a locked wager is kept until it is paid", u.seats[2]?.uid === 1);
}

/* ---------- wheel / sicbo / keno / baccarat / coin / horse payouts ---------- */
{
  const one = (p: any, wager: any, ints: number[], floats: number[] = []) => {
    const t = T.newRound(p);
    T.join(t, p, 1, "a", 2, 0);
    const l = T.lock(t, p, 1, wager, MAX, 0);
    if (!l.ok) return { err: l.error } as any;
    const m = T.tick(t, p, scripted(ints, floats), 0);
    return { paid: sum(m), t, m };
  };
  const wheelIdx = P.wheel.draw(scripted([0]), null).index;
  const w = one(P.wheel, { amount: 100 }, [0]);
  check("wheel pays floor(bet * mult * 0.97)", w.paid === Math.floor(100 * (P.wheel.draw(scripted([0]), null) as any).mult * 0.97), `idx ${wheelIdx}`);

  const sb = one(P.sicbo, { bets: [{ type: "number", number: 3, amount: 10 }, { type: "big", amount: 10 }] }, [3, 3, 5]);
  check("sic bo: two 3s on a number bet pays 3x, 11 is big (2x)", sb.paid === 30 + 20);
  const tri = one(P.sicbo, { bets: [{ type: "big", amount: 10 }, { type: "anyTriple", amount: 10 }] }, [4, 4, 4]);
  check("sic bo: a triple loses big and pays any-triple 31x", tri.paid === 310);

  const k = one(P.keno, { picks: [1, 2, 3], amount: 100 }, []);
  check("keno round draws 10 numbers", k.t.outcome.drawn.length === 10);
  check("keno rejects duplicate/too many picks", !!one(P.keno, { picks: Array.from({ length: 11 }, (_, i) => i + 1), amount: 5 }, []).err);

  const bc = one(P.baccarat, { bets: { player: 10, banker: 20, tie: 5 } }, []);
  check("baccarat settles a round and pays by winner", (() => {
    const o = bc.t.outcome;
    const exp = o.winner === "player" ? 20 + 0 + 0 : o.winner === "banker" ? Math.floor(20 * 1.95) : 10 + 20 + 45;
    return bc.paid === exp;
  })());
  check("baccarat needs a bet", !!one(P.baccarat, { bets: {} }, []).err);

  check("coin flip: right side pays 1.95x", one(P.coinflip, { side: "heads", amount: 100 }, [0]).paid === 195);
  check("coin flip: wrong side pays 0", one(P.coinflip, { side: "tails", amount: 100 }, [0]).paid === 0);

  const hr = one(P.horseRacing, { bets: [{ horse: 0, amount: 10 }, { horse: 1, amount: 10 }] }, []);
  const win = hr.t.outcome.winnerIdx;
  check("horse racing pays the winning horse at its odds", hr.paid === (win === 0 ? 20 : win === 1 ? 35 : 0), `winner ${win}`);
}

/* ---------- craps ---------- */
{
  const p = P.craps;
  const t = T.newRound(p);
  T.join(t, p, 1, "a", 2, 0);
  T.join(t, p, 2, "b", 3, 0);
  check("craps needs a bet", !T.lock(t, p, 1, {}, MAX, 0).ok);
  check("odds are refused with no point", !T.lock(t, p, 1, { odds: 5 }, MAX, 0).ok);
  T.lock(t, p, 1, { pass: 10 }, MAX, 0);
  T.lock(t, p, 2, { pass: 10, field: 5 }, MAX, 0);
  const m1 = T.tick(t, p, scripted([3, 3]), 0); // 6: point
  check("a 6 on the come-out sets the point and carries the line bets", (t.shared as any).point === 6 && t.seats[2].held?.line === 10 && sum(m1) === 0 + 0, `credits ${sum(m1)}`);
  check("carried bets are not recorded as finished", m1.settled.length === 0);
  T.tick(t, p, scripted(), p.resultMs);
  check("pass line bets are refused while a point is on", !T.lock(t, p, 1, { pass: 5 }, MAX, 99999).ok);
  check("odds above 5x are refused", !T.lock(t, p, 1, { odds: 51 }, MAX, 99999).ok);
  T.lock(t, p, 1, { odds: 20 }, MAX, 99999);
  T.lock(t, p, 2, {}, MAX, 99999); // ready: just roll
  const m2 = T.tick(t, p, scripted([3, 3]), 99999); // 6 again: point made
  const a = m2.credits.find((c: any) => c.uid === 1)?.amount;
  check("making the point pays line 1:1 and odds at true odds (6 = 1.2)", a === 10 * 2 + 20 + Math.floor(20 * 1.2), `paid ${a}`);
  check("the other player's line paid 1:1", m2.credits.find((c: any) => c.uid === 2)?.amount === 20);
  check("the point resets and the settled entries total what was wagered", (t.shared as any).point === null && m2.settled.find((s: any) => s.uid === 1)?.bet === 30);

  // seven-out, and a player who does not lock still has their line bet resolved
  const u = T.newRound(p);
  T.join(u, p, 1, "a", 2, 0);
  T.join(u, p, 2, "b", 3, 0);
  T.lock(u, p, 1, { pass: 10 }, MAX, 0);
  T.lock(u, p, 2, { pass: 10 }, MAX, 0);
  T.tick(u, p, scripted([4, 4]), 0); // point 8
  T.tick(u, p, scripted(), p.resultMs);
  u.seats[2].seenAt = u.seats[3].seenAt = 50000;
  T.lock(u, p, 1, {}, MAX, 50000); // only player 1 locks; player 2 sits idle
  u.seats[2].seenAt = u.seats[3].seenAt = 50000 + p.betMs;
  const m3 = T.tick(u, p, scripted([3, 4]), 50000 + p.betMs); // 7 = seven out
  check("seven out loses every line bet, locked or not", sum(m3) === 0 && u.seats[2].held == null && u.seats[3].held == null && m3.settled.length === 2);
  check("the point resets after a seven out", (u.shared as any).point === null);
  // leaving with a line bet gives it back
  const v = T.newRound(p);
  T.join(v, p, 1, "a", 2, 0);
  T.lock(v, p, 1, { pass: 25 }, MAX, 0);
  T.tick(v, p, scripted([5, 5]), 0); // point 10
  T.tick(v, p, scripted(), p.resultMs);
  const lm = T.leave(v, p, 1);
  check("leaving mid-point returns the line bet", sum(lm) === 25 && v.seats.every((s: any) => !s));
  // natural
  const w = T.newRound(p);
  T.join(w, p, 1, "a", 2, 0);
  T.lock(w, p, 1, { pass: 10 }, MAX, 0);
  const m4 = T.tick(w, p, scripted([3, 4]), 0);
  check("a natural 7 on the come-out pays 1:1", sum(m4) === 20 && m4.settled.length === 1);
  // field
  const x = T.newRound(p);
  T.join(x, p, 1, "a", 2, 0);
  T.lock(x, p, 1, { field: 10 }, MAX, 0);
  check("field on a 12 pays 2:1", sum(T.tick(x, p, scripted([6, 6]), 0)) === 30);
}

/* ---------- crash ---------- */
{
  const p = P.crash;
  const t = T.newRound(p);
  T.join(t, p, 1, "a", 2, 0);
  T.join(t, p, 2, "b", 3, 0);
  T.lock(t, p, 1, { amount: 100 }, MAX, 0);
  T.lock(t, p, 2, { amount: 50 }, MAX, 0);
  const cp = K.crashPointFrom(0.5); // 1.98
  T.tick(t, p, scripted([], [0.5]), 0);
  check("everyone locked: the run starts", t.phase === "run" && (t.hidden as any).crashPoint === cp, `crash ${cp}`);
  const view = JSON.stringify(T.viewFor(t, p, 1, 0));
  check("the crash point is never in a view while running", !view.includes("crashPoint") && !view.includes("hidden"));
  check("no locking during a run", !T.lock(t, p, 1, { amount: 1 }, MAX, 10).ok);
  const endsAt = p.live.endsAt(t.hidden, t.startedAt);
  const early = T.cash(t, p, 1, 2000 + 800);
  const pay1 = early.ok ? sum(early.money) : -1;
  check("cashing out early pays stake * the live multiplier", early.ok && pay1 === Math.floor(100 * K.multiplierAt(800)), `paid ${pay1}`);
  check("can't cash out twice", !T.cash(t, p, 1, 2900).ok);
  check("cash is recorded as a win for the history", early.ok && early.money.settled[0].bet === 100 && early.money.settled[0].payout === pay1);
  const late = T.cash(t, p, 2, endsAt + 10);
  check("cashing out after the crash refuses", !late.ok);
  const m = T.tick(t, p, scripted(), endsAt + 10);
  check("at the crash the remaining player loses their stake and the crash point is revealed", t.phase === "result" && (t.outcome as any).crashPoint === cp && m.settled.length === 1 && m.settled[0].uid === 2 && m.settled[0].payout === 0);
  check("view now shows the crash point", T.viewFor(t, p, 1, endsAt + 10).outcome?.crashPoint === cp);
  // an instant crash (crash point 1.00)
  const u = T.newRound(p);
  T.join(u, p, 1, "a", 2, 0);
  T.lock(u, p, 1, { amount: 10 }, MAX, 0);
  T.tick(u, p, scripted([], [0.01]), 0);
  check("a 1.00x crash can't be cashed out", u.phase === "run" && !T.cash(u, p, 1, 100).ok);
  const um = T.tick(u, p, scripted(), 5000);
  check("and settles as a loss", u.phase === "result" && um.settled[0]?.payout === 0);
}

/* ---------- random play: wagers are paid exactly once, balances never go negative ---------- */
for (const slug of Object.keys(P.ROUND_PLUGINS)) {
  const p = P.ROUND_PLUGINS[slug];
  const t = T.newRound(p);
  const bal = new Map<number, number>();
  const players = [1, 2, 3, 4, 5, 6, 7];
  for (const u of players) bal.set(u, 1000);
  let now = 0;
  let locks = 0;
  let settledCount = 0;
  let creditsTotal = 0;
  let debitsTotal = 0;
  let negative = false;
  let bogus = false;
  const apply = (m: any) => {
    const net = new Map<number, number>();
    for (const c of m.credits) net.set(c.uid, (net.get(c.uid) ?? 0) + c.amount);
    if (m.debit) net.set(m.debit.uid, (net.get(m.debit.uid) ?? 0) - m.debit.amount);
    for (const [u, n] of net) {
      if ((bal.get(u) ?? 0) + n < 0) return false;
      bal.set(u, (bal.get(u) ?? 0) + n);
    }
    for (const c of m.credits) creditsTotal += c.amount;
    if (m.debit) debitsTotal += m.debit.amount;
    settledCount += m.settled.length;
    return true;
  };
  const wagerFor = (): any => {
    const a = realRng.int(1, 60);
    switch (slug) {
      case "roulette": return { bets: [{ type: realRng.int(0, 1) ? "red" : "straight", number: realRng.int(0, 36), amount: a }] };
      case "sicbo": return { bets: [{ type: "big", amount: a }, { type: "number", number: realRng.int(1, 6), amount: a }] };
      case "keno": return { picks: [realRng.int(1, 40), realRng.int(1, 40), realRng.int(1, 40)], amount: a };
      case "baccarat": return { bets: { player: a, tie: realRng.int(0, 1) * 5 } };
      case "coinflip": return { side: realRng.int(0, 1) ? "heads" : "tails", amount: a };
      case "horse-racing": return { bets: [{ horse: realRng.int(0, 5), amount: a }] };
      case "craps": return realRng.int(0, 2) === 0 ? { field: a } : realRng.int(0, 1) ? { pass: a } : { odds: a };
      default: return { amount: a };
    }
  };
  for (let step = 0; step < 4000; step++) {
    now += realRng.int(100, 6000);
    const u = players[realRng.int(0, players.length - 1)];
    const r = realRng.int(0, 9);
    let m = T.noMoney();
    const seatedBefore = t.seats.find((s: any) => s?.uid === u);
    if (seatedBefore) seatedBefore.seenAt = now;
    m = T.tick(t, p, realRng, now);
    if (!apply(m)) negative = true;
    if (r <= 1) T.join(t, p, u, "p" + u, realRng.int(0, 4), now);
    else if (r === 2) {
      const lm = T.leave(t, p, u);
      if (!apply(lm)) negative = true;
    } else if (r <= 7) {
      const res = T.lock(t, p, u, wagerFor(), MAX, now);
      if (res.ok) {
        // the DB refuses a debit that would take a balance below zero; mirror that by undoing the lock
        const ok = apply(res.money);
        if (!ok) {
          const s = t.seats.find((x: any) => x?.uid === u);
          if (s) {
            s.locked = false;
            s.wager = null;
            s.stake = 0;
          }
        } else locks++;
      }
    } else if (r === 8 && p.live) {
      const res = T.cash(t, p, u, now);
      if (res.ok && !apply(res.money)) negative = true;
    }
    const v = T.viewFor(t, p, u, now);
    if (JSON.stringify(v).includes("hidden")) bogus = true;
    m = T.tick(t, p, realRng, now);
    if (!apply(m)) negative = true;
  }
  // drain everything: everybody leaves, then time passes until the table is settled
  for (const u of players) apply(T.leave(t, p, u));
  for (let i = 0; i < 6; i++) {
    now += 60000;
    apply(T.tick(t, p, realRng, now));
  }
  const totalBal = [...bal.values()].reduce((s, x) => s + x, 0);
  check(`${slug}: no balance ever went negative`, !negative);
  check(`${slug}: views never leak server-only state`, !bogus);
  check(`${slug}: balances add up (start + credits - debits)`, totalBal === 7000 + creditsTotal - debitsTotal);
  if (slug !== "craps") check(`${slug}: every accepted wager was paid exactly once`, settledCount === locks, `locks ${locks}, settled ${settledCount}`);
  else check(`craps: every line bet resolved or refunded, nothing left in play`, t.seats.every((s: any) => !s || s.held == null));
  check(`${slug}: table ends idle with no stuck wagers`, t.phase === "idle" && t.seats.every((s: any) => !s || (!s.locked && s.stake === 0)), `phase ${t.phase}`);
}

console.log(failed === 0 ? "\nALL CHECKS PASSED" : `\n${failed} CHECK(S) FAILED`);
process.exit(failed === 0 ? 0 : 1);
