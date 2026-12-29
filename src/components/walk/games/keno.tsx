"use client";

import { useEffect, useRef } from "react";
import KenoScene3D from "@/components/three/KenoScene3D";
import { KENO_MAX_NUMBER, KENO_MAX_PICKS, PAYTABLE } from "@/lib/games/keno";
import { FONT_URL } from "../stations/common";
import { useActionHandler, useGameController } from "./useGameController";
import { useGameView, type GameBar, type Vec3 } from "./bridge";
import { canBet, crowdHint, endFlow, flowStep, lockLabel, lockWager, money, netOf, newFlow, notSeatedBar, roundStatus, signed, useSharedTable, type SharedView, type SyncInfo } from "./useSharedTable";

/** Sat at the counter, looking at the tumbling cage; drawn balls roll out into a rail in front of it. */
export const camera: { eye: Vec3; target: Vec3 } = { eye: [0, 1.5, 2.4], target: [0, 0.08, 0] };

/** One ball every 220 ms, like the 2D page. */
const BALL_MS = 220;

interface KView extends SharedView {
  outcome: { drawn: number[] } | null;
}
interface View {
  picks: number[];
  drawn: number[];
  spinning: boolean;
}
interface Ui {
  picks: number[];
}

const lockedPicks = (v: KView | null): number[] | null => {
  const me = v && v.you !== null ? v.seats[v.you] : null;
  return me?.locked ? ((me.wager as { picks: number[] } | null)?.picks ?? null) : null;
};

function barFor(ui: Ui, v: KView | null, info: SyncInfo<KView>, drawing: boolean, shown: number[]): GameBar {
  if (!v) return { hint: "Joining the table…" };
  const me = v.you === null ? null : v.seats[v.you];
  if (!me || !info.joined) return notSeatedBar();
  const open = canBet(v, me);
  const picks = lockedPicks(v) ?? ui.picks;
  const table = PAYTABLE[picks.length] ?? [];
  const pays = table.map((m, hits) => (m > 0 ? `${hits} hit${hits === 1 ? "" : "s"}: ${m}x` : null)).filter(Boolean);
  const drawnLine = shown.length ? `Drawn: ${shown.map((n) => (picks.includes(n) ? `[${n}]` : n)).join(" ")}` : "";
  const hits = v.outcome ? picks.filter((n) => v.outcome!.drawn.includes(n)).length : 0;
  const status = roundStatus(v, info.now, me, {
    open: `${picks.length} / ${KENO_MAX_PICKS} picked · pick your numbers, then lock them in`,
    locked: `${picks.length} numbers locked in for ${money((me.wager as { amount: number } | null)?.amount ?? 0)}`,
    result: drawing || !v.outcome ? `${drawnLine || "Drawing…"}` : `${hits} hit${hits === 1 ? "" : "s"}${me.locked ? ` · you ${signed(netOf(me))}` : ""}  ·  ${drawnLine}`,
  });
  return {
    bet: true,
    betLocked: !open,
    status,
    buttons: [
      { id: "play", label: me.locked ? "Bet locked" : lockLabel(v, "Play"), primary: true, disabled: ui.picks.length === 0 || !open },
      { id: "auto", label: "\u{1F3B2} Auto-pick 6", disabled: !open },
      { id: "clear", label: "Clear", disabled: ui.picks.length === 0 || !open },
    ],
    picker: { id: "pick", label: `Pick up to ${KENO_MAX_PICKS} numbers from 1-${KENO_MAX_NUMBER}  ·  10 are drawn`, count: KENO_MAX_NUMBER, cols: 10, selected: picks },
    hint: `${crowdHint(v)}${pays.length ? `  ·  ${pays.join("  ·  ")}` : ""}`,
  };
}

export function Controller() {
  const g = useGameController("keno");
  const fl = useRef(newFlow<KView>());
  const ui = useRef<Ui>({ picks: [] });
  const shown = useRef<number[]>([]);
  const balls = useRef<ReturnType<typeof setInterval> | null>(null);
  const stop = () => {
    if (balls.current) clearInterval(balls.current);
    balls.current = null;
  };
  useEffect(() => {
    const f = fl.current;
    f.alive = true;
    return () => {
      endFlow(f);
      stop();
    };
  }, []);

  const show = (v: KView | null, spinning: boolean) =>
    g.setView({ picks: lockedPicks(v) ?? ui.current.picks, drawn: shown.current, spinning } satisfies View);

  const table = useSharedTable<KView>("keno", camera, (view, info) => {
    const f = fl.current;
    if (!view) {
      g.setBar(barFor(ui.current, null, info, false, []));
      return;
    }
    flowStep(f, view, info, {
      animMs: (v) => (v.outcome?.drawn.length ?? 10) * BALL_MS + 700,
      start(v) {
        g.clearMessage();
        const all = v.outcome?.drawn ?? [];
        shown.current = [];
        stop();
        show(v, true);
        let i = 0;
        balls.current = setInterval(() => {
          i++;
          shown.current = all.slice(0, i);
          show(f.latest, i < all.length);
          if (i >= all.length) stop();
        }, BALL_MS);
      },
      land(v, mine) {
        stop();
        shown.current = v.outcome?.drawn ?? [];
        show(v, false);
        if (!mine || !v.outcome) return;
        const picks = (mine.wager as { picks: number[]; amount: number }).picks;
        const hits = picks.filter((n) => v.outcome!.drawn.includes(n)).length;
        const net = netOf(mine);
        g.message(hits === 0 ? "lose" : net >= 0 ? "win" : "info", hits === 0 ? `No matches — ${signed(net)}` : `${hits} hit${hits === 1 ? "" : "s"} — ${signed(net)}`);
        g.toast(net >= 0 ? "win" : "lose", `${hits} hits — ${signed(net)}`);
        if ((mine.payout ?? 0) >= mine.stake * 20) g.celebrate();
        g.refresh();
      },
      rest(v) {
        // Between rounds the balls from the last draw stay in the tray until the next draw.
        shown.current = v.phase === "result" ? (v.outcome?.drawn ?? shown.current) : shown.current;
        show(v, false);
      },
      next: () => g.refresh(),
    });
    g.update(barFor(ui.current, view, info, f.timer !== null, shown.current));
  });

  const publish = () => {
    const v = table.view();
    show(v, false);
    g.update(barFor(ui.current, v, { joined: table.joined(), now: table.now(), fresh: false, prev: v }, fl.current.timer !== null, shown.current));
  };

  async function play() {
    const u = ui.current;
    if (u.picks.length === 0) return;
    const amount = Math.floor(g.bet());
    await lockWager(g, table, { picks: u.picks, amount }, amount);
    publish();
  }

  useActionHandler((id) => {
    const v = table.view();
    const me = v && v.you !== null ? v.seats[v.you] : null;
    const frozen = !!me?.locked;
    if (id === "join") void table.join();
    else if (id === "play") void play();
    else if (frozen) return;
    else if (id === "auto") {
      const nums = new Set<number>();
      while (nums.size < 6) nums.add(1 + Math.floor(Math.random() * KENO_MAX_NUMBER));
      ui.current.picks = Array.from(nums).sort((a, b) => a - b);
      g.clearMessage();
      publish();
    } else if (id === "clear") {
      ui.current.picks = [];
      publish();
    } else if (id.startsWith("pick:")) {
      const n = Number(id.slice(5));
      const p = ui.current.picks;
      ui.current.picks = p.includes(n) ? p.filter((x) => x !== n) : p.length < KENO_MAX_PICKS ? [...p, n] : p;
      g.clearMessage();
      publish();
    }
  });

  return null;
}

// The stand (stations/slots.tsx): platform top y 0.815, radius 0.6; forks at x +-0.58 carry a cage centred at y 1.5.
const TRAY_X = -0.1; // left of the station's own little ball tray and draw chute
const TRAY_Z = 0.27;
const TRAY_TOP = 0.935; // raised on a low riser so the drawn balls sit above the station's own little tray

/** The gold cage on the stand's forks (axle and crank included) with the drawn balls rolling onto a tray on the platform. */
export function Stage() {
  const view = useGameView<View>();
    if (!view) return null;
  return (
    <group>
      <group position={[0, 0.2, 0]}>
        <KenoScene3D
          drawn={view.drawn}
          picks={view.picks}
          spinning={view.spinning}
          font={FONT_URL}
          spacing={0.076}
          trayX={TRAY_X}
          trayZ={TRAY_Z}
          trayY={TRAY_TOP + 0.0365 - 0.2}
          ballScale={0.24}
          tray={false}
          cageRadius={0.5}
          axle={0.7}
          crank
        />
      </group>
      {/* the tray the drawn balls rest in: a gold plate lying on the platform, with a low back lip */}
      <mesh position={[TRAY_X, 0.86, TRAY_Z]}>
        <boxGeometry args={[0.7, 0.09, 0.1]} />
        <meshStandardMaterial color="#a67c1a" metalness={0.5} roughness={0.4} />
      </mesh>
      <mesh position={[TRAY_X, TRAY_TOP - 0.015, TRAY_Z]}>
        <boxGeometry args={[0.78, 0.03, 0.13]} />
        <meshStandardMaterial color="#c9a227" metalness={0.6} roughness={0.35} />
      </mesh>
      <mesh position={[TRAY_X, TRAY_TOP + 0.008, TRAY_Z - 0.055]}>
        <boxGeometry args={[0.78, 0.03, 0.025]} />
        <meshStandardMaterial color="#d99a2b" metalness={0.6} roughness={0.35} />
      </mesh>
    </group>
  );
}
