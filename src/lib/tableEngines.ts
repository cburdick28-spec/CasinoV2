import * as R from "./games/roundTable";
import { ROUND_PLUGINS } from "./games/rounds";

/**
 * What the shared-table route needs from a game, so the route doesn't care whether it is serving a roulette wheel or a poker
 * table. Everything here is pure (no database): the route loads the state, calls these and commits the result.
 */
export interface Caller {
  id: number;
  name: string;
  dev: boolean;
  /** The caller's balance right now (for refusing a wager that can't be covered). */
  money: number;
  maxBet: number;
}

export type ActResult = { ok: true; money: R.Money } | { ok: false; error: string; status?: number };

export interface TableEngine<S = unknown> {
  /** Table id in the database, and the key clients use: /api/table/<slug>. */
  slug: string;
  /** History name, with its emoji. */
  name: string;
  actions: string[];
  init(): S;
  valid(s: unknown): boolean;
  tick(s: S, now: number): R.Money;
  act(s: S, who: Caller, action: string, body: Record<string, unknown>, now: number): ActResult;
  view(s: S, uid: number, now: number): unknown;
  /** Stamp "this player is here" (every request from a seated player does this first). Returns the previous stamp. */
  touch(s: S, uid: number, now: number): number | null;
}

export function roundEngine(slug: string, rng: R.Rng): TableEngine<R.RoundState> | null {
  const p = ROUND_PLUGINS[slug];
  if (!p) return null;
  return {
    slug,
    name: p.name,
    actions: ["join", "leave", "lock", "cash"],
    init: () => R.newRound(p),
    valid: (s) => {
      const t = s as R.RoundState;
      return !!t && Array.isArray(t.seats) && t.seats.length === p.seats && Array.isArray(t.history) && typeof t.phase === "string";
    },
    tick: (s, now) => R.tick(s, p, rng, now),
    act(s, who, action, body, now) {
      if (action === "join") {
        const r = R.join(s, p, who.id, who.name, Number.isFinite(Number(body.seat)) ? Number(body.seat) : 2, now);
        return r.ok ? { ok: true, money: R.noMoney() } : { ok: false, error: r.error, status: 409 };
      }
      if (action === "leave") return { ok: true, money: R.leave(s, p, who.id) };
      if (action === "lock") {
        const r = R.lock(s, p, who.id, body.wager, who.maxBet, now);
        if (!r.ok) return { ok: false, error: r.error };
        if (r.money.debit && !who.dev && who.money < r.money.debit.amount) {
          // undo is done by the caller discarding this state copy; just refuse
          return { ok: false, error: "Not enough chips", status: 402 };
        }
        return { ok: true, money: r.money };
      }
      if (action === "cash") {
        const r = R.cash(s, p, who.id, now);
        return r.ok ? { ok: true, money: r.money } : { ok: false, error: r.error };
      }
      return { ok: false, error: "Unknown action" };
    },
    view: (s, uid, now) => R.viewFor(s, p, uid, now),
    touch(s, uid, now) {
      const seat = s.seats.find((x) => x?.uid === uid);
      if (!seat) return null;
      const before = seat.seenAt;
      seat.seenAt = now;
      return before;
    },
  };
}

export function engineFor(slug: string, rng: R.Rng): TableEngine<any> | null { // eslint-disable-line @typescript-eslint/no-explicit-any
  return roundEngine(slug, rng);
}
