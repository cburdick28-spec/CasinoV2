"use client";

import { useEffect, useRef } from "react";
import { Die3D } from "@/components/three/Dice3D";
import { useActionHandler, useGameController } from "./useGameController";
import { useGameView, type GameBar, type Vec3 } from "./bridge";
import { canBet, crowdHint, endFlow, flowStep, lockLabel, lockWager, money, netOf, newFlow, notSeatedBar, roundStatus, signed, useSharedTable, type SharedSeat, type SharedView, type SyncInfo } from "./useSharedTable";

/** Seated at the round table; the dice cage sits in the centre of the layout. */
export const camera: { eye: Vec3; target: Vec3 } = { eye: [0, 1.5, 0.75], target: [0, 1.0, 0] };

type BetType = "big" | "small" | "anyTriple" | "specificTriple" | "number";
interface Slip {
  type: BetType;
  number?: number;
  amount: number;
}
interface SView extends SharedView {
  outcome: { dice: number[] } | null;
}
interface View {
  dice: number[];
  rolling: boolean;
}
interface Ui {
  slip: Slip[];
  type: BetType;
  face: number;
}

/** The dice tumble, settle, and then the result is read out. */
const ROLL_MS = 1900;

// Same bets, labels and odds as the 2D page.
const BASE_BETS: { type: "big" | "small" | "anyTriple"; label: string; odds: string }[] = [
  { type: "big", label: "Big (11-17)", odds: "1:1" },
  { type: "small", label: "Small (4-10)", odds: "1:1" },
  { type: "anyTriple", label: "Any Triple", odds: "30:1" },
];

function betLabel(b: { type: BetType; number?: number }) {
  if (b.type === "number") return `Number ${b.number}`;
  if (b.type === "specificTriple") return `Triple ${b.number}s`;
  return BASE_BETS.find((x) => x.type === b.type)?.label ?? b.type;
}

function slipLine(slip: Slip[]) {
  const merged = new Map<string, number>();
  for (const b of slip) merged.set(betLabel(b), (merged.get(betLabel(b)) ?? 0) + b.amount);
  return [...merged].map(([k, a]) => `${k} ${money(a)}`).join(" · ");
}

const wagerOf = (s: SharedSeat | null | undefined): Slip[] => (s?.wager as { bets: Slip[] } | null)?.bets ?? [];

function barFor(ui: Ui, v: SView | null, info: SyncInfo<SView>, rolling: boolean): GameBar {
  if (!v) return { hint: "Joining the table…" };
  const me = v.you === null ? null : v.seats[v.you];
  if (!me || !info.joined) return notSeatedBar();
  const open = canBet(v, me);
  const faceBet = ui.type === "number" || ui.type === "specificTriple";
  const total = ui.slip.reduce((s, b) => s + b.amount, 0);
  const dice = v.outcome?.dice;
  const status = roundStatus(v, info.now, me, {
    open: ui.slip.length ? `Slip: ${slipLine(ui.slip)} (total ${money(total)})` : `Betting: ${betLabel({ type: ui.type, number: ui.face })} · place bets, then lock them in`,
    locked: `Your bets: ${slipLine(wagerOf(me))}`,
    result: rolling || !dice ? "Rolling…" : `Dice ${dice.join(" ")} = ${dice.reduce((a, b) => a + b, 0)}${me.locked ? ` · you ${signed(netOf(me))}` : ""}`,
  });
  return {
    bet: true,
    betLocked: false,
    status,
    choices: [
      {
        id: "type",
        label: "Bet on",
        items: [
          ...BASE_BETS.map((b) => ({ id: b.type, label: `${b.label} ${b.odds}`, active: ui.type === b.type })),
          { id: "number", label: "Number", active: ui.type === "number" },
          { id: "specificTriple", label: "Triple 181:1", active: ui.type === "specificTriple" },
        ],
      },
    ],
    picker: faceBet ? { id: "face", label: ui.type === "number" ? "Which number (1:1 per matching die)" : "Which triple", count: 6, first: 1, cols: 6, selected: [ui.face] } : undefined,
    buttons: [
      { id: "place", label: "Place bet", disabled: !open },
      { id: "roll", label: me.locked ? "Bets locked" : lockLabel(v, "Roll"), primary: true, disabled: ui.slip.length === 0 || !open },
      { id: "undo", label: "Undo", disabled: ui.slip.length === 0 || !open },
      { id: "clear", label: "Clear", tone: "danger", disabled: ui.slip.length === 0 || !open },
    ],
    hint: crowdHint(v),
  };
}

export function Controller() {
  const g = useGameController("sicbo");
  const fl = useRef(newFlow<SView>());
  const ui = useRef<Ui>({ slip: [], type: "big", face: 1 });
  useEffect(() => {
    const f = fl.current;
    f.alive = true;
    return () => endFlow(f);
  }, []);

  const table = useSharedTable<SView>("sicbo", camera, (view, info) => {
    const f = fl.current;
    if (!view) {
      g.setBar(barFor(ui.current, null, info, false));
      return;
    }
    flowStep(f, view, info, {
      animMs: ROLL_MS,
      start(v) {
        g.clearMessage();
        g.setView({ dice: v.outcome?.dice ?? [1, 3, 5], rolling: true } satisfies View);
      },
      land(v, mine) {
        g.setView({ dice: v.outcome?.dice ?? [1, 3, 5], rolling: false } satisfies View);
        if (!mine) return;
        const net = netOf(mine);
        g.message(net >= 0 ? "win" : "lose", net >= 0 ? `Dice ${v.outcome?.dice.join(" ")} — ${signed(net)}` : `No match — ${signed(net)}`);
        g.toast(net >= 0 ? "win" : "lose", signed(net));
        if ((mine.payout ?? 0) >= mine.stake * 20) g.celebrate();
        g.refresh();
      },
      rest(v) {
        g.setView({ dice: v.outcome?.dice ?? [1, 3, 5], rolling: false } satisfies View);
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
    const u = ui.current;
    const faceBet = u.type === "number" || u.type === "specificTriple";
    u.slip = [...u.slip, { type: u.type, number: faceBet ? u.face : undefined, amount }];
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
    const [head, rest] = id.split(":");
    if (id === "join") void table.join();
    else if (head === "type") {
      const type = rest as BetType;
      if (type === ui.current.type && (type === "big" || type === "small" || type === "anyTriple")) place();
      else {
        ui.current.type = type;
        publish();
      }
    } else if (head === "face") {
      ui.current.face = Number(rest);
      place();
    } else if (id === "place") place();
    else if (id === "undo") {
      ui.current.slip = ui.current.slip.slice(0, -1);
      publish();
    } else if (id === "clear") {
      ui.current.slip = [];
      publish();
    } else if (id === "roll") void lockIn();
  });

  return null;
}

/* ------------------------------ Canvas side: 3D ------------------------------ */

/** Top of the crimson pedestal under the glass dome, in station-local metres. */
const FLOOR_Y = 0.875 + 0.185;
/**
 * The dome is a sphere around y 1.385 (r 0.345) cut off by the pedestal, so only a disc about 0.23 m across is open at floor
 * level. Three small dice in a tight triangle fit inside it, and stay clear of each other even while they tumble.
 */
const DIE = 0.06;
const RADIUS = 0.066;
const BODIES = [
  { body: "#f4f0e4", pip: "#1b1b22", one: "#d02a3a" },
  { body: "#d02a3a", pip: "#f4f0e4", one: "#f4f0e4" },
  { body: "#e0b83c", pip: "#1b1b22", one: "#d02a3a" },
];

/** The three dice rattling and settling on the pedestal inside the dome in the middle of the table. */
export function Stage() {
  const view = useGameView<View>();
  const dice = view?.dice ?? [1, 3, 5];
  const rolling = view?.rolling ?? false;
  return (
    <group position={[0, FLOOR_Y, 0]}>
      {BODIES.map((b, i) => {
        const a = (i / 3) * Math.PI * 2 + Math.PI / 2;
        return (
          <Die3D
            key={i}
            value={dice[i] ?? 1}
            rolling={rolling}
            seed={i * 1.9 + 0.3}
            size={DIE}
            position={[Math.cos(a) * RADIUS, DIE / 2, Math.sin(a) * RADIUS]}
            body={b.body}
            pip={b.pip}
            onePip={b.one}
            hop={0.6}
          />
        );
      })}
    </group>
  );
}
