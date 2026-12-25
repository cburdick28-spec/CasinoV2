"use client";

import { useEffect, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { DEFAULT_AVATAR, sanitizeAvatar, type AvatarConfig } from "@/lib/avatar";
import { getWalkState } from "../state";
import { getFocus } from "../inworld";
import Chair from "./Chair";
import Avatar3D from "./Avatar3D";
import SpeechBubble from "./SpeechBubble";
import { useMyBubble } from "./chat";

/** Fired by the avatar editor after a successful save so the 3D body updates without a reload. */
export const AVATAR_SAVED_EVENT = "casino-avatar-saved";

/** Your own body, drawn only in third-person view (the first-person camera sits inside it). */
export default function LocalAvatar() {
  const g = useRef<THREE.Group>(null);
  const [config, setConfig] = useState<AvatarConfig>(DEFAULT_AVATAR);
  const [walk, setWalk] = useState(0);
  const bubble = useMyBubble();
  const [seated, setSeated] = useState(false);
  const last = useRef({ x: NaN, z: NaN, walk: 0 });

  useEffect(() => {
    let live = true;
    fetch("/api/avatar")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => live && d?.avatar && setConfig(sanitizeAvatar(d.avatar)))
      .catch(() => {});
    const onSaved = (e: Event) => setConfig(sanitizeAvatar((e as CustomEvent).detail));
    window.addEventListener(AVATAR_SAVED_EVENT, onSaved);
    return () => {
      live = false;
      window.removeEventListener(AVATAR_SAVED_EVENT, onSaved);
    };
  }, []);

  useFrame((_, dt) => {
    const grp = g.current;
    if (!grp) return;
    const w = getWalkState();
    grp.visible = w.third;
    if (!w.third) return;
    const sitting = !!getFocus();
    if (sitting !== seated) setSeated(sitting);
    grp.position.set(w.x, 0, w.z);
    // the body turns toward where you look; the avatar faces +z at yaw 0
    grp.rotation.y = w.yaw;
    const l = last.current;
    const speed = Number.isFinite(l.x) && dt > 0 ? Math.hypot(w.x - l.x, w.z - l.z) / dt : 0;
    l.x = w.x;
    l.z = w.z;
    l.walk += ((speed > 0.3 ? 1 : 0) - l.walk) * (1 - Math.exp(-10 * dt));
    const moving = l.walk > 0.5 ? 1 : 0;
    if (moving !== walk) setWalk(moving);
  });

  return (
    <group ref={g} visible={false}>
      <Avatar3D config={config} walk={seated ? 0 : walk} seated={seated} />
      {seated && <Chair />}
      {bubble && <SpeechBubble key={bubble.at} text={bubble.text} at={bubble.at} y={2.05} />}
    </group>
  );
}
