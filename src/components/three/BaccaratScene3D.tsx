"use client";

import { CardHand3D, ChipStack3D, FeltTable3D } from "./Card3D";
import type { Card } from "@/lib/types";

/**
 * 3D Punto Banco table (the /games/baccarat page): Player hand on one side, Banker hand on the other, side by side
 * across the felt. (The walkable casino deals its own flat cards in walk/games/baccarat.tsx.)
 */
export default function BaccaratScene3D({ playerCards, bankerCards }: { playerCards: Card[]; bankerCards: Card[] }) {
  return (
    <>
      <FeltTable3D color="#5c1b3a" radius={2.6} rail="#6b4a12" />

      <CardHand3D cards={playerCards} center={[-1.4, 0, 0.2]} spacing={0.7} />
      <CardHand3D cards={bankerCards} center={[1.4, 0, 0.2]} spacing={0.7} />

      <ChipStack3D position={[-1.2, 0, 1.7]} color="#1d4ed8" count={5} />
      <ChipStack3D position={[1.2, 0, 1.7]} color="#b91c1c" count={5} />
    </>
  );
}
