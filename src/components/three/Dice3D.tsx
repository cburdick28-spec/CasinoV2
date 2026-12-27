"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { FeltTable3D } from "./Card3D";

/** A die is 0.5 units across unless a `size` is given. */
const BASE = 0.5;
const HALF = BASE / 2;
const PITCH = 0.125;

/**
 * Standard die: opposite faces add up to 7. Each face has an outward normal `n` and the two in-plane axes `u` (right) and
 * `v` (up) its pips are laid out along.
 */
const FACES: { n: THREE.Vector3; u: THREE.Vector3; v: THREE.Vector3; pips: [number, number][] }[] = [
  { n: new THREE.Vector3(0, 1, 0), u: new THREE.Vector3(1, 0, 0), v: new THREE.Vector3(0, 0, -1), pips: [[0, 0]] },
  { n: new THREE.Vector3(0, 0, 1), u: new THREE.Vector3(1, 0, 0), v: new THREE.Vector3(0, 1, 0), pips: [[-1, 1], [1, -1]] },
  { n: new THREE.Vector3(1, 0, 0), u: new THREE.Vector3(0, 0, -1), v: new THREE.Vector3(0, 1, 0), pips: [[-1, 1], [0, 0], [1, -1]] },
  { n: new THREE.Vector3(-1, 0, 0), u: new THREE.Vector3(0, 0, 1), v: new THREE.Vector3(0, 1, 0), pips: [[-1, 1], [1, 1], [-1, -1], [1, -1]] },
  { n: new THREE.Vector3(0, 0, -1), u: new THREE.Vector3(-1, 0, 0), v: new THREE.Vector3(0, 1, 0), pips: [[-1, 1], [1, 1], [0, 0], [-1, -1], [1, -1]] },
  { n: new THREE.Vector3(0, -1, 0), u: new THREE.Vector3(1, 0, 0), v: new THREE.Vector3(0, 0, 1), pips: [[-1, 1], [1, 1], [-1, 0], [1, 0], [-1, -1], [1, -1]] },
];

const UP = new THREE.Vector3(0, 1, 0);

/** Rotation that brings the face showing `value` (1-6) to the top. */
const FACE_UP: THREE.Quaternion[] = FACES.map((f) => new THREE.Quaternion().setFromUnitVectors(f.n, UP));

let shared: { body: THREE.BufferGeometry; pips: THREE.BufferGeometry; one: THREE.BufferGeometry; shadow: THREE.PlaneGeometry; shadowMat: THREE.MeshBasicMaterial } | null = null;
const bodyMats = new Map<string, THREE.MeshStandardMaterial>();
const pipMats = new Map<string, THREE.MeshStandardMaterial>();

function pipGeometry(faces: number[], radius: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const q = new THREE.Quaternion();
  for (const fi of faces) {
    const f = FACES[fi];
    q.setFromUnitVectors(UP, f.n);
    for (const [a, b] of f.pips) {
      const g = new THREE.SphereGeometry(radius, 12, 6);
      g.scale(1, 0.4, 1); // a shallow dome, half sunk into the face
      g.applyQuaternion(q);
      const p = f.n.clone().multiplyScalar(HALF - 0.004).addScaledVector(f.u, a * PITCH).addScaledVector(f.v, b * PITCH);
      g.translate(p.x, p.y, p.z);
      parts.push(g);
    }
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return merged;
}

function getShared() {
  if (shared) return shared;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d")!;
  const gr = ctx.createRadialGradient(32, 32, 6, 32, 32, 32);
  gr.addColorStop(0, "rgba(0,0,0,0.55)");
  gr.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = gr;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const shadow = new THREE.PlaneGeometry(BASE * 1.9, BASE * 1.9);
  shadow.rotateX(-Math.PI / 2);
  shared = {
    body: new RoundedBoxGeometry(BASE, BASE, BASE, 3, 0.07),
    pips: pipGeometry([1, 2, 3, 4, 5], 0.045),
    one: pipGeometry([0], 0.085),
    shadow,
    shadowMat: new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
  };
  return shared;
}

function bodyMaterial(color: string) {
  let m = bodyMats.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0.02 });
    bodyMats.set(color, m);
  }
  return m;
}

function pipMaterial(color: string) {
  let m = pipMats.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.4 });
    pipMats.set(color, m);
  }
  return m;
}

const _spin = new THREE.Quaternion();
const _axis = new THREE.Vector3();

/**
 * A single 3D die that tumbles while `rolling` is true and settles on `value` (1-6) once rolling stops. Positions/values
 * come straight from the server result - this component is purely the visualization.
 *
 * `position` is where the die's centre rests, so for a die lying on a table that is table height + size / 2.
 */
export function Die3D({
  value,
  rolling,
  position = [0, HALF, 0],
  seed = 0,
  size = BASE,
  body = "#fafafa",
  pip = "#1b1b22",
  onePip = "#d02a3a",
  hop = 0.7,
}: {
  value: number;
  rolling: boolean;
  position?: [number, number, number];
  seed?: number;
  /** Edge length, in the units of the parent group. */
  size?: number;
  body?: string;
  pip?: string;
  /** Colour of the larger single pip on the one face. */
  onePip?: string;
  /** How high the die bounces while rolling, as a fraction of its size. */
  hop?: number;
}) {
  const innerRef = useRef<THREE.Group>(null);
  const settled = useRef(false);
  const clamped = Math.min(6, Math.max(1, Math.round(value)));

  const settleQuat = useMemo(() => {
    // lands flat with the chosen face up, turned a little differently for every die so a pair never looks stamped out
    const yaw = (((seed * 2.399 + clamped * 0.9) % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2) - Math.PI / 4;
    return new THREE.Quaternion().setFromAxisAngle(UP, yaw).multiply(FACE_UP[clamped - 1]);
  }, [clamped, seed]);

  const parts = useMemo(() => {
    const s = getShared();
    return { ...s, bodyMat: bodyMaterial(body), pipMat: pipMaterial(pip), oneMat: pipMaterial(onePip) };
  }, [body, pip, onePip]);

  useFrame(({ clock }, delta) => {
    const g = innerRef.current;
    if (!g) return;
    if (rolling) {
      settled.current = false;
      const t = clock.getElapsedTime() + seed;
      _axis.set(Math.sin(seed * 1.7 + 1), Math.cos(seed * 2.3 + 2), Math.sin(seed * 0.9 + 4)).normalize();
      _spin.setFromAxisAngle(_axis, delta * (10 + seed));
      g.quaternion.premultiply(_spin);
      g.position.y = Math.abs(Math.sin(t * 8)) * size * hop;
      return;
    }
    if (settled.current) return;
    const k = 1 - Math.exp(-delta * 14);
    g.quaternion.slerp(settleQuat, k);
    g.position.y += (0 - g.position.y) * k;
    if (g.quaternion.angleTo(settleQuat) < 1e-3 && Math.abs(g.position.y) < 1e-4) {
      g.quaternion.copy(settleQuat);
      g.position.y = 0;
      settled.current = true;
    }
  });

  const k = size / BASE;
  return (
    <group position={position}>
      {/* contact shadow on the table under the die */}
      <mesh geometry={parts.shadow} material={parts.shadowMat} position={[0, -size / 2 + 0.0008, 0]} scale={k} raycast={() => null} />
      <group ref={innerRef} scale={k}>
        <mesh geometry={parts.body} material={parts.bodyMat} />
        <mesh geometry={parts.pips} material={parts.pipMat} />
        <mesh geometry={parts.one} material={parts.oneMat} />
      </group>
    </group>
  );
}

export function DiceTray3D({ values, rolling, tray = true }: { values: number[]; rolling: boolean; /** Draw the green felt table under the dice. */ tray?: boolean }) {
  return (
    <>
      {tray && <FeltTable3D color="#14532d" radius={2} />}
      {values.map((v, i) => (
        <Die3D key={i} value={v} rolling={rolling} seed={i * 1.7} position={[(i - (values.length - 1) / 2) * 0.8, HALF, 0]} />
      ))}
    </>
  );
}
