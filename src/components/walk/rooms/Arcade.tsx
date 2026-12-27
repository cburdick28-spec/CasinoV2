"use client";

import * as THREE from "three";
import { useMemo } from "react";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { ROOMS, roomAt } from "../world";
import { BARRELS, BARS, FLOOR_LANTERNS, POUFS, SOFAS, TABLES } from "./placements";
import { Bar, Barrels, Confetti, Frame, Glow, Halos, Inst, Poufs, RoundTable, SignBoard, Sofas, floorLanterns, hdr, wallLanternItems, type Item, type LanternItem } from "./kit";
import { art } from "./textures";

const R = ROOMS.arcade;
const H = R.height;
const CYAN = "#7df9ff";
const AMBER = "#ffb347";
const FLOOR_L = floorLanterns(FLOOR_LANTERNS.arcade);
const CONF = ["#ffb347", "#ff7a5a", "#ffd166", "#ffb347", "#e8fbff"];

/** Strings of warm bulbs sagging across the hall, the warm accent against all that teal. Each one is pinned to both side walls. */
const STRING_Z = 8.78; // the wall faces are at z = +-8.8: the wire ends in an anchor on the wall, not in mid-air
function BulbStrings() {
  const { bulbs, sockets, halos, wire, anchors } = useMemo(() => {
    const bulbs: Item[] = [];
    const sockets: Item[] = [];
    const halos: Item[] = [];
    const anchors: Item[] = [];
    const tubes: THREE.BufferGeometry[] = [];
    const span = STRING_Z * 2;
    const sag = (t: number) => H - 0.55 - 0.7 * 4 * t * (1 - t);
    for (const x of [17.5, 23, 29, 34.6]) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 24; i++) {
        const t = i / 24;
        pts.push(new THREE.Vector3(x, sag(t), -STRING_Z + t * span));
      }
      tubes.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.015, 4, false));
      for (const z of [-STRING_Z, STRING_Z]) anchors.push({ p: [x, sag(0), z], rx: Math.PI / 2 });
      for (let i = 1; i < 12; i++) {
        const t = i / 12;
        const z = -STRING_Z + t * span;
        const col = i % 4 === 0 ? "#ff7a5a" : i % 4 === 2 ? "#ffd166" : AMBER;
        // keep the string in front of the east sign bulb-free so it never hangs over the lettering
        if (x > 34 && Math.abs(z) < 4.3) continue;
        bulbs.push({ p: [x, sag(t) - 0.14, z], c: hdr(col, 2.3) });
        sockets.push({ p: [x, sag(t) - 0.065, z] });
        halos.push({ p: [x, sag(t) - 0.14, z], s: 0.95, c: col });
      }
    }
    return { bulbs, sockets, halos, anchors, wire: mergeTubes(tubes) };
  }, []);
  return (
    <>
      <mesh geometry={wire}>
        <meshStandardMaterial color="#14202a" roughness={0.8} />
      </mesh>
      {/* wall anchors the wires are hooked to */}
      <Inst items={anchors}>
        <cylinderGeometry args={[0.045, 0.045, 0.04, 8]} />
        <meshStandardMaterial color="#14202a" roughness={0.6} metalness={0.3} />
      </Inst>
      {/* the socket joins each bulb to its wire */}
      <Inst items={sockets}>
        <cylinderGeometry args={[0.028, 0.028, 0.13, 6]} />
        <meshStandardMaterial color="#14202a" roughness={0.8} />
      </Inst>
      <Inst items={bulbs}>
        <sphereGeometry args={[0.12, 8, 6]} />
        <meshBasicMaterial toneMapped={false} />
      </Inst>
      <Halos items={halos} k={0.6} />
    </>
  );
}

function mergeTubes(t: THREE.BufferGeometry[]) {
  return mergeGeometries(t) ?? new THREE.BufferGeometry();
}

const PIPE_Y = H - 0.4;
const BEAM_X = [14, 22.5, 28.5, 35];
function CeilingWork() {
  // the pipes run wall to wall (the room's inner faces are x = 12.2 and 35.8) and are clamped to every beam they cross
  const pipes = useMemo<Item[]>(() => [-3.8, 3.8, -7.6, 7.6].map((z) => ({ p: [24, PIPE_Y, z], s: [1, 23.7, 1], rz: Math.PI / 2 })), []);
  const flanges = useMemo<Item[]>(() => {
    const out: Item[] = [];
    // the east end collar is left off the z = +-3.8 pipes: they run into the wall right above the HIGH / ROLLER plates
    for (const z of [-3.8, 3.8, -7.6, 7.6]) for (const x of [12.27, ...BEAM_X, 35.73]) if (x < 35.7 || Math.abs(z) > 5) out.push({ p: [x, PIPE_Y, z], rz: Math.PI / 2 });
    return out;
  }, []);
  const beams = useMemo<Item[]>(() => BEAM_X.map((x) => ({ p: [x, H - 0.15, 0], s: [0.4, 0.3, 17.8] })), []);
  const loops = useMemo(() => {
    const out: { p: [number, number, number]; s: [number, number, number] }[] = [];
    for (const z of [-5, 5]) {
      out.push({ p: [26, H - 0.12, z - 1.9], s: [16.4, 0.05, 0.08] });
      out.push({ p: [26, H - 0.12, z + 1.9], s: [16.4, 0.05, 0.08] });
      out.push({ p: [17.8, H - 0.12, z], s: [0.08, 0.05, 3.8] });
      out.push({ p: [34.2, H - 0.12, z], s: [0.08, 0.05, 3.8] });
    }
    return out;
  }, []);
  const loopHalos = useMemo<Item[]>(() => {
    const out: Item[] = [];
    for (const z of [-5, 5]) for (const x of [19, 23, 27, 31, 33.5]) out.push({ p: [x, H - 0.5, z], s: 2.2, c: CYAN });
    return out;
  }, []);
  return (
    <>
      <Inst items={beams}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#14586c" roughness={0.6} />
      </Inst>
      <Inst items={pipes}>
        <cylinderGeometry args={[0.13, 0.13, 1, 10]} />
        <meshStandardMaterial color="#1a8aa4" roughness={0.4} metalness={0.2} />
      </Inst>
      <Inst items={flanges}>
        <cylinderGeometry args={[0.2, 0.2, 0.14, 10]} />
        <meshStandardMaterial color="#ff9a3a" roughness={0.5} emissive="#6a2e00" emissiveIntensity={0.5} />
      </Inst>
      {loops.map((l, i) => (
        <Glow key={i} position={l.p} size={l.s} color={CYAN} k={2.0} />
      ))}
      <Halos items={loopHalos} k={0.3} />
    </>
  );
}

/** Crown outline: [x, tip height] per point, valleys sit at 0.3. */
const CROWN_TIPS: [number, number][] = [[-0.6, 0.6], [-0.3, 0.5], [0, 0.75], [0.3, 0.5], [0.6, 0.6]];
const GOLD = { color: "#f0c15a", roughness: 0.35, metalness: 0.3, emissive: "#5a3a00", emissiveIntensity: 0.6 } as const;

/** Low-poly golden crown, mounted flat on the east wall between the two halves of the HIGH ROLLER sign. */
function Crown() {
  const geo = useMemo(() => {
    const sh = new THREE.Shape();
    sh.moveTo(-0.75, 0);
    sh.lineTo(0.75, 0);
    sh.lineTo(0.75, 0.4);
    for (let i = CROWN_TIPS.length - 1; i >= 0; i--) {
      sh.lineTo(CROWN_TIPS[i][0], CROWN_TIPS[i][1]);
      if (i > 0) sh.lineTo(CROWN_TIPS[i][0] - 0.15, 0.3);
    }
    sh.lineTo(-0.75, 0.4);
    sh.closePath();
    return new THREE.ExtrudeGeometry(sh, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 1 });
  }, []);
  // jewels: a tip orb on every point and five stones across the band
  const orbs = useMemo<Item[]>(() => [...CROWN_TIPS.map(([x, y]): Item => ({ p: [x, y + 0.02, 0.04] })), ...[-0.5, -0.25, 0, 0.25, 0.5].map((x): Item => ({ p: [x, 0.16, 0.1] }))], []);
  const halos = useMemo<Item[]>(() => [{ p: [35.55, 4.3, 0], s: 2.4, c: "#ffd166" }], []);
  return (
    <>
      {/* the group origin sits on the wall face (x = 35.8); local +z points out into the room */}
      <group position={[35.8, 3.9, 0]} rotation={[0, -Math.PI / 2, 0]}>
        <mesh geometry={geo}>
          <meshStandardMaterial {...GOLD} />
        </mesh>
        <Inst items={orbs}>
          <sphereGeometry args={[0.06, 8, 6]} />
          <meshBasicMaterial color={hdr(CYAN, 2.4)} toneMapped={false} />
        </Inst>
      </group>
      <Halos items={halos} k={0.4} />
    </>
  );
}

const WALL_LANTERNS = [
  // the first one on this wall sits left of the VIP LOUNGE sign, over the end of the bar
  ...[13.2, 20, 26, 32].map((x, i) => ({ x, y: 3.5, z: -8.8, ry: 0, c: i % 2 ? CYAN : AMBER })),
  ...[13.5, 20, 26, 32].map((x, i) => ({ x, y: 3.5, z: 8.8, ry: Math.PI, c: i % 2 ? CYAN : AMBER })),
  ...[-6.5, 6.5].map((z) => ({ x: 35.8, y: 3.3, z, ry: -Math.PI / 2, c: AMBER })),
];

const WL = wallLanternItems(WALL_LANTERNS);
export const ARCADE_LANTERNS: LanternItem[] = [...FLOOR_L, ...WL.lanterns];
export const ARCADE_BRACKETS: Item[] = WL.brackets;

export default function Arcade() {
  const bars = BARS.filter((b) => b.room === "arcade");
  const sofas = SOFAS.filter((c) => roomAt(c.x, c.z) === "arcade");
  const tables = TABLES.filter((c) => roomAt(c.x, c.z) === "arcade");
  return (
    <>
      <BulbStrings />
      <CeilingWork />
      <Crown />
      {bars.map((b, i) => (
        <Bar key={i} x={b.x} z={b.z} ry={b.ry} len={b.len} kind={b.kind} accent={CYAN} />
      ))}
      <SignBoard position={[15.5, 3.7, -8.8]} ry={0} w={3} h={0.75} text="VIP LOUNGE" color="#ffd166" border={CYAN} />
      <Sofas spots={sofas} />
      {tables.map((t, i) => (
        <RoundTable key={i} x={t.x} z={t.z} r={t.r} c={t.c} />
      ))}
      <Poufs spots={POUFS.filter((p) => roomAt(p.x, p.z) === "arcade")} />
      <Barrels spots={BARRELS.filter((b) => roomAt(b.x, b.z) === "arcade")} />
      <Confetti bounds={R.bounds} count={30} colors={CONF} seed={9} />
      {/* HIGH | crown | ROLLER: both plates are 3 x 1 so the two words come out the same letter height (viewer faces +x, so +z is right) */}
      <SignBoard position={[35.8, 4.3, -2.5]} ry={-Math.PI / 2} w={3} h={1} text="HIGH" color="#ffd166" border={CYAN} k={1.3} />
      <SignBoard position={[35.8, 4.3, 2.5]} ry={-Math.PI / 2} w={3} h={1} text="ROLLER" color="#ffd166" border={CYAN} k={1.3} />
      <Frame position={[35.8, 3.1, -5.2]} ry={-Math.PI / 2} w={1.4} h={1.75} texture={art("rocket")} />
      <Frame position={[35.8, 3.1, 5.2]} ry={-Math.PI / 2} w={1.4} h={1.75} texture={art("horse")} />
      <Frame position={[23, 3.5, -8.8]} ry={0} w={1.4} h={1.75} texture={art("rocket")} lit />
      <Frame position={[29, 3.5, -8.8]} ry={0} w={1.4} h={1.75} texture={art("dice")} />
      <Frame position={[23, 3.5, 8.8]} ry={Math.PI} w={1.4} h={1.75} texture={art("horse")} />
      <Frame position={[29, 3.5, 8.8]} ry={Math.PI} w={1.4} h={1.75} texture={art("sun")} />
      <Frame position={[34.2, 3.5, 8.8]} ry={Math.PI} w={1.5} h={1.9} texture={art("crown")} />
      <Frame position={[16.8, 3.5, 8.8]} ry={Math.PI} w={1.5} h={1.9} texture={art("seven")} />
    </>
  );
}
