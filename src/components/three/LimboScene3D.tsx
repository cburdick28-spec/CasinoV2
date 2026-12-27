"use client";

import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { Halo } from "../walk/stations/common";
import { C, KitMeshes, kitCache } from "../walk/stations/kit";

const SCALE_MAX = 100;
const SCALE_WORLD_HEIGHT = 3.2;

function valueToHeight(v: number) {
  const clamped = Math.max(1, Math.min(v, SCALE_MAX));
  const t = Math.log10(clamped) / Math.log10(SCALE_MAX);
  return t * SCALE_WORLD_HEIGHT;
}

const TICKS = [1, 2, 5, 10, 25, 50, 100];

/** Rocket drawn from its nozzle upwards, accent colour = state (gold riding, green win, red loss). One shared build per colour. */
const rocketKit = (accent: string) =>
  kitCache(`limbo-rocket-${accent}`, (k) => {
    k.cyl(0.07, 0.11, 0.1, C.dark, [0, 0.05, 0], { seg: 12 });
    k.cyl(0.15, 0.15, 0.42, C.paper, [0, 0.31, 0], { seg: 20 });
    k.cyl(0.158, 0.158, 0.07, accent, [0, 0.16, 0], { seg: 20 });
    k.cone(0.15, 0.3, accent, [0, 0.67, 0], { seg: 20 });
    k.sph(0.03, C.gold, [0, 0.83, 0], { seg: 8 });
    // fins sit 60 degrees off the front so the porthole faces the player
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.PI / 3;
      k.at([0, 0, 0], [0, a, 0], null, () => {
        k.box(0.035, 0.26, 0.2, accent, [0, 0.2, 0.2], { r: 0.012, rot: [0.3, 0, 0] });
      });
    }
    k.tor(0.055, 0.016, C.gold, [0, 0.4, 0.145], { seg: 14 });
    k.sph(0.055, C.cyan, [0, 0.4, 0.145], { seg: 10, layer: "glow", i: 1.5, scale: [1, 1, 0.4] });
  });

const flameGeo = new THREE.ConeGeometry(0.1, 0.34, 12, 1, true).rotateX(Math.PI).translate(0, -0.17, 0);
const flameInnerGeo = new THREE.ConeGeometry(0.055, 0.22, 10, 1, true).rotateX(Math.PI).translate(0, -0.11, 0);
const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color("#ff7a2a").multiplyScalar(1.6), toneMapped: false, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
const flameInnerMat = new THREE.MeshBasicMaterial({ color: new THREE.Color("#fff0a0").multiplyScalar(1.8), toneMapped: false, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
const tickGeo = new THREE.BoxGeometry(0.1, 0.015, 0.03);
const tickMat = new THREE.MeshStandardMaterial({ color: "#8d93b8" });

/**
 * A rocket rises along a vertical log-scaled track from 1x upward. The
 * target-multiplier line is a glowing gold ring; the rocket settles at the
 * real rolled multiplier from the server and flashes green (win, stopped
 * at/above target) or red (loss, stopped below).
 */
export default function LimboScene3D({
  display,
  target,
  result,
  trackColor = "#2a2d45",
  trackRadius = 0.03,
  baseY = 0,
  scale = 0.58,
}: {
  display: number;
  target: number;
  result: { roll: number; won: boolean } | null;
  /** Track styling (defaults match the 2D page; the in-world stage uses a brighter, thicker one). */
  trackColor?: string;
  trackRadius?: number;
  /** Height of the track's base and a uniform scale. The defaults stand the whole track on the 2D page's floor (a base below the floor hides the rocket); the in-world stage passes its own. */
  baseY?: number;
  scale?: number;
}) {
  const rocketRef = useRef<THREE.Group>(null);
  const flameRef = useRef<THREE.Group>(null);
  const haloRef = useRef<THREE.Sprite>(null);

  const y = valueToHeight(display);
  const targetY = valueToHeight(target);
  const color = result ? (result.won ? "#34d399" : "#ff5470") : "#ffd54a";

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (rocketRef.current) {
      const bob = result ? Math.sin(t * 6) * (result.won ? 0.04 : 0.02) : 0;
      // the nozzle sits 0.3 above the value it shows, so the flame just touches the pad at 1x
      rocketRef.current.position.y = y + 0.3 + bob;
    }
    if (flameRef.current) {
      const f = 1 + Math.sin(t * 31) * 0.14 + Math.sin(t * 17) * 0.1;
      flameRef.current.scale.set(1 + Math.sin(t * 27) * 0.08, f, 1 + Math.cos(t * 29) * 0.08);
    }
    if (haloRef.current) {
      const g = 1.5 * (1 + Math.sin(t * (result ? 8 : 3)) * 0.12);
      haloRef.current.scale.set(g, g, 1);
    }
  });

  return (
    <group position={[0, baseY, 0]} scale={scale}>
      {/* vertical track */}
      <mesh position={[0, SCALE_WORLD_HEIGHT / 2, 0]}>
        <cylinderGeometry args={[trackRadius, trackRadius, SCALE_WORLD_HEIGHT, 12]} />
        <meshStandardMaterial color={trackColor} />
      </mesh>

      {/* scale tick marks, on the left just outside the target ring */}
      {TICKS.map((t) => (
        <mesh key={t} position={[-0.5, valueToHeight(t), 0]} geometry={tickGeo} material={tickMat} />
      ))}

      {/* target line */}
      <mesh position={[0, targetY, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.4, 0.02, 8, 24]} />
        <meshStandardMaterial color="#ffd54a" emissive="#7a5c00" emissiveIntensity={0.7} />
      </mesh>

      {/* rocket */}
      <group ref={rocketRef} position={[0, 0.3, 0]}>
        <KitMeshes built={rocketKit(color)} />
        <group ref={flameRef}>
          <mesh geometry={flameGeo} material={flameMat} />
          <mesh geometry={flameInnerGeo} material={flameInnerMat} />
        </group>
        <Halo spriteRef={haloRef} position={[0, 0.1, 0]} size={1.5} color={color} opacity={0.4} />
      </group>

      {/* base pad */}
      <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[0.6, 24]} />
        <meshStandardMaterial color="#0a0d1f" />
      </mesh>
    </group>
  );
}
