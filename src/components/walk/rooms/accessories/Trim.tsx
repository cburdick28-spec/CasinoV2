"use client";

import * as THREE from "three";
import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { GOLDC, Halos, Inst, bakeBoxes, hdr, type BoxSpec, type Item, type Vec3 } from "../kit";
import { at } from "./Furniture";
import { banner, clockFace, type Suit } from "./tex";

/** Wall and ceiling accessories that cost a few draw calls each: bunting, banners, wall clocks, neon and pixel art, bar-top props. */

const BRASS = { color: GOLDC, roughness: 0.4, metalness: 0.12, emissive: "#4a3000", emissiveIntensity: 0.6 } as const;

/* ----------------------------------------------------------- bunting */

export interface BuntingLine {
  a: Vec3;
  b: Vec3;
  /** How far the middle of the wire hangs below the straight line between a and b. */
  sag: number;
}

let flagGeo: THREE.ShapeGeometry | null = null;
function flagGeometry() {
  if (flagGeo) return flagGeo;
  const s = new THREE.Shape();
  s.moveTo(-0.16, 0);
  s.lineTo(0.16, 0);
  s.lineTo(0, -0.4);
  s.closePath();
  flagGeo = new THREE.ShapeGeometry(s);
  return flagGeo;
}

/** Strings of triangular flags hung from point to point (pillars, walls). The wire is a shallow parabola. */
export function Bunting({ lines, colors }: { lines: BuntingLine[]; colors: string[] }) {
  const { wire, flags, knots } = useMemo(() => {
    const tubes: THREE.BufferGeometry[] = [];
    const flags: Item[] = [];
    const knots: Item[] = [];
    let ci = 0;
    for (const l of lines) {
      const point = (t: number): THREE.Vector3 => new THREE.Vector3(l.a[0] + (l.b[0] - l.a[0]) * t, l.a[1] + (l.b[1] - l.a[1]) * t - l.sag * 4 * t * (1 - t), l.a[2] + (l.b[2] - l.a[2]) * t);
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 28; i++) pts.push(point(i / 28));
      tubes.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 56, 0.012, 4, false));
      knots.push({ p: l.a }, { p: l.b });
      const dx = l.b[0] - l.a[0];
      const dz = l.b[2] - l.a[2];
      const hor = Math.hypot(dx, dz);
      const len = Math.hypot(hor, l.b[1] - l.a[1]) + l.sag;
      const n = Math.max(4, Math.round(len / 0.5));
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        const p = point(t);
        const slope = Math.atan2(l.b[1] - l.a[1] - l.sag * 4 * (1 - 2 * t), hor);
        flags.push({ p: [p.x, p.y - 0.005, p.z], ry: -Math.atan2(dz, dx), rz: slope, c: colors[ci++ % colors.length] });
      }
    }
    return { wire: tubes.length ? mergeGeometries(tubes) : null, flags, knots };
  }, [lines, colors]);
  return (
    <>
      {wire && (
        <mesh geometry={wire}>
          <meshStandardMaterial color="#3a2417" roughness={0.8} />
        </mesh>
      )}
      <Inst items={knots}>
        <sphereGeometry args={[0.045, 8, 6]} />
        <meshStandardMaterial {...BRASS} />
      </Inst>
      <Inst items={flags}>
        <primitive object={flagGeometry()} attach="geometry" />
        <meshStandardMaterial roughness={0.85} side={THREE.DoubleSide} emissive="#ffffff" emissiveIntensity={0.08} />
      </Inst>
    </>
  );
}

/* ----------------------------------------------------------- banners */

export interface BannerSpot {
  /** Where the banner's rod meets the wall face. */
  x: number;
  z: number;
  /** Yaw of the wall's normal (the way the banner faces). */
  ry: number;
  suit: Suit;
  /** Height of the rod. */
  top: number;
  w?: number;
  h?: number;
}

/** Suit banners hung from a brass rod, like the flags in a tournament hall. The cloth is one textured plane with a swallow tail. */
export function Banners({ spots }: { spots: BannerSpot[] }) {
  const parts = useMemo(() => {
    const rods: Item[] = [];
    const finials: Item[] = [];
    const brackets: Item[] = [];
    const tassels: Item[] = [];
    const cloth: Item[][] = [[], [], [], []];
    for (const s of spots) {
      const w = s.w ?? 0.85;
      const h = s.h ?? w * 2.4;
      const place = (lx: number, ly: number, lz: number): Vec3 => {
        const [wx, wz] = at(s.x, s.z, s.ry, lx, lz);
        return [wx, ly, wz];
      };
      rods.push({ p: place(0, s.top + 0.03, 0.07), s: [1, w + 0.2, 1], ry: s.ry, rz: Math.PI / 2 });
      for (const sx of [-1, 1]) {
        finials.push({ p: place(sx * (w / 2 + 0.12), s.top + 0.03, 0.07) });
        brackets.push({ p: place(sx * (w / 2 - 0.05), s.top + 0.03, 0.035), ry: s.ry });
        tassels.push({ p: place(sx * (w / 2 - 0.05), s.top - h + 0.02, 0.1) });
      }
      cloth[s.suit].push({ p: place(0, s.top - h / 2, 0.085), s: [w, h, 1], ry: s.ry });
    }
    return { rods, finials, brackets, tassels, cloth };
  }, [spots]);
  const maps = useMemo(() => [banner(0), banner(1), banner(2), banner(3)], []);
  return (
    <>
      <Inst items={parts.rods}>
        <cylinderGeometry args={[0.018, 0.018, 1, 8]} />
        <meshStandardMaterial {...BRASS} />
      </Inst>
      <Inst items={parts.finials}>
        <sphereGeometry args={[0.04, 8, 6]} />
        <meshStandardMaterial {...BRASS} />
      </Inst>
      <Inst items={parts.brackets}>
        <boxGeometry args={[0.04, 0.05, 0.07]} />
        <meshStandardMaterial {...BRASS} />
      </Inst>
      <Inst items={parts.tassels}>
        <sphereGeometry args={[0.035, 8, 6]} />
        <meshStandardMaterial {...BRASS} />
      </Inst>
      {parts.cloth.map((items, i) => (
        <Inst key={i} items={items}>
          <planeGeometry args={[1, 1]} />
          <meshStandardMaterial map={maps[i]} transparent alphaTest={0.5} roughness={0.9} side={THREE.DoubleSide} emissive="#ffffff" emissiveMap={maps[i]} emissiveIntensity={0.3} />
        </Inst>
      ))}
    </>
  );
}

/* ------------------------------------------------------------ clocks */

const _sec = { off: null as number | null };

/** A brass wall clock with a real-time (local) second, minute and hour hand. Group origin sits on the wall face, +z out of the wall. */
export function WallClock({ position, ry, r = 0.55 }: { position: Vec3; ry: number; r?: number }) {
  const map = useMemo(() => clockFace(), []);
  const hour = useRef<THREE.Group>(null);
  const minute = useRef<THREE.Group>(null);
  const second = useRef<THREE.Group>(null);
  useFrame(() => {
    if (_sec.off === null) _sec.off = -new Date().getTimezoneOffset() * 60;
    const s = (Date.now() / 1000 + _sec.off) % 43200;
    if (second.current) second.current.rotation.z = -((Math.floor(s) % 60) / 60) * Math.PI * 2;
    if (minute.current) minute.current.rotation.z = -((s % 3600) / 3600) * Math.PI * 2;
    if (hour.current) hour.current.rotation.z = -(s / 43200) * Math.PI * 2;
  });
  const halos = useMemo<Item[]>(() => [{ p: [position[0] + Math.sin(ry) * 0.6, position[1], position[2] + Math.cos(ry) * 0.6], s: r * 3.2, c: "#ffd9a0" }], [position, ry, r]);
  return (
    <>
      <group position={position} rotation={[0, ry, 0]}>
        <mesh position={[0, 0, 0.03]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[r * 1.1, r * 1.1, 0.06, 28]} />
          <meshStandardMaterial color="#3a2417" roughness={0.6} />
        </mesh>
        <mesh position={[0, 0, 0.06]}>
          <torusGeometry args={[r * 1.06, r * 0.07, 8, 40]} />
          <meshStandardMaterial {...BRASS} />
        </mesh>
        <mesh position={[0, 0, 0.065]}>
          <circleGeometry args={[r * 1.02, 40]} />
          <meshStandardMaterial map={map} color="#cdbf9e" transparent roughness={0.7} emissive="#ffffff" emissiveMap={map} emissiveIntensity={0.12} />
        </mesh>
        <group ref={hour} position={[0, 0, 0.075]}>
          <mesh position={[0, r * 0.22, 0]}>
            <boxGeometry args={[r * 0.07, r * 0.5, 0.012]} />
            <meshStandardMaterial color="#1a1008" roughness={0.6} />
          </mesh>
        </group>
        <group ref={minute} position={[0, 0, 0.085]}>
          <mesh position={[0, r * 0.34, 0]}>
            <boxGeometry args={[r * 0.05, r * 0.74, 0.012]} />
            <meshStandardMaterial color="#1a1008" roughness={0.6} />
          </mesh>
        </group>
        <group ref={second} position={[0, 0, 0.095]}>
          <mesh position={[0, r * 0.3, 0]}>
            <boxGeometry args={[r * 0.02, r * 0.86, 0.01]} />
            <meshStandardMaterial color="#c4283a" roughness={0.6} />
          </mesh>
        </group>
        <mesh position={[0, 0, 0.1]}>
          <sphereGeometry args={[r * 0.06, 8, 6]} />
          <meshStandardMaterial {...BRASS} />
        </mesh>
      </group>
      <Halos items={halos} k={0.07} />
    </>
  );
}

/* ---------------------------------------------------------- neon art */

export type NeonKind = "heart" | "star" | "bolt" | "clover" | "horseshoe" | "cherry" | "diamond" | "spade";
export interface NeonPiece {
  kind: NeonKind;
  x: number;
  y: number;
  z: number;
  /** Yaw of the wall's normal. */
  ry: number;
  /** Height of the piece in metres. */
  s: number;
  c: string;
}

type Line = { pts: [number, number][]; closed?: boolean };

const circle = (cx: number, cy: number, r: number, n = 20): Line => ({ closed: true, pts: Array.from({ length: n }, (_, i) => [cx + Math.cos((i / n) * Math.PI * 2) * r, cy + Math.sin((i / n) * Math.PI * 2) * r] as [number, number]) });

/** Outlines in a unit box (-0.5..0.5). */
function outline(kind: NeonKind): Line[] {
  switch (kind) {
    case "heart": {
      const pts: [number, number][] = [];
      for (let i = 0; i < 48; i++) {
        const t = (i / 48) * Math.PI * 2;
        pts.push([(16 * Math.sin(t) ** 3) / 34, (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 34 + 0.04]);
      }
      return [{ pts, closed: true }];
    }
    case "spade": {
      const pts: [number, number][] = [];
      for (let i = 0; i < 40; i++) {
        const t = (i / 40) * Math.PI * 2;
        pts.push([(15 * Math.sin(t) ** 3) / 34, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 34 + 0.1]);
      }
      return [{ pts, closed: true }, { pts: [[-0.08, -0.5], [0, -0.3], [0.08, -0.5]], closed: true }];
    }
    case "star": {
      const pts: [number, number][] = [];
      for (let i = 0; i < 10; i++) {
        const a = Math.PI / 2 + (i / 10) * Math.PI * 2;
        const r = i % 2 ? 0.2 : 0.5;
        pts.push([Math.cos(a) * r, Math.sin(a) * r - 0.03]);
      }
      return [{ pts, closed: true }];
    }
    case "bolt":
      return [{ closed: true, pts: [[0.12, 0.5], [-0.26, -0.02], [-0.02, -0.02], [-0.14, -0.5], [0.28, 0.08], [0.04, 0.08], [0.26, 0.5]] }];
    case "diamond":
      return [{ closed: true, pts: [[0, 0.5], [0.34, 0], [0, -0.5], [-0.34, 0]] }, { closed: true, pts: [[0, 0.3], [0.18, 0], [0, -0.3], [-0.18, 0]] }];
    case "clover":
      return [circle(0, 0.2, 0.17), circle(-0.19, -0.03, 0.17), circle(0.19, -0.03, 0.17), { pts: [[0, -0.05], [0.02, -0.25], [0.1, -0.5]] }, { pts: [[0, -0.05], [-0.02, -0.25], [-0.1, -0.5]] }];
    case "cherry":
      return [circle(-0.17, -0.27, 0.15), circle(0.17, -0.32, 0.15), { pts: [[-0.17, -0.12], [-0.12, 0.1], [0.02, 0.4]] }, { pts: [[0.17, -0.17], [0.14, 0.1], [0.02, 0.4]] }, { pts: [[0.02, 0.4], [0.2, 0.5], [0.3, 0.35], [0.14, 0.34], [0.02, 0.4]] }];
    case "horseshoe": {
      const pts: [number, number][] = [];
      for (let i = 0; i <= 22; i++) {
        const a = Math.PI * 1.15 - (i / 22) * Math.PI * 1.3;
        pts.push([Math.cos(a) * 0.32, Math.sin(a) * 0.32 + 0.02]);
      }
      const inner: [number, number][] = [];
      for (let i = 22; i >= 0; i--) {
        const a = Math.PI * 1.15 - (i / 22) * Math.PI * 1.3;
        inner.push([Math.cos(a) * 0.17, Math.sin(a) * 0.17 + 0.02]);
      }
      return [{ pts: [...pts, ...inner], closed: true }];
    }
  }
}

const _up = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _o = new THREE.Vector3();
const _ones = new THREE.Vector3(1, 1, 1);

/** Lines -> thin cylinders and joint balls, baked into one geometry with a colour attribute. */
function neonGeometry(lines: Line[], size: number, radius: number, color: THREE.Color, placement: THREE.Matrix4): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const paint = (g: THREE.BufferGeometry) => {
    const n = g.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      arr[i * 3] = color.r;
      arr[i * 3 + 1] = color.g;
      arr[i * 3 + 2] = color.b;
    }
    g.setAttribute("color", new THREE.BufferAttribute(arr, 3));
    g.deleteAttribute("uv");
    g.deleteAttribute("normal");
    g.applyMatrix4(placement);
    return g;
  };
  for (const ln of lines) {
    const n = ln.pts.length;
    const segs = ln.closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const p0 = ln.pts[i];
      const p1 = ln.pts[(i + 1) % n];
      _a.set(p0[0] * size, p0[1] * size, 0);
      _b.set(p1[0] * size, p1[1] * size, 0);
      const len = _a.distanceTo(_b);
      if (len < 1e-4) continue;
      const g = new THREE.CylinderGeometry(radius, radius, len, 5, 1, true);
      _q.setFromUnitVectors(_up, _b.clone().sub(_a).normalize());
      g.applyMatrix4(_m.compose(_o.copy(_a).add(_b).multiplyScalar(0.5), _q, _ones));
      out.push(paint(g));
      const j = new THREE.SphereGeometry(radius * 1.08, 5, 4);
      j.translate(_a.x, _a.y, _a.z);
      out.push(paint(j));
    }
  }
  return out;
}

/** Neon line-art on a dark plaque with a glowing border, for the walls of the Slots Hall. One mesh for all plaques, one for all tubes. */
export function NeonArt({ pieces, k = 2.2 }: { pieces: NeonPiece[]; k?: number }) {
  const { tubes, plates, frames, halos } = useMemo(() => {
    const tubeParts: THREE.BufferGeometry[] = [];
    const plateSpecs: BoxSpec[] = [];
    const frameSpecs: BoxSpec[] = [];
    const halos: Item[] = [];
    const place = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const euler = new THREE.Euler();
    for (const p of pieces) {
      const nx = Math.sin(p.ry);
      const nz = Math.cos(p.ry);
      quat.setFromEuler(euler.set(0, p.ry, 0));
      pos.set(p.x + nx * 0.085, p.y, p.z + nz * 0.085);
      place.compose(pos, quat, _ones);
      tubeParts.push(...neonGeometry(outline(p.kind), p.s, 0.018 + p.s * 0.012, hdr(p.c, k).clone(), place));
      const w = p.s * 0.95;
      const h = p.s * 1.15;
      const fw = w + 0.1;
      const fh = h + 0.1;
      const at3 = (lx: number, ly: number, lz: number): Vec3 => [p.x + nx * lz + nz * lx, p.y + ly, p.z + nz * lz - nx * lx];
      plateSpecs.push({ p: at3(0, 0, 0.025), s: [fw + 0.1, fh + 0.1, 0.05], c: GOLDC, ry: p.ry });
      plateSpecs.push({ p: at3(0, 0, 0.0325), s: [fw, fh, 0.065], c: "#170d22", ry: p.ry });
      const t = 0.025;
      const c = hdr(p.c, 1.6);
      for (const [lx, ly, sx, sy] of [[0, fh / 2 - 0.02, fw - 0.04, t], [0, -fh / 2 + 0.02, fw - 0.04, t], [-fw / 2 + 0.02, 0, t, fh - 0.04], [fw / 2 - 0.02, 0, t, fh - 0.04]] as [number, number, number, number][]) {
        frameSpecs.push({ p: at3(lx, ly, 0.072), s: [sx, sy, 0.012], c, ry: p.ry });
      }
      halos.push({ p: at3(0, 0, 0.3), s: p.s * 2.4, c: p.c });
    }
    return { tubes: tubeParts.length ? mergeGeometries(tubeParts) : null, plates: bakeBoxes(plateSpecs), frames: bakeBoxes(frameSpecs), halos };
  }, [pieces, k]);
  return (
    <>
      {plates && (
        <mesh geometry={plates}>
          <meshStandardMaterial vertexColors roughness={0.6} />
        </mesh>
      )}
      {frames && (
        <mesh geometry={frames}>
          <meshBasicMaterial vertexColors toneMapped={false} />
        </mesh>
      )}
      {tubes && (
        <mesh geometry={tubes}>
          <meshBasicMaterial vertexColors toneMapped={false} />
        </mesh>
      )}
      <Halos items={halos} k={0.3} />
    </>
  );
}

/* --------------------------------------------------------- pixel art */

export const SPRITES = {
  invader: ["..#.....#..", "...#...#...", "..#######..", ".##.###.##.", "###########", "#.#######.#", "#.#.....#.#", "...##.##..."],
  heart: [".##...##.", "####.####", "#########", "#########", ".#######.", "..#####..", "...###...", "....#...."],
  rocket: ["...#...", "..###..", "..###..", ".#####.", ".#####.", ".#####.", "#######", "#.###.#", "#.###.#", "..#.#.."],
  coin: ["..####..", ".#....#.", "#..##..#", "#.####.#", "#.####.#", "#..##..#", ".#....#.", "..####.."],
} as const;
export type SpriteKind = keyof typeof SPRITES;
export interface SpriteSpot {
  kind: SpriteKind;
  x: number;
  y: number;
  z: number;
  ry: number;
  /** Side of one pixel in metres. */
  px: number;
  c: string;
}

/** Chunky neon pixel sprites on dark plaques (the arcade's wall art). Baked into two meshes: plaques and glowing pixels. */
export function PixelArt({ sprites, k = 2.1 }: { sprites: SpriteSpot[]; k?: number }) {
  const { plates, pixels, halos } = useMemo(() => {
    const plateSpecs: BoxSpec[] = [];
    const pixelSpecs: BoxSpec[] = [];
    const halos: Item[] = [];
    for (const s of sprites) {
      const rows = SPRITES[s.kind];
      const h = rows.length;
      const w = rows[0].length;
      const nx = Math.sin(s.ry);
      const nz = Math.cos(s.ry);
      const at3 = (lx: number, ly: number, lz: number): Vec3 => [s.x + nx * lz + nz * lx, s.y + ly, s.z + nz * lz - nx * lx];
      const pw = (w + 2) * s.px;
      const ph = (h + 2) * s.px;
      plateSpecs.push({ p: at3(0, 0, 0.025), s: [pw + 0.1, ph + 0.1, 0.05], c: GOLDC, ry: s.ry });
      plateSpecs.push({ p: at3(0, 0, 0.0325), s: [pw, ph, 0.065], c: "#0a1c26", ry: s.ry });
      const c = hdr(s.c, k);
      rows.forEach((row, j) => {
        for (let i = 0; i < w; i++) {
          if (row[i] !== "#") continue;
          pixelSpecs.push({ p: at3((-w / 2 + i + 0.5) * s.px, (h / 2 - j - 0.5) * s.px, 0.08), s: [s.px * 0.86, s.px * 0.86, 0.03], c, ry: s.ry });
        }
      });
      halos.push({ p: at3(0, 0, 0.3), s: Math.max(pw, ph) * 1.9, c: s.c });
    }
    return { plates: bakeBoxes(plateSpecs), pixels: bakeBoxes(pixelSpecs), halos };
  }, [sprites, k]);
  return (
    <>
      {plates && (
        <mesh geometry={plates}>
          <meshStandardMaterial vertexColors roughness={0.6} />
        </mesh>
      )}
      {pixels && (
        <mesh geometry={pixels}>
          <meshBasicMaterial vertexColors toneMapped={false} />
        </mesh>
      )}
      <Halos items={halos} k={0.3} />
    </>
  );
}

/* ---------------------------------------------------------- bar tops */

export interface BarTopSpot {
  x: number;
  z: number;
  ry: number;
  len: number;
}

/** Tumblers, an ice bucket, nut bowls, a menu card and two glowing table lamps on top of a kit Bar counter (its top is at y 1.18). */
export function BarTops({ bars }: { bars: BarTopSpot[] }) {
  const parts = useMemo(() => {
    const glasses: Item[] = [];
    const buckets: Item[] = [];
    const necks: Item[] = [];
    const bowls: Item[] = [];
    const menus: Item[] = [];
    const bases: Item[] = [];
    const shades: Item[] = [];
    const bulbs: Item[] = [];
    const halos: Item[] = [];
    const TOP = 1.18;
    for (const b of bars) {
      const put = (lx: number, y: number, lz: number): Vec3 => {
        const [wx, wz] = at(b.x, b.z, b.ry, lx, lz);
        return [wx, y, wz];
      };
      const n = Math.max(3, Math.floor(b.len / 0.85));
      for (let i = 0; i < n; i++) {
        const lx = -b.len / 2 + 0.6 + (i * (b.len - 1.2)) / Math.max(1, n - 1);
        glasses.push({ p: put(lx, TOP + 0.045, 0.3 + (i % 2) * 0.06) });
        if (i % 2) glasses.push({ p: put(lx + 0.1, TOP + 0.045, 0.24) });
      }
      for (const sx of [-1, 1]) {
        buckets.push({ p: put(sx * b.len * 0.2, TOP + 0.1, 0.05), c: "#f0c15a" });
        necks.push({ p: put(sx * b.len * 0.2 + 0.03, TOP + 0.27, 0.05), c: "#2a6a42" });
        bowls.push({ p: put(-sx * b.len * 0.08, TOP + 0.05, 0.16) });
        bases.push({ p: put(sx * b.len * 0.38, TOP + 0.06, 0.0) });
        shades.push({ p: put(sx * b.len * 0.38, TOP + 0.3, 0.0) });
        bulbs.push({ p: put(sx * b.len * 0.38, TOP + 0.25, 0.0) });
        halos.push({ p: put(sx * b.len * 0.38, TOP + 0.3, 0.0), s: 1.4, c: "#ffc27a" });
      }
      menus.push({ p: put(0.05, TOP + 0.09, 0.32), ry: b.ry });
    }
    return { glasses, buckets, necks, bowls, menus, bases, shades, bulbs, halos };
  }, [bars]);
  return (
    <>
      <Inst items={parts.glasses}>
        <cylinderGeometry args={[0.034, 0.028, 0.09, 10]} />
        <meshStandardMaterial color="#e8b25a" roughness={0.15} emissive="#6a4210" emissiveIntensity={0.6} />
      </Inst>
      <Inst items={parts.buckets}>
        <cylinderGeometry args={[0.11, 0.08, 0.2, 12]} />
        <meshStandardMaterial roughness={0.35} metalness={0.12} emissive="#4a3000" emissiveIntensity={0.5} />
      </Inst>
      <Inst items={parts.necks}>
        <cylinderGeometry args={[0.022, 0.032, 0.22, 8]} />
        <meshStandardMaterial roughness={0.2} emissive="#0a2a14" />
      </Inst>
      <Inst items={parts.bowls}>
        <sphereGeometry args={[0.09, 10, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2]} />
        <meshStandardMaterial color="#efe2c4" roughness={0.4} side={THREE.DoubleSide} />
      </Inst>
      <Inst items={parts.menus}>
        <boxGeometry args={[0.12, 0.16, 0.012]} />
        <meshStandardMaterial color="#f6efdc" roughness={0.7} />
      </Inst>
      <Inst items={parts.bases}>
        <cylinderGeometry args={[0.05, 0.07, 0.12, 10]} />
        <meshStandardMaterial {...BRASS} />
      </Inst>
      <Inst items={parts.shades}>
        <cylinderGeometry args={[0.07, 0.14, 0.2, 14, 1, true]} />
        <meshStandardMaterial color="#8a1f2c" roughness={0.7} side={THREE.DoubleSide} emissive="#5a1016" emissiveIntensity={0.9} />
      </Inst>
      <Inst items={parts.bulbs}>
        <sphereGeometry args={[0.05, 8, 6]} />
        <meshBasicMaterial color={hdr("#ffe3b0", 2.0)} toneMapped={false} />
      </Inst>
      <Halos items={parts.halos} k={0.35} />
    </>
  );
}
