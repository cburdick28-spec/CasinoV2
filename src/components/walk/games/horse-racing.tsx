"use client";

import { useEffect, useRef } from "react";
import HorseRaceScene3D from "@/components/three/HorseRaceScene3D";
import { HORSES, TRACK_LENGTH } from "@/lib/games/horses";
import { useActionHandler, useGameController } from "./useGameController";
import { useGameView, type GameBar, type Vec3 } from "./bridge";
import { canBet, crowdHint, endFlow, flowStep, lockLabel, lockWager, money, netOf, newFlow, notSeatedBar, roundStatus, signed, useSharedTable, type SharedSeat, type SharedView, type SyncInfo } from "./useSharedTable";

/** Sat at the oval table, looking down the straight track laid on it. */
export const camera: { eye: Vec3; target: Vec3 } = { eye: [0, 2.2, 1.9], target: [0, 0.1, 0.15] };

/** The shared race plays slower than the solo one so a table of people can watch it: the track glides between frames. */
const STEP_MS = 260;

interface Horse {
  name: string;
  emoji: string;
  odds: number;
  speedRange: [number, number];
}
interface HView extends SharedView {
  outcome: { steps: number[][]; finishOrder: number[]; winnerIdx: number } | null;
}
interface View {
  horses: Horse[];
  positions: number[];
  selected: number;
}
interface HorseBet {
  horse: number;
  amount: number;
}
interface Ui {
  slip: HorseBet[];
  horse: number;
}

const START = HORSES.map(() => 0);
const wagerOf = (s: SharedSeat | null | undefined): HorseBet[] => (s?.wager as { bets: HorseBet[] } | null)?.bets ?? [];

function slipLine(slip: HorseBet[]) {
  const merged = new Map<number, number>();
  for (const b of slip) merged.set(b.horse, (merged.get(b.horse) ?? 0) + b.amount);
  return [...merged].map(([h, a]) => `${HORSES[h].emoji} ${HORSES[h].name} ${money(a)}`).join(" · ");
}

function barFor(ui: Ui, v: HView | null, info: SyncInfo<HView>, racing: boolean): GameBar {
  if (!v) return { hint: "Joining the table…" };
  const me = v.you === null ? null : v.seats[v.you];
  if (!me || !info.joined) return notSeatedBar();
  const open = canBet(v, me);
  const total = ui.slip.reduce((s, b) => s + b.amount, 0);
  const winner = v.outcome ? HORSES[v.outcome.winnerIdx] : null;
  const status = roundStatus(v, info.now, me, {
    open: ui.slip.length ? `Slip: ${slipLine(ui.slip)} (total ${money(total)})` : "Back one or more horses, then lock them in",
    locked: `Your bets: ${slipLine(wagerOf(me))}`,
    result: racing || !winner ? "They're off!" : `${winner.emoji} ${winner.name} wins${me.locked ? ` · you ${signed(netOf(me))}` : ""}`,
  });
  return {
    bet: true,
    betLocked: false,
    status,
    choices: [{ id: "horse", label: "Horse", items: HORSES.map((h, i) => ({ id: String(i), label: `${h.emoji} ${h.name} ${h.odds}x`, active: i === ui.horse })) }],
    buttons: [
      { id: "place", label: "Back horse", disabled: !open },
      { id: "race", label: me.locked ? "Bets locked" : lockLabel(v, "\u{1F3C1} Start Race"), primary: true, disabled: ui.slip.length === 0 || !open },
      { id: "undo", label: "Undo", disabled: ui.slip.length === 0 || !open },
      { id: "clear", label: "Clear", tone: "danger", disabled: ui.slip.length === 0 || !open },
    ],
    hint: crowdHint(v),
  };
}

export function Controller() {
  const g = useGameController("horse-racing");
  const fl = useRef(newFlow<HView>());
  const ui = useRef<Ui>({ slip: [], horse: 0 });
  const run = useRef<ReturnType<typeof setInterval> | null>(null);
  const stop = () => {
    if (run.current) clearInterval(run.current);
    run.current = null;
  };
  useEffect(() => {
    const f = fl.current;
    f.alive = true;
    return () => {
      endFlow(f);
      stop();
    };
  }, []);

  const show = (positions: number[]) => g.setView({ horses: HORSES as Horse[], positions, selected: ui.current.horse } satisfies View);

  const table = useSharedTable<HView>("horse-racing", camera, (view, info) => {
    const f = fl.current;
    if (!view) {
      g.setBar(barFor(ui.current, null, info, false));
      return;
    }
    flowStep(f, view, info, {
      animMs: (v) => (v.outcome?.steps.length ?? 1) * STEP_MS + 900,
      start(v) {
        g.clearMessage();
        const steps = v.outcome?.steps ?? [];
        let i = 0;
        stop();
        show(START);
        run.current = setInterval(() => {
          if (i >= steps.length) return stop();
          show(steps[i]);
          i++;
        }, STEP_MS);
      },
      land(v, mine) {
        stop();
        show(v.outcome ? v.outcome.steps[v.outcome.steps.length - 1] : START);
        if (!mine || !v.outcome) return;
        const net = netOf(mine);
        const winner = HORSES[v.outcome.winnerIdx];
        if ((mine.payout ?? 0) > 0) {
          g.message("win", `\u{1F3C6} ${winner.name} won! ${signed(net)}`);
          g.toast("win", signed(net));
          g.celebrate();
        } else {
          g.message("lose", `${winner.name} won. ${signed(net)}`);
          g.toast("lose", signed(net));
        }
        g.refresh();
      },
      rest(v) {
        show(v.phase === "result" && v.outcome ? v.outcome.steps[v.outcome.steps.length - 1] : START);
      },
      next: () => g.refresh(),
    });
    g.update(barFor(ui.current, view, info, f.timer !== null));
  });

  const publish = () => {
    const v = table.view();
    g.update(barFor(ui.current, v, { joined: table.joined(), now: table.now(), fresh: false, prev: v }, fl.current.timer !== null));
  };

  function place() {
    const amount = Math.floor(g.bet());
    if (amount < 1) return;
    ui.current.slip = [...ui.current.slip, { horse: ui.current.horse, amount }];
    g.clearMessage();
    publish();
  }

  async function lockIn() {
    const slip = ui.current.slip;
    if (slip.length === 0) return;
    const ok = await lockWager(g, table, { bets: slip }, slip.reduce((s, b) => s + b.amount, 0));
    if (ok) ui.current.slip = [];
    publish();
  }

  useActionHandler((id) => {
    if (id === "join") void table.join();
    else if (id.startsWith("horse:")) {
      const h = Number(id.slice(6));
      if (h === ui.current.horse) place();
      else {
        ui.current.horse = h;
        publish();
      }
    } else if (id === "place") place();
    else if (id === "undo") {
      ui.current.slip = ui.current.slip.slice(0, -1);
      publish();
    } else if (id === "clear") {
      ui.current.slip = [];
      publish();
    } else if (id === "race") void lockIn();
  });

  return null;
}

/** The existing straight track, laid over the oval table. */
export function Stage() {
  const view = useGameView<View>();
  if (!view || view.horses.length === 0) return null;
  return (
    <group position={[0, 0.965, 0]} scale={0.4}>
      <HorseRaceScene3D horses={view.horses} positions={view.positions} trackLength={TRACK_LENGTH} selected={view.selected} smooth />
    </group>
  );
}
