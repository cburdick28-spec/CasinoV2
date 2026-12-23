"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { AvatarConfig } from "@/lib/avatar";
import { Aura, BackItem, Glasses, Hair, Hat, M, Neckwear, Shoe, TopDetails, bottomSpec, topStyle } from "./AvatarParts";

/** Torso profile (radius, height above the hips), turned into a smooth waist-chest-shoulder shape. */
function useTorsoGeometry() {
  return useMemo(() => {
    const pts = [
      [0.0, 0.0],
      [0.162, 0.0],
      [0.182, 0.05],
      [0.158, 0.22],
      [0.185, 0.38],
      [0.205, 0.47],
      [0.185, 0.54],
      [0.1, 0.585],
      [0.0, 0.6],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    return new THREE.LatheGeometry(pts, 32);
  }, []);
}

/** A ~1.75m tall player model, origin at the feet, facing +z. `walk` (0..1) swings the limbs; `seated` bends the legs. */
export default function Avatar3D({ config, walk = 0, seated = false }: { config: AvatarConfig; walk?: number; seated?: boolean }) {
  const legL = useRef<THREE.Group>(null);
  const legR = useRef<THREE.Group>(null);
  const armL = useRef<THREE.Group>(null);
  const armR = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const t = useRef(0);
  const torso = useTorsoGeometry();

  useFrame((_, dt) => {
    t.current += dt * (4 + walk * 5);
    const sw = Math.sin(t.current) * 0.7 * walk;
    if (seated) {
      if (legL.current) legL.current.rotation.x = -1.45;
      if (legR.current) legR.current.rotation.x = -1.45;
      if (armL.current) armL.current.rotation.x = -0.8;
      if (armR.current) armR.current.rotation.x = -0.8;
    } else {
      if (legL.current) legL.current.rotation.x = sw;
      if (legR.current) legR.current.rotation.x = -sw;
      // a little idle breathing sway in the arms
      const idle = Math.sin(t.current * 0.35) * 0.04 * (1 - walk);
      if (armL.current) armL.current.rotation.x = -sw + idle;
      if (armR.current) armR.current.rotation.x = sw - idle;
    }
    if (bodyRef.current) bodyRef.current.position.y = Math.abs(Math.sin(t.current)) * 0.025 * walk;
  });

  const { skin, hair, shirt } = config;
  const top = topStyle(config);
  const bot = bottomSpec(config);
  const sleeveColor = top.sleeveColor ?? top.color;
  const skinM = { c: skin, r: 0.6 } as const;
  const armLen = top.longSleeves ? 0.36 : 0.13;

  return (
    <group position={[0, seated ? -0.28 : 0, 0]}>
      <group ref={bodyRef}>
        {/* legs */}
        {[-1, 1].map((s) => (
          <group key={s} ref={s < 0 ? legL : legR} position={[s * 0.095, 0.88, 0]}>
            <mesh position={[0, -0.41, 0]} castShadow>
              <capsuleGeometry args={[0.072, 0.64, 6, 14]} />
              <M {...skinM} />
            </mesh>
            {/* trousers */}
            <mesh position={[0, -bot.len / 2 - 0.045, 0]} castShadow>
              <capsuleGeometry args={[bot.rad, bot.len, 6, 14]} />
              <M c={bot.color} r={0.85} />
            </mesh>
            {bot.cuff && (
              <mesh position={[0, -0.72, 0]} rotation={[Math.PI / 2, 0, 0]}>
                <torusGeometry args={[0.078, 0.02, 8, 16]} />
                <M c="#e9e9ef" r={0.9} />
              </mesh>
            )}
            {bot.pockets && (
              <mesh position={[s * 0.088, -0.28, 0.02]}>
                <boxGeometry args={[0.03, 0.12, 0.1]} />
                <M c={bot.color} r={0.9} />
              </mesh>
            )}
            {bot.crease && (
              <mesh position={[0, -0.4, 0.088]}>
                <boxGeometry args={[0.01, 0.6, 0.005]} />
                <M c="#14161f" />
              </mesh>
            )}
            <Shoe id={config.shoes} accent={shirt} />
          </group>
        ))}
        {/* hips */}
        <mesh position={[0, 0.875, 0]} scale={[1, 1, 0.77]} castShadow>
          <sphereGeometry args={[0.17, 24, 16]} />
          <M c={bot.color} r={0.85} />
        </mesh>
        {config.bottom === "slacks" || config.bottom === "cargo" ? (
          <mesh position={[0, 0.98, 0]} scale={[1, 1, 0.78]}>
            <cylinderGeometry args={[0.172, 0.172, 0.03, 24]} />
            <M c="#2b1d10" r={0.6} />
          </mesh>
        ) : null}

        {/* torso */}
        <mesh geometry={torso} position={[0, 0.88, 0]} scale={[top.flare, 1, top.flare * 0.74]} castShadow>
          {top.metal ? <M c={top.color} m={1} r={0.12} /> : <M c={top.color} r={config.top === "tux" ? 0.3 : 0.7} />}
        </mesh>
        <TopDetails a={config} />

        {/* arms */}
        {[-1, 1].map((s) => (
          <group key={s} ref={s < 0 ? armL : armR} position={[s * 0.27, 1.38, 0]}>
            <mesh position={[0, -0.24, 0]} castShadow>
              <capsuleGeometry args={[0.048, 0.34, 6, 12]} />
              <M {...skinM} />
            </mesh>
            <mesh position={[0, -0.51, 0]}>
              <sphereGeometry args={[0.056, 14, 12]} />
              <M {...skinM} />
            </mesh>
            <mesh position={[0, -armLen / 2 - 0.045, 0]} castShadow>
              <capsuleGeometry args={[0.06, armLen, 6, 12]} />
              {top.metal ? <M c={sleeveColor} m={1} r={0.12} /> : <M c={sleeveColor} r={0.8} />}
            </mesh>
            {top.cuff && (
              <mesh position={[0, -0.44, 0]} rotation={[Math.PI / 2, 0, 0]}>
                <torusGeometry args={[0.055, 0.013, 8, 16]} />
                <M c={top.cuff} r={0.7} />
              </mesh>
            )}
          </group>
        ))}

        {/* neck + head */}
        <mesh position={[0, 1.46, 0]}>
          <cylinderGeometry args={[0.058, 0.068, 0.11, 14]} />
          <M {...skinM} />
        </mesh>
        <group position={[0, 1.62, 0]}>
          <mesh scale={[1, 1.1, 1.02]} castShadow>
            <sphereGeometry args={[0.15, 28, 22]} />
            <M {...skinM} />
          </mesh>
          {[-1, 1].map((s) => (
            <group key={s}>
              <mesh position={[s * 0.147, -0.005, 0]} scale={[0.5, 1, 0.8]}>
                <sphereGeometry args={[0.032, 10, 10]} />
                <M {...skinM} />
              </mesh>
              <mesh position={[s * 0.055, 0.025, 0.13]} scale={[1, 1.05, 0.5]}>
                <sphereGeometry args={[0.03, 14, 12]} />
                <M c="#fbfbfd" r={0.3} />
              </mesh>
              <mesh position={[s * 0.055, 0.025, 0.145]}>
                <sphereGeometry args={[0.017, 12, 10]} />
                <M c="#1f2433" r={0.15} />
              </mesh>
              <mesh position={[s * 0.052, 0.032, 0.158]}>
                <sphereGeometry args={[0.005, 6, 6]} />
                <M c="#ffffff" e="#ffffff" />
              </mesh>
              <mesh position={[s * 0.055, 0.075, 0.138]} rotation={[0, 0, s * -0.12]}>
                <boxGeometry args={[0.05, 0.009, 0.012]} />
                <M c={hair} r={0.9} />
              </mesh>
            </group>
          ))}
          <mesh position={[0, -0.01, 0.152]} scale={[0.9, 1.2, 1]}>
            <sphereGeometry args={[0.02, 10, 10]} />
            <M {...skinM} />
          </mesh>
          <mesh position={[0, -0.063, 0.128]} rotation={[0.1, 0, Math.PI]}>
            <torusGeometry args={[0.035, 0.006, 6, 14, Math.PI]} />
            <M c="#7a2f35" r={0.5} />
          </mesh>
          <Hair style={config.hairStyle} color={hair} />
          <Hat id={config.hat} shirt={shirt} />
          <Glasses id={config.glasses} />
        </group>

        <Neckwear id={config.neck} />
        <BackItem id={config.back} walk={walk} />
      </group>
      <Aura id={config.aura} />
    </group>
  );
}
