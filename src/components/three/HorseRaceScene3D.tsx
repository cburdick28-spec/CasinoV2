"use client";

import { useRef, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { C, KitMeshes, kitCache, lighten, shade } from "../walk/stations/kit";

const PALETTE = ["#ffd54a", "#60a5fa", "#ff5470", "#34d399", "#c084fc", "#fb923c", "#f472b6", "#38bdf8"];

const TRACK_LENGTH_3D = 5;
const LANE_GAP = 0.5;
/** Top of the base slab; the dirt strip and everything standing on the track sit just above it. */
const BASE_Y = -0.02;
const DIRT_TOP = -0.012;

/**
 * One racehorse with its jockey, merged into a single mesh per lane colour. Nose points along +x, hooves rest on y = 0.
 * The coat is the lane colour (so a horse is always the same colour as in the bet list); mane, tail and hooves are dark.
 */
const horseKit = (color: string) =>
  kitCache(`race-horse-${color}`, (k) => {
    const dark = "#3a2218";
    const muzzle = lighten(color, 0.35);
    k.sph(1, color, [0, 0.2, 0], { scale: [0.17, 0.085, 0.075], seg: 12 });
    k.sph(0.09, color, [0.1, 0.215, 0], { seg: 8 });
    k.sph(0.09, color, [-0.11, 0.215, 0], { seg: 8 });
    k.box(0.075, 0.2, 0.07, color, [0.16, 0.31, 0], { r: 0.025, rot: [0, 0, -0.55] });
    k.box(0.14, 0.07, 0.065, color, [0.25, 0.4, 0], { r: 0.03, rot: [0, 0, -0.3] });
    k.box(0.05, 0.05, 0.055, muzzle, [0.31, 0.385, 0], { r: 0.02, rot: [0, 0, -0.3] });
    for (const s of [-1, 1]) k.cone(0.014, 0.05, dark, [0.2, 0.46, s * 0.025], { seg: 5 });
    k.box(0.028, 0.2, 0.025, dark, [0.13, 0.34, 0], { r: 0.01, rot: [0, 0, -0.55] });
    k.cone(0.035, 0.22, dark, [-0.2, 0.17, 0], { rot: [0, 0, 2.1], seg: 6 });
    for (const s of [-1, 1]) {
      k.cyl(0.02, 0.016, 0.19, color, [0.14, 0.105, s * 0.04], { rot: [0, 0, 0.5], seg: 6 });
      k.cyl(0.02, 0.016, 0.19, color, [-0.14, 0.105, s * 0.04], { rot: [0, 0, -0.5], seg: 6 });
      k.sph(0.02, dark, [0.19, 0.018, s * 0.04], { seg: 6 });
      k.sph(0.02, dark, [-0.19, 0.018, s * 0.04], { seg: 6 });
    }
    // saddle cloth and jockey, leaning forward over the withers
    k.box(0.1, 0.012, 0.09, "#ffffff", [0, 0.283, 0], { r: 0.005 });
    k.cone(0.06, 0.15, C.paper, [0.03, 0.37, 0], { rot: [0, 0, -0.75], seg: 8 });
    k.sph(0.045, "#ffe0c0", [0.11, 0.43, 0], { seg: 8 });
    k.sph(0.05, shade(color, 0.3), [0.105, 0.455, 0], { seg: 8, scale: [1, 0.7, 1] });
    for (const s of [-1, 1]) k.cyl(0.015, 0.015, 0.1, C.paper, [0.11, 0.34, s * 0.05], { rot: [0, 0, 1.1], seg: 5 });
  });

/** The track: grass border and a dirt strip with lane lines, start line, finish line, rails. Built in the group's own coordinates. */
const trackKit = (laneCount: number) =>
  kitCache(`race-track-${laneCount}`, (k) => {
    const cx = TRACK_LENGTH_3D / 2;
    const len = TRACK_LENGTH_3D + 1.4;
    const lanesW = laneCount * LANE_GAP;
    const width = lanesW + 0.6;
    // grass slab fills the whole footprint; the dirt strip sits a few mm above it
    k.box(len, 0.02, width, "#2f7d3c", [cx, BASE_Y - 0.01, 0]);
    k.box(len - 0.1, 0.008, lanesW + 0.12, "#c9a06a", [cx, DIRT_TOP - 0.004, 0]);
    // lane lines
    for (let i = 0; i <= laneCount; i++) k.box(len - 0.1, 0.004, 0.014, "#f3e6c8", [cx, DIRT_TOP + 0.002, i * LANE_GAP - lanesW / 2]);
    // start line
    k.box(0.05, 0.004, lanesW, "#ffffff", [0, DIRT_TOP + 0.002, 0]);
    // chequered finish line: two columns of squares across every lane
    const rows = Math.max(2, Math.round(lanesW / 0.125));
    const sq = lanesW / rows;
    for (let col = 0; col < 2; col++) for (let r = 0; r < rows; r++) k.box(0.06, 0.005, sq, (col + r) % 2 ? C.paper : C.ink, [TRACK_LENGTH_3D + (col - 0.5) * 0.06, DIRT_TOP + 0.0025, -lanesW / 2 + (r + 0.5) * sq]);
    // white rails along both long sides, just inside the edge of the track
    const railZ = lanesW / 2 + 0.24;
    for (const s of [-1, 1]) {
      k.box(len - 0.14, 0.025, 0.025, C.paper, [cx, 0.17, s * railZ]);
      k.box(len - 0.14, 0.02, 0.02, C.paper, [cx, 0.09, s * railZ]);
      for (let j = 0; j <= 12; j++) k.box(0.035, 0.2, 0.035, C.paper, [-0.62 + j * ((len - 0.24) / 12), 0.09, s * railZ]);
    }
    // finish posts with gold caps, standing on the rails
    for (const s of [-1, 1]) {
      k.cyl(0.02, 0.02, 0.5, C.paper, [TRACK_LENGTH_3D, 0.25, s * railZ], { seg: 8 });
      k.sph(0.04, C.gold, [TRACK_LENGTH_3D, 0.52, s * railZ], { seg: 8 });
    }
  });

const ringGeo = new THREE.RingGeometry(0.8, 1, 32).rotateX(-Math.PI / 2);
const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffd54a").multiplyScalar(1.4), toneMapped: false, side: THREE.DoubleSide });

function HorseModel({ color, leading }: { color: string; leading: boolean }) {
  const scale = (leading ? 1.08 : 1) * 1.3;
  // hooves just touch the dirt strip
  return (
    <group position={[0, DIRT_TOP - 0.0015, 0]} scale={scale}>
      <KitMeshes built={horseKit(color)} />
    </group>
  );
}

/**
 * One lane's horse. With `smooth` the horse glides toward each new race step instead of jumping, and gallops while it moves.
 * The horse you backed stands in a gold ring on the dirt (the ring stays on the ground while the horse bobs).
 */
function Lane({ x, z, smooth, ring, children }: { x: number; z: number; smooth: boolean; ring: boolean; children: ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  const gait = useRef<THREE.Group>(null);
  useFrame(({ clock }, delta) => {
    const g = ref.current;
    if (!g || !smooth) return;
    // Snap back instantly for a fresh race, glide forward otherwise.
    const moving = x >= g.position.x && x - g.position.x > 0.004;
    g.position.x = x < g.position.x ? x : g.position.x + (x - g.position.x) * Math.min(1, delta * 9);
    const t = clock.getElapsedTime() * 11 + z * 5;
    if (gait.current) {
      gait.current.position.y = moving ? Math.abs(Math.sin(t)) * 0.035 : 0;
      gait.current.rotation.z = moving ? Math.sin(t) * 0.05 : 0;
    }
  });
  return (
    <group ref={ref} position={[smooth ? 0 : x, 0, z]}>
      <group ref={gait}>{children}</group>
      {ring && <mesh geometry={ringGeo} material={ringMat} position={[0.02, DIRT_TOP + 0.006, 0]} scale={[0.62, 1, 0.23]} />}
    </group>
  );
}

/**
 * Straight 3D track: one lane per horse, each horse's x position driven
 * directly by the real race-progress array the page already animates
 * (the same `positions` state that used to drive a CSS left-offset bar).
 */
export default function HorseRaceScene3D({
  horses,
  positions,
  trackLength,
  selected,
  smooth = false,
}: {
  horses: { name: string }[];
  positions: number[];
  trackLength: number;
  selected: number;
  smooth?: boolean;
}) {
  const trackWorldLength = TRACK_LENGTH_3D;
  const laneGap = LANE_GAP;
  const laneCount = horses.length;
  const offsetZ = ((laneCount - 1) * laneGap) / 2;
  const maxPos = Math.max(...positions, 0);

  return (
    <group position={[-trackWorldLength / 2, 0, 0]}>
      <KitMeshes built={trackKit(laneCount)} />

      {horses.map((h, i) => {
        const pos = positions[i] ?? 0;
        const x = Math.min(pos / trackLength, 1) * trackWorldLength;
        const z = i * laneGap - offsetZ;
        const leading = pos > 0 && pos === maxPos;
        return (
          <Lane key={h.name} x={x} z={z} smooth={smooth} ring={i === selected}>
            <HorseModel color={PALETTE[i % PALETTE.length]} leading={leading} />
          </Lane>
        );
      })}
    </group>
  );
}
