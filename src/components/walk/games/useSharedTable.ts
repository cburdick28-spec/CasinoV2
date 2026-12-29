"use client";

import { useCallback, useEffect, useRef } from "react";
import { useUser } from "@/lib/UserContext";
import { getWalkState, patchWalkState } from "../state";
import { isValidPosition, nearestValidPosition } from "../collision";
import { stationBySlug } from "../world";
import { getSession, patchSession, type GameBar } from "./bridge";
import type { useGameController } from "./useGameController";
import { aimCamera, preferredSeat, seatCamera, seatWorld, type TableCam } from "./tableSeats";

/**
 * The player's side of a shared table (everything except blackjack, which has its own). It takes a seat, keeps polling the
 * table, puts the camera and the avatar on the right seat, and hands every new view to the game's `sync` so the bar and
 * the 3D stage follow the table. The rules all live on the server (lib/games/roundTable.ts + /api/table/<slug>).
 */
export interface SharedSeat {
  uid: number;
  name: string;
  locked: boolean;
  stake: number;
  wager: unknown;
  payout: number | null;
  cash: number | null;
  held: unknown;
}

/** The few fields the hook itself needs from any table's view (poker has its own phases and seats). */
export interface TableViewBase {
  now: number;
  you: number | null;
  phase: string;
}

export interface SharedView extends TableViewBase {
  game: string;
  phase: "idle" | "bet" | "run" | "result";
  deadline: number | null;
  round: number;
  seats: (SharedSeat | null)[];
  shared: unknown;
  outcome: unknown;
  startedAt: number | null;
  history: unknown[];
}

export interface SyncInfo<V> {
  /** Has a seat at the table. */
  joined: boolean;
  /** Server time "now", so countdowns agree with the table's own deadlines. */
  now: number;
  /** A new view just arrived from the server (false for the 4-times-a-second refresh of countdowns). */
  fresh: boolean;
  prev: V | null;
}

type Reply<V> = { ok: boolean; status: number; data: { view?: V; error?: string } };

const POLL_MS = 700;
const POLL_LIVE_MS = 200;
const TICK_MS = 250;

export function useSharedTable<V extends TableViewBase>(slug: string, camera: TableCam, sync: (view: V | null, info: SyncInfo<V>) => void) {
  const { user } = useUser();
  const userId = user?.id ?? null;
  const syncRef = useRef(sync);
  useEffect(() => {
    syncRef.current = sync;
  });
  // The game's own seated shot (the middle seat's), remembered once so every seat's shot is turned from the same one.
  const base = useRef<TableCam>({ eye: [...camera.eye], target: [...camera.target] });
  const s = useRef({ view: null as V | null, skew: 0, joined: false, seat: -1, inflight: false });

  const api = useCallback(
    async (method: "GET" | "POST", body?: Record<string, unknown>): Promise<Reply<V>> => {
      try {
        const res = await fetch(`/api/table/${slug}`, {
          method,
          cache: "no-store",
          headers: body ? { "Content-Type": "application/json" } : undefined,
          body: body ? JSON.stringify(body) : undefined,
        });
        const data = (await res.json().catch(() => ({}))) as { view?: V; error?: string };
        return { ok: res.ok, status: res.status, data };
      } catch {
        return { ok: false, status: 0, data: { error: "Could not reach the casino, try again" } };
      }
    },
    [slug],
  );

  const run = useCallback((fresh: boolean) => {
    const st = s.current;
    syncRef.current(st.view, { joined: st.joined, now: Date.now() + st.skew, fresh, prev: st.view });
  }, []);

  /** Puts the player's avatar and the camera on their seat. */
  const takeSeat = useCallback(
    (seat: number) => {
      const st = s.current;
      const station = stationBySlug(slug);
      if (!station || st.seat === seat) return;
      st.seat = seat;
      aimCamera(camera, seatCamera(base.current, seat));
      const w = seatWorld(station, base.current, seat);
      patchWalkState({ x: w.x, z: w.z, yaw: w.yaw, pitch: 0 }, true);
    },
    [slug, camera],
  );

  const apply = useCallback(
    (view: V) => {
      const st = s.current;
      const prev = st.view;
      st.skew = view.now - Date.now();
      st.view = view;
      if (view.you !== null) {
        st.joined = true;
        takeSeat(view.you);
      } else if (st.joined) {
        st.joined = false; // the table stood us up (away too long)
        st.seat = -1;
      }
      syncRef.current(view, { joined: st.joined, now: Date.now() + st.skew, fresh: true, prev });
    },
    [takeSeat],
  );

  const poll = useCallback(async () => {
    const st = s.current;
    if (st.inflight || !st.joined) return;
    st.inflight = true;
    const res = await api("GET");
    st.inflight = false;
    if (res.data.view) apply(res.data.view);
  }, [api, apply]);

  /** Sends an action and applies the view that comes back. Handles `busy` for the caller. */
  const act = useCallback(
    async (action: string, body: Record<string, unknown> = {}) => {
      patchSession({ busy: true });
      const res = await api("POST", { action, ...body });
      patchSession({ busy: false });
      if (res.data.view) apply(res.data.view);
      return res;
    },
    [api, apply],
  );

  const join = useCallback(async () => {
    const station = stationBySlug(slug);
    const w = getWalkState();
    const seat = station ? preferredSeat(station, w.x, w.z) : 2;
    return act("join", { seat });
  }, [act, slug]);

  // Join on mount, keep the table fresh, and stand up properly when the player leaves.
  useEffect(() => {
    const st = s.current;
    if (userId === null) {
      run(false);
      return;
    }
    st.joined = false;
    st.seat = -1;
    st.view = null;
    void join();
    const pollTimer = setInterval(() => {
      if (s.current.view?.phase !== "run") void poll();
    }, POLL_MS);
    // A live round (crash) is polled faster.
    const live = setInterval(() => {
      if (s.current.view?.phase === "run") void poll();
    }, POLL_LIVE_MS);
    const ticker = setInterval(() => run(false), TICK_MS);
    const standUp = () => {
      void fetch(`/api/table/${slug}`, { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "leave" }) }).catch(() => {});
    };
    window.addEventListener("pagehide", standUp);
    // The bet stepper lives in the shared session store; keep the bar in step with it.
    let lastBet = getSession().bet;
    let lastBal = getSession().balance;
    const stepper = setInterval(() => {
      const se = getSession();
      if (se.bet !== lastBet || se.balance !== lastBal) {
        lastBet = se.bet;
        lastBal = se.balance;
        run(false);
      }
    }, 120);
    const baseCam = base.current;
    return () => {
      clearInterval(pollTimer);
      clearInterval(live);
      clearInterval(ticker);
      clearInterval(stepper);
      window.removeEventListener("pagehide", standUp);
      if (st.joined || st.seat >= 0) standUp();
      st.joined = false;
      st.seat = -1;
      aimCamera(camera, baseCam);
      // Standing up from a chair that sits against a wall or another table: step to the nearest free spot.
      const w = getWalkState();
      if (!isValidPosition(w.x, w.z)) {
        const p = nearestValidPosition(w.x, w.z);
        patchWalkState({ x: p.x, z: p.z }, true);
      }
    };
    // `join`, `poll` and `run` are stable; only a different account should restart the session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  return {
    act,
    join,
    userId,
    view: () => s.current.view,
    joined: () => s.current.joined,
    /** Server time "now". */
    now: () => Date.now() + s.current.skew,
  };
}

/** Whole seconds until `deadline` (null when there isn't one). */
export const secsUntil = (deadline: number | null, now: number) => (deadline === null ? null : Math.max(0, Math.ceil((deadline - now) / 1000)));

/** "alice, bob" style list of the other players at the table. */
export function otherNames(v: SharedView): string[] {
  return v.seats.filter((x, i): x is SharedSeat => !!x && i !== v.you).map((x) => x.name);
}

/** One line about who else is here. */
export function tableLine(v: SharedView): string {
  const names = otherNames(v);
  if (names.length === 0) return "Just you at the table. Other players can sit down any time.";
  return names.length <= 3 ? `At the table with ${names.join(", ")}` : `${names.length} other players at the table`;
}

/* ------------------------------ one result per round ------------------------------ */

/**
 * Every round-based game does the same dance with the table's result: play the animation once when it arrives, announce my
 * own result once the animation has landed, and otherwise just show the table as it stands. Keep one `Flow` per Controller
 * (in a ref) and call `flowStep` from the table's `sync`.
 */
export interface Flow<V extends SharedView> {
  primed: boolean;
  animated: number;
  announced: number;
  timer: ReturnType<typeof setTimeout> | null;
  alive: boolean;
  latest: V | null;
}

export const newFlow = <V extends SharedView>(): Flow<V> => ({ primed: false, animated: -1, announced: -1, timer: null, alive: true, latest: null });

export interface FlowConfig<V extends SharedView> {
  /** How long the animation runs before the result is read out. */
  animMs: number | ((view: V) => number);
  /** The result just arrived: start the animation. */
  start(view: V, info: SyncInfo<V>): void;
  /** The animation is over (once per round). `mine` is my seat if I had a wager in this round and haven't been told yet. */
  land(view: V, mine: SharedSeat | null): void;
  /** Nothing is animating: show the table as it stands. */
  rest(view: V): void;
  /** A new betting window opened after a result. */
  next?(view: V): void;
  /** Does this seat get told the result? Default: it locked a wager this round. */
  involved?(seat: SharedSeat): boolean;
}

export function flowStep<V extends SharedView>(f: Flow<V>, view: V | null, info: SyncInfo<V>, cfg: FlowConfig<V>) {
  f.latest = view;
  if (!view || !info.fresh) return;
  const me = view.you === null ? null : view.seats[view.you];
  if (!f.primed) {
    // Joined in the middle of a round: show the result as it stands, don't replay it.
    f.primed = true;
    if (view.phase === "result") {
      f.animated = view.round;
      if (!me?.locked) f.announced = view.round;
    }
  }
  if (view.phase === "result" && view.outcome && f.animated !== view.round) {
    f.animated = view.round;
    cfg.start(view, info);
    if (f.timer) clearTimeout(f.timer);
    const ms = typeof cfg.animMs === "function" ? cfg.animMs(view) : cfg.animMs;
    f.timer = setTimeout(() => {
      f.timer = null;
      if (!f.alive) return;
      const cur = f.latest ?? view;
      const mine = cur.you !== null ? cur.seats[cur.you] : null;
      const tell = !!mine && (cfg.involved ? cfg.involved(mine) : mine.locked) && f.announced !== view.round;
      if (tell) f.announced = view.round;
      cfg.land(cur, tell ? mine : null);
    }, ms);
  } else if (!f.timer) cfg.rest(view);
  if (view.phase === "bet" && info.prev?.phase === "result") cfg.next?.(view);
}

/** Cancels a pending animation (call from the Controller's cleanup). */
export function endFlow<V extends SharedView>(f: Flow<V>) {
  f.alive = false;
  if (f.timer) clearTimeout(f.timer);
  f.timer = null;
}

export const money = (n: number) => `$${n.toLocaleString()}`;
export const signed = (n: number) => `${n >= 0 ? "+" : "-"}${money(Math.abs(n))}`;
/** What a round paid me, net of what I put in. */
export const netOf = (s: SharedSeat) => (s.payout ?? 0) - s.stake;

/* ------------------------------ bar pieces every shared game uses ------------------------------ */

export const notSeatedBar = (): GameBar => ({
  status: "You are not seated at this table",
  buttons: [{ id: "join", label: "Take a seat", primary: true }],
  hint: "Esc or W A S D to step away",
});

/** "Alice, Bob at the table · 2/3 locked in". */
export function crowdHint(v: SharedView): string {
  const seated = v.seats.filter(Boolean).length;
  const locked = v.seats.filter((x) => x?.locked).length;
  return `${tableLine(v)}${seated > 1 ? ` · ${locked}/${seated} locked in` : ""}`;
}

/** "Spin" when you are alone (it starts at once), "Lock bet" when others are seated. */
export const lockLabel = (v: SharedView, solo: string) => (v.seats.filter(Boolean).length > 1 ? "Lock bet" : solo);

/** Can this seat still put a wager down? */
export const canBet = (v: SharedView, me: SharedSeat) => (v.phase === "idle" || v.phase === "bet") && !me.locked;

/** The status line shared by every round game: what you have in, and when the table moves on. */
export function roundStatus(v: SharedView, now: number, me: SharedSeat, t: { open: string; locked: string; result: string }): string {
  const secs = secsUntil(v.deadline, now);
  if (v.phase === "bet") return me.locked ? `${t.locked} · starts in ${secs}s` : `${t.open} · round closes in ${secs}s`;
  if (v.phase === "result") return `${t.result} · next round in ${secs}s`;
  return t.open;
}

type Ctl = ReturnType<typeof useGameController>;
type Acting = { act: (action: string, body?: Record<string, unknown>) => Promise<{ ok: boolean; data: { error?: string } }> };

/** Checks the player can afford it, locks the wager in on the table and reports problems on the bar. */
export async function lockWager(g: Ctl, table: Acting, wager: unknown, need: number): Promise<boolean> {
  if (!g.user()) {
    g.message("info", "Log in to place a bet");
    return false;
  }
  if (need > g.balance()) {
    g.message("lose", "Not enough balance for that bet");
    return false;
  }
  const res = await table.act("lock", { wager });
  if (res.ok) {
    g.clearMessage();
    g.refresh();
  } else g.message("lose", res.data.error || "Something went wrong");
  return res.ok;
}
