import * as R from "./games/roundTable";
import * as PK from "./games/pokerTable";
import * as TR from "./games/tripoleyTable";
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

/** Texas Hold'em: players buy chips onto the table, play each other, and cash the stack back out when they stand. */
export function pokerEngine(rng: R.Rng): TableEngine<PK.PokerState> {
  return {
    slug: "poker",
    name: "\u2660\uFE0F Poker",
    actions: ["join", "leave", "buyin", ...PK.KINDS],
    init: PK.newTable,
    valid: (s) => {
      const t = s as PK.PokerState;
      return !!t && Array.isArray(t.seats) && t.seats.length === PK.SEATS && Array.isArray(t.board) && typeof t.phase === "string";
    },
    tick: (s, now) => PK.tick(s, rng, now),
    act(s, who, action, body, now) {
      if (action === "join") {
        const r = PK.join(s, who.id, who.name, Number.isFinite(Number(body.seat)) ? Number(body.seat) : 2, now);
        return r.ok ? { ok: true, money: R.noMoney() } : { ok: false, error: r.error, status: 409 };
      }
      if (action === "leave") return { ok: true, money: PK.leave(s, who.id, now) };
      if (action === "buyin") {
        const amount = Math.floor(Number(body.amount));
        if (!Number.isFinite(amount) || amount < 1) return { ok: false, error: "Invalid buy-in" };
        if (!who.dev && who.money < amount) return { ok: false, error: "Not enough chips", status: 402 };
        const r = PK.buyin(s, who.id, amount);
        return r.ok ? { ok: true, money: r.money } : { ok: false, error: r.error };
      }
      if ((PK.KINDS as string[]).includes(action)) {
        const r = PK.act(s, who.id, action as PK.Kind, Number(body.amount), now);
        return r.ok ? { ok: true, money: r.money } : { ok: false, error: r.error };
      }
      return { ok: false, error: "Unknown action" };
    },
    view: (s, uid, now) => PK.viewFor(s, uid, now),
    touch(s, uid, now) {
      const seat = s.seats.find((x) => x && !x.leaving && x.uid === uid);
      if (!seat) return null;
      const before = seat.seenAt;
      seat.seenAt = now;
      return before;
    },
  };
}

/**
 * Tripoley: up to five people, bots fill the empty seats. Same shape as poker (buy chips onto the table, cash the stack back
 * out when you stand), with the game's own actions (swap/keep, pick, bet, lead) handled by the engine.
 */
export function tripoleyEngine(rng: R.Rng): TableEngine<TR.TripoleyState> {
  const GAME_ACTIONS = TR.ACTIONS.filter((a) => a !== "join" && a !== "leave" && a !== "buyin") as string[];
  return {
    slug: "tripoley",
    name: "\u{1F0CF} Tripoley",
    actions: [...TR.ACTIONS],
    init: TR.newTable,
    valid: (s) => {
      const t = s as TR.TripoleyState;
      return !!t && Array.isArray(t.seats) && t.seats.length === TR.SEATS && !!t.board && typeof t.board === "object" && typeof t.phase === "string" && Array.isArray(t.order) && Array.isArray(t.spare) && Array.isArray(t.history);
    },
    tick: (s, now) => TR.tick(s, rng, now),
    act(s, who, action, body, now) {
      if (action === "join") {
        const r = TR.join(s, who.id, who.name, Number.isFinite(Number(body.seat)) ? Number(body.seat) : 2, now);
        return r.ok ? { ok: true, money: R.noMoney() } : { ok: false, error: r.error, status: 409 };
      }
      if (action === "leave") return { ok: true, money: TR.leave(s, who.id, now) };
      if (action === "buyin") {
        const amount = Math.floor(Number(body.amount));
        if (!Number.isFinite(amount) || amount < 1) return { ok: false, error: "Invalid buy-in" };
        if (!who.dev && who.money < amount) return { ok: false, error: "Not enough chips", status: 402 };
        const r = TR.buyin(s, who.id, amount);
        return r.ok ? { ok: true, money: r.money } : { ok: false, error: r.error };
      }
      if (GAME_ACTIONS.includes(action)) {
        const r = TR.act(s, who.id, action as TR.ActionName, body, now);
        return r.ok ? { ok: true, money: r.money } : { ok: false, error: r.error };
      }
      return { ok: false, error: "Unknown action" };
    },
    view: (s, uid, now) => TR.viewFor(s, uid, now),
    touch(s, uid, now) {
      // bots and seats that are already standing up never count as "here"
      const seat = s.seats.find((x) => x && !x.bot && !x.leaving && x.uid === uid);
      if (!seat) return null;
      const before = seat.seenAt;
      seat.seenAt = now;
      return before;
    },
  };
}

export function engineFor(slug: string, rng: R.Rng): TableEngine<any> | null { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (slug === "poker") return pokerEngine(rng);
  if (slug === "tripoley") return tripoleyEngine(rng);
  return roundEngine(slug, rng);
}
