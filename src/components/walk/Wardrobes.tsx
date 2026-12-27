"use client";

import { Suspense, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Text } from "@react-three/drei";
import * as THREE from "three";
import { WARDROBES, type Wardrobe } from "./world";
import { getWalkState } from "./state";
import { FONT_URL } from "./stations/common";
import Avatar3D from "./online/Avatar3D";
import { useMyAvatar } from "./online/myAvatar";

const GOLD = "#f2c14e";
const PINK = "#ff7ad9";
const SHOW_DISTANCE = 20; // the mannequin only exists while you are near

/** Glass with a soft gradient and a diagonal glint. There is no reflection map in this world, so it is painted. */
function useMirrorTexture() {
  return useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 256;
    const g = c.getContext("2d");
    if (g) {
      const gr = g.createLinearGradient(0, 0, 0, 256);
      gr.addColorStop(0, "#d8efff");
      gr.addColorStop(0.55, "#9cc4e6");
      gr.addColorStop(1, "#6f92b8");
      g.fillStyle = gr;
      g.fillRect(0, 0, 128, 256);
      g.fillStyle = "rgba(255,255,255,0.35)";
      g.beginPath();
      g.moveTo(10, 0);
      g.lineTo(46, 0);
      g.lineTo(-10, 256);
      g.lineTo(-46, 256);
      g.closePath();
      g.fill();
      g.fillStyle = "rgba(255,255,255,0.2)";
      g.beginPath();
      g.moveTo(66, 0);
      g.lineTo(80, 0);
      g.lineTo(24, 256);
      g.lineTo(10, 256);
      g.closePath();
      g.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, []);
}

const gold = { color: GOLD, metalness: 0.45, roughness: 0.35, emissive: GOLD, emissiveIntensity: 0.28 } as const;

function Mirror() {
  const tex = useMirrorTexture();
  // The wall face is at local z = -0.1 for every studio. The frame is 0.12 deep and its back sits on the wall, so it covers the
  // chair rail that runs behind it instead of hanging in front of it.
  return (
    <group position={[0, 0, 0]}>
      {/* frame */}
      <mesh position={[0, 1.3, -0.04]}>
        <boxGeometry args={[1.5, 2.45, 0.12]} />
        <meshStandardMaterial {...gold} />
      </mesh>
      {/* inner lip, a shade darker, so the glass looks set into the frame */}
      <mesh position={[0, 1.3, 0.025]}>
        <boxGeometry args={[1.36, 2.3, 0.03]} />
        <meshStandardMaterial color="#b98a2e" metalness={0.4} roughness={0.45} />
      </mesh>
      {/* glass */}
      <mesh position={[0, 1.3, 0.042]}>
        <planeGeometry args={[1.28, 2.22]} />
        <meshBasicMaterial map={tex} toneMapped={false} />
      </mesh>
      {/* crown */}
      <mesh position={[0, 2.62, -0.04]} scale={[1, 0.5, 0.3]}>
        <sphereGeometry args={[0.3, 20, 14]} />
        <meshStandardMaterial {...gold} />
      </mesh>
      {/* feet */}
      {[-0.55, 0.55].map((x) => (
        <mesh key={x} position={[x, 0.06, 0.12]}>
          <boxGeometry args={[0.14, 0.12, 0.4]} />
          <meshStandardMaterial {...gold} />
        </mesh>
      ))}
    </group>
  );
}

const CLOTHES = ["#e0243a", "#3b82f6", "#f2c14e", "#3fa66b", "#a855f7", "#f97316"];

function Rack() {
  return (
    <group position={[1.75, 0, 0.42]}>
      {[-0.5, 0.5].map((x) => (
        <mesh key={x} position={[x, 0.8, 0]}>
          <cylinderGeometry args={[0.025, 0.025, 1.6, 8]} />
          <meshStandardMaterial {...gold} />
        </mesh>
      ))}
      <mesh position={[0, 1.6, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.02, 0.02, 1.1, 8]} />
        <meshStandardMaterial {...gold} />
      </mesh>
      {[-0.4, -0.24, -0.08, 0.08, 0.24, 0.4].map((x, i) => (
        <group key={x} position={[x, 1.6, 0]} rotation={[0, 0.25, 0]}>
          <mesh position={[0, -0.02, 0]}>
            <boxGeometry args={[0.02, 0.07, 0.02]} />
            <meshStandardMaterial color="#d0d0d8" />
          </mesh>
          {/* a little jacket on each hanger */}
          <mesh position={[0, -0.34, 0]}>
            <boxGeometry args={[0.15, 0.55, 0.07]} />
            <meshStandardMaterial color={CLOTHES[i]} roughness={0.8} />
          </mesh>
          <mesh position={[0, -0.12, 0]}>
            <boxGeometry args={[0.24, 0.1, 0.07]} />
            <meshStandardMaterial color={CLOTHES[i]} roughness={0.8} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 0.02, 0]}>
        <cylinderGeometry args={[0.58, 0.58, 0.04, 28]} />
        <meshStandardMaterial color="#2a1a3a" roughness={0.6} />
      </mesh>
    </group>
  );
}

function Mannequin({ near }: { near: boolean }) {
  const config = useMyAvatar();
  const spin = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (spin.current) spin.current.rotation.y += dt * 0.6;
  });
  return (
    <group position={[-1.75, 0, 0.42]}>
      <mesh position={[0, 0.1, 0]}>
        <cylinderGeometry args={[0.46, 0.5, 0.2, 36]} />
        <meshStandardMaterial color="#2a1a3a" roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.205, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.37, 0.43, 40]} />
        <meshBasicMaterial color={PINK} toneMapped={false} />
      </mesh>
      {/* spotlight beam */}
      <mesh position={[0, 1.6, 0]}>
        <cylinderGeometry args={[0.3, 0.48, 3, 24, 1, true]} />
        <meshBasicMaterial color={PINK} transparent opacity={0.07} depthWrite={false} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
      {near && (
        <group ref={spin} position={[0, 0.2, 0]}>
          <Avatar3D config={config} />
        </group>
      )}
    </group>
  );
}

function Sign() {
  // back of the plate on the wall (face at local z = -0.1, plus the 0.03 wall-shade decal)
  return (
    <group position={[0, 3.05, -0.04]}>
      <mesh>
        <boxGeometry args={[3.1, 0.5, 0.06]} />
        <meshStandardMaterial color="#1b1226" roughness={0.6} />
      </mesh>
      <mesh position={[0, -0.27, 0.01]}>
        <boxGeometry args={[3.1, 0.04, 0.06]} />
        <meshBasicMaterial color={PINK} toneMapped={false} />
      </mesh>
      <Suspense fallback={null}>
        <Text position={[0, 0.02, 0.035]} font={FONT_URL} fontSize={0.3} color={GOLD} anchorX="center" anchorY="middle" material-toneMapped={false}>
          STYLE STUDIO
        </Text>
      </Suspense>
    </group>
  );
}

function Studio({ w }: { w: Wardrobe }) {
  const [near, setNear] = useState(false);
  const group = useRef<THREE.Group>(null);
  useFrame(() => {
    const s = getWalkState();
    const d = Math.hypot(s.x - w.position[0], s.z - w.position[1]);
    // hysteresis so the mannequin doesn't flicker at the boundary
    const want = near ? d < SHOW_DISTANCE + 3 : d < SHOW_DISTANCE;
    if (want !== near) setNear(want);
  });
  return (
    <group ref={group} position={[w.position[0], 0, w.position[1]]} rotation={[0, w.yaw, 0]}>
      <Mirror />
      <Rack />
      <Mannequin near={near} />
      <Sign />
      {/* glowing floor ring in front of the mirror: "stand here" */}
      <mesh position={[0, 0.016, 1.6]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.55, 0.65, 48]} />
        <meshBasicMaterial color={GOLD} toneMapped={false} polygonOffset polygonOffsetFactor={-3} polygonOffsetUnits={-3} />
      </mesh>
    </group>
  );
}

export default function Wardrobes() {
  return (
    <group>
      {WARDROBES.map((w) => (
        <Studio key={w.id} w={w} />
      ))}
    </group>
  );
}
