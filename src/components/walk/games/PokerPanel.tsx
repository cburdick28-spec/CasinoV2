"use client";

import { useSyncExternalStore } from "react";
import type { Card } from "@/lib/types";
import type { PSeatView, PokerView } from "@/lib/games/pokerTable";
import { useGameView } from "./bridge";
import { money } from "./useSharedTable";

/**
 * The "TV broadcast" strip over the poker table: the board, then everybody's seat with their cards, stack and bet.
 * Your own cards are big here; the others are face-down until they fold or show down. Read-only (clicks pass through).
 */

const GOLD = "#ffd24a";
const GREEN = "#6ff0a0";
const SUIT: Record<string, string> = { S: "\u2660", H: "\u2665", D: "\u2666", C: "\u2663" };
const STAGE = { preflop: "PRE-FLOP", flop: "FLOP", turn: "TURN", river: "RIVER" } as const;

const SHORT = "(max-height: 620px)";
const subShort = (cb: () => void) => {
  const mq = window.matchMedia(SHORT);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};

function Face({ card, w, delay = 0 }: { card: Card | null; w: number; delay?: number }) {
  const base: React.CSSProperties = {
    width: w,
    height: Math.round(w * 1.4),
    borderRadius: Math.max(3, w * 0.12),
    flex: "none",
    animation: `pkdeal .35s ease ${delay}ms both`,
    boxShadow: "0 2px 6px rgba(0,0,0,0.55)",
  };
  if (!card) {
    return (
      <div
        style={{
          ...base,
          background: "repeating-linear-gradient(45deg,#a3243b 0 4px,#7d1a2d 4px 8px)",
          border: "2px solid #fff4e0",
        }}
      />
    );
  }
  const red = card.suit === "H" || card.suit === "D";
  return (
    <div
      style={{
        ...base,
        background: "#fffdf6",
        color: red ? "#cc1f3a" : "#16161d",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        fontWeight: 900,
        lineHeight: 1,
      }}
    >
      <span style={{ fontSize: w * (card.rank === "10" ? 0.4 : 0.5) }}>{card.rank}</span>
      <span style={{ fontSize: w * 0.55 }}>{SUIT[card.suit]}</span>
    </div>
  );
}

function Slot({ w }: { w: number }) {
  return <div style={{ width: w, height: Math.round(w * 1.4), borderRadius: Math.max(3, w * 0.12), border: "2px dashed rgba(255,255,255,0.22)", flex: "none" }} />;
}

function statusOf(s: PSeatView, phase: PokerView["phase"]): { text: string; color: string } | null {
  if (phase === "showdown" && (s.won ?? 0) > 0) return { text: `WINS ${money(s.won ?? 0)}${s.handName ? ` \u00B7 ${s.handName}` : ""}`, color: GREEN };
  if (phase === "showdown" && s.inHand && !s.folded && s.handName) return { text: s.handName, color: "#d8e2dc" };
  if (s.inHand && s.folded) return { text: "FOLDED", color: "#ff9a9a" };
  if (s.inHand && s.allIn) return { text: "ALL-IN", color: "#ffb14a" };
  if (s.inHand && s.last) return { text: s.last, color: "#c4cdc8" };
  if (!s.inHand && s.stack === 0) return { text: "buying in", color: "#8c9892" };
  if (!s.inHand && phase !== "wait") return { text: "waiting", color: "#8c9892" };
  return null;
}

function Tile({ s, mine, phase, compact }: { s: PSeatView; mine: boolean; phase: PokerView["phase"]; compact: boolean }) {
  const w = mine ? (compact ? 34 : 44) : compact ? 24 : 32;
  const st = statusOf(s, phase);
  const won = phase === "showdown" && (s.won ?? 0) > 0;
  const dim = s.inHand && s.folded;
  const border = won ? GREEN : s.turn ? GOLD : mine ? "rgba(255,210,74,0.55)" : "rgba(255,255,255,0.14)";
  const hand = s.cards.length ? s.cards : s.inHand ? [null, null] : [];
  return (
    <div
      style={{
        flex: mine ? "0 1 150px" : "0 1 124px",
        minWidth: 0,
        padding: compact ? "4px 5px" : "6px 7px",
        borderRadius: 10,
        border: `${s.turn || won ? 2 : 1}px solid ${border}`,
        background: s.turn ? "rgba(255,210,74,0.12)" : won ? "rgba(111,240,160,0.12)" : "rgba(8,6,14,0.55)",
        boxShadow: s.turn ? "0 0 14px rgba(255,210,74,0.45)" : undefined,
        opacity: dim ? 0.78 : 1,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: compact ? 2 : 3,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 4, maxWidth: "100%", fontWeight: 800, fontSize: compact ? 11 : 12, color: mine ? GOLD : "#f3ead6" }}>
        {s.button && <span style={{ flex: "none", width: 15, height: 15, borderRadius: 999, background: "#f7f3e6", color: "#2a1630", fontSize: 9, display: "grid", placeItems: "center", fontWeight: 900 }}>D</span>}
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{mine ? "You" : s.name}</span>
      </div>
      <div style={{ display: "flex", gap: 3, minHeight: Math.round(w * 1.4) }}>
        {hand.map((c, j) => (
          <Face key={`${j}-${c ? c.rank + c.suit : "d"}`} card={c} w={w} delay={j * 90} />
        ))}
      </div>
      <div style={{ fontSize: compact ? 10 : 11, whiteSpace: "nowrap", fontWeight: 800, display: "flex", gap: 6, alignItems: "baseline" }}>
        <span style={{ color: "#d8e2dc", fontSize: compact ? 11 : 12 }}>{money(s.stack)}</span>
        {s.inHand && <span style={{ color: s.bet > 0 ? GOLD : "#8c9892" }}>{s.bet > 0 ? `Bet ${money(s.bet)}` : "No bet"}</span>}
      </div>
      {s.inHand && s.total > s.bet && <div style={{ fontSize: 10, color: "#8c9892", fontWeight: 600, marginTop: -2 }}>{`${money(s.total)} in the pot`}</div>}
      <div style={{ fontSize: compact ? 10 : 11, minHeight: 14, color: st?.color ?? "transparent", fontWeight: 800, textAlign: "center", textTransform: st?.text === s.last ? "capitalize" : undefined }}>{st?.text ?? "\u00A0"}</div>
    </div>
  );
}

export default function PokerPanel() {
  const compact = useSyncExternalStore(subShort, () => window.matchMedia(SHORT).matches, () => false);
  const t = useGameView<{ table: PokerView | null }>()?.table;
  if (!t) return null;

  const bw = compact ? 30 : 40;
  // you first, then the others in seat order starting after you
  const occupied = t.seats.map((s, i) => ({ s, i })).filter((x): x is { s: PSeatView; i: number } => !!x.s);
  const start = t.you ?? 0;
  const order = [...occupied].sort((a, b) => ((a.i - start + 5) % 5) - ((b.i - start + 5) % 5));
  const live = t.phase !== "wait";
  const ready = t.seats.filter((x) => x && x.stack > 0).length >= 2;
  const label = t.phase === "hand" ? STAGE[t.stage] : t.phase === "showdown" ? "SHOWDOWN" : ready ? "NEXT HAND" : "WAITING";

  return (
    <div
      data-pokerpanel
      style={{
        position: "absolute",
        top: compact ? 44 : 54,
        left: 0,
        right: 0,
        marginInline: "auto",
        width: "fit-content",
        maxWidth: "calc(100% - 430px)",
        minWidth: 340,
        zIndex: 15,
        pointerEvents: "none",
        color: "#fbefd5",
        background: "linear-gradient(rgba(28,14,36,0.9),rgba(18,10,26,0.86))",
        border: `1px solid ${GOLD}`,
        borderRadius: 16,
        padding: compact ? "6px 8px" : "8px 10px",
        backdropFilter: "blur(6px)",
        display: "flex",
        flexDirection: "column",
        gap: compact ? 5 : 7,
      }}
    >
      <style>{`@keyframes pkdeal{from{transform:translateY(-12px) scale(.82);opacity:0}to{transform:none;opacity:1}}`}</style>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 18, whiteSpace: "nowrap", fontSize: compact ? 11 : 12, fontWeight: 800, letterSpacing: 0.6 }}>
        <span style={{ opacity: 0.8 }}>
          HOLD&apos;EM · {label}
        </span>
        <span style={{ opacity: 0.7 }}>
          blinds {t.blinds[0]}/{t.blinds[1]}
        </span>
        <span style={{ color: GOLD, fontSize: compact ? 13 : 15 }}>{live ? `POT ${money(t.pot)}` : "POT $0"}</span>
      </div>

      <div style={{ display: "flex", justifyContent: "center", gap: compact ? 5 : 7 }}>
        {[0, 1, 2, 3, 4].map((k) => {
          const c = t.board[k];
          return c ? <Face key={`${t.hand}-b${k}`} card={c} w={bw} delay={k < 3 ? k * 110 : 0} /> : <Slot key={`${t.hand}-s${k}`} w={bw} />;
        })}
      </div>

      <div style={{ display: "flex", gap: compact ? 4 : 6, alignItems: "stretch", justifyContent: "center" }}>
        {order.map(({ s, i }) => (
          <Tile key={s.uid} s={s} mine={i === t.you} phase={t.phase} compact={compact} />
        ))}
      </div>
    </div>
  );
}
