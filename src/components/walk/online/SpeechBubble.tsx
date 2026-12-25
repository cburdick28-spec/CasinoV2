"use client";

import { useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { RoundedBox, Text } from "@react-three/drei";
import * as THREE from "three";
import { FONT_URL } from "../stations/common";
import { BUBBLE_MS } from "./chat";

/** A chat bubble floating above a head. It always faces the camera and hides itself once the message is old. */
export default function SpeechBubble({ text, at, y }: { text: string; at: number; y: number }) {
  const ref = useRef<THREE.Group>(null);
  const parentQ = useRef(new THREE.Quaternion());
  const [size, setSize] = useState({ w: 0.5, h: 0.14 });

  useFrame(({ camera }) => {
    const g = ref.current;
    if (!g?.parent) return;
    const age = Date.now() - at;
    g.visible = age >= 0 && age < BUBBLE_MS;
    if (!g.visible) return;
    // cancel the avatar's own turn so the bubble faces the camera (same trick as the name tag)
    g.parent.getWorldQuaternion(parentQ.current).invert();
    g.quaternion.copy(parentQ.current).multiply(camera.quaternion);
  });

  const padX = 0.07;
  const padY = 0.045;
  const w = size.w + padX * 2;
  const h = size.h + padY * 2;

  return (
    <group ref={ref} position={[0, y, 0]} visible={false}>
      <group position={[0, h / 2 + 0.07, 0]}>
        <RoundedBox args={[w, h, 0.012]} radius={0.04} smoothness={3}>
          <meshBasicMaterial color="#fffaf0" toneMapped={false} />
        </RoundedBox>
        <mesh position={[0, -h / 2 - 0.018, 0]} rotation={[0, 0, -Math.PI / 2]}>
          <circleGeometry args={[0.04, 3]} />
          <meshBasicMaterial color="#fffaf0" toneMapped={false} />
        </mesh>
        <Text
          position={[0, 0, 0.008]}
          font={FONT_URL}
          fontSize={0.1}
          maxWidth={1.7}
          textAlign="center"
          anchorX="center"
          anchorY="middle"
          color="#2a1a2e"
          material-toneMapped={false}
          onSync={(t: { textRenderInfo?: { blockBounds: number[] } }) => {
            const b = t.textRenderInfo?.blockBounds;
            if (!b) return;
            const nw = b[2] - b[0];
            const nh = b[3] - b[1];
            setSize((s) => (Math.abs(s.w - nw) < 0.005 && Math.abs(s.h - nh) < 0.005 ? s : { w: nw, h: nh }));
          }}
        >
          {text}
        </Text>
      </group>
    </group>
  );
}
