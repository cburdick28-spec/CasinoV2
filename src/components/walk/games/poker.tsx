"use client";

import { useEffect, useRef } from "react";
import { Billboard, Text } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import type { Mesh } from "three";
import { CardSlot3D, TableCard3D } from "@/components/three/Card3D";
import type { PSeatView, PokerView } from "@/lib/games/pokerTable";
import { FONT_URL } from "../stations/common";
import { useActionHandler, useGameController } from "./useGameController";
import { useGameView, type GameBar, type Vec3 } from "./bridge";
import { money, notSeatedBar, secsUntil, signed, useSharedTable, type SyncInfo } from "./useSharedTable";
import { seatAngle } from "./tableSeats";
import PokerPanel from "./PokerPanel";

/** The broadcast-style panel at the top of the screen: board, everyone's cards, stacks and bets. */
export const Overlay = PokerPanel;

/**
 * Texas Hold'em against the other people at the table (no dealer to beat). The rules and the chips live on the server
 * (lib/games/pokerTable.ts + /api/table/poker); this file is the player's side: the bar with their options, and the 3D
 * table with everybody's cards, chips and the board.
 */

/** Seated at the player edge of the oval table: your hole cards in front, the board in the middle. */
export const camera: { eye: Vec3; target: Vec3 } = { eye: [0, 1.55, 1.3], target: [0, 0.98, 0.15] };

type Size = "min" | "half" | "pot" | "double";
const SIZES: { id: Size; label: string; frac: number }[] = [
  { id: "min", label: "Min", frac: 0 },
  { id: "half", label: "\u00BD pot", frac: 0.5 },
  { id: "pot", label: "Pot", frac: 1 },
  { id: "double", label: "2x pot", frac: 2 },
];
const BUYINS = [100, 200, 500, 1000, 2000];

interface Ui {
  size: Size;
  buy: number;
  primed: boolean;
  announced: number;
}
interface View {
  table: PokerView | null;
}

const STAGE_LABEL = { preflop: "Pre-flop", flop: "Flop", turn: "Turn", river: "River" } as const;

/** Where a raise of this size goes to, within what the player can do. */
function raiseTo(v: PokerView, me: PSeatView, size: Size): number {
  const maxTo = me.bet + me.stack;
  const minTo = Math.min(v.currentBet + v.minRaise, maxTo);
  const frac = SIZES.find((s) => s.id === size)?.frac ?? 0;
  const potAfterCall = v.pot + v.toCall;
  const target = v.currentBet + Math.max(v.minRaise, Math.round((frac * potAfterCall) / 5) * 5);
  return Math.min(maxTo, Math.max(minTo, target));
}

/** Buy-in amounts that fit under the table cap and the player's wallet. */
function buyOptions(v: PokerView, me: PSeatView, balance: number): number[] {
  const cap = Math.min(v.buyin[1] - me.stack, balance);
  const floor = me.stack === 0 ? v.buyin[0] : 1;
  const list = BUYINS.filter((n) => n >= floor && n <= cap);
  if (cap >= floor && !list.includes(cap)) list.push(cap);
  return list;
}

const othersLine = (v: PokerView) => {
  const names = v.seats.filter((s, i): s is PSeatView => !!s && i !== v.you).map((s) => s.name);
  if (names.length === 0) return "Just you at the table. Other players can sit down any time.";
  return names.length <= 3 ? `At the table with ${names.join(", ")}` : `${names.length} other players at the table`;
};

function resultLine(v: PokerView): string {
  if (v.winners.length === 0) return "Hand over";
  return v.winners.map((w) => `${v.seats[w.seat]?.name ?? "A player"} won ${money(w.amount)}${w.hand ? ` with ${w.hand}` : ""}`).join(" · ");
}

function barFor(ui: Ui, v: PokerView | null, info: SyncInfo<PokerView>, balance: number): GameBar {
  if (!v) return { hint: "Joining the table…" };
  const me = v.you === null ? null : v.seats[v.you];
  if (!me || !info.joined) return notSeatedBar();
  const secs = secsUntil(v.deadline, info.now);
  const hint = `${othersLine(v)} · blinds ${v.blinds[0]}/${v.blinds[1]}`;
  const playing = v.phase === "hand" && me.inHand;

  // The buy-in row: when there are no chips in front of you, or between hands to add some.
  const buy = buyOptions(v, me, balance);
  const amount = buy.includes(ui.buy) ? ui.buy : (buy[buy.length - 1] ?? 0);
  const buyRow = buy.length
    ? {
        choices: [{ id: "buy", label: me.stack === 0 ? "Buy in" : "Add chips", items: buy.map((n) => ({ id: String(n), label: money(n), active: n === amount })) }],
        buttons: [{ id: "sit", label: me.stack === 0 ? `Sit with ${money(amount)}` : `Add ${money(amount)}`, primary: me.stack === 0, disabled: amount <= 0 }],
      }
    : null;

  if (!playing && me.stack === 0) {
    return {
      status: buy.length ? `Buy in to play · blinds ${v.blinds[0]}/${v.blinds[1]} · ${money(v.buyin[0])}-${money(v.buyin[1])} a seat` : `You need at least ${money(v.buyin[0])} to sit down here`,
      ...(buyRow ?? { buttons: [] }),
      hint,
    };
  }

  if (v.phase === "wait") {
    const ready = v.seats.filter((s) => s && s.stack > 0).length >= 2;
    return {
      status: `Your stack ${money(me.stack)} · ${ready ? `next hand in ${secs ?? 0}s` : "waiting for another player with chips"}${v.history[0] ? ` · ${v.history[0]}` : ""}`,
      ...(me.stack < v.buyin[1] && buyRow ? buyRow : { buttons: [] }),
      hint,
    };
  }

  if (v.phase === "showdown") {
    const mine = me.inHand && me.won !== null ? ` · you ${signed((me.won ?? 0) - me.total)}` : "";
    return { status: `${resultLine(v)}${mine} · next hand in ${secs ?? 0}s`, ...(buyRow ?? { buttons: [] }), hint };
  }

  // a hand is being played
  if (!me.inHand) return { status: `Waiting for the next hand · your stack ${money(me.stack)}`, ...(buyRow ?? { buttons: [] }), hint };
  const pot = money(v.pot);
  if (me.folded) return { status: `You folded · ${STAGE_LABEL[v.stage]} · pot ${pot}`, buttons: [], hint };
  if (me.allIn) return { status: `You are all-in · ${STAGE_LABEL[v.stage]} · pot ${pot}`, buttons: [], hint };
  if (!me.turn) {
    const who = v.seats.find((s) => s?.turn);
    return { status: `${who ? `${who.name} to act` : "Waiting"} · ${STAGE_LABEL[v.stage]} · pot ${pot} · ${secs ?? 0}s`, buttons: [], hint };
  }
  const to = raiseTo(v, me, ui.size);
  const maxTo = me.bet + me.stack;
  const canRaise = me.stack > v.toCall;
  return {
    status: `Your turn · ${STAGE_LABEL[v.stage]} · pot ${pot} · ${v.toCall > 0 ? `${money(v.toCall)} to call` : "check or bet"} · ${secs ?? 0}s`,
    choices: [{ id: "size", label: "Raise size", items: SIZES.map((s) => ({ id: s.id, label: s.label, active: s.id === ui.size })) }],
    buttons: [
      v.toCall > 0 ? { id: "call", label: v.toCall >= me.stack ? `Call all-in ${money(v.toCall)}` : `Call ${money(v.toCall)}`, primary: true } : { id: "check", label: "Check", primary: true },
      { id: "raise", label: to >= maxTo ? `All-in ${money(maxTo)}` : v.currentBet === 0 ? `Bet ${money(to)}` : `Raise to ${money(to)}`, disabled: !canRaise },
      { id: "fold", label: "Fold", tone: "danger" },
      { id: "allin", label: `All-in ${money(me.stack)}`, disabled: me.stack <= 0 },
    ],
    hint: `Left/Right picks the raise size · ${hint}`,
  };
}

/* ------------------------------ DOM side: logic ------------------------------ */

export function Controller() {
  const g = useGameController("poker");
  const ui = useRef<Ui>({ size: "half", buy: 500, primed: false, announced: -1 });

  // Standing up pays the stack back to the wallet; refresh the balance once that has gone through.
  useEffect(
    () => () => {
      setTimeout(() => g.refresh(), 1500);
    },
    [g],
  );

  const announce = (v: PokerView) => {
    const me = v.you === null ? null : v.seats[v.you];
    if (!me || !me.inHand) return;
    const won = me.won ?? 0;
    const net = won - me.total;
    const mine = v.winners.find((w) => w.seat === v.you);
    if (won > 0) {
      const text = `You won ${money(won)}${mine?.hand ? ` with ${mine.hand}` : ""}${net > 0 ? ` (${signed(net)})` : ""}`;
      g.message(net > 0 ? "win" : "info", text);
      g.toast(net > 0 ? "win" : "info", text);
      if (mine?.hand === "Royal Flush" || mine?.hand === "Straight Flush" || net >= 1000) g.celebrate();
    } else if (me.folded) {
      g.message("info", `You folded (${signed(net)}) · ${resultLine(v)}`);
    } else {
      g.message("lose", `${resultLine(v)} · you ${signed(net)}`);
      g.toast("lose", signed(net));
    }
  };

  const table = useSharedTable<PokerView>("poker", camera, (view, info) => {
    const u = ui.current;
    if (!view) {
      g.setBar(barFor(u, null, info, g.balance()));
      g.setView({ table: null } satisfies View);
      return;
    }
    if (info.fresh) {
      g.setView({ table: view } satisfies View);
      if (!u.primed) {
        u.primed = true;
        if (view.phase === "showdown") u.announced = view.hand; // joined while a hand was being shown: don't re-announce it
      }
      if (view.phase === "showdown" && u.announced !== view.hand) {
        u.announced = view.hand;
        announce(view);
      }
    }
    g.update(barFor(u, view, info, g.balance()));
  });

  const publish = () => {
    const v = table.view();
    g.update(barFor(ui.current, v, { joined: table.joined(), now: table.now(), fresh: false, prev: v }, g.balance()));
  };

  async function send(action: string, body: Record<string, unknown> = {}) {
    const res = await table.act(action, body);
    if (!res.ok) g.message("lose", res.data.error || "Something went wrong");
    else g.clearMessage();
    return res.ok;
  }

  async function sit() {
    const v = table.view();
    const me = v && v.you !== null ? v.seats[v.you] : null;
    if (!v || !me) return;
    if (!g.user()) {
      g.message("info", "Log in to play");
      return;
    }
    const options = buyOptions(v, me, g.balance());
    const amount = options.includes(ui.current.buy) ? ui.current.buy : (options[options.length - 1] ?? 0);
    if (amount <= 0) {
      g.message("lose", "Not enough balance to buy in");
      return;
    }
    if (await send("buyin", { amount })) g.refresh();
  }

  useActionHandler(async (id) => {
    const [head, rest] = id.split(":");
    if (id === "join") void table.join();
    else if (head === "buy") {
      ui.current.buy = Number(rest);
      publish();
    } else if (head === "size") {
      ui.current.size = rest as Size;
      publish();
    } else if (id === "sit") await sit();
    else if (id === "check" || id === "call" || id === "fold" || id === "allin") await send(id);
    else if (id === "raise") {
      const v = table.view();
      const me = v && v.you !== null ? v.seats[v.you] : null;
      if (!v || !me) return;
      await send("raise", { amount: raiseTo(v, me, ui.current.size) });
    }
  });

  return null;
}

/* ------------------------------ Canvas side: 3D ------------------------------ */

const FELT_Y = 0.877;
const CARD_Y = FELT_Y + 0.002;
const SLOT_Y = FELT_Y + 0.0012;
/** Seats' hole cards sit on a ring around the table centre, their chips inside it and their name plates outside. */
const HOLE_R = 0.64;
const CHIP_R = 0.36;
const LABEL_R = 0.84;
const HOLE_SCALE = 0.17;
const HOLE_GAP = 0.09;
/** The board lies across the middle, a little towards the empty side of the table. */
const BOARD_Z = -0.14;
const BOARD_STEP = 0.19;
const POT_Z = -0.52;

const COLORS = { win: "#4ade80", gold: "#ffd54a", text: "#ffffff", dim: "#aeb8b2", fold: "#7c8780", allin: "#ff9f43" };

function ChipStack({ amount, x, z }: { amount: number; x: number; z: number }) {
  if (amount <= 0) return null;
  const n = Math.min(10, Math.max(1, Math.ceil(Math.log10(amount + 1) * 2.2)));
  const color = amount >= 1000 ? "#22222c" : amount >= 200 ? "#2f8fd8" : amount >= 50 ? "#3fa66b" : "#c1273a";
  return (
    <group position={[x, FELT_Y, z]}>
      {Array.from({ length: n }, (_, i) => (
        <mesh key={i} position={[0, 0.006 + i * 0.0125, 0]}>
          <cylinderGeometry args={[0.042, 0.042, 0.011, 24]} />
          <meshStandardMaterial color={i % 2 ? "#f4efe2" : color} roughness={0.4} metalness={0.1} />
        </mesh>
      ))}
    </group>
  );
}

function TurnRing({ x, z }: { x: number; z: number }) {
  const ref = useRef<Mesh>(null);
  useFrame(({ clock }) => {
    if (ref.current) ref.current.scale.setScalar(1 + Math.sin(clock.getElapsedTime() * 5) * 0.08);
  });
  return (
    <mesh ref={ref} position={[x, FELT_Y + 0.006, z]} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[0.1, 0.13, 40]} />
      <meshBasicMaterial color={COLORS.gold} transparent opacity={0.95} />
    </mesh>
  );
}

function Plate({ x, z, y = 0.1, lines }: { x: number; z: number; y?: number; lines: { text: string; color: string; size: number }[] }) {
  return (
    <Billboard position={[x, FELT_Y + y, z]}>
      {lines.map((l, i) => (
        <Text key={i} font={FONT_URL} fontSize={l.size} color={l.color} anchorX="center" anchorY="middle" position={[0, -i * 0.085, 0]} outlineWidth={l.size * 0.09} outlineColor="#06140d">
          {l.text}
        </Text>
      ))}
    </Billboard>
  );
}

function Seat({ i, s, hand, phase, mine }: { i: number; s: PSeatView; hand: number; phase: PokerView["phase"]; mine: boolean }) {
  const a = seatAngle(i);
  const sin = Math.sin(a);
  const cos = Math.cos(a);
  const who = s.name.length > 9 ? `${s.name.slice(0, 8)}.` : s.name;
  const showdown = phase === "showdown";
  let status: { text: string; color: string } | null = null;
  if (showdown && (s.won ?? 0) > 0) status = { text: `WINS ${money(s.won ?? 0)}${s.handName ? ` · ${s.handName}` : ""}`, color: COLORS.win };
  else if (showdown && s.handName) status = { text: s.handName, color: COLORS.dim };
  else if (s.inHand && s.folded) status = { text: "folded", color: COLORS.fold };
  else if (s.inHand && s.allIn) status = { text: "ALL-IN", color: COLORS.allin };
  else if (s.inHand && s.last) status = { text: s.last, color: COLORS.dim };
  else if (!s.inHand && phase !== "wait") status = { text: "waiting", color: COLORS.fold };
  const lines = [
    { text: who, color: mine ? COLORS.gold : "#e8f1ec", size: 0.05 },
    { text: money(s.stack), color: COLORS.dim, size: 0.042 },
  ];
  if (status) lines.push({ text: status.text, color: status.color, size: 0.042 });
  // the two hole cards side by side along the table's edge, each turned to face its player
  const tx = cos;
  const tz = -sin;
  return (
    <group>
      {s.cards.map((c, j) => {
        const off = (j - (s.cards.length - 1) / 2) * HOLE_GAP;
        return <TableCard3D key={`${hand}-${i}-${j}-${c ? "u" : "d"}`} card={c} x={sin * HOLE_R + tx * off} y={CARD_Y + j * 0.002} z={cos * HOLE_R + tz * off} yaw={a} scale={HOLE_SCALE} delay={0.15 * i + 0.12 * j} />;
      })}
      <ChipStack amount={s.bet} x={sin * CHIP_R} z={cos * CHIP_R} />
      {s.turn && <TurnRing x={sin * CHIP_R} z={cos * CHIP_R} />}
      {s.button && (
        <mesh position={[Math.sin(a + 0.2) * 0.42, FELT_Y + 0.005, Math.cos(a + 0.2) * 0.42]}>
          <cylinderGeometry args={[0.032, 0.032, 0.008, 24]} />
          <meshStandardMaterial color="#f7f3e6" roughness={0.35} />
        </mesh>
      )}
      <Plate x={sin * LABEL_R} z={cos * LABEL_R} lines={lines} />
    </group>
  );
}

/** Everybody's cards and chips, the board and the pot, lying on the station's felt. */
export function Stage() {
  const view = useGameView<View>();
  const t = view?.table;
  if (!t) return null;
  const live = t.phase !== "wait";
  return (
    <group key={t.hand}>
      {[0, 1, 2, 3, 4].map((k) => (
        <CardSlot3D key={`slot${k}`} x={(k - 2) * BOARD_STEP} y={SLOT_Y} z={BOARD_Z} />
      ))}
      {t.board.map((c, k) => (
        <TableCard3D key={`b${k}`} card={c} x={(k - 2) * BOARD_STEP} y={CARD_Y} z={BOARD_Z} delay={k < 3 ? k * 0.12 : 0} />
      ))}
      {live && <ChipStack amount={t.pot} x={0} z={POT_Z} />}
      {live && t.pot > 0 && <Plate x={0} z={POT_Z - 0.13} y={0.11} lines={[{ text: `POT ${money(t.pot)}`, color: COLORS.gold, size: 0.07 }, { text: t.phase === "hand" ? STAGE_LABEL[t.stage] : "showdown", color: COLORS.dim, size: 0.045 }]} />}
      {t.seats.map((s, i) => (s ? <Seat key={s.uid} i={i} s={s} hand={t.hand} phase={t.phase} mine={t.you === i} /> : null))}
    </group>
  );
}
