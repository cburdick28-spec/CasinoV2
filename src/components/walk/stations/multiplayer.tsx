"use client";

import { Suspense } from "react";
import { Text } from "@react-three/drei";
import { useSeated } from "../games/bridge";
import { SPACES, type Space } from "@/lib/games/tripoleyTable";
import { C, KitMeshes, bigCard, bigCardBack, chipStack, flatCard, flatRing, kitCache, lighten, pip, type Kit } from "./kit";
import { FONT_URL, Halo, Spin } from "./common";
import { tableOval } from "./tables";

/**
 * The Tripoley table: a big oval with the nine-space Tripoley mat painted on the felt (the eight ring spaces and the Pot in
 * the middle), five places on the player side, a lane for the played cards (Michigan) along the back and a spot for the
 * spare hand. `Tripoley()` is the station model; the layout constants below are shared with games/TripoleyStage.tsx, which
 * lays the live chips and cards on exactly these spots (station-local metres, the player side is +z).
 */

/** Top of the wooden slab's felt (tableOval's felt disc top is Y + 0.002). */
export const Y = 0.875;
export const TABLE = { rx: 1.6, rz: 1.35 };
export const FELT_TOP = Y + 0.002;
/** Painted ring spaces sit 2 mm above the felt, the pot disc 2 mm above those. */
export const CELL_TOP = Y + 0.004;
export const POT_TOP = Y + 0.006;

/** The mat: eight ring spaces around a pot circle. */
export const MAT = { x: 0, z: 0, rIn: 0.19, rOut: 0.5 };
export const RING_ORDER: Space[] = ["A", "K", "Q", "J", "T", "KQ", "S", "kitty"];
export const SPACE_COLOR: Record<Space, string> = {
  A: "#82162a",
  K: "#1b4085",
  Q: "#502c97",
  J: "#9c5513",
  T: "#0e6459",
  KQ: "#902c68",
  S: "#80600f",
  kitty: "#47290f",
  pot: "#120a19",
};

const DEG = Math.PI / 180;
/** Screen-angle of a ring space's middle, clockwise from the far side of the table as the players see it. */
const alphaOf = (s: Space) => (22.5 + 45 * RING_ORDER.indexOf(s)) * DEG;

/** A point on a space's middle line, `r` metres from the mat's centre (the chip stack sits at r = 0.27, the heart at 0.37 and the printed label at 0.45). */
export function spacePos(s: Space, r = 0.27): { x: number; z: number } {
  if (s === "pot") return { x: MAT.x, z: MAT.z };
  const a = alphaOf(s);
  return { x: MAT.x + Math.sin(a) * r, z: MAT.z - Math.cos(a) * r };
}

/** Where the played cards go in Michigan: one lane per suit, ranks 2..A left to right, spades farthest from the players. */
export const PLAYED = {
  x0: -0.528,
  step: 0.088,
  scale: 0.13,
  rows: { S: -1.0, H: -0.882, D: -0.764, C: -0.646 } as Record<string, number>,
  /** Lane height: above the lane paint (Y + 0.004) so cards and their shadows never sink into it. */
  y: Y + 0.006,
};
export const SPARE = { x: -0.95, z: -0.3 };

const FELT = "#0c4a3c";
const GOLD = C.gold;
const LANE = "#083a2f";
const SUITS_ROWS: { suit: "s" | "h" | "d" | "c"; row: "S" | "H" | "D" | "C"; color: string }[] = [
  { suit: "s", row: "S", color: "#e8dfc9" },
  { suit: "h", row: "H", color: "#ff7b8d" },
  { suit: "d", row: "D", color: "#ff7b8d" },
  { suit: "c", row: "C", color: "#e8dfc9" },
];

/* ------------------------------ the table ------------------------------ */

function mat(k: Kit) {
  const P = Math.PI;
  // ring spaces: painted sectors, 3 degrees apart
  RING_ORDER.forEach((sp) => {
    const a = alphaOf(sp);
    k.wedge(MAT.rOut, 0.004, P - a - P / 8 + 0.025, P / 4 - 0.05, SPACE_COLOR[sp], [MAT.x, Y + 0.002, MAT.z], { seg: 10 });
  });
  // gold borders: outer ring, inner ring and a line between neighbours
  flatRing(k, MAT.x, Y + 0.0046, MAT.z, MAT.rOut, GOLD, 0.006);
  RING_ORDER.forEach((_, i) => {
    const b = i * 45 * DEG; // boundary between the space before and after
    const len = MAT.rOut - MAT.rIn;
    const mid = (MAT.rOut + MAT.rIn) / 2;
    k.box(0.006, 0.0025, len, GOLD, [MAT.x + Math.sin(b) * mid, Y + 0.0046, MAT.z - Math.cos(b) * mid], { rot: [0, P - b, 0] });
  });
  // the pot
  k.cyl(MAT.rIn, MAT.rIn, 0.004, SPACE_COLOR.pot, [MAT.x, Y + 0.004, MAT.z], { seg: 44 });
  flatRing(k, MAT.x, Y + 0.0066, MAT.z, MAT.rIn, GOLD, 0.006);
  flatRing(k, MAT.x, Y + 0.0066, MAT.z, MAT.rIn * 0.62, lighten(GOLD, 0.2), 0.003);
  // hearts on the five heart spaces and the king-queen space
  for (const sp of ["A", "K", "Q", "J", "T", "KQ"] as Space[]) {
    const p = spacePos(sp, 0.37);
    k.at([p.x, Y + 0.0075, p.z], [-P / 2, 0, 0], null, () => pip(k, "h", 0.048, "#ffc7cf"));
  }
  // 8-9-10: one of each of the four suit pips (the run can be in any suit)
  {
    const p = spacePos("S", 0.37);
    (["s", "h", "d", "c"] as const).forEach((s, i) => {
      k.at([p.x + (i - 1.5) * 0.05, Y + 0.0075, p.z], [-P / 2, 0, 0], null, () => pip(k, s, 0.034, s === "h" || s === "d" ? "#ffc7cf" : "#f4ecd8"));
    });
  }
}

const tripoleyTable = (seated = false) =>
  kitCache(seated ? "tripoley-table-seated" : "tripoley-table", (k) => {
    tableOval(k, TABLE.rx, TABLE.rz, FELT, "#8f1f3a", GOLD, "#3b1d4f", "#ff7ac0");
    mat(k);

    // lanes for the played cards (Michigan): a slightly darker strip per suit, with the suit printed at its start
    SUITS_ROWS.forEach(({ suit, row, color }) => {
      const z = PLAYED.rows[row];
      k.box(1.3, 0.002, 0.118, LANE, [-0.045, Y + 0.003, z]);
      k.at([PLAYED.x0 - 0.11, Y + 0.0062, z], [-Math.PI / 2, 0, 0], null, () => pip(k, suit, 0.05, color));
    });
    // the spare hand's spot
    k.box(0.36, 0.002, 0.12, LANE, [SPARE.x, Y + 0.003, SPARE.z]);

    // five places on the player side
    const STEP = 0.42;
    for (let i = 0; i < 5; i++) {
      const a = (i - 2) * STEP;
      flatRing(k, Math.sin(a) * 0.7, Y + 0.0035, Math.cos(a) * 0.7, 0.058, GOLD, 0.005);
      if (!seated) chipStack(k, Math.sin(a) * 0.7 + 0.012, Y, Math.cos(a) * 0.7, [C.red, C.paper, C.red, C.green, C.green].slice(0, 2 + (i % 4)));
    }

    // two brass banker's lamps at the far corners, a shoe and a discard tray on the right wing
    for (const sx of [-1, 1]) {
      const x = sx * 1.1;
      const z = -0.55;
      k.cyl(0.075, 0.09, 0.02, C.goldDeep, [x, Y + 0.01, z], { seg: 16 });
      k.cyl(0.012, 0.012, 0.3, C.gold, [x, Y + 0.17, z], { seg: 8 });
      k.cyl(0.05, 0.085, 0.09, "#1c7a57", [x, Y + 0.34, z], { seg: 16 });
      k.cyl(0.05, 0.05, 0.012, C.goldDeep, [x, Y + 0.386, z], { seg: 16 });
      k.sph(0.03, "#fff1b0", [x, Y + 0.3, z], { layer: "glow", i: 1.6, seg: 10 });
    }
    k.box(0.15, 0.1, 0.11, C.ink, [1.0, Y + 0.05, -0.2], { r: 0.02, rot: [0, 0.35, 0] });
    k.box(0.1, 0.012, 0.08, C.orange, [1.0, Y + 0.106, -0.2], { rot: [0, 0.35, 0] });
    k.box(0.2, 0.02, 0.15, "#2a1a2e", [1.0, Y + 0.012, 0.15], { r: 0.012, rot: [0, -0.2, 0] });

    if (!seated) {
      // decorative chips on every space, and a few spread cards (the Stage draws the real ones when somebody sits)
      const tier: Record<Space, string[]> = {
        A: [C.red, C.red, C.paper, C.red],
        K: [C.blue, C.blue, C.paper],
        Q: [C.violet, C.violet, C.paper, C.violet, C.violet],
        J: [C.orange, C.paper],
        T: [C.teal, C.teal, C.teal],
        KQ: [C.pink, C.pink, C.paper, C.pink, C.pink, C.paper],
        S: [C.gold, C.gold, C.gold, C.paper, C.gold],
        kitty: [C.wood, C.paper, C.wood],
        pot: [C.red, C.gold, C.green, C.blue, C.violet, C.red, C.gold],
      };
      for (const sp of SPACES) {
        const p = spacePos(sp);
        chipStack(k, p.x, CELL_TOP - 0.002, p.z, tier[sp]);
      }
      flatCard(k, -1.0, Y + 0.002, 0.12, 0.3, "h", C.crimson, 1.25);
      flatCard(k, -0.93, Y + 0.0035, 0.1, 0.45, "s", C.crimson, 1.25);
      flatCard(k, -0.86, Y + 0.005, 0.12, 0.6, "back", C.navy, 1.25);
    }
  });

/** A gold and crimson "boodle chip" with a heart on both faces (about 1 m across, standing on its edge). */
const bigChip = () =>
  kitCache("tripoley-chip", (k) => {
    const R = 0.5;
    k.at([0, 0, 0], [Math.PI / 2, 0, 0], null, () => {
      k.cyl(R, R, 0.11, C.crimson, [0, 0, 0], { seg: 40 });
      k.cyl(R * 0.87, R * 0.87, 0.118, C.paper, [0, 0, 0], { seg: 40 });
      k.cyl(R * 0.74, R * 0.74, 0.125, C.crimson, [0, 0, 0], { seg: 40 });
      k.cyl(R * 0.56, R * 0.56, 0.13, lighten(C.crimson, 0.3), [0, 0, 0], { seg: 40 });
    });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      k.box(0.11, 0.13, 0.118, C.paper, [Math.cos(a) * R * 0.94, Math.sin(a) * R * 0.94, 0], { rot: [0, 0, a], r: 0.015 });
    }
    k.tor(R, 0.035, C.gold, [0, 0, 0.055], { seg: 44, layer: "glow", i: 1.4 });
    k.tor(R, 0.035, C.gold, [0, 0, -0.055], { seg: 44, layer: "glow", i: 1.4 });
    for (const sz of [1, -1]) {
      k.at([0, 0, 0.068 * sz], sz < 0 ? [0, Math.PI, 0] : null, null, () => pip(k, "h", 0.36, C.paper));
    }
  });

/** Three big hearts cards that circle the chip: the Ace, King and Queen of hearts are the Tripoley pay cards. */
const orbitCards = () =>
  kitCache("tripoley-orbit", (k) => {
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      k.at([Math.sin(a) * 0.95, 0, Math.cos(a) * 0.95], [0, a, 0.08 * (i - 1)], null, () => {
        bigCard(k, 0.34, 0.48, "h");
        bigCardBack(k, 0.34, 0.48, i === 1 ? C.navy : C.plum);
      });
    }
  });

/* ------------------------------ printed labels ------------------------------ */

interface Label {
  t: string;
  x: number;
  z: number;
  size: number;
  color?: string;
}

const LABELS: Label[] = (() => {
  const out: Label[] = [];
  const txt: Partial<Record<Space, string>> = { A: "A", K: "K", Q: "Q", J: "J", T: "10", KQ: "K  Q", S: "8-9-10", kitty: "KITTY" };
  for (const sp of RING_ORDER) {
    const p = spacePos(sp, 0.45);
    out.push({ t: txt[sp]!, x: p.x, z: p.z, size: sp === "kitty" || sp === "S" ? 0.05 : 0.075, color: sp === "kitty" ? "#f3dcae" : "#fff2d8" });
  }
  out.push({ t: "POT", x: MAT.x, z: MAT.z + 0.14, size: 0.04, color: GOLD });
  out.push({ t: "SPARE", x: SPARE.x, z: SPARE.z + 0.105, size: 0.028, color: "#9fd6c6" });
  return out;
})();

/** Flat lettering on the mat; reads from the player side, 8 mm above the felt and never writes depth. */
function MatLabels() {
  return (
    <Suspense fallback={null}>
      {LABELS.map((l) => (
        <Text
          key={`${l.t}${l.x.toFixed(2)}`}
          font={FONT_URL}
          fontSize={l.size}
          color={l.color ?? "#fff2d8"}
          anchorX="center"
          anchorY="middle"
          letterSpacing={0.05}
          fillOpacity={0.97}
          outlineWidth={l.size * 0.07}
          outlineColor="#1b0a12"
          position={[l.x, Y + 0.0085, l.z]}
          rotation={[-Math.PI / 2, 0, 0]}
          material-depthWrite={false}
        >
          {l.t}
        </Text>
      ))}
    </Suspense>
  );
}

/* ------------------------------ station model ------------------------------ */

export function Tripoley() {
  const seated = useSeated("tripoley"); // the Stage draws the real chips and cards; the floating showpiece would block the view
  return (
    <>
      <KitMeshes built={tripoleyTable(seated)} />
      <MatLabels />
      {!seated && (
        <>
          <Spin axis="y" speed={0.7} position={[0, Y + 1.05, MAT.z - 0.1]}>
            <KitMeshes built={bigChip()} />
          </Spin>
          <Spin axis="y" speed={-0.45} position={[0, Y + 1.05, MAT.z - 0.1]}>
            <KitMeshes built={orbitCards()} />
          </Spin>
          <Halo position={[0, Y + 1.05, MAT.z - 0.1]} size={2.6} color="#ff5d8a" opacity={0.35} />
        </>
      )}
    </>
  );
}
