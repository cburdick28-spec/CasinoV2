"use client";

import { useEffect, useRef } from "react";
import { Die3D } from "@/components/three/Dice3D";
import { useActionHandler, useGameController } from "./useGameController";
import { useGameView, type GameBar, type Vec3 } from "./bridge";
import { canBet, crowdHint, endFlow, flowStep, lockWager, money, newFlow, notSeatedBar, roundStatus, signed, useSharedTable, type SharedSeat, type SharedView, type SyncInfo } from "./useSharedTable";

/** Seated at the player rail of the craps table, looking down the layout where the dice land. */
export const camera: { eye: Vec3; target: Vec3 } = { eye: [0, 1.55, 1.0], target: [0, 0.8, -0.05] };

interface Held {
  line: number;
  odds: number;
}
interface Wager {
  pass: number;
  field: number;
  odds: number;
}
interface CView extends SharedView {
  shared: { point: number | null };
  outcome: { dice: [number, number]; total: number } | null;
}
interface View {
  dice: [number, number];
  rolling: boolean;
}
interface Ui {
  staged: Wager;
  /** What the table looked like before the roll that is being shown (for the result line). */
  before: { point: number | null; held: Held | null };
  dice: [number, number];
}

/** The dice tumble and settle before the roll is read out. */
const ROLL_MS = 2000;
/** Odds can be at most this many times the pass line bet. */
const ODDS_CAP = 5;

const heldOf = (s: SharedSeat | null | undefined) => (s?.held as Held | null | undefined) ?? null;
const wagerOf = (s: SharedSeat | null | undefined): Wager => (s?.wager as Wager | null) ?? { pass: 0, field: 0, odds: 0 };
const stagedLine = (w: Wager) =>
  [w.pass ? `Pass ${money(w.pass)}` : "", w.field ? `Field ${money(w.field)}` : "", w.odds ? `Odds ${money(w.odds)}` : ""].filter(Boolean).join(" · ");
const empty = (w: Wager) => w.pass + w.field + w.odds === 0;

function barFor(ui: Ui, v: CView | null, info: SyncInfo<CView>, rolling: boolean, bet: number): GameBar {
  if (!v) return { hint: "Joining the table…" };
  const me = v.you === null ? null : v.seats[v.you];
  if (!me || !info.joined) return notSeatedBar();
  const open = canBet(v, me);
  const point = v.shared.point;
  const held = heldOf(me);
  const heldLine = held ? `Your line ${money(held.line)}${held.odds > 0 ? ` + ${money(held.odds)} odds` : ""}` : "";
  const table = point === null ? "Come out roll: 7 or 11 wins, 2, 3 or 12 loses, anything else sets the point" : `Point is ${point} · hit it before a 7`;
  const o = v.outcome;
  const status = roundStatus(v, info.now, me, {
    open: [table, heldLine, empty(ui.staged) ? "" : `Staged: ${stagedLine(ui.staged)}`].filter(Boolean).join(" · "),
    locked: `Your bets are in${held ? ` · ${heldLine}` : ""}${stagedLine(wagerOf(me)) ? ` · ${stagedLine(wagerOf(me))}` : ""}`,
    result: rolling || !o ? "Rolling…" : `${o.dice[0]} + ${o.dice[1]} = ${o.total}${point !== null ? ` · point ${point}` : ""}`,
  });
  const canPass = open && point === null && !held;
  const canOdds = open && point !== null && !!held && held.odds + ui.staged.odds + bet <= held.line * ODDS_CAP;
  const ready = !empty(ui.staged) || !!held;
  return {
    bet: true,
    betLocked: false,
    status,
    buttons: [
      { id: "pass", label: `Pass line ${money(bet)}`, disabled: !canPass },
      { id: "field", label: `Field ${money(bet)}`, disabled: !open },
      { id: "odds", label: `Odds ${money(bet)}`, disabled: !canOdds },
      { id: "roll", label: me.locked ? "Bets locked" : point === null ? "Come out roll" : "Roll", primary: true, disabled: !open || !ready },
      { id: "clear", label: "Clear", tone: "danger", disabled: empty(ui.staged) || !open },
    ],
    hint: `${crowdHint(v)} · Pass bets stay up until the point is made or a 7 rolls`,
  };
}

export function Controller() {
  const g = useGameController("craps");
  const fl = useRef(newFlow<CView>());
  const ui = useRef<Ui>({ staged: { pass: 0, field: 0, odds: 0 }, before: { point: null, held: null }, dice: [3, 4] });
  useEffect(() => {
    const f = fl.current;
    f.alive = true;
    return () => endFlow(f);
  }, []);

  const table = useSharedTable<CView>("craps", camera, (view, info) => {
    const f = fl.current;
    if (!view) {
      g.setBar(barFor(ui.current, null, info, false, g.bet()));
      return;
    }
    flowStep(f, view, info, {
      animMs: ROLL_MS,
      start(v, i) {
        const u = ui.current;
        g.clearMessage();
        const prev = i.prev;
        u.before = { point: prev ? prev.shared.point : v.shared.point, held: heldOf(prev && prev.you !== null ? prev.seats[prev.you] : null) };
        u.dice = v.outcome?.dice ?? u.dice;
        g.setView({ dice: u.dice, rolling: true } satisfies View);
      },
      involved: (seat) => seat.locked || !!ui.current.before.held,
      land(v, mine) {
        const u = ui.current;
        g.setView({ dice: u.dice, rolling: false } satisfies View);
        if (!mine || !v.outcome) return;
        const { total, dice } = v.outcome;
        const w = wagerOf(mine);
        const was = u.before.held ? u.before.held.line + u.before.held.odds : 0;
        const carry = heldOf(mine) ? heldOf(mine)!.line + heldOf(mine)!.odds : 0;
        const net = (mine.payout ?? 0) + carry - mine.stake - was;
        const pt = u.before.point;
        const notes: string[] = [];
        if (was > 0 || w.pass > 0) {
          if (pt === null) notes.push(total === 7 || total === 11 ? "Natural, pass line wins" : [2, 3, 12].includes(total) ? "Craps, pass line loses" : `Point is ${total}`);
          else notes.push(total === pt ? "Point made, pass line wins" : total === 7 ? "Seven out, pass line loses" : `No decision, point stays ${pt}`);
        }
        if (w.field > 0) notes.push([2, 3, 4, 9, 10, 11, 12].includes(total) ? "Field wins" : "Field loses");
        const text = `${dice[0]} + ${dice[1]} = ${total}.  ${notes.join(" · ")}${net !== 0 ? ` (${signed(net)})` : ""}`;
        g.message(net > 0 ? "win" : net < 0 ? "lose" : "info", text);
        if (net !== 0) g.toast(net > 0 ? "win" : "lose", signed(net));
        if (net >= Math.max(1, mine.stake + was) * 2) g.celebrate();
        g.refresh();
      },
      rest(v) {
        const u = ui.current;
        if (v.outcome) u.dice = v.outcome.dice;
        g.setView({ dice: u.dice, rolling: false } satisfies View);
      },
      next: () => g.refresh(),
    });
    g.update(barFor(ui.current, view, info, f.timer !== null, g.bet()));
  });

  const publish = () => {
    const v = table.view();
    g.update(barFor(ui.current, v, { joined: table.joined(), now: table.now(), fresh: false, prev: v }, fl.current.timer !== null, g.bet()));
  };

  function stage(kind: keyof Wager) {
    const amount = Math.floor(g.bet());
    if (amount < 1) return;
    ui.current.staged = { ...ui.current.staged, [kind]: ui.current.staged[kind] + amount };
    g.clearMessage();
    publish();
  }

  async function roll() {
    const w = ui.current.staged;
    const ok = await lockWager(g, table, w, w.pass + w.field + w.odds);
    if (ok) ui.current.staged = { pass: 0, field: 0, odds: 0 };
    publish();
  }

  useActionHandler((id) => {
    if (id === "join") void table.join();
    else if (id === "pass" || id === "field" || id === "odds") stage(id);
    else if (id === "clear") {
      ui.current.staged = { pass: 0, field: 0, odds: 0 };
      publish();
    } else if (id === "roll") void roll();
  });

  return null;
}

/* ------------------------------ Canvas side: 3D ------------------------------ */

/** Top of the felt inside the padded rails, in station-local metres. */
const FELT_Y = 0.877;
/** Dice edge in metres (the resting dice on the table model are 0.07 m; these are a touch bigger so the pips read from the rail). */
const DIE = 0.1;

/** The two dice tumbling and settling flat on the layout, in the open felt between the come box and the number boxes. */
export function Stage() {
  const view = useGameView<View>();
  const dice = view?.dice ?? [3, 4];
  const rolling = view?.rolling ?? false;
  return (
    <group position={[0, FELT_Y, 0.02]}>
      <Die3D value={dice[0]} rolling={rolling} seed={0.4} size={DIE} position={[-0.09, DIE / 2, 0.01]} body="#f4f0e4" pip="#1b1b22" hop={0.9} />
      <Die3D value={dice[1]} rolling={rolling} seed={2.1} size={DIE} position={[0.09, DIE / 2, -0.015]} body="#d02a3a" pip="#f4f0e4" onePip="#f4f0e4" hop={0.9} />
    </group>
  );
}
