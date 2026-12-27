"use client";

import { useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

/** Height of the top of the seat cushion above the floor (m). The seated avatar's thighs rest exactly on it. */
export const SEAT_TOP = 0.44;

type V3 = [number, number, number];
const UP = new THREE.Vector3(0, 1, 0);
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _one = new THREE.Vector3(1, 1, 1);

function at<T extends THREE.BufferGeometry>(g: T, p: V3, rot: V3 = [0, 0, 0]): T {
  _m.compose(new THREE.Vector3(p[0], p[1], p[2]), _q.setFromEuler(_e.set(rot[0], rot[1], rot[2])), _one);
  g.applyMatrix4(_m);
  return g;
}

/** A (tapered) round bar from a to b; rb is the radius at a, rt the radius at b. */
function bar(a: V3, b: V3, rb: number, rt: number, seg = 10): THREE.BufferGeometry {
  const A = new THREE.Vector3(a[0], a[1], a[2]);
  const B = new THREE.Vector3(b[0], b[1], b[2]);
  const dir = B.clone().sub(A);
  const g = new THREE.CylinderGeometry(rt, rb, dir.length(), seg);
  g.applyMatrix4(_m.compose(A.clone().add(B).multiplyScalar(0.5), _q.setFromUnitVectors(UP, dir.normalize()), _one));
  return g;
}

const RAKE = 0.12; // how far the backrest leans back (radians)

/**
 * The chair as two merged meshes (padding and gold frame). `c` pushes the backrest, and the rear of the seat, back by that
 * many metres so a backpack, jetpack, cape or wings can sit between the sitter and the backrest.
 */
function buildChair(c: number) {
  const pad: THREE.BufferGeometry[] = [];
  const gold: THREE.BufferGeometry[] = [];

  const zr = -0.2 - c; // rear edge of the seat
  const zf = 0.24; // front edge
  const depth = zf - zr;
  const zc = (zf + zr) / 2;

  // seat: a gold apron under a plump cushion
  pad.push(at(new RoundedBoxGeometry(0.5, 0.075, depth, 4, 0.03), [0, SEAT_TOP - 0.0375, zc]));
  gold.push(at(new THREE.BoxGeometry(0.52, 0.04, depth + 0.02), [0, SEAT_TOP - 0.095, zc]));

  // front legs end under the apron
  for (const s of [-1, 1]) gold.push(bar([s * 0.235, 0, zf - 0.03], [s * 0.235, SEAT_TOP - 0.11, zf - 0.03], 0.017, 0.026));

  // rear legs rise from the floor to a joint level with the apron, then rake back as the posts of the backrest
  const z0 = -0.16 - c;
  const jointY = SEAT_TOP - 0.06;
  const topY = 1.0;
  const zTop = z0 - (topY - jointY) * Math.tan(RAKE);
  const zLine = (y: number) => z0 - (y - jointY) * Math.tan(RAKE);
  for (const s of [-1, 1]) {
    gold.push(bar([s * 0.27, 0, z0 - 0.05], [s * 0.27, jointY, z0], 0.017, 0.024));
    gold.push(at(new THREE.SphereGeometry(0.03, 10, 8), [s * 0.27, jointY, z0]));
    gold.push(bar([s * 0.27, jointY, z0], [s * 0.27, topY, zTop], 0.024, 0.02));
    gold.push(at(new THREE.SphereGeometry(0.034, 12, 10), [s * 0.27, topY, zTop]));
  }

  // padded backrest between the posts, with a gold top rail and tufting buttons
  const py = 0.74;
  const pz = zLine(py);
  pad.push(at(new RoundedBoxGeometry(0.49, 0.42, 0.07, 3, 0.025), [0, py, pz], [-RAKE, 0, 0]));
  gold.push(at(new THREE.CylinderGeometry(0.022, 0.022, 0.52, 12), [0, 0.972, zLine(0.972)], [0, 0, Math.PI / 2]));
  const cos = Math.cos(RAKE);
  const sin = Math.sin(RAKE);
  for (const bx of [-0.1, 0, 0.1]) {
    for (const by of [-0.07, 0.07]) {
      // button in the panel's own frame (0.0385 proud of its centre plane), tilted back with the panel
      const lz = 0.0385;
      gold.push(at(new THREE.SphereGeometry(0.0105, 8, 6), [bx, py + by * cos + lz * sin, pz - by * sin + lz * cos]));
    }
  }

  return { pad: mergeGeometries(pad) ?? new THREE.BufferGeometry(), gold: mergeGeometries(gold) ?? new THREE.BufferGeometry() };
}

const cache = new Map<number, ReturnType<typeof buildChair>>();
function chairGeometry(clearance: number) {
  const key = Math.round(clearance * 100);
  let g = cache.get(key);
  if (!g) {
    g = buildChair(key / 100);
    cache.set(key, g);
  }
  return g;
}

/** A padded casino chair under a seated avatar. Same frame as Avatar3D: origin on the floor, facing +z. */
export default function Chair({ clearance = 0 }: { clearance?: number }) {
  const g = useMemo(() => chairGeometry(clearance), [clearance]);
  const wood = "#c9a24a";
  return (
    <group>
      <mesh geometry={g.pad} dispose={null}>
        <meshStandardMaterial color="#7a1f2b" roughness={0.75} />
      </mesh>
      <mesh geometry={g.gold} dispose={null}>
        <meshStandardMaterial color={wood} metalness={0.4} roughness={0.35} emissive={wood} emissiveIntensity={0.25} />
      </mesh>
    </group>
  );
}
