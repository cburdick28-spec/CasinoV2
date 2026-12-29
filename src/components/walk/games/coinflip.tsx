"use client";

import { useEffect, useRef } from "react";
import CoinScene3D from "@/components/three/CoinScene3D";
import { useActionHandler, useGameController } from "./useGameController";
import { useGameView, type GameBar, type Vec3 } from "./bridge";
import { canBet, crowdHint, endFlow, flowStep, lockLabel, lockWager, money, netOf, newFlow, notSeatedBar, roundStatus, signed, useSharedTable, type SharedView, type SyncInfo } from "./useSharedTable";

/** Looking at the plinth the coin spins above; the coin sits in the upper-middle of the view. */
export const camera: { eye: Vec3; target: Vec3 } = { eye: [0, 1.9, 3.3], target: [0, 1.05, 0] };

const FLIP_DURATION = 1100; // same as the page and CoinScene3D
const SPINS = 4; // full rotations before settling, purely visual

type Side = "heads" | "tails";
interface CView extends SharedView {
  outcome: { result: Side } | null;
}
interface View {
  rotation: number;
  flipping: boolean;
}

const sideOf = (s: { wager: unknown } | null | undefined): Side | null => ((s?.wager as { side?: Side } | null)?.side ?? null);

function barFor(side: Side, v: CView | null, info: SyncInfo<CView>, flipping: boolean): GameBar {
  if (!v) return { hint: "Joining the table…" };
  const me = v.you === null ? null : v.seats[v.you];
  if (!me || !info.joined) return notSeatedBar();
  const open = canBet(v, me);
  const called = sideOf(me) ?? side;
  const status = roundStatus(v, info.now, me, {
    open: "One coin, everyone calls it · a right call pays 1.95x",
    locked: `You called ${called} for ${money((me.wager as { amount: number } | null)?.amount ?? 0)}`,
    result: flipping || !v.outcome ? "Flipping…" : `${v.outcome.result}!${me.locked ? ` You ${signed(netOf(me))}` : ""}`,
  });
  return {
    bet: true,
    betLocked: !open,
    status,
    choices: [
      {
        id: "side",
        label: "Call",
        items: [
          { id: "heads", label: "Heads", active: called === "heads" },
          { id: "tails", label: "Tails", active: called === "tails" },
        ],
      },
    ],
    buttons: [{ id: "flip", label: me.locked ? "Bet locked" : lockLabel(v, "Flip"), primary: true, disabled: !open }],
    hint: crowdHint(v),
  };
}

/* ------------------------------ DOM side: logic ------------------------------ */

export function Controller() {
  const g = useGameController("coinflip");
  const fl = useRef(newFlow<CView>());
  const ui = useRef({ side: "heads" as Side, rotation: 0 });
  useEffect(() => {
    const f = fl.current;
    f.alive = true;
    return () => endFlow(f);
  }, []);

  /** Spin to the right face: heads = 0deg mod 360, tails = 180deg mod 360. Returns the new total rotation. */
  const turnTo = (result: Side, spins: number) => {
    const u = ui.current;
    const targetMod = result === "tails" ? 180 : 0;
    const currentMod = ((u.rotation % 360) + 360) % 360;
    if (spins === 0 && currentMod === targetMod) return u.rotation;
    let delta = targetMod - currentMod;
    if (delta <= 0) delta += 360;
    u.rotation += spins * 360 + delta;
    return u.rotation;
  };

  const table = useSharedTable<CView>("coinflip", camera, (view, info) => {
    const f = fl.current;
    if (!view) {
      g.setBar(barFor(ui.current.side, null, info, false));
      return;
    }
    flowStep(f, view, info, {
      animMs: FLIP_DURATION + 150,
      start(v) {
        g.clearMessage();
        g.setView({ rotation: turnTo(v.outcome?.result ?? "heads", SPINS), flipping: true } satisfies View);
      },
      land(v, mine) {
        g.setView({ rotation: ui.current.rotation, flipping: false } satisfies View);
        if (!mine || !v.outcome) return;
        const net = netOf(mine);
        g.message(net > 0 ? "win" : "lose", `${v.outcome.result}! ${signed(net)}`);
        g.toast(net > 0 ? "win" : "lose", `${v.outcome.result}! ${signed(net)}`);
        g.refresh();
      },
      rest(v) {
        g.setView({ rotation: v.outcome ? turnTo(v.outcome.result, 0) : ui.current.rotation, flipping: false } satisfies View);
      },
      next: () => g.refresh(),
    });
    g.update(barFor(ui.current.side, view, info, f.timer !== null));
  });

  const publish = () => {
    const v = table.view();
    g.update(barFor(ui.current.side, v, { joined: table.joined(), now: table.now(), fresh: false, prev: v }, fl.current.timer !== null));
  };

  useActionHandler(async (id) => {
    if (id === "join") void table.join();
    else if (id === "side:heads" || id === "side:tails") {
      const v = table.view();
      const me = v && v.you !== null ? v.seats[v.you] : null;
      if (me?.locked) return;
      ui.current.side = id === "side:heads" ? "heads" : "tails";
      publish();
    } else if (id === "flip") {
      const amount = Math.floor(g.bet());
      await lockWager(g, table, { side: ui.current.side, amount }, amount);
    }
  });

  return null;
}

/* ------------------------------ Canvas side: 3D ------------------------------ */

/** The coin scene, standing in its clips on the plinth's top (the station's own floating coin is hidden while seated). */
export function Stage() {
  const v = useGameView<View>() ?? { rotation: 0, flipping: false };
  return (
    <group position={[0, 1.016, 0]} scale={0.42}>
      <CoinScene3D rotation={v.rotation} flipping={v.flipping} groundY={0} scale={1} />
    </group>
  );
}
