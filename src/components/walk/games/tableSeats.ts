import type { Station } from "../world";
import type { Vec3 } from "./bridge";
import { localToWorld } from "./bjSeats";

/**
 * Where the players of a shared table sit. Every station's seated camera looks at the table from the player's side
 * (station-local +z); extra players sit at the same distance on an arc around the table, so seat `i` is just the base
 * view turned by an angle around the station's centre. Metres, station-local space unless it says "world".
 */
export const TABLE_SEATS = 5;
const STEP = 0.42;

export const seatAngle = (i: number) => (i - Math.floor(TABLE_SEATS / 2)) * STEP;

/** Turns a station-local point around the station's vertical axis. */
export function rotateAround(p: Vec3, a: number): Vec3 {
  const sin = Math.sin(a);
  const cos = Math.cos(a);
  return [p[0] * cos + p[2] * sin, p[1], -p[0] * sin + p[2] * cos];
}

export interface TableCam {
  eye: Vec3;
  target: Vec3;
}

/** The framed seated shot for seat `i`, given the game's own (middle seat) shot. */
export function seatCamera(base: TableCam, i: number): TableCam {
  const a = seatAngle(i);
  return { eye: rotateAround(base.eye, a), target: rotateAround(base.target, a) };
}

/** Station-local position and facing of the chair for seat `i`. */
export function seatLocal(base: TableCam, i: number) {
  const a = seatAngle(i);
  const r = Math.max(1.7, Math.hypot(base.eye[0], base.eye[2]) + 0.25);
  return { x: Math.sin(a) * r, z: Math.cos(a) * r, yaw: Math.PI + a };
}

export function seatWorld(st: Pick<Station, "position" | "yaw">, base: TableCam, i: number) {
  const l = seatLocal(base, i);
  const w = localToWorld(st, l.x, l.z);
  return { x: w.x, z: w.z, yaw: l.yaw + st.yaw };
}

/** The seat nearest to where the player is standing, so sitting down doesn't make them cross the table. */
export function preferredSeat(st: Pick<Station, "position" | "yaw">, wx: number, wz: number): number {
  const dx = wx - st.position[0];
  const dz = wz - st.position[1];
  const sin = Math.sin(st.yaw);
  const cos = Math.cos(st.yaw);
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  const a = Math.atan2(lx, lz);
  return Math.max(0, Math.min(TABLE_SEATS - 1, Math.round(a / STEP) + Math.floor(TABLE_SEATS / 2)));
}

/** Points a module's (mutable) seated camera at a new shot. A plain function so hooks can swap shots without mutating their arguments. */
export function aimCamera(camera: TableCam, to: TableCam) {
  camera.eye = [...to.eye];
  camera.target = [...to.target];
}
