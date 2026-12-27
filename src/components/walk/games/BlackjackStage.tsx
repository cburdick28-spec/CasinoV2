"use client";

import { useRef } from "react";
import { Billboard, Text } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import type { Mesh } from "three";
import { Card3D } from "@/components/three/Card3D";
import type { Card } from "@/lib/types";
import type { SeatView, TableView } from "@/lib/games/bjTable";
import { FONT_URL } from "../stations/common";
import { SEAT_COUNT, TABLE_CENTER_Z, seatAngle } from "./bjSeats";
import { useGameView } from "./bridge";

/** What the Controller publishes for the Stage to draw. */
export interface BjView {
  table: TableView;
  /** Bumps when a new round is dealt (also baked into every card key). */
  seq: number;
  /** Seat the viewer sits in, for highlighting their own hand. */
  mine: number | null;
}

const FELT_Y = 0.875;
/** Cards are 0.64 x 0.9 units; this makes them about 17 x 24 cm on a table with a 1.2 m half-width. */
const CARD_SCALE = 0.27;
const HAND_RADIUS = 0.53;
const CHIP_RADIUS = 0.74;
const LABEL_RADIUS = 0.86;

const COLORS = { win: "#4ade80", bj: "#ffd54a", push: "#cbd5e1", lose: "#fb7185", gold: "#ffd54a", text: "#ffffff" };

const money = (n: number) => `$${Math.round(n).toLocaleString()}`;

/** A card lying flat on the felt, scaled to table size. */
function TableCard({ card, x, y, z, yaw, delay }: { card: Card | null; x: number; y: number; z: number; yaw: number; delay: number }) {
  return (
    <group position={[x, y, z]} scale={CARD_SCALE}>
      <Card3D card={card} flat tilt={0} rotationY={yaw} delay={delay} />
    </group>
  );
}

function ChipStack({ bet, x, z }: { bet: number; x: number; z: number }) {
  const n = Math.min(9, Math.max(1, Math.ceil(Math.log10(bet + 1) * 2)));
  const color = bet >= 1000 ? "#22222c" : bet >= 100 ? "#2f8fd8" : bet >= 25 ? "#3fa66b" : "#c1273a";
  return (
    <group position={[x, FELT_Y, z]}>
      {Array.from({ length: n }, (_, i) => (
        <mesh key={i} position={[0, 0.006 + i * 0.0125, 0]}>
          <cylinderGeometry args={[0.042, 0.042, 0.011, 24]} />
          <meshStandardMaterial color={i % 2 ? "#f4efe2" : color} roughness={0.4} metalness={0.1} />
        </mesh>
      ))}
    </group>
  );
}

/** A pulsing gold ring on the betting circle of the player whose turn it is. */
function TurnRing({ x, z }: { x: number; z: number }) {
  const ref = useRef<Mesh>(null);
  useFrame(({ clock }) => {
    if (ref.current) ref.current.scale.setScalar(1 + Math.sin(clock.getElapsedTime() * 5) * 0.08);
  });
  return (
    <mesh ref={ref} position={[x, FELT_Y + 0.006, z]} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[0.115, 0.145, 40]} />
      <meshBasicMaterial color={COLORS.gold} transparent opacity={0.95} />
    </mesh>
  );
}

function Label({ x, z, y = 0.1, lines }: { x: number; z: number; y?: number; lines: { text: string; color: string; size: number }[] }) {
  return (
    <Billboard position={[x, FELT_Y + y, z]}>
      {lines.map((l, i) => (
        <Text
          key={i}
          font={FONT_URL}
          fontSize={l.size}
          color={l.color}
          anchorX="center"
          anchorY="middle"
          position={[0, -i * 0.085, 0]}
          outlineWidth={l.size * 0.09}
          outlineColor="#06140d"
        >
          {l.text}
        </Text>
      ))}
    </Billboard>
  );
}

function resultLine(s: SeatView): { text: string; color: string } | null {
  if (s.result === "bj") return { text: `BLACKJACK +${money(s.payout - s.bet)}`, color: COLORS.bj };
  if (s.result === "win") return { text: `WIN +${money(s.payout - s.bet)}`, color: COLORS.win };
  if (s.result === "push") return { text: "PUSH", color: COLORS.push };
  if (s.result === "lose") return { text: s.status === "bust" ? "BUST" : "LOSE", color: COLORS.lose };
  return null;
}

function Seat({ i, s, round, turn, mine }: { i: number; s: SeatView; round: number; turn: number; mine: boolean }) {
  const a = seatAngle(i);
  const sin = Math.sin(a);
  const cos = Math.cos(a);
  const inHand = s.cards.length > 0;
  // Cards cascade towards the dealer so neighbouring hands stay apart; each one is turned to face its player.
  const hx = (j: number) => sin * HAND_RADIUS - sin * 0.035 * j + cos * 0.065 * j;
  const hz = (j: number) => cos * HAND_RADIUS - cos * 0.035 * j - sin * 0.065 * j;
  const total = s.cards.length ? s.value : null;
  const live = s.status === "playing" || s.status === "stand";
  const res = resultLine(s);
  const who = s.name.length > 10 ? `${s.name.slice(0, 9)}.` : s.name;
  const lines: { text: string; color: string; size: number }[] = [
    { text: s.bet > 0 ? `${who}  ${money(s.bet)}` : who, color: mine ? COLORS.gold : "#e8f1ec", size: 0.042 },
  ];
  if (res) lines.push({ text: res.text, color: res.color, size: 0.058 });
  else if (inHand) lines.push({ text: s.status === "bj" ? "BLACKJACK" : s.status === "bust" ? `BUST ${total}` : `${total}${s.doubled ? " x2" : ""}`, color: s.status === "bust" ? COLORS.lose : live ? COLORS.text : "#cfd8d3", size: 0.066 });
  else if (s.status === "ready") lines.push({ text: "ready", color: "#9ee6b8", size: 0.046 });
  else if (s.leaving) lines.push({ text: "leaving", color: "#cfd8d3", size: 0.046 });

  return (
    <group>
      {s.bet > 0 && <ChipStack bet={s.bet} x={sin * CHIP_RADIUS} z={cos * CHIP_RADIUS} />}
      {s.cards.map((c, j) => (
        <TableCard key={`${round}-${i}-${j}`} card={c} x={hx(j)} y={FELT_Y + 0.004 + j * 0.0045} z={hz(j)} yaw={a} delay={0.15 * i + 0.12 * j} />
      ))}
      {turn === i && <TurnRing x={sin * CHIP_RADIUS} z={cos * CHIP_RADIUS} />}
      <Label x={sin * LABEL_RADIUS} z={cos * LABEL_RADIUS} y={0.1} lines={lines} />
    </group>
  );
}

function Dealer({ cards, value, round, phase }: { cards: (Card | null)[]; value: number | null; round: number; phase: TableView["phase"] }) {
  const spacing = cards.length > 2 ? 0.115 : 0.18;
  const text = value === null ? null : value > 21 ? `BUST ${value}` : phase === "playing" ? `showing ${value}` : `${value}`;
  return (
    <group>
      {cards.map((c, j) => (
        <TableCard key={`${round}-d-${j}`} card={c} x={(j - (cards.length - 1) / 2) * spacing} y={FELT_Y + 0.004 + j * 0.0045} z={0.235} yaw={0} delay={0.15 * 5 + 0.12 * j} />
      ))}
      {cards.length > 0 && text && <Label x={0} z={0.0} y={0.3} lines={[{ text: "DEALER", color: "#cfd8d3", size: 0.045 }, { text, color: value! > 21 ? COLORS.lose : COLORS.text, size: 0.066 }]} />}
    </group>
  );
}

/** The live shared table, in the station's local space: everyone's cards, bets and the dealer. */
export default function BlackjackStage() {
  const view = useGameView<BjView>();
  if (!view) return null;
  const { table: t, mine } = view;
  return (
    <group position={[0, 0, TABLE_CENTER_Z]}>
      <Dealer cards={t.dealer} value={t.dealerValue} round={t.round} phase={t.phase} />
      {Array.from({ length: SEAT_COUNT }, (_, i) => {
        const s = t.seats[i];
        return s ? <Seat key={i} i={i} s={s} round={t.round} turn={t.turn} mine={mine === i} /> : null;
      })}
    </group>
  );
}
