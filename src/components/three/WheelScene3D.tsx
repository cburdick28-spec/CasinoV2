"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { C, KitMeshes, kitCache } from "../walk/stations/kit";

const SPIN_DURATION = 3; // seconds — matches the page's post-fetch reveal delay
const FACE_R = 1.4; // radius of the painted face (scene units)
const PEG_R = 1.3; // radius the pegs between the slices stand on

function segmentColor(mult: number) {
  if (mult === 0) return "#33173a";
  if (mult < 1) return "#2f62c8";
  if (mult === 1) return "#1fa56b";
  if (mult < 3) return "#e2a62c";
  return "#e23a52";
}

/** Draws the whole wheel face once: slices, dividers, a lit outer band and a radial multiplier on every slice. */
function makeFaceTexture(segments: number[]): THREE.CanvasTexture {
  const S = 1024;
  const c = S / 2;
  const canvas = document.createElement("canvas");
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext("2d")!;
  const N = segments.length;
  const seg = (Math.PI * 2) / N;
  const rIn = 78;
  const rOut = 456;

  // outer band
  ctx.fillStyle = "#171033";
  ctx.beginPath();
  ctx.arc(c, c, c, 0, Math.PI * 2);
  ctx.fill();

  segments.forEach((mult, i) => {
    // world angle t (counter-clockwise from +x) -> canvas angle -t (the canvas y axis points down)
    const a0 = -(i + 1) * seg;
    const a1 = -i * seg;
    ctx.beginPath();
    ctx.arc(c, c, rOut, a0, a1);
    ctx.arc(c, c, rIn, a1, a0, true);
    ctx.closePath();
    const g = ctx.createRadialGradient(c, c, rIn, c, c, rOut);
    const base = segmentColor(mult);
    g.addColorStop(0, base);
    g.addColorStop(1, base);
    ctx.fillStyle = g;
    ctx.fill();
    // soft light toward the outside so the slices read as lacquered
    const sheen = ctx.createRadialGradient(c, c, rIn, c, c, rOut);
    sheen.addColorStop(0, "rgba(0,0,0,0.22)");
    sheen.addColorStop(0.55, "rgba(255,255,255,0)");
    sheen.addColorStop(1, "rgba(255,255,255,0.2)");
    ctx.fillStyle = sheen;
    ctx.fill();
  });

  // dividers
  ctx.strokeStyle = "#f2c14e";
  ctx.lineWidth = 5;
  for (let i = 0; i < N; i++) {
    const a = -i * seg;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * rIn, c + Math.sin(a) * rIn);
    ctx.lineTo(c + Math.cos(a) * rOut, c + Math.sin(a) * rOut);
    ctx.stroke();
  }
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.arc(c, c, rOut, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(c, c, rIn, 0, Math.PI * 2);
  ctx.stroke();

  // multiplier on each slice, reading outward
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  segments.forEach((mult, i) => {
    const tc = (i + 0.5) * seg;
    const gold = mult >= 1.5 && mult < 3;
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate(-tc);
    ctx.font = `bold ${mult >= 3 ? 40 : 36}px sans-serif`;
    ctx.lineWidth = 6;
    ctx.strokeStyle = gold ? "rgba(255,240,190,0.0)" : "rgba(10,6,24,0.55)";
    ctx.fillStyle = gold ? "#2a1a00" : "#ffffff";
    const label = `${mult}x`;
    if (!gold) ctx.strokeText(label, rOut - 18, 1);
    ctx.fillText(label, rOut - 18, 1);
    ctx.restore();
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/**
 * A vertical prize wheel: one painted face with a pie slice per entry in `segments` (coloured like the page's
 * old 2D wheel, with its multiplier lettered on it), spinning around the Z axis and settling so the pointer at
 * the top (+Y) lands on the slice at `winningIndex` — the real index the server returned. The final rotation is
 * computed directly from `winningIndex`, so the pointer always ends up over the true result.
 */
export default function WheelScene3D({
  segments,
  winningIndex,
  spinning,
  pointer = true,
  rim = true,
}: {
  segments: number[];
  winningIndex: number | null;
  spinning: boolean;
  /** Draw the gold pointer at the top (the in-world wheel stand already has its own). */
  pointer?: boolean;
  /** Draw the gold rim + bulbs around the face (the in-world stand already has its own). */
  rim?: boolean;
}) {
  const wheelRef = useRef<THREE.Group>(null);
  const N = segments.length;
  const segAngle = (Math.PI * 2) / N;

  const face = useMemo(() => makeFaceTexture(segments), [segments]);
  useEffect(() => () => face.dispose(), [face]);

  const pegs = kitCache(`wheel-pegs-${N}`, (k) => {
    for (let i = 0; i < N; i++) {
      const a = i * segAngle;
      k.cyl(0.028, 0.028, 0.09, C.gold, [Math.cos(a) * PEG_R, Math.sin(a) * PEG_R, 0.045], { rot: [Math.PI / 2, 0, 0], seg: 8 });
      k.sph(0.036, C.lemon, [Math.cos(a) * PEG_R, Math.sin(a) * PEG_R, 0.09], { seg: 8, layer: "glow", i: 1.3 });
    }
  });
  const bulbs = kitCache("wheel-bulbs", (k) => {
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      k.sph(0.05, C.lemon, [Math.cos(a) * (FACE_R + 0.04), Math.sin(a) * (FACE_R + 0.04), 0.06], { seg: 8, layer: i % 2 ? "a" : "b", i: 1.8 });
    }
  });

  const state = useRef({
    angle: 0,
    from: 0,
    to: 0,
    tweenStart: 0,
    tweening: false,
    lastIndex: null as number | null,
  });

  useFrame(({ clock }, delta) => {
    const s = state.current;

    // A new spin starts with no result; forget the last one so the same slice twice in a row still tweens.
    if (winningIndex === null) s.lastIndex = null;

    if (winningIndex !== null && winningIndex !== s.lastIndex) {
      s.lastIndex = winningIndex;
      const extraTurns = 5;
      // Slice `i` is centred at local angle (i + 0.5) * segAngle, measured counter-clockwise from +X.
      // The pointer is at the top (+Y, angle PI/2), so rotate the wheel until that centre sits there.
      const segCenter = (winningIndex + 0.5) * segAngle;
      const desiredMod = THREE.MathUtils.euclideanModulo(Math.PI / 2 - segCenter, Math.PI * 2);
      const fromMod = THREE.MathUtils.euclideanModulo(s.angle, Math.PI * 2);
      let step = desiredMod - fromMod;
      if (step < 0) step += Math.PI * 2;
      s.from = s.angle;
      s.to = s.angle + step + extraTurns * Math.PI * 2;
      s.tweenStart = clock.getElapsedTime();
      s.tweening = true;
    }

    if (s.tweening) {
      const t = Math.min(1, (clock.getElapsedTime() - s.tweenStart) / SPIN_DURATION);
      const eased = 1 - Math.pow(1 - t, 3);
      s.angle = THREE.MathUtils.lerp(s.from, s.to, eased);
      if (t >= 1) s.tweening = false;
    } else if (spinning) {
      s.angle += delta * 3.5;
    }

    if (wheelRef.current) wheelRef.current.rotation.z = s.angle;
  });

  return (
    <group>
      {/* closed drum behind the face, so the wheel is solid from every side */}
      <mesh position={[0, 0, -0.12]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[FACE_R + 0.02, FACE_R + 0.02, 0.2, 64]} />
        <meshStandardMaterial color="#1a1030" roughness={0.6} metalness={0.3} />
      </mesh>

      {/* spinning face */}
      <group ref={wheelRef}>
        <mesh>
          <circleGeometry args={[FACE_R, 96]} />
          <meshStandardMaterial map={face} emissiveMap={face} emissive="#ffffff" emissiveIntensity={0.3} roughness={0.45} metalness={0.1} />
        </mesh>
        <KitMeshes built={pegs} />
        {/* hub */}
        <mesh position={[0, 0, 0.05]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.2, 0.22, 0.1, 32]} />
          <meshStandardMaterial color="#d99a2b" metalness={0.55} roughness={0.35} />
        </mesh>
        <mesh position={[0, 0, 0.1]} scale={[1, 1, 0.55]}>
          <sphereGeometry args={[0.15, 24, 16]} />
          <meshStandardMaterial color="#ffc94a" emissive="#ffb020" emissiveIntensity={0.5} metalness={0.5} roughness={0.3} />
        </mesh>
      </group>

      {rim && (
        <>
          <mesh>
            <torusGeometry args={[FACE_R + 0.04, 0.07, 14, 96]} />
            <meshStandardMaterial color="#d99a2b" metalness={0.6} roughness={0.35} />
          </mesh>
          <KitMeshes built={bulbs} />
        </>
      )}

      {pointer && (
        <mesh position={[0, FACE_R + 0.06, 0.08]} rotation={[0, 0, Math.PI]} scale={[1, 1, 0.45]}>
          <coneGeometry args={[0.12, 0.3, 4]} />
          <meshStandardMaterial color="#f2c14e" metalness={0.5} roughness={0.3} emissive="#7a4a00" emissiveIntensity={0.4} />
        </mesh>
      )}
    </group>
  );
}
