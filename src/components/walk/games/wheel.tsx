"use client";

import { useEffect, useRef } from "react";
import WheelScene3D from "@/components/three/WheelScene3D";
import { WHEEL_ORDER } from "@/lib/games/wheel";
import { useActionHandler, useGameController } from "./useGameController";
import { useGameView, type GameBar, type Vec3 } from "./bridge";
import { canBet, crowdHint, endFlow, flowStep, lockLabel, lockWager, money, netOf, newFlow, notSeatedBar, roundStatus, signed, useSharedTable, type SharedView, type SyncInfo } from "./useSharedTable";

/** Standing back from the big vertical wheel (centre y 1.38 on its frame), aimed low so the wheel sits above the control bar. */
export const camera: { eye: Vec3; target: Vec3 } = { eye: [0, 1.4, 4.3], target: [0, 0.45, 0] };

interface WView extends SharedView {
  outcome: { index: number; mult: number } | null;
}
interface View {
  index: number | null;
  spinning: boolean;
}

/** The wheel tweens to the true slice; the result waits for it to stop (the 2D page waits 3.1s). */
const SPIN_MS = 3100;
const HINT = "0x bust (dark) · 0.5x blue · 1x green · 1.5-2x gold · 3x and 5x red";

function barFor(v: WView | null, info: SyncInfo<WView>, spinning: boolean): GameBar {
  if (!v) return { hint: "Joining the table…" };
  const me = v.you === null ? null : v.seats[v.you];
  if (!me || !info.joined) return notSeatedBar();
  const mine = (me.wager as { amount: number } | null)?.amount ?? 0;
  const status = roundStatus(v, info.now, me, {
    open: "One spin, one multiplier: from a total bust up to 5x",
    locked: `Your bet: ${money(mine)}`,
    result: spinning || !v.outcome ? "Spinning…" : `Landed on ${v.outcome.mult}x${me.locked ? ` · you ${signed(netOf(me))}` : ""}`,
  });
  return {
    bet: true,
    betLocked: !canBet(v, me),
    status,
    buttons: [{ id: "spin", label: me.locked ? "Bet locked" : lockLabel(v, "Spin"), primary: true, disabled: !canBet(v, me) }],
    hint: `${crowdHint(v)} · ${HINT}`,
  };
}

export function Controller() {
  const g = useGameController("wheel");
  const fl = useRef(newFlow<WView>());
  useEffect(() => {
    const f = fl.current;
    f.alive = true;
    return () => endFlow(f);
  }, []);

  const table = useSharedTable<WView>("wheel", camera, (view, info) => {
    const f = fl.current;
    if (!view) {
      g.setBar(barFor(null, info, false));
      return;
    }
    flowStep(f, view, info, {
      animMs: SPIN_MS,
      start(v) {
        g.clearMessage();
        g.setView({ index: v.outcome?.index ?? null, spinning: true } satisfies View);
      },
      land(v, mine) {
        g.setView({ index: v.outcome?.index ?? null, spinning: false } satisfies View);
        if (!mine || !v.outcome) return;
        const net = netOf(mine);
        const mult = v.outcome.mult;
        g.message(mult === 0 || net < 0 ? "lose" : "win", mult === 0 ? `Busted — ${signed(net)}` : `${mult}x — ${signed(net)}`);
        g.toast(net >= 0 ? "win" : "lose", `${mult}x — ${signed(net)}`);
        if (mult >= 3) g.celebrate();
        g.refresh();
      },
      rest(v) {
        g.setView({ index: v.outcome?.index ?? null, spinning: false } satisfies View);
      },
      next: () => g.refresh(),
    });
    g.update(barFor(view, info, f.timer !== null));
  });

  useActionHandler(async (id) => {
    if (id === "join") void table.join();
    else if (id === "spin") await lockWager(g, table, { amount: Math.floor(g.bet()) }, Math.floor(g.bet()));
  });

  return null;
}

/* ------------------------------ Canvas side: 3D ------------------------------ */

/** The prize wheel, standing in the stand's frame where the decorative wheel face normally turns (the stand supplies the rim, bulbs and pointer). */
export function Stage() {
  const view = useGameView<View>();
  return (
    <group position={[0, 1.38, 0.05]} scale={0.7}>
      <WheelScene3D segments={WHEEL_ORDER} winningIndex={view?.index ?? null} spinning={view?.spinning ?? false} pointer={false} rim={false} />
    </group>
  );
}
