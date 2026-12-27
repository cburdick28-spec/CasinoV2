"use client";

import { useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { getWalkState } from "../state";
import { getFocus } from "../inworld";
import Chair from "./Chair";
import Avatar3D, { avatarHeadTop } from "./Avatar3D";
import { backClearance } from "./AvatarParts";
import SpeechBubble from "./SpeechBubble";
import { useMyBubble } from "./chat";
import { useMyAvatar } from "./myAvatar";

export { AVATAR_SAVED_EVENT } from "./myAvatar";

/** Your own body, drawn only in third-person view (the first-person camera sits inside it). */
export default function LocalAvatar() {
  const g = useRef<THREE.Group>(null);
  const config = useMyAvatar();
  const [walk, setWalk] = useState(0);
  const bubble = useMyBubble();
  const [seated, setSeated] = useState(false);
  const last = useRef({ x: NaN, z: NaN, walk: 0 });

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
      {seated && <Chair clearance={backClearance(config.back)} />}
      {bubble && <SpeechBubble key={bubble.at} text={bubble.text} at={bubble.at} y={Math.max(seated ? 1.5 : 1.9, avatarHeadTop(config, seated) + 0.06)} />}
    </group>
  );
}
