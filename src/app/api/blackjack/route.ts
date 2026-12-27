import { NextRequest, NextResponse, after } from "next/server";
import { clampBet, requireUser } from "@/lib/api";
import { addMoney, recordGame, unlockAchievement } from "@/lib/account";
import { all, get, run } from "@/lib/db";
import { shuffle } from "@/lib/rng";
import { MAX_BET } from "@/lib/vip";
import * as T from "@/lib/games/bjTable";

/**
 * The shared blackjack table (one table, "bj1", five seats). Everything about it lives in one row of `bj_tables` as JSON
 * plus a version number, and every change is a compare-and-swap on that version, so two requests landing at the same
 * moment can never both win. There are no timers: whoever polls next after a deadline moves the table along (see
 * lib/games/bjTable.ts, where all of the rules live and are tested).
 *
 * Chips move in the SAME SQL statement as the table change, so a bet can't be taken without the seat being updated and a
 * payout can't be paid twice. Clients only ever see `viewFor(...)`: the shoe and the dealer's hole card never leave here.
 */

const TABLE_ID = "bj1";
const GAME_NAME = "\u{1F0CF} Blackjack";
/** Polls only write their "I'm still here" stamp this often; everything else about a poll is read-only. */
const PERSIST_SEEN_MS = 5000;
const ATTEMPTS = 5;

interface Loaded {
  state: T.TableState;
  version: number;
}

async function load(): Promise<Loaded> {
  let row = await get<{ state: string; version: number }>("SELECT state, version FROM bj_tables WHERE id = ?", [TABLE_ID]);
  if (!row) {
    await run("INSERT INTO bj_tables (id, state, version, updated_at) VALUES (?, ?, 0, ?) ON CONFLICT (id) DO NOTHING", [
      TABLE_ID,
      JSON.stringify(T.newTable(shuffle)),
      Date.now(),
    ]);
    row = await get<{ state: string; version: number }>("SELECT state, version FROM bj_tables WHERE id = ?", [TABLE_ID]);
  }
  let state: T.TableState;
  try {
    state = JSON.parse(row!.state) as T.TableState;
    if (!Array.isArray(state.seats) || state.seats.length !== T.SEATS || !Array.isArray(state.shoe)) throw new Error("bad table");
  } catch {
    state = T.newTable(shuffle); // a damaged row is replaced on the next commit
  }
  return { state, version: Number(row!.version) };
}

/** The state with the "last seen" stamps zeroed, so we can tell whether a request changed anything that matters. */
function signature(s: T.TableState): string {
  return JSON.stringify({ ...s, seats: s.seats.map((x) => (x ? { ...x, seenAt: 0 } : x)) });
}

function merge(a: T.Money, b: T.Money): T.Money {
  return { debit: a.debit ?? b.debit, credits: [...a.credits, ...b.credits], settled: [...a.settled, ...b.settled] };
}

/** Net chip movement per player (credits minus the debit), zeros dropped. */
function netMoves(m: T.Money): Map<number, number> {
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
async function commit(version: number, next: T.TableState, m: T.Money, now: number): Promise<boolean> {
  const state = JSON.stringify(next);
  const net = netMoves(m);
  if (net.size === 0) {
    const rows = await all<{ id: string }>("UPDATE bj_tables SET state = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ? RETURNING id", [
      state,
      now,
      TABLE_ID,
      version,
    ]);
    return rows.length === 1;
  }
  const values = [...net].map(() => "(?::bigint, ?::bigint)").join(", ");
  const params: unknown[] = [TABLE_ID, version];
  for (const [uid, amount] of net) params.push(uid, amount);
  params.push(state, now, TABLE_ID, version, net.size);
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

/** Stats, history and achievements for finished hands. Runs after the response; the chips were already paid in the commit. */
async function recordSettled(settled: T.Money["settled"]) {
  const byUser = new Map<number, T.Money["settled"]>();
  for (const s of settled) byUser.set(s.uid, [...(byUser.get(s.uid) ?? []), s]);
  await Promise.allSettled(
    [...byUser].map(async ([uid, hands]) => {
      for (const h of hands) {
        if (h.result === "push") await recordGame(uid, GAME_NAME, false, h.bet, h.payout, true);
        else if (h.result === "lose") await recordGame(uid, GAME_NAME, false, h.bet, 0);
        else await recordGame(uid, GAME_NAME, true, h.bet, h.payout);
        if (h.result === "bj") await unlockAchievement(uid, "blackjack_ace");
      }
      await addMoney(uid, 0); // VIP-tier and "broke" achievement checks on the new balance
    }),
  );
}

type Body = { action?: string; seat?: number; amount?: number } | null;

async function handle(body: Body, isWrite: boolean): Promise<NextResponse> {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { user, money } = auth;
  const dev = user.is_dev === 1;
  const action = isWrite ? (body?.action ?? "") : "ping";
  const known = ["ping", "sit", "leave", "bet", "hit", "stand", "double"];
  if (!known.includes(action)) return NextResponse.json({ error: "Unknown action" }, { status: 400 });

  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const { state, version } = await load();
    const before = signature(state);
    const now = Date.now();

    // The caller is evidently here: stamp them first so catching the table up can't evict the person asking.
    const mine = state.seats.find((s) => s?.uid === user.id) ?? null;
    const seenBefore = mine?.seenAt ?? 0;
    if (mine && action !== "leave") mine.seenAt = now;

    let m = T.tick(state, now, shuffle);
    const fail = (error: string, status = 400) => NextResponse.json({ error, view: T.viewFor(state, user.id, now) }, { status });

    if (action === "sit") {
      const r = T.sit(state, user.id, user.username, Number.isFinite(Number(body?.seat)) ? Number(body?.seat) : 2, now);
      if (!r.ok) return fail(r.error, 409);
    } else if (action === "leave") {
      m = merge(m, T.leave(state, user.id, now, shuffle));
    } else if (action === "bet") {
      const raw = Number(body?.amount);
      if (!Number.isFinite(raw) || raw < 1) return fail("Invalid bet");
      const amount = clampBet(raw, money, MAX_BET);
      if (amount === null) return fail("Not enough chips", 402);
      const r = T.placeBet(state, user.id, amount, now);
      if (!r.ok) return fail(r.error);
      m = merge(m, r.money);
    } else if (action === "hit" || action === "stand" || action === "double") {
      const r = T.act(state, user.id, action, now, shuffle);
      if (!r.ok) return fail(r.error);
      if (r.money.debit && !dev && money < r.money.debit.amount) return fail("Not enough chips to double", 402);
      m = merge(m, r.money);
    }

    // e.g. the last player's bet closes the betting window: deal straight away rather than on the next poll
    m = merge(m, T.tick(state, now, shuffle));

    const changed = signature(state) !== before || netMoves(m).size > 0;
    const seenStale = !!mine && now - seenBefore > PERSIST_SEEN_MS;
    if (!changed && !seenStale) return NextResponse.json({ view: T.viewFor(state, user.id, now) });

    const ok = await commit(version, state, m, now);
    if (ok) {
      if (m.settled.length) after(() => recordSettled(m.settled));
      return NextResponse.json({ view: T.viewFor(state, user.id, now) });
    }
    // Lost the race, or a balance couldn't cover a debit.
    if (!changed) return NextResponse.json({ view: T.viewFor(state, user.id, now) }); // just a "still here" stamp: not worth retrying
    if (m.debit && !dev) {
      const row = await get<{ money: number }>("SELECT money FROM users WHERE id = ?", [user.id]);
      if (row && row.money < m.debit.amount) return NextResponse.json({ error: "Not enough chips", view: T.viewFor(state, user.id, now) }, { status: 402 });
    }
  }
  const { state } = await load();
  return NextResponse.json({ error: "The table is busy, try again", view: T.viewFor(state, user.id, Date.now()) }, { status: 409 });
}

/** Polling: the current view of the table (and, if you're seated, a heartbeat). */
export async function GET() {
  return handle(null, false);
}

/** `{action: "sit" | "leave" | "bet" | "hit" | "stand" | "double", seat?, amount?}` */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as Body;
  return handle(body, true);
}
