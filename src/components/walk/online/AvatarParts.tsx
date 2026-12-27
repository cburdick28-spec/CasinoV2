"use client";

import { useMemo, useRef, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { AvatarConfig } from "@/lib/avatar";

/** Material shorthand so the part models below stay readable. */
export function M({ c, r = 0.55, m = 0.05, e, ei = 1, t, o, ds }: { c: string; r?: number; m?: number; e?: string; ei?: number; t?: boolean; o?: number; ds?: boolean }) {
  // The world has no environment map, so a fully metallic material renders black. "Metal" items get a softer metalness
  // plus a faint glow of their own colour, which keeps gold looking like gold under plain lights.
  const metal = m > 0.4;
  const metalness = metal ? 0.45 : m;
  const emissive = e ?? (metal ? c : "#000000");
  const intensity = e ? ei : metal ? 0.28 : 0;
  return (
    <meshStandardMaterial
      color={c}
      roughness={r}
      metalness={metalness}
      emissive={emissive}
      emissiveIntensity={intensity}
      transparent={t}
      opacity={o ?? 1}
      toneMapped={!e}
      side={ds ? THREE.DoubleSide : THREE.FrontSide}
      depthWrite={!t}
    />
  );
}

const GOLD = "#f2c14e";
const cone = (n: number) => Array.from({ length: n }, (_, i) => i);
type V3 = [number, number, number];

/** A darker (k < 1) or lighter shade of a hex colour. */
const shade = (hex: string, k: number) => "#" + new THREE.Color(hex).multiplyScalar(k).getHexString();

/* ------------------------------ body surfaces ------------------------------ */

/** Torso profile (radius, height above the hips), turned into a smooth waist-chest-shoulder lathe by Avatar3D. */
export const TORSO_PROFILE: [number, number][] = [
  [0.0, 0.0],
  [0.162, 0.0],
  [0.182, 0.05],
  [0.158, 0.22],
  [0.185, 0.38],
  [0.205, 0.47],
  [0.185, 0.54],
  [0.1, 0.585],
  [0.0, 0.6],
];
/** Height of the torso's bottom edge, in the upper-body frame that Avatar3D builds everything above the hips in. */
export const TORSO_BASE = 0.88;
/** The torso is squashed front to back by this much. */
export const TORSO_DEPTH = 0.74;

/** Half-width of the torso at height y (upper-body frame). */
export function torsoR(y: number): number {
  const ly = y - TORSO_BASE;
  const P = TORSO_PROFILE;
  if (ly <= 0) return P[1][0];
  for (let i = 1; i < P.length; i++) {
    if (ly <= P[i][1]) {
      const t = (ly - P[i - 1][1]) / (P[i][1] - P[i - 1][1]);
      return P[i - 1][0] + (P[i][0] - P[i - 1][0]) * t;
    }
  }
  return 0;
}

/** Distance from the torso's centre line to its front surface at (x, y), plus `off`. `flare` is the jacket's bulk (1 = bare). */
export function torsoZ(x: number, y: number, flare = 1, off = 0): number {
  const X = torsoR(y) * flare;
  if (Math.abs(x) >= X) return off;
  return TORSO_DEPTH * X * Math.sqrt(1 - (x / X) * (x / X)) + off;
}

/** How far the chest surface leans (radians, about x) at height y, so flat discs sit flush on it. */
const chestTilt = (y: number, flare = 1) => Math.atan((torsoZ(0, y + 0.02, flare) - torsoZ(0, y - 0.02, flare)) / 0.04);

/** Point on the head's front surface (head-local, y up): the head is an ellipsoid of 0.15 x 0.165 x 0.153. */
export const faceZ = (x: number, y: number) => 0.153 * Math.sqrt(Math.max(0, 1 - (x / 0.15) ** 2 - (y / 0.165) ** 2));

const UP = new THREE.Vector3(0, 1, 0);

/** A straight bar between two points: round (r) or a flat strip (w x t). */
function Rod({ a, b, r = 0.006, w, t, seg = 6, children }: { a: V3; b: V3; r?: number; w?: number; t?: number; seg?: number; children: ReactNode }) {
  const A = new THREE.Vector3(a[0], a[1], a[2]);
  const B = new THREE.Vector3(b[0], b[1], b[2]);
  const dir = B.clone().sub(A);
  const len = dir.length();
  const mid = A.clone().add(B).multiplyScalar(0.5);
  const q = new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize());
  return (
    <mesh position={mid} quaternion={q}>
      {w !== undefined ? <boxGeometry args={[w, len, t ?? 0.01]} /> : <cylinderGeometry args={[r, r, len, seg]} />}
      {children}
    </mesh>
  );
}

/**
 * A flat panel that lies on the torso's front (or back) surface instead of floating in front of it. It spans heights
 * y0..y1; at the bottom it covers x in [bl, br], at the top [tl, tr] (so lapels and ties can taper).
 */
function TorsoPatch({ y0, y1, bl, br, tl, tr, flare = 1, off = 0.006, nx = 4, ny = 3, back = false, children }: { y0: number; y1: number; bl: number; br: number; tl: number; tr: number; flare?: number; off?: number; nx?: number; ny?: number; back?: boolean; children: ReactNode }) {
  const geo = useMemo(() => {
    const g = new THREE.PlaneGeometry(1, 1, nx, ny);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) + 0.5;
      const v = p.getY(i) + 0.5;
      const y = y0 + (y1 - y0) * v;
      const xl = bl + (tl - bl) * v;
      const xr = br + (tr - br) * v;
      const x = xl + (xr - xl) * u;
      const z = torsoZ(x, y, flare, off);
      p.setXYZ(i, x, y, back ? -z : z);
    }
    g.computeVertexNormals();
    return g;
  }, [y0, y1, bl, br, tl, tr, flare, off, nx, ny, back]);
  return <mesh geometry={geo}>{children}</mesh>;
}

/** A strap that runs over the shoulder at x, hugging the torso from the back (yBack) to the chest (yFront). */
function Strap({ x, w = 0.04, yBack, yFront, flare = 1, off = 0.007, color }: { x: number; w?: number; yBack: number; yFront: number; flare?: number; off?: number; color: string }) {
  const geo = useMemo(() => {
    // shoulder top at this x: where the torso's half-width shrinks to |x|
    let top = 1.3;
    while (top < 1.5 && torsoR(top) * flare > Math.abs(x) + 0.004) top += 0.002;
    const pts: [number, number][] = [];
    for (let y = yBack; y < top - 0.012; y += 0.02) pts.push([y, -torsoZ(x, y, flare, off)]);
    pts.push([top + off, -0.012], [top + off, 0.012]);
    for (let y = top - 0.012; y > yFront; y -= 0.02) pts.push([y, torsoZ(x, y, flare, off)]);
    pts.push([yFront, torsoZ(x, yFront, flare, off)]);
    const pos: number[] = [];
    const idx: number[] = [];
    pts.forEach(([y, z], i) => {
      pos.push(x - w / 2, y, z, x + w / 2, y, z);
      if (i > 0) {
        const a = (i - 1) * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }, [x, w, yBack, yFront, flare, off]);
  return (
    <mesh geometry={geo}>
      <M c={color} r={0.8} ds />
    </mesh>
  );
}

/** A band hugging the torso between two heights (jacket hems, collars). */
function TorsoBand({ y0, y1, flare, color, grow = 0.006, r = 0.85 }: { y0: number; y1: number; flare: number; color: string; grow?: number; r?: number }) {
  return (
    <mesh position={[0, (y0 + y1) / 2, 0]} scale={[1, 1, TORSO_DEPTH]}>
      <cylinderGeometry args={[torsoR(y1) * flare + grow, torsoR(y0) * flare + grow, y1 - y0, 28]} />
      <M c={color} r={r} />
    </mesh>
  );
}

/* ---------------------------------- hair ---------------------------------- */

type HatKind = "none" | "dome" | "brim" | "crown" | "band" | "float";
const HAT_KIND: Record<string, HatKind> = { cap: "dome", beanie: "dome", cowboy: "brim", tophat: "brim", wizard: "brim", crown: "crown", headphones: "band", halo: "float" };
const hatKind = (id: string): HatKind => HAT_KIND[id] ?? "none";

function HairCap({ color, size = 0.16 }: { color: string; size?: number }) {
  return (
    <mesh position={[0, 0.015, -0.01]} rotation={[-0.35, 0, 0]} scale={[1, 1.08, 1.04]} castShadow>
      <sphereGeometry args={[size, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.58]} />
      <M c={color} r={0.85} />
    </mesh>
  );
}

/**
 * Hair. Tall styles (spikes, mohawk, bun, afro) would punch through a hat, so under any hat they shrink to a cap of hair
 * (afro: a flattened puff that pokes out around the hat's rim, bun: a low bun at the back of the head).
 */
export function Hair({ style, color, hat = "none" }: { style: string; color: string; hat?: string }) {
  const kind = hatKind(hat);
  const covered = kind === "dome" || kind === "brim" || kind === "crown";
  const flat = covered || kind === "band";
  switch (style) {
    case "bald":
      return null;
    case "short":
      return <HairCap color={color} />;
    case "long":
      return (
        <group>
          <HairCap color={color} size={0.165} />
          <mesh position={[0, -0.1, -0.085]} castShadow>
            <capsuleGeometry args={[0.13, 0.24, 6, 14]} />
            <M c={color} r={0.85} />
          </mesh>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[s * 0.135, -0.07, 0.0]}>
              <capsuleGeometry args={[0.03, 0.2, 4, 8]} />
              <M c={color} r={0.85} />
            </mesh>
          ))}
        </group>
      );
    case "spiky":
      if (flat) return <HairCap color={color} />;
      return (
        <group>
          <HairCap color={color} />
          {cone(7).map((i) => {
            const a = (i / 7) * Math.PI * 2;
            const rad = i === 0 ? 0 : 0.085;
            return (
              <mesh key={i} position={[Math.sin(a) * rad, 0.17 + (i === 0 ? 0.04 : 0), Math.cos(a) * rad - 0.02]} rotation={[Math.cos(a) * 0.5, 0, -Math.sin(a) * 0.5]}>
                <coneGeometry args={[0.045, 0.14, 6]} />
                <M c={color} r={0.85} />
              </mesh>
            );
          })}
        </group>
      );
    case "ponytail":
      return (
        <group>
          <HairCap color={color} />
          <mesh position={[0, 0.0, -0.16]}>
            <torusGeometry args={[0.025, 0.012, 6, 12]} />
            <M c="#d94fa0" />
          </mesh>
          <mesh position={[0, -0.1, -0.2]} rotation={[0.35, 0, 0]} castShadow>
            <capsuleGeometry args={[0.04, 0.22, 6, 10]} />
            <M c={color} r={0.85} />
          </mesh>
        </group>
      );
    case "bun":
      if (flat)
        return (
          <group>
            <HairCap color={color} />
            <mesh position={[0, -0.035, -0.16]} castShadow>
              <sphereGeometry args={[0.06, 14, 12]} />
              <M c={color} r={0.85} />
            </mesh>
          </group>
        );
      return (
        <group>
          <HairCap color={color} />
          <mesh position={[0, 0.2, -0.06]} castShadow>
            <sphereGeometry args={[0.07, 16, 16]} />
            <M c={color} r={0.85} />
          </mesh>
        </group>
      );
    case "mohawk":
      if (flat) return <HairCap color={color} size={0.157} />;
      return (
        <group>
          <HairCap color={color} size={0.157} />
          {cone(11).map((i) => {
            const a = -1.0 + (i / 10) * 2.3; // front to back over the top of the head
            const h = 0.21 - Math.abs(i - 5) * 0.012;
            return (
              <mesh key={i} position={[0, Math.cos(a) * (0.165 + h / 2 - 0.02) + 0.01, -Math.sin(a) * (0.165 + h / 2 - 0.02)]} rotation={[-a, 0, 0]} scale={[0.55, 1, 1.3]} castShadow>
                <coneGeometry args={[0.04, h, 6]} />
                <M c={color} r={0.7} />
              </mesh>
            );
          })}
        </group>
      );
    case "afro":
      if (covered)
        return (
          <mesh position={[0, -0.02, -0.09]} scale={[1, 0.65, 1]} castShadow>
            <sphereGeometry args={[0.215, 20, 18]} />
            <M c={color} r={1} />
          </mesh>
        );
      return (
        <mesh position={[0, 0.08, -0.07]} castShadow>
          <sphereGeometry args={[0.215, 20, 18]} />
          <M c={color} r={1} />
        </mesh>
      );
    default:
      return <HairCap color={color} />;
  }
}

/* ----------------------------------- hats ---------------------------------- */

/** A cowboy brim: a ring with the sides curled up and the front and back dipped. Lies in y = 0, centred. */
function CowboyBrim() {
  const geo = useMemo(() => {
    const R = 0.29;
    const g = new THREE.RingGeometry(0.15, R, 48, 5);
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const rx = p.getX(i) / R;
      const rz = p.getZ(i) / R;
      p.setY(i, 0.055 * rx * rx - 0.02 * rz * rz);
    }
    g.computeVertexNormals();
    return g;
  }, []);
  return (
    <mesh geometry={geo}>
      <M c="#8a5a2b" r={0.8} ds />
    </mesh>
  );
}

export function Hat({ id, shirt, hair = "short" }: { id: string; shirt: string; hair?: string }) {
  switch (id) {
    case "cap":
      return (
        <group rotation={[0.05, 0, 0]}>
          <mesh scale={[1, 1.06, 1.06]} castShadow>
            <sphereGeometry args={[0.19, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.36]} />
            <M c={shirt} r={0.6} />
          </mesh>
          <mesh position={[0, 0.09, 0.15]} rotation={[0.2, 0, 0]}>
            <cylinderGeometry args={[0.14, 0.17, 0.016, 28, 1, false, -Math.PI / 2, Math.PI]} />
            <M c={shirt} r={0.6} />
          </mesh>
          <mesh position={[0, 0.2, -0.01]}>
            <sphereGeometry args={[0.018, 8, 8]} />
            <M c="#e9e9ef" />
          </mesh>
        </group>
      );
    case "beanie":
      return (
        <group>
          <mesh scale={[1, 1.06, 1.06]} castShadow>
            <sphereGeometry args={[0.19, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.4]} />
            <M c="#3b5bdb" r={0.95} />
          </mesh>
          <mesh position={[0, 0.066, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.18, 0.026, 10, 32]} />
            <M c="#2f46ad" r={0.95} />
          </mesh>
          <mesh position={[0, 0.215, 0]}>
            <sphereGeometry args={[0.04, 12, 12]} />
            <M c="#e9e9ef" r={1} />
          </mesh>
        </group>
      );
    case "cowboy":
      return (
        <group position={[0, 0.1, 0]}>
          <CowboyBrim />
          {/* crown, a little pinched at the top, and the band around its base */}
          <mesh position={[0, 0.065, 0]}>
            <cylinderGeometry args={[0.105, 0.15, 0.15, 28]} />
            <M c="#8a5a2b" r={0.8} />
          </mesh>
          <mesh position={[0, 0.02, 0]}>
            <cylinderGeometry args={[0.1405, 0.1495, 0.034, 28, 1, true]} />
            <M c="#2b1d10" r={0.7} />
          </mesh>
        </group>
      );
    case "headphones": {
      // over a big afro the whole set grows so the band and cups sit outside the hair
      const afro = hair === "afro";
      return (
        <group position={[0, afro ? 0.07 : 0.02, 0]} scale={afro ? 1.3 : 1}>
          <mesh>
            <torusGeometry args={[0.175, 0.016, 8, 32, Math.PI]} />
            <M c="#1d1f27" r={0.4} m={0.4} />
          </mesh>
          {[-1, 1].map((s) => (
            <group key={s} position={[s * 0.175, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
              <mesh>
                <cylinderGeometry args={[0.06, 0.06, 0.05, 20]} />
                <M c="#1d1f27" r={0.35} m={0.4} />
              </mesh>
              {/* glowing disc on the outer face */}
              <mesh position={[0, -s * 0.026, 0]}>
                <cylinderGeometry args={[0.04, 0.04, 0.008, 20]} />
                <M c="#22d3ee" e="#22d3ee" ei={1.6} />
              </mesh>
            </group>
          ))}
        </group>
      );
    }
    case "tophat":
      return (
        <group position={[0, 0.14, 0]}>
          <mesh>
            <cylinderGeometry args={[0.21, 0.21, 0.018, 28]} />
            <M c="#14141c" r={0.3} m={0.2} />
          </mesh>
          <mesh position={[0, 0.12, 0]}>
            <cylinderGeometry args={[0.125, 0.135, 0.23, 28]} />
            <M c="#14141c" r={0.3} m={0.2} />
          </mesh>
          <mesh position={[0, 0.04, 0]}>
            <cylinderGeometry args={[0.138, 0.138, 0.045, 28]} />
            <M c="#c1273a" r={0.4} />
          </mesh>
        </group>
      );
    case "wizard":
      return (
        <group position={[0, 0.12, 0]}>
          <mesh>
            <cylinderGeometry args={[0.26, 0.26, 0.012, 32]} />
            <M c="#3b1f7a" r={0.7} />
          </mesh>
          {/* the floppy cone, with its stars stuck on its surface */}
          <group position={[0, 0.2, -0.03]} rotation={[-0.18, 0, 0]}>
            <mesh>
              <coneGeometry args={[0.16, 0.42, 24]} />
              <M c="#4b2a9a" r={0.7} />
            </mesh>
            {cone(5).map((i) => {
              const y = -0.13 + i * 0.07;
              const rad = (0.16 * (0.21 - y)) / 0.42 + 0.004;
              const a = 0.6 + i * 1.7;
              return (
                <mesh key={i} position={[Math.sin(a) * rad, y, Math.cos(a) * rad]} rotation={[0, a, 0]}>
                  <octahedronGeometry args={[0.016]} />
                  <M c={GOLD} e={GOLD} ei={1.8} />
                </mesh>
              );
            })}
          </group>
        </group>
      );
    case "halo":
      return (
        <mesh position={[0, 0.34, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.13, 0.016, 10, 36]} />
          <M c={GOLD} e={GOLD} ei={2.2} />
        </mesh>
      );
    case "crown":
      return (
        <group position={[0, 0.115, 0]}>
          {/* the band, wide enough to ring the hair */}
          <mesh>
            <cylinderGeometry args={[0.152, 0.16, 0.075, 30, 1, true]} />
            <M c={GOLD} m={0.95} r={0.2} ds />
          </mesh>
          <mesh position={[0, -0.0375, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.16, 0.008, 6, 30]} />
            <M c={GOLD} m={0.95} r={0.2} />
          </mesh>
          {cone(5).map((i) => {
            const a = (i / 5) * Math.PI * 2;
            const jewel = ["#e11d48", "#2f8fd8", "#22c55e"][i % 3];
            return (
              <group key={i} position={[Math.sin(a) * 0.153, 0.0375, Math.cos(a) * 0.153]}>
                <mesh position={[0, 0.05, 0]}>
                  <coneGeometry args={[0.035, 0.1, 5]} />
                  <M c={GOLD} m={0.95} r={0.2} />
                </mesh>
                <mesh position={[0, 0.108, 0]}>
                  <sphereGeometry args={[0.014, 8, 8]} />
                  <M c={jewel} e={jewel} ei={1.2} />
                </mesh>
                {/* a gem set in the band under each point */}
                <mesh position={[Math.sin(a) * 0.004, -0.012, Math.cos(a) * 0.004]} scale={[1, 1, 0.5]}>
                  <sphereGeometry args={[0.012, 8, 8]} />
                  <M c={jewel} e={jewel} ei={0.9} />
                </mesh>
              </group>
            );
          })}
        </group>
      );
    default:
      return null;
  }
}

/** The highest point of the head's silhouette above the head centre (hat or hair), so name tags clear it. */
export function headTop(a: AvatarConfig): number {
  const hat: Record<string, number> = { cap: 0.22, beanie: 0.26, cowboy: 0.25, headphones: a.hairStyle === "afro" ? 0.34 : 0.21, tophat: 0.38, wizard: 0.53, halo: 0.36, crown: 0.29 };
  const kind = hatKind(a.hat);
  const flat = kind !== "none" && kind !== "float";
  const hair: Record<string, number> = { bald: 0.165, short: 0.19, long: 0.19, ponytail: 0.19, bun: 0.27, spiky: 0.28, mohawk: 0.36, afro: 0.3 };
  const h = flat && ["bun", "spiky", "mohawk", "afro"].includes(a.hairStyle) ? 0.19 : (hair[a.hairStyle] ?? 0.19);
  return Math.max(hat[a.hat] ?? 0, h);
}

/* ---------------------------------- glasses --------------------------------- */

const LENS_X = 0.062;
const LENS_Y = 0.03;
const LENS_Z = 0.1475;
const LENS_YAW = 0.3;

/** Temple arms: from the outer edge of the frame, round the cheek, to the top of the ear (all hugging the head). */
function Temples({ outer, color = "#111116" }: { outer: V3; color?: string }) {
  const pts: V3[] = [outer, [0.129, 0.029, 0.085], [0.152, 0.027, 0.03], [0.152, 0.025, -0.012]];
  return (
    <>
      {[-1, 1].map((s) => (
        <group key={s} scale={[s, 1, 1]}>
          {pts.slice(0, -1).map((p, i) => (
            <Rod key={i} a={p} b={pts[i + 1]} r={0.0036}>
              <M c={color} r={0.4} />
            </Rod>
          ))}
          {pts.slice(1, -1).map((p, i) => (
            <mesh key={`j${i}`} position={p}>
              <sphereGeometry args={[0.0042, 6, 6]} />
              <M c={color} r={0.4} />
            </mesh>
          ))}
        </group>
      ))}
    </>
  );
}

export function Glasses({ id }: { id: string }) {
  // frame front sits on the face with the lens plane turned to follow the cheek
  const outerX = LENS_X + 0.046 * Math.cos(LENS_YAW);
  const outerZ = LENS_Z - 0.046 * Math.sin(LENS_YAW);
  switch (id) {
    case "round":
      return (
        <group>
          {[-1, 1].map((s) => (
            <group key={s} position={[s * LENS_X, LENS_Y, LENS_Z]} rotation={[-0.05, s * LENS_YAW, 0]}>
              <mesh>
                <torusGeometry args={[0.046, 0.0065, 8, 28]} />
                <M c="#1b1b22" m={0.6} r={0.3} />
              </mesh>
              <mesh>
                <circleGeometry args={[0.044, 24]} />
                <M c="#9dd6ff" t o={0.22} r={0.1} ds />
              </mesh>
            </group>
          ))}
          <Rod a={[-0.0185, LENS_Y + 0.004, 0.1605]} b={[0.0185, LENS_Y + 0.004, 0.1605]} r={0.0036}>
            <M c="#1b1b22" m={0.6} r={0.3} />
          </Rod>
          <Temples outer={[outerX, LENS_Y, outerZ]} color="#1b1b22" />
        </group>
      );
    case "shades":
      return (
        <group>
          {[-1, 1].map((s) => (
            <group key={s} position={[s * LENS_X, LENS_Y, LENS_Z]} rotation={[-0.05, s * LENS_YAW, 0]}>
              <mesh>
                <boxGeometry args={[0.096, 0.05, 0.008]} />
                <M c="#0a0a10" r={0.08} m={0.6} />
              </mesh>
              {/* a pale glint across each lens */}
              <mesh position={[-s * 0.016, 0.008, 0.0045]} rotation={[0, 0, -0.5]}>
                <planeGeometry args={[0.012, 0.032]} />
                <M c="#6d7bb0" t o={0.35} />
              </mesh>
            </group>
          ))}
          <Rod a={[-0.0185, LENS_Y + 0.008, 0.1605]} b={[0.0185, LENS_Y + 0.008, 0.1605]} r={0.0045}>
            <M c="#0a0a10" />
          </Rod>
          <Temples outer={[LENS_X + 0.048 * Math.cos(LENS_YAW), LENS_Y, LENS_Z - 0.048 * Math.sin(LENS_YAW)]} color="#0a0a10" />
        </group>
      );
    case "monocle": {
      // gold ring over the right eye; the chain drapes down the cheek to the jaw
      const chain: V3[] = [
        [0.058, -0.0199, 0.15],
        [0.083, -0.05, faceZ(0.083, -0.05) + 0.006],
        [0.1, -0.098, faceZ(0.1, -0.098) + 0.005],
        [0.094, -0.13, faceZ(0.094, -0.13) + 0.003],
      ];
      return (
        <group>
          <group position={[0.058, LENS_Y, 0.1475]} rotation={[-0.05, 0.3, 0]}>
            <mesh>
              <torusGeometry args={[0.05, 0.007, 8, 28]} />
              <M c={GOLD} m={0.95} r={0.2} />
            </mesh>
            <mesh>
              <circleGeometry args={[0.048, 24]} />
              <M c="#ffffff" t o={0.16} r={0.05} ds />
            </mesh>
          </group>
          {chain.slice(0, -1).map((p, i) => (
            <Rod key={i} a={p} b={chain[i + 1]} r={0.0028}>
              <M c={GOLD} m={0.95} r={0.2} />
            </Rod>
          ))}
          <mesh position={chain[3]}>
            <sphereGeometry args={[0.007, 8, 8]} />
            <M c={GOLD} m={0.95} r={0.2} />
          </mesh>
        </group>
      );
    }
    case "visor":
      // a wrap-around neon band that clears the nose, brow and ears; no depth write so it never hides what is behind it
      return (
        <group position={[0, 0.03, 0]}>
          <mesh>
            <cylinderGeometry args={[0.17, 0.17, 0.07, 36, 1, true, -Math.PI * 0.64, Math.PI * 1.28]} />
            <meshStandardMaterial color="#22d3ee" emissive="#22d3ee" emissiveIntensity={1.4} side={THREE.DoubleSide} transparent opacity={0.72} depthWrite={false} toneMapped={false} />
          </mesh>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[s * 0.1565, 0, 0.095]} rotation={[0, s * 0.62, 0]}>
              <boxGeometry args={[0.012, 0.074, 0.016]} />
              <M c="#0e7490" e="#22d3ee" ei={0.8} />
            </mesh>
          ))}
        </group>
      );
    default:
      return null;
  }
}

/* ------------------------------------ neck ---------------------------------- */

/** A point on the torso's surface at azimuth a (0 = front, ±pi/2 = sides) and height y, pushed out by `off`. */
function torsoPoint(a: number, y: number, flare: number, off: number): V3 {
  const X = torsoR(y) * flare + off;
  return [X * Math.sin(a), y, TORSO_DEPTH * X * Math.cos(a)];
}

function Necklace({ flare }: { flare: number }) {
  const geo = useMemo(() => {
    const pts: THREE.Vector3[] = [];
    const N = 28;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      const front = Math.max(0, Math.cos(a));
      const y = 1.452 - 0.12 * front * front;
      const p = torsoPoint(a, y, flare, 0.011);
      pts.push(new THREE.Vector3(p[0], p[1], p[2]));
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 72, 0.0075, 6, true);
  }, [flare]);
  return (
    <mesh geometry={geo}>
      <M c={GOLD} m={1} r={0.15} />
    </mesh>
  );
}

export function Neckwear({ id, flare = 1 }: { id: string; flare?: number }) {
  switch (id) {
    case "scarf": {
      const red = "#c1273a";
      return (
        <group>
          {/* a thick wrap round the neck that sits on the shoulders */}
          <mesh position={[0, 1.452, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[1, 0.85, 1]}>
            <torusGeometry args={[0.103, 0.05, 12, 28]} />
            <M c={red} r={0.95} />
          </mesh>
          {/* the knot at the side and the hanging end, lying on the chest */}
          <mesh position={[0.075, 1.42, torsoZ(0.075, 1.42, flare) + 0.012]}>
            <sphereGeometry args={[0.034, 12, 10]} />
            <M c="#a01a2c" r={0.95} />
          </mesh>
          <TorsoPatch y0={1.14} y1={1.4} bl={0.04} br={0.108} tl={0.052} tr={0.1} flare={flare} off={0.014} nx={3} ny={4}>
            <M c={red} r={0.95} />
          </TorsoPatch>
          <TorsoPatch y0={1.19} y1={1.225} bl={0.0408} br={0.1087} tl={0.0412} tr={0.1083} flare={flare} off={0.0155} nx={3} ny={1}>
            <M c="#e9e9ef" r={0.95} />
          </TorsoPatch>
        </group>
      );
    }
    case "bowtie": {
      const y = 1.424;
      const z = torsoZ(0, y, flare) + 0.016;
      return (
        <group position={[0, y, z]} rotation={[chestTilt(y, flare) * 0.6, 0, 0]}>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[s * 0.05, 0, 0]} rotation={[0, 0, (-s * Math.PI) / 2]} scale={[1, 1, 0.55]}>
              <coneGeometry args={[0.05, 0.085, 4]} />
              <M c="#e0243a" r={0.5} />
            </mesh>
          ))}
          <mesh>
            <sphereGeometry args={[0.02, 10, 10]} />
            <M c="#a01a2c" />
          </mesh>
        </group>
      );
    }
    case "tie": {
      const c = "#7a3df0";
      const kz = torsoZ(0, 1.405, flare) + 0.02;
      return (
        <group>
          <mesh position={[0, 1.405, kz]} rotation={[chestTilt(1.405, flare), 0, 0]}>
            <boxGeometry args={[0.05, 0.045, 0.024]} />
            <M c={c} r={0.4} />
          </mesh>
          <TorsoPatch y0={1.2} y1={1.385} bl={-0.033} br={0.033} tl={-0.021} tr={0.021} flare={flare} off={0.019} nx={2} ny={4}>
            <M c={c} r={0.4} />
          </TorsoPatch>
          <TorsoPatch y0={1.14} y1={1.2} bl={-0.002} br={0.002} tl={-0.033} tr={0.033} flare={flare} off={0.019} nx={2} ny={2}>
            <M c={c} r={0.4} />
          </TorsoPatch>
          <TorsoPatch y0={1.27} y1={1.285} bl={-0.0285} br={0.0285} tl={-0.0285} tr={0.0285} flare={flare} off={0.0205} nx={2} ny={1}>
            <M c="#f4f4f8" r={0.4} />
          </TorsoPatch>
        </group>
      );
    }
    case "chain": {
      const y = 1.343;
      return (
        <group>
          <Necklace flare={flare} />
          <group position={[0, y, torsoZ(0, y, flare) + 0.022]} rotation={[chestTilt(y, flare), 0, 0]}>
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.036, 0.036, 0.014, 24]} />
              <M c={GOLD} m={1} r={0.1} e={GOLD} ei={0.3} />
            </mesh>
            <mesh position={[0, 0, 0.008]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.022, 0.022, 0.004, 20]} />
              <M c="#fff2b3" m={1} r={0.3} />
            </mesh>
          </group>
        </group>
      );
    }
    case "medal": {
      const y = 1.215;
      return (
        <group>
          {[-1, 1].map((s) => (
            <TorsoPatch key={s} y0={1.26} y1={1.446} bl={s > 0 ? 0.0 : -0.032} br={s > 0 ? 0.032 : 0.0} tl={s > 0 ? 0.07 : -0.1} tr={s > 0 ? 0.1 : -0.07} flare={flare} off={0.012} nx={2} ny={4}>
              <M c={s > 0 ? "#f4f4f8" : "#c1273a"} r={0.7} />
            </TorsoPatch>
          ))}
          <group position={[0, y, torsoZ(0, y, flare) + 0.02]} rotation={[chestTilt(y, flare), 0, 0]}>
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.055, 0.055, 0.012, 26]} />
              <M c={GOLD} m={1} r={0.15} />
            </mesh>
            <mesh position={[0, 0, 0.0075]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.035, 0.035, 0.004, 24]} />
              <M c="#fff2b3" m={1} r={0.3} />
            </mesh>
          </group>
        </group>
      );
    }
    default:
      return null;
  }
}

/* ------------------------------------ back ---------------------------------- */

/** How far a back item sticks out behind the spine (m), so a chair can put its backrest behind it. */
export function backClearance(id: string): number {
  switch (id) {
    case "backpack":
      return 0.11;
    case "jetpack":
      return 0.1;
    case "cape":
      return 0.07;
    case "wings":
      return 0.06;
    default:
      return 0;
  }
}

function Cape({ walk, seated }: { walk: number; seated: boolean }) {
  const g = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!g.current) return;
    const t = clock.getElapsedTime();
    g.current.rotation.x = seated ? 0.03 : 0.1 + walk * 0.35 + Math.sin(t * 5) * 0.05 * (0.4 + walk);
  });
  // a curved sheet that wraps the shoulders and flares to the hem, tucked up when sitting so it never meets the seat
  const arc = { start: Math.PI - 1.05, len: 2.1 };
  return (
    <group ref={g} position={[0, 1.435, -0.005]} scale={[1, seated ? 0.6 : 1, seated ? 0.85 : 1]}>
      <group position={[0, -0.44, 0]} scale={[1, 1, 0.8]}>
        <mesh>
          <cylinderGeometry args={[0.17, 0.3, 0.88, 20, 6, true, arc.start, arc.len]} />
          <M c="#b01535" r={0.7} ds />
        </mesh>
        <mesh position={[0, -0.428, 0]}>
          <cylinderGeometry args={[0.3, 0.3, 0.03, 20, 1, true, arc.start, arc.len]} />
          <M c={GOLD} m={0.9} r={0.25} ds />
        </mesh>
      </group>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 0.15, 0.0, -0.025]}>
          <sphereGeometry args={[0.03, 10, 10]} />
          <M c={GOLD} m={1} r={0.15} />
        </mesh>
      ))}
    </group>
  );
}

function Feather({ angle, len, width, z = 0, shade: tint = "#ffffff" }: { angle: number; len: number; width: number; z?: number; shade?: string }) {
  return (
    <group rotation={[0, 0, angle]} position={[0, 0, z]}>
      <mesh position={[len / 2, 0, 0]} scale={[len / 2, width, 0.012]} castShadow>
        <sphereGeometry args={[1, 14, 10]} />
        <M c={tint} r={0.8} e="#cfe8ff" ei={0.3} />
      </mesh>
    </group>
  );
}

function Wings({ walk, seated }: { walk: number; seated: boolean }) {
  const l = useRef<THREE.Group>(null);
  const r = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    // sitting: the wings fold in close to the back instead of fanning through the backrest
    const a = seated ? 0.1 + Math.sin(clock.getElapsedTime() * 1.5) * 0.03 : 0.35 + Math.sin(clock.getElapsedTime() * (2 + walk * 4)) * (0.16 + walk * 0.12);
    if (l.current) l.current.rotation.y = a;
    if (r.current) r.current.rotation.y = -a;
  });
  const wing = (side: 1 | -1, ref: React.RefObject<THREE.Group | null>) => (
    <group ref={ref} position={[side * 0.07, 1.3, -0.16]} scale={[side, 1, 1]}>
      {/* long flight feathers fanning from the shoulder, then a shorter overlapping layer */}
      {cone(7).map((i) => (
        <Feather key={`p${i}`} angle={1.15 - i * 0.26} len={0.62 - Math.abs(i - 1) * 0.045} width={0.055} z={-0.004 * i} />
      ))}
      {cone(5).map((i) => (
        <Feather key={`s${i}`} angle={1.0 - i * 0.28} len={0.36 - i * 0.008} width={0.05} z={-0.03 - 0.004 * i} shade="#f1f7ff" />
      ))}
      <mesh position={[0.05, 0.02, 0.0]} scale={[1.2, 1, 0.6]}>
        <sphereGeometry args={[0.065, 14, 12]} />
        <M c="#ffffff" r={0.8} e="#cfe8ff" ei={0.3} />
      </mesh>
    </group>
  );
  return (
    <>
      {wing(1, r)}
      {wing(-1, l)}
    </>
  );
}

function Flame({ position, size = 1 }: { position: [number, number, number]; size?: number }) {
  const g = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (g.current) g.current.scale.y = size * (0.8 + Math.sin(clock.getElapsedTime() * 28 + position[0] * 40) * 0.25);
  });
  return (
    <group ref={g} position={position} rotation={[Math.PI, 0, 0]}>
      <mesh position={[0, 0.06, 0]}>
        <coneGeometry args={[0.04 * size, 0.18 * size, 8]} />
        <M c="#ff8a1f" e="#ff6a00" ei={2.2} />
      </mesh>
    </group>
  );
}

export function BackItem({ id, walk, seated = false, flare = 1 }: { id: string; walk: number; seated?: boolean; flare?: number }) {
  switch (id) {
    case "backpack":
      return (
        <group>
          <mesh position={[0, 1.18, -0.19]}>
            <boxGeometry args={[0.3, 0.36, 0.14]} />
            <M c="#3b5bdb" r={0.8} />
          </mesh>
          {/* lid, front pocket and top handle */}
          <mesh position={[0, 1.352, -0.19]}>
            <boxGeometry args={[0.31, 0.04, 0.15]} />
            <M c="#2f46ad" r={0.8} />
          </mesh>
          <mesh position={[0, 1.1, -0.268]}>
            <boxGeometry args={[0.2, 0.15, 0.03]} />
            <M c="#2f46ad" r={0.8} />
          </mesh>
          <mesh position={[0, 1.15, -0.2855]}>
            <boxGeometry args={[0.18, 0.006, 0.006]} />
            <M c="#e9e9ef" m={0.5} r={0.4} />
          </mesh>
          <mesh position={[0, 1.372, -0.19]}>
            <torusGeometry args={[0.04, 0.007, 6, 14, Math.PI]} />
            <M c="#2f46ad" r={0.8} />
          </mesh>
          {[-1, 1].map((s) => (
            <Strap key={s} x={s * 0.105} yBack={1.34} yFront={1.12} flare={flare} color="#2f46ad" />
          ))}
        </group>
      );
    case "cape":
      return <Cape walk={walk} seated={seated} />;
    case "jetpack":
      return (
        <group>
          <mesh position={[0, 1.2, -0.162]}>
            <boxGeometry args={[0.28, 0.3, 0.07]} />
            <M c="#4a4f5c" m={0.5} r={0.4} />
          </mesh>
          {[-1, 1].map((s) => (
            <group key={s} position={[s * 0.09, 1.18, -0.222]}>
              <mesh>
                <cylinderGeometry args={[0.055, 0.055, 0.34, 16]} />
                <M c="#c9ced8" m={0.9} r={0.25} />
              </mesh>
              <mesh position={[0, 0.17, 0]}>
                <sphereGeometry args={[0.055, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
                <M c="#c9ced8" m={0.9} r={0.25} />
              </mesh>
              <mesh position={[0, -0.2, 0]}>
                <cylinderGeometry args={[0.05, 0.035, 0.07, 12]} />
                <M c="#2b2f3a" m={0.6} />
              </mesh>
              {!seated && <Flame position={[0, -0.24, 0]} size={1.4} />}
            </group>
          ))}
          {[-1, 1].map((s) => (
            <Strap key={s} x={s * 0.105} yBack={1.3} yFront={1.12} flare={flare} color="#2b2f3a" />
          ))}
        </group>
      );
    case "wings":
      return <Wings walk={walk} seated={seated} />;
    default:
      return null;
  }
}

/* ------------------------------------ auras --------------------------------- */

function Sparkles() {
  const g = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    g.current?.children.forEach((c, i) => {
      const a = t * (0.7 + (i % 3) * 0.25) + i * 1.9;
      const rad = 0.45 + (i % 4) * 0.08;
      c.position.set(Math.sin(a) * rad, 0.2 + (((t * 0.3 + i * 0.13) % 1) * 1.7), Math.cos(a) * rad);
      c.scale.setScalar(0.6 + Math.sin(t * 6 + i) * 0.4);
    });
  });
  return (
    <group ref={g}>
      {cone(16).map((i) => (
        <mesh key={i}>
          <octahedronGeometry args={[0.025]} />
          <M c={i % 2 ? "#fff2b3" : "#ffd24a"} e={i % 2 ? "#fff2b3" : "#ffb300"} ei={2.4} />
        </mesh>
      ))}
    </group>
  );
}

function NeonRing() {
  const g = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (g.current) {
      g.current.rotation.y = t * 0.8;
      g.current.position.y = 0.04 + (Math.sin(t * 2.2) * 0.5 + 0.5) * 1.1;
    }
  });
  return (
    <>
      <mesh position={[0, 0.03, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.5, 0.02, 8, 48]} />
        <M c="#22d3ee" e="#22d3ee" ei={2} />
      </mesh>
      <group ref={g}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.42, 0.012, 8, 48]} />
          <M c="#d946ef" e="#d946ef" ei={2.2} />
        </mesh>
      </group>
    </>
  );
}

function FlameTongue({ x, z, height, phase }: { x: number; z: number; height: number; phase: number }) {
  const g = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (g.current) {
      g.current.scale.y = 0.75 + Math.sin(t * 9 + phase) * 0.22 + Math.sin(t * 17 + phase * 2) * 0.08;
      g.current.rotation.z = Math.sin(t * 5 + phase) * 0.12;
    }
  });
  return (
    <group ref={g} position={[x, 0.02, z]}>
      <mesh position={[0, height / 2, 0]}>
        <coneGeometry args={[0.07, height, 8]} />
        <M c="#ff7a1a" e="#ff5a00" ei={1.8} t o={0.85} />
      </mesh>
      <mesh position={[0, height * 0.32, 0]}>
        <coneGeometry args={[0.04, height * 0.62, 8]} />
        <M c="#ffd23a" e="#ffc400" ei={2.2} t o={0.95} />
      </mesh>
    </group>
  );
}

function Flames() {
  return (
    <group>
      {cone(12).map((i) => {
        const a = (i / 12) * Math.PI * 2;
        const ring = i % 2 === 0 ? 0.36 : 0.28;
        return <FlameTongue key={i} x={Math.sin(a) * ring} z={Math.cos(a) * ring} height={0.34 + (i % 3) * 0.1} phase={i * 1.7} />;
      })}
    </group>
  );
}

/** Effects live on the floor around the wearer; when seated they widen so they miss the chair and the outstretched feet. */
export function Aura({ id, seated = false }: { id: string; seated?: boolean }) {
  if (id === "sparkles") return <group scale={seated ? 1.3 : 1}><Sparkles /></group>;
  if (id === "ring") return <group scale={seated ? 1.45 : 1}><NeonRing /></group>;
  if (id === "flames") return <group scale={seated ? 2.5 : 1}><Flames /></group>;
  return null;
}

/* ----------------------------------- clothing -------------------------------- */

export interface TopStyle {
  color: string;
  metal?: boolean;
  longSleeves: boolean;
  sleeveColor?: string;
  cuff?: string;
  flare: number; // torso scale tweak
}

export function topStyle(a: AvatarConfig): TopStyle {
  switch (a.top) {
    case "hoodie":
      return { color: a.shirt, longSleeves: true, flare: 1.08 };
    case "varsity":
      return { color: a.shirt, longSleeves: true, sleeveColor: "#f4efe2", cuff: a.shirt, flare: 1.05 };
    case "bomber":
      return { color: a.shirt, longSleeves: true, cuff: "#2b2f3a", flare: 1.1 };
    case "suit":
      return { color: a.shirt, longSleeves: true, cuff: "#f4efe2", flare: 1.04 };
    case "tux":
      return { color: "#101014", longSleeves: true, cuff: "#f4efe2", flare: 1.04 };
    case "gold":
      return { color: GOLD, metal: true, longSleeves: true, cuff: "#fff2b3", flare: 1.07 };
    default:
      return { color: a.shirt, longSleeves: false, flare: 1 };
  }
}

/** Lapels and the shirt front of a suit, tuxedo or golden jacket, all lying on the chest. */
function Lapels({ flare, shirt, lapel, jacket, metal }: { flare: number; shirt: string; lapel: string; jacket: string; metal?: boolean }) {
  return (
    <group>
      {/* shirt front: a V that opens at the collar */}
      <TorsoPatch y0={1.14} y1={1.44} bl={-0.006} br={0.006} tl={-0.075} tr={0.075} flare={flare} off={0.005} nx={4} ny={5}>
        <M c={shirt} r={0.6} />
      </TorsoPatch>
      {[-1, 1].map((s) => (
        <TorsoPatch key={s} y0={1.14} y1={1.44} bl={s > 0 ? 0.004 : -0.05} br={s > 0 ? 0.05 : -0.004} tl={s > 0 ? 0.072 : -0.125} tr={s > 0 ? 0.125 : -0.072} flare={flare} off={0.011} nx={3} ny={5}>
          {metal ? <M c={lapel} m={1} r={0.1} /> : <M c={lapel} r={0.45} m={0.15} />}
        </TorsoPatch>
      ))}
      {/* the jacket's front opening below the lapels */}
      <TorsoPatch y0={0.935} y1={1.145} bl={-0.003} br={0.003} tl={-0.003} tr={0.003} flare={flare} off={0.006} nx={1} ny={3}>
        <M c={shade(jacket, 0.5)} r={0.6} />
      </TorsoPatch>
    </group>
  );
}

/** Details layered on the torso: hood, lapels, zips, pockets, trims. */
export function TopDetails({ a }: { a: AvatarConfig }) {
  const st = topStyle(a);
  const f = st.flare;
  switch (a.top) {
    case "hoodie": {
      const dark = shade(st.color, 0.72);
      return (
        <group>
          {/* hood: a cowl round the neck and a pouch hanging between the shoulder blades */}
          <mesh position={[0, 1.452, -0.005]} rotation={[Math.PI / 2, 0, 0]} scale={[1, 0.88, 1]}>
            <torusGeometry args={[0.108, 0.042, 12, 28]} />
            <M c={st.color} r={0.95} />
          </mesh>
          <mesh position={[0, 1.37, -0.14]} scale={[1, 0.8, 0.55]}>
            <sphereGeometry args={[0.135, 16, 12]} />
            <M c={st.color} r={0.95} />
          </mesh>
          {/* kangaroo pocket */}
          <TorsoPatch y0={0.97} y1={1.09} bl={-0.125} br={0.125} tl={-0.105} tr={0.105} flare={f} off={0.006} nx={6} ny={2}>
            <M c={dark} r={0.95} />
          </TorsoPatch>
          {/* ribbed hem */}
          <TorsoBand y0={0.875} y1={0.935} flare={f} color={dark} grow={0.005} r={0.95} />
          {/* drawstrings */}
          {[-1, 1].map((s) => (
            <group key={s}>
              <Rod a={[s * 0.04, 1.4, torsoZ(s * 0.04, 1.4, f) + 0.01]} b={[s * 0.046, 1.27, torsoZ(s * 0.046, 1.27, f) + 0.01]} r={0.0055}>
                <M c="#e9e9ef" />
              </Rod>
              <mesh position={[s * 0.046, 1.262, torsoZ(s * 0.046, 1.262, f) + 0.01]}>
                <sphereGeometry args={[0.0085, 8, 8]} />
                <M c="#e9e9ef" />
              </mesh>
            </group>
          ))}
        </group>
      );
    }
    case "varsity": {
      const cream = "#f4efe2";
      return (
        <group>
          <TorsoBand y0={0.875} y1={0.945} flare={f} color={cream} />
          <TorsoBand y0={1.4} y1={1.455} flare={f} color={cream} grow={0.007} />
          {/* snap placket and the letter patch */}
          <TorsoPatch y0={0.945} y1={1.405} bl={-0.007} br={0.007} tl={-0.007} tr={0.007} flare={f} off={0.007} nx={1} ny={8}>
            <M c="#e9e9ef" m={0.5} r={0.4} />
          </TorsoPatch>
          <TorsoPatch y0={1.235} y1={1.3} bl={0.04} br={0.11} tl={0.04} tr={0.11} flare={f} off={0.007} nx={3} ny={2}>
            <M c={cream} r={0.9} />
          </TorsoPatch>
          <TorsoPatch y0={1.25} y1={1.285} bl={0.057} br={0.093} tl={0.057} tr={0.093} flare={f} off={0.0085} nx={2} ny={1}>
            <M c={st.color} r={0.9} />
          </TorsoPatch>
        </group>
      );
    }
    case "bomber": {
      const rib = "#2b2f3a";
      return (
        <group>
          <TorsoBand y0={0.875} y1={0.955} flare={f} color={rib} r={0.9} />
          <mesh position={[0, 1.456, -0.002]} rotation={[Math.PI / 2, 0, 0]} scale={[1, 0.86, 1]}>
            <torusGeometry args={[0.108, 0.034, 10, 28]} />
            <M c={rib} r={0.9} />
          </mesh>
          {/* zip and hip pockets */}
          <TorsoPatch y0={0.955} y1={1.43} bl={-0.007} br={0.007} tl={-0.007} tr={0.007} flare={f} off={0.007} nx={1} ny={8}>
            <M c="#c9ced8" m={0.9} r={0.2} />
          </TorsoPatch>
          {[-1, 1].map((s) => (
            <TorsoPatch key={s} y0={0.99} y1={1.06} bl={s * 0.07} br={s * 0.145} tl={s * 0.075} tr={s * 0.14} flare={f} off={0.006} nx={2} ny={1}>
              <M c={shade(st.color, 0.7)} r={0.9} />
            </TorsoPatch>
          ))}
        </group>
      );
    }
    case "suit":
    case "tux": {
      const tux = a.top === "tux";
      return (
        <group>
          <Lapels flare={f} shirt="#f4efe2" lapel={tux ? "#1c1c24" : shade(st.color, 0.85)} jacket={st.color} metal={tux} />
          {!tux && (
            <>
              {[0, 1].map((i) => (
                <mesh key={i} position={[0.022, 1.08 - i * 0.12, torsoZ(0.022, 1.08 - i * 0.12, f, 0.01)]}>
                  <sphereGeometry args={[0.012, 8, 8]} />
                  <M c="#111116" />
                </mesh>
              ))}
              {/* breast-pocket square */}
              <TorsoPatch y0={1.2} y1={1.235} bl={-0.125} br={-0.085} tl={-0.12} tr={-0.08} flare={f} off={0.008} nx={2} ny={1}>
                <M c="#f4efe2" r={0.7} />
              </TorsoPatch>
            </>
          )}
          {tux &&
            [0, 1, 2].map((i) => (
              <mesh key={i} position={[0, 1.05 - i * 0.07, torsoZ(0, 1.05 - i * 0.07, f, 0.012)]}>
                <sphereGeometry args={[0.011, 8, 8]} />
                <M c="#f4efe2" m={0.5} r={0.3} />
              </mesh>
            ))}
        </group>
      );
    }
    case "gold":
      return (
        <group>
          <Lapels flare={f} shirt="#fff6d6" lapel="#fff2b3" jacket={GOLD} metal />
          <TorsoBand y0={0.875} y1={0.945} flare={f} color="#fff2b3" r={0.15} />
        </group>
      );
    default:
      return null;
  }
}

export function bottomSpec(a: AvatarConfig) {
  switch (a.bottom) {
    case "shorts":
      return { len: 0.22, color: a.pants, rad: 0.092, shorts: true };
    case "joggers":
      return { len: 0.62, color: a.pants, rad: 0.088, cuff: true };
    case "cargo":
      return { len: 0.62, color: a.pants, rad: 0.095, pockets: true };
    case "slacks":
      return { len: 0.62, color: "#1f2230", rad: 0.086, crease: true };
    default:
      return { len: 0.62, color: a.pants, rad: 0.086 };
  }
}

/** A shoe, drawn with its sole's centre at the origin (y = 0 is the floor). */
export function Shoe({ id, accent }: { id: string; accent: string }) {
  const sole = (c: string, w = 0.08, h = 0.036, d = 0.155, z = 0.045, extra?: { e?: string; ei?: number; r?: number }) => (
    <mesh position={[0, h / 2, z]} scale={[w, h, d]}>
      <cylinderGeometry args={[1, 1, 1, 24]} />
      <M c={c} r={extra?.r ?? 0.9} e={extra?.e} ei={extra?.ei} />
    </mesh>
  );
  switch (id) {
    case "boots":
      return (
        <group>
          {sole("#1b1209", 0.074, 0.036, 0.15, 0.048)}
          <mesh position={[0, 0.056, 0.05]} scale={[0.07, 0.065, 0.14]}>
            <sphereGeometry args={[1, 16, 12]} />
            <M c="#5a3a1e" r={0.75} />
          </mesh>
          {/* the shaft covers the trouser hem; the trousers tuck in */}
          <mesh position={[0, 0.125, 0]}>
            <cylinderGeometry args={[0.092, 0.088, 0.19, 18]} />
            <M c="#5a3a1e" r={0.75} />
          </mesh>
          <mesh position={[0, 0.22, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.092, 0.01, 6, 18]} />
            <M c="#3e2812" r={0.8} />
          </mesh>
          <mesh position={[0, 0.02, -0.065]}>
            <boxGeometry args={[0.1, 0.04, 0.05]} />
            <M c="#1b1209" r={0.9} />
          </mesh>
        </group>
      );
    case "dress":
    case "goldshoes": {
      const gold = id === "goldshoes";
      return (
        <group>
          {sole(gold ? "#8a6a1c" : "#0a0a0e", 0.066, 0.028, 0.15, 0.05, { r: 0.5 })}
          <mesh position={[0, 0.05, 0.05]} scale={[0.06, 0.058, 0.14]}>
            <sphereGeometry args={[1, 18, 12]} />
            <M c={gold ? GOLD : "#14141a"} r={0.15} m={gold ? 1 : 0.3} />
          </mesh>
          {/* the throat of the shoe where the ankle goes in */}
          <mesh position={[0, 0.1, -0.005]} scale={[0.056, 0.05, 0.07]}>
            <sphereGeometry args={[1, 14, 10]} />
            <M c={gold ? GOLD : "#14141a"} r={0.15} m={gold ? 1 : 0.3} />
          </mesh>
        </group>
      );
    }
    case "lightup":
      return (
        <group>
          {sole("#22d3ee", 0.074, 0.04, 0.148, 0.045, { e: "#22d3ee", ei: 2 })}
          <mesh position={[0, 0.06, 0.04]} scale={[0.066, 0.07, 0.136]}>
            <sphereGeometry args={[1, 18, 12]} />
            <M c="#f4efe2" r={0.5} />
          </mesh>
        </group>
      );
    default:
      return (
        <group>
          {sole("#e9e9ef", 0.072, 0.034, 0.146, 0.045)}
          <mesh position={[0, 0.054, 0.04]} scale={[0.066, 0.07, 0.136]}>
            <sphereGeometry args={[1, 18, 12]} />
            <M c="#f4efe2" r={0.6} />
          </mesh>
          {/* toe cap in the shirt colour */}
          <mesh position={[0, 0.046, 0.14]} scale={[0.052, 0.046, 0.058]}>
            <sphereGeometry args={[1, 14, 10]} />
            <M c={accent} r={0.6} />
          </mesh>
        </group>
      );
  }
}
