"use client";

import { Card3D, FeltTable3D } from "./Card3D";
import type { Card } from "@/lib/types";

/**
 * Two steel batons laid crosswise on the felt: the "war" marker. They rest on y = 0.
 */
function CrossedBatons({ length = 1.1, thickness = 0.07 }: { length?: number; thickness?: number }) {
  return (
    <group>
      {[Math.PI / 4, -Math.PI / 4].map((a, i) => (
        <group key={i} rotation={[0, a, 0]} position={[0, thickness / 2 + i * thickness * 0.9, 0]}>
          <mesh>
            <boxGeometry args={[length, thickness, thickness]} />
            <meshStandardMaterial color="#cfd3da" metalness={0.8} roughness={0.25} />
          </mesh>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[(s * (length - thickness * 1.4)) / 2, 0, 0]}>
              <boxGeometry args={[thickness * 1.5, thickness * 1.25, thickness * 1.25]} />
              <meshStandardMaterial color="#d9a521" metalness={0.7} roughness={0.3} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}

/**
 * 3D Casino War table (the /games/war page): player's card stands on the near (camera) side, the dealer's card on the
 * far side, facing off across the felt. While a tie is pending or a war round is being fought, a pair of crossed batons
 * lies in the middle and the fresh war cards are dealt beside the tied ones, which stay visible.
 * (The walkable casino deals its own flat cards in walk/games/war.tsx.)
 */
export default function WarScene3D({
  playerCard,
  dealerCard,
  warPlayerCard,
  warDealerCard,
  tied,
}: {
  playerCard: Card | null;
  dealerCard: Card | null;
  warPlayerCard?: Card | null;
  warDealerCard?: Card | null;
  tied: boolean;
}) {
  const atWar = Boolean(warPlayerCard || warDealerCard);

  return (
    <>
      <FeltTable3D color="#7a1020" radius={2.4} rail="#8a3a14" />

      {(tied || atWar) && <CrossedBatons />}

      {/* Original (possibly tied) cards */}
      <Card3D card={playerCard} position={[-0.9, 0, 1.0]} delay={0} />
      <Card3D card={dealerCard} position={[0.9, 0, -1.0]} delay={0.1} />

      {/* War round cards, dealt further out along the same diagonal so both pairs stay visible */}
      {warPlayerCard && <Card3D card={warPlayerCard} position={[-0.9, 0, 1.9]} delay={0.2} />}
      {warDealerCard && <Card3D card={warDealerCard} position={[0.9, 0, -0.1]} delay={0.3} />}
    </>
  );
}
