"use client";

import { useCallback, useEffect, useRef } from "react";
import { useUser } from "@/lib/UserContext";
import type { TableView } from "@/lib/games/bjTable";
import { getWalkState, patchWalkState } from "../state";
import { isValidPosition, nearestValidPosition } from "../collision";
import { stationBySlug } from "../world";
import { useActionHandler, useGameController } from "./useGameController";
import type { GameBar, Vec3 } from "./bridge";
import { getSession } from "./bridge";
import { localToWorld, preferredSeat, seatCamera, seatLocal } from "./bjSeats";
import BlackjackStage, { type BjView } from "./BlackjackStage";

/**
 * Blackjack is one SHARED table: up to five players sit around it, bet, and play their own hands against the same dealer,
 * one after another. The server runs the table (lib/games/bjTable.ts + /api/blackjack); this file is the player's side:
 * it takes a seat, polls the table, keeps the bar and the 3D stage in step, and sends the player's choices.
 */

/** Seated shot. Starts as the middle seat's; the Controller swaps in the right seat's once the server assigns one. */
export const camera: { eye: Vec3; target: Vec3 } = { ...seatCamera(2) };

function setSeatCamera(seat: number) {
  const c = seatCamera(seat);
  camera.eye = c.eye;
  camera.target = c.target;
}

const POLL_MS = 700;
const TICK_MS = 250;

interface Ctx {
  bet: number;
  balance: number;
  /** Server time "now", so countdowns agree with the table's own deadlines. */
  now: number;
}

const secsLeft = (v: TableView, ctx: Ctx) => (v.deadline === null ? null : Math.max(0, Math.ceil((v.deadline - ctx.now) / 1000)));

export function barFor(v: TableView | null, ctx: Ctx, joined: boolean): GameBar {
  if (!v) return { hint: "Joining the table…" };
  const me = v.you === null ? null : v.seats[v.you];
  if (!me || !joined) {
    return { status: "You are not seated at this table", buttons: [{ id: "sit", label: "Take a seat", primary: true }], hint: "Esc or W A S D to step away" };
  }
  const secs = secsLeft(v, ctx);
  const others = v.seats.filter((s, i) => s && i !== v.you).length;
  const hint = others === 0 ? "Just you at the table. Other players can sit down any time." : `${others} other player${others === 1 ? "" : "s"} at the table`;

  if (v.phase === "betting") {
    if (me.status === "idle") {
      return {
        bet: true,
        betLocked: false,
        status: secs === null ? "Place your bet to start the round" : `Place your bet · round starts in ${secs}s`,
        buttons: [{ id: "bet", label: `Bet $${ctx.bet.toLocaleString()}`, primary: true, disabled: ctx.bet > ctx.balance }],
        hint,
      };
    }
    return {
      bet: true,
      betLocked: true,
      status: `Bet placed: $${me.bet.toLocaleString()}${secs === null ? "" : ` · dealing in ${secs}s`}`,
      buttons: [],
      hint: "Waiting for the other players to bet",
    };
  }

  if (v.phase === "playing") {
    if (me.status === "idle") {
      return { bet: true, betLocked: false, status: "Round in progress. You are in for the next one.", buttons: [], hint };
    }
    const myTurn = v.turn === v.you && me.status === "playing";
    const turnName = v.turn >= 0 ? v.seats[v.turn]?.name : null;
    const canDouble = myTurn && me.cards.length === 2 && !me.doubled && me.bet <= ctx.balance;
    const status = myTurn
      ? `Your turn · ${me.value}${secs === null ? "" : ` · ${secs}s`}`
      : me.status === "bj"
        ? "Blackjack! Waiting for the dealer"
        : me.status === "bust"
          ? `Bust with ${me.value}`
          : me.status === "stand"
            ? `Standing on ${me.value}${turnName ? ` · ${turnName} is playing` : ""}`
            : `${turnName ?? "The dealer"} is playing`;
    return {
      bet: true,
      betLocked: true,
      status,
      buttons: [
        { id: "hit", label: "Hit", primary: true, disabled: !myTurn },
        { id: "stand", label: "Stand", disabled: !myTurn },
        { id: "double", label: "Double", disabled: !canDouble },
      ],
      hint,
    };
  }

  // settle
  return {
    bet: true,
    betLocked: false,
    status: secs === null ? "Round over" : `Round over · next round in ${secs}s`,
    buttons: [],
    hint,
  };
}

/** What the player just won or lost, for the result line and toast. */
function outcomeOf(me: NonNullable<TableView["seats"][number]>): { kind: "win" | "lose" | "info"; text: string; party: boolean } | null {
  if (me.bet <= 0 || me.result === null) return null;
  const net = me.payout - me.bet;
  if (me.result === "bj") return { kind: "win", text: `Blackjack! +$${net.toLocaleString()}`, party: true };
  if (me.result === "win") return { kind: "win", text: `You win +$${net.toLocaleString()}`, party: true };
  if (me.result === "push") return { kind: "info", text: "Push. Your bet is back.", party: false };
  return { kind: "lose", text: me.status === "bust" ? `Bust. -$${me.bet.toLocaleString()}` : `Dealer wins. -$${me.bet.toLocaleString()}`, party: false };
}

export function Controller() {
  const g = useGameController("blackjack");
  const { user } = useUser();
  const userId = user?.id ?? null;

  const s = useRef({
    view: null as TableView | null,
    skew: 0,
    /** Taken a seat (and put the player's avatar on it). */
    joined: false,
    seat: -1,
    announced: -1,
    inflight: false,
    seq: 0,
  });

  const api = useCallback(async (method: "GET" | "POST", body?: Record<string, unknown>) => {
    try {
      const res = await fetch("/api/blackjack", {
        method,
        cache: "no-store",
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = (await res.json().catch(() => ({}))) as { view?: TableView; error?: string };
      return { ok: res.ok, status: res.status, data };
    } catch {
      return { ok: false, status: 0, data: { error: "Could not reach the casino, try again" } as { view?: TableView; error?: string } };
    }
  }, []);

  const rebuildBar = useCallback(() => {
    const st = s.current;
    g.update(barFor(st.view, { bet: g.bet(), balance: g.balance(), now: Date.now() + st.skew }, st.joined));
  }, [g]);

  /** Puts the player's avatar and the camera on their seat. */
  const takeSeat = useCallback((seat: number) => {
    const st = s.current;
    const station = stationBySlug("blackjack");
    if (!station || st.seat === seat) return;
    st.seat = seat;
    setSeatCamera(seat);
    const l = seatLocal(seat);
    const w = localToWorld(station, l.x, l.z);
    patchWalkState({ x: w.x, z: w.z, yaw: l.yaw + station.yaw, pitch: 0 }, true);
  }, []);

  const apply = useCallback(
    (view: TableView) => {
      const st = s.current;
      st.skew = view.serverNow - Date.now();
      const prev = st.view;
      st.view = view;
      const wasSeated = st.joined;
      if (view.you !== null) {
        st.joined = true;
        takeSeat(view.you);
      } else if (wasSeated) {
        // The table stood us up (sat out too many rounds, or we were away too long).
        st.joined = false;
        st.seat = -1;
        g.message("info", "You were stood up from the table. Take a seat to rejoin.");
      }
      st.seq = prev && prev.round === view.round ? st.seq : st.seq + 1;
      g.setView({ table: view, seq: st.seq, mine: view.you } satisfies BjView);
      // announce my result exactly once per round
      const me = view.you === null ? null : view.seats[view.you];
      if (view.phase === "settle" && me && st.announced !== view.round) {
        st.announced = view.round;
        const o = outcomeOf(me);
        if (o) {
          g.message(o.kind, o.text);
          g.toast(o.kind, o.text);
          if (o.party) g.celebrate();
          g.refresh();
        }
      } else if (view.phase === "betting" && prev?.phase === "settle") {
        g.clearMessage();
        g.refresh();
      }
      rebuildBar();
    },
    [g, rebuildBar, takeSeat],
  );

  const poll = useCallback(async () => {
    const st = s.current;
    if (st.inflight || !st.joined) return;
    st.inflight = true;
    const res = await api("GET");
    st.inflight = false;
    if (res.data.view) apply(res.data.view);
  }, [api, apply]);

  const sit = useCallback(async () => {
    const station = stationBySlug("blackjack");
    const w = getWalkState();
    const seat = station ? preferredSeat(station, w.x, w.z) : 2;
    g.setBusy(true);
    const res = await api("POST", { action: "sit", seat });
    g.setBusy(false);
    if (res.data.view) {
      s.current.joined = res.data.view.you !== null;
      apply(res.data.view);
    }
    if (!res.ok) g.message("lose", res.data.error || "Could not take a seat");
  }, [api, apply, g]);

  // Join on mount, keep the table fresh, and stand up properly when the player leaves.
  useEffect(() => {
    const st = s.current;
    g.setBar({ hint: "Joining the table…" });
    if (userId === null) {
      g.setBar({ status: "Log in to take a seat at the table", hint: "Esc or W A S D to step away" });
      return;
    }
    st.joined = false;
    st.seat = -1;
    st.announced = -1;
    void sit();
    const poller = setInterval(() => void poll(), POLL_MS);
    const ticker = setInterval(rebuildBar, TICK_MS);
    const standUp = () => {
      void fetch("/api/blackjack", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "leave" }) }).catch(() => {});
    };
    window.addEventListener("pagehide", standUp);
    return () => {
      clearInterval(poller);
      clearInterval(ticker);
      window.removeEventListener("pagehide", standUp);
      if (st.joined || st.seat >= 0) standUp();
      st.joined = false;
      st.seat = -1;
      setSeatCamera(2);
      // Standing up from a chair that sits against a wall or another table: step to the nearest free spot.
      const w = getWalkState();
      if (!isValidPosition(w.x, w.z)) {
        const p = nearestValidPosition(w.x, w.z);
        patchWalkState({ x: p.x, z: p.z }, true);
      }
    };
    // `sit`, `poll` and `rebuildBar` are stable; only a different account should restart the session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  // The bet stepper lives in the shared session store; keep the "Bet $X" button label in step with it.
  useEffect(() => {
    let last = getSession().bet;
    let lastBal = getSession().balance;
    const id = setInterval(() => {
      const se = getSession();
      if (se.bet !== last || se.balance !== lastBal) {
        last = se.bet;
        lastBal = se.balance;
        rebuildBar();
      }
    }, 120);
    return () => clearInterval(id);
  }, [rebuildBar]);

  useActionHandler(async (id) => {
    if (id === "sit") {
      await sit();
      return;
    }
    const body: Record<string, Record<string, unknown>> = {
      bet: { action: "bet", amount: g.bet() },
      hit: { action: "hit" },
      stand: { action: "stand" },
      double: { action: "double" },
    };
    if (!body[id]) return;
    if (!g.user()) {
      g.message("info", "Log in to place a bet");
      return;
    }
    if (id === "bet" && g.bet() > g.balance()) {
      g.message("lose", "Not enough balance for that bet");
      return;
    }
    g.setBusy(true);
    const res = await api("POST", body[id]);
    g.setBusy(false);
    if (res.data.view) apply(res.data.view);
    if (!res.ok) g.message("lose", res.data.error || "Something went wrong");
    else if (id === "bet" || id === "double") g.refresh();
  });

  return null;
}

/* ------------------------------ Canvas side: 3D ------------------------------ */

export const Stage = BlackjackStage;
