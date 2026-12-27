"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Card } from "@/lib/types";

/* ------------------------------ card art (canvas) ------------------------------ */
// <art>
const TEX_W = 384;
const TEX_H = Math.round(TEX_W * (358 / 256));

function roundedRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Fills one suit symbol, drawn as a vector path so it looks the same on every machine (no font glyphs). `s` is the half-size. */
function drawSuit(ctx: CanvasRenderingContext2D, suit: string, cx: number, cy: number, s: number, flip = false) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(s, flip ? -s : s);
  ctx.beginPath();
  if (suit === "H") {
    ctx.moveTo(0, 0.98);
    ctx.bezierCurveTo(-0.2, 0.86, -1.0, 0.3, -1.0, -0.3);
    ctx.bezierCurveTo(-1.0, -0.78, -0.45, -1.0, 0, -0.5);
    ctx.bezierCurveTo(0.45, -1.0, 1.0, -0.78, 1.0, -0.3);
    ctx.bezierCurveTo(1.0, 0.3, 0.2, 0.86, 0, 0.98);
  } else if (suit === "D") {
    ctx.moveTo(0, -1);
    ctx.quadraticCurveTo(0.12, -0.35, 0.68, 0);
    ctx.quadraticCurveTo(0.12, 0.35, 0, 1);
    ctx.quadraticCurveTo(-0.12, 0.35, -0.68, 0);
    ctx.quadraticCurveTo(-0.12, -0.35, 0, -1);
  } else if (suit === "S") {
    ctx.moveTo(0, -1);
    ctx.bezierCurveTo(0.2, -0.8, 1.02, -0.25, 1.0, 0.22);
    ctx.bezierCurveTo(0.98, 0.7, 0.36, 0.72, 0.14, 0.32);
    ctx.bezierCurveTo(0.14, 0.7, 0.26, 0.88, 0.42, 1.0);
    ctx.lineTo(-0.42, 1.0);
    ctx.bezierCurveTo(-0.26, 0.88, -0.14, 0.7, -0.14, 0.32);
    ctx.bezierCurveTo(-0.36, 0.72, -0.98, 0.7, -1.0, 0.22);
    ctx.bezierCurveTo(-1.02, -0.25, -0.2, -0.8, 0, -1);
  } else {
    // club: three lobes and a flared stem
    ctx.arc(0, -0.5, 0.4, 0, Math.PI * 2);
    ctx.moveTo(-0.52 + 0.4, 0.14);
    ctx.arc(-0.52, 0.14, 0.4, 0, Math.PI * 2);
    ctx.moveTo(0.52 + 0.4, 0.14);
    ctx.arc(0.52, 0.14, 0.4, 0, Math.PI * 2);
    ctx.moveTo(0, -0.1);
    ctx.lineTo(0.2, 0.3);
    ctx.bezierCurveTo(0.16, 0.7, 0.24, 0.9, 0.4, 1.0);
    ctx.lineTo(-0.4, 1.0);
    ctx.bezierCurveTo(-0.24, 0.9, -0.16, 0.7, -0.2, 0.3);
    ctx.closePath();
  }
  ctx.fill();
  ctx.restore();
}

// Pip positions as [column -1..1, row 0..1 from the top]; the lower half is drawn upside down like a real deck.
const PIP_LAYOUT: Record<string, [number, number][]> = {
  "2": [[0, 0], [0, 1]],
  "3": [[0, 0], [0, 0.5], [0, 1]],
  "4": [[-1, 0], [1, 0], [-1, 1], [1, 1]],
  "5": [[-1, 0], [1, 0], [0, 0.5], [-1, 1], [1, 1]],
  "6": [[-1, 0], [1, 0], [-1, 0.5], [1, 0.5], [-1, 1], [1, 1]],
  "7": [[-1, 0], [1, 0], [0, 0.25], [-1, 0.5], [1, 0.5], [-1, 1], [1, 1]],
  "8": [[-1, 0], [1, 0], [0, 0.25], [-1, 0.5], [1, 0.5], [0, 0.75], [-1, 1], [1, 1]],
  "9": [[-1, 0], [1, 0], [-1, 1 / 3], [1, 1 / 3], [0, 0.5], [-1, 2 / 3], [1, 2 / 3], [-1, 1], [1, 1]],
  "10": [[-1, 0], [1, 0], [0, 1 / 6], [-1, 1 / 3], [1, 1 / 3], [-1, 2 / 3], [1, 2 / 3], [0, 5 / 6], [-1, 1], [1, 1]],
};

const SERIF = "Georgia, 'Times New Roman', serif";

function drawFace(ctx: CanvasRenderingContext2D, rank: string, suit: string) {
  const W = TEX_W;
  const H = TEX_H;
  const red = suit === "H" || suit === "D";
  const ink = red ? "#c4163a" : "#15171e";
  const tint = red ? "#fbe7ec" : "#e8eaf2";

  const paper = ctx.createLinearGradient(0, 0, 0, H);
  paper.addColorStop(0, "#ffffff");
  paper.addColorStop(1, "#f0f1f5");
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, W, H);
  // hairline printed border so the card reads against a pale felt too
  roundedRectPath(ctx, 5, 5, W - 10, H - 10, 22);
  ctx.strokeStyle = "#cfd2dc";
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  // corner indices (jumbo, so the rank stays legible at table distance)
  const indexAt = (flip: boolean) => {
    ctx.save();
    if (flip) {
      ctx.translate(W, H);
      ctx.rotate(Math.PI);
    }
    const size = rank === "10" ? 64 : 76;
    ctx.font = `bold ${size}px ${SERIF}`;
    ctx.fillText(rank, W * 0.125, H * 0.075, W * 0.2);
    drawSuit(ctx, suit, W * 0.125, H * 0.158, W * 0.05);
    ctx.restore();
  };
  indexAt(false);
  indexAt(true);

  const isFace = rank === "J" || rank === "Q" || rank === "K";
  if (rank === "A") {
    drawSuit(ctx, suit, W / 2, H / 2, W * (suit === "S" ? 0.25 : 0.22));
  } else if (isFace) {
    const x0 = W * 0.255;
    const y0 = H * 0.14;
    roundedRectPath(ctx, x0, y0, W - x0 * 2, H - y0 * 2, 12);
    ctx.fillStyle = tint;
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 3;
    ctx.stroke();
    // gold inner band
    roundedRectPath(ctx, x0 + 9, y0 + 9, W - (x0 + 9) * 2, H - (y0 + 9) * 2, 8);
    ctx.strokeStyle = "#caa24a";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = ink;
    drawSuit(ctx, suit, W / 2, H * 0.3, W * 0.085);
    drawSuit(ctx, suit, W / 2, H * 0.7, W * 0.085, true);
    ctx.font = `bold ${W * 0.32}px ${SERIF}`;
    ctx.fillText(rank, W / 2, H * 0.5 + 4);
  } else {
    const pips = PIP_LAYOUT[rank] ?? [];
    const colX = W * 0.19;
    const top = H * 0.165;
    const span = H * 0.67;
    const s = rank === "2" || rank === "3" ? W * 0.095 : W * 0.082;
    for (const [col, row] of pips) {
      drawSuit(ctx, suit, W / 2 + col * colX, top + row * span, s, row > 0.5);
    }
  }
}

function drawBack(ctx: CanvasRenderingContext2D) {
  const W = TEX_W;
  const H = TEX_H;
  ctx.fillStyle = "#f4f0e6";
  ctx.fillRect(0, 0, W, H);
  const m = 18;
  roundedRectPath(ctx, m, m, W - m * 2, H - m * 2, 16);
  ctx.save();
  ctx.clip();
  const bg = ctx.createRadialGradient(W / 2, H / 2, 20, W / 2, H / 2, W * 0.85);
  bg.addColorStop(0, "#4a2f8f");
  bg.addColorStop(1, "#1d1346");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "rgba(255, 213, 74, 0.32)";
  ctx.lineWidth = 1.5;
  for (let i = -H; i < W + H; i += 20) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + H, H);
    ctx.moveTo(i + H, 0);
    ctx.lineTo(i, H);
    ctx.stroke();
  }
  ctx.restore();
  roundedRectPath(ctx, m + 14, m + 14, W - (m + 14) * 2, H - (m + 14) * 2, 10);
  ctx.strokeStyle = "#ffd54a";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(W / 2, H / 2, W * 0.24, 0, Math.PI * 2);
  ctx.fillStyle = "#24175a";
  ctx.fill();
  ctx.strokeStyle = "#ffd54a";
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = "rgba(255, 213, 74, 0.92)";
  drawSuit(ctx, "S", W / 2, H / 2, W * 0.13);
}
// </art>

const textureCache = new Map<string, THREE.CanvasTexture>();

function makeTexture(draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = TEX_W;
  canvas.height = TEX_H;
  draw(canvas.getContext("2d")!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function cardTexture(key: string): THREE.CanvasTexture {
  let t = textureCache.get(key);
  if (!t) {
    t = key === "back" ? makeTexture(drawBack) : makeTexture((ctx) => drawFace(ctx, key.slice(0, -1), key.slice(-1)));
    textureCache.set(key, t);
  }
  return t;
}

/* ------------------------------ card mesh ------------------------------ */

/** A card is 0.64 x 0.895 units (the 2.5 x 3.5 in ratio) and 0.01 thick; stages scale it down to table size. */
export const CARD_W = 0.64;
export const CARD_H = 0.64 * (358 / 256);
const CARD_T = 0.01;
const CARD_R = 0.045;

/** How big a card is when it lies on a real table in the walkable casino (about 17 x 24 cm, a little over life size so it can be read). */
export const TABLE_CARD_SCALE = 0.27;

let cardGeo: THREE.BufferGeometry | null = null;
/**
 * One rounded slab per card. Group 0 is the body (edge, underside and the rim of the top), group 1 the printed top
 * face, which floats 0.0004 above the body so the two never z-fight. Built lying flat: face up (+y), the card's top edge
 * towards -z, the underside at y = 0.
 */
function getCardGeometry(): THREE.BufferGeometry {
  if (cardGeo) return cardGeo;
  const hw = CARD_W / 2;
  const hh = CARD_H / 2;
  const r = CARD_R;
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.absarc(hw - r, -hh + r, r, -Math.PI / 2, 0, false);
  shape.lineTo(hw, hh - r);
  shape.absarc(hw - r, hh - r, r, 0, Math.PI / 2, false);
  shape.lineTo(-hw + r, hh);
  shape.absarc(-hw + r, hh - r, r, Math.PI / 2, Math.PI, false);
  shape.lineTo(-hw, -hh + r);
  shape.absarc(-hw + r, -hh + r, r, Math.PI, Math.PI * 1.5, false);

  const body = new THREE.ExtrudeGeometry(shape, { depth: CARD_T, bevelEnabled: false, curveSegments: 5 });
  const face = new THREE.ShapeGeometry(shape, 5).toNonIndexed();
  const pos = face.getAttribute("position");
  const uv = face.getAttribute("uv");
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + hw) / CARD_W, (pos.getY(i) + hh) / CARD_H);
  face.translate(0, 0, CARD_T + 0.0004);
  const merged = mergeGeometries([body, face], true);
  body.dispose();
  face.dispose();
  // shape space (x right, y up, extrusion along +z) to table space (x right, face up, top edge towards -z)
  merged.rotateX(-Math.PI / 2);
  cardGeo = merged;
  return merged;
}

const EDGE_MAT = new THREE.MeshLambertMaterial({ color: "#ece4d0" });
const faceMats = new Map<string, THREE.MeshLambertMaterial>();
function faceMaterial(key: string): THREE.MeshLambertMaterial {
  let m = faceMats.get(key);
  if (!m) {
    const tex = cardTexture(key);
    // Matte (no specular, so the casino's lamps never veil the print) and cheap. The map doubles as a weak emissive so a
    // card reads as paper under the dim lights.
    m = new THREE.MeshLambertMaterial({
      map: tex,
      emissive: "#ffffff",
      emissiveMap: tex,
      emissiveIntensity: 0.32,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    faceMats.set(key, m);
  }
  return m;
}

let shadowTex: THREE.CanvasTexture | null = null;
let shadowMat: THREE.MeshBasicMaterial | null = null;
let shadowGeo: THREE.PlaneGeometry | null = null;
/** Soft dark halo that grounds a card lying on the felt (nothing in the casino casts real shadows). */
function getShadow() {
  if (!shadowTex || !shadowMat || !shadowGeo) {
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 88;
    const ctx = c.getContext("2d")!;
    for (let i = 0; i < 14; i++) {
      const inset = 2 + i * 1.7;
      roundedRectPath(ctx, inset, inset, 64 - inset * 2, 88 - inset * 2, Math.max(2, 14 - i));
      ctx.fillStyle = "rgba(0,0,0,0.07)";
      ctx.fill();
    }
    shadowTex = new THREE.CanvasTexture(c);
    shadowTex.colorSpace = THREE.SRGBColorSpace;
    shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    shadowGeo = new THREE.PlaneGeometry(CARD_W + 0.12, CARD_H + 0.12 * (CARD_H / CARD_W));
    shadowGeo.rotateX(-Math.PI / 2);
  }
  return { geo: shadowGeo, mat: shadowMat };
}

const noRaycast = () => null;

/**
 * A single playing card as a 3D mesh. Pass `card={null}` for a face-down card.
 * The group origin is the middle of the card's underside when it lies flat (so `position.y` is the table surface) and the
 * middle of its bottom edge when it stands (so it rests on the table instead of sinking into it).
 */
export function Card3D({
  card,
  position = [0, 0, 0],
  rotationY = 0,
  dealt = true,
  delay = 0,
  flat = false,
  tilt = 0,
  lean = 0.1,
}: {
  card: Card | null;
  position?: [number, number, number];
  rotationY?: number;
  dealt?: boolean;
  delay?: number;
  /** Lie face-up on the table instead of standing upright. rotationY then turns it about the vertical axis. */
  flat?: boolean;
  /** Flat cards tip up on their far edge by this many radians (the near edge stays on the table). 0 = lying completely flat. */
  tilt?: number;
  /** Standing cards lean back by this many radians, with their bottom edge on the table. */
  lean?: number;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const t0 = useRef<number | null>(null);
  const done = useRef(false);

  const key = card ? `${card.rank}${card.suit}` : "back";
  const materials = useMemo(() => [EDGE_MAT, faceMaterial(key)], [key]);
  const geometry = useMemo(() => getCardGeometry(), []);
  const shadow = useMemo(() => (flat ? getShadow() : null), [flat]);

  useFrame(({ clock }) => {
    const g = groupRef.current;
    if (!g) return;
    if (!dealt) {
      g.visible = false;
      t0.current = null;
      done.current = false;
      return;
    }
    if (done.current) return;
    if (t0.current === null) t0.current = clock.getElapsedTime() + delay;
    const elapsed = clock.getElapsedTime() - t0.current;
    // invisible until its turn to be dealt, then it drops in with a little spin
    g.visible = elapsed >= 0;
    const p = Math.min(1, Math.max(0, elapsed / 0.35));
    const eased = 1 - Math.pow(1 - p, 3);
    g.position.y = position[1] + (1 - eased) * 1.4;
    g.rotation.z = (1 - eased) * -0.5;
    g.scale.setScalar(0.85 + eased * 0.15);
    if (p >= 1) done.current = true;
  });

  return (
    <group ref={groupRef} position={position} rotation={[0, rotationY, 0]} visible={false}>
      {flat ? (
        <group position={[0, 0, CARD_H / 2]} rotation={[tilt, 0, 0]}>
          <mesh geometry={geometry} material={materials} position={[0, 0, -CARD_H / 2]} />
          {shadow && <mesh geometry={shadow.geo} material={shadow.mat} position={[0, -0.0016, -CARD_H / 2 + 0.012]} raycast={noRaycast} />}
        </group>
      ) : (
        <group rotation={[-lean, 0, 0]}>
          <mesh geometry={geometry} material={materials} position={[0, CARD_H / 2, 0]} rotation={[Math.PI / 2, 0, 0]} />
        </group>
      )}
    </group>
  );
}

/** A card lying face up on a table surface at `y`, sized for the walkable casino. x/y/z are metres. */
export function TableCard3D({
  card,
  x,
  y,
  z,
  yaw = 0,
  delay = 0,
  scale = TABLE_CARD_SCALE,
}: {
  card: Card | null;
  x: number;
  y: number;
  z: number;
  yaw?: number;
  delay?: number;
  scale?: number;
}) {
  return (
    <group position={[x, y, z]} scale={scale}>
      <Card3D card={card} flat rotationY={yaw} delay={delay} />
    </group>
  );
}

let slotMat: THREE.MeshBasicMaterial | null = null;
let slotGeo: THREE.PlaneGeometry | null = null;
/** Faint gold outline of a card-sized spot, painted on the felt (an empty card position the game will fill). */
function getSlot() {
  if (!slotMat || !slotGeo) {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 180;
    const ctx = c.getContext("2d")!;
    roundedRectPath(ctx, 6, 6, 116, 168, 12);
    ctx.strokeStyle = "#ffd54a";
    ctx.lineWidth = 5;
    ctx.stroke();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    slotMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    slotGeo = new THREE.PlaneGeometry(CARD_W, CARD_H);
    slotGeo.rotateX(-Math.PI / 2);
  }
  return { geo: slotGeo, mat: slotMat };
}

/** A painted outline of an empty card spot on a table surface at `y` (metres), as large as a table card. */
export function CardSlot3D({ x, y, z, yaw = 0, scale = TABLE_CARD_SCALE }: { x: number; y: number; z: number; yaw?: number; scale?: number }) {
  const slot = useMemo(() => getSlot(), []);
  return <mesh geometry={slot.geo} material={slot.mat} position={[x, y, z]} rotation={[0, yaw, 0]} scale={scale * 0.96} raycast={noRaycast} />;
}

/** Lays out a hand of cards left-to-right on the table, each one slightly overlapping the last. */
export function CardHand3D({
  cards,
  center = [0, 0, 0] as [number, number, number],
  faceDown = false,
  spacing = 0.44,
  flat = false,
}: {
  cards: (Card | null)[];
  center?: [number, number, number];
  faceDown?: boolean;
  spacing?: number;
  flat?: boolean;
}) {
  const total = cards.length;
  return (
    <>
      {cards.map((c, i) => {
        const x = center[0] + (i - (total - 1) / 2) * spacing;
        // each card sits a hair above and (standing) in front of the one to its left so overlapping neighbours never intersect
        return (
          <Card3D
            key={i}
            card={faceDown ? null : c}
            position={[x, center[1] + i * 0.016, center[2] + (flat ? 0 : i * 0.03)]}
            delay={i * 0.12}
            flat={flat}
          />
        );
      })}
    </>
  );
}

/* ------------------------------ 2D-page table pieces ------------------------------ */

/** A low round card table whose felt surface is at y = 0, with a padded rail and a gold inlay. */
export function FeltTable3D({ color = "#14532d", radius = 2.4, rail = "#4a1d28" }: { color?: string; radius?: number; rail?: string }) {
  return (
    <>
      <mesh position={[0, -0.05, 0]} receiveShadow>
        <cylinderGeometry args={[radius + 0.16, radius + 0.2, 0.09, 72]} />
        <meshStandardMaterial color="#3a2210" roughness={0.6} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[radius, 72]} />
        <meshStandardMaterial color={color} roughness={0.9} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.003, 0]}>
        <ringGeometry args={[radius * 0.86, radius * 0.86 + 0.025, 96]} />
        <meshStandardMaterial color="#ffd54a" roughness={0.4} metalness={0.4} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
        <torusGeometry args={[radius + 0.04, 0.1, 18, 96]} />
        <meshStandardMaterial color={rail} roughness={0.55} />
      </mesh>
    </>
  );
}

/** A stack of poker chips (radius 0.18) standing on the felt at y = 0, with white edge stripes and a lighter top. */
export function ChipStack3D({ position, color, count = 3 }: { position: [number, number, number]; color: string; count?: number }) {
  return (
    <group position={position}>
      {Array.from({ length: count }, (_, i) => (
        <group key={i} position={[0, 0.0225 + i * 0.045, 0]}>
          <mesh castShadow>
            <cylinderGeometry args={[0.18, 0.18, 0.043, 28]} />
            <meshStandardMaterial color={color} roughness={0.4} metalness={0.1} />
          </mesh>
          <mesh>
            <cylinderGeometry args={[0.1835, 0.1835, 0.014, 28]} />
            <meshStandardMaterial color="#f4efe2" roughness={0.5} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, count * 0.045 + 0.0005, 0]}>
        <cylinderGeometry args={[0.11, 0.11, 0.003, 24]} />
        <meshStandardMaterial color="#f4efe2" roughness={0.5} />
      </mesh>
    </group>
  );
}
