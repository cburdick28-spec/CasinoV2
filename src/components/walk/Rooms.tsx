"use client";

import { Brackets, Crates, Lanterns, Plants, type Item, type LanternItem } from "./rooms/kit";
import { CRATES, PLANTS } from "./rooms/placements";
import Shell, { DOOR_LANTERNS } from "./rooms/Shell";
import Lobby, { LOBBY_BRACKETS, LOBBY_LANTERNS } from "./rooms/Lobby";
import Tables, { TABLES_BRACKETS, TABLES_LANTERNS } from "./rooms/Tables";
import Slots, { SLOTS_BRACKETS, SLOTS_LANTERNS } from "./rooms/Slots";
import Arcade, { ARCADE_BRACKETS, ARCADE_LANTERNS } from "./rooms/Arcade";
import Multiplayer, { MULTIPLAYER_BRACKETS, MULTIPLAYER_LANTERNS } from "./rooms/Multiplayer";
import { MultiplayerDecor } from "./rooms/MultiplayerDecor";
import { ExtraAccessories } from "./rooms/ExtraAccessories";

/**
 * Wall lanterns the room files hang right on top of a picture or a sign. Each one slides along its wall (the lantern and its
 * bracket together) to the nearest clear spot. Matched by the exact wall position, so a room file that already moved its own
 * lantern is left alone.
 */
const LANTERN_SLIDES: { wall: [number, number]; to: number }[] = [
  { wall: [-15.8, -12.5], to: -12.2 }, // Table Room west wall: off the HIGH CARD BAR sign
  { wall: [15.8, -12.5], to: -13.0 }, // Table Room east wall: into the gap between the horse and crown pictures
  { wall: [13.5, -8.8], to: 12.9 }, // Arcade north wall: off the VIP LOUNGE sign
  { wall: [13.5, 8.8], to: 15.1 }, // Arcade south wall: off the crown picture
];

function slideLanterns(lanterns: LanternItem[], brackets: Item[]): { lanterns: LanternItem[]; brackets: Item[] } {
  const outL = lanterns.map((l) => ({ ...l }));
  const outB = brackets.map((b) => ({ ...b }));
  for (const l of outL) {
    if (l.ry === undefined) continue;
    const nx = Math.sin(l.ry);
    const nz = Math.cos(l.ry);
    const wx = l.p[0] - nx * 0.3;
    const wz = l.p[2] - nz * 0.3;
    const fix = LANTERN_SLIDES.find((f) => Math.abs(f.wall[0] - wx) < 0.02 && Math.abs(f.wall[1] - wz) < 0.02);
    if (!fix) continue;
    const dx = Math.abs(nz) > 0.5 ? fix.to - wx : 0;
    const dz = Math.abs(nz) > 0.5 ? 0 : fix.to - wz;
    // its bracket sits 0.16 m nearer the wall and 0.05 m lower, same facing
    const b = outB.find((q) => q.ry === l.ry && Math.abs(q.p[0] - (l.p[0] - nx * 0.16)) < 0.01 && Math.abs(q.p[2] - (l.p[2] - nz * 0.16)) < 0.01 && Math.abs(q.p[1] - (l.p[1] - 0.05)) < 0.01);
    l.p = [l.p[0] + dx, l.p[1], l.p[2] + dz];
    if (b) b.p = [b.p[0] + dx, b.p[1], b.p[2] + dz];
  }
  return { lanterns: outL, brackets: outB };
}

const SLID = slideLanterns([...DOOR_LANTERNS, ...LOBBY_LANTERNS, ...TABLES_LANTERNS, ...SLOTS_LANTERNS, ...ARCADE_LANTERNS, ...MULTIPLAYER_LANTERNS], [...LOBBY_BRACKETS, ...TABLES_BRACKETS, ...SLOTS_BRACKETS, ...ARCADE_BRACKETS, ...MULTIPLAYER_BRACKETS]);
const ALL_LANTERNS = SLID.lanterns;
const ALL_BRACKETS = SLID.brackets;
const ALL_PLANTS = [...PLANTS.lobby, ...PLANTS.tables, ...PLANTS.slots, ...PLANTS.arcade, ...PLANTS.multiplayer];

/**
 * The whole building. Light budget (7 real lights, none cast shadows):
 *   1 hemisphere, 1 directional fill, lobby point, 2 table-room points, slots point, arcade point, multiplayer point (inside rooms/Multiplayer).
 * Everything else that looks lit is emissive geometry plus additive halo billboards.
 * Plants, lanterns and crates are batched across all rooms so they cost a few draw calls in total.
 */
export default function Rooms() {
  return (
    <>
      <hemisphereLight args={["#ffe9cf", "#3a2030", 0.6]} />
      <directionalLight position={[6, 14, 8]} intensity={1.25} color="#ffe2b8" />
      <pointLight position={[0, 5.2, -1]} color="#ffd9a0" intensity={150} distance={26} decay={1.6} />
      <pointLight position={[0, 4.8, -16]} color="#ffe2b0" intensity={160} distance={26} decay={1.6} />
      <pointLight position={[0, 4.8, -28]} color="#ffe2b0" intensity={150} distance={26} decay={1.6} />
      <pointLight position={[-24, 4.0, 0]} color="#ffb4ea" intensity={95} distance={28} decay={1.5} />
      <pointLight position={[24, 4.0, 0]} color="#b4f4ff" intensity={85} distance={28} decay={1.5} />
      <Shell />
      <Lobby />
      <Tables />
      <Slots />
      <Arcade />
      <Multiplayer />
      <MultiplayerDecor />
      <ExtraAccessories />
      <Plants spots={ALL_PLANTS} />
      <Crates spots={CRATES} />
      <Lanterns items={ALL_LANTERNS} halo={1.6} />
      <Brackets items={ALL_BRACKETS} />
    </>
  );
}
