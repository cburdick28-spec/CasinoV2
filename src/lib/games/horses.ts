export const HORSES = [
  { name: "Thunder Bolt", emoji: "\u{1F40E}", odds: 2.0, speedRange: [8, 14] as [number, number] },
  { name: "Lucky Star", emoji: "\u{1F984}", odds: 3.5, speedRange: [6, 15] as [number, number] },
  { name: "Dark Shadow", emoji: "\u{1F434}", odds: 5.0, speedRange: [5, 16] as [number, number] },
  { name: "Golden Arrow", emoji: "\u{1F3C5}", odds: 4.0, speedRange: [6, 14] as [number, number] },
  { name: "Silver Wind", emoji: "\u{1F4A8}", odds: 2.5, speedRange: [7, 13] as [number, number] },
  { name: "Iron Hooves", emoji: "⚡", odds: 6.0, speedRange: [4, 17] as [number, number] },
];

export const TRACK_LENGTH = 30;

/** Runs one race. `steps` is every other tick of every horse's position (what the track animates). */
export function runRace(randInt: (min: number, max: number) => number) {
  const positions = new Array(HORSES.length).fill(0);
  const finished = new Array(HORSES.length).fill(false);
  const finishOrder: number[] = [];
  const steps: number[][] = [];
  while (finishOrder.length < HORSES.length) {
    HORSES.forEach((horse, i) => {
      if (!finished[i]) {
        const move = randInt(horse.speedRange[0], horse.speedRange[1]) / 10;
        positions[i] = Math.min(positions[i] + move, TRACK_LENGTH);
        if (positions[i] >= TRACK_LENGTH) {
          finished[i] = true;
          finishOrder.push(i);
        }
      }
    });
    steps.push([...positions]);
    if (steps.length > 500) break;
  }
  return { steps: steps.filter((_, i) => i % 2 === 0), finishOrder, winnerIdx: finishOrder[0] as number };
}
