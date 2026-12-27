"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { C, KitMeshes, kitCache } from "../walk/stations/kit";

// Same European wheel pocket order + colors as the page's bet-resolution
// logic (src/app/games/roulette/page.tsx) — keep these in sync with it.
const WHEEL_ORDER = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29,
  7, 28, 12, 35, 3, 26,
];
const RED_NUMBERS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const N = WHEEL_ORDER.length;
const POCKET_ANGLE = (Math.PI * 2) / N;
const SPIN_DURATION = 2.5; // seconds — matches the page's post-fetch reveal delay

function pocketColor(n: number): string {
  if (n === 0) return "#1f8f5f";
  return RED_NUMBERS.has(n) ? "#c1273a" : "#14141f";
}

const RING_IN = 0.62;
const RING_OUT = 1.08;
/** Resting height of the ball (centre) on the pocket floor: pocket plane + ball radius. */
const BALL_R = 0.045;
const POCKET_FLOOR = 0.1 + 0.045; // wheel group y + pocket ring offset
const BALL_REST_Y = POCKET_FLOOR + BALL_R;
/** The fret tops stand 0.0875 above the wheel group; a ball crossing them has to ride above that. */
const BALL_CLEAR_Y = 0.1 + 0.0875 + BALL_R + 0.005;

/** One painted ring with every pocket (colour + number reading outward); viewed from above like the real wheel. */
function makePocketTexture(): THREE.CanvasTexture {
  const S = 1024;
  const c = S / 2;
  const px = c / RING_OUT; // pixels per scene unit
  const canvas = document.createElement("canvas");
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext("2d")!;
  WHEEL_ORDER.forEach((n, i) => {
    const a = i * POCKET_ANGLE;
    // pocket i sits at world direction (sin a, cos a) on (x, z); canvas x = world x, canvas y = world z
    const p0 = Math.PI / 2 - (a + POCKET_ANGLE / 2);
    const p1 = Math.PI / 2 - (a - POCKET_ANGLE / 2);
    ctx.beginPath();
    ctx.arc(c, c, RING_OUT * px, p0, p1);
    ctx.arc(c, c, RING_IN * px, p1, p0, true);
    ctx.closePath();
    ctx.fillStyle = pocketColor(n);
    ctx.fill();
  });
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "bold 40px sans-serif";
  WHEEL_ORDER.forEach((n, i) => {
    const a = i * POCKET_ANGLE;
    const r = 0.975 * px;
    ctx.save();
    ctx.translate(c + Math.sin(a) * r, c + Math.cos(a) * r);
    ctx.rotate(Math.PI - a); // glyph "up" points outward
    ctx.fillStyle = "#ffffff";
    ctx.fillText(String(n), 0, 2);
    ctx.restore();
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/**
 * A 3D roulette wheel + ball. The wheel rotates so the pocket of
 * `winningNumber` (the real server result) always ends up aligned with the
 * fixed gold pointer at the front of the table (world angle 0, +Z), and the
 * ball independently spins around the rim and settles at that exact same
 * world angle — so whichever pocket lands there (determined purely by the
 * wheel's rotation, computed from the true result) is where the ball rests.
 * Neither the wheel's nor the ball's final position is random: both tween to
 * angles computed from `winningNumber`.
 */
export default function RouletteScene3D({
  spinning,
  winningNumber,
  base = true,
}: {
  spinning: boolean;
  winningNumber: number | null;
  /** Draw the scene's own round table base (the 2D page wants it; the in-world table already has a felt). */
  base?: boolean;
}) {
  const wheelRef = useRef<THREE.Group>(null);
  const ballRef = useRef<THREE.Group>(null);

  const state = useRef({
    wheelAngle: 0,
    wheelFrom: 0,
    wheelTo: 0,
    ballAngle: 0,
    ballFrom: 0,
    ballTo: 0,
    tweenStart: 0,
    tweening: false,
    lastWinning: null as number | null,
  });

  useFrame(({ clock }, delta) => {
    const s = state.current;

    // A new spin starts with no result; forget the last one so the same number twice in a row still tweens.
    if (winningNumber === null) s.lastWinning = null;

    if (winningNumber !== null && winningNumber !== s.lastWinning) {
      s.lastWinning = winningNumber;
      const idx = Math.max(0, WHEEL_ORDER.indexOf(winningNumber));
      const extraTurns = 4;

      // Wheel: rotate so pocket `idx` ends up at world angle 0 (the pointer).
      const desiredWheelMod = THREE.MathUtils.euclideanModulo(-idx * POCKET_ANGLE, Math.PI * 2);
      const wheelFromMod = THREE.MathUtils.euclideanModulo(s.wheelAngle, Math.PI * 2);
      let wheelStep = desiredWheelMod - wheelFromMod;
      if (wheelStep < 0) wheelStep += Math.PI * 2;
      s.wheelFrom = s.wheelAngle;
      s.wheelTo = s.wheelAngle + wheelStep + extraTurns * Math.PI * 2;

      // Ball: always settles at world angle 0 too — since the wheel has just
      // been rotated so the winning pocket sits there, the ball lands in it.
      const ballFromMod = THREE.MathUtils.euclideanModulo(s.ballAngle, Math.PI * 2);
      let ballStep = -ballFromMod;
      if (ballStep < 0) ballStep += Math.PI * 2;
      s.ballFrom = s.ballAngle;
      s.ballTo = s.ballAngle + ballStep + (extraTurns + 3) * Math.PI * 2;

      s.tweenStart = clock.getElapsedTime();
      s.tweening = true;
    }

    if (s.tweening) {
      const t = Math.min(1, (clock.getElapsedTime() - s.tweenStart) / SPIN_DURATION);
      const eased = 1 - Math.pow(1 - t, 3);
      s.wheelAngle = THREE.MathUtils.lerp(s.wheelFrom, s.wheelTo, eased);
      s.ballAngle = THREE.MathUtils.lerp(s.ballFrom, s.ballTo, eased);
      if (t >= 1) s.tweening = false;
    } else if (spinning) {
      // Waiting on the server result — idle spin, no destination yet.
      s.wheelAngle += delta * 0.7;
      s.ballAngle -= delta * 3.4;
    }

    if (wheelRef.current) wheelRef.current.rotation.y = s.wheelAngle;
    if (ballRef.current) {
      // Ball rides the outer track, then drops across the frets into the pockets as the spin runs out.
      const t = s.tweening ? Math.min(1, (clock.getElapsedTime() - s.tweenStart) / SPIN_DURATION) : spinning ? 0 : 1;
      const drop = THREE.MathUtils.smoothstep(t, 0.55, 0.95);
      const r = THREE.MathUtils.lerp(1.2, 0.82, drop);
      // track height -> over the fret tops while it crosses the wheel -> down onto the pocket floor
      const over = THREE.MathUtils.smoothstep(drop, 0, 0.15) * (1 - THREE.MathUtils.smoothstep(drop, 0.8, 1));
      const hop = drop > 0 && drop < 1 ? Math.abs(Math.sin(drop * Math.PI * 5)) * 0.05 * (1 - drop) : 0;
      const y = BALL_REST_Y + over * (BALL_CLEAR_Y - BALL_REST_Y) + hop;
      ballRef.current.position.set(Math.sin(s.ballAngle) * r, y, Math.cos(s.ballAngle) * r);
    }
  });

  const bowl = useMemo(() => {
    const pts = [
      [0.0, -0.1], [1.2, -0.1], [1.52, -0.02], [1.58, 0.1], [1.58, 0.26], [1.5, 0.3],
      [1.42, 0.27], [1.36, 0.2], [1.3, 0.15], [1.12, 0.1], [0.0, 0.1],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    return new THREE.LatheGeometry(pts, 96);
  }, []);
  // One painted ring (colours + numbers) instead of 37 wedges and 37 text meshes.
  const pocketTex = useMemo(() => makePocketTexture(), []);
  useEffect(() => () => pocketTex.dispose(), [pocketTex]);
  const ringGeo = useMemo(() => {
    const g = new THREE.RingGeometry(RING_IN, RING_OUT, 96, 1);
    g.rotateX(-Math.PI / 2); // front face up, so the painted numbers are not mirrored from above
    return g;
  }, []);
  useEffect(() => () => ringGeo.dispose(), [ringGeo]);
  const frets = kitCache("roulette-frets", (k) => {
    for (let i = 0; i < N; i++) {
      const a = (i + 0.5) * POCKET_ANGLE;
      const rm = 0.85;
      k.box(0.013, 0.045, 0.46, "#ecd78a", [Math.sin(a) * rm, 0.065, Math.cos(a) * rm], { rot: [0, a, 0] });
    }
  });
  const turret = kitCache("roulette-turret", (k) => {
    k.cyl(0.05, 0.12, 0.12, C.gold, [0, 0.2, 0], { seg: 24 });
    k.sph(0.055, C.gold, [0, 0.3, 0], { seg: 20 });
    // four handles that slope down to rest on the cone, each ending in a gold bead
    for (let i = 0; i < 4; i++) {
      k.at([0, 0, 0], [0, (i * Math.PI) / 2, 0], null, () => {
        k.cyl(0.014, 0.014, 0.36, C.gold, [0.23, 0.185, 0], { rot: [0, 0, -1.884], seg: 8 });
        k.sph(0.03, C.gold, [0.4, 0.128, 0], { seg: 10 });
      });
    }
  });

  return (
    <group>
      {base && (
        <mesh position={[0, -0.08, 0]} receiveShadow castShadow>
          <cylinderGeometry args={[1.55, 1.6, 0.3, 48]} />
          <meshStandardMaterial color="#2a1c0d" roughness={0.6} metalness={0.2} />
        </mesh>
      )}

      {/* Static polished wooden bowl with ball track */}
      <mesh geometry={bowl} position={[0, 0.02, 0]} castShadow receiveShadow>
        <meshPhysicalMaterial color="#5b2a10" roughness={0.35} clearcoat={1} clearcoatRoughness={0.12} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 0.3, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[1.5, 0.025, 10, 96]} />
        <meshStandardMaterial color="#f2c14e" metalness={0.9} roughness={0.2} />
      </mesh>
      <mesh position={[0, 0.13, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[1.12, 0.018, 8, 96]} />
        <meshStandardMaterial color="#f2c14e" metalness={0.9} roughness={0.2} />
      </mesh>

      {/* Rotating wheel */}
      <group ref={wheelRef} position={[0, 0.1, 0]}>
        <mesh>
          <cylinderGeometry args={[1.12, 1.12, 0.06, 64]} />
          <meshStandardMaterial color="#1a0f08" roughness={0.5} metalness={0.3} />
        </mesh>
        <mesh geometry={ringGeo} position={[0, 0.045, 0]}>
          <meshStandardMaterial map={pocketTex} emissiveMap={pocketTex} emissive="#ffffff" emissiveIntensity={0.18} roughness={0.35} metalness={0.15} />
        </mesh>
        {/* brass frets between the pockets */}
        <KitMeshes built={frets} />
        {/* inner cone + turret */}
        <mesh position={[0, 0.1, 0]}>
          <cylinderGeometry args={[0.18, 0.62, 0.14, 48]} />
          <meshPhysicalMaterial color="#6b3414" roughness={0.3} clearcoat={1} />
        </mesh>
        <KitMeshes built={turret} />
      </group>

      {/* Ball */}
      <group ref={ballRef}>
        <mesh castShadow>
          <sphereGeometry args={[BALL_R, 24, 24]} />
          <meshPhysicalMaterial color="#fdfdfb" roughness={0.08} clearcoat={1} metalness={0.05} />
        </mesh>
      </group>

      {/* Fixed pointer at world angle 0 (+Z) marking where results land: a gold marker bolted on the bowl rim, pointing in */}
      <mesh position={[0, 0.355, 1.43]} rotation={[-Math.PI / 2, Math.PI / 4, 0]}>
        <coneGeometry args={[0.07, 0.2, 4]} />
        <meshStandardMaterial color="#f2c14e" metalness={0.5} roughness={0.3} emissive="#7a4a00" emissiveIntensity={0.35} />
      </mesh>
    </group>
  );
}
