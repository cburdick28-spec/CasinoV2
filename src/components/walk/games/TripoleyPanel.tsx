"use client";

import { useSyncExternalStore } from "react";
import type { Card, Suit } from "@/lib/types";
import type { PayLine, Phase, Space, TSeatView, TripoleyView } from "@/lib/games/tripoleyTable";
import { dispatchAction, useGameView } from "./bridge";
import { money, signed } from "./useSharedTable";

/**
 * The "TV broadcast" panel over the Tripoley table: the board spaces, everyone at the table, YOUR hand as big cards you can
 * click (pick your five for poker), and during Michigan the grid of every card played so far. This is the main way the game
 * is played, the 3D table is the scenery. Clicks pass through everything except your hand row while you are picking.
 */

/** What the Controller publishes for the Stage and this panel (the Stage only reads `table`). */
export interface TView {
  table: TripoleyView | null;
  /** Card keys ("10H") ticked for the poker five. */
  sel: string[];
  /** Index into your hand the keyboard cursor is on. */
  cursor: number;
}

const GOLD = "#ffd24a";
const GREEN = "#6ff0a0";
const RED = "#ff8f8f";
const DIM = "#8c9892";
const SUIT: Record<Suit, string> = { S: "\u2660", H: "\u2665", D: "\u2666", C: "\u2663" };
const SUIT_ORDER: Suit[] = ["S", "H", "D", "C"];
const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
const SPACE_ORDER: Space[] = ["A", "K", "Q", "J", "T", "KQ", "S", "kitty", "pot"];
const SPACE_TEXT: Record<Space, string> = { A: "A\u2665", K: "K\u2665", Q: "Q\u2665", J: "J\u2665", T: "10\u2665", KQ: "K-Q\u2665", S: "8-9-10", kitty: "KITTY", pot: "POT" };
const PHASE_LABEL: Record<Phase, string> = {
  wait: "WAITING",
  swap: "DEALER'S CHOICE",
  pick: "PICK FIVE FOR POKER",
  bet: "POKER BETTING",
  showdown: "SHOWDOWN",
  michigan: "MICHIGAN",
  result: "DEAL OVER",
};

export const cardKey = (c: Card) => `${c.rank}${c.suit}`;
const isRed = (s: Suit) => s === "H" || s === "D";

const SHORT = "(max-height: 620px)";
const subShort = (cb: () => void) => {
  const mq = window.matchMedia(SHORT);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};

function Face({ card, w, delay = 0, lift = 0, ring, glow, cursor, onClick }: { card: Card | null; w: number; delay?: number; lift?: number; ring?: string; glow?: string; cursor?: boolean; onClick?: () => void }) {
  const h = Math.round(w * 1.4);
  const style: React.CSSProperties = {
    width: w,
    height: h,
    borderRadius: Math.max(3, w * 0.12),
    flex: "none",
    animation: `tpdeal .3s ease ${delay}ms both`,
    boxShadow: glow ? `0 0 10px ${glow}, 0 2px 6px rgba(0,0,0,0.55)` : "0 2px 6px rgba(0,0,0,0.55)",
    outline: ring ? `2px solid ${ring}` : undefined,
    transform: lift ? `translateY(${-lift}px)` : undefined,
    transition: "transform .12s ease",
    cursor: onClick ? "pointer" : undefined,
    position: "relative",
  };
  if (!card) {
    return <div onClick={onClick} style={{ ...style, background: "repeating-linear-gradient(45deg,#a3243b 0 4px,#7d1a2d 4px 8px)", border: "2px solid #fff4e0" }} />;
  }
  return (
    <div
      onClick={onClick}
      style={{
        ...style,
        background: "#fffdf6",
        color: isRed(card.suit) ? "#cc1f3a" : "#16161d",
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
      {cursor && <span style={{ position: "absolute", bottom: -7, left: "50%", marginLeft: -3, width: 6, height: 6, borderRadius: 99, background: GOLD }} />}
    </div>
  );
}

const nameOf = (t: TripoleyView, seat: number) => (seat === t.you ? "You" : (t.seats[seat]?.name ?? "A player"));

function SpaceTile({ space, amount, paid, t, compact }: { space: Space; amount: number; paid: PayLine[]; t: TripoleyView; compact: boolean }) {
  const hearts = space !== "S" && space !== "kitty" && space !== "pot";
  const sum = paid.reduce((n, p) => n + p.amount, 0);
  const names = [...new Set(paid.map((p) => nameOf(t, p.seat)))].join(", ");
  const special = space === "kitty" || space === "pot";
  return (
    <div
      style={{
        flex: "1 1 0",
        minWidth: compact ? 44 : 54,
        padding: compact ? "2px 3px" : "3px 4px",
        borderRadius: 7,
        textAlign: "center",
        border: `1px solid ${paid.length ? GREEN : special ? "rgba(255,210,74,0.5)" : "rgba(255,255,255,0.14)"}`,
        background: paid.length ? "rgba(111,240,160,0.14)" : "rgba(8,6,14,0.5)",
        lineHeight: 1.15,
      }}
    >
      <div style={{ fontSize: compact ? 10 : 11, fontWeight: 900, color: special ? GOLD : hearts ? "#ff7a8a" : "#e8f1ec" }}>{SPACE_TEXT[space]}</div>
      <div style={{ fontSize: compact ? 11 : 12, fontWeight: 800, color: paid.length ? GREEN : amount > 0 ? "#fbefd5" : "#59635d" }}>{paid.length ? `+${money(sum)}` : money(amount)}</div>
      <div style={{ fontSize: 9, minHeight: 11, color: GREEN, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: compact ? 50 : 62 }}>{names || "\u00A0"}</div>
    </div>
  );
}

function statusOf(s: TSeatView, i: number, t: TripoleyView): { text: string; color: string } | null {
  const win = t.pokerWinners.find((w) => w.seat === i);
  if (t.phase === "result" && s.inDeal && s.net !== null) return { text: signed(s.net), color: s.net > 0 ? GREEN : s.net < 0 ? RED : "#c4cdc8" };
  if (t.phase === "showdown" && win) return { text: `WINS ${money(win.amount)}${win.hand ? `\n${win.hand}` : ""}`, color: GREEN };
  if (s.inDeal && s.folded) return { text: "FOLDED", color: RED };
  if (s.inDeal && t.phase === "swap" && s.dealer) return { text: "deciding\u2026", color: GOLD };
  if (s.inDeal && t.phase === "pick") return { text: s.ready ? "\u2713 five locked" : "picking\u2026", color: s.ready ? GREEN : "#c4cdc8" };
  if (s.inDeal && t.phase === "michigan" && s.turn) return { text: "to lead", color: GOLD };
  if (s.inDeal && t.phase === "bet" && s.last) return { text: s.last, color: "#c4cdc8" };
  if (!s.inDeal && t.phase !== "wait") return { text: "sitting out", color: DIM };
  if (!s.inDeal && s.stack < t.config.ante) return { text: "needs chips", color: DIM };
  return null;
}

function Tile({ s, i, t, mine, compact }: { s: TSeatView; i: number; t: TripoleyView; mine: boolean; compact: boolean }) {
  const st = statusOf(s, i, t);
  const won = t.phase === "result" && (s.net ?? 0) > 0 && s.inDeal;
  const border = won ? GREEN : s.turn ? GOLD : mine ? "rgba(255,210,74,0.55)" : "rgba(255,255,255,0.14)";
  const dim = s.folded && s.inDeal;
  const fiveShown = s.five.some((c) => c);
  const betting = t.phase === "bet" || t.phase === "showdown";
  const showFive = fiveShown || (betting && s.inDeal && s.ready && !s.folded);
  const mini = compact ? 16 : 19;
  return (
    <div
      style={{
        flex: mine ? "0 1 132px" : "0 1 118px",
        minWidth: 0,
        padding: compact ? "3px 5px" : "5px 7px",
        borderRadius: 10,
        border: `${s.turn || won ? 2 : 1}px solid ${border}`,
        background: s.turn ? "rgba(255,210,74,0.12)" : won ? "rgba(111,240,160,0.1)" : "rgba(8,6,14,0.55)",
        boxShadow: s.turn ? "0 0 14px rgba(255,210,74,0.45)" : undefined,
        opacity: dim ? 0.72 : 1,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 2,
        fontSize: compact ? 10 : 11,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 4, maxWidth: "100%", fontWeight: 800, fontSize: compact ? 11 : 12, color: mine ? GOLD : "#f3ead6" }}>
        {s.dealer && <span style={{ flex: "none", width: 15, height: 15, borderRadius: 99, background: "#f7f3e6", color: "#2a1630", fontSize: 9, display: "grid", placeItems: "center", fontWeight: 900 }}>D</span>}
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{mine ? "You" : s.name}</span>
        {s.bot && <span style={{ flex: "none", fontSize: 8, padding: "1px 4px", borderRadius: 4, background: "rgba(140,152,146,0.3)", color: "#c4cdc8", fontWeight: 800 }}>BOT</span>}
      </div>
      <div style={{ display: "flex", gap: 6, alignItems: "baseline", whiteSpace: "nowrap", fontWeight: 800 }}>
        {/* bots play with an endless stack, their number would only be noise */}
        {!s.bot && <span style={{ color: "#d8e2dc", fontSize: compact ? 11 : 12 }}>{money(s.stack)}</span>}
        {s.inDeal && <span style={{ color: t.phase === "michigan" ? GOLD : DIM, fontWeight: 700 }}>{`${s.cardsLeft} card${s.cardsLeft === 1 ? "" : "s"}`}</span>}
      </div>
      {betting && s.inDeal && !s.folded && (s.bet > 0 || s.total > 0) && (
        <div style={{ color: s.bet > 0 ? GOLD : DIM, fontWeight: 800, whiteSpace: "nowrap" }}>
          {s.bet > 0 ? `Bet ${money(s.bet)}` : "No bet"}
          {s.total > s.bet && <span style={{ color: DIM, fontWeight: 600 }}>{` \u00B7 in ${money(s.total)}`}</span>}
        </div>
      )}
      {showFive && (
        <div style={{ display: "flex", gap: 2 }}>
          {(s.five.length ? s.five : [null, null, null, null, null]).map((c, j) => (
            <Face key={`${t.deal}-f${j}-${c ? cardKey(c) : "d"}`} card={c} w={mini} delay={j * 60} />
          ))}
        </div>
      )}
      <div style={{ minHeight: 13, maxWidth: "100%", color: st?.color ?? "transparent", fontWeight: 800, textAlign: "center", whiteSpace: "pre-line", lineHeight: 1.15, fontSize: compact ? 10 : 11 }}>{st?.text ?? "\u00A0"}</div>
    </div>
  );
}

function PlayedGrid({ t, mineKeys, compact }: { t: TripoleyView; mineKeys: Set<string>; compact: boolean }) {
  const played = new Set(t.played.map(cardKey));
  const last = t.lastPlay ? cardKey(t.lastPlay.card) : null;
  const w = compact ? 17 : 22;
  const h = compact ? 14 : 18;
  return (
    <div style={{ display: "flex", gap: 10, alignItems: "center", justifyContent: "center" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        {SUIT_ORDER.map((suit) => (
          <div key={suit} style={{ display: "flex", gap: 2, alignItems: "center" }}>
            <span style={{ width: 12, fontSize: 12, fontWeight: 900, color: isRed(suit) ? "#ff7a8a" : "#e8f1ec", textAlign: "center" }}>{SUIT[suit]}</span>
            {RANKS.map((r) => {
              const key = `${r}${suit}`;
              const isPlayed = played.has(key);
              const mineLeft = mineKeys.has(key);
              return (
                <div
                  key={key}
                  style={{
                    width: w,
                    height: h,
                    borderRadius: 3,
                    fontSize: compact ? 9 : 10,
                    fontWeight: 800,
                    display: "grid",
                    placeItems: "center",
                    background: isPlayed ? "#fffdf6" : "rgba(255,255,255,0.05)",
                    color: isPlayed ? (isRed(suit) ? "#cc1f3a" : "#16161d") : mineLeft ? GOLD : "#4b5650",
                    outline: mineLeft && !isPlayed ? `1.5px solid ${GOLD}` : undefined,
                    animation: key === last ? "tpulse 1s ease-in-out infinite" : undefined,
                    boxShadow: key === last ? `0 0 8px ${GREEN}` : undefined,
                  }}
                >
                  {r}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div style={{ fontSize: compact ? 10 : 11, lineHeight: 1.35, minWidth: 84 }}>
        <div style={{ color: DIM, fontWeight: 800, letterSpacing: 0.5 }}>LAST PLAY</div>
        {t.lastPlay ? (
          <div style={{ fontWeight: 800, color: "#f3ead6" }}>
            {nameOf(t, t.lastPlay.seat)} <span style={{ color: isRed(t.lastPlay.card.suit) ? "#ff7a8a" : "#fff" }}>{`${t.lastPlay.card.rank}${SUIT[t.lastPlay.card.suit]}`}</span>
          </div>
        ) : (
          <div style={{ color: DIM }}>none yet</div>
        )}
        <div style={{ color: DIM, fontWeight: 800, letterSpacing: 0.5, marginTop: 3 }}>RUN</div>
        <div style={{ fontWeight: 700, color: "#d8e2dc" }}>{t.run.suit && t.run.cards.length ? `${SUIT[t.run.suit]} ${t.run.cards.map((c) => c.rank).join(" ")}` : "\u2014"}</div>
      </div>
    </div>
  );
}

export function sortHand(h: (Card | null)[]): (Card | null)[] {
  if (h.some((c) => !c)) return h;
  return [...(h as Card[])].sort((a, b) => SUIT_ORDER.indexOf(a.suit) - SUIT_ORDER.indexOf(b.suit) || RANKS.indexOf(a.rank) - RANKS.indexOf(b.rank));
}

function HandRow({ t, me, sel, cursor, compact }: { t: TripoleyView; me: TSeatView; sel: Set<string>; cursor: number; compact: boolean }) {
  const hand = sortHand(me.hand);
  if (hand.length === 0) return null;
  const picking = t.phase === "pick" && me.inDeal && !me.ready;
  const pokerStage = t.phase === "pick" || t.phase === "bet" || t.phase === "showdown";
  const fiveKeys = new Set(me.five.filter((c): c is Card => !!c).map(cardKey));
  const run = t.run;
  const lastRun = run.cards[run.cards.length - 1];
  const nextKey = t.phase === "michigan" && run.suit && lastRun && RANKS.indexOf(lastRun.rank) < RANKS.length - 1 ? `${RANKS[RANKS.indexOf(lastRun.rank) + 1]}${run.suit}` : null;
  const leadKeys = new Set((t.leadOptions ?? []).map((o) => cardKey(o.card)));
  const w = compact ? 30 : 38;
  return (
    <div style={{ display: "flex", justifyContent: "center", flexWrap: "wrap", gap: 3, paddingTop: 9, paddingBottom: 6, pointerEvents: picking ? "auto" : "none" }}>
      {hand.map((c, i) => {
        const key = c ? cardKey(c) : `back${i}`;
        const gap = c && i > 0 && hand[i - 1] && hand[i - 1]!.suit !== c.suit ? 8 : 0;
        const on = pokerStage && !!c && (sel.has(key) || (me.ready && fiveKeys.has(key)));
        const must = !!c && t.phase === "michigan" && key === nextKey;
        const lead = !!c && t.phase === "michigan" && leadKeys.has(key);
        return (
          <div key={`${t.deal}-${key}`} style={{ marginLeft: gap }}>
            <Face
              card={c}
              w={w}
              delay={i * 35}
              lift={on ? 9 : 0}
              ring={on ? (me.ready ? GREEN : GOLD) : must ? GREEN : lead ? GOLD : undefined}
              glow={must ? GREEN : lead ? GOLD : on ? GOLD : undefined}
              cursor={picking && i === cursor}
              onClick={picking && c ? () => dispatchAction(`card:${key}`) : undefined}
            />
          </div>
        );
      })}
    </div>
  );
}

export default function TripoleyPanel() {
  const compact = useSyncExternalStore(subShort, () => window.matchMedia(SHORT).matches, () => false);
  const view = useGameView<TView>();
  const t = view?.table;
  if (!t || !view) return null;

  const me = t.you !== null ? t.seats[t.you] : null;
  const occupied = t.seats.map((s, i) => ({ s, i })).filter((x): x is { s: TSeatView; i: number } => !!x.s);
  const start = t.you ?? 0;
  const order = [...occupied].sort((a, b) => ((a.i - start + 5) % 5) - ((b.i - start + 5) % 5));
  const mineKeys = new Set((me?.hand ?? []).filter((c): c is Card => !!c).map(cardKey));
  const showPays = t.pays.length > 0 && (t.phase === "pick" || t.phase === "bet" || t.phase === "showdown" || t.phase === "swap");
  const michigan = t.phase === "michigan";

  return (
    <div
      data-tripoleypanel
      style={{
        position: "absolute",
        top: compact ? 50 : 54,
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
        padding: compact ? "5px 8px" : "7px 10px",
        backdropFilter: "blur(6px)",
        display: "flex",
        flexDirection: "column",
        gap: compact ? 4 : 6,
      }}
    >
      <style>{`@keyframes tpdeal{from{transform:translateY(-10px) scale(.85);opacity:0}to{opacity:1}}@keyframes tpulse{0%,100%{transform:scale(1)}50%{transform:scale(1.18)}}`}</style>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 16, whiteSpace: "nowrap", fontSize: compact ? 11 : 12, fontWeight: 800, letterSpacing: 0.6 }}>
        <span style={{ opacity: 0.85 }}>TRIPOLEY · {PHASE_LABEL[t.phase]}</span>
        {michigan ? <span style={{ color: GOLD, fontSize: compact ? 13 : 15 }}>KITTY {money(t.board.kitty)}</span> : <span style={{ opacity: 0.6 }}>ante {money(t.config.ante)} · chips {money(t.config.chip)}</span>}
        <span style={{ opacity: 0.6 }}>{t.deal > 0 ? `DEAL #${t.deal}` : ""}</span>
      </div>

      {michigan ? (
        <PlayedGrid t={t} mineKeys={mineKeys} compact={compact} />
      ) : (
        <>
          <div style={{ display: "flex", gap: compact ? 3 : 4 }}>
            {SPACE_ORDER.map((sp) => (
              <SpaceTile key={sp} space={sp} amount={t.board[sp]} paid={t.pays.filter((p) => p.space === sp)} t={t} compact={compact} />
            ))}
          </div>
          {showPays && !compact && (
            <div style={{ fontSize: 10, color: "#9fd8b4", fontWeight: 700, textAlign: "center", lineHeight: 1.3 }}>
              {t.pays
                .slice(0, 6)
                .map((p) => `${nameOf(t, p.seat)} ${p.seat === t.you ? "take" : "takes"} ${p.card} +${money(p.amount)}`)
                .join(" \u00B7 ")}
            </div>
          )}
        </>
      )}

      <div style={{ display: "flex", gap: compact ? 4 : 6, alignItems: "stretch", justifyContent: "center" }}>
        {order.map(({ s, i }) => (
          <Tile key={`${i}-${s.uid}`} s={s} i={i} t={t} mine={i === t.you} compact={compact} />
        ))}
      </div>

      {me && me.hand.length > 0 && <HandRow t={t} me={me} sel={new Set(view.sel)} cursor={view.cursor} compact={compact} />}
    </div>
  );
}
