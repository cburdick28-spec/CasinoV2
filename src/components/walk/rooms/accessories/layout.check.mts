// Proof script for the decor layout (Multiplayer salon dressing + wall extras). Run from the repo root:
//   node --experimental-strip-types src/components/walk/rooms/accessories/layout.check.mts
import { register } from "node:module";

// The source files use extensionless imports (bundler resolution); teach plain node about that.
register(
  "data:text/javascript," +
    encodeURIComponent(`export async function resolve(s, c, n) {
      try { return await n(s, c); } catch (e) {
        if (s.startsWith(".") && !/\\.[mc]?[tj]s$/.test(s)) return n(s + ".ts", c);
        throw e;
      }
    }`),
  import.meta.url
);

const world = await import("../../world");
const { isValidPosition } = await import("../../collision");
const layout = await import("./layout");
const extras = await import("./extrasLayout");
const { ROOMS, DOORS, STATIONS, WARDROBES, PROPS, PLAYER_RADIUS, DOOR_HEIGHT, wardrobeColliders } = world;
const { MP, MP_COLLIDERS } = layout;

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  " + detail : ""}`);
}

const R = ROOMS.multiplayer;
const WALL = 0.2; // half of WALL_THICKNESS: a room's inner faces sit this far inside its bounds

/* ---------------------------------------------------------------- salon: numbers agree with world.ts */
check(
  "layout constants match ROOMS.multiplayer (bounds, height) and the table station",
  Math.abs(MP.minX - (R.bounds.minX + WALL)) < 1e-9 && Math.abs(MP.maxX - (R.bounds.maxX - WALL)) < 1e-9 && Math.abs(MP.minZ - (R.bounds.minZ + WALL)) < 1e-9 && Math.abs(MP.maxZ - (R.bounds.maxZ - WALL)) < 1e-9 && MP.h === R.height && STATIONS.some((s) => s.slug === "tripoley" && s.position[0] === MP.cx && s.position[1] === MP.cz),
  `bounds ${R.bounds.minX}..${R.bounds.maxX} x ${R.bounds.minZ}..${R.bounds.maxZ}, h ${R.height}`
);

/* ---------------------------------------------------------------- salon colliders */
{
  const ids = new Set<string>();
  let dup = 0;
  for (const c of MP_COLLIDERS) {
    if (ids.has(c.id)) dup++;
    ids.add(c.id);
  }
  check("collider ids are unique and all in the multiplayer room", dup === 0 && MP_COLLIDERS.every((c) => c.room === "multiplayer" && c.id.startsWith("mp-")), `${MP_COLLIDERS.length} circles`);
  check("decorProps hands exactly those colliders to world.ts (and PROPS contains them)", MP_COLLIDERS.every((c) => PROPS.some((p) => p.id === c.id)));

  const out = MP_COLLIDERS.filter((c) => c.position[0] - c.colliderRadius < MP.minX - 0.02 || c.position[0] + c.colliderRadius > MP.maxX + 0.02 || c.position[1] - c.colliderRadius < MP.minZ - 0.02 || c.position[1] + c.colliderRadius > MP.maxZ + 0.02);
  check("every collider circle stays inside the salon walls", out.length === 0, out.map((c) => c.id).join(","));

  // nothing overlaps a station, a wardrobe piece or any other room's prop
  const others: { id: string; x: number; z: number; r: number }[] = [];
  for (const s of STATIONS) if (s.room === "multiplayer") others.push({ id: `station:${s.slug}`, x: s.position[0], z: s.position[1], r: s.colliderRadius });
  for (const w of WARDROBES) if (w.room === "multiplayer") wardrobeColliders(w).forEach((c, i) => others.push({ id: `${w.id}:${i}`, x: c.x, z: c.z, r: c.r }));
  for (const p of PROPS) if (p.room === "multiplayer" && !p.id.startsWith("mp-")) others.push({ id: p.id, x: p.position[0], z: p.position[1], r: p.colliderRadius });
  const clash: string[] = [];
  for (const c of MP_COLLIDERS) for (const o of others) if (Math.hypot(c.position[0] - o.x, c.position[1] - o.z) < c.colliderRadius + o.r - 0.05) clash.push(`${c.id}~${o.id}`);
  check("no decor collider overlaps the table, the Style Studio or any other prop", clash.length === 0, clash.slice(0, 6).join(" "));

  // the 3.5 m ring round the table stays open: nothing solid within table collider + ring
  const [tx, tz] = [MP.cx, MP.cz];
  const st = STATIONS.find((s) => s.slug === "tripoley")!;
  const near = MP_COLLIDERS.map((c) => ({ id: c.id, gap: Math.hypot(c.position[0] - tx, c.position[1] - tz) - c.colliderRadius })).sort((a, b) => a.gap - b.gap)[0];
  check("a clear ring of at least 3.5 m round the table (edge of the nearest decor circle to the table centre)", near.gap >= 3.5, `nearest ${near.id} at ${near.gap.toFixed(2)} m`);
  check("the table's own collider plus a player fits inside that ring", st.colliderRadius + 2 * PLAYER_RADIUS < 3.5);

  // door corridor: the strip from the door to the table is 2.4 m wide and free of decor
  const door = DOORS.find((d) => d.id === "tables-multiplayer")!;
  const corridor = MP_COLLIDERS.filter((c) => Math.abs(c.position[0] - door.center[0]) - c.colliderRadius < 1.2 + PLAYER_RADIUS && c.position[1] < door.center[1] && c.position[1] > tz + st.colliderRadius);
  check("the strip from the door to the table (2.4 m wide) is free of decor", corridor.length === 0, corridor.map((c) => c.id).join(","));
}

/* ---------------------------------------------------------------- salon: reachability with a fatter body */
{
  // flood fill with a 0.45 m radius body (0.9 m wide, a quarter wider than the player): the narrowest gap the layout may leave
  const FAT = 0.45;
  const STEP = 0.2;
  const b = R.bounds;
  const nx = Math.round((b.maxX - b.minX) / STEP) + 1;
  const nz = Math.round((b.maxZ + 6 - b.minZ) / STEP) + 1;
  const x0 = b.minX;
  const z0 = b.minZ;
  const valid = new Uint8Array(nx * nz);
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) if (isValidPosition(x0 + i * STEP, z0 + j * STEP, FAT)) valid[i * nz + j] = 1;
  const seen = new Uint8Array(nx * nz);
  const idx = (px: number, pz: number) => Math.round((px - x0) / STEP) * nz + Math.round((pz - z0) / STEP);
  const queue = [idx(0, b.maxZ + 4)];
  seen[queue[0]] = 1;
  for (let q = 0; q < queue.length; q++) {
    const i = Math.floor(queue[q] / nz);
    const j = queue[q] % nz;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ni = i + di;
      const nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= nx || nj >= nz) continue;
      const k = ni * nz + nj;
      if (!valid[k] || seen[k]) continue;
      seen[k] = 1;
      queue.push(k);
    }
  }
  const reach = (px: number, pz: number) => seen[idx(px, pz)] === 1;
  const st = STATIONS.find((s) => s.slug === "tripoley")!;
  for (const [name, px, pz] of [
    ["the seat in front of the table (south side)", st.position[0], st.position[1] + st.colliderRadius + FAT + 0.1],
    ["the north side of the table", st.position[0], st.position[1] - st.colliderRadius - FAT - 0.1],
    ["the west side of the table", st.position[0] - st.colliderRadius - FAT - 0.1, st.position[1]],
    ["the east side of the table", st.position[0] + st.colliderRadius + FAT + 0.1, st.position[1]],
    ["the piano bench", layout.PIANO.x, layout.PIANO.benchZ + 1.0],
    ["the bar stools", layout.BAR.x - 1.9, layout.BAR.z],
    ["the south end of the west sofa", layout.LOUNGE.west.sofaX + 1.1, layout.LOUNGE.z + 1.5],
    ["the south end of the east sofa", layout.LOUNGE.east.sofaX - 1.1, layout.LOUNGE.z + 1.5],
    ["the buffet", 0, MP.minZ + 1.5],
    ["the bookcase", (layout.SOUTH_WALL.bookcase.x0 + layout.SOUTH_WALL.bookcase.x1) / 2, MP.maxZ - 1.5],
    ["the trophy case", (layout.SOUTH_WALL.trophy.x0 + layout.SOUTH_WALL.trophy.x1) / 2, MP.maxZ - 1.5],
  ] as const) {
    check(`a 0.9 m wide body can reach ${name}`, reach(px, pz), `${px.toFixed(2)},${pz.toFixed(2)}`);
  }
  const wm = WARDROBES.find((w) => w.room === "multiplayer")!;
  check("a 0.9 m wide body can reach the Style Studio's standing spot", reach(wm.position[0] + Math.sin(wm.yaw) * 2.4, wm.position[1] + Math.cos(wm.yaw) * 2.4));
}

/* ---------------------------------------------------------------- wall extras */
function wallFace(room: keyof typeof ROOMS, ry: number) {
  // ry is the wall's normal yaw: (sin ry, cos ry) points into the room
  const b = ROOMS[room].bounds;
  const nx = Math.round(Math.sin(ry));
  const nz = Math.round(Math.cos(ry));
  if (nx === 1) return { axis: "x" as const, face: b.minX + WALL, nx, nz };
  if (nx === -1) return { axis: "x" as const, face: b.maxX - WALL, nx, nz };
  if (nz === 1) return { axis: "z" as const, face: b.minZ + WALL, nx, nz };
  return { axis: "z" as const, face: b.maxZ - WALL, nx, nz };
}
function roomOf(x: number, z: number) {
  const hit = (Object.keys(ROOMS) as (keyof typeof ROOMS)[]).find((id) => {
    const b = ROOMS[id].bounds;
    return x >= b.minX - 0.01 && x <= b.maxX + 0.01 && z >= b.minZ - 0.01 && z <= b.maxZ + 0.01;
  });
  return hit;
}

interface WallPiece {
  name: string;
  room: keyof typeof ROOMS;
  x: number;
  y: number;
  z: number;
  ry: number;
  halfW: number;
  halfH: number;
}
const pieces: WallPiece[] = [];
// the room a wall piece belongs to: step half a metre into the room along the wall's normal
function pieceRoom(x: number, z: number, ry: number) {
  return roomOf(x + Math.sin(ry) * 0.5, z + Math.cos(ry) * 0.5)!;
}
for (const c of [...extras.LOBBY_CLOCKS, ...extras.TABLE_CLOCKS]) {
  const [x, y, z] = c.position;
  pieces.push({ name: `clock@${x},${z}`, room: pieceRoom(x, z, c.ry), x, y, z, ry: c.ry, halfW: c.r * 1.16, halfH: c.r * 1.16 });
}
for (const s of extras.TABLE_BANNERS) {
  const w = s.w ?? 0.85;
  const h = s.h ?? w * 2.4;
  pieces.push({ name: `banner@${s.x},${s.z}`, room: pieceRoom(s.x, s.z, s.ry), x: s.x, y: s.top - h / 2 + 0.03, z: s.z, ry: s.ry, halfW: w / 2 + 0.15, halfH: h / 2 + 0.06 });
}
for (const n of extras.SLOT_NEON) pieces.push({ name: `neon:${n.kind}@${n.x},${n.z}`, room: pieceRoom(n.x, n.z, n.ry), x: n.x, y: n.y, z: n.z, ry: n.ry, halfW: (n.s * 0.95 + 0.18) / 2, halfH: (n.s * 1.15 + 0.18) / 2 });
for (const p of extras.ARCADE_SPRITES) {
  const rows = 8; // every sprite is 8 rows tall and 8..11 columns wide
  const cols = p.kind === "invader" ? 11 : p.kind === "heart" ? 9 : 8;
  pieces.push({ name: `sprite:${p.kind}@${p.x},${p.z}`, room: pieceRoom(p.x, p.z, p.ry), x: p.x, y: p.y, z: p.z, ry: p.ry, halfW: ((cols + 2) * p.px + 0.1) / 2, halfH: ((rows + 2) * p.px + 0.1) / 2 });
}

{
  const offWall: string[] = [];
  const tooHigh: string[] = [];
  const tooLow: string[] = [];
  const inDoor: string[] = [];
  for (const p of pieces) {
    const f = wallFace(p.room, p.ry);
    const off = (f.axis === "x" ? p.x - f.face : p.z - f.face) * (f.axis === "x" ? f.nx : f.nz); // distance out of the wall along the normal
    if (off < -0.005 || off > 0.08) offWall.push(`${p.name} (${off.toFixed(3)})`);
    if (p.y + p.halfH > ROOMS[p.room].height - 0.04) tooHigh.push(`${p.name} top ${(p.y + p.halfH).toFixed(2)} > ${ROOMS[p.room].height}`);
    if (p.y - p.halfH < 2.3) tooLow.push(`${p.name} bottom ${(p.y - p.halfH).toFixed(2)}`);
    // the along-wall coordinate against every door on this wall
    const a = f.axis === "x" ? p.z : p.x;
    for (const d of DOORS) {
      const onWall = f.axis === "x" ? d.axis === "z" && Math.abs(d.center[0] - f.face) < 0.3 : d.axis === "x" && Math.abs(d.center[1] - f.face) < 0.3;
      if (!onWall) continue;
      const dc = f.axis === "x" ? d.center[1] : d.center[0];
      if (Math.abs(a - dc) < d.width / 2 + p.halfW && p.y - p.halfH < DOOR_HEIGHT + 0.2) inDoor.push(`${p.name} vs ${d.id}`);
    }
  }
  check(`all ${pieces.length} wall pieces sit on their wall face (0..8 cm out)`, offWall.length === 0, offWall.join(" "));
  check("no wall piece pokes above its room's ceiling", tooHigh.length === 0, tooHigh.join(" "));
  check("no wall piece hangs lower than 2.3 m (head height plus margin)", tooLow.length === 0, tooLow.join(" "));
  check("no wall piece overlaps a door opening", inDoor.length === 0, inDoor.join(" "));
}

// pieces against the hand-listed signs, frames and lanterns beside them (centre along the wall, half width, y range), per wall
{
  type Thing = { what: string; room: keyof typeof ROOMS; face: string; a: number; hw: number; y0: number; y1: number };
  const T: Thing[] = [
    // Table Room east wall (x = 15.8): frames and lanterns
    { what: "horse frame", room: "tables", face: "x+", a: -14.4, hw: 0.8, y0: 2.3, y1: 4.3 },
    { what: "crown frame", room: "tables", face: "x+", a: -11.2, hw: 0.6, y0: 2.55, y1: 4.05 },
    { what: "rocket frame", room: "tables", face: "x+", a: -28, hw: 0.8, y0: 2.3, y1: 4.3 },
    ...[-12.5, -19.5, -24, -31.5].map((z) => ({ what: `lantern ${z}`, room: "tables" as const, face: "x+", a: z, hw: 0.3, y0: 3.1, y1: 3.75 })),
    // Table Room west wall (x = -15.8)
    { what: "High Card Bar sign", room: "tables", face: "x-", a: -14.35, hw: 1.6, y0: 3.15, y1: 3.85 },
    { what: "seven frame", room: "tables", face: "x-", a: -28, hw: 0.8, y0: 2.3, y1: 4.3 },
    ...[-12.5, -19.5, -24, -31.5].map((z) => ({ what: `lantern ${z}`, room: "tables" as const, face: "x-", a: z, hw: 0.3, y0: 3.1, y1: 3.75 })),
    // Slots Hall signs and frames
    ...[-30, -24, -18].flatMap((x) => [{ what: `north sign ${x}`, room: "slots" as const, face: "z+", a: x, hw: 1.6, y0: 3.5, y1: 4.3 }, { what: `south sign ${x}`, room: "slots" as const, face: "z-", a: x, hw: 1.6, y0: 3.5, y1: 4.3 }]),
    // Arcade frames and the VIP sign
    ...[23, 29].map((x) => ({ what: `north frame ${x}`, room: "arcade" as const, face: "z+", a: x, hw: 0.7, y0: 2.6, y1: 4.4 })),
    ...[16.8, 23, 29, 34.2].map((x) => ({ what: `south frame ${x}`, room: "arcade" as const, face: "z-", a: x, hw: 0.75, y0: 2.5, y1: 4.5 })),
    { what: "VIP LOUNGE sign", room: "arcade", face: "z+", a: 15.5, hw: 1.5, y0: 3.3, y1: 4.1 },
  ];
  const clash: string[] = [];
  for (const p of pieces) {
    const f = wallFace(p.room, p.ry);
    const key = f.axis === "x" ? (f.nx > 0 ? "x-" : "x+") : f.nz > 0 ? "z+" : "z-";
    const wantFace = f.axis === "x" ? (f.nx > 0 ? "x-" : "x+") : f.nz > 0 ? "z+" : "z-";
    const a = f.axis === "x" ? p.z : p.x;
    for (const t of T) {
      if (t.room !== p.room || t.face !== wantFace) continue;
      if (Math.abs(a - t.a) < t.hw + p.halfW && p.y - p.halfH < t.y1 && p.y + p.halfH > t.y0) clash.push(`${p.name} ~ ${t.what} (${key})`);
    }
  }
  check("no wall piece overlaps a neighbouring sign, frame or lantern", clash.length === 0, clash.join(" "));
}

/* ---------------------------------------------------------------- bunting */
{
  const pillars = PROPS.filter((p) => p.id.startsWith("lobby-pillar"));
  const bad: string[] = [];
  for (const [i, l] of extras.LOBBY_BUNTING.entries()) {
    for (const e of [l.a, l.b]) {
      const d = Math.min(...pillars.map((p) => Math.abs(Math.hypot(e[0] - p.position[0], e[2] - p.position[1]) - 0.5)));
      if (d > 0.1) bad.push(`line ${i} end ${e[0]},${e[2]} is ${d.toFixed(2)} m off a pillar shaft`);
    }
    const lowest = l.a[1] - l.sag - 0.4; // flags hang 0.4 below the wire
    if (lowest < 2.6) bad.push(`line ${i} hangs to ${lowest.toFixed(2)} m`);
    // the wire must not cut through the centrepiece collider (it is a disc on the floor, so only look at the plan view)
    const mid = [(l.a[0] + l.b[0]) / 2, (l.a[2] + l.b[2]) / 2];
    if (Math.hypot(mid[0] - 0, mid[1] - -1) < 2.8 && lowest < 4) bad.push(`line ${i} passes low over the centrepiece`);
  }
  check("bunting ends on pillar shafts and hangs at least 2.6 m clear of the floor", bad.length === 0, bad.join(" "));
}

/* ---------------------------------------------------------------- budget */
check("original rooms gain no colliders (every decor prop belongs to the salon)", PROPS.filter((p) => p.id.startsWith("mp-")).length === MP_COLLIDERS.length);
check("collider count stays small (each circle costs a distance test per move)", MP_COLLIDERS.length <= 70, `${MP_COLLIDERS.length}`);

console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
