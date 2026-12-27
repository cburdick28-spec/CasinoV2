"use client";

import { CardHand3D, ChipStack3D, FeltTable3D } from "./Card3D";
import type { Card } from "@/lib/types";

/**
 * 3D Texas Hold'em table (the /games/poker page): dealer's hole cards sit at the back (face-down until showdown), the
 * five community cards run across the middle, and the player's hole cards are at the front, closest to the camera.
 * Cards stand on the felt, leaning back a little. (The walkable casino deals its own flat cards in walk/games/poker.tsx.)
 */
export default function PokerScene3D({
  playerCards,
  dealerCards,
  community,
}: {
  playerCards: Card[];
  dealerCards: (Card | null)[];
  community: Card[];
}) {
  return (
    <>
      <FeltTable3D color="#1b3a5c" radius={2.7} rail="#4a2f8f" />

      <CardHand3D cards={dealerCards} center={[0, 0, -1.6]} spacing={0.7} />
      {community.length > 0 && <CardHand3D cards={community} center={[0, 0, 0]} spacing={0.7} />}
      <CardHand3D cards={playerCards} center={[0, 0, 1.6]} spacing={0.7} />

      <ChipStack3D position={[-2.1, 0, 0.2]} color="#b45309" count={3} />
      <ChipStack3D position={[2.1, 0, 0.2]} color="#15803d" count={3} />
    </>
  );
}
