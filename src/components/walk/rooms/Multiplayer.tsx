"use client";

import { useMemo } from "react";
import { ROOMS, stationBySlug } from "../world";
import { Chandelier, Frame, Glow, Halos, Inst, Sparkles, SignBoard, hdr, wallLanternItems, type Item, type LanternItem } from "./kit";
import { art, tripoleyBoardTex, tripoleyRulesTex } from "./textures";

/**
 * The Multiplayer salon: one round table (Tripoley) on a big rug, a plum and burgundy room with brass beading.
 * Everything here is either wall art, ceiling work or lights. Free-standing accessories (lamps, plants, a bar...) live in
 * MultiplayerDecor so the two files never fight over the same spot.
 *
 * Wall frame conventions (same as the Table Room): `ry` is the yaw of the wall's normal, i.e. the way the art faces.
 *   south wall z -34 (shared with the Table Room, door at x 0): faces -z, ry = PI, art at z = -34.22
 *   north wall z -58: faces +z, ry = 0, art at z = -57.78
 *   west  wall x -14: faces +x, ry = PI/2, art at x = -13.78   (a Style Studio mirror stands at z -52)
 *   east  wall x  14: faces -x, ry = -PI/2, art at x = 13.78
 */
const R = ROOMS.multiplayer;
const H = R.height;
const [TX, TZ] = stationBySlug("tripoley")?.position ?? [0, -46];

const WALL_LANTERNS = [
  // north wall
  ...[-9.3, -4.9, 4.9, 9.3].map((x) => ({ x, y: 3.4, z: -57.8, ry: 0, c: "#ffb347" })),
  // south wall, beside the door
  ...[-4.0, 4.0].map((x) => ({ x, y: 3.5, z: -34.2, ry: Math.PI, c: "#ffb347" })),
  // east wall
  ...[-37, -43, -50, -55.5].map((z) => ({ x: 13.8, y: 3.4, z, ry: -Math.PI / 2, c: "#ffb347" })),
  // west wall (the Style Studio is at z -52)
  ...[-37, -43.5].map((z) => ({ x: -13.8, y: 3.4, z, ry: Math.PI / 2, c: "#ffb347" })),
];

const WL = wallLanternItems(WALL_LANTERNS);
export const MULTIPLAYER_LANTERNS: LanternItem[] = WL.lanterns;
export const MULTIPLAYER_BRACKETS: Item[] = WL.brackets;

function CeilingWork() {
  const beams = useMemo<Item[]>(() => {
    const out: Item[] = [];
    for (const z of [-38, -54]) out.push({ p: [0, H - 0.22, z], s: [27.8, 0.44, 0.5] });
    for (const x of [-7, 7]) out.push({ p: [x, H - 0.22, -46], s: [0.5, 0.44, 23.8] });
    return out;
  }, []);
  // glowing cove strips tucked into the underside of the beams (beam bottom is at H - 0.44)
  const strips = useMemo<Item[]>(() => {
    const out: Item[] = [];
    for (const z of [-38, -54]) out.push({ p: [0, H - 0.445, z], s: [27, 0.03, 0.08] });
    for (const x of [-7, 7]) out.push({ p: [x, H - 0.445, -46], s: [0.08, 0.03, 23] });
    return out;
  }, []);
  const stripHalos = useMemo<Item[]>(() => {
    const out: Item[] = [];
    for (const z of [-38, -54]) for (const x of [-10, 10]) out.push({ p: [x, H - 0.6, z], s: 2.2, c: "#ffb98a" });
    return out;
  }, []);
  // a ring of small bulbs in the ceiling medallion right over the table
  const bulbs = useMemo<Item[]>(() => {
    const out: Item[] = [];
    const n = 28;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      out.push({ p: [TX + Math.cos(a) * 4.0, H - 0.07, TZ + Math.sin(a) * 4.0], s: 0.9 });
    }
    return out;
  }, []);
  const bulbHalos = useMemo<Item[]>(() => {
    const out: Item[] = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      out.push({ p: [TX + Math.cos(a) * 4.0, H - 0.25, TZ + Math.sin(a) * 4.0], s: 1.5, c: "#ffd9a0" });
    }
    return out;
  }, []);
  return (
    <>
      <Inst items={beams}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#4a1e22" roughness={0.65} />
      </Inst>
      <Inst items={strips}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial color={hdr("#ffb98a", 1.4)} toneMapped={false} />
      </Inst>
      <Halos items={stripHalos} k={0.26} />
      {/* medallion: two brass rings flat on the ceiling */}
      {[4.6, 3.3].map((r) => (
        <mesh key={r} position={[TX, H - 0.04, TZ]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[r, 0.09, 8, 72]} />
          <meshStandardMaterial color="#e3b15c" roughness={0.35} emissive="#5a3a00" />
        </mesh>
      ))}
      <Inst items={bulbs}>
        <sphereGeometry args={[0.1, 10, 8]} />
        <meshBasicMaterial color={hdr("#ffe3b0", 1.8)} toneMapped={false} />
      </Inst>
      <Halos items={bulbHalos} k={0.35} />
      <Chandelier position={[TX, H - 0.8, TZ]} radius={2.0} bulbs={14} tiers={3} drop={0.5} color="#ffd9a0" />
      <Sparkles position={[TX, 0.6, TZ]} count={55} radius={4.6} height={4.2} color="#ffd9a0" size={0.12} />
    </>
  );
}

/** Plum velvet drapes in the two north corners, so the big wall is not just flat paper. */
function Curtains() {
  const drapes = useMemo<Item[]>(() => {
    const out: Item[] = [];
    for (const sx of [-1, 1]) {
      // two overlapping folds each side
      for (let i = 0; i < 2; i++) out.push({ p: [sx * (13.45 - i * 0.5), 2.65, -57.55], s: [0.6, 5.2, 0.22], c: i === 0 ? "#6e1c3a" : "#5a1530" });
    }
    return out;
  }, []);
  const rods = useMemo<Item[]>(() => [-1, 1].map((sx) => ({ p: [sx * 13.1, 5.32, -57.5], s: [1.5, 0.07, 0.07] })), []);
  const ties = useMemo<Item[]>(() => [-1, 1].map((sx) => ({ p: [sx * 13.1, 1.3, -57.4], s: [1.3, 0.09, 0.34] })), []);
  return (
    <>
      <Inst items={drapes}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial roughness={0.95} color="#ffffff" />
      </Inst>
      <Inst items={rods}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#e3b15c" roughness={0.35} emissive="#4a3000" />
      </Inst>
      <Inst items={ties}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#e3b15c" roughness={0.4} emissive="#4a3000" />
      </Inst>
    </>
  );
}

export default function Multiplayer() {
  const board = useMemo(() => tripoleyBoardTex(), []);
  const rules = useMemo(() => tripoleyRulesTex(), []);
  return (
    <>
      <pointLight position={[TX, H - 1.6, TZ]} color="#ffd9a0" intensity={150} distance={26} decay={1.6} />
      <CeilingWork />
      <Curtains />

      {/* north wall showpiece */}
      <SignBoard position={[0, 4.35, -57.76]} ry={0} w={7.2} h={1.7} text="TRIPOLEY SALON" color="#ffd166" border="#ff4d6d" k={1.25} />
      <SignBoard position={[0, 3.05, -57.76]} ry={0} w={5.6} h={0.62} text="HEARTS · POKER · MICHIGAN" color="#ffb8c6" border="#e3b15c" k={1.15} />
      <Frame position={[-7.4, 3.3, -57.8]} ry={0} w={1.6} h={2.0} texture={art("hearts")} />
      <Frame position={[-11.4, 3.3, -57.8]} ry={0} w={1.6} h={2.0} texture={art("fan")} />
      <Frame position={[7.4, 3.3, -57.8]} ry={0} w={1.6} h={2.0} texture={art("chips")} />
      <Frame position={[11.4, 3.3, -57.8]} ry={0} w={1.6} h={2.0} texture={art("cards")} />
      <Glow position={[0, 0.05, -57.55]} size={[27, 0.04, 0.06]} color="#ff9d4d" k={1.3} />

      {/* entrance wall, either side of the door */}
      <SignBoard position={[-7.2, 3.7, -34.22]} ry={Math.PI} w={4.2} h={1.0} text="PLAY TOGETHER" color="#ffd166" border="#ff9d4d" k={1.2} />
      <SignBoard position={[7.2, 3.7, -34.22]} ry={Math.PI} w={4.2} h={1.0} text="BOTS FILL EMPTY SEATS" color="#ffd166" border="#ff9d4d" k={1.2} />
      <Frame position={[-11.3, 3.3, -34.22]} ry={Math.PI} w={1.4} h={1.8} texture={art("crown")} />
      <Frame position={[11.3, 3.3, -34.22]} ry={Math.PI} w={1.4} h={1.8} texture={art("sun")} />
      <Glow position={[-9.35, 0.05, -34.45]} size={[9.3, 0.04, 0.06]} color="#ff9d4d" k={1.3} />
      <Glow position={[9.35, 0.05, -34.45]} size={[9.3, 0.04, 0.06]} color="#ff9d4d" k={1.3} />

      {/* east wall: the Tripoley board */}
      <Frame position={[13.78, 3.15, -46.5]} ry={-Math.PI / 2} w={2.6} h={2.6} texture={board} />
      <Frame position={[13.78, 3.3, -40]} ry={-Math.PI / 2} w={1.4} h={1.8} texture={art("dice")} />
      {/* west wall: the three stages, explained */}
      <Frame position={[-13.78, 3.15, -40.2]} ry={Math.PI / 2} w={2.3} h={2.3} texture={rules} />
      <Frame position={[-13.78, 3.3, -47]} ry={Math.PI / 2} w={1.4} h={1.8} texture={art("seven")} />
    </>
  );
}
