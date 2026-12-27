"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useStore } from "@react-three/fiber";
import * as THREE from "three";

const EXTRA_ROWS = 18;
const SYMBOL_SPACING = 1.05;
const WINDOW_SIZE = 0.82;

/* --------------------------------- layout ---------------------------------
 * Everything is authored in cabinet space: x across, y up from the floor, z toward the camera. The shared stage
 * (Scene3DBase) puts its glossy floor at world y = -0.08 and looks at the scene from (0, 0.3, 4.4) with a wide, short
 * frame, so the cabinet is a low, wide console that stands ON that floor and fits the frame (it used to be centred on
 * y = -0.1, i.e. half sunk into the floor, with the lower half of every reel hidden under it).
 */
const FLOOR_Y = -0.075;
// R3F aims the camera at the origin, which tilts the frame down by ~4 degrees, so only ~y 1.4 is visible above the floor at the cabinet front:
// the whole cabinet is drawn at this scale so its top panel and lamps sit inside the frame.
const S = 0.85;
const CAB_W = 3.9;
const BASE_H = 0.12;
const CAB_TOP = 1.62;
const WIN_Y = 0.88; // centre of the reel windows
const WIN_HALF_H = 0.46; // half height of a window hole
const COL_PITCH = 1.15;
const WIN_W = 1.0; // width of a window hole
const FRAME_Z0 = -0.1; // frame (the cabinet face with three window holes) spans z0..z1
const FRAME_Z1 = 0.16;
const REEL_Z = 0.06; // the symbol strips run just behind the glass line

/** The strips are scrolled through a window by clipping them in world space (no stray symbols above or below the cabinet). */
const CLIP_Y0 = FLOOR_Y + S * (WIN_Y - WIN_HALF_H) - 0.03;
const CLIP_Y1 = FLOOR_Y + S * (WIN_Y + WIN_HALF_H) + 0.03;
const CLIP_PLANES = [new THREE.Plane(new THREE.Vector3(0, 1, 0), -CLIP_Y0), new THREE.Plane(new THREE.Vector3(0, -1, 0), CLIP_Y1)];

/** Canvas-texture cache so each emoji symbol is only rasterized once. */
const textureCache = new Map<string, THREE.CanvasTexture>();
function symbolTexture(symbol: string): THREE.CanvasTexture {
  const cached = textureCache.get(symbol);
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  canvas.width = 160;
  canvas.height = 160;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "104px sans-serif";
  ctx.fillText(symbol, canvas.width / 2, canvas.height / 2 + 6);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  textureCache.set(symbol, texture);
  return texture;
}

const materialCache = new Map<string, THREE.MeshBasicMaterial>();
function symbolMaterial(symbol: string): THREE.MeshBasicMaterial {
  let m = materialCache.get(symbol);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ map: symbolTexture(symbol), transparent: true, clippingPlanes: CLIP_PLANES });
    materialCache.set(symbol, m);
  }
  return m;
}

const symbolGeo = new THREE.PlaneGeometry(WINDOW_SIZE, WINDOW_SIZE);

function easeOut(t: number) {
  return 1 - Math.pow(1 - t, 3);
}

function SymbolPlane({ symbol, y }: { symbol: string; y: number }) {
  const material = useMemo(() => symbolMaterial(symbol), [symbol]);
  return <mesh position={[0, y, 0]} geometry={symbolGeo} material={material} />;
}

/**
 * One vertical reel: a strip of stacked symbol planes inside a `group` that
 * translates in Y. Mirrors `SlotReel.tsx`'s spin-then-settle timing exactly,
 * just driven by `Date.now()` timestamps + `useFrame` instead of a CSS
 * transition, and lands on the real `finalSymbol` from the server response.
 * The strip starts from the symbol that was showing, so a new spin scrolls on
 * from it instead of popping to a random one.
 */
function ReelColumn({
  x,
  symbols,
  finalSymbol,
  spinToken,
  delayMs,
  durationMs,
  onSettled,
}: {
  x: number;
  symbols: string[];
  finalSymbol: string;
  spinToken: number;
  delayMs: number;
  durationMs: number;
  onSettled?: () => void;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const [strip, setStrip] = useState<string[]>([finalSymbol]);
  const phaseRef = useRef<"idle" | "pending" | "running" | "done">("idle");
  const startAtRef = useRef(0);
  const firstRun = useRef(true);
  const settledRef = useRef(false);

  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    const randomRow = () => symbols[Math.floor(Math.random() * symbols.length)];
    setStrip((prev) => [prev[prev.length - 1], ...Array.from({ length: EXTRA_ROWS - 1 }, randomRow), finalSymbol]);
    settledRef.current = false;
    phaseRef.current = "pending";
    startAtRef.current = Date.now() + delayMs;
    if (groupRef.current) groupRef.current.position.y = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spinToken]);

  useFrame(() => {
    const g = groupRef.current;
    if (!g || phaseRef.current === "idle" || phaseRef.current === "done") return;
    const now = Date.now();
    if (phaseRef.current === "pending") {
      if (now >= startAtRef.current) phaseRef.current = "running";
      return;
    }
    const n = strip.length;
    const t = Math.min(1, (now - startAtRef.current) / durationMs);
    g.position.y = easeOut(t) * (n - 1) * SYMBOL_SPACING;
    if (t >= 1 && !settledRef.current) {
      settledRef.current = true;
      phaseRef.current = "done";
      onSettled?.();
    }
  });

  return (
    <group position={[x, WIN_Y, REEL_Z]}>
      <group ref={groupRef}>
        {strip.map((s, i) => (
          <SymbolPlane key={i} symbol={s} y={-i * SYMBOL_SPACING} />
        ))}
      </group>
    </group>
  );
}

const LAMP_COLORS = ["#ffd54a", "#ff5470", "#34d399"];
const BULB_COUNT = 17;
const PAYLINE_COLOR = new THREE.Color("#ff5a4a").multiplyScalar(1.6);
const BULB_COLORS = [new THREE.Color("#ffd54a").multiplyScalar(1.5), new THREE.Color("#ff8fd1").multiplyScalar(1.5)];

export default function SlotsScene3D({
  symbols,
  finalReels,
  spinToken,
  reelTiming,
  onReelSettled,
}: {
  symbols: string[];
  finalReels: string[];
  spinToken: number;
  reelTiming: { delayMs: number; durationMs: number }[];
  onReelSettled?: () => void;
}) {
  // Local clipping is what keeps the strips inside their windows.
  const store = useStore();
  useEffect(() => {
    store.getState().gl.localClippingEnabled = true;
  }, [store]);

  const winBottom = WIN_Y - WIN_HALF_H;
  const winTop = WIN_Y + WIN_HALF_H;
  const frameDepth = FRAME_Z1 - FRAME_Z0;
  const frameZ = (FRAME_Z0 + FRAME_Z1) / 2;
  const sideW = (CAB_W - (3 * WIN_W + 2 * (COL_PITCH - WIN_W))) / 2;
  const sepW = COL_PITCH - WIN_W;
  const holeH = WIN_HALF_H * 2;

  return (
    <group position={[0, FLOOR_Y, 0]} scale={S}>
      {/* plinth */}
      <mesh position={[0, BASE_H / 2, -0.02]}>
        <boxGeometry args={[CAB_W + 0.2, BASE_H, 0.72]} />
        <meshStandardMaterial color="#1a1226" roughness={0.6} metalness={0.2} />
      </mesh>
      {/* cabinet back */}
      <mesh position={[0, (BASE_H + CAB_TOP) / 2, -0.21]}>
        <boxGeometry args={[CAB_W, CAB_TOP - BASE_H, 0.22]} />
        <meshStandardMaterial color="#8c1d3a" roughness={0.45} metalness={0.25} />
      </mesh>
      {/* the cabinet face: bottom and top panels, the two outer posts and the two separators leave three window holes */}
      <group position={[0, 0, frameZ]}>
        <mesh position={[0, (BASE_H + winBottom) / 2, 0]}>
          <boxGeometry args={[CAB_W, winBottom - BASE_H, frameDepth]} />
          <meshStandardMaterial color="#a3203f" roughness={0.42} metalness={0.25} />
        </mesh>
        <mesh position={[0, (winTop + CAB_TOP) / 2, 0]}>
          <boxGeometry args={[CAB_W, CAB_TOP - winTop, frameDepth]} />
          <meshStandardMaterial color="#a3203f" roughness={0.42} metalness={0.25} />
        </mesh>
        {[-1, 1].map((s) => (
          <mesh key={"post" + s} position={[s * (CAB_W / 2 - sideW / 2), WIN_Y, 0]}>
            <boxGeometry args={[sideW, holeH, frameDepth]} />
            <meshStandardMaterial color="#a3203f" roughness={0.42} metalness={0.25} />
          </mesh>
        ))}
        {[-1, 1].map((s) => (
          <mesh key={"sep" + s} position={[s * (COL_PITCH / 2), WIN_Y, 0]}>
            <boxGeometry args={[sepW, holeH, frameDepth]} />
            <meshStandardMaterial color="#a3203f" roughness={0.42} metalness={0.25} />
          </mesh>
        ))}
      </group>

      {/* gold trim along the top and bottom of the windows (proud of the face, so nothing is coplanar) */}
      {[winBottom, winTop].map((y, i) => (
        <mesh key={"trim" + i} position={[0, y, FRAME_Z1 + 0.012]}>
          <boxGeometry args={[CAB_W, 0.06, 0.05]} />
          <meshStandardMaterial color="#ffd54a" metalness={0.5} roughness={0.35} emissive="#7a5a10" emissiveIntensity={0.5} />
        </mesh>
      ))}
      {/* dark backdrop behind each reel, and the payline across the middle */}
      {[-1, 0, 1].map((i) => (
        <mesh key={"bd" + i} position={[i * COL_PITCH, WIN_Y, -0.085]}>
          <boxGeometry args={[WIN_W, holeH, 0.03]} />
          <meshStandardMaterial color="#0d0d1a" />
        </mesh>
      ))}
      <mesh position={[0, WIN_Y, REEL_Z + 0.02]}>
        <boxGeometry args={[3 * WIN_W + 2 * (COL_PITCH - WIN_W), 0.014, 0.01]} />
        <meshBasicMaterial color={PAYLINE_COLOR} toneMapped={false} />
      </mesh>

      {/* three lamps above the reels, set into the top panel */}
      {[-1, 0, 1].map((i) => (
        <mesh key={"lamp" + i} position={[i * COL_PITCH, (winTop + CAB_TOP) / 2, FRAME_Z1 + 0.012]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.09, 0.09, 0.06, 20]} />
          <meshStandardMaterial color={LAMP_COLORS[i + 1]} emissive={LAMP_COLORS[i + 1]} emissiveIntensity={0.8} />
        </mesh>
      ))}
      {/* marquee bulbs along the bottom panel */}
      {Array.from({ length: BULB_COUNT }, (_, i) => {
        const x = -1.7 + (i * 3.4) / (BULB_COUNT - 1);
        return (
          <mesh key={"bulb" + i} position={[x, (BASE_H + winBottom) / 2, FRAME_Z1 + 0.004]}>
            <sphereGeometry args={[0.024, 10, 8]} />
            <meshBasicMaterial color={BULB_COLORS[i % 2]} toneMapped={false} />
          </mesh>
        );
      })}

      {finalReels.map((s, i) => (
        <ReelColumn
          key={i}
          x={(i - 1) * COL_PITCH}
          symbols={symbols}
          finalSymbol={s}
          spinToken={spinToken}
          delayMs={reelTiming[i]?.delayMs ?? 0}
          durationMs={reelTiming[i]?.durationMs ?? 1500}
          onSettled={onReelSettled}
        />
      ))}
    </group>
  );
}
