import type { Prop } from "../../world";

/**
 * Pure data for the free-standing things MultiplayerDecor puts on the salon floor, plus the solid circles that go with them.
 * No three, no react and no value imports from world.ts (world.ts imports decorProps.ts, which imports this file, so a value
 * import back into it would be circular). `layout.check.mts` proves these numbers still agree with world.ts and placements.ts.
 *
 * The salon: x -14..14, z -58..-34 (inner wall faces at +-13.8, -57.8, -34.2), door to the Table Room at (0, -34) in the south
 * wall, the Tripoley table at (0, -46). Conventions match kit.tsx: `ry` is the way the front of a thing faces (0 = +z = south,
 * PI = -z = north, PI/2 = +x = east, -PI/2 = -x = west).
 */
export const MP = { cx: 0, cz: -46, h: 6, minX: -13.8, maxX: 13.8, minZ: -57.8, maxZ: -34.2 } as const;

export type P2 = [number, number];

/** Seating groups on the east and west sides: a sofa on the wall, a low table, and an armchair at each end of it. */
export const LOUNGE = {
  sofaLen: 3.4,
  z: -44,
  west: { sofaX: -13.3, tableX: -11.0, armX: -11.2, rugX: -11.1 },
  east: { sofaX: 13.3, tableX: 11.0, armX: 11.2, rugX: 11.1 },
  armDz: 3.0,
  tableR: 0.55,
} as const;

/** Tall furniture that stands against the south (entrance) wall. Their fronts face north (ry = PI). */
export const SOUTH_WALL = {
  bookcase: { x0: -13.4, x1: -8.2, h: 2.1 },
  trophy: { x0: 8.8, x1: 12.8, h: 2.1 },
  depth: 0.5,
} as const;

/** The long buffet under the big sign on the north wall. */
export const BUFFET = { x0: -2.2, x1: 2.2, h: 0.95, depth: 0.5 } as const;

/** Grand piano against the north wall: `x` is the centre line, `keysZ` is where the keyboard edge is (the body runs north from it). */
export const PIANO = { x: -9.6, keysZ: -55.0, benchZ: -54.05 } as const;

/** Bar along the east wall, between the lanterns at z -50 and -55.5 and clear of the Tripoley board frame (z -48..-45). */
export const BAR = { x: 12.63, z: -52.2, ry: -Math.PI / 2, len: 5.0 } as const;

export const SIDE_TABLES: P2[] = [
  [-6.4, -41.2],
  [6.4, -41.2],
  [-6.4, -50.8],
  [6.4, -50.8],
];

export const TORCHERES: P2[] = [
  [-3.1, -55.2],
  [3.1, -55.2],
];

/** Potted palms, clear of the door, the buffet and the bar stools. */
export const PALMS: { x: number; z: number; s: number; kind: 0 | 1 | 2 }[] = [
  { x: -3.7, z: -35.3, s: 1.2, kind: 1 },
  { x: 3.7, z: -35.3, s: 1.2, kind: 1 },
  { x: -4.7, z: -56.7, s: 1.25, kind: 0 },
  { x: 4.7, z: -56.7, s: 1.25, kind: 2 },
  { x: 12.9, z: -56.2, s: 1.15, kind: 1 },
  { x: -13.0, z: -37.6, s: 1.1, kind: 2 },
  { x: 13.0, z: -35.3, s: 1.1, kind: 0 },
];

/** Velvet rope lines either side of the runner, leading in from the door. */
export const ROPE_LINES: { a: P2; b: P2; n: number }[] = [
  { a: [-2.6, -35.6], b: [-2.6, -39.6], n: 4 },
  { a: [2.6, -35.6], b: [2.6, -39.6], n: 4 },
];

/** Pendant lamps: where the cord meets the shade, and how far down the shade hangs. */
export const PENDANTS: { x: number; z: number; y: number; c: string }[] = [
  { x: -10.6, z: -44, y: 4.3, c: "#ffb46a" },
  { x: 10.6, z: -44, y: 4.3, c: "#ffb46a" },
  { x: PIANO.x, z: -55.4, y: 4.2, c: "#ffd9a0" },
  { x: 10.4, z: -52.2, y: 4.2, c: "#ffb46a" },
];

/* ------------------------------------------------------------- solid circles */

const ROOM = "multiplayer" as const;

function along(id: string, x0: number, z0: number, x1: number, z1: number, r: number, step: number): Prop[] {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const n = Math.max(1, Math.round(len / step));
  const out: Prop[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    out.push({ id: `${id}-${i}`, room: ROOM, position: [x0 + (x1 - x0) * t, z0 + (z1 - z0) * t], colliderRadius: r });
  }
  return out;
}
const disc = (id: string, x: number, z: number, r: number): Prop => ({ id, room: ROOM, position: [x, z], colliderRadius: r });

function buildColliders(): Prop[] {
  const out: Prop[] = [];
  const zs = MP.minZ;
  // south wall: bookcase and trophy case (fronts face north)
  const sz = MP.maxZ - 0.42;
  out.push(...along("mp-bookcase", SOUTH_WALL.bookcase.x0 + 0.3, sz, SOUTH_WALL.bookcase.x1 - 0.3, sz, 0.42, 0.8));
  out.push(...along("mp-trophy", SOUTH_WALL.trophy.x0 + 0.3, sz, SOUTH_WALL.trophy.x1 - 0.3, sz, 0.42, 0.8));
  // north wall: buffet, piano, torcheres
  out.push(...along("mp-buffet", BUFFET.x0 + 0.3, zs + 0.42, BUFFET.x1 - 0.3, zs + 0.42, 0.42, 0.8));
  out.push(disc("mp-piano-tail", PIANO.x, PIANO.keysZ - 1.55, 0.95), disc("mp-piano-body", PIANO.x, PIANO.keysZ - 0.45, 0.95), disc("mp-piano-bench", PIANO.x, PIANO.benchZ, 0.42));
  TORCHERES.forEach(([x, z], i) => out.push(disc(`mp-torchere-${i}`, x, z, 0.3)));
  // lounges
  for (const [name, side] of [["w", LOUNGE.west], ["e", LOUNGE.east]] as const) {
    const h = LOUNGE.sofaLen / 2 - 0.5;
    const sx = side.sofaX + (side.sofaX < 0 ? 0.05 : -0.05); // keep the circles inside the wall
    out.push(...along(`mp-sofa-${name}`, sx, LOUNGE.z - h, sx, LOUNGE.z + h, 0.5, 0.9));
    out.push(disc(`mp-coffee-${name}`, side.tableX, LOUNGE.z, LOUNGE.tableR + 0.08));
    out.push(disc(`mp-arm-${name}-n`, side.armX, LOUNGE.z - LOUNGE.armDz, 0.62), disc(`mp-arm-${name}-s`, side.armX, LOUNGE.z + LOUNGE.armDz, 0.62));
  }
  // bar along the east wall: the counter is 1.17 m from the wall and its stools stand 0.9 m in front of it
  const bx = BAR.x - 0.05;
  out.push(...along("mp-bar", bx, BAR.z - BAR.len / 2 + 0.6, bx, BAR.z + BAR.len / 2 - 0.6, 1.1, 1.0));
  SIDE_TABLES.forEach(([x, z], i) => out.push(disc(`mp-side-${i}`, x, z, 0.55)));
  PALMS.forEach((p, i) => out.push(disc(`mp-palm-${i}`, p.x, p.z, 0.42 * p.s)));
  ROPE_LINES.forEach((l, li) => out.push(...along(`mp-rope-${li}`, l.a[0], l.a[1], l.b[0], l.b[1], 0.22, 1.0)));
  return out;
}

/** Everything the salon dressing makes solid. decorProps.ts hands these to world.ts. */
export const MP_COLLIDERS: Prop[] = buildColliders();
