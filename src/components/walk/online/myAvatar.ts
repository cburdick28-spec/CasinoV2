"use client";

import { useEffect, useSyncExternalStore } from "react";
import { DEFAULT_AVATAR, sanitizeAvatar, type AvatarConfig } from "@/lib/avatar";

/** Fired by the avatar shop after a successful save so every 3D copy of your avatar updates without a reload. */
export const AVATAR_SAVED_EVENT = "casino-avatar-saved";

// One shared copy of your outfit for the whole 3D tree (your body in third person, the mannequins in each studio).
let current: AvatarConfig = DEFAULT_AVATAR;
let started = false;
const subs = new Set<() => void>();
const set = (a: AvatarConfig) => {
  current = a;
  subs.forEach((s) => s());
};

function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  fetch("/api/avatar")
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => d?.avatar && set(sanitizeAvatar(d.avatar)))
    .catch(() => {});
  window.addEventListener(AVATAR_SAVED_EVENT, (e) => set(sanitizeAvatar((e as CustomEvent).detail)));
}

export function useMyAvatar(): AvatarConfig {
  useEffect(start, []);
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => {
        subs.delete(cb);
      };
    },
    () => current,
    () => DEFAULT_AVATAR
  );
}
