"use client";

import { useEffect, useRef } from "react";
import RouletteScene3D from "@/components/three/RouletteScene3D";
import { useActionHandler, useGameController } from "./useGameController";
import { useGameView, type GameBar, type Vec3 } from "./bridge";
import { secsUntil, tableLine, useSharedTable, type SharedSeat, type SharedView, type SyncInfo } from "./useSharedTable";

/** Seated at the player edge of the oval table: number grid in the foreground, the wheel on its stand behind it. */
export const camera: { eye: Vec3; target: Vec3 } = { eye: [0, 1.65, 1.5], target: [0, 0.3, -0.2] };

type BetType = "straight" | "red" | "black" | "odd" | "even" | "low" | "high" | "dozen1" | "dozen2" | "dozen3" | "col1" | "col2" | "col3";

// Same list, labels and payouts as the 2D page.
const OUTSIDE_BETS: { type: BetType; label: string; payout: string }[] = [
  { type: "red", label: "Red", payout: "1:1" },
  { type: "black", label: "Black", payout: "1:1" },
  { type: "odd", label: "Odd", payout: "1:1" },
  { type: "even", label: "Even", payout: "1:1" },
  { type: "low", label: "1-18", payout: "1:1" },
  { type: "high", label: "19-36", payout: "1:1" },
  { type: "dozen1", label: "1st 12", payout: "2:1" },
  { type: "dozen2", label: "2nd 12", payout: "2:1" },
  { type: "dozen3", label: "3rd 12", payout: "2:1" },
  { type: "col1", label: "Column 1", payout: "2:1" },
  { type: "col2", label: "Column 2", payout: "2:1" },
  { type: "col3", label: "Column 3", payout: "2:1" },
];

const RED_NUMBERS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const numColor = (n: number) => (n === 0 ? "green" : RED_NUMBERS.has(n) ? "red" : "black");
const money = (n: number) => `$${n.toLocaleString()}`;

interface BetSlip {
  type: BetType;
  amount: number;
  number?: number;
}
interface RView extends SharedView {
  outcome: { n: number } | null;
}
interface View {
  spinning: boolean;
  winning: number | null;
}

const betLabel = (b: { type: BetType; number?: number }) =>
  b.type === "straight" ? `#${b.number}` : OUTSIDE_BETS.find((o) => o.type === b.type)?.label ?? b.type;

/** Slip as one line, same bets merged together ("Red $20 · #17 $5"). */
function slipLine(slip: BetSlip[]) {
  const merged = new Map<string, number>();
  for (const b of slip) {
    const k = betLabel(b);
    merged.set(k, (merged.get(k) ?? 0) + b.amount);
  }
  return [...merged].map(([k, v]) => `${k} ${money(v)}`).join(" · ");
}

const wagerOf = (s: SharedSeat | null | undefined): BetSlip[] => (s?.wager as { bets: BetSlip[] } | null)?.bets ?? [];
const netOf = (s: SharedSeat) => (s.payout ?? 0) - s.stake;
const signed = (n: number) => `${n >= 0 ? "+" : "-"}${money(Math.abs(n))}`;

interface Ui {
  slip: BetSlip[];
  type: BetType;
  num: number;
}

function barFor(ui: Ui, v: RView | null, info: SyncInfo<RView>): GameBar {
  if (!v) return { hint: "Joining the table…" };
  const me = v.you === null ? null : v.seats[v.you];
  if (!me || !info.joined) {
    return { status: "You are not seated at this table", buttons: [{ id: "join", label: "Take a seat", primary: true }], hint: "Esc or W A S D to step away" };
  }
  const secs = secsUntil(v.deadline, info.now);
  const total = ui.slip.reduce((s, b) => s + b.amount, 0);
  const locked = v.seats.filter((x) => x?.locked).length;
  const seated = v.seats.filter((x) => x).length;
  let status: string;
  if (v.phase === "bet") {
    status = me.locked
      ? `Your bets: ${slipLine(wagerOf(me))} · spinning in ${secs}s`
      : ui.slip.length
        ? `Slip: ${slipLine(ui.slip)} (total ${money(total)}) · round closes in ${secs}s`
        : `Place your bets · round closes in ${secs}s`;
  } else if (v.phase === "result" && v.outcome) {
    const mine = me.locked ? ` · you ${signed(netOf(me))}` : "";
    status = `${v.outcome.n} ${numColor(v.outcome.n)}${mine} · next round in ${secs}s`;
  } else {
    status = ui.slip.length ? `Slip: ${slipLine(ui.slip)} (total ${money(total)})` : "Place your bets, then lock them in";
  }
  const open = (v.phase === "idle" || v.phase === "bet") && !me.locked;
  return {
    bet: true,
    status,
    choices: [
      {
        id: "type",
        label: "Bet on",
        items: [
          ...OUTSIDE_BETS.map((o) => ({ id: o.type, label: o.label, active: ui.type === o.type })),
          { id: "straight", label: `Straight #${ui.num}`, active: ui.type === "straight" },
        ],
      },
    ],
    picker: ui.type !== "straight" ? undefined : {
      id: "num",
      label: "Straight up 35:1 (click a number)",
      count: 37,
      first: 0,
      cols: 13,
      selected: [...new Set(ui.slip.filter((b) => b.type === "straight").map((b) => b.number as number))],
    },
    buttons: [
      { id: "place", label: "Place bet" },
      { id: "spin", label: locked > 0 && seated > 1 ? "Lock bets" : "Spin", primary: true, disabled: ui.slip.length === 0 || !open },
      { id: "undo", label: "Undo", disabled: ui.slip.length === 0 },
      { id: "clear", label: "Clear", tone: "danger", disabled: ui.slip.length === 0 },
    ],
    hint: `${tableLine(v)}${seated > 1 ? ` · ${locked}/${seated} locked in` : ""}`,
  };
}

export function Controller() {
  const g = useGameController("roulette");
  const ui = useRef<Ui>({ slip: [], type: "red", num: 0 });
  const tr = useRef({ primed: false, animated: -1, announced: -1, timer: null as ReturnType<typeof setTimeout> | null, alive: true, latest: null as RView | null });
  useEffect(() => {
    const t = tr.current;
    t.alive = true;
    return () => {
      t.alive = false;
      if (t.timer) clearTimeout(t.timer);
    };
  }, []);

  const table = useSharedTable<RView>("roulette", camera, (view, info) => {
    const t = tr.current;
    t.latest = view;
    if (!view) {
      g.setBar(barFor(ui.current, null, info));
      return;
    }
    const me = view.you === null ? null : view.seats[view.you];
    if (info.fresh) {
      if (!t.primed) {
        // Joined in the middle of a round: show the result as it stands, don't replay the spin.
        t.primed = true;
        if (view.phase === "result") {
          t.animated = view.round;
          if (!me?.locked) t.announced = view.round;
        }
      }
      if (view.phase === "result" && view.outcome && t.animated !== view.round) {
        t.animated = view.round;
        const n = view.outcome.n;
        g.setView({ spinning: true, winning: n } satisfies View);
        g.clearMessage();
        if (t.timer) clearTimeout(t.timer);
        // The wheel tweens to the real pocket; the result line waits for it to land (the 2D page waits the same 2.6s).
        t.timer = setTimeout(() => {
          t.timer = null;
          if (!t.alive) return;
          g.setView({ spinning: false, winning: n } satisfies View);
          const cur = t.latest;
          const mine = cur && cur.you !== null ? cur.seats[cur.you] : null;
          if (mine && mine.locked && t.announced !== view.round) {
            t.announced = view.round;
            const net = netOf(mine);
            g.message(net >= 0 ? "win" : "lose", `${n} ${numColor(n)} — ${signed(net)}`);
            g.toast(net >= 0 ? "win" : "lose", signed(net));
            if (wagerOf(mine).some((b) => b.type === "straight" && b.number === n)) g.celebrate();
            g.refresh();
          }
        }, 2600);
      } else if (!t.timer) {
        g.setView({ spinning: false, winning: view.outcome?.n ?? null } satisfies View);
      }
      if (view.phase === "bet" && info.prev?.phase === "result") g.refresh();
    }
    g.update(barFor(ui.current, view, info));
  });

  const publish = () => {
    const v = table.view();
    g.update(barFor(ui.current, v, { joined: table.joined(), now: table.now(), fresh: false, prev: v }));
  };

  function place(type: BetType) {
    const amount = Math.floor(g.bet());
    if (amount < 1) return;
    ui.current.slip = [...ui.current.slip, { type, amount, number: type === "straight" ? ui.current.num : undefined }];
    g.clearMessage();
    publish();
  }

  async function lockIn() {
    const slip = ui.current.slip;
    if (slip.length === 0) return;
    if (!g.user()) {
      g.message("info", "Log in to place a bet");
      return;
    }
    if (slip.reduce((s, b) => s + b.amount, 0) > g.balance()) {
      g.message("lose", "Not enough balance for that slip");
      return;
    }
    const res = await table.act("lock", { wager: { bets: slip } });
    if (res.ok) {
      ui.current.slip = [];
      g.clearMessage();
      g.refresh();
    } else g.message("lose", res.data.error || "Something went wrong");
    publish();
  }

  useActionHandler((id) => {
    const [head, rest] = id.split(":");
    if (id === "join") {
      void table.join();
    } else if (head === "type") {
      const type = rest as BetType;
      if (type === ui.current.type) place(type);
      else {
        ui.current.type = type;
        publish();
      }
    } else if (head === "num") {
      ui.current.num = Number(rest);
      ui.current.type = "straight";
      place("straight");
    } else if (id === "place") place(ui.current.type);
    else if (id === "undo") {
      ui.current.slip = ui.current.slip.slice(0, -1);
      publish();
    } else if (id === "clear") {
      ui.current.slip = [];
      g.clearMessage();
      publish();
    } else if (id === "spin") void lockIn();
  });

  return null;
}

/* ------------------------------ Canvas side: 3D ------------------------------ */

/**
 * The roulette wheel + ball, shrunk onto the wheel stand at the back of the felt (the stand top is at y 0.995, centred at z -0.45)
 * and tilted toward the player. A gold hub carries it, and it sits high enough that the tilted front rim clears the felt.
 */
export function Stage() {
  const view = useGameView<View>();
  return (
    <group>
      <mesh position={[0, 1.04, -0.45]}>
        <cylinderGeometry args={[0.1, 0.13, 0.09, 24]} />
        <meshStandardMaterial color="#d99a2b" metalness={0.5} roughness={0.4} />
      </mesh>
      <group position={[0, 1.07, -0.45]} rotation={[0.28, 0, 0]} scale={0.33}>
        <RouletteScene3D base={false} spinning={view?.spinning ?? false} winningNumber={view?.winning ?? null} />
      </group>
    </group>
  );
}
