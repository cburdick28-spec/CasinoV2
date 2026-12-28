"use client";

import { useCallback, useEffect, useRef } from "react";
import { useUser } from "@/lib/UserContext";
import { getWalkState, patchWalkState } from "../state";
import { isValidPosition, nearestValidPosition } from "../collision";
import { stationBySlug } from "../world";
import { getSession, patchSession } from "./bridge";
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
  held: boolean;
}

export interface SharedView {
  game: string;
  now: number;
  you: number | null;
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
const POLL_LIVE_MS = 400;
const TICK_MS = 250;

export function useSharedTable<V extends SharedView>(slug: string, camera: TableCam, sync: (view: V | null, info: SyncInfo<V>) => void) {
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
