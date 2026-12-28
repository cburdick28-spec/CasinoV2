"use client";

import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Euler, Matrix4, PerspectiveCamera, Quaternion, Vector3 } from "three";
import { EYE_HEIGHT, roomAt, stationBySlug } from "./world";
import { getFocus, leaveFocus } from "./inworld";
import { openChat } from "./online/chat";
import { GAME_MODULES } from "./games";
import { dispatchKey, stepBet } from "./games/bridge";
import { isValidPosition, moveCircle, nearestStation, nearestValidPosition } from "./collision";
import { getDrunkFx } from "./drunk";
import { getWalkState, patchWalkState, toggleThirdPerson } from "./state";

declare global {
  interface Window {
    __casino?: {
      teleport: (x: number, z: number, yawDeg: number, pitchDeg: number) => void;
      /** Jump the seated camera straight to its framed pose (tests: the glide is slow in software GL). */
      snapFocus: () => void;
      getState: () => {
        x: number;
        z: number;
        yaw: number;
        pitch: number;
        room: string | null;
        near: string | null;
        fps: number;
      };
    };
  }
}

const BASE_FOV = 70; // matches the Canvas camera in CasinoWalk; drinks wobble it around this
const WALK_SPEED = 4.4; // m/s
const SPRINT_SPEED = 7.4;
const ACCEL_RATE = 11; // 1/s, how fast velocity chases the target while keys are held
const FRICTION_RATE = 9; // 1/s, how fast it decays when nothing is held
const MAX_DELTA = 0.12;
const LOOK_SPEED = 0.0022; // rad per pixel, same feel as the three.js pointer lock example
const DRAG_LOOK_SPEED = 0.0034; // click-drag fallback, a touch quicker because pixels are fewer
const PITCH_LIMIT = (80 * Math.PI) / 180;
const BOB_AMPLITUDE = 0.022; // metres
const BOB_STRIDE = 2.1; // radians of bob phase per metre travelled

const MOVE_KEYS: Record<string, "f" | "b" | "l" | "r"> = {
  KeyW: "f",
  ArrowUp: "f",
  KeyS: "b",
  ArrowDown: "b",
  KeyA: "l",
  ArrowLeft: "l",
  KeyD: "r",
  ArrowRight: "r",
};

function typingTarget(): boolean {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

// Scratch objects for the camera glide into an in-world game (module level: never allocated per frame).
const _eye = new Vector3();
const _tgt = new Vector3();
const _up = new Vector3(0, 1, 0);
const _m = new Matrix4();
const _qPlayer = new Quaternion();
const _qFocus = new Quaternion();
const _euler = new Euler(0, 0, 0, "YXZ");
const THIRD_DISTANCE = 2.6; // m behind the head in third person
const THIRD_HEAD = 1.5; // m, the point the third-person camera orbits
const FOCUS_RATE = 5.5; // 1/s, how quickly the camera glides into / out of the machine

const clampPitch = (p: number) => Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, p));

export default function PlayerController({ onInteract }: { onInteract: (slug: string, openFullGame?: boolean) => void }) {
  const getThree = useThree((s) => s.get);

  const onInteractRef = useRef(onInteract);
  useEffect(() => {
    onInteractRef.current = onInteract;
  }, [onInteract]);

  // Simulation state lives in a ref so the frame loop never touches React state.
  const sim = useRef({
    x: 0,
    z: 0,
    yaw: 0,
    pitch: 0,
    vx: 0,
    vz: 0,
    bobPhase: 0,
    bobAmp: 0,
    fps: 60,
    room: null as string | null,
    near: null as string | null,
    // What we last wrote to the store, so outside writes (reset, HUD) can be adopted.
    wx: NaN,
    wz: NaN,
    wyaw: NaN,
    wpitch: NaN,
    focusMix: 0,
    thirdMix: 0,
    lastFocus: null as { x: number; z: number; yaw: number; eye: [number, number, number]; target: [number, number, number] } | null,
    keys: { f: false, b: false, l: false, r: false, sprint: false },
    reducedMotion: false,
    locked: false,
    dragging: false,
  });

  // Initial pose from the store, camera setup.
  useEffect(() => {
    const s = sim.current;
    const w = getWalkState();
    s.x = w.x;
    s.z = w.z;
    s.yaw = w.yaw;
    s.pitch = w.pitch;
    s.room = w.room;
    s.near = w.near;
    const camera = getThree().camera;
    camera.rotation.order = "YXZ";
    camera.position.set(s.x, EYE_HEIGHT, s.z);
    camera.rotation.set(s.pitch, s.yaw + Math.PI, 0);
  }, [getThree]);

  // Input listeners.
  useEffect(() => {
    const s = sim.current;
    const canvas = getThree().gl.domElement;
    const doc = canvas.ownerDocument;
    const win = doc.defaultView ?? window;

    const mq = win.matchMedia?.("(prefers-reduced-motion: reduce)");
    s.reducedMotion = !!mq?.matches;
    const onMq = (e: MediaQueryListEvent) => {
      s.reducedMotion = e.matches;
    };
    mq?.addEventListener?.("change", onMq);

    const clearKeys = () => {
      s.keys.f = s.keys.b = s.keys.l = s.keys.r = s.keys.sprint = false;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (typingTarget()) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === "KeyT") {
        // chat works standing or seated; T is not used by any game
        if (!e.repeat) openChat();
        e.preventDefault();
        return;
      }
      if (getFocus()) {
        // Seated at a game. Esc or W A S D stand you up; everything else belongs to the game.
        if (e.code === "Escape" || e.code === "KeyW" || e.code === "KeyA" || e.code === "KeyS" || e.code === "KeyD") {
          leaveFocus();
        } else {
          if (e.code === "ArrowUp" || e.code === "Equal" || e.code === "NumpadAdd") stepBet(1);
          else if (e.code === "ArrowDown" || e.code === "Minus" || e.code === "NumpadSubtract") stepBet(-1);
          else if (e.repeat || !dispatchKey(e.code)) return;
          e.preventDefault();
          return;
        }
      }
      const dir = MOVE_KEYS[e.code];
      if (dir) {
        s.keys[dir] = true;
        if (e.code.startsWith("Arrow")) e.preventDefault();
        return;
      }
      if (e.code === "ShiftLeft" || e.code === "ShiftRight") {
        s.keys.sprint = true;
        return;
      }
      if (e.code === "KeyE" && !e.repeat) {
        const near = getWalkState().near;
        if (near) onInteractRef.current(near);
      }
      if (e.code === "KeyF" && !e.repeat) toggleThirdPerson();
      if (e.code === "KeyC" && !e.repeat && doc.pointerLockElement) {
        // Gives the cursor back without leaving fullscreen (Esc would exit both). Click the view to resume.
        doc.exitPointerLock();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const dir = MOVE_KEYS[e.code];
      if (dir) s.keys[dir] = false;
      else if (e.code === "ShiftLeft" || e.code === "ShiftRight") s.keys.sprint = false;
    };

    const look = (dxPix: number, dyPix: number, speed: number) => {
      if (getFocus()) return;
      s.yaw -= dxPix * speed;
      s.pitch = clampPitch(s.pitch - dyPix * speed);
    };

    // Pointer lock look.
    const onMouseMove = (e: MouseEvent) => {
      if (doc.pointerLockElement !== canvas) return;
      // Some browsers emit one giant bogus delta when lock engages; ignore spikes.
      if (Math.abs(e.movementX) > 300 || Math.abs(e.movementY) > 300) return;
      look(e.movementX, e.movementY, LOOK_SPEED);
    };
    const onLockChange = () => {
      const locked = doc.pointerLockElement === canvas;
      s.locked = locked;
      patchWalkState({ engaged: locked || s.dragging }, true);
      if (!locked) clearKeys(); // released with a key held: do not keep walking
    };
    const onLockError = () => {
      // Denied or unsupported: click-drag look keeps working, so just mark engaged.
      s.locked = false;
      patchWalkState({ engaged: true }, true);
    };

    // Click-drag look (fallback, and the touch path).
    let dragId = -1;
    let lastX = 0;
    let lastY = 0;
    let travelled = 0;
    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      if (getFocus()) return; // seated: clicks belong to the game (3D objects, bar)
      if (s.locked) {
        const near = getWalkState().near;
        if (near) onInteractRef.current(near);
        return;
      }
      if (dragId !== -1) return;
      dragId = e.pointerId;
      lastX = e.clientX;
      lastY = e.clientY;
      travelled = 0;
      s.dragging = true;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        /* synthetic pointers can't be captured */
      }
      patchWalkState({ engaged: true }, true);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerId !== dragId || s.locked) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      travelled += Math.abs(dx) + Math.abs(dy);
      look(dx, dy, DRAG_LOOK_SPEED);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerId !== dragId) return;
      dragId = -1;
      s.dragging = false;
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch {
        /* not captured */
      }
      // A plain click (not a drag) on a mouse tries to capture the pointer.
      if (e.type === "pointerup" && e.pointerType === "mouse" && travelled < 6 && !s.locked) {
        try {
          const p = canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
          p?.catch?.(() => onLockError());
        } catch {
          onLockError();
        }
      }
    };

    const onBlur = () => clearKeys();

    win.addEventListener("keydown", onKeyDown);
    win.addEventListener("keyup", onKeyUp);
    win.addEventListener("blur", onBlur);
    doc.addEventListener("mousemove", onMouseMove);
    doc.addEventListener("pointerlockchange", onLockChange);
    doc.addEventListener("pointerlockerror", onLockError);
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerUp);
    const prevTouchAction = canvas.style.touchAction;
    canvas.style.touchAction = "none";

    return () => {
      win.removeEventListener("keydown", onKeyDown);
      win.removeEventListener("keyup", onKeyUp);
      win.removeEventListener("blur", onBlur);
      doc.removeEventListener("mousemove", onMouseMove);
      doc.removeEventListener("pointerlockchange", onLockChange);
      doc.removeEventListener("pointerlockerror", onLockError);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      mq?.removeEventListener?.("change", onMq);
      canvas.style.touchAction = prevTouchAction;
      if (doc.pointerLockElement === canvas) doc.exitPointerLock();
      s.locked = false;
      s.dragging = false;
      clearKeys();
    };
  }, [getThree]);

  // Debug hook for the critics.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!new URLSearchParams(window.location.search).has("debug")) return;
    const s = sim.current;
    const hook: NonNullable<Window["__casino"]> = {
      snapFocus() {
        s.focusMix = 1;
      },
      teleport(x, z, yawDeg, pitchDeg) {
        const p = nearestValidPosition(x, z);
        s.x = p.x;
        s.z = p.z;
        s.vx = 0;
        s.vz = 0;
        s.yaw = (yawDeg * Math.PI) / 180;
        s.pitch = clampPitch((pitchDeg * Math.PI) / 180);
        s.room = roomAt(s.x, s.z);
        s.near = nearestStation(s.x, s.z);
        s.wx = s.x;
        s.wz = s.z;
        s.wyaw = s.yaw;
        s.wpitch = s.pitch;
        patchWalkState({ x: s.x, z: s.z, yaw: s.yaw, pitch: s.pitch, room: s.room as never, near: s.near }, true);
      },
      getState() {
        const w = getWalkState();
        const deg = (r: number) => ((((r * 180) / Math.PI) % 360) + 360) % 360;
        return {
          x: w.x,
          z: w.z,
          yaw: deg(w.yaw),
          pitch: (w.pitch * 180) / Math.PI,
          room: w.room,
          near: w.near,
          fps: w.fps,
        };
      },
    };
    window.__casino = hook;
    return () => {
      if (window.__casino === hook) delete window.__casino;
    };
  }, []);

  useFrame((three, rawDelta) => {
    const s = sim.current;
    const dt = Math.min(rawDelta, MAX_DELTA);
    if (dt <= 0) return;
    const w = getWalkState();

    // Adopt outside writes to the pose (reset, HUD teleport) without fighting our own.
    if (w.x !== s.wx || w.z !== s.wz) {
      s.x = w.x;
      s.z = w.z;
      s.vx = 0;
      s.vz = 0;
    }
    if (w.yaw !== s.wyaw) s.yaw = w.yaw;
    if (w.pitch !== s.wpitch) s.pitch = w.pitch;

    // Input vector in player space: x strafe right, y forward.
    const k = s.keys;
    // Touch joystick steps away from an in-world game; while framed on a machine the player stands still.
    if (getFocus() && (Math.abs(w.touchMove.x) > 0.2 || Math.abs(w.touchMove.y) > 0.2)) leaveFocus();
    const focusSlug = getFocus();
    const fx = getDrunkFx();
    const drunk = fx.e;
    const heavy = fx.heavy;
    const tNow = three.clock.elapsedTime;
    // Buzzed: you weave while walking (three overlapping sways), and once you're wasted you get shoved sideways by
    // a sudden lurch every few seconds.
    let stagger = 0;
    if (!focusSlug && drunk > 0.03) {
      stagger = (Math.sin(tNow * 1.4) * 0.55 + Math.sin(tNow * 0.53 + 1.7) * 0.35 + Math.sin(tNow * 3.1) * 0.12) * drunk;
      const burst = Math.sin(tNow * 0.61) * Math.sin(tNow * 1.13 + 1.2);
      if (burst > 0.78) stagger += Math.sign(Math.sin(tNow * 0.29 + 0.6)) * ((burst - 0.78) / 0.22) * 1.4 * heavy;
    }
    let ix = focusSlug ? 0 : (k.r ? 1 : 0) - (k.l ? 1 : 0) + w.touchMove.x;
    let iy = focusSlug ? 0 : (k.f ? 1 : 0) - (k.b ? 1 : 0) + w.touchMove.y;
    if (stagger !== 0 && (ix !== 0 || iy !== 0)) ix += stagger;
    const mag = Math.hypot(ix, iy);
    if (mag > 1) {
      ix /= mag;
      iy /= mag;
    }
    const inputMag = Math.min(1, mag);

    // Player space to world space. Forward is (sin yaw, cos yaw), right is (-cos yaw, sin yaw).
    const sinY = Math.sin(s.yaw);
    const cosY = Math.cos(s.yaw);
    // Drunk legs are slower, and the heading slowly wanders while you walk.
    const speed = (k.sprint && inputMag > 0 ? SPRINT_SPEED : WALK_SPEED) * (1 - 0.3 * drunk);
    if (drunk > 0.1 && inputMag > 0 && !focusSlug) {
      s.yaw += (Math.sin(tNow * 0.7 + 0.4) * 0.2 * drunk + Math.sin(tNow * 1.9) * 0.3 * heavy) * dt;
    }
    const tvx = (sinY * iy - cosY * ix) * speed;
    const tvz = (cosY * iy + sinY * ix) * speed;

    // Frame-rate independent exponential approach to the target velocity.
    const rate = inputMag > 0 ? ACCEL_RATE : FRICTION_RATE;
    const a = 1 - Math.exp(-rate * dt);
    s.vx += (tvx - s.vx) * a;
    s.vz += (tvz - s.vz) * a;
    if (inputMag === 0 && Math.abs(s.vx) + Math.abs(s.vz) < 0.01) {
      s.vx = 0;
      s.vz = 0;
    }

    // Move with collision; strip the velocity driving into whatever we touched so we slide.
    const dx = s.vx * dt;
    const dz = s.vz * dt;
    if (dx !== 0 || dz !== 0) {
      const r = moveCircle(s.x, s.z, dx, dz);
      s.x = r.x;
      s.z = r.z;
      if (r.hit) {
        const vn = s.vx * r.nx + s.vz * r.nz;
        if (vn < 0) {
          s.vx -= vn * r.nx;
          s.vz -= vn * r.nz;
        }
      }
    }

    // Head bob, driven by speed actually achieved, faded in and out.
    const planar = Math.hypot(s.vx, s.vz);
    const target = s.reducedMotion ? 0 : Math.min(1, planar / WALK_SPEED);
    s.bobAmp += (target - s.bobAmp) * (1 - Math.exp(-8 * dt));
    s.bobPhase += planar * BOB_STRIDE * dt;
    const bob = Math.sin(s.bobPhase) * BOB_AMPLITUDE * s.bobAmp;

    const cam = three.camera;
    cam.position.set(s.x, EYE_HEIGHT + bob, s.z);
    cam.rotation.set(s.pitch, s.yaw + Math.PI, 0);

    // Third person: orbit behind the head along the view direction, pulled in so it never ends up inside a wall.
    const wantThird = getWalkState().third && !focusSlug;
    s.thirdMix += ((wantThird ? 1 : 0) - s.thirdMix) * (1 - Math.exp(-9 * dt));
    if (s.thirdMix < 0.001) s.thirdMix = 0;
    if (s.thirdMix > 0) {
      const cp = Math.cos(s.pitch);
      const lx = Math.sin(s.yaw) * cp;
      const ly = Math.sin(s.pitch);
      const lz = Math.cos(s.yaw) * cp;
      let dist = THIRD_DISTANCE;
      while (dist > 0.4 && !isValidPosition(s.x - lx * dist, s.z - lz * dist, 0.25)) dist -= 0.25;
      const e = s.thirdMix * s.thirdMix * (3 - 2 * s.thirdMix);
      const ty = Math.max(0.35, THIRD_HEAD - ly * dist);
      cam.position.set(
        s.x - lx * dist * e,
        EYE_HEIGHT + bob + (ty - EYE_HEIGHT - bob) * e,
        s.z - lz * dist * e,
      );
    }

    // Glide into (or back out of) the framed shot of an in-world game. The mix is a damped
    // approach, so it is frame-rate independent; the player's own pose is never modified.
    const fg = focusSlug ? GAME_MODULES[focusSlug]?.camera : undefined;
    const st = focusSlug ? stationBySlug(focusSlug) : undefined;
    if (fg && st) s.lastFocus = { x: st.position[0], z: st.position[1], yaw: st.yaw, eye: fg.eye, target: fg.target };
    s.focusMix += ((fg && st ? 1 : 0) - s.focusMix) * (1 - Math.exp(-FOCUS_RATE * dt));
    if (s.focusMix < 0.001) s.focusMix = 0;
    if (s.focusMix > 0 && s.lastFocus) {
      const ref = s.lastFocus;
      const sin = Math.sin(ref.yaw);
      const cos = Math.cos(ref.yaw);
      // station local (x, z) to world: rotate about y by the station yaw
      const toWorld = (v: [number, number, number], out: Vector3) =>
        out.set(ref.x + v[0] * cos + v[2] * sin, v[1], ref.z - v[0] * sin + v[2] * cos);
      toWorld(ref.eye, _eye);
      toWorld(ref.target, _tgt);
      _m.lookAt(_eye, _tgt, _up);
      _qFocus.setFromRotationMatrix(_m);
      _euler.set(s.pitch, s.yaw + Math.PI, 0);
      _qPlayer.setFromEuler(_euler);
      const e = s.focusMix * s.focusMix * (3 - 2 * s.focusMix); // smoothstep
      cam.position.lerp(_eye, e);
      cam.quaternion.copy(_qPlayer).slerp(_qFocus, e);
    }

    // Buzzed: the view rolls, nods and breathes in and out. Wasted: your head sags and the roll gets wild.
    if (drunk > 0.02) {
      const mo = fx.motion;
      const roll = (Math.sin(tNow * 0.9) * 0.12 + Math.sin(tNow * 2.3) * 0.04 + Math.sin(tNow * 0.37) * 0.05) * drunk + Math.sin(tNow * 1.3) * 0.08 * heavy;
      cam.rotateZ(roll * mo);
      const nod = Math.sin(tNow * 1.1 + 0.5) * 0.035 * drunk - heavy * 0.1 * (0.5 + 0.5 * Math.sin(tNow * 0.5));
      cam.rotateX(nod * mo);
    }
    if ((cam as PerspectiveCamera).isPerspectiveCamera) {
      const pc = cam as PerspectiveCamera;
      const wantFov = BASE_FOV + (Math.sin(tNow * 0.8) * 4 * drunk + Math.sin(tNow * 0.31) * 5 * heavy) * fx.motion;
      if (Math.abs(pc.fov - wantFov) > 0.01) {
        pc.fov = wantFov;
        pc.updateProjectionMatrix();
      }
    }

    // Publish.
    const room = roomAt(s.x, s.z);
    const near = nearestStation(s.x, s.z);
    const changed = room !== s.room || near !== s.near;
    s.room = room;
    s.near = near;
    if (rawDelta > 0) s.fps += (Math.min(240, 1 / rawDelta) - s.fps) * 0.05;
    s.wx = s.x;
    s.wz = s.z;
    s.wyaw = s.yaw;
    s.wpitch = s.pitch;
    patchWalkState({ x: s.x, z: s.z, yaw: s.yaw, pitch: s.pitch, room, near, fps: Math.round(s.fps) }, changed);
  });

  return null;
}
