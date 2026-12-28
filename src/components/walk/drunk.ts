import { useSyncExternalStore } from "react";
import { BLACKOUT_AT, DECAY_MS, type BlackoutOutcome } from "@/lib/drinks";
import { patchWalkState } from "./state";
import { leaveFocus } from "./inworld";
import { WAKE_SPOT } from "./world";

/**
 * How buzzed you are, shared between the 3D camera (reads it every frame), the screen effects and the bar menu.
 * The server is the only source of truth for the number; this just remembers the last value it sent and lets it
 * fade on the same schedule the server uses, so the wobble eases off smoothly without polling.
 */
interface BuzzState {
  buzz: number;
  at: number;
}
let buzzState: BuzzState = { buzz: 0, at: 0 };

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

export function setBuzz(buzz: number) {
  buzzState = { buzz: Math.max(0, buzz), at: now() };
}
/** Current buzz in points (0..100), fading with time. */
export function getBuzz(): number {
  return Math.max(0, buzzState.buzz - (now() - buzzState.at) / DECAY_MS);
}
/** 0 (sober) .. 1 (about to black out). */
export function getDrunkLevel(): number {
  return Math.min(1, getBuzz() / BLACKOUT_AT);
}

/** What every effect reads each frame. One shared object, refilled by `getDrunkFx` (read it, don't keep it). */
export interface DrunkFx {
  /** Raw 0..1 buzz. */
  level: number;
  /** Buzz with a fast onset (one drink is already clearly felt) and full strength at the top. */
  e: number;
  /** 0 until about 55% buzz, then climbs to 1: the "you're wasted" layer (double vision, eyelids, big lurches). */
  heavy: number;
  /** 1 normally, much lower when the player asked their system for reduced motion (sway and roll shrink, blur stays). */
  motion: number;
}
const fx: DrunkFx = { level: 0, e: 0, heavy: 0, motion: 1 };
let reducedMotion: boolean | null = null;

export function getDrunkFx(): DrunkFx {
  if (reducedMotion === null) {
    reducedMotion = typeof window !== "undefined" && (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
  }
  const level = getDrunkLevel();
  fx.level = level;
  fx.e = level > 0 ? Math.pow(level, 0.7) : 0;
  fx.heavy = level > 0.55 ? Math.pow((level - 0.55) / 0.45, 1.4) : 0;
  fx.motion = reducedMotion ? 0.3 : 1;
  return fx;
}

export interface BlackoutView {
  outcome: BlackoutOutcome;
  amount: number;
  text: string;
  phase: "fade" | "dark" | "wake";
}

let blackout: BlackoutView | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((s) => s());
let timers: ReturnType<typeof setTimeout>[] = [];

export const getBlackout = () => blackout;
export function useBlackout(): BlackoutView | null {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => {
        subs.delete(cb);
      };
    },
    () => blackout,
    () => null,
  );
}

export function dismissBlackout() {
  timers.forEach(clearTimeout);
  timers = [];
  blackout = null;
  emit();
}

/**
 * The blackout scene: the screen fades to black, you are moved to the lobby bench while it's dark, then the screen comes
 * back with what happened. `onDark` runs once the screen is fully black (refresh the balance there).
 */
export function startBlackout(b: { outcome: BlackoutOutcome; amount: number; text: string }, onDark?: () => void) {
  dismissBlackout();
  blackout = { ...b, phase: "fade" };
  emit();
  timers.push(
    setTimeout(() => {
      leaveFocus();
      patchWalkState({ x: WAKE_SPOT.x, z: WAKE_SPOT.z, yaw: WAKE_SPOT.yaw, pitch: 0, room: "lobby", third: false }, true);
      setBuzz(0);
      if (blackout) blackout = { ...blackout, phase: "dark" };
      emit();
      onDark?.();
    }, 1800),
  );
  timers.push(
    setTimeout(() => {
      if (blackout) blackout = { ...blackout, phase: "wake" };
      emit();
    }, 3400),
  );
  timers.push(setTimeout(dismissBlackout, 3400 + 10000));
}
