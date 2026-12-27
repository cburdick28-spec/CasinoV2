import type { Station } from "../world";
import type { Vec3 } from "./bridge";

/**
 * Where the five seats of the shared blackjack table are. Everything is in the station's local space (metres, the table
 * faces +z) unless it says "world". The table's own centre sits 0.45 m behind the station origin, and the betting circles
 * painted on the felt are at angles (i - 2) * 0.5 around it, so a player sits on the same bearing as their circle.
 */
export const SEAT_COUNT = 5;
export const TABLE_CENTER_Z = -0.45;
/** Chair distance from the table centre. Far enough to stay outside the station's collision circle. */
export const SEAT_RADIUS = 2.2;
/** Camera distance from the table centre. */
const EYE_RADIUS = 1.3;

export const seatAngle = (i: number) => (i - 2) * 0.5;

/** Station-local position and facing of seat `i`'s chair. `yaw` is local; add the station's yaw for the world one. */
export function seatLocal(i: number) {
  const a = seatAngle(i);
  return { x: Math.sin(a) * SEAT_RADIUS, z: TABLE_CENTER_Z + Math.cos(a) * SEAT_RADIUS, yaw: Math.PI + a };
}

/** The framed seated shot for seat `i`: above and behind the player's side of the table, looking at the felt. */
export function seatCamera(i: number): { eye: Vec3; target: Vec3 } {
  const a = seatAngle(i);
  return {
    eye: [Math.sin(a) * EYE_RADIUS, 1.8, TABLE_CENTER_Z + Math.cos(a) * EYE_RADIUS],
    target: [0, 0.8, 0.0],
  };
}

/** Station-local (x, z) to world, the same rotation the Canvas applies to the station's group. */
export function localToWorld(st: Pick<Station, "position" | "yaw">, lx: number, lz: number) {
  const sin = Math.sin(st.yaw);
  const cos = Math.cos(st.yaw);
  return { x: st.position[0] + lx * cos + lz * sin, z: st.position[1] - lx * sin + lz * cos };
}

/** The seat nearest to where the player is standing, so sitting down doesn't make them cross the table. */
export function preferredSeat(st: Pick<Station, "position" | "yaw">, wx: number, wz: number): number {
  const dx = wx - st.position[0];
  const dz = wz - st.position[1];
  const sin = Math.sin(st.yaw);
  const cos = Math.cos(st.yaw);
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  const a = Math.atan2(lx, lz - TABLE_CENTER_Z);
  return Math.max(0, Math.min(SEAT_COUNT - 1, Math.round(a / 0.5) + 2));
}
