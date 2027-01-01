"use client";

import { BARS } from "./placements";
import { Banners, BarTops, Bunting, NeonArt, PixelArt, WallClock } from "./accessories/Trim";
import { ARCADE_SPRITES, BUNTING_COLOURS, LOBBY_BUNTING, LOBBY_CLOCKS, SLOT_NEON, TABLE_BANNERS, TABLE_CLOCKS } from "./accessories/extrasLayout";

/**
 * Extra accessories for the four original rooms. Everything here is wall, ceiling or counter dressing, so it adds
 * no colliders and nothing stands in a walking lane:
 *   Lobby      bunting slung between the four pillars, bottles-and-lamps on the Gold Bar, clocks over the two side doors
 *   Table Room suit banners down the long walls, a pair of clocks either side of the lobby door, lamps and nuts on the High Card Bar
 *   Slots Hall neon plaques (heart, star, bolt, cherry / diamond, clover, horseshoe, spade) over the side walls
 *   Arcade     pixel-art sprites on the long walls, lamps and nuts on the VIP bar
 * Each piece is batched (instanced or merged), so the whole file costs well under twenty draw calls.
 */

/* ------------------------------------------------------- bar tops */

// The Gold Bar (lobby), the High Card Bar (tables) and the VIP bar (arcade); the lobby's "cage" is a cashier, so it stays bare.
const BAR_TOPS = BARS.filter((b) => b.kind === "bar").map((b) => ({ x: b.x, z: b.z, ry: b.ry, len: b.len }));

export function ExtraAccessories() {
  return (
    <>
      <Bunting lines={LOBBY_BUNTING} colors={BUNTING_COLOURS} />
      {[...LOBBY_CLOCKS, ...TABLE_CLOCKS].map((c, i) => (
        <WallClock key={`clock-${i}`} position={c.position} ry={c.ry} r={c.r} />
      ))}
      <Banners spots={TABLE_BANNERS} />
      <NeonArt pieces={SLOT_NEON} />
      <PixelArt sprites={ARCADE_SPRITES} />
      <BarTops bars={BAR_TOPS} />
    </>
  );
}
