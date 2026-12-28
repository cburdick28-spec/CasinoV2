import { NextRequest, NextResponse, after } from "next/server";
import { requireUser } from "@/lib/api";
import { addMoney, recordGame, unlockAchievement } from "@/lib/account";
import { all, get, run } from "@/lib/db";
import { randFloat, randInt, shuffle } from "@/lib/rng";
import { MAX_BET } from "@/lib/vip";
import type { Money } from "@/lib/games/roundTable";
import { engineFor, type TableEngine } from "@/lib/tableEngines";

/**
 * Every shared table except blackjack (which has its own route): roulette, craps, baccarat, sic bo, wheel, keno, coin flip,
 * horse racing, crash and poker, one table per game, at /api/table/<slug>.
 *
 * Same safety story as blackjack (/api/blackjack). The whole table is one row of `bj_tables` (JSON plus a version), every
 * change is a compare-and-swap on that version, and chips move in the SAME SQL statement as the table change, so a wager
 * can't be taken without the seat being updated and a payout can't be paid twice. Nothing runs on a timer: whoever polls
 * next after a deadline moves the table along. Clients only ever see `engine.view(...)`.
 */

const PERSIST_SEEN_MS = 5000;
const ATTEMPTS = 5;
const RNG = { int: randInt, float: randFloat, shuffle };

type Json = Record<string, unknown>;
interface Loaded {
  state: unknown;
  version: number;
}

async function load(e: TableEngine): Promise<Loaded> {
  const id = `${e.slug}1`;
  let row = await get<{ state: string; version: number }>("SELECT state, version FROM bj_tables WHERE id = ?", [id]);
  if (!row) {
    await run("INSERT INTO bj_tables (id, state, version, updated_at) VALUES (?, ?, 0, ?) ON CONFLICT (id) DO NOTHING", [id, JSON.stringify(e.init()), Date.now()]);
    row = await get<{ state: string; version: number }>("SELECT state, version FROM bj_tables WHERE id = ?", [id]);
  }
  let state: unknown;
  try {
    state = JSON.parse(row!.state);
    if (!e.valid(state)) throw new Error("bad table");
  } catch {
    state = e.init(); // a damaged row is replaced on the next commit
  }
  return { state, version: Number(row!.version) };
}

/** The state with "last seen" stamps zeroed, so we can tell whether a request changed anything that matters. */
const signature = (s: unknown) => JSON.stringify(s, (k, v) => (k === "seenAt" ? 0 : v));

const merge = (a: Money, b: Money): Money => ({ debit: a.debit ?? b.debit, credits: [...a.credits, ...b.credits], settled: [...a.settled, ...b.settled] });

/** Net chip movement per player (credits minus the debit), zeros dropped. */
function netMoves(m: Money): Map<number, number> {
  const net = new Map<number, number>();
  for (const c of m.credits) net.set(c.uid, (net.get(c.uid) ?? 0) + c.amount);
  if (m.debit) net.set(m.debit.uid, (net.get(m.debit.uid) ?? 0) - m.debit.amount);
  for (const [k, v] of net) if (v === 0) net.delete(k);
  return net;
}

/**
 * Writes the new table state, and moves the chips, only if the table is still at `version`. One statement:
 *  - `chk` locks the table row if its version is still ours;
 *  - `u` applies every player's net chip change, refusing (for non-dev accounts) any that would take a balance below zero;
 *  - `t` swaps in the new state only if every one of those balance updates happened.
 * If anything fails nothing at all is written. Returns whether the commit went through.
 */
async function commit(tableId: string, version: number, next: unknown, m: Money, now: number): Promise<boolean> {
  const state = JSON.stringify(next);
  const net = netMoves(m);
  if (net.size === 0) {
    const rows = await all<{ id: string }>("UPDATE bj_tables SET state = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ? RETURNING id", [state, now, tableId, version]);
    return rows.length === 1;
  }
  const values = [...net].map(() => "(?::bigint, ?::bigint)").join(", ");
  const params: unknown[] = [tableId, version];
  for (const [uid, amount] of net) params.push(uid, amount);
  params.push(state, now, tableId, version, net.size);
  const rows = await all<{ ok: number }>(
    `WITH chk AS (SELECT 1 AS x FROM bj_tables WHERE id = ? AND version = ? FOR UPDATE),
          u AS (
            UPDATE users SET money = CASE WHEN users.is_dev = 1 THEN users.money ELSE users.money + v.net END
            FROM (VALUES ${values}) AS v(uid, net)
            WHERE users.id = v.uid AND (users.is_dev = 1 OR users.money + v.net >= 0) AND EXISTS (SELECT 1 FROM chk)
            RETURNING users.id
          ),
          t AS (
            UPDATE bj_tables SET state = ?, version = version + 1, updated_at = ?
            WHERE id = ? AND version = ? AND (SELECT count(*) FROM u) = ?
            RETURNING id
          )
     SELECT (SELECT count(*) FROM t) AS ok`,
    params,
  );
  return Number(rows[0]?.ok ?? 0) === 1;
}

/** Stats, history and achievements for finished wagers. Runs after the response; the chips were already paid in the commit. */
async function recordSettled(game: string, settled: Money["settled"]) {
  const byUser = new Map<number, Money["settled"]>();
  for (const s of settled) byUser.set(s.uid, [...(byUser.get(s.uid) ?? []), s]);
  await Promise.allSettled(
    [...byUser].map(async ([uid, list]) => {
      for (const s of list) {
        if (s.push) await recordGame(uid, game, false, s.bet, s.payout, true);
        else await recordGame(uid, game, s.payout > s.bet, s.bet, s.payout);
        for (const a of s.ach ?? []) await unlockAchievement(uid, a);
      }
      await addMoney(uid, 0); // VIP-tier and "broke" achievement checks on the new balance
    }),
  );
}

async function handle(slug: string, body: Json | null, isWrite: boolean): Promise<NextResponse> {
  const e = engineFor(slug, RNG);
  if (!e) return NextResponse.json({ error: "Unknown table" }, { status: 404 });
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { user, money } = auth;
  const who = { id: user.id, name: user.username, dev: user.is_dev === 1, money, maxBet: MAX_BET };
  const action = isWrite ? String(body?.action ?? "") : "ping";
  if (action !== "ping" && !e.actions.includes(action)) return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  const tableId = `${e.slug}1`;

  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const { state, version } = await load(e);
    const before = signature(state);
    const now = Date.now();

    // The caller is evidently here: stamp them first so catching the table up can't evict the person asking.
    const seenBefore = action === "leave" ? null : e.touch(state, user.id, now);

    let m = e.tick(state, now);
    const fail = (error: string, status = 400) => NextResponse.json({ error, view: e.view(state, user.id, now) }, { status });

    if (action !== "ping") {
      const r = e.act(state, who, action, body ?? {}, now);
      if (!r.ok) return fail(r.error, r.status ?? 400);
      m = merge(m, r.money);
    }

    // e.g. the last player's wager closes the betting window: play the round straight away rather than on the next poll
    m = merge(m, e.tick(state, now));

    const changed = signature(state) !== before || netMoves(m).size > 0 || m.settled.length > 0;
    const seenStale = seenBefore !== null && now - seenBefore > PERSIST_SEEN_MS;
    if (!changed && !seenStale) return NextResponse.json({ view: e.view(state, user.id, now) });

    const ok = await commit(tableId, version, state, m, now);
    if (ok) {
      if (m.settled.length) after(() => recordSettled(e.name, m.settled));
      return NextResponse.json({ view: e.view(state, user.id, now) });
    }
    // Lost the race, or a balance couldn't cover a debit.
    if (!changed) return NextResponse.json({ view: e.view(state, user.id, now) }); // just a "still here" stamp: not worth retrying
    if (m.debit && !who.dev) {
      const row = await get<{ money: number }>("SELECT money FROM users WHERE id = ?", [user.id]);
      if (row && row.money < m.debit.amount) return NextResponse.json({ error: "Not enough chips", view: e.view(state, user.id, now) }, { status: 402 });
    }
  }
  const { state } = await load(e);
  return NextResponse.json({ error: "The table is busy, try again", view: e.view(state, user.id, Date.now()) }, { status: 409 });
}

type Ctx = { params: Promise<{ slug: string }> };

/** Polling: the current view of the table (and, if you're seated, a heartbeat). */
export async function GET(_req: NextRequest, ctx: Ctx) {
  const { slug } = await ctx.params;
  return handle(slug, null, false);
}

/** `{action: "join" | "leave" | "lock" | "cash" | ..., ...}`: see the engine for each game's actions. */
export async function POST(req: NextRequest, ctx: Ctx) {
  const { slug } = await ctx.params;
  const body = (await req.json().catch(() => null)) as Json | null;
  return handle(slug, body, true);
}
