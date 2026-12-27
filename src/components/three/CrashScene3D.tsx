"use client";

import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Sparkles } from "@react-three/drei";
import * as THREE from "three";
import { Halo } from "../walk/stations/common";
import { C, KitMeshes, kitCache } from "../walk/stations/kit";

/** Where the rocket sits (nozzle base) above the pad, and where it ends up lying after a bust. */
const REST_Y = 0.2;
/** (it lies on its side, propped on one fin) */
const LAND_Y = 0.48;
/** Where a busted rocket's tail ends up along x as it falls (clear of the launch tower and the readout board). */
const LAND_X = -0.25;

/** Maps the real live multiplier to a climb height so a 50x doesn't fly off-screen. */
function heightForMultiplier(m: number, maxClimb: number) {
  return Math.min(maxClimb, Math.log2(Math.max(1, m)) * 1.9 * (maxClimb / 5.2));
}

/**
 * The rocket, drawn from its nozzle upwards (same proportions as the launch-pad model in the casino):
 * white hull with red bands, nose cone and fins, two portholes facing +z. `burnt` is the scorched look after a bust.
 */
const rocketKit = (burnt: boolean) =>
  kitCache(burnt ? "crash-rocket-burnt" : "crash-rocket", (k) => {
    const hull = burnt ? "#a79ba2" : C.paper;
    const red = burnt ? "#7a1c28" : C.red;
    const glass = burnt ? "#33414f" : C.cyan;
    const glassLayer = burnt ? "body" : "glow";
    k.cyl(0.13, 0.2, 0.17, C.dark, [0, 0.085, 0], { seg: 16 });
    k.cyl(0.3, 0.3, 0.95, hull, [0, 0.63, 0], { seg: 28 });
    k.cyl(0.308, 0.308, 0.12, red, [0, 0.32, 0], { seg: 28 });
    k.cyl(0.308, 0.308, 0.12, red, [0, 1.0, 0], { seg: 28 });
    k.cone(0.3, 0.62, red, [0, 1.41, 0], { seg: 28 });
    k.sph(0.045, C.gold, [0, 1.74, 0], { seg: 8 });
    // fins sit 60 degrees off the front so the portholes face the player
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.PI / 3;
      k.at([0, 0, 0], [0, a, 0], null, () => {
        k.box(0.05, 0.5, 0.3, red, [0, 0.3, 0.37], { r: 0.02, rot: [0.35, 0, 0] });
      });
    }
    k.tor(0.1, 0.03, C.gold, [0, 0.82, 0.3], { seg: 18 });
    k.sph(0.1, glass, [0, 0.82, 0.3], { seg: 12, layer: glassLayer, i: 1.6, scale: [1, 1, 0.4] });
    k.tor(0.07, 0.025, C.gold, [0, 0.58, 0.3], { seg: 16 });
    k.sph(0.07, glass, [0, 0.58, 0.3], { seg: 10, layer: glassLayer, i: 1.4, scale: [1, 1, 0.4] });
  });

/** Exhaust flame hangs below the nozzle (y = 0), shared by every rocket. */
const flameOuterMat = new THREE.MeshBasicMaterial({ color: new THREE.Color("#ff7a2a").multiplyScalar(1.6), toneMapped: false, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
const flameInnerMat = new THREE.MeshBasicMaterial({ color: new THREE.Color("#fff0a0").multiplyScalar(1.8), toneMapped: false, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
const flameOuterGeo = new THREE.ConeGeometry(0.17, 0.62, 14, 1, true).rotateX(Math.PI).translate(0, -0.31, 0);
const flameInnerGeo = new THREE.ConeGeometry(0.09, 0.4, 12, 1, true).rotateX(Math.PI).translate(0, -0.2, 0);
/** Soft glowing smoke column from the pad up to the rocket: a unit-height cone stretched each frame. */
const trailMat = new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffb347").multiplyScalar(1.2), toneMapped: false, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false });
const trailGeo = new THREE.CylinderGeometry(0.05, 0.16, 1, 12, 1, true).translate(0, 0.5, 0);

/**
 * A 3D rocket climbing on the SAME multiplier value the page already polls
 * from `/api/games/crash`. No separate fake loop: height is a pure function
 * of `multiplier`, so the rocket is always exactly where the real round is.
 */
export default function CrashScene3D({
  active,
  multiplier,
  crashed,
  cashedOutAt,
  pad = true,
  maxClimb = 5.2,
}: {
  /** Round is currently live (between bet and crash/cashout). */
  active: boolean;
  /** Current live multiplier (ticks via the page's poll loop). */
  multiplier: number;
  /** The real crash point once the round has busted, else null. */
  crashed: number | null;
  /** The real multiplier the player cashed out at, else null. */
  cashedOutAt: number | null;
  /** Draw the launch pad (default). The in-world station already has its own. */
  pad?: boolean;
  /** Highest the nozzle may climb above its resting height (scene units); lower it where the ceiling is close. */
  maxClimb?: number;
}) {
  const rocketRef = useRef<THREE.Group>(null);
  const flameRef = useRef<THREE.Group>(null);
  const haloRef = useRef<THREE.Sprite>(null);
  const trailRef = useRef<THREE.Mesh>(null);
  const tiltRef = useRef(0);
  const flourishRef = useRef(0);

  useEffect(() => {
    if (active) {
      tiltRef.current = 0;
      flourishRef.current = 0;
      if (rocketRef.current) {
        rocketRef.current.position.set(0, REST_Y, 0);
        rocketRef.current.rotation.z = -0.08;
      }
    }
  }, [active]);

  useFrame((state, delta) => {
    const g = rocketRef.current;
    if (!g) return;
    const t = state.clock.getElapsedTime();
    const burning = crashed === null;

    // exhaust: flickers while the engine runs, idles low on the pad, is out after a bust
    if (flameRef.current) {
      flameRef.current.visible = burning;
      const power = active || cashedOutAt !== null ? 1 : 0.3;
      const f = (1 + Math.sin(t * 31) * 0.14 + Math.sin(t * 17) * 0.1) * power;
      flameRef.current.scale.set(1 + Math.sin(t * 27) * 0.08, f, 1 + Math.cos(t * 29) * 0.08);
    }
    if (haloRef.current) haloRef.current.visible = burning && (active || cashedOutAt !== null);

    if (crashed !== null) {
      // Busted: tip the rocket over and let it fall onto the pad, where it lies on its side.
      tiltRef.current = Math.min(Math.PI / 2.1, tiltRef.current + delta * 3.2);
      g.rotation.z = -tiltRef.current;
      g.position.y = Math.max(LAND_Y, g.position.y - delta * 1.4);
      g.position.x = Math.max(LAND_X, g.position.x - delta * 0.5);
    } else if (cashedOutAt !== null) {
      // Cashed out in time: a little victory flourish in place.
      flourishRef.current += delta;
      const targetY = REST_Y + heightForMultiplier(cashedOutAt, maxClimb);
      g.position.y = targetY + Math.sin(flourishRef.current * 6) * 0.15;
      g.rotation.z = Math.sin(flourishRef.current * 4) * 0.12;
      g.position.x = 0;
    } else {
      const targetY = REST_Y + heightForMultiplier(multiplier, maxClimb);
      g.position.y = THREE.MathUtils.lerp(g.position.y, targetY, active ? 0.15 : 0.25);
      g.position.x = THREE.MathUtils.lerp(g.position.x, 0, 0.2);
      g.rotation.z = active ? Math.sin(t * 2.2) * 0.04 - 0.08 : -0.08;
    }

    // climb trail: from the pad to the nozzle while the round is live
    const trail = trailRef.current;
    if (trail) {
      const live = active && crashed === null && cashedOutAt === null;
      trail.visible = live;
      if (live) trail.scale.y = Math.max(0.01, g.position.y - 0.05);
    }
  });

  return (
    <group>
      {/* launch pad */}
      {pad && (
        <mesh position={[0, -0.05, 0]} receiveShadow>
          <cylinderGeometry args={[1.1, 1.1, 0.15, 28]} />
          <meshStandardMaterial color="#1a1030" />
        </mesh>
      )}

      <mesh ref={trailRef} geometry={trailGeo} material={trailMat} position={[0, 0.05, 0]} visible={false} />

      <group ref={rocketRef} position={[0, REST_Y, 0]} rotation={[0, 0, -0.08]}>
        <KitMeshes built={rocketKit(crashed !== null)} />
        <group ref={flameRef}>
          <mesh geometry={flameOuterGeo} material={flameOuterMat} />
          <mesh geometry={flameInnerGeo} material={flameInnerMat} />
        </group>
        <Halo spriteRef={haloRef} position={[0, -0.25, 0]} size={1.5} color="#ff9a3a" opacity={0.5} />
      </group>

      {crashed !== null && (
        <Sparkles count={60} scale={2.4} size={5} speed={1.1} color="#ff5470" position={[0, REST_Y + 0.9 + heightForMultiplier(crashed, maxClimb), 0]} />
      )}
      {cashedOutAt !== null && (
        <Sparkles count={40} scale={1.8} size={4} speed={0.6} color="#ffd54a" position={[0, REST_Y + 0.9 + heightForMultiplier(cashedOutAt, maxClimb), 0]} />
      )}
    </group>
  );
}
