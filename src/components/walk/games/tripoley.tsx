"use client";

import { useEffect, useRef } from "react";
import type { Card, Suit } from "@/lib/types";
import type { TSeatView, TripoleyView } from "@/lib/games/tripoleyTable";
import { useActionHandler, useGameController } from "./useGameController";
import type { GameBar } from "./bridge";
import { money, notSeatedBar, secsUntil, signed, useSharedTable, type SyncInfo } from "./useSharedTable";
import TripoleyPanel, { cardKey, sortHand, type TView } from "./TripoleyPanel";
import { camera } from "./TripoleyStage";

export { Stage, camera } from "./TripoleyStage";
/** The broadcast-style panel at the top of the screen: board spaces, everyone at the table, your hand, the played-card grid. */
export const Overlay = TripoleyPanel;

/**
 * Tripoley: Hearts pay-cards, a poker showdown and Michigan Rummy stops in one deal, against the others at the table (bots fill
 * the empty seats). The rules and the chips live on the server (lib/games/tripoleyTable.ts + /api/table/tripoley); this file is
 * the player's side: the bar with their options and the published view the 3D stage and the panel draw from.
 */

type Size = "min" | "half" | "pot" | "max";
const SIZES: { id: Size; label: string; frac: number }[] = [
  { id: "min", label: "Min", frac: 0 },
  { id: "half", label: "\u00BD pot", frac: 0.5 },
  { id: "pot", label: "Pot", frac: 1 },
  { id: "max", label: "Max", frac: -1 },
];
const BUYINS = [300, 500, 1000, 2000, 3000];
const SYM: Record<Suit, string> = { S: "\u2660", H: "\u2665", D: "\u2666", C: "\u2663" };
const cardText = (c: Card) => `${c.rank}${SYM[c.suit]}`;

interface Ui {
  size: Size;
  buy: number;
  /** Card keys ticked for the poker five, and the keyboard cursor (an index into the sorted hand). */
  sel: string[];
  cursor: number;
  /** The deal `sel` belongs to. */
  selDeal: number;
  primed: boolean;
  /** Last deal whose result / pay cards were announced, and the last deal seen. */
  announced: number;
  paid: number;
  seenDeal: number;
}

const myHand = (me: TSeatView | null): Card[] => (me ? (sortHand(me.hand).filter((c): c is Card => !!c) as Card[]) : []);

/** Where a raise of this size goes to (the total bet this round), within what the table allows. */
function raiseTo(v: TripoleyView, size: Size): number {
  const { chip } = v.config;
  const lo = v.minRaiseTo;
  const hi = v.maxRaiseTo;
  if (size === "max") return hi;
  const frac = SIZES.find((s) => s.id === size)?.frac ?? 0;
  const potAfterCall = v.board.pot + v.toCall;
  const target = v.currentBet + Math.round((frac * potAfterCall) / chip) * chip;
  return Math.min(hi, Math.max(lo, target));
}

/** Buy-in amounts that fit under the table cap and the player's wallet. */
function buyOptions(v: TripoleyView, me: TSeatView, balance: number): number[] {
  const [min, max] = v.config.buyin;
  const cap = Math.min(max - me.stack, balance);
  const floor = me.stack === 0 ? min : 1;
  const list = BUYINS.filter((n) => n >= floor && n <= cap);
  if (cap >= floor && !list.includes(cap)) list.push(cap);
  return list;
}

function othersLine(v: TripoleyView): string {
  const people = v.seats.filter((s, i): s is TSeatView => !!s && !s.bot && i !== v.you).map((s) => s.name);
  const bots = v.seats.filter((s) => s?.bot).length;
  const parts = [...people.slice(0, 3), ...(people.length > 3 ? [`${people.length - 3} more`] : []), ...(bots ? [`${bots} bot${bots === 1 ? "" : "s"}`] : [])];
  return parts.length ? `At the table with ${parts.join(", ")}` : "Just you at the table. Bots fill the empty seats.";
}

const seatName = (v: TripoleyView, seat: number | null) => (seat === null ? "A player" : seat === v.you ? "You" : (v.seats[seat]?.name ?? "A player"));

function outcomeLine(v: TripoleyView): string {
  const o = v.outcome;
  if (!o) return "Deal over";
  if (o.kind === "out") return `${seatName(v, o.seat)} went out and took ${money(o.amount)}`;
  return `Blocked: ${money(o.amount)} went into the kitty`;
}

function pokerLine(v: TripoleyView): string {
  if (v.pokerWinners.length === 0) return "Poker done";
  return v.pokerWinners.map((w) => `${seatName(v, w.seat)} won ${money(w.amount)}${w.hand ? ` with ${w.hand}` : ""}`).join(" \u00B7 ");
}

function barFor(ui: Ui, v: TripoleyView | null, info: SyncInfo<TripoleyView>, balance: number): GameBar {
  if (!v) return { hint: "Joining the table\u2026" };
  const me = v.you === null ? null : v.seats[v.you];
  if (!me || !info.joined) return notSeatedBar();
  const secs = secsUntil(v.deadline, info.now) ?? 0;
  const cfg = v.config;
  const hint = `${othersLine(v)} \u00B7 ante ${money(cfg.ante)}`;

  // The buy-in row: when there are no chips in front of you, or between deals to add some.
  const buy = buyOptions(v, me, balance);
  const amount = buy.includes(ui.buy) ? ui.buy : (buy[buy.length - 1] ?? 0);
  const buyRow = buy.length
    ? {
        choices: [{ id: "buy", label: me.stack === 0 ? "Buy in" : "Add chips", items: buy.map((n) => ({ id: String(n), label: money(n), active: n === amount })) }],
        buttons: [{ id: "sit", label: me.stack === 0 ? `Sit with ${money(amount)}` : `Add ${money(amount)}`, primary: me.stack === 0 || me.stack < cfg.ante, disabled: amount <= 0 }],
      }
    : null;

  if (!me.inDeal && me.stack < cfg.ante) {
    const status =
      me.stack === 0
        ? buy.length
          ? `Buy in to play \u00B7 ante ${money(cfg.ante)} a deal \u00B7 ${money(cfg.buyin[0])}-${money(cfg.buyin[1])} a seat`
          : `You need at least ${money(cfg.buyin[0])} to sit down here`
        : `You need ${money(cfg.ante)} to ante in \u00B7 add chips`;
    return { status, ...(buyRow ?? { buttons: [] }), hint };
  }

  const topUp = me.stack < cfg.buyin[1] && buyRow ? buyRow : { buttons: [] };

  if (v.phase === "wait") {
    return {
      status: `Your stack ${money(me.stack)} \u00B7 ${v.deadline !== null ? `next deal in ${secs}s` : "waiting for the table"}${v.history[0] ? ` \u00B7 ${v.history[0]}` : ""}`,
      ...topUp,
      hint,
    };
  }

  if (v.phase === "result") {
    return { status: `${outcomeLine(v)} \u00B7 next deal in ${secs}s`, ...topUp, hint };
  }

  // a deal is being played
  if (!me.inDeal) return { status: `Waiting for the next deal \u00B7 your stack ${money(me.stack)}`, ...topUp, hint };

  if (v.phase === "swap") {
    if (me.dealer && me.turn) {
      return {
        status: `You deal \u00B7 swap your hand for the unseen spare hand, or keep it? \u00B7 ${secs}s`,
        buttons: [
          { id: "keep", label: "Keep my hand", primary: true },
          { id: "swap", label: "Swap with the spare hand (unseen)" },
        ],
        hint,
      };
    }
    const dealer = v.seats[v.dealer];
    return { status: `${dealer ? dealer.name : "The dealer"} is deciding whether to swap hands \u00B7 ${secs}s`, buttons: [], hint };
  }

  if (v.phase === "pick") {
    if (me.ready) return { status: `Five cards locked in \u00B7 waiting for the others \u00B7 ${secs}s`, buttons: [], hint };
    const hand = myHand(me);
    const n = ui.sel.length;
    const cur = hand[Math.min(ui.cursor, Math.max(0, hand.length - 1))];
    const curOn = !!cur && ui.sel.includes(cardKey(cur));
    return {
      status: `Pick five cards for poker (${n}/5) \u00B7 the rest wait for Michigan \u00B7 ${secs}s`,
      choices: hand.length ? [{ id: "cur", label: "Card", items: hand.map((c, i) => ({ id: String(i), label: cardText(c), active: i === Math.min(ui.cursor, hand.length - 1) })) }] : undefined,
      buttons: [
        { id: "tog", label: cur ? `${curOn ? "Unselect" : "Select"} ${cardText(cur)}` : "Select", primary: n < 5 },
        { id: "confirm", label: `Confirm five (${n}/5)`, primary: n === 5, disabled: n !== 5 },
        { id: "auto", label: "Auto best five" },
      ],
      hint: `E selects the highlighted card \u00B7 or click the cards \u00B7 ${hint}`,
    };
  }

  if (v.phase === "bet") {
    const pot = money(v.board.pot);
    if (me.folded) return { status: `You folded \u00B7 poker pot ${pot} \u00B7 ${secs}s`, buttons: [], hint };
    if (!me.turn) {
      const who = v.seats.find((s) => s?.turn);
      return { status: `${who ? `${who.name} to act` : "Waiting"} \u00B7 poker pot ${pot} \u00B7 ${secs}s`, buttons: [], hint };
    }
    const to = raiseTo(v, ui.size);
    const canRaise = v.maxRaiseTo >= v.minRaiseTo && v.maxRaiseTo > v.currentBet;
    return {
      status: `Your turn \u00B7 poker pot ${pot} \u00B7 ${v.toCall > 0 ? `${money(v.toCall)} to call` : "check or bet"} \u00B7 ${secs}s`,
      choices: [{ id: "size", label: "Raise size", items: SIZES.map((s) => ({ id: s.id, label: s.label, active: s.id === ui.size })) }],
      buttons: [
        v.toCall > 0 ? { id: "call", label: `Call ${money(v.toCall)}`, primary: true } : { id: "check", label: "Check", primary: true },
        { id: "raise", label: v.currentBet === 0 ? `Bet ${money(to)}` : `Raise to ${money(to)}`, disabled: !canRaise },
        { id: "fold", label: "Fold", tone: "danger" },
      ],
      hint: `Bets are capped at ${money(v.maxRaiseTo)} (the smallest stack) \u00B7 ${hint}`,
    };
  }

  if (v.phase === "showdown") return { status: `${pokerLine(v)} \u00B7 Michigan starts in ${secs}s`, buttons: [], hint };

  // Michigan
  const left = `${me.cardsLeft} card${me.cardsLeft === 1 ? "" : "s"} left`;
  if (v.leadOptions && me.turn) {
    return {
      status: `Your lead \u00B7 pick a suit, you lead its lowest card \u00B7 ${secs}s`,
      buttons: v.leadOptions.map((o, i) => ({ id: `lead:${o.suit}`, label: `Lead ${SYM[o.suit]} ${cardText(o.card)}`, primary: i === 0 })),
      hint: `${left} \u00B7 ${hint}`,
    };
  }
  const run = v.run.suit && v.run.cards.length ? `run ${SYM[v.run.suit]} ${v.run.cards.map((c) => c.rank).join(" ")}` : null;
  const last = v.lastPlay ? `${seatName(v, v.lastPlay.seat)} played ${cardText(v.lastPlay.card)}` : null;
  const lead = v.toLead >= 0 ? `${seatName(v, v.toLead)} ${v.toLead === v.you ? "lead" : "leads"}` : null;
  const parts = [last, lead, run, left].filter(Boolean);
  return { status: `Michigan \u00B7 ${parts.join(" \u00B7 ")}`, buttons: [], hint };
}

/* ------------------------------ DOM side: logic ------------------------------ */

/** Keeps the ticked cards and the cursor valid for the current deal and hand. */
function syncSelection(u: Ui, v: TripoleyView) {
  const me = v.you === null ? null : v.seats[v.you];
  if (v.deal !== u.selDeal) {
    u.selDeal = v.deal;
    u.sel = [];
    u.cursor = 0;
  }
  const hand = myHand(me);
  if (me?.ready) u.sel = me.five.filter((c): c is Card => !!c).map(cardKey);
  else if (hand.length) {
    const keys = new Set(hand.map(cardKey));
    u.sel = u.sel.filter((k) => keys.has(k));
  }
  u.cursor = Math.max(0, Math.min(u.cursor, hand.length - 1));
}

export function Controller() {
  const g = useGameController("tripoley");
  const ui = useRef<Ui>({ size: "half", buy: 500, sel: [], cursor: 0, selDeal: -1, primed: false, announced: -1, paid: -1, seenDeal: -1 });

  // Standing up pays the stack back to the wallet, but only once the deal you are in is over (your hand plays itself
  // meanwhile), so keep refreshing the balance for about as long as a deal can last.
  useEffect(
    () => () => {
      for (const ms of [1500, 5000, 12000, 25000, 45000, 75000, 100000]) setTimeout(() => g.refresh(), ms);
    },
    [g],
  );

  const publishView = (v: TripoleyView | null) => g.setView({ table: v, sel: ui.current.sel, cursor: ui.current.cursor } satisfies TView);

  const announcePays = (v: TripoleyView) => {
    const mine = v.pays.filter((p) => p.seat === v.you);
    const total = mine.reduce((n, p) => n + p.amount, 0);
    if (total <= 0) {
      g.clearMessage();
      return;
    }
    const text = `Pay cards: ${mine.map((p) => p.card).join(", ")} = ${signed(total)}`;
    g.message("win", text);
    g.toast("win", text);
  };

  const announceResult = (v: TripoleyView) => {
    const me = v.you === null ? null : v.seats[v.you];
    if (!me || !me.inDeal || me.net === null) return;
    const net = me.net;
    if (net > 0) {
      g.message("win", `You won ${signed(net)} this deal`);
      g.toast("win", signed(net));
      if (net >= 300 || (v.outcome?.kind === "out" && v.outcome.seat === v.you)) g.celebrate();
    } else if (net < 0) {
      g.message("lose", `You ${signed(net)} this deal`);
      g.toast("lose", signed(net));
    } else g.message("info", "Break-even deal");
  };

  const table = useSharedTable<TripoleyView>("tripoley", camera, (view, info) => {
    const u = ui.current;
    if (!view) {
      g.setBar(barFor(u, null, info, g.balance()));
      publishView(null);
      return;
    }
    if (info.fresh) {
      syncSelection(u, view);
      publishView(view);
      if (!u.primed) {
        u.primed = true;
        // Joined in the middle of a deal: don't replay what has already been announced.
        u.seenDeal = view.deal;
        if (view.phase === "result") u.announced = view.deal;
        if (view.phase !== "wait" && view.phase !== "swap") u.paid = view.deal;
      }
      if (view.deal !== u.seenDeal) {
        u.seenDeal = view.deal;
        if (view.phase !== "result") g.clearMessage();
      }
      // A note about the last phase (a pay card, "pick five first") is stale once the table moves on.
      if (info.prev && info.prev.phase !== view.phase && view.phase !== "result" && info.prev.phase !== "result") g.clearMessage();
      if (view.pays.length > 0 && u.paid !== view.deal && view.phase !== "wait" && view.phase !== "swap") {
        u.paid = view.deal;
        announcePays(view);
      }
      if (view.phase === "result" && u.announced !== view.deal) {
        u.announced = view.deal;
        announceResult(view);
      }
    }
    g.update(barFor(u, view, info, g.balance()));
  });

  const republish = () => {
    const v = table.view();
    if (!v) return;
    publishView(v);
    g.update(barFor(ui.current, v, { joined: table.joined(), now: table.now(), fresh: false, prev: v }, g.balance()));
  };

  async function send(action: string, body: Record<string, unknown> = {}) {
    const before = table.view()?.phase;
    const res = await table.act(action, body);
    const after = res.data.view?.phase;
    // A late click on a phase that has just ended ("Nothing to pick right now") is not worth a red banner.
    if (!res.ok && before && after && before !== after) return false;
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

  function toggle(key: string) {
    const v = table.view();
    const me = v && v.you !== null ? v.seats[v.you] : null;
    if (!v || !me || v.phase !== "pick" || !me.inDeal || me.ready) return;
    const u = ui.current;
    const hand = myHand(me);
    const at = hand.findIndex((c) => cardKey(c) === key);
    if (at < 0) return;
    u.cursor = at;
    if (u.sel.includes(key)) u.sel = u.sel.filter((k) => k !== key);
    else if (u.sel.length >= 5) {
      g.message("info", "Five is the limit: unselect a card first");
      republish();
      return;
    } else u.sel = [...u.sel, key];
    republish();
  }

  useActionHandler(async (id) => {
    const [head, rest] = id.split(":");
    const u = ui.current;
    if (id === "join") void table.join();
    else if (head === "buy") {
      u.buy = Number(rest);
      republish();
    } else if (head === "size") {
      u.size = rest as Size;
      republish();
    } else if (id === "sit") await sit();
    else if (head === "cur") {
      u.cursor = Number(rest);
      republish();
    } else if (id === "tog") {
      const v = table.view();
      const me = v && v.you !== null ? v.seats[v.you] : null;
      const card = myHand(me)[u.cursor];
      if (card) toggle(cardKey(card));
    } else if (head === "card") toggle(rest);
    else if (id === "confirm") {
      const v = table.view();
      const me = v && v.you !== null ? v.seats[v.you] : null;
      const cards = myHand(me).filter((c) => u.sel.includes(cardKey(c)));
      if (cards.length !== 5) {
        g.message("info", "Pick exactly five cards first");
        return;
      }
      await send("pick", { cards });
    } else if (id === "auto") await send("autopick");
    else if (id === "swap" || id === "keep" || id === "check" || id === "call" || id === "fold") await send(id);
    else if (id === "raise") {
      const v = table.view();
      if (!v) return;
      await send("raise", { amount: raiseTo(v, u.size) });
    } else if (head === "lead") await send("lead", { suit: rest });
  });

  return null;
}
