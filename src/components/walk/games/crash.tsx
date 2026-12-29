"use client";

import { Suspense, useEffect, useRef } from "react";
import { Text } from "@react-three/drei";
import CrashScene3D from "@/components/three/CrashScene3D";
import { CRASH_LAUNCH_MS } from "@/lib/games/rounds";
import { multiplierAt } from "@/lib/games/crash";
import { FONT_URL } from "../stations/common";
import { useActionHandler, useGameController } from "./useGameController";
import { useGameView, type GameBar, type Vec3 } from "./bridge";
import { crowdHint, endFlow, flowStep, lockLabel, lockWager, money, netOf, newFlow, notSeatedBar, secsUntil, signed, useSharedTable, type SharedView, type SyncInfo } from "./useSharedTable";

/** Standing back from the launch pad, looking up the flight path (the bar covers the bottom third). */
export const camera: { eye: Vec3; target: Vec3 } = { eye: [0, 1.3, 3.6], target: [0, 1.75, 0] };

interface CView extends SharedView {
  outcome: { crashPoint: number } | null;
}
interface Rider {
  name: string;
  state: "ready" | "riding" | "out" | "lost";
  /** Stake while waiting, the multiplier when out, the loss when crashed. */
  text: string;
}
interface View {
  active: boolean;
  multiplier: number;
  crashed: number | null;
  /** My own cash-out multiplier. The rocket keeps flying for everyone else. */
  mine: number | null;
  /** Seconds until liftoff, while the rocket is still on the pad. */
  launchIn: number | null;
  riders: Rider[];
}
const IDLE: View = { active: false, multiplier: 1, crashed: null, mine: null, launchIn: null, riders: [] };

/** The multiplier as the client believes it is right now (the server only tells us the crash after it happened). */
function liveMult(v: CView, now: number): { mult: number; launchIn: number | null } {
  const since = now - (v.startedAt ?? now);
  if (since < CRASH_LAUNCH_MS) return { mult: 1, launchIn: (CRASH_LAUNCH_MS - since) / 1000 };
  return { mult: multiplierAt(since - CRASH_LAUNCH_MS), launchIn: null };
}

function ridersOf(v: CView): Rider[] {
  const out: Rider[] = [];
  for (const s of v.seats) {
    if (!s || !s.locked) continue;
    if (v.phase === "run") out.push(s.cash !== null ? { name: s.name, state: "out", text: `${s.cash.toFixed(2)}x  ${signed(netOf(s))}` } : { name: s.name, state: "riding", text: "riding…" });
    else if (v.phase === "result") out.push(s.cash !== null ? { name: s.name, state: "out", text: `${s.cash.toFixed(2)}x  ${signed(netOf(s))}` } : { name: s.name, state: "lost", text: `crashed  ${signed(-s.stake)}` });
    else out.push({ name: s.name, state: "ready", text: money(s.stake) });
  }
  return out;
}

function barFor(v: CView | null, info: SyncInfo<CView>, mult: number, launchIn: number | null, ending: boolean): GameBar {
  if (!v) return { hint: "Joining the table…" };
  const me = v.you === null ? null : v.seats[v.you];
  if (!me || !info.joined) return notSeatedBar();
  const hint = crowdHint(v);
  const secs = secsUntil(v.deadline, info.now);
  if (v.phase === "run") {
    if (me.locked && me.cash === null) {
      return {
        bet: true,
        betLocked: true,
        status: launchIn !== null ? `Liftoff in ${launchIn.toFixed(1)}s · riding with ${money(me.stake)}` : `Rocket climbing ${mult.toFixed(2)}x  ·  worth ${money(Math.floor(me.stake * mult))}`,
        buttons: [{ id: "cashout", label: `Cash Out @ ${mult.toFixed(2)}x`, primary: true }],
        hint: "Cash out before it crashes",
      };
    }
    if (me.locked) {
      return { bet: true, betLocked: true, status: `Cashed out at ${(me.cash ?? 1).toFixed(2)}x · ${signed(netOf(me))} · the rocket is still climbing`, buttons: [{ id: "cashout", label: "Cashed out", primary: true, disabled: true }], hint };
    }
    return { bet: true, betLocked: true, status: `Rocket at ${mult.toFixed(2)}x · you ride the next one`, buttons: [{ id: "bet", label: "Watching", primary: true, disabled: true }], hint };
  }
  if (v.phase === "result") {
    const crashed = v.outcome?.crashPoint;
    const mine = me.locked ? (me.cash !== null ? ` · you cashed out ${signed(netOf(me))}` : ` · you ${signed(-me.stake)}`) : "";
    return {
      bet: true,
      betLocked: me.locked,
      status: ending || crashed === undefined ? "Crashed!" : `Crashed at ${crashed.toFixed(2)}x${mine} · next round in ${secs}s`,
      buttons: [{ id: "bet", label: "Next round soon", primary: true, disabled: true }],
      hint,
    };
  }
  if (me.locked) {
    return { bet: true, betLocked: true, status: `Bet locked: ${money(me.stake)} · launching in ${secs ?? 0}s`, buttons: [{ id: "bet", label: "Bet locked", primary: true, disabled: true }], hint };
  }
  return {
    bet: true,
    status: v.phase === "bet" ? `Place your bet · round closes in ${secs}s` : "Place your bet to launch the rocket",
    buttons: [{ id: "bet", label: lockLabel(v, "Launch"), primary: true }],
    hint,
  };
}

/* ------------------------------ DOM side: logic ------------------------------ */

export function Controller() {
  const g = useGameController("crash");
  const fl = useRef(newFlow<CView>());
  const skew = useRef(0);
  const frame = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopFrames = () => {
    if (frame.current) clearInterval(frame.current);
    frame.current = null;
  };

  /** One picture of the table at server time `now`: the rocket, the riders and the bar. */
  const draw = (v: CView, now: number, joined: boolean) => {
    const f = fl.current;
    const { mult, launchIn } = liveMult(v, now);
    const me = v.you === null ? null : v.seats[v.you];
    if (v.phase === "run") {
      g.setView({ active: true, multiplier: mult, crashed: null, mine: me?.cash ?? null, launchIn, riders: ridersOf(v) } satisfies View);
    } else if (v.phase === "result" && v.outcome) {
      g.setView({ active: false, multiplier: v.outcome.crashPoint, crashed: v.outcome.crashPoint, mine: me?.cash ?? null, launchIn: null, riders: ridersOf(v) } satisfies View);
    } else {
      g.setView({ ...IDLE, riders: ridersOf(v) } satisfies View);
    }
    g.update(barFor(v, { joined, now, fresh: false, prev: v }, mult, launchIn, f.timer !== null));
  };

  useEffect(() => {
    const f = fl.current;
    f.alive = true;
    return () => {
      endFlow(f);
      stopFrames();
    };
  }, []);

  const table = useSharedTable<CView>("crash", camera, (view, info) => {
    const f = fl.current;
    skew.current = info.now - Date.now();
    if (!view) {
      g.setBar(barFor(null, info, 1, null, false));
      return;
    }
    flowStep(f, view, info, {
      animMs: 700,
      start() {
        g.clearMessage();
      },
      land(v, mine) {
        if (!mine || !v.outcome || mine.cash !== null) return; // a cash-out was announced the moment it happened
        g.message("lose", `Crashed at ${v.outcome.crashPoint.toFixed(2)}x  ${signed(-mine.stake)}`);
        g.toast("lose", `Crashed at ${v.outcome.crashPoint.toFixed(2)}x`);
        g.refresh();
      },
      rest() {},
      next: () => g.refresh(),
    });
    draw(view, info.now, info.joined);
    // While the rocket is flying, redraw ten times a second between the server's updates.
    if (view.phase === "run" && !frame.current) {
      frame.current = setInterval(() => {
        const cur = fl.current.latest;
        if (!cur || cur.phase !== "run") return stopFrames();
        draw(cur, Date.now() + skew.current, cur.you !== null);
      }, 100);
    } else if (view.phase !== "run") stopFrames();
  });

  async function cashOut() {
    const res = await table.act("cash");
    const v = res.data.view ?? table.view();
    const me = v && v.you !== null ? v.seats[v.you] : null;
    if (res.ok && me && me.cash !== null) {
      const net = netOf(me);
      g.message("win", `Cashed out at ${me.cash.toFixed(2)}x  ${signed(net)}`);
      g.toast("win", `Cashed out at ${me.cash.toFixed(2)}x — ${signed(net)}`);
      if (me.cash >= 10) g.celebrate();
    } else {
      g.message("lose", res.data.error === "Too late, it crashed" ? "Too late, it crashed!" : res.data.error || "Something went wrong");
    }
    g.refresh();
  }

  useActionHandler(async (id) => {
    if (id === "join") void table.join();
    else if (id === "bet") {
      const amount = Math.floor(g.bet());
      await lockWager(g, table, { amount }, amount);
    } else if (id === "cashout") await cashOut();
  });

  return null;
}

/* ------------------------------ Canvas side: 3D ------------------------------ */

/** The existing rocket scene on the station's launch pad (its own pad is dropped; the station has one). */
export function Stage() {
  const v = useGameView<View>() ?? IDLE;
  const color = v.crashed !== null ? "#ff5470" : v.active ? "#7dffa6" : "#cfd3ea";
  const shown = v.crashed !== null ? v.crashed : v.multiplier;
  const label = v.crashed !== null ? "CRASHED" : v.launchIn !== null ? `LIFTOFF IN ${v.launchIn.toFixed(1)}` : v.mine !== null ? `YOU CASHED OUT @ ${v.mine.toFixed(2)}x` : null;
  return (
    <>
      {/* the pad top is y 0.4; the rocket is the same size as the model on the station, with its climb held under the 5.5 m ceiling */}
      <group position={[0, 0.4, 0]}>
        <CrashScene3D pad={false} maxClimb={2.7} active={v.active} multiplier={v.multiplier} crashed={v.crashed} cashedOutAt={null} />
      </group>
      <Suspense fallback={null}>
        <Text
          font={FONT_URL}
          position={[0.95, 3.4, 0.2]}
          fontSize={0.42}
          anchorX="left"
          anchorY="middle"
          color={color}
          outlineWidth={0.02}
          outlineColor="#0b0c1c"
          material-toneMapped={false}
        >
          {`${shown.toFixed(2)}x`}
        </Text>
        {label && (
          <Text
            font={FONT_URL}
            position={[0.95, 3.02, 0.2]}
            fontSize={0.2}
            anchorX="left"
            anchorY="middle"
            color={v.mine !== null && v.crashed === null ? "#7dffa6" : color}
            outlineWidth={0.01}
            outlineColor="#0b0c1c"
            material-toneMapped={false}
          >
            {label}
          </Text>
        )}
        {v.riders.slice(0, 5).map((r, i) => (
          <Text
            key={`${r.name}-${i}`}
            font={FONT_URL}
            position={[0.95, 2.66 - i * 0.2, 0.2]}
            fontSize={0.15}
            anchorX="left"
            anchorY="middle"
            color={r.state === "out" ? "#7dffa6" : r.state === "lost" ? "#ff5470" : r.state === "riding" ? "#ffd54a" : "#cfd3ea"}
            outlineWidth={0.008}
            outlineColor="#0b0c1c"
            material-toneMapped={false}
          >
            {`${r.name}  ${r.text}`}
          </Text>
        ))}
      </Suspense>
    </>
  );
}
