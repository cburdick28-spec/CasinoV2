"use client";

import { useEffect, useRef } from "react";
import { Text } from "@react-three/drei";
import { CARD_H, CARD_W, Card3D } from "@/components/three/Card3D";
import type { Card } from "@/lib/types";
import { useActionHandler, useGameController } from "./useGameController";
import { FONT_URL } from "../stations/common";
import { dispatchAction, useGameView, type GameBar, type Vec3 } from "./bridge";

/** Sat at the cabinet, looking at the five cards on its screen. */
export const camera: { eye: Vec3; target: Vec3 } = { eye: [0, 1.6, 0.98], target: [0, 1.48, 0.15] };

const SUIT_SYMBOL: Record<string, string> = { S: "♠", H: "♥", D: "♦", C: "♣" };
const money = (n: number) => `$${n.toLocaleString()}`;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const NO_HOLDS = [false, false, false, false, false];

const PAYTABLE: { name: string; mult: string }[] = [
  { name: "Royal Flush", mult: "250x" },
  { name: "Straight Flush", mult: "50x" },
  { name: "Four of a Kind", mult: "25x" },
  { name: "Full House", mult: "9x" },
  { name: "Flush", mult: "6x" },
  { name: "Straight", mult: "4x" },
  { name: "Three of a Kind", mult: "3x" },
  { name: "Two Pair", mult: "2x" },
  { name: "Jacks or Better", mult: "1x" },
];
const PAYTABLE_LINE = PAYTABLE.map((p) => `${p.name} ${p.mult}`).join(" · ");

type Stage = "bet" | "held" | "result";
interface View {
  hand: (Card | null)[];
  holds: boolean[];
  stage: Stage;
}

/* ------------------------------ DOM side: logic ------------------------------ */

function barFor(stage: Stage, hand: Card[] | null, holds: boolean[]): GameBar {
  if (stage === "held" && hand) {
    return {
      bet: true,
      betLocked: true,
      status: "Hold the cards you want to keep, then Draw",
      buttons: [
        ...hand.map((c, i) => ({ id: `hold:${i}`, label: `${holds[i] ? "HELD " : "Hold "}${c.rank}${SUIT_SYMBOL[c.suit]}`, tone: holds[i] ? ("gold" as const) : undefined })),
        { id: "draw", label: "Draw", primary: true },
      ],
      hint: "Click a card in 3D or press 1-5 to hold it · E draws",
    };
  }
  return {
    bet: true,
    betLocked: false,
    buttons: [{ id: "deal", label: stage === "result" ? "Deal Again" : "Deal", primary: true }],
    hint: `Jacks or Better 9/6 · ${PAYTABLE_LINE}`,
  };
}

export function Controller() {
  const g = useGameController("videopoker");
  const hand = useRef<Card[] | null>(null);
  const holds = useRef<boolean[]>(NO_HOLDS);
  const stage = useRef<Stage>("bet");
  const roundBet = useRef(0);
  const alive = useRef(true);

  const publish = (hands?: (Card | null)[]) => {
    g.setView({ hand: hands ?? hand.current ?? Array(5).fill(null), holds: holds.current, stage: stage.current } satisfies View);
    g.update(barFor(stage.current, hand.current, holds.current));
  };

  // Not in the 2D page, but the server keeps a dealt hand until it is drawn: pick it up so the player is never stuck.
  useEffect(() => {
    alive.current = true;
    g.setBar(barFor("bet", null, NO_HOLDS));
    g.setView({ hand: Array(5).fill(null), holds: NO_HOLDS, stage: "bet" } satisfies View);
    void g.request<{ state?: { bet: number; hand: Card[] } }>("GET").then((res) => {
      if (!alive.current || !res.ok || !res.data.state) return;
      hand.current = res.data.state.hand;
      holds.current = NO_HOLDS;
      stage.current = "held";
      roundBet.current = res.data.state.bet;
      publish();
    });
    return () => {
      alive.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g]);

  async function deal() {
    if (!g.user()) {
      g.message("info", "Log in to place a bet");
      return;
    }
    const bet = g.bet();
    if (bet > g.balance()) {
      g.message("lose", "Not enough balance for that bet");
      return;
    }
    g.setBusy(true);
    g.clearMessage();
    // New deal: back to face-down cards while the request is out.
    hand.current = null;
    holds.current = NO_HOLDS;
    stage.current = "bet";
    publish();
    const res = await g.request<{ hand?: Card[]; error?: string }>("POST", { action: "deal", bet });
    if (!res.ok || !res.data.hand) {
      g.setBusy(false);
      const err = res.data.error || "Something went wrong";
      g.message("lose", err);
      g.toast("lose", err);
      return;
    }
    hand.current = res.data.hand;
    roundBet.current = bet;
    stage.current = "held";
    publish();
    g.refresh();
    await sleep(750); // cards land
    if (alive.current) g.setBusy(false);
  }

  function toggleHold(i: number) {
    if (stage.current !== "held" || !hand.current) return;
    holds.current = holds.current.map((v, idx) => (idx === i ? !v : v));
    publish();
  }

  async function draw() {
    if (stage.current !== "held") return;
    g.setBusy(true);
    const res = await g.request<{ hand?: Card[]; handName?: string; mult?: number; payout?: number; won?: boolean; error?: string }>("POST", {
      action: "draw",
      holds: holds.current,
    });
    if (!res.ok || !res.data.hand) {
      g.setBusy(false);
      const err = res.data.error || "Something went wrong";
      g.message("lose", err);
      g.toast("lose", err);
      return;
    }
    const { hand: final, handName = "", mult = 0, payout = 0, won } = res.data;
    const bet = roundBet.current;
    hand.current = final;
    stage.current = "result";
    publish();
    await sleep(900); // replacement cards fly in
    if (!alive.current) return;
    const net = payout - bet;
    if (won) {
      g.message("win", `${handName} — ${mult}x (+${money(net)})`);
      g.toast("win", `${handName}! +${money(net)}`);
      if (mult >= 9) g.celebrate();
    } else {
      g.message("lose", `${handName} — -${money(bet)}`);
      g.toast("lose", `${handName} — -${money(bet)}`);
    }
    g.setBusy(false);
    g.refresh();
  }

  useActionHandler((id) => {
    if (id === "deal") void deal();
    else if (id === "draw") void draw();
    else if (id.startsWith("hold:")) toggleHold(Number(id.slice(5)));
  });

  return null;
}

/* ------------------------------ Canvas side: 3D ------------------------------ */

/**
 * The screen housing in station-local space (see vpKit in stations/slots.tsx): centre (0, 1.62, 0.05), tipped back 0.2 rad,
 * with the glass panel's face 0.116 m out along its own z. The cards are drawn on that panel in its own frame, so they
 * tilt with it instead of floating in front.
 */
const SCREEN_POS: [number, number, number] = [0, 1.62, 0.05];
const SCREEN_TILT = -0.2;
const SCREEN_Z = 0.116;
/** Five cards fill the 0.78 m wide panel (the static cards on the model are 0.125 x 0.2 at a 0.145 pitch). */
const CARD_SCALE = 0.225;
const PITCH = 0.152;
const CARD_W_M = CARD_W * CARD_SCALE;
const CARD_H_M = CARD_H * CARD_SCALE;
/** Card centre on the panel: a little above the middle, clear of the paytable bars at the top (they start at 0.22) and leaving room for the HELD tags below. */
const CARD_CY = 0.03;
/** A held card pops this far off the glass, over a gold plate laid on it. */
const HELD_LIFT = 0.014;

/** The five-card hand on the cabinet screen. Click a card (or its HELD tag) to hold it. */
export function Stage() {
  const view = useGameView<View>();
  if (!view) return null;
  const cards = view.hand.length ? view.hand : Array<Card | null>(5).fill(null);
  const toggle = view.stage === "held";
  return (
    <group position={SCREEN_POS} rotation={[SCREEN_TILT, 0, 0]}>
      {cards.map((c, i) => {
        const x = (i - (cards.length - 1) / 2) * PITCH;
        const held = Boolean(view.holds[i]);
        return (
          <group
            key={`${i}-${c ? c.rank + c.suit : "x"}`}
            onClick={
              toggle
                ? (e) => {
                    e.stopPropagation();
                    dispatchAction(`hold:${i}`);
                  }
                : undefined
            }
            onPointerOver={toggle ? () => void (document.body.style.cursor = "pointer") : undefined}
            onPointerOut={toggle ? () => void (document.body.style.cursor = "auto") : undefined}
          >
            {held && (
              <mesh position={[x, CARD_CY, SCREEN_Z + 0.0015]}>
                <planeGeometry args={[CARD_W_M + 0.026, CARD_H_M + 0.026]} />
                <meshBasicMaterial color="#ffd54a" toneMapped={false} />
              </mesh>
            )}
            <group position={[x, CARD_CY - CARD_H_M / 2, SCREEN_Z + 0.003 + (held ? HELD_LIFT : 0)]} scale={CARD_SCALE}>
              <Card3D card={c} delay={i * 0.08} lean={0} />
            </group>
            {held && (
              <group position={[x, CARD_CY - CARD_H_M / 2 - 0.028, SCREEN_Z + 0.002]}>
                <mesh>
                  <planeGeometry args={[0.1, 0.03]} />
                  <meshBasicMaterial color="#ffe066" toneMapped={false} />
                </mesh>
                <Text font={FONT_URL} fontSize={0.02} color="#2a1f00" anchorX="center" anchorY="middle" position={[0, 0, 0.0008]}>
                  HELD
                </Text>
              </group>
            )}
          </group>
        );
      })}
    </group>
  );
}
