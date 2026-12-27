"use client";

import { CardHand3D, ChipStack3D, FeltTable3D } from "./Card3D";
import type { Card } from "@/lib/types";

/**
 * 3D blackjack table (the /games/blackjack page): dealer's hand stands at the back, player hands (one per split) are
 * fanned in a row at the front. The currently active hand is nudged slightly toward the camera. (The walkable casino
 * draws the shared table in walk/games/BlackjackStage.tsx.)
 */
export default function BlackjackScene3D({
  dealerCards,
  hands,
  activeHandIndex,
}: {
  dealerCards: (Card | null)[];
  hands: Card[][];
  activeHandIndex?: number;
}) {
  const handCount = hands.length || 1;
  // split hands share the front of the table; pull them together so a fourth hand does not hang over the rail
  const spacingX = handCount > 1 ? Math.min(1.8, 3.4 / (handCount - 1)) : 0;

  return (
    <>
      <FeltTable3D color="#14532d" radius={2.6} rail="#7d1f34" />

      {/* Dealer's hand, further back */}
      <CardHand3D cards={dealerCards} center={[0, 0, -1.5]} spacing={0.48} />

      {hands.map((cards, idx) => {
        const x = (idx - (handCount - 1) / 2) * spacingX;
        const active = activeHandIndex === idx;
        return <CardHand3D key={idx} cards={cards} center={[x, 0, active ? 1.3 : 1.1]} spacing={0.44} />;
      })}

      <ChipStack3D position={[-1.7, 0, 1.5]} color="#b91c1c" count={4} />
      <ChipStack3D position={[1.7, 0, 1.5]} color="#1d4ed8" count={4} />
    </>
  );
}
