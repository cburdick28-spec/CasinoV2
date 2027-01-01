"use client";

import { useRef } from "react";
import { Billboard, Text } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import type { Mesh, MeshBasicMaterial } from "three";
import { CARD_H, CARD_W, TableCard3D } from "@/components/three/Card3D";
import type { Card, Rank } from "@/lib/types";
import { SPACES, type Space, type TSeatView, type TripoleyView } from "@/lib/games/tripoleyTable";
import { C, KitMeshes, chipStack, kitCache } from "../stations/kit";
import { FONT_URL, Halo } from "../stations/common";
import { CELL_TOP, FELT_TOP, MAT, PLAYED, POT_TOP, RING_ORDER, SPARE, Y, spacePos } from "../stations/multiplayer";
import { useGameView, type Vec3 } from "./bridge";
import { money, signed } from "./useSharedTable";
import { seatAngle } from "./tableSeats";

/**
 * Everything the player sees on the Tripoley table: the chips on the nine painted spaces, each seat's cards / bet / name plate,
 * the Michigan lanes and the spare hand. It lies on the felt of the station model in stations/multiplayer.tsx (station-local
 * metres, players on the +z side) and draws straight from the published view: it holds no game state of its own.
 */

/** Seated at the player edge of the big oval: your own cards and bet in front, the mat in the middle, the played cards behind it. */
export const camera: { eye: Vec3; target: Vec3 } = { eye: [0, 1.62, 1.62], target: [0, 0.98, -0.02] };

interface View {
  table: TripoleyView | null;
}

const COLORS = { win: "#4ade80", gold: "#ffd54a", text: "#ffffff", dim: "#aeb8b2", fold: "#7c8780", allin: "#ff9f43", bad: "#ff8a80" };
const CARD_Y = FELT_TOP + 0.002;

const RANK_IDX: Record<Rank, number> = { "2": 0, "3": 1, "4": 2, "5": 3, "6": 4, "7": 5, "8": 6, "9": 7, "10": 8, J: 9, Q: 10, K: 11, A: 12 };
const cardKey = (c: Card) => `${c.rank}${c.suit}`;

const short = (name: string) => (name.length > 10 ? `${name.slice(0, 9)}.` : name);

/* ------------------------------ chips ------------------------------ */

const TIER = [C.red, C.green, C.blue, C.dark];
const tierOf = (amount: number) => (amount >= 1000 ? 3 : amount >= 200 ? 2 : amount >= 50 ? 1 : 0);
const pileCount = (amount: number, max: number) => Math.max(1, Math.min(max, 1 + Math.round(Math.sqrt(amount / 5) * 0.8)));
/** A column of chips sized from its dollars: the colour steps up with the amount, the height grows more slowly. */
const pileKit = (amount: number, r: number, max: number) => {
  const n = pileCount(amount, max);
  const tier = tierOf(amount);
  return { n, built: kitCache(`tpile-${tier}-${n}-${r}`, (k) => chipStack(k, 0, 0, 0, Array.from({ length: n }, (_, i) => (tier === 3 && i === n - 1 ? C.gold : TIER[tier])), r)) };
};
const pileHeight = (amount: number, max: number) => pileCount(amount, max) * 0.0145 + 0.006;

function ChipPile({ amount, x, y, z, r = 0.04, max = 9 }: { amount: number; x: number; y: number; z: number; r?: number; max?: number }) {
  if (amount <= 0) return null;
  return <KitMeshes built={pileKit(amount, r, max).built} position={[x, y, z]} />;
}

/* ------------------------------ small pieces ------------------------------ */

/** A camera-facing text block: the first line is the top one and the last line sits at `y` (so a block never dips into the felt). */
function Plate({ x, y, z, lines, gap = 0.085 }: { x: number; y: number; z: number; lines: { text: string; color: string; size: number }[]; gap?: number }) {
  return (
    <Billboard position={[x, y, z]}>
      {lines.map((l, i) => (
        <Text key={i} font={FONT_URL} fontSize={l.size} color={l.color} anchorX="center" anchorY="middle" position={[0, (lines.length - 1 - i) * gap, 0]} outlineWidth={l.size * 0.1} outlineColor="#06140d">
          {l.text}
        </Text>
      ))}
    </Billboard>
  );
}

/** A flat ring on the felt that pulses. */
function PulseRing({ x, y, z, r0, r1, color, speed = 5 }: { x: number; y: number; z: number; r0: number; r1: number; color: string; speed?: number }) {
  const ref = useRef<Mesh>(null);
  useFrame(({ clock }) => {
    if (ref.current) ref.current.scale.setScalar(1 + Math.sin(clock.getElapsedTime() * speed) * 0.08);
  });
  return (
    <mesh ref={ref} position={[x, y, z]} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[r0, r1, 40]} />
      <meshBasicMaterial color={color} transparent opacity={0.95} depthWrite={false} />
    </mesh>
  );
}

/** A flat translucent plane that breathes, used for the highlighted ring space, the run lane and the newest card. */
function Glow({ x, y, z, w, d, color, lo = 0.25, hi = 0.6 }: { x: number; y: number; z: number; w: number; d: number; color: string; lo?: number; hi?: number }) {
  const mat = useRef<MeshBasicMaterial>(null);
  useFrame(({ clock }) => {
    if (mat.current) mat.current.opacity = lo + (hi - lo) * (0.5 + 0.5 * Math.sin(clock.getElapsedTime() * 4.5));
  });
  return (
    <mesh position={[x, y, z]} rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[w, d]} />
      <meshBasicMaterial ref={mat} color={color} transparent opacity={hi} depthWrite={false} />
    </mesh>
  );
}

/* ------------------------------ the board ------------------------------ */

/** The screen-angle of a ring space (clockwise from the far side), same as the mat painting. */
const alpha = (s: Space) => ((22.5 + 45 * RING_ORDER.indexOf(s)) * Math.PI) / 180;

/** A lit wedge over one painted space (a pay card took it this deal). */
function SpaceGlow({ space }: { space: Space }) {
  const mat = useRef<MeshBasicMaterial>(null);
  useFrame(({ clock }) => {
    if (mat.current) mat.current.opacity = 0.3 + 0.3 * (0.5 + 0.5 * Math.sin(clock.getElapsedTime() * 4.5));
  });
  if (space === "pot") return null;
  const a = alpha(space);
  const t0 = Math.PI / 2 - a - Math.PI / 8 + 0.02;
  return (
    <mesh position={[MAT.x, CELL_TOP + 0.0012, MAT.z]} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[MAT.rIn + 0.005, MAT.rOut - 0.005, 16, 1, t0, Math.PI / 4 - 0.04]} />
      <meshBasicMaterial ref={mat} color={COLORS.gold} transparent opacity={0.5} depthWrite={false} />
    </mesh>
  );
}

function Board({ t }: { t: TripoleyView }) {
  const payShown = t.phase === "pick" || t.phase === "bet";
  const paid = new Map<Space, TripoleyView["pays"]>();
  for (const p of t.pays) paid.set(p.space, [...(paid.get(p.space) ?? []), p]);
  return (
    <group>
      {SPACES.map((sp) => {
        const amount = t.board[sp] ?? 0;
        const isPot = sp === "pot";
        const p = spacePos(sp);
        const base = isPot ? POT_TOP : CELL_TOP;
        const max = isPot ? 12 : 9;
        const top = base + (amount > 0 ? pileHeight(amount, max) : 0);
        return (
          <group key={sp}>
            <ChipPile amount={amount} x={p.x} y={base} z={p.z} r={isPot ? 0.07 : 0.04} max={max} />
            {amount > 0 && (
              <Plate
                x={p.x}
                y={top + (isPot ? 0.07 : 0.045)}
                z={p.z}
                lines={[{ text: isPot ? `POT ${money(amount)}` : money(amount), color: isPot ? COLORS.gold : COLORS.text, size: isPot ? 0.065 : 0.045 }]}
              />
            )}
          </group>
        );
      })}
      {payShown &&
        [...paid.entries()].map(([sp, pays]) => {
          const p = spacePos(sp, MAT.rOut + 0.07);
          return (
            <group key={`paid-${sp}`}>
              <SpaceGlow space={sp} />
              <Plate
                x={p.x}
                y={CELL_TOP + 0.07}
                z={p.z}
                lines={pays.map((pl) => ({ text: `${short(t.seats[pl.seat]?.name ?? "?")} ${signed(pl.amount)}`, color: COLORS.win, size: 0.04 }))}
                gap={0.05}
              />
            </group>
          );
        })}
    </group>
  );
}

/* ------------------------------ Michigan lanes and the spare ------------------------------ */

const LANE_D = 0.118;

function Michigan({ t }: { t: TripoleyView }) {
  const last = t.lastPlay?.card ?? null;
  const w = CARD_W * PLAYED.scale;
  const h = CARD_H * PLAYED.scale;
  return (
    <group>
      {t.run.suit && t.phase === "michigan" && <Glow x={-0.045} y={Y + 0.0048} z={PLAYED.rows[t.run.suit]} w={1.3} d={LANE_D} color={COLORS.gold} lo={0.12} hi={0.3} />}
      {t.played.map((c) => {
        const x = PLAYED.x0 + RANK_IDX[c.rank] * PLAYED.step;
        const z = PLAYED.rows[c.suit];
        const isLast = !!last && cardKey(last) === cardKey(c) && t.phase === "michigan";
        return (
          <group key={cardKey(c)}>
            {isLast && <Glow x={x} y={PLAYED.y - 0.0008} z={z} w={w * 1.22} d={h * 1.14} color={COLORS.gold} lo={0.55} hi={1} />}
            <TableCard3D card={c} x={x} y={PLAYED.y} z={z} scale={PLAYED.scale} delay={0} />
          </group>
        );
      })}
    </group>
  );
}

function Spare({ t }: { t: TripoleyView }) {
  if (t.phase === "wait") return null;
  if (t.spare) {
    const n = t.spare.length;
    const step = Math.min(0.034, 0.3 / Math.max(1, n - 1));
    return (
      <group>
        {t.spare.map((c, j) => (
          <TableCard3D key={cardKey(c)} card={c} x={SPARE.x + (j - (n - 1) / 2) * step} y={CARD_Y + j * 0.0012} z={SPARE.z} scale={0.1} delay={0.05 * j} />
        ))}
      </group>
    );
  }
  // the spare hand nobody has seen: whatever is neither in a hand nor played
  const inHands = t.seats.reduce((sum, s) => sum + (s && s.inDeal ? s.cardsLeft : 0), 0);
  const n = Math.max(0, Math.min(14, 52 - inHands - t.played.length));
  return (
    <group>
      {Array.from({ length: n }, (_, j) => (
        <TableCard3D key={`spare${j}`} card={null} x={SPARE.x + Math.sin(j * 2.3) * 0.006} y={CARD_Y + j * 0.0013} z={SPARE.z + Math.cos(j * 1.7) * 0.005} yaw={0.12 + Math.sin(j * 1.3) * 0.05} scale={0.1} delay={0.04 * j} />
      ))}
    </group>
  );
}

/* ------------------------------ seats ------------------------------ */

const BET_R = 0.7;
const BUTTON_R = 0.82;
const FIVE_R = 0.88;
const FAN_R = 1.06;
const PLATE_R = 1.18;

/** The line under a player's name: what they just did, or how the deal went for them. */
function statusOf(t: TripoleyView, s: TSeatView, i: number): { text: string; color: string } | null {
  const win = t.pokerWinners.find((w) => w.seat === i);
  if (t.phase === "showdown" && win) return { text: `WINS ${money(win.amount)}${win.hand ? ` \u00B7 ${win.hand}` : ""}`, color: COLORS.win };
  if (t.phase === "showdown" && s.handName) return { text: s.handName, color: COLORS.dim };
  if (t.phase === "result" && s.inDeal) {
    if (t.outcome?.kind === "out" && t.outcome.seat === i) return { text: `WENT OUT ${s.net !== null ? signed(s.net) : ""}`.trim(), color: COLORS.win };
    if (s.net !== null && s.net !== 0) return { text: signed(s.net), color: s.net > 0 ? COLORS.win : COLORS.bad };
  }
  if (!s.inDeal) return t.phase === "wait" ? null : { text: "sitting out", color: COLORS.fold };
  if (s.folded) return { text: "folded", color: COLORS.fold };
  if (s.turn) return { text: t.phase === "swap" ? "swap or keep?" : t.phase === "michigan" ? "to lead" : "to act", color: COLORS.gold };
  if (s.last && (t.phase === "bet" || t.phase === "showdown")) return { text: s.last, color: COLORS.dim };
  if (t.phase === "pick") return { text: s.ready ? "ready" : "choosing\u2026", color: s.ready ? COLORS.win : COLORS.dim };
  return null;
}

function Seat({ i, s, t }: { i: number; s: TSeatView; t: TripoleyView }) {
  const a = seatAngle(i);
  const sin = Math.sin(a);
  const cos = Math.cos(a);
  const mine = t.you === i;
  const at = (R: number, off = 0) => ({ x: sin * R + cos * off, z: cos * R - sin * off });

  // the five chosen for poker lie in a row towards the middle; the rest of the hand fans out in front of the player
  const fiveShown = s.inDeal && !s.folded && s.five.length > 0 && (t.phase === "pick" || t.phase === "bet" || t.phase === "showdown");
  let fan: (Card | null)[] = s.inDeal ? s.hand : [];
  if (fiveShown) {
    // your own hand holds real cards (take the five out by name); everybody else's is face-down placeholders (take five off the count)
    const taken = new Set(s.five.filter((c): c is Card => !!c).map(cardKey));
    fan = fan.some((c) => !!c) ? fan.filter((c) => !c || !taken.has(cardKey(c))) : fan.slice(0, Math.max(0, fan.length - s.five.length));
  }

  const fanScale = mine ? 0.13 : 0.1;
  const fanStep = Math.min(mine ? 0.05 : 0.04, (mine ? 0.4 : 0.34) / Math.max(1, fan.length - 1));
  const fiveScale = 0.095;
  const bet = at(BET_R);
  const plate = at(PLATE_R);
  const btn = { x: Math.sin(a + 0.17) * BUTTON_R, z: Math.cos(a + 0.17) * BUTTON_R };
  const win = t.phase === "showdown" && t.pokerWinners.some((w) => w.seat === i);
  const out = t.phase === "result" && t.outcome?.kind === "out" && t.outcome.seat === i;
  const status = statusOf(t, s, i);
  const head = [
    { text: short(s.name), color: mine ? COLORS.gold : "#e8f1ec", size: 0.046 },
    // a bot's endless stack means nothing: show the cards it holds instead
    { text: s.bot ? `bot \u00B7 ${s.cardsLeft} cards` : money(s.stack), color: COLORS.dim, size: 0.04 },
  ];
  const lines = status ? [...head, { text: status.text, color: status.color, size: 0.038 }] : head;
  const five = at(FIVE_R);

  return (
    <group>
      {s.inDeal &&
        fan.map((c, j) => {
          const mid = (fan.length - 1) / 2;
          const p = at(FAN_R, (j - mid) * fanStep);
          return <TableCard3D key={c ? `f${cardKey(c)}` : `d${j}`} card={c} x={p.x} y={CARD_Y + j * 0.0012} z={p.z} yaw={a - (j - mid) * 0.03} scale={fanScale} delay={0.1 * i + 0.05 * j} />;
        })}
      {fiveShown &&
        s.five.map((c, j) => {
          const p = at(FIVE_R, (j - 2) * 0.064);
          return <TableCard3D key={c ? `v${cardKey(c)}` : `w${j}`} card={c} x={p.x} y={CARD_Y + j * 0.0008} z={p.z} yaw={a} scale={fiveScale} delay={0.06 * j} />;
        })}
      {s.bet > 0 && t.phase !== "result" && (
        <group>
          <ChipPile amount={s.bet} x={bet.x} y={FELT_TOP} z={bet.z} r={0.04} max={8} />
          <Plate x={bet.x} y={FELT_TOP + pileHeight(s.bet, 8) + 0.045} z={bet.z} lines={[{ text: money(s.bet), color: COLORS.gold, size: 0.042 }]} />
        </group>
      )}
      {s.turn && <PulseRing x={bet.x} y={FELT_TOP + 0.006} z={bet.z} r0={0.085} r1={0.105} color={COLORS.gold} />}
      {(win || out) && (
        <>
          <PulseRing x={five.x} y={FELT_TOP + 0.005} z={five.z} r0={0.2} r1={0.215} color={COLORS.win} speed={3} />
          <Halo position={[five.x, FELT_TOP + 0.12, five.z]} size={0.9} color="#4ade80" opacity={0.4} />
        </>
      )}
      {s.dealer && (
        <group position={[btn.x, FELT_TOP + 0.005, btn.z]}>
          <mesh>
            <cylinderGeometry args={[0.032, 0.032, 0.008, 24]} />
            <meshStandardMaterial color="#f7f3e6" roughness={0.35} />
          </mesh>
          <Text font={FONT_URL} fontSize={0.034} color="#3b1d4f" anchorX="center" anchorY="middle" position={[0, 0.0046, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            D
          </Text>
        </group>
      )}
      {/* your own plate would sit on top of your own cards, and the bar already says it all */}
      {!mine && <Plate x={plate.x} y={FELT_TOP + 0.09} z={plate.z} lines={lines} gap={0.075} />}
    </group>
  );
}

/* ------------------------------ the stage ------------------------------ */

/** Everybody's cards and chips, the board and the Michigan lanes, lying on the station's felt. */
export function Stage() {
  const view = useGameView<View>();
  const t = view?.table;
  if (!t) return null;
  return (
    <group key={t.deal}>
      <Board t={t} />
      <Michigan t={t} />
      <Spare t={t} />
      {t.seats.map((s, i) => (s ? <Seat key={s.uid} i={i} s={s} t={t} /> : null))}
    </group>
  );
}
