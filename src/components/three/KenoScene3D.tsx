"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Text } from "@react-three/drei";
import * as THREE from "three";
import { C, KitMeshes, kitCache } from "../walk/stations/kit";

const CAGE_BALL_COLORS = [C.red, C.lemon, C.cyan, C.lime, C.pink, C.orange, C.violet, C.paper, C.gold, C.teal];
const EJECT_R = 0.16;

function CageBall({ seed, orbit, radius, color }: { seed: number; orbit: number; radius: number; color: string }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const t = clock.getElapsedTime() * 0.9 + seed * 6.28;
    if (ref.current) {
      ref.current.position.set(Math.sin(t) * orbit, Math.cos(t * 1.3) * orbit * 0.6, Math.cos(t) * orbit);
    }
  });
  return (
    <mesh ref={ref}>
      <sphereGeometry args={[radius, 14, 12]} />
      <meshStandardMaterial color={color} roughness={0.4} metalness={0.05} />
    </mesh>
  );
}

/** One drawn number, animated flying out of the cage into its resting slot in the tray below. */
function EjectedBall({
  number,
  index,
  matched,
  total,
  font,
  spacing,
  trayX,
  trayZ,
  trayY,
  ballScale,
}: {
  number: number;
  index: number;
  matched: boolean;
  total: number;
  font?: string;
  spacing: number;
  trayX: number;
  trayZ: number;
  trayY: number;
  ballScale: number;
}) {
  const ref = useRef<THREE.Group>(null);
  const progress = useRef(0);
  const startX = trayX - ((total - 1) * spacing) / 2;
  const targetX = startX + index * spacing;

  useFrame((_, delta) => {
    progress.current = Math.min(1, progress.current + delta * 2.2);
    const t = progress.current;
    const eased = 1 - Math.pow(1 - t, 3);
    if (ref.current) {
      ref.current.position.x = THREE.MathUtils.lerp(0, targetX, eased);
      ref.current.position.y = THREE.MathUtils.lerp(1.3, trayY, eased) + Math.sin(t * Math.PI) * 0.5 * ballScale;
      ref.current.position.z = THREE.MathUtils.lerp(0, trayZ, eased);
      // tumbles on the way out and ends facing the player, so the number is never left sideways or backwards
      ref.current.rotation.y = (1 - eased) * Math.PI * 4;
    }
  });

  return (
    <group ref={ref} scale={ballScale}>
      <mesh castShadow>
        <sphereGeometry args={[EJECT_R, 20, 16]} />
        <meshStandardMaterial
          color={matched ? "#ffd54a" : "#4b5566"}
          emissive={matched ? "#7a5c00" : "#000000"}
          emissiveIntensity={matched ? 0.8 : 0}
          roughness={0.3}
          metalness={matched ? 0.5 : 0.1}
        />
      </mesh>
      <Text font={font} position={[0, 0, EJECT_R + 0.004]} fontSize={0.16} color={matched ? "#1a1400" : "#dbe0ea"} anchorX="center" anchorY="middle">
        {String(number)}
      </Text>
    </group>
  );
}

/**
 * Tumbling gold cage that spins faster while the server draw is "in
 * flight", with the real drawn numbers (from the page's staggered reveal)
 * ejecting out one at a time into a collection tray, matched picks glowing
 * gold.
 */
export default function KenoScene3D({
  drawn,
  picks,
  spinning,
  drawCount = 10,
  font,
  spacing = 0.5,
  trayX = 0,
  trayZ = 0.95,
  trayY = 0.16,
  ballScale = 1,
  tray = true,
  cageRadius = 0.55,
  axle = 0,
  crank = false,
}: {
  drawn: number[];
  picks: number[];
  spinning: boolean;
  drawCount?: number;
  /** Local font file for the ball numbers (the default CDN font hangs offline). */
  font?: string;
  /** Distance between resting balls, and where they land (scene units). */
  spacing?: number;
  trayX?: number;
  trayZ?: number;
  trayY?: number;
  ballScale?: number;
  /** The dark floor slab under the tray. */
  tray?: boolean;
  /** Radius of the cage (scene units). */
  cageRadius?: number;
  /** Half-length of an axle through the cage along x (0 = none), for a cage carried on forks. */
  axle?: number;
  /** A hand crank on the right end of the axle. */
  crank?: boolean;
}) {
  const cageRef = useRef<THREE.Group>(null);
  useFrame((_, delta) => {
    // the cage turns about its axle (the x axis)
    if (cageRef.current) cageRef.current.rotation.x += delta * (spinning ? 3 : 0.45);
  });

  const cageBalls = useMemo(() => Array.from({ length: 10 }, (_, i) => i), []);
  const ballR = EJECT_R * ballScale * 0.95;
  const orbit = Math.max(0.05, cageRadius - ballR - 0.03);

  // gold ribs: five meridians through the axle, three rings across it
  const cage = kitCache(`keno-cage-${cageRadius}-${axle}-${crank}`, (k) => {
    const R = cageRadius;
    const tube = 0.028 * (R / 0.55);
    for (let i = 0; i < 5; i++) k.tor(R, tube, C.gold, [0, 0, 0], { rot: [(i * Math.PI) / 5, 0, 0], seg: 40 });
    for (const f of [-0.62, 0, 0.62]) {
      const s = R * f;
      const r = Math.sqrt(R * R - s * s);
      k.tor(r, tube, C.gold, [s, 0, 0], { rot: [0, Math.PI / 2, 0], seg: 36 });
    }
    if (axle > 0) {
      k.cyl(0.02, 0.02, axle * 2, C.goldDeep, [0, 0, 0], { rot: [0, 0, Math.PI / 2], seg: 10 });
      k.sph(0.035, C.gold, [-axle, 0, 0], { seg: 10 });
    }
    if (crank) {
      k.cyl(0.14, 0.14, 0.03, C.pink, [axle, 0, 0], { rot: [0, 0, Math.PI / 2], seg: 20 });
      k.cyl(0.015, 0.015, 0.1, C.goldDeep, [axle + 0.04, 0.12, 0], { rot: [0, 0, Math.PI / 2], seg: 8 });
      k.sph(0.04, C.red, [axle + 0.095, 0.12, 0], { seg: 10 });
    }
  });

  return (
    <group>
      <group ref={cageRef} position={[0, 1.3, 0]}>
        <KitMeshes built={cage} />
      </group>
      <group position={[0, 1.3, 0]}>
        {cageBalls.map((i) => (
          <CageBall key={i} seed={i} orbit={orbit} radius={ballR} color={CAGE_BALL_COLORS[i % CAGE_BALL_COLORS.length]} />
        ))}
      </group>

      {/* collection tray */}
      {tray && (
        <mesh position={[0, 0.02, 0.95]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[6, 1.2]} />
          <meshStandardMaterial color="#0a0d1f" />
        </mesh>
      )}

      {drawn.map((n, i) => (
        <EjectedBall key={n} number={n} index={i} matched={picks.includes(n)} total={drawCount} font={font} spacing={spacing} trayX={trayX} trayZ={trayZ} trayY={trayY} ballScale={ballScale} />
      ))}
    </group>
  );
}
