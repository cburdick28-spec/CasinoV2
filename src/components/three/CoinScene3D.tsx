"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

const DURATION = 1100; // matches FLIP_DURATION / the old .coin-3d transition
const COIN_R = 0.9;
const COIN_T = 0.16;
/** Height of the stand's top surface; the coin rests on it standing on its rim. */
const STAND_TOP = 0.06;
const REST_Y = STAND_TOP + COIN_R;

function easeOut(t: number) {
  return 1 - Math.pow(1 - t, 3);
}

function faceTexture(kind: "heads" | "tails"): THREE.CanvasTexture {
  const S = 512;
  const canvas = document.createElement("canvas");
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext("2d")!;
  const heads = kind === "heads";
  const light = heads ? "#fff3c4" : "#f4f4f4";
  const mid = heads ? "#ffd54a" : "#c3c8d2";
  const dark = heads ? "#a8760f" : "#6f7583";
  const ink = heads ? "#5a3d00" : "#2b2f3a";

  const grad = ctx.createRadialGradient(190, 170, 20, 256, 256, 300);
  grad.addColorStop(0, light);
  grad.addColorStop(0.55, mid);
  grad.addColorStop(1, dark);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(256, 256, 256, 0, Math.PI * 2);
  ctx.fill();

  // raised rim and an inner beaded ring
  ctx.strokeStyle = "rgba(255,255,255,0.55)";
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(256, 256, 236, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = "rgba(0,0,0,0.25)";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(256, 256, 222, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = dark;
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(256 + Math.cos(a) * 200, 256 + Math.sin(a) * 200, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  // emblem above the letter: a star on heads, a crown on tails (also shows which way is up)
  ctx.fillStyle = ink;
  if (heads) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 ? 24 : 56;
      const x = 256 + Math.cos(a) * r;
      const y = 124 + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(196, 160);
    ctx.lineTo(196, 100);
    ctx.lineTo(226, 130);
    ctx.lineTo(256, 84);
    ctx.lineTo(286, 130);
    ctx.lineTo(316, 100);
    ctx.lineTo(316, 160);
    ctx.closePath();
    ctx.fill();
    for (const x of [196, 256, 316]) {
      ctx.beginPath();
      ctx.arc(x, x === 256 ? 78 : 94, 9, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.font = "900 250px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(255,255,255,0.45)";
  ctx.fillText(heads ? "H" : "T", 258, 338);
  ctx.fillStyle = ink;
  ctx.fillText(heads ? "H" : "T", 256, 336);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  // A cylinder cap's UVs are turned a quarter turn against the coin once it stands up on its rim; turn the picture back.
  tex.center.set(0.5, 0.5);
  tex.rotation = Math.PI / 2;
  tex.needsUpdate = true;
  return tex;
}

let headsTexture: THREE.CanvasTexture | null = null;
function getHeadsTexture(): THREE.CanvasTexture {
  if (!headsTexture) headsTexture = faceTexture("heads");
  return headsTexture;
}
let tailsTexture: THREE.CanvasTexture | null = null;
function getTailsTexture(): THREE.CanvasTexture {
  if (!tailsTexture) tailsTexture = faceTexture("tails");
  return tailsTexture;
}

/** The reeded (finely ridged) edge of the coin. */
let edgeTexture: THREE.CanvasTexture | null = null;
function getEdgeTexture(): THREE.CanvasTexture {
  if (edgeTexture) return edgeTexture;
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 16;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#a8760f";
  ctx.fillRect(0, 0, 512, 16);
  ctx.fillStyle = "#f1c548";
  for (let x = 0; x < 512; x += 4) ctx.fillRect(x, 0, 2, 16);
  edgeTexture = new THREE.CanvasTexture(canvas);
  edgeTexture.colorSpace = THREE.SRGBColorSpace;
  edgeTexture.needsUpdate = true;
  return edgeTexture;
}

/**
 * A real 3D coin: a short cylinder whose two caps carry canvas-texture H/T
 * faces and a reeded edge, standing on its rim in a little stand. `rotation`
 * is the same target-rotation-in-degrees value the page already computes
 * from the real server result before animating — this component just tweens
 * its own displayed rotation toward that target instead of letting a CSS
 * transition do it.
 *
 * The scene's y = 0 is the surface the stand sits on (`groundY` shifts the whole thing, `scale` sizes it; the defaults
 * stand a half-size coin on the 2D page's floor, inside that page's short canvas).
 */
export default function CoinScene3D({ rotation, flipping, groundY = -0.06, scale = 0.5 }: { rotation: number; flipping: boolean; groundY?: number; scale?: number }) {
  const spinRef = useRef<THREE.Group>(null);
  const shadowRef = useRef<THREE.Mesh>(null);
  const fromRef = useRef(0);
  const toRef = useRef(0);
  const startRef = useRef(Date.now());
  const prevRotationRef = useRef(rotation);
  const materials = useMemo<THREE.Material[]>(
    () => [
      new THREE.MeshStandardMaterial({ map: getEdgeTexture(), metalness: 0.6, roughness: 0.35 }),
      new THREE.MeshStandardMaterial({ map: getHeadsTexture(), emissiveMap: getHeadsTexture(), emissive: "#ffffff", emissiveIntensity: 0.25, metalness: 0.3, roughness: 0.4 }),
      new THREE.MeshStandardMaterial({ map: getTailsTexture(), emissiveMap: getTailsTexture(), emissive: "#ffffff", emissiveIntensity: 0.25, metalness: 0.3, roughness: 0.4 }),
    ],
    [],
  );
  useEffect(() => () => materials.forEach((m) => m.dispose()), [materials]);

  useEffect(() => {
    if (rotation !== prevRotationRef.current) {
      fromRef.current = prevRotationRef.current;
      toRef.current = rotation;
      startRef.current = Date.now();
      prevRotationRef.current = rotation;
    }
  }, [rotation]);

  useFrame(() => {
    const g = spinRef.current;
    if (!g) return;
    const elapsed = Date.now() - startRef.current;
    const t = Math.min(1, elapsed / DURATION);
    const eased = easeOut(t);
    const current = fromRef.current + (toRef.current - fromRef.current) * eased;
    g.rotation.y = THREE.MathUtils.degToRad(current);

    let lift = 0;
    if (flipping) {
      const arc = Math.sin(t * Math.PI);
      lift = arc * 0.9;
      g.position.y = REST_Y + lift;
      g.scale.setScalar(1 + arc * 0.08);
    } else {
      g.position.y = REST_Y;
      g.scale.setScalar(1);
    }
    // the shadow on the stand shrinks and fades as the coin rises
    const s = shadowRef.current;
    if (s) {
      const k = 1 / (1 + lift * 1.6);
      s.scale.set(k * 1.4, k * 0.34, 1);
      (s.material as THREE.MeshBasicMaterial).opacity = 0.38 * k;
    }
  });

  return (
    <group position={[0, groundY, 0]} scale={scale}>
      {/* stand: a gold plinth plate with two low clips that hold the coin upright on its rim */}
      <mesh position={[0, STAND_TOP / 2 - 0.05, 0]} receiveShadow>
        <boxGeometry args={[1.3, STAND_TOP + 0.1, 0.62]} />
        <meshStandardMaterial color="#d99a2b" metalness={0.5} roughness={0.4} />
      </mesh>
      {[-1, 1].map((sd) => (
        <mesh key={sd} position={[0, STAND_TOP + 0.07, sd * (COIN_T / 2 + 0.05)]}>
          <boxGeometry args={[0.5, 0.14, 0.07]} />
          <meshStandardMaterial color="#ffc94a" metalness={0.5} roughness={0.35} />
        </mesh>
      ))}
      <mesh ref={shadowRef} position={[0, STAND_TOP + 0.003, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.55, 24]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.38} depthWrite={false} />
      </mesh>

      <group ref={spinRef} position={[0, REST_Y, 0]}>
        {/* static tilt so the coin's flat faces point at the camera; the
            flip spin itself happens on the parent group around world Y */}
        <group rotation={[Math.PI / 2, 0, 0]}>
          <mesh castShadow material={materials}>
            <cylinderGeometry args={[COIN_R, COIN_R, COIN_T, 64]} />
          </mesh>
          {/* raised rims on both faces */}
          {[-1, 1].map((sd) => (
            <mesh key={sd} position={[0, sd * (COIN_T / 2), 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[COIN_R - 0.045, 0.028, 8, 64]} />
              <meshStandardMaterial color={sd > 0 ? "#ffd54a" : "#d6dbe4"} metalness={0.7} roughness={0.25} />
            </mesh>
          ))}
        </group>
      </group>
    </group>
  );
}
