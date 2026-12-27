"use client";

import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { C, KitMeshes, kitCache } from "../walk/stations/kit";

const ROW_SPACING = 0.32;
const BOARD_HALF_WIDTH = 2.6;
/** Depth of the pegs in front of the backboard (scene units). */
const PEG_LEN = 0.24;
/** z of the ball centres: halfway along the pegs so balls never touch the board or the peg caps. */
const BALL_Z = 0.12;

interface LiveBall {
  x: number; // 0-100, same percentage space the page's CSS version uses
  row: number; // -1 before the first step, then 0..rows-1
  color: string;
}

/**
 * Where everything sits, in the scene's own units (before the group's -0.9 y shift).
 * Row `r` of pegs holds `r + 3` pegs on every second lattice column, so the falling ball (which is always
 * on the opposite parity) drops through the gap between two pegs and the last row of pegs stands right
 * above the bucket dividers.
 */
export function plinkoLayout(rows: number) {
  const topY = (rows / 2) * ROW_SPACING + 0.4;
  const rowY = (r: number) => topY - 0.4 - r * ROW_SPACING;
  const bottomY = rowY(rows - 1);
  const h = BOARD_HALF_WIDTH / (rows + 2); // half the horizontal peg pitch
  const floorY = bottomY - 0.46;
  return { topY, rowY, bottomY, h, floorY };
}

const TRAIL = 6;

/** A glossy ball that eases toward its (x, y) target with a little hop per row, a glow and a short trail,
 * so every ball reads as its own object even when several share a row. After the last peg row it drops into its bucket. */
function Ball({
  x,
  y,
  color,
  index,
  radius,
  last,
  restY,
  lane,
}: {
  x: number;
  y: number;
  color: string;
  index: number;
  radius: number;
  last: boolean;
  restY: number;
  lane: number;
}) {
  const group = useRef<THREE.Group>(null);
  const trail = useRef<THREE.Group>(null);
  const hist = useRef<{ x: number; y: number }[]>([]);
  const settled = useRef(false);
  const jx = (((index * 37) % 11) / 11) * 0.06 - 0.03;
  const z = BALL_Z + lane * 0.07;
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const tx = x + jx;
    g.position.x = THREE.MathUtils.lerp(g.position.x, tx, 0.22);
    let ty = y;
    if (last) {
      if (!settled.current && Math.abs(g.position.y - y) < 0.04 && Math.abs(g.position.x - tx) < 0.03) settled.current = true;
      if (settled.current) ty = restY;
    }
    const dy = g.position.y - ty;
    g.position.y = THREE.MathUtils.lerp(g.position.y, ty, settled.current ? 0.3 : 0.22);
    // hop: a bounce proportional to how far the ball still has to fall
    g.position.z = z + (settled.current ? 0 : Math.min(0.05, Math.abs(dy) * 0.2));
    const hh = hist.current;
    hh.unshift({ x: g.position.x, y: g.position.y });
    if (hh.length > TRAIL * 2) hh.pop();
    const t = trail.current;
    if (t)
      t.children.forEach((c, i) => {
        const p = hh[Math.min(hh.length - 1, (i + 1) * 2 - 1)];
        if (p) c.position.set(p.x - g.position.x, p.y - g.position.y, -0.01);
      });
  });
  return (
    <group ref={group} position={[x, y, z]}>
      <mesh castShadow>
        <sphereGeometry args={[radius, 28, 28]} />
        <meshPhysicalMaterial color={color} emissive={color} emissiveIntensity={0.55} roughness={0.12} clearcoat={1} metalness={0.2} />
      </mesh>
      <mesh scale={1.7}>
        <sphereGeometry args={[radius, 16, 16]} />
        <meshBasicMaterial color={color} transparent opacity={0.14} depthWrite={false} toneMapped={false} />
      </mesh>
      <group ref={trail}>
        {Array.from({ length: TRAIL }, (_, i) => (
          <mesh key={i} scale={1 - i * 0.14}>
            <sphereGeometry args={[radius * 0.6, 10, 10]} />
            <meshBasicMaterial color={color} transparent opacity={0.3 - i * 0.04} depthWrite={false} toneMapped={false} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

/**
 * A 3D peg board. Takes the page's own `liveBalls` state — already stepped
 * row-by-row from the server's real `path` arrays on the page's existing
 * 180ms interval — and just renders it in 3D instead of as CSS `left`/`top`.
 */
export default function PlinkoScene3D({
  rows,
  liveBalls,
  bucketCount,
  bucketColors,
  frame = true,
  spawnAbove = 0.75,
}: {
  rows: number;
  liveBalls: LiveBall[];
  bucketCount: number;
  /** Optional per-bucket colours (e.g. by payout). */
  bucketColors?: string[];
  /** Draw the dark backboard and chrome side rails (the in-world machine already has its own panel). */
  frame?: boolean;
  /** How far above the first peg row a fresh ball appears. */
  spawnAbove?: number;
}) {
  const { topY, rowY, bottomY, h, floorY } = plinkoLayout(rows);

  // kitCache builds each geometry once per key, so these are plain lookups after the first render.
  const lattice = kitCache(`plinko-lattice-${rows}-${bucketCount}`, (k) => {
    // pegs: steel shaft standing out of the board with a lit cap
    for (let r = 0; r < rows; r++) {
      for (let c = -(r + 2); c <= r + 2; c += 2) {
        const x = c * h;
        const y = rowY(r);
        k.cyl(0.04, 0.04, PEG_LEN, "#d4dbea", [x, y, PEG_LEN / 2], { rot: [Math.PI / 2, 0, 0], seg: 10 });
        k.sph(0.052, "#fff4d0", [x, y, PEG_LEN + 0.005], { seg: 8, layer: "glow", i: 1.25 });
      }
    }
    // bucket dividers: each stands straight under a last-row peg
    for (let i = 0; i <= bucketCount; i++) {
      const x = (i - bucketCount / 2) * 2 * h;
      const hh = bottomY - floorY;
      k.box(0.045, hh, 0.2, C.cream, [x, floorY + hh / 2, 0.1], { r: 0.012 });
    }
    // floor strip under the buckets
    k.box(bucketCount * 2 * h + 0.045, 0.06, 0.2, C.goldDeep, [0, floorY - 0.03, 0.1], { r: 0.015 });
  });

  const bins = bucketColors
    ? kitCache(`plinko-bins-${rows}-${bucketColors.join("")}`, (k) => {
        for (let i = 0; i < bucketCount; i++) {
          const x = (i + 0.5 - bucketCount / 2) * 2 * h;
          const col = bucketColors[i];
          if (!col) continue;
          // lit plate on the board behind the ball, and a front lip on the floor
          k.box(2 * h - 0.07, bottomY - floorY - 0.08, 0.012, col, [x, floorY + (bottomY - floorY) / 2 + 0.01, 0.012], { layer: "glow", i: 0.5 });
          k.box(2 * h - 0.07, 0.07, 0.05, col, [x, floorY + 0.04, 0.2], { layer: "glow", i: 1.2, r: 0.012 });
        }
      })
    : null;

  // Balls that have reached the last row drop into their bucket; balls sharing a bucket stack on each other.
  const n = liveBalls.length;
  const radius = n <= 1 ? 0.105 : n <= 3 ? 0.095 : 0.085;
  const stacks: number[] = [];
  liveBalls.forEach((b, i) => {
    const same = liveBalls.slice(0, i).filter((o) => o.row >= rows - 1 && Math.abs(o.x - b.x) < 0.01).length;
    stacks.push(same);
  });

  return (
    <group position={[0, -0.9, 0]}>
      {frame && (
        <>
          {/* backboard, front face at z = 0 */}
          <mesh position={[0, (topY + bottomY) / 2, -0.06]}>
            <boxGeometry args={[BOARD_HALF_WIDTH * 2 + 0.6, topY - bottomY + 1, 0.12]} />
            <meshStandardMaterial color="#0c1024" roughness={0.9} />
          </mesh>
          {/* chrome side rails, taller than the pegs so a ball can never leave the board */}
          {[-1, 1].map((sd) => (
            <mesh key={sd} position={[sd * (BOARD_HALF_WIDTH + 0.3), (topY + bottomY) / 2, 0.1]}>
              <boxGeometry args={[0.12, topY - bottomY + 1, 0.4]} />
              <meshStandardMaterial color="#c9ced8" metalness={0.9} roughness={0.2} />
            </mesh>
          ))}
        </>
      )}

      <KitMeshes built={lattice} />
      {bins && <KitMeshes built={bins} />}

      {liveBalls.map((b, i) => {
        const worldX = ((b.x - 50) / 50) * BOARD_HALF_WIDTH;
        const last = b.row >= rows - 1;
        const worldY = b.row < 0 ? rowY(0) + spawnAbove : rowY(b.row);
        const st = stacks[i];
        const restY = floorY + 0.03 + radius + (st % 3) * radius * 2.1;
        return <Ball key={i} index={i} x={worldX} y={worldY} color={b.color} radius={radius} last={last} restY={restY} lane={Math.floor(st / 3)} />;
      })}
    </group>
  );
}
