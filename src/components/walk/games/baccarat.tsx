"use client";

import { useEffect, useRef, useState } from "react";
import { CardSlot3D, TableCard3D } from "@/components/three/Card3D";
import type { Card } from "@/lib/types";
import { useActionHandler, useGameController } from "./useGameController";
import { useGameView, type GameBar, type Vec3 } from "./bridge";

/** Seated at the player edge of the oval table: the Player hand on the left, the Banker hand on the right. */
export const camera: { eye: Vec3; target: Vec3 } = { eye: [0, 1.45, 1.15], target: [0, 0.8, 0.2] };

type Side = "player" | "banker" | "tie";

interface RoundResult {
  player: Card[];
  banker: Card[];
  playerTotal: number;
  bankerTotal: number;
  winner: Side;
  payout: number;
  error?: string;
}

interface View {
  round: RoundResult | null;
  /** Bumps on every deal so the Stage remounts and replays the deal animation. */
  seq: number;
}

const SIDES: { id: Side; label: string }[] = [
  { id: "player", label: "Player (2:1)" },
  { id: "banker", label: "Banker (1.95:1)" },
  { id: "tie", label: "Tie (9:1)" },
];

/** Up to five cards deal in with a stagger of about 0.12s each; wait for the last to land. */
const ANIM_MS = 1200;

const money = (n: number) => `$${n.toLocaleString()}`;

function barFor(side: Side, round: RoundResult | null, shown: boolean): GameBar {
  return {
    bet: true,
    status: round && shown ? `Player ${round.playerTotal} · Banker ${round.bankerTotal}` : undefined,
    choices: [{ id: "side", label: "Bet on", items: SIDES.map((s) => ({ id: s.id, label: s.label, active: s.id === side })) }],
    buttons: [{ id: "deal", label: "Deal", primary: true }],
    hint: "Left/Right picks a side. Esc or W A S D to step away",
  };
}

/* ------------------------------ DOM side: logic ------------------------------ */

export function Controller() {
  const g = useGameController("baccarat");
  const [side, setSide] = useState<Side>("player");
  const sideRef = useRef<Side>("player");
  const seq = useRef(0);
  const last = useRef<RoundResult | null>(null);
  const timers = useRef<number[]>([]);

  useEffect(
    () => () => {
      timers.current.forEach((t) => clearTimeout(t));
    },
    []
  );

  useEffect(() => {
    g.update(barFor(side, last.current, true));
  }, [g, side]);

  useActionHandler(async (id) => {
    if (id.startsWith("side:")) {
      const s = id.slice(5) as Side;
      if (!SIDES.some((x) => x.id === s)) return;
      sideRef.current = s;
      setSide(s);
      return;
    }
    if (id !== "deal") return;
    if (!g.user()) {
      g.message("info", "Log in to place a bet");
      return;
    }
    const bet = Math.floor(g.bet());
    if (bet < 1 || bet > g.balance()) {
      g.message("lose", "Not enough balance for that bet");
      return;
    }
    const pick = sideRef.current;
    g.setBusy(true);
    g.clearMessage();
    const res = await g.request<RoundResult>("POST", { bet, side: pick });
    if (!res.ok || !Array.isArray(res.data.player)) {
      g.setBusy(false);
      const err = res.data.error || "Something went wrong";
      g.message("lose", err);
      g.toast("lose", err);
      return;
    }
    const data = res.data;
    seq.current += 1;
    last.current = data;
    g.setView({ round: data, seq: seq.current } satisfies View);
    g.update(barFor(pick, data, false));
    await new Promise<void>((resolve) => {
      timers.current.push(window.setTimeout(resolve, ANIM_MS));
    });
    g.update(barFor(pick, data, true));

    const net = data.payout - bet;
    const head = `${data.winner.toUpperCase()} wins`;
    g.message(net > 0 ? "win" : net === 0 ? "info" : "lose", `${head} — ${net > 0 ? `+${money(net)}` : net === 0 ? "Push" : `-${money(bet)}`}`);
    g.toast(net > 0 ? "win" : net === 0 ? "info" : "lose", `${head} — ${net >= 0 ? "+" : ""}$${net.toLocaleString()}`);
    if (net >= bet * 4) g.celebrate();
    g.setBusy(false);
    g.refresh();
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
