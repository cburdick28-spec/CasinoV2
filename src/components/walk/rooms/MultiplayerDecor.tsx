"use client";

import { useMemo } from "react";
import { Bar, Plants, Ropes, Sofas, Sparkles } from "./kit";
import type { PlantSpot, SofaSpot } from "./placements";
import { BAR, BUFFET, LOUNGE, MP, PALMS, PENDANTS, PIANO, ROPE_LINES, SIDE_TABLES, SOUTH_WALL, TORCHERES } from "./accessories/layout";
import { Bookcase, Buffet, LowTables, Pendants, Piano, Rugs, SideTables, TrophyCase, Torcheres } from "./accessories/Furniture";
import { BarTops } from "./accessories/Trim";

/**
 * The free-standing dressing of the Multiplayer salon (rooms/Multiplayer.tsx owns the walls, ceiling, lights and art):
 * two lounges flanking the rug, a bar and a grand piano, a library wall and a trophy case on the entrance wall, a buffet under
 * the big sign, chip-and-card side tables, torcheres, pendant lamps, palms and the velvet ropes at the door.
 *
 * Keep ~3.5 m clear round the table (stations' collider is 2.0) and the runner from the door free: every solid piece here has a
 * matching circle in accessories/layout.ts (handed to world.ts through decorProps.ts) and `layout.check.mts` proves the lot.
 */

const POTS = ["#7d2638", "#a8763a", "#5a1a2c", "#c4623a"];
const SPOTS: PlantSpot[] = PALMS.map((p, i) => ({ x: p.x, z: p.z, s: p.s, kind: p.kind, pot: POTS[i % POTS.length] }));

export function MultiplayerDecor() {
  const sofas = useMemo<SofaSpot[]>(() => {
    const out: SofaSpot[] = [];
    for (const [side, ry, sofaC, armC] of [
      [LOUNGE.west, Math.PI / 2, "#8c2b3a", "#b98a3a"],
      [LOUNGE.east, -Math.PI / 2, "#1f6a52", "#b98a3a"],
    ] as const) {
      out.push({ x: side.sofaX, z: LOUNGE.z, ry, len: LOUNGE.sofaLen, c: sofaC });
      out.push({ x: side.armX, z: LOUNGE.z - LOUNGE.armDz, ry: 0, len: 1.3, c: armC });
      out.push({ x: side.armX, z: LOUNGE.z + LOUNGE.armDz, ry: Math.PI, len: 1.3, c: armC });
    }
    return out;
  }, []);
  const tables = useMemo(
    () => [
      { x: LOUNGE.west.tableX, z: LOUNGE.z, r: LOUNGE.tableR },
      { x: LOUNGE.east.tableX, z: LOUNGE.z, r: LOUNGE.tableR },
    ],
    []
  );
  const rugs = useMemo(
    () => [
      { x: LOUNGE.west.rugX, z: LOUNGE.z },
      { x: LOUNGE.east.rugX, z: LOUNGE.z },
    ],
    []
  );
  const ropes = useMemo(() => ROPE_LINES.map((l) => ({ a: l.a, b: l.b, n: l.n })), []);
  const bars = useMemo(() => [{ x: BAR.x, z: BAR.z, ry: BAR.ry, len: BAR.len }], []);
  const bc = SOUTH_WALL.bookcase;
  const tc = SOUTH_WALL.trophy;
  return (
    <>
      <Rugs spots={rugs} />

      {/* entrance wall: a library on the left, a trophy case on the right (the signs and pictures hang above them) */}
      <Bookcase x={(bc.x0 + bc.x1) / 2} z={MP.maxZ} ry={Math.PI} len={bc.x1 - bc.x0} h={bc.h - 0.1} />
      <TrophyCase x={(tc.x0 + tc.x1) / 2} z={MP.maxZ} ry={Math.PI} len={tc.x1 - tc.x0} h={tc.h - 0.1} />
      <Ropes spots={ropes} rope="#8a1f2c" />

      {/* north wall: the buffet under the big sign, a torchere on each side, and the piano to the left */}
      <Buffet x={(BUFFET.x0 + BUFFET.x1) / 2} z={MP.minZ} ry={0} len={BUFFET.x1 - BUFFET.x0} h={BUFFET.h} />
      <Torcheres spots={TORCHERES} />
      <Piano x={PIANO.x} z={PIANO.keysZ} />

      {/* the two lounges */}
      <Sofas spots={sofas} />
      <LowTables spots={tables} />

      {/* east wall: the bar */}
      <Bar x={BAR.x} z={BAR.z} ry={BAR.ry} len={BAR.len} kind="bar" accent="#ff9d4d" />
      <BarTops bars={bars} />

      <SideTables spots={SIDE_TABLES} />
      <Pendants spots={PENDANTS} ceiling={MP.h} />
      <Plants spots={SPOTS} />

      {/* a little drifting dust in the lamplight of each lounge */}
      <Sparkles position={[-10.4, 0.4, LOUNGE.z]} count={16} radius={1.7} height={3.4} color="#ffcf94" size={0.1} />
      <Sparkles position={[10.4, 0.4, LOUNGE.z]} count={16} radius={1.7} height={3.4} color="#ffcf94" size={0.1} />
    </>
  );
}
