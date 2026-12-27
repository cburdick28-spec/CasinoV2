"use client";

import { Card3D, FeltTable3D } from "./Card3D";
import type { Card } from "@/lib/types";

const SPACING = 0.72;

/**
 * 3D video poker row (the /games/videopoker page): 5 cards standing in a row. A card the player has marked "held" is
 * lifted off the felt and gets a glowing gold plate under it, so held vs. not-held reads clearly in 3D in addition to
 * the DOM "HELD" label / outline already shown under each card. (The walkable casino draws the cards on the cabinet
 * screen in walk/games/videopoker.tsx.)
 */
export default function VideoPokerScene3D({
  hand,
  holds,
  onToggle,
}: {
  hand: (Card | null)[];
  holds: boolean[];
  /** Makes each card clickable (hold toggle). */
  onToggle?: (index: number) => void;
}) {
  const cards = hand.length ? hand : Array(5).fill(null);

  return (
    <>
      <FeltTable3D color="#0b3d2e" radius={2.4} rail="#1a2a4a" />
      {cards.map((c, i) => {
        const x = (i - (cards.length - 1) / 2) * SPACING;
        const held = Boolean(holds[i]);
        return (
          <group
            key={`${i}-${c ? c.rank + c.suit : "x"}`}
            onClick={
              onToggle
                ? (e) => {
                    e.stopPropagation();
                    onToggle(i);
                  }
                : undefined
            }
            onPointerOver={onToggle ? () => void (document.body.style.cursor = "pointer") : undefined}
            onPointerOut={onToggle ? () => void (document.body.style.cursor = "auto") : undefined}
          >
            {held && (
              <mesh position={[x, 0.006, 0.38]} rotation={[-Math.PI / 2, 0, 0]}>
                <planeGeometry args={[0.78, 0.5]} />
                <meshStandardMaterial color="#ffd54a" emissive="#ffd54a" emissiveIntensity={0.7} transparent opacity={0.5} depthWrite={false} />
              </mesh>
            )}
            <Card3D card={c} position={[x, held ? 0.16 : 0, 0]} delay={i * 0.08} />
          </group>
        );
      })}
    </>
  );
}
