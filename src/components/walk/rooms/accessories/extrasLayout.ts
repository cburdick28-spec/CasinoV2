import type { BannerSpot, BuntingLine, NeonPiece, SpriteSpot } from "./Trim";

/**
 * Where the original-room extras hang. Pure data (no three.js, no JSX) so layout.check.mts can load it with plain node.
 * Every piece is on a wall face, strung between pillars, or on a counter top: none of them is solid on the floor.
 */

/* ------------------------------------------------------------- lobby */

// The pillars stand at (±8, ±6) with a 0.5 m shaft, so the wires end on the shaft surfaces.
export const LOBBY_BUNTING: BuntingLine[] = [
  { a: [-8, 4.6, -5.5], b: [-8, 4.6, 5.5], sag: 1.0 },
  { a: [8, 4.6, -5.5], b: [8, 4.6, 5.5], sag: 1.0 },
  { a: [-7.5, 4.6, -6], b: [7.5, 4.6, -6], sag: 1.3 },
];
export const BUNTING_COLOURS = ["#e84a5f", "#f4c95d", "#fff1d6", "#3fbf8f", "#ff8f3d"];

export const LOBBY_CLOCKS: { position: [number, number, number]; ry: number; r: number }[] = [
  { position: [-11.76, 5.65, 0], ry: Math.PI / 2, r: 0.48 },
  { position: [11.76, 5.65, 0], ry: -Math.PI / 2, r: 0.48 },
];

/* ------------------------------------------------------- table room */

export const TABLE_BANNERS: BannerSpot[] = [
  // east wall: clear of the horse frame (z -14.4) and the lanterns (z -12.5, -19.5, -24)
  { x: 15.78, z: -17.2, ry: -Math.PI / 2, suit: 0, top: 5.5 },
  { x: 15.78, z: -22, ry: -Math.PI / 2, suit: 1, top: 5.5 },
  { x: 15.78, z: -26, ry: -Math.PI / 2, suit: 2, top: 5.5 },
  // west wall: past the High Card Bar sign (z -12.75..-15.95), clear of the lanterns and the seven frame (z -28)
  { x: -15.78, z: -18, ry: Math.PI / 2, suit: 3, top: 5.5 },
  { x: -15.78, z: -22, ry: Math.PI / 2, suit: 0, top: 5.5 },
  { x: -15.78, z: -26, ry: Math.PI / 2, suit: 1, top: 5.5 },
];

export const TABLE_CLOCKS: { position: [number, number, number]; ry: number; r: number }[] = [
  { position: [-5.2, 4.3, -10.22], ry: Math.PI, r: 0.5 },
  { position: [5.2, 4.3, -10.22], ry: Math.PI, r: 0.5 },
];

/* ------------------------------------------------------- slots hall */

export const SLOT_NEON: NeonPiece[] = [
  { kind: "heart", x: -33, y: 4.9, z: -8.78, ry: 0, s: 0.72, c: "#ff4fa3" },
  { kind: "star", x: -27, y: 4.9, z: -8.78, ry: 0, s: 0.72, c: "#7df9ff" },
  { kind: "bolt", x: -21, y: 4.9, z: -8.78, ry: 0, s: 0.72, c: "#ffd166" },
  { kind: "cherry", x: -15, y: 4.9, z: -8.78, ry: 0, s: 0.72, c: "#ff4fa3" },
  { kind: "diamond", x: -33, y: 4.9, z: 8.78, ry: Math.PI, s: 0.72, c: "#7df9ff" },
  { kind: "clover", x: -27, y: 4.9, z: 8.78, ry: Math.PI, s: 0.72, c: "#ffd166" },
  { kind: "horseshoe", x: -21, y: 4.9, z: 8.78, ry: Math.PI, s: 0.72, c: "#ff4fa3" },
  { kind: "spade", x: -15, y: 4.9, z: 8.78, ry: Math.PI, s: 0.72, c: "#7df9ff" },
];

/* ----------------------------------------------------------- arcade */

export const ARCADE_SPRITES: SpriteSpot[] = [
  { kind: "invader", x: 20, y: 4.45, z: -8.78, ry: 0, px: 0.11, c: "#7df9ff" },
  { kind: "heart", x: 26, y: 4.45, z: -8.78, ry: 0, px: 0.11, c: "#ff4fa3" },
  { kind: "rocket", x: 32, y: 4.45, z: -8.78, ry: 0, px: 0.11, c: "#ffd166" },
  { kind: "coin", x: 20, y: 4.45, z: 8.78, ry: Math.PI, px: 0.11, c: "#ffd166" },
  { kind: "invader", x: 26, y: 4.45, z: 8.78, ry: Math.PI, px: 0.11, c: "#3dffa8" },
  { kind: "heart", x: 32, y: 4.45, z: 8.78, ry: Math.PI, px: 0.11, c: "#7df9ff" },
];

