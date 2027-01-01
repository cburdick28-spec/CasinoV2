"use client";

import * as THREE from "three";
import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { DARKWOOD, GOLDC, WOOD, Blobs, Boxes, Halos, Inst, hdr, type BoxSpec, type Item } from "../kit";
import { loungeRug } from "./tex";

/** Furniture and small props for the Multiplayer salon. Every piece is built from kit boxes / instances, so each costs a handful of draw calls. */

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Local (lx, lz) of a thing standing at (x, z) and turned by `ry` -> world x/z. */
export function at(x: number, z: number, ry: number, lx: number, lz: number): [number, number] {
  return [x + lx * Math.cos(ry) + lz * Math.sin(ry), z - lx * Math.sin(ry) + lz * Math.cos(ry)];
}

const BOOKS = ["#7d2638", "#243a78", "#1f5a42", "#5a3a22", "#a8763a", "#e8d9b0", "#3a2a52", "#a8243a", "#2f6a7a", "#c98a4c"];
const BRASS = { color: GOLDC, roughness: 0.4, metalness: 0.12, emissive: "#4a3000", emissiveIntensity: 0.6 } as const;

/* ------------------------------------------------------------ flames */

const _flame = new THREE.Color("#ffb347");

/** Small candle flames that share one flickering material (no per-flame work). */
export function Flames({ items, k = 2.0 }: { items: Item[]; k?: number }) {
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (mat.current) mat.current.color.copy(_flame).multiplyScalar(k * (0.85 + 0.15 * Math.sin(t * 9.0) + 0.08 * Math.sin(t * 23.0)));
  });
  return (
    <Inst items={items}>
      <coneGeometry args={[0.022, 0.075, 6]} />
      <meshBasicMaterial ref={mat} color={hdr("#ffb347", k)} toneMapped={false} />
    </Inst>
  );
}

/* ---------------------------------------------------------- bookcase */

/** A wall of books. Local origin is on the wall face, +z points out into the room, the long axis is x. */
export function Bookcase({ x, z, ry, len, h, seed = 7 }: { x: number; z: number; ry: number; len: number; h: number; seed?: number }) {
  const { std, glow, books } = useMemo(() => {
    const D = 0.5;
    const std: BoxSpec[] = [
      { p: [0, h / 2, 0.03], s: [len, h, 0.05], c: "#2a150e" },
      { p: [-len / 2 + 0.03, h / 2, D / 2], s: [0.06, h, D], c: WOOD },
      { p: [len / 2 - 0.03, h / 2, D / 2], s: [0.06, h, D], c: WOOD },
      { p: [0, 0.07, D / 2], s: [len, 0.14, D], c: DARKWOOD },
      { p: [0, h + 0.04, D / 2 + 0.02], s: [len + 0.06, 0.08, D + 0.06], c: WOOD },
      { p: [0, h + 0.095, D / 2 + 0.04], s: [len + 0.12, 0.03, D + 0.1], c: GOLDC },
    ];
    const boardY = [0.62, 1.06, 1.5, h - 0.04];
    for (const y of boardY) std.push({ p: [0, y - 0.02, D / 2], s: [len - 0.1, 0.04, D - 0.04], c: WOOD });
    const n = Math.max(2, Math.round(len / 1.3));
    const seg = (len - 0.12) / n;
    for (let k = 1; k < n; k++) std.push({ p: [-len / 2 + 0.06 + k * seg, (0.62 + h - 0.04) / 2, D / 2], s: [0.035, h - 0.66, D - 0.05], c: WOOD });
    // the cupboard under the books: a raised-panel door per bay with a brass knob
    for (let k = 0; k < n; k++) {
      const cx = -len / 2 + 0.06 + (k + 0.5) * seg;
      std.push({ p: [cx, 0.38, D - 0.02], s: [seg - 0.05, 0.46, 0.03], c: "#4a2a18" });
      std.push({ p: [cx, 0.38, D], s: [seg - 0.22, 0.3, 0.02], c: "#5e3520" });
      std.push({ p: [cx + (k % 2 ? -1 : 1) * (seg / 2 - 0.1), 0.42, D + 0.03], s: [0.035, 0.035, 0.035], c: GOLDC });
    }
    const glow: BoxSpec[] = [{ p: [0, h - 0.07, D - 0.03], s: [len - 0.2, 0.025, 0.03], c: hdr("#ffcf94", 1.7) }];
    const r = rng(seed);
    const books: Item[] = [];
    for (let row = 0; row < 3; row++) {
      const top = boardY[row];
      const room = boardY[row + 1] - top - 0.08;
      for (let k = 0; k < n; k++) {
        let px = -len / 2 + 0.06 + k * seg + 0.03;
        const end = -len / 2 + 0.06 + (k + 1) * seg - 0.03;
        while (px < end - 0.05) {
          const t = 0.03 + r() * 0.05;
          const bh = Math.min(room, 0.22 + r() * 0.18);
          if (r() < 0.07) {
            px += 0.06 + r() * 0.08;
            continue;
          }
          if (px + t > end) break;
          books.push({ p: [px + t / 2, top + bh / 2, 0.2], s: [t, bh, 0.26], c: BOOKS[Math.floor(r() * BOOKS.length)] });
          px += t + 0.002;
        }
      }
    }
    return { std, glow, books };
  }, [len, h, seed]);
  const halos = useMemo<Item[]>(() => [{ p: [0, h - 0.2, 0.5], s: Math.min(3.2, len * 0.7), c: "#ffcf94" }], [h, len]);
  return (
    <>
      <group position={[x, 0, z]} rotation={[0, ry, 0]}>
        <Boxes specs={std} roughness={0.75} />
        <Boxes specs={glow} glow />
        <Inst items={books}>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial roughness={0.85} />
        </Inst>
      </group>
      <HaloAt x={x} z={z} ry={ry} items={halos} k={0.25} />
    </>
  );
}

/** Halos whose items are given in a furniture's local frame. */
function HaloAt({ x, z, ry, items, k }: { x: number; z: number; ry: number; items: Item[]; k: number }) {
  const world = useMemo<Item[]>(
    () =>
      items.map((it) => {
        const [wx, wz] = at(x, z, ry, it.p[0], it.p[2]);
        return { ...it, p: [wx, it.p[1], wz] };
      }),
    [items, x, z, ry]
  );
  return <Halos items={world} k={k} />;
}

/* ------------------------------------------------------ trophy case */

const D_FRONT = 0.47;
let cupGeo: THREE.LatheGeometry | null = null;
function cupGeometry() {
  if (cupGeo) return cupGeo;
  const pts = [
    [0.0, 0.0],
    [0.075, 0.0],
    [0.075, 0.02],
    [0.04, 0.04],
    [0.025, 0.07],
    [0.025, 0.15],
    [0.05, 0.17],
    [0.075, 0.2],
    [0.105, 0.27],
    [0.11, 0.34],
    [0.097, 0.345],
    [0.085, 0.3],
    [0.04, 0.23],
    [0.0, 0.215],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  cupGeo = new THREE.LatheGeometry(pts, 14);
  return cupGeo;
}

/** A glass display case of gold cups, chip stacks and medals. Same frame as Bookcase. */
export function TrophyCase({ x, z, ry, len, h }: { x: number; z: number; ry: number; len: number; h: number }) {
  const { std, glow, cups, chips, medals, halos } = useMemo(() => {
    const D = 0.5;
    const std: BoxSpec[] = [
      { p: [-len / 2 + 0.04, h / 2, D / 2], s: [0.08, h, D], c: DARKWOOD },
      { p: [len / 2 - 0.04, h / 2, D / 2], s: [0.08, h, D], c: DARKWOOD },
      { p: [0, 0.3, D / 2], s: [len, 0.6, D], c: WOOD },
      { p: [0, 0.3, D], s: [len - 0.3, 0.42, 0.03], c: "#5e3520" },
      { p: [0, h + 0.04, D / 2 + 0.02], s: [len + 0.06, 0.08, D + 0.06], c: DARKWOOD },
      { p: [0, h + 0.095, D / 2 + 0.04], s: [len + 0.12, 0.03, D + 0.1], c: GOLDC },
      { p: [0, h - 0.04, D - 0.02], s: [len, 0.08, 0.04], c: DARKWOOD },
      { p: [0, 0.63, D - 0.02], s: [len, 0.05, 0.05], c: GOLDC },
    ];
    const shelves = [1.05, 1.48];
    for (const y of shelves) std.push({ p: [0, y, D / 2 - 0.02], s: [len - 0.1, 0.03, D - 0.08], c: "#8fb7c4" });
    // glowing back panel, so the gold reads against something
    const glow: BoxSpec[] = [
      { p: [0, (0.66 + h - 0.08) / 2, 0.07], s: [len - 0.12, h - 0.76, 0.02], c: hdr("#ffd9a0", 0.85) },
      { p: [0, h - 0.1, D - 0.05], s: [len - 0.2, 0.025, 0.03], c: hdr("#ffe3b0", 1.7) },
    ];
    const rows = [0.66, ...shelves.map((y) => y + 0.015)];
    const cups: Item[] = [];
    const chips: Item[] = [];
    const medals: Item[] = [];
    const n = Math.floor((len - 0.5) / 0.62);
    rows.forEach((y, ri) => {
      for (let i = 0; i < n; i++) {
        const cx = -((n - 1) * 0.62) / 2 + i * 0.62;
        if ((i + ri) % 3 === 1) {
          // a tidy stack of chips instead of a cup
          const cols = ["#c4283a", "#2f6fd6", "#1e8a4a", "#f0c15a"];
          for (let c = 0; c < 9; c++) chips.push({ p: [cx, y + 0.008 + c * 0.0185, 0.22], c: cols[(i + ri + (c > 5 ? 1 : 0)) % cols.length] });
        } else {
          cups.push({ p: [cx, y, 0.22], s: 0.9 + ((i * 3 + ri * 2) % 4) * 0.12, ry: i });
        }
      }
    });
    for (let i = 0; i < 6; i++) medals.push({ p: [-len / 2 + 0.5 + i * ((len - 1) / 5), 1.78, 0.085], rx: Math.PI / 2, c: i % 2 ? "#f0c15a" : "#c9cfd6" });
    const halos: Item[] = [{ p: [0, 1.2, 0.6], s: Math.min(3.6, len * 0.85), c: "#ffd9a0" }];
    return { std, glow, cups, chips, medals, halos };
  }, [len, h]);
  const pane = useMemo(() => new THREE.PlaneGeometry(len - 0.16, h - 0.72), [len, h]);
  return (
    <>
      <group position={[x, 0, z]} rotation={[0, ry, 0]}>
        <Boxes specs={std} roughness={0.6} />
        <Boxes specs={glow} glow />
        <Inst items={cups}>
          <primitive object={cupGeometry()} attach="geometry" />
          <meshStandardMaterial {...BRASS} side={THREE.DoubleSide} />
        </Inst>
        <Inst items={chips}>
          <cylinderGeometry args={[0.046, 0.046, 0.017, 14]} />
          <meshStandardMaterial roughness={0.5} />
        </Inst>
        <Inst items={medals}>
          <cylinderGeometry args={[0.07, 0.07, 0.015, 16]} />
          <meshStandardMaterial roughness={0.35} metalness={0.15} emissive="#3a2a10" />
        </Inst>
        {/* the glass front: a faint, slightly blue pane */}
        <mesh geometry={pane} position={[0, 0.66 + (h - 0.72) / 2, D_FRONT]} renderOrder={4}>
          <meshBasicMaterial color="#cfeaff" transparent opacity={0.1} depthWrite={false} toneMapped={false} />
        </mesh>
      </group>
      <HaloAt x={x} z={z} ry={ry} items={halos} k={0.3} />
    </>
  );
}
/* ----------------------------------------------------------- buffet */

/** A long sideboard with a marble top: candelabra, a row of chip stacks and a decanter set. Same frame as Bookcase. */
export function Buffet({ x, z, ry, len, h }: { x: number; z: number; ry: number; len: number; h: number }) {
  const { std, stems, candles, flames, halos, chips, glasses } = useMemo(() => {
    const D = 0.5;
    const std: BoxSpec[] = [
      { p: [0, 0.07, D / 2 - 0.02], s: [len - 0.1, 0.14, D - 0.08], c: "#2a170e" },
      { p: [0, h / 2 - 0.05, D / 2], s: [len, h - 0.1, D], c: WOOD },
      { p: [0, h - 0.015, D / 2 + 0.015], s: [len + 0.1, 0.06, D + 0.07], c: "#efe2c4" },
      { p: [0, h + 0.02, D / 2 + 0.05], s: [len + 0.1, 0.01, 0.02], c: GOLDC },
    ];
    const n = Math.max(2, Math.round(len / 1.1));
    const w = (len - 0.2) / n;
    for (let k = 0; k < n; k++) {
      const cx = -len / 2 + 0.1 + (k + 0.5) * w;
      std.push({ p: [cx, h / 2 - 0.05, D + 0.01], s: [w - 0.08, h - 0.32, 0.03], c: "#5e3520" });
      std.push({ p: [cx, h / 2 - 0.05, D + 0.03], s: [w - 0.26, h - 0.5, 0.02], c: "#6e3f26" });
      std.push({ p: [cx, h / 2 + 0.05, D + 0.05], s: [0.05, 0.05, 0.03], c: GOLDC });
    }
    // two candelabra near the ends: brass stem, crossbar, three candles
    const stems: Item[] = [];
    const candles: Item[] = [];
    const flames: Item[] = [];
    const halos: Item[] = [];
    for (const sx of [-1, 1]) {
      const cx = sx * (len / 2 - 0.55);
      const base = h + 0.015;
      stems.push({ p: [cx, base + 0.22, 0.27], s: [1, 0.44, 1] });
      for (const dx of [-0.13, 0, 0.13]) {
        candles.push({ p: [cx + dx, base + 0.5, 0.27] });
        flames.push({ p: [cx + dx, base + 0.64, 0.27] });
      }
      halos.push({ p: [cx, base + 0.66, 0.4], s: 1.4, c: "#ffb347" });
    }
    const chips: Item[] = [];
    const cols = ["#c4283a", "#2f6fd6", "#1e8a4a", "#1a1a22", "#f0c15a"];
    for (let k = 0; k < 5; k++) for (let c = 0; c < 6 + (k % 3); c++) chips.push({ p: [-0.7 + k * 0.36, h + 0.0255 + c * 0.0185, 0.3], c: cols[k] });
    const glasses: Item[] = [];
    for (let k = 0; k < 4; k++) glasses.push({ p: [-0.55 + k * 0.37 + 0.02, h + 0.06, 0.08], c: "#e8b25a" });
    return { std, stems, candles, flames, halos, chips, glasses };
  }, [len, h]);
  return (
    <>
      <group position={[x, 0, z]} rotation={[0, ry, 0]}>
        <Boxes specs={std} roughness={0.55} />
        <Inst items={stems}>
          <cylinderGeometry args={[0.02, 0.025, 1, 6]} />
          <meshStandardMaterial {...BRASS} />
        </Inst>
        <Inst items={candles}>
          <cylinderGeometry args={[0.022, 0.022, 0.2, 8]} />
          <meshStandardMaterial color="#fff1d0" roughness={0.7} />
        </Inst>
        <Flames items={flames} />
        <Inst items={chips}>
          <cylinderGeometry args={[0.046, 0.046, 0.017, 14]} />
          <meshStandardMaterial roughness={0.5} />
        </Inst>
        <Inst items={glasses}>
          <cylinderGeometry args={[0.032, 0.026, 0.09, 10]} />
          <meshStandardMaterial roughness={0.15} emissive="#5a3a10" emissiveIntensity={0.5} />
        </Inst>
        <mesh position={[0.0, h + 0.13, 0.08]}>
          <cylinderGeometry args={[0.05, 0.08, 0.25, 10]} />
          <meshStandardMaterial color="#8a3a20" roughness={0.2} emissive="#3a1208" />
        </mesh>
      </group>
      <HaloAt x={x} z={z} ry={ry} items={halos} k={0.3} />
    </>
  );
}

/* ------------------------------------------------------------ piano */

const PIANO_BLACK = "#1a1422";

function pianoShape(inset = 0) {
  const s = new THREE.Shape();
  const i = inset;
  s.moveTo(-0.72 + i, 0);
  s.lineTo(0.72 - i, 0);
  s.lineTo(0.72 - i, 0.55);
  s.bezierCurveTo(0.72 - i, 1.2, 0.5, 1.7, 0.05, 2.05 - i);
  s.quadraticCurveTo(-0.38, 2.28 - i, -0.72 + i, 1.95 - i);
  s.lineTo(-0.72 + i, 0);
  return s;
}

/**
 * A grand piano. The origin is the middle of the keyboard's front edge on the floor, +z is where the pianist sits, the body runs
 * away toward -z and the lid is propped open on its right edge.
 */
export function Piano({ x, z, ry = 0 }: { x: number; z: number; ry?: number }) {
  const { body, lid, keys, blacks, std } = useMemo(() => {
    const body = new THREE.ExtrudeGeometry(pianoShape(), { depth: 0.3, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 1, curveSegments: 14 });
    body.rotateX(-Math.PI / 2);
    body.translate(0, 0.7, 0);
    const lid = new THREE.ExtrudeGeometry(pianoShape(0.03), { depth: 0.035, bevelEnabled: false, curveSegments: 14 });
    lid.rotateX(-Math.PI / 2);
    lid.translate(-0.69, 0, 0); // hinge on the right edge (x = +0.69 of the case)
    const keys: Item[] = [];
    const blacks: Item[] = [];
    const whiteN = 28;
    const kw = 1.3 / whiteN;
    for (let i = 0; i < whiteN; i++) {
      keys.push({ p: [-0.65 + kw * (i + 0.5), 0.862, 0.19], s: [kw - 0.002, 0.02, 0.3] });
      if ([0, 1, 3, 4, 5].includes(i % 7) && i < whiteN - 1) blacks.push({ p: [-0.65 + kw * (i + 1), 0.882, 0.11], s: [0.014, 0.022, 0.17] });
    }
    const std: BoxSpec[] = [
      { p: [0, 0.8, 0.17], s: [1.46, 0.1, 0.36], c: PIANO_BLACK }, // key slip
      { p: [0, 1.0, 0.04], s: [1.42, 0.02, 0.1], c: PIANO_BLACK },
      { p: [0, 1.2, 0.0], s: [0.62, 0.4, 0.02], c: PIANO_BLACK, rx: -0.3 }, // music desk
      { p: [0, 1.2, 0.012], s: [0.56, 0.34, 0.012], c: "#f3ead2", rx: -0.3 }, // the music
      { p: [-0.66, 0.35, 0.3], s: [0.09, 0.7, 0.09], c: PIANO_BLACK }, // legs
      { p: [0.66, 0.35, 0.3], s: [0.09, 0.7, 0.09], c: PIANO_BLACK },
      { p: [-0.42, 0.35, -1.7], s: [0.09, 0.7, 0.09], c: PIANO_BLACK },
      { p: [0, 0.07, 0.32], s: [0.3, 0.035, 0.13], c: GOLDC }, // pedals
      { p: [0, 0.3, 0.3], s: [0.05, 0.6, 0.03], c: GOLDC },
      { p: [0, 0.895, 0.36], s: [0.5, 0.014, 0.012], c: GOLDC }, // name plate
      // the bench
      { p: [0, 0.52, 0.98], s: [0.95, 0.09, 0.4], c: "#2a1a14" },
      { p: [0, 0.575, 0.98], s: [0.85, 0.03, 0.34], c: "#7d2638" },
      { p: [-0.4, 0.25, 0.85], s: [0.05, 0.5, 0.05], c: PIANO_BLACK },
      { p: [0.4, 0.25, 0.85], s: [0.05, 0.5, 0.05], c: PIANO_BLACK },
      { p: [-0.4, 0.25, 1.11], s: [0.05, 0.5, 0.05], c: PIANO_BLACK },
      { p: [0.4, 0.25, 1.11], s: [0.05, 0.5, 0.05], c: PIANO_BLACK },
    ];
    return { body, lid, keys, blacks, std };
  }, []);
  const halos = useMemo<Item[]>(() => [{ p: [0, 1.3, 0.2], s: 2.2, c: "#ffd9a0" }], []);
  return (
    <>
      <group position={[x, 0, z]} rotation={[0, ry, 0]}>
        <mesh geometry={body}>
          <meshStandardMaterial color={PIANO_BLACK} roughness={0.22} metalness={0.15} emissive="#0d0a14" />
        </mesh>
        <group position={[0.69, 1.0, 0]} rotation={[0, 0, -0.5]}>
          <mesh geometry={lid}>
            <meshStandardMaterial color={PIANO_BLACK} roughness={0.22} metalness={0.15} emissive="#0d0a14" />
          </mesh>
        </group>
        {/* the lid's prop stick */}
        <mesh position={[-0.42, 1.3, -0.9]}>
          <cylinderGeometry args={[0.012, 0.012, 0.58, 6]} />
          <meshStandardMaterial color={GOLDC} roughness={0.4} emissive="#4a3000" />
        </mesh>
        <Boxes specs={std} roughness={0.35} />
        <Inst items={keys}>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial color="#f6efdc" roughness={0.5} />
        </Inst>
        <Inst items={blacks}>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial color="#111" roughness={0.4} />
        </Inst>
      </group>
      <HaloAt x={x} z={z} ry={ry} items={halos} k={0.22} />
      <Blobs spots={[{ x: x + 0, z: z - 0.85, r: 1, w: 2.2, d: 3.0 }]} />
    </>
  );
}

/* ----------------------------------------------- tables and their props */

/** Low coffee tables with a few drinks on them: spots are world positions. */
export function LowTables({ spots }: { spots: { x: number; z: number; r: number }[] }) {
  const { tops, rims, drums, feet, glasses, bowls, candles, flames, halos } = useMemo(() => {
    const tops: Item[] = [];
    const rims: Item[] = [];
    const drums: Item[] = [];
    const feet: Item[] = [];
    const glasses: Item[] = [];
    const bowls: Item[] = [];
    const candles: Item[] = [];
    const flames: Item[] = [];
    const halos: Item[] = [];
    spots.forEach((t, i) => {
      tops.push({ p: [t.x, 0.4, t.z], s: [t.r, 1, t.r] });
      rims.push({ p: [t.x, 0.425, t.z], s: t.r, rx: Math.PI / 2 });
      drums.push({ p: [t.x, 0.2, t.z] });
      feet.push({ p: [t.x, 0.015, t.z], s: [t.r * 0.65, 1, t.r * 0.65] });
      for (const a of [0.6, 2.3]) glasses.push({ p: [t.x + Math.cos(a + i) * t.r * 0.5, 0.475, t.z + Math.sin(a + i) * t.r * 0.5] });
      bowls.push({ p: [t.x + Math.cos(4.2 + i) * t.r * 0.45, 0.505, t.z + Math.sin(4.2 + i) * t.r * 0.45] });
      candles.push({ p: [t.x, 0.49, t.z] });
      flames.push({ p: [t.x, 0.6, t.z] });
      halos.push({ p: [t.x, 0.7, t.z], s: 1.3, c: "#ffb347" });
    });
    return { tops, rims, drums, feet, glasses, bowls, candles, flames, halos };
  }, [spots]);
  return (
    <>
      <Inst items={tops}>
        <cylinderGeometry args={[1, 1, 0.05, 24]} />
        <meshStandardMaterial color="#2b1b14" roughness={0.3} />
      </Inst>
      <Inst items={rims}>
        <torusGeometry args={[1, 0.035, 6, 32]} />
        <meshStandardMaterial {...BRASS} />
      </Inst>
      <Inst items={drums}>
        <cylinderGeometry args={[0.2, 0.24, 0.36, 14]} />
        <meshStandardMaterial color="#3a2417" roughness={0.5} />
      </Inst>
      <Inst items={feet}>
        <cylinderGeometry args={[1, 1, 0.03, 20]} />
        <meshStandardMaterial {...BRASS} />
      </Inst>
      <Inst items={glasses}>
        <cylinderGeometry args={[0.034, 0.028, 0.09, 10]} />
        <meshStandardMaterial color="#e8b25a" roughness={0.15} emissive="#6a4210" emissiveIntensity={0.6} />
      </Inst>
      <Inst items={bowls}>
        <sphereGeometry args={[0.08, 10, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2]} />
        <meshStandardMaterial color="#efe2c4" roughness={0.4} side={THREE.DoubleSide} />
      </Inst>
      <Inst items={candles}>
        <cylinderGeometry args={[0.03, 0.03, 0.2, 8]} />
        <meshStandardMaterial color="#fff1d0" roughness={0.7} />
      </Inst>
      <Flames items={flames} />
      <Halos items={halos} k={0.3} />
      <Blobs spots={spots.map((t) => ({ x: t.x, z: t.z, r: t.r * 1.5 }))} />
    </>
  );
}

const CHIP_COLS = ["#c4283a", "#2f6fd6", "#1e8a4a", "#1a1a22", "#f0c15a", "#e8e0cc"];

/** Small felt-topped side tables around the rug, each with poker chips, a deck and a fan of cards. */
export function SideTables({ spots }: { spots: [number, number][] }) {
  const { tops, rims, stems, feet, chips, decks, cards, glass } = useMemo(() => {
    const r = rng(11);
    const tops: Item[] = [];
    const rims: Item[] = [];
    const stems: Item[] = [];
    const feet: Item[] = [];
    const chips: Item[] = [];
    const decks: Item[] = [];
    const cards: Item[] = [];
    const glass: Item[] = [];
    spots.forEach(([x, z], ti) => {
      tops.push({ p: [x, 0.76, z] });
      rims.push({ p: [x, 0.788, z], rx: Math.PI / 2 });
      stems.push({ p: [x, 0.37, z] });
      feet.push({ p: [x, 0.025, z] });
      for (let s = 0; s < 4; s++) {
        const a = (s / 4) * Math.PI * 2 + ti;
        const cx = x + Math.cos(a) * 0.27;
        const cz = z + Math.sin(a) * 0.27;
        const n = 4 + Math.floor(r() * 6);
        for (let c = 0; c < n; c++) chips.push({ p: [cx, 0.791 + c * 0.0125, cz], c: CHIP_COLS[(s + ti + (c > 5 ? 1 : 0)) % CHIP_COLS.length] });
      }
      decks.push({ p: [x - 0.02, 0.8, z + 0.02], ry: 0.5 + ti });
      for (let k = 0; k < 5; k++) cards.push({ p: [x + 0.06 + k * 0.018, 0.7875 + k * 0.0032, z - 0.05 + k * 0.012], ry: -0.6 + k * 0.3 + ti });
      glass.push({ p: [x + 0.08, 0.83, z + 0.16] });
    });
    return { tops, rims, stems, feet, chips, decks, cards, glass };
  }, [spots]);
  return (
    <>
      <Inst items={tops}>
        <cylinderGeometry args={[0.5, 0.5, 0.05, 24]} />
        <meshStandardMaterial color="#0f3a2a" roughness={0.9} />
      </Inst>
      <Inst items={rims}>
        <torusGeometry args={[0.5, 0.022, 6, 32]} />
        <meshStandardMaterial {...BRASS} />
      </Inst>
      <Inst items={stems}>
        <cylinderGeometry args={[0.05, 0.07, 0.72, 10]} />
        <meshStandardMaterial {...BRASS} />
      </Inst>
      <Inst items={feet}>
        <cylinderGeometry args={[0.24, 0.27, 0.05, 16]} />
        <meshStandardMaterial {...BRASS} />
      </Inst>
      <Inst items={chips}>
        <cylinderGeometry args={[0.04, 0.04, 0.012, 12]} />
        <meshStandardMaterial roughness={0.5} />
      </Inst>
      <Inst items={decks}>
        <boxGeometry args={[0.07, 0.03, 0.1]} />
        <meshStandardMaterial color="#8a1f2c" roughness={0.6} />
      </Inst>
      <Inst items={cards}>
        <boxGeometry args={[0.062, 0.003, 0.09]} />
        <meshStandardMaterial color="#f6efdc" roughness={0.6} />
      </Inst>
      <Inst items={glass}>
        <cylinderGeometry args={[0.032, 0.026, 0.09, 10]} />
        <meshStandardMaterial color="#e8b25a" roughness={0.15} emissive="#6a4210" emissiveIntensity={0.6} />
      </Inst>
      <Blobs spots={spots.map(([x, z]) => ({ x, z, r: 0.85 }))} />
    </>
  );
}

/* ------------------------------------------------------- torcheres */

/** Tall brass floor torcheres with a dish of fire on top (emissive flame, no light). */
export function Torcheres({ spots }: { spots: [number, number][] }) {
  const { stems, feet, dishes, flames, inner, halos } = useMemo(() => {
    const stems: Item[] = [];
    const feet: Item[] = [];
    const dishes: Item[] = [];
    const flames: Item[] = [];
    const inner: Item[] = [];
    const halos: Item[] = [];
    for (const [x, z] of spots) {
      feet.push({ p: [x, 0.04, z] });
      stems.push({ p: [x, 0.85, z] });
      dishes.push({ p: [x, 1.74, z] });
      flames.push({ p: [x, 1.98, z], s: [1, 1.4, 1] });
      inner.push({ p: [x, 1.9, z], s: [0.55, 0.9, 0.55] });
      halos.push({ p: [x, 1.95, z], s: 2.8, c: "#ff9a3a" });
    }
    return { stems, feet, dishes, flames, inner, halos };
  }, [spots]);
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  const mat2 = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (mat.current) mat.current.color.copy(_flame).multiplyScalar(2.0 + 0.5 * Math.sin(t * 7.0) + 0.25 * Math.sin(t * 19.0));
    if (mat2.current) mat2.current.color.set("#fff3b0").multiplyScalar(2.4 + 0.5 * Math.sin(t * 8.3 + 1.0));
  });
  return (
    <>
      <Inst items={feet}>
        <cylinderGeometry args={[0.24, 0.28, 0.08, 16]} />
        <meshStandardMaterial {...BRASS} />
      </Inst>
      <Inst items={stems}>
        <cylinderGeometry args={[0.035, 0.05, 1.7, 8]} />
        <meshStandardMaterial {...BRASS} />
      </Inst>
      <Inst items={dishes}>
        <cylinderGeometry args={[0.2, 0.07, 0.16, 14]} />
        <meshStandardMaterial {...BRASS} />
      </Inst>
      <Inst items={flames}>
        <coneGeometry args={[0.13, 0.4, 8]} />
        <meshBasicMaterial ref={mat} color={hdr("#ffb347", 2.0)} toneMapped={false} />
      </Inst>
      <Inst items={inner}>
        <coneGeometry args={[0.13, 0.4, 8]} />
        <meshBasicMaterial ref={mat2} color={hdr("#fff3b0", 2.4)} toneMapped={false} />
      </Inst>
      <Halos items={halos} k={0.4} />
      <Blobs spots={spots.map(([x, z]) => ({ x, z, r: 0.6 }))} />
    </>
  );
}

/* --------------------------------------------------------- pendants */

/** Hanging lamps: a cord from the ceiling, a brass cap, a cone shade and a glowing bulb. */
export function Pendants({ spots, ceiling }: { spots: { x: number; z: number; y: number; c: string }[]; ceiling: number }) {
  const { cords, caps, shades, bulbs, halos } = useMemo(() => {
    const cords: Item[] = [];
    const caps: Item[] = [];
    const shades: Item[] = [];
    const bulbs: Item[] = [];
    const halos: Item[] = [];
    for (const s of spots) {
      const top = s.y + 0.22;
      cords.push({ p: [s.x, (top + ceiling) / 2, s.z], s: [1, ceiling - top, 1] });
      caps.push({ p: [s.x, top + 0.02, s.z] });
      shades.push({ p: [s.x, s.y, s.z] });
      bulbs.push({ p: [s.x, s.y - 0.12, s.z], c: s.c });
      halos.push({ p: [s.x, s.y - 0.35, s.z], s: 3.0, c: s.c });
    }
    return { cords, caps, shades, bulbs, halos };
  }, [spots, ceiling]);
  return (
    <>
      <Inst items={cords}>
        <cylinderGeometry args={[0.012, 0.012, 1, 4]} />
        <meshStandardMaterial color="#2a170e" />
      </Inst>
      <Inst items={caps}>
        <cylinderGeometry args={[0.05, 0.08, 0.08, 8]} />
        <meshStandardMaterial {...BRASS} />
      </Inst>
      <Inst items={shades}>
        <cylinderGeometry args={[0.16, 0.5, 0.42, 20, 1, true]} />
        <meshStandardMaterial color="#7d2638" roughness={0.7} side={THREE.DoubleSide} emissive="#3a0f18" emissiveIntensity={0.7} />
      </Inst>
      <Inst items={bulbs}>
        <sphereGeometry args={[0.09, 10, 8]} />
        <meshBasicMaterial color={hdr("#ffe3b0", 2.2)} toneMapped={false} />
      </Inst>
      <Halos items={halos} k={0.5} />
    </>
  );
}

/* ------------------------------------------------------------- rugs */

/** A patterned rug lying on the floor (below the contact shadows, above the carpet). */
export function Rugs({ spots, w = 4.4, d = 6.6 }: { spots: { x: number; z: number }[]; w?: number; d?: number }) {
  const map = useMemo(() => loungeRug(), []);
  const items = useMemo<Item[]>(() => spots.map((s) => ({ p: [s.x, 0.012, s.z], rx: -Math.PI / 2, s: [w, d, 1] })), [spots, w, d]);
  return (
    <Inst items={items}>
      <planeGeometry args={[1, 1]} />
      <meshStandardMaterial map={map} roughness={0.95} polygonOffset polygonOffsetFactor={-1} />
    </Inst>
  );
}
