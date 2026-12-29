"use client";

import { useEffect, useRef } from "react";
import { CardSlot3D, TableCard3D } from "@/components/three/Card3D";
import type { Card } from "@/lib/types";
import { useActionHandler, useGameController } from "./useGameController";
import { useGameView, type GameBar, type Vec3 } from "./bridge";
import { canBet, crowdHint, endFlow, flowStep, lockLabel, lockWager, money, netOf, newFlow, notSeatedBar, roundStatus, signed, useSharedTable, type SharedSeat, type SharedView, type SyncInfo } from "./useSharedTable";

/** Seated at the player edge of the oval table: the Player hand on the left, the Banker hand on the right. */
export const camera: { eye: Vec3; target: Vec3 } = { eye: [0, 1.45, 1.15], target: [0, 0.8, 0.2] };

type Side = "player" | "banker" | "tie";

interface RoundResult {
  player: Card[];
  banker: Card[];
  playerTotal: number;
  bankerTotal: number;
  winner: Side;
}
interface BView extends SharedView {
  outcome: RoundResult | null;
}
interface View {
  round: RoundResult | null;
  /** Bumps on every deal so the Stage remounts and replays the deal animation. */
  seq: number;
}
type Bets = Partial<Record<Side, number>>;
interface Ui {
  bets: Bets;
  side: Side;
  /** The round whose cards are lying on the table right now. */
  shown: number | null;
  seq: number;
}

const SIDES: { id: Side; label: string }[] = [
  { id: "player", label: "Player (2:1)" },
  { id: "banker", label: "Banker (1.95:1)" },
  { id: "tie", label: "Tie (9:1)" },
];

/** Up to five cards deal in with a stagger of about 0.12s each; wait for the last to land. */
const ANIM_MS = 1500;

const betsOf = (s: SharedSeat | null | undefined): Bets => (s?.wager as { bets: Bets } | null)?.bets ?? {};
const totalOf = (b: Bets) => (b.player ?? 0) + (b.banker ?? 0) + (b.tie ?? 0);
const betsLine = (b: Bets) =>
  SIDES.filter((s) => b[s.id])
    .map((s) => `${s.id[0].toUpperCase()}${s.id.slice(1)} ${money(b[s.id] as number)}`)
    .join(" · ");

function barFor(ui: Ui, v: BView | null, info: SyncInfo<BView>, dealing: boolean): GameBar {
  if (!v) return { hint: "Joining the table…" };
  const me = v.you === null ? null : v.seats[v.you];
  if (!me || !info.joined) return notSeatedBar();
  const open = canBet(v, me);
  const shown = me.locked ? betsOf(me) : ui.bets;
  const o = v.outcome;
  const status = roundStatus(v, info.now, me, {
    open: totalOf(ui.bets) ? `Staged: ${betsLine(ui.bets)}` : "Pick a side, place your chips, then deal",
    locked: `Your bets: ${betsLine(betsOf(me))}`,
    result: dealing || !o ? "Dealing…" : `Player ${o.playerTotal} · Banker ${o.bankerTotal}${me.locked ? ` · you ${signed(netOf(me))}` : ""}`,
  });
  return {
    bet: true,
    betLocked: false,
    status,
    choices: [{ id: "side", label: "Bet on", items: SIDES.map((s) => ({ id: s.id, label: `${s.label}${shown[s.id] ? ` · ${money(shown[s.id] as number)}` : ""}`, active: s.id === ui.side })) }],
    buttons: [
      { id: "place", label: "Place bet", disabled: !open },
      { id: "deal", label: me.locked ? "Bets locked" : lockLabel(v, "Deal"), primary: true, disabled: totalOf(ui.bets) === 0 || !open },
      { id: "clear", label: "Clear", tone: "danger", disabled: totalOf(ui.bets) === 0 || !open },
    ],
    hint: crowdHint(v),
  };
}

/* ------------------------------ DOM side: logic ------------------------------ */

export function Controller() {
  const g = useGameController("baccarat");
  const fl = useRef(newFlow<BView>());
  const ui = useRef<Ui>({ bets: {}, side: "player", shown: null, seq: 0 });
  useEffect(() => {
    const f = fl.current;
    f.alive = true;
    return () => endFlow(f);
  }, []);

  const deal = (v: BView) => {
    const u = ui.current;
    u.seq += 1;
    u.shown = v.round;
    g.setView({ round: v.outcome, seq: u.seq } satisfies View);
  };

  const table = useSharedTable<BView>("baccarat", camera, (view, info) => {
    const f = fl.current;
    if (!view) {
      g.setBar(barFor(ui.current, null, info, false));
      return;
    }
    flowStep(f, view, info, {
      animMs: ANIM_MS,
      start(v) {
        g.clearMessage();
        deal(v);
      },
      land(v, mine) {
        if (!mine || !v.outcome) return;
        const net = netOf(mine);
        const head = `${v.outcome.winner.toUpperCase()} wins`;
        g.message(net > 0 ? "win" : net === 0 ? "info" : "lose", `${head} — ${net === 0 ? "Push" : signed(net)}`);
        g.toast(net > 0 ? "win" : net === 0 ? "info" : "lose", `${head} — ${signed(net)}`);
        if (net >= mine.stake * 4) g.celebrate();
        g.refresh();
      },
      rest(v) {
        const u = ui.current;
        if (v.phase === "result" && v.outcome) {
          if (u.shown !== v.round) deal(v); // joined mid-result: lay the cards out as they stand
        } else if (u.shown !== null) {
          u.shown = null;
          g.setView({ round: null, seq: u.seq } satisfies View);
        }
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
    u.bets = { ...u.bets, [u.side]: (u.bets[u.side] ?? 0) + amount };
    g.clearMessage();
    publish();
  }

  async function lockIn() {
    const bets = ui.current.bets;
    if (totalOf(bets) === 0) return;
    const ok = await lockWager(g, table, { bets }, totalOf(bets));
    if (ok) ui.current.bets = {};
    publish();
  }

  useActionHandler((id) => {
    if (id === "join") {
      void table.join();
    } else if (id.startsWith("side:")) {
      const s = id.slice(5) as Side;
      if (!SIDES.some((x) => x.id === s)) return;
      if (s === ui.current.side) place();
      else {
        ui.current.side = s;
        publish();
      }
    } else if (id === "place") place();
    else if (id === "clear") {
      ui.current.bets = {};
      publish();
    } else if (id === "deal") void lockIn();
  });

  return null;
}

/* ------------------------------ Canvas side: 3D ------------------------------ */

/** Top of the felt on the station's oval table, in station-local metres. */
const FELT_Y = 0.877;
const CARD_Y = FELT_Y + 0.002;
const SLOT_Y = FELT_Y + 0.0012;
/** The hands sit just in front of the shoe, on the dealer's side of the bet boxes painted at z 0.17 and nearer. */
const HAND_Z = 0.0;
const HAND_X = 0.36;
const STEP = 0.19;

/** One side's hand: two cards side by side and, as at a real Punto Banco table, a third card turned sideways on the outer edge. */
function Hand({ cards, side, delay }: { cards: Card[]; side: -1 | 1; delay: number }) {
  const cx = side * HAND_X;
  return (
    <>
      <CardSlot3D x={cx - STEP / 2} y={SLOT_Y} z={HAND_Z} />
      <CardSlot3D x={cx + STEP / 2} y={SLOT_Y} z={HAND_Z} />
      {cards.map((c, i) =>
        i < 2 ? (
          <TableCard3D key={i} card={c} x={cx + (i - 0.5) * STEP} y={CARD_Y} z={HAND_Z} delay={delay + i * 0.24} />
        ) : (
          <TableCard3D key={i} card={c} x={cx + side * (STEP / 2 + 0.0865 + 0.121 + 0.012)} y={CARD_Y} z={HAND_Z} yaw={Math.PI / 2} delay={delay + i * 0.24} />
        ),
      )}
    </>
  );
}

/** Player on the left, Banker on the right, lying on the station's felt between the shoe and the bet boxes. */
export function Stage() {
  const view = useGameView<View>();
  const round = view?.round;
  if (!round) return null;
  return (
    <group key={view.seq}>
      <Hand cards={round.player} side={-1} delay={0} />
      <Hand cards={round.banker} side={1} delay={0.12} />
    </group>
  );
}
