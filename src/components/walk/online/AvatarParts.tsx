"use client";

import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { AvatarConfig } from "@/lib/avatar";

/** Material shorthand so the part models below stay readable. */
export function M({ c, r = 0.55, m = 0.05, e, ei = 1, t, o }: { c: string; r?: number; m?: number; e?: string; ei?: number; t?: boolean; o?: number }) {
  // The world has no environment map, so a fully metallic material renders black. "Metal" items get a softer metalness
  // plus a faint glow of their own colour, which keeps gold looking like gold under plain lights.
  const metal = m > 0.4;
  const metalness = metal ? 0.45 : m;
  const emissive = e ?? (metal ? c : "#000000");
  const intensity = e ? ei : metal ? 0.28 : 0;
  return <meshStandardMaterial color={c} roughness={r} metalness={metalness} emissive={emissive} emissiveIntensity={intensity} transparent={t} opacity={o ?? 1} toneMapped={!e} />;
}

const GOLD = "#f2c14e";
const cone = (n: number) => Array.from({ length: n }, (_, i) => i);

/* ---------------------------------- hair ---------------------------------- */

function HairCap({ color, size = 0.16 }: { color: string; size?: number }) {
  return (
    <mesh position={[0, 0.015, -0.01]} rotation={[-0.35, 0, 0]} scale={[1, 1.08, 1.04]} castShadow>
      <sphereGeometry args={[size, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.58]} />
      <M c={color} r={0.85} />
    </mesh>
  );
}

export function Hair({ style, color }: { style: string; color: string }) {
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

export function Hat({ id, shirt }: { id: string; shirt: string }) {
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
          <mesh>
            <cylinderGeometry args={[0.29, 0.29, 0.012, 32]} />
            <M c="#8a5a2b" r={0.8} />
          </mesh>
          <mesh position={[0, 0.07, 0]}>
            <cylinderGeometry args={[0.115, 0.15, 0.14, 24]} />
            <M c="#8a5a2b" r={0.8} />
          </mesh>
          <mesh position={[0, 0.02, 0]}>
            <cylinderGeometry args={[0.153, 0.153, 0.03, 24]} />
            <M c="#2b1d10" r={0.7} />
          </mesh>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[s * 0.27, 0.025, 0]} rotation={[0, 0, s * 0.5]}>
              <boxGeometry args={[0.1, 0.012, 0.24]} />
              <M c="#8a5a2b" r={0.8} />
            </mesh>
          ))}
        </group>
      );
    case "headphones":
      return (
        <group position={[0, 0.02, 0]}>
          <mesh rotation={[0, 0, 0]}>
            <torusGeometry args={[0.175, 0.016, 8, 32, Math.PI]} />
            <M c="#1d1f27" r={0.4} m={0.4} />
          </mesh>
          {[-1, 1].map((s) => (
            <group key={s} position={[s * 0.175, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
              <mesh>
                <cylinderGeometry args={[0.06, 0.06, 0.05, 20]} />
                <M c="#1d1f27" r={0.35} m={0.4} />
              </mesh>
              <mesh position={[0, s * 0.026, 0]}>
                <cylinderGeometry args={[0.04, 0.04, 0.008, 20]} />
                <M c="#22d3ee" e="#22d3ee" ei={1.6} />
              </mesh>
            </group>
          ))}
        </group>
      );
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
          <mesh position={[0, 0.2, -0.03]} rotation={[-0.18, 0, 0]}>
            <coneGeometry args={[0.16, 0.42, 24]} />
            <M c="#4b2a9a" r={0.7} />
          </mesh>
          {cone(5).map((i) => (
            <mesh key={i} position={[Math.sin(i * 1.7) * 0.13, 0.04 + i * 0.065, Math.cos(i * 1.7) * 0.13 - 0.02]}>
              <octahedronGeometry args={[0.018]} />
              <M c={GOLD} e={GOLD} ei={1.8} />
            </mesh>
          ))}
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
        <group position={[0, 0.17, 0]}>
          <mesh>
            <cylinderGeometry args={[0.13, 0.115, 0.09, 5]} />
            <M c={GOLD} m={0.95} r={0.2} />
          </mesh>
          {cone(5).map((i) => {
            const a = (i / 5) * Math.PI * 2;
            return (
              <group key={i} position={[Math.sin(a) * 0.12, 0.085, Math.cos(a) * 0.12]}>
                <mesh>
                  <coneGeometry args={[0.035, 0.1, 4]} />
                  <M c={GOLD} m={0.95} r={0.2} />
                </mesh>
                <mesh position={[0, 0.06, 0]}>
                  <sphereGeometry args={[0.014, 8, 8]} />
                  <M c={["#e11d48", "#2f8fd8", "#22c55e"][i % 3]} e={["#e11d48", "#2f8fd8", "#22c55e"][i % 3]} ei={1.2} />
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

/* ---------------------------------- glasses --------------------------------- */

export function Glasses({ id }: { id: string }) {
  const arms = (
    <>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 0.145, 0, 0.05]}>
          <boxGeometry args={[0.008, 0.008, 0.2]} />
          <M c="#111116" />
        </mesh>
      ))}
    </>
  );
  switch (id) {
    case "round":
      return (
        <group position={[0, 0.03, 0.135]}>
          {[-1, 1].map((s) => (
            <group key={s} position={[s * 0.06, 0, 0]}>
              <mesh>
                <torusGeometry args={[0.046, 0.0065, 8, 24]} />
                <M c="#1b1b22" m={0.6} r={0.3} />
              </mesh>
              <mesh>
                <circleGeometry args={[0.044, 20]} />
                <M c="#9dd6ff" t o={0.25} r={0.1} />
              </mesh>
            </group>
          ))}
          <mesh>
            <boxGeometry args={[0.03, 0.007, 0.007]} />
            <M c="#1b1b22" />
          </mesh>
          {arms}
        </group>
      );
    case "shades":
      return (
        <group position={[0, 0.03, 0.14]}>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[s * 0.062, 0, 0]}>
              <boxGeometry args={[0.095, 0.052, 0.01]} />
              <M c="#0a0a10" r={0.08} m={0.6} />
            </mesh>
          ))}
          <mesh>
            <boxGeometry args={[0.03, 0.01, 0.01]} />
            <M c="#0a0a10" />
          </mesh>
          {arms}
        </group>
      );
    case "monocle":
      return (
        <group position={[0.058, 0.03, 0.14]}>
          <mesh>
            <torusGeometry args={[0.05, 0.007, 8, 24]} />
            <M c={GOLD} m={0.95} r={0.2} />
          </mesh>
          <mesh>
            <circleGeometry args={[0.048, 20]} />
            <M c="#ffffff" t o={0.18} r={0.05} />
          </mesh>
          <mesh position={[0.02, -0.09, 0]} rotation={[0, 0, 0.2]}>
            <cylinderGeometry args={[0.003, 0.003, 0.14, 4]} />
            <M c={GOLD} m={0.95} r={0.2} />
          </mesh>
        </group>
      );
    case "visor":
      return (
        <group position={[0, 0.035, 0.12]}>
          <mesh rotation={[0, 0, 0]}>
            <cylinderGeometry args={[0.158, 0.158, 0.06, 28, 1, true, -Math.PI * 0.42, Math.PI * 0.84]} />
            <meshStandardMaterial color="#22d3ee" emissive="#22d3ee" emissiveIntensity={1.4} side={THREE.DoubleSide} transparent opacity={0.85} toneMapped={false} />
          </mesh>
        </group>
      );
    default:
      return null;
  }
}

/* ------------------------------------ neck ---------------------------------- */

export function Neckwear({ id }: { id: string }) {
  switch (id) {
    case "scarf":
      return (
        <group position={[0, 1.42, 0]}>
          <mesh rotation={[Math.PI / 2, 0, 0]} scale={[1, 0.85, 1]}>
            <torusGeometry args={[0.105, 0.045, 10, 24]} />
            <M c="#c1273a" r={0.95} />
          </mesh>
          <mesh position={[0.07, -0.13, 0.12]} rotation={[0.1, 0, -0.1]}>
            <boxGeometry args={[0.075, 0.26, 0.025]} />
            <M c="#c1273a" r={0.95} />
          </mesh>
          <mesh position={[0.07, -0.2, 0.125]}>
            <boxGeometry args={[0.075, 0.03, 0.028]} />
            <M c="#e9e9ef" r={0.95} />
          </mesh>
        </group>
      );
    case "bowtie":
      return (
        <group position={[0, 1.452, 0.082]}>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[s * 0.048, 0, 0]} rotation={[0, 0, (-s * Math.PI) / 2]} scale={[1, 1, 0.55]}>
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
    case "tie":
      return (
        <group position={[0, 1.33, 0.16]}>
          <mesh position={[0, 0.07, 0.0]}>
            <boxGeometry args={[0.05, 0.05, 0.02]} />
            <M c="#7a3df0" r={0.4} />
          </mesh>
          <mesh position={[0, -0.07, 0.003]} rotation={[0.06, 0, 0]}>
            <boxGeometry args={[0.065, 0.2, 0.015]} />
            <M c="#7a3df0" r={0.4} />
          </mesh>
          <mesh position={[0, -0.05, 0.012]} rotation={[0.06, 0, 0]}>
            <boxGeometry args={[0.067, 0.02, 0.004]} />
            <M c="#f4f4f8" r={0.4} />
          </mesh>
        </group>
      );
    case "chain":
      return (
        <group>
          <mesh position={[0, 1.42, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[1, 0.8, 1]}>
            <torusGeometry args={[0.18, 0.013, 8, 40]} />
            <M c={GOLD} m={1} r={0.15} />
          </mesh>
          <mesh position={[0, 1.37, 0.154]}>
            <cylinderGeometry args={[0.006, 0.006, 0.11, 6]} />
            <M c={GOLD} m={1} r={0.15} />
          </mesh>
          <mesh position={[0, 1.3, 0.158]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.035, 0.035, 0.016, 20]} />
            <M c={GOLD} m={1} r={0.1} e={GOLD} ei={0.3} />
          </mesh>
        </group>
      );
    case "medal":
      return (
        <group position={[0, 1.38, 0.0]}>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[s * 0.06, -0.06, 0.15]} rotation={[0, 0, s * 0.45]}>
              <boxGeometry args={[0.028, 0.22, 0.01]} />
              <M c={s > 0 ? "#f4f4f8" : "#c1273a"} r={0.7} />
            </mesh>
          ))}
          <mesh position={[0, -0.2, 0.17]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.055, 0.055, 0.012, 24]} />
            <M c={GOLD} m={1} r={0.15} />
          </mesh>
          <mesh position={[0, -0.2, 0.177]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.035, 0.035, 0.004, 24]} />
            <M c="#fff2b3" m={1} r={0.3} />
          </mesh>
        </group>
      );
    default:
      return null;
  }
}

/* ------------------------------------ back ---------------------------------- */

function Cape({ walk }: { walk: number }) {
  const g = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!g.current) return;
    const t = clock.getElapsedTime();
    g.current.rotation.x = 0.1 + walk * 0.35 + Math.sin(t * 5) * 0.05 * (0.4 + walk);
  });
  return (
    <group ref={g} position={[0, 1.42, -0.17]}>
      <mesh position={[0, -0.48, -0.02]} castShadow>
        <boxGeometry args={[0.5, 0.96, 0.014]} />
        <M c="#b01535" r={0.7} />
      </mesh>
      <mesh position={[0, -0.96, -0.02]}>
        <boxGeometry args={[0.5, 0.025, 0.018]} />
        <M c={GOLD} m={0.9} r={0.25} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 0.2, 0.0, 0.03]}>
          <sphereGeometry args={[0.03, 10, 10]} />
          <M c={GOLD} m={1} r={0.15} />
        </mesh>
      ))}
    </group>
  );
}

function Feather({ angle, len, width, z = 0, shade = "#ffffff" }: { angle: number; len: number; width: number; z?: number; shade?: string }) {
  return (
    <group rotation={[0, 0, angle]} position={[0, 0, z]}>
      <mesh position={[len / 2, 0, 0]} scale={[len / 2, width, 0.012]} castShadow>
        <sphereGeometry args={[1, 14, 10]} />
        <M c={shade} r={0.8} e="#cfe8ff" ei={0.3} />
      </mesh>
    </group>
  );
}

function Wings({ walk }: { walk: number }) {
  const l = useRef<THREE.Group>(null);
  const r = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const a = 0.35 + Math.sin(clock.getElapsedTime() * (2 + walk * 4)) * (0.16 + walk * 0.12);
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

export function BackItem({ id, walk }: { id: string; walk: number }) {
  switch (id) {
    case "backpack":
      return (
        <group>
          <mesh position={[0, 1.18, -0.2]} castShadow>
            <boxGeometry args={[0.3, 0.38, 0.14]} />
            <M c="#3b5bdb" r={0.8} />
          </mesh>
          <mesh position={[0, 1.1, -0.28]}>
            <boxGeometry args={[0.2, 0.14, 0.03]} />
            <M c="#2f46ad" r={0.8} />
          </mesh>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[s * 0.11, 1.28, 0.02]}>
              <boxGeometry args={[0.045, 0.04, 0.38]} />
              <M c="#2f46ad" r={0.8} />
            </mesh>
          ))}
        </group>
      );
    case "cape":
      return <Cape walk={walk} />;
    case "jetpack":
      return (
        <group>
          <mesh position={[0, 1.2, -0.2]}>
            <boxGeometry args={[0.28, 0.3, 0.07]} />
            <M c="#4a4f5c" m={0.5} r={0.4} />
          </mesh>
          {[-1, 1].map((s) => (
            <group key={s} position={[s * 0.09, 1.18, -0.26]}>
              <mesh>
                <cylinderGeometry args={[0.06, 0.06, 0.34, 16]} />
                <M c="#c9ced8" m={0.9} r={0.25} />
              </mesh>
              <mesh position={[0, -0.2, 0]}>
                <cylinderGeometry args={[0.05, 0.035, 0.07, 12]} />
                <M c="#2b2f3a" m={0.6} />
              </mesh>
              <Flame position={[0, -0.24, 0]} size={1.4} />
            </group>
          ))}
        </group>
      );
    case "wings":
      return <Wings walk={walk} />;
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

export function Aura({ id }: { id: string }) {
  if (id === "sparkles") return <Sparkles />;
  if (id === "ring") return <NeonRing />;
  if (id === "flames") return <Flames />;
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

/** Details layered on the torso: hood, lapels, zips, pockets, trims. */
export function TopDetails({ a }: { a: AvatarConfig }) {
  const st = topStyle(a);
  const metal = st.metal ? { m: 1, r: 0.15 } : {};
  switch (a.top) {
    case "hoodie":
      return (
        <group>
          <mesh position={[0, 1.45, -0.075]} scale={[1, 0.7, 0.8]} castShadow>
            <torusGeometry args={[0.12, 0.055, 10, 24]} />
            <M c={st.color} r={0.95} />
          </mesh>
          <mesh position={[0, 1.02, 0.155]}>
            <boxGeometry args={[0.24, 0.1, 0.035]} />
            <M c="#000000" o={0.18} t r={1} />
          </mesh>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[s * 0.035, 1.33, 0.165]}>
              <cylinderGeometry args={[0.006, 0.006, 0.14, 6]} />
              <M c="#e9e9ef" />
            </mesh>
          ))}
        </group>
      );
    case "varsity":
      return (
        <group>
          <mesh position={[0, 0.92, 0]} scale={[1, 1, 0.73]}>
            <cylinderGeometry args={[0.17, 0.17, 0.05, 24]} />
            <M c="#f4efe2" r={0.9} />
          </mesh>
          <mesh position={[0.075, 1.27, 0.165]}>
            <boxGeometry args={[0.07, 0.07, 0.012]} />
            <M c="#f4efe2" r={0.9} />
          </mesh>
          <mesh position={[0, 1.15, 0.172]}>
            <boxGeometry args={[0.012, 0.5, 0.01]} />
            <M c="#e9e9ef" m={0.5} />
          </mesh>
        </group>
      );
    case "bomber":
      return (
        <group>
          <mesh position={[0, 0.93, 0]} scale={[1, 1, 0.73]}>
            <cylinderGeometry args={[0.19, 0.175, 0.07, 24]} />
            <M c="#2b2f3a" r={0.9} />
          </mesh>
          <mesh position={[0, 1.44, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[1, 0.8, 1]}>
            <torusGeometry args={[0.11, 0.03, 8, 24]} />
            <M c="#2b2f3a" r={0.9} />
          </mesh>
          <mesh position={[0, 1.18, 0.175]}>
            <boxGeometry args={[0.014, 0.55, 0.01]} />
            <M c="#c9ced8" m={0.9} r={0.2} />
          </mesh>
        </group>
      );
    case "suit":
    case "tux":
      return (
        <group>
          <mesh position={[0, 1.27, 0.158]}>
            <boxGeometry args={[0.1, 0.3, 0.012]} />
            <M c="#f4efe2" r={0.6} />
          </mesh>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[s * 0.075, 1.3, 0.168]} rotation={[0, 0, s * 0.3]}>
              <boxGeometry args={[0.05, 0.3, 0.015]} />
              <M c={a.top === "tux" ? "#1c1c24" : st.color} r={a.top === "tux" ? 0.2 : 0.6} m={a.top === "tux" ? 0.5 : 0.05} />
            </mesh>
          ))}
          {a.top === "tux" ? null : [0, 1].map((i) => (
            <mesh key={i} position={[0.03, 1.1 - i * 0.12, 0.178]}>
              <sphereGeometry args={[0.012, 8, 8]} />
              <M c="#111116" />
            </mesh>
          ))}
        </group>
      );
    case "gold":
      return (
        <group>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[s * 0.07, 1.3, 0.168]} rotation={[0, 0, s * 0.25]}>
              <boxGeometry args={[0.04, 0.3, 0.014]} />
              <M c="#fff2b3" {...metal} m={1} r={0.1} />
            </mesh>
          ))}
          <mesh position={[0, 0.93, 0]} scale={[1, 1, 0.73]}>
            <cylinderGeometry args={[0.185, 0.17, 0.04, 24]} />
            <M c="#fff2b3" m={1} r={0.1} />
          </mesh>
        </group>
      );
    default:
      return null;
  }
}

export function bottomSpec(a: AvatarConfig) {
  switch (a.bottom) {
    case "shorts":
      return { len: 0.22, color: a.pants, rad: 0.092 };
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

export function Shoe({ id, accent }: { id: string; accent: string }) {
  switch (id) {
    case "boots":
      return (
        <group>
          <mesh position={[0, -0.7, 0]}>
            <cylinderGeometry args={[0.083, 0.09, 0.2, 14]} />
            <M c="#5a3a1e" r={0.75} />
          </mesh>
          <mesh position={[0, -0.78, 0.045]} scale={[1, 0.75, 1.7]}>
            <sphereGeometry args={[0.085, 14, 12]} />
            <M c="#5a3a1e" r={0.75} />
          </mesh>
          <mesh position={[0, -0.815, 0.05]}>
            <boxGeometry args={[0.14, 0.03, 0.27]} />
            <M c="#1b1209" r={0.9} />
          </mesh>
        </group>
      );
    case "dress":
    case "goldshoes": {
      const gold = id === "goldshoes";
      return (
        <group>
          <mesh position={[0, -0.775, 0.05]} scale={[1, 0.65, 1.85]}>
            <sphereGeometry args={[0.085, 16, 12]} />
            <M c={gold ? GOLD : "#14141a"} r={gold ? 0.15 : 0.15} m={gold ? 1 : 0.3} />
          </mesh>
          <mesh position={[0, -0.815, 0.045]}>
            <boxGeometry args={[0.13, 0.025, 0.27]} />
            <M c={gold ? "#8a6a1c" : "#0a0a0e"} r={0.5} />
          </mesh>
        </group>
      );
    }
    case "lightup":
      return (
        <group>
          <mesh position={[0, -0.765, 0.05]} scale={[1, 0.75, 1.75]}>
            <sphereGeometry args={[0.085, 16, 12]} />
            <M c="#f4efe2" r={0.5} />
          </mesh>
          <mesh position={[0, -0.815, 0.05]}>
            <boxGeometry args={[0.145, 0.035, 0.28]} />
            <M c="#22d3ee" e="#22d3ee" ei={2} />
          </mesh>
        </group>
      );
    default:
      return (
        <group>
          <mesh position={[0, -0.765, 0.05]} scale={[1, 0.75, 1.75]}>
            <sphereGeometry args={[0.085, 16, 12]} />
            <M c="#f4efe2" r={0.6} />
          </mesh>
          <mesh position={[0, -0.74, 0.06]} scale={[1.02, 0.3, 0.9]}>
            <sphereGeometry args={[0.085, 12, 10]} />
            <M c={accent} r={0.6} />
          </mesh>
          <mesh position={[0, -0.815, 0.05]}>
            <boxGeometry args={[0.14, 0.03, 0.275]} />
            <M c="#e9e9ef" r={0.9} />
          </mesh>
        </group>
      );
  }
}
