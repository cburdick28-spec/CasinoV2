/**
 * The bar in the lobby. Everything here is a game mechanic with play money: cartoon drinks that make the screen
 * wobble, and if you push it too far you black out and wake up with a random result. Nothing here is real gambling,
 * and the settings page makes players read a warning before they can turn it on.
 *
 * Shared by the server (the only place that decides prices, buzz and the blackout roll) and the client (menu + effects).
 */

export interface Drink {
  id: string;
  name: string;
  emoji: string;
  price: number;
  /** Buzz added. Negative means it sobers you up. */
  buzz: number;
  blurb: string;
}

export const DRINKS: Drink[] = [
  { id: "water", name: "Glass of Water", emoji: "\u{1F4A7}", price: 10, buzz: -30, blurb: "Clears your head. Smart." },
  { id: "fizz", name: "Lucky Fizz", emoji: "\u{1F942}", price: 50, buzz: 25, blurb: "Light and bubbly." },
  { id: "sunset", name: "Neon Sunset", emoji: "\u{1F379}", price: 120, buzz: 35, blurb: "Sweet. Sneaky strong." },
  { id: "rush", name: "Gold Rush Shot", emoji: "\u{1F943}", price: 250, buzz: 50, blurb: "One gulp, big wobble." },
  { id: "julep", name: "Jackpot Julep", emoji: "\u{1F378}", price: 500, buzz: 70, blurb: "The bartender is smiling for a reason." },
];

export const DRINK_BY_ID: Record<string, Drink> = Object.fromEntries(DRINKS.map((d) => [d.id, d]));

/** Reaching this much buzz is a blackout. */
export const BLACKOUT_AT = 100;
/** Buzz fades by 1 point per this many ms (100 -> 0 in about 13 minutes). */
export const DECAY_MS = 8000;
/** Minimum gap between two drinks from the same player. */
export const COOLDOWN_MS = 1200;

export const currentBuzz = (buzz: number, at: number, now: number): number => Math.max(0, Math.floor(buzz) - Math.floor(Math.max(0, now - at) / DECAY_MS));

export type BlackoutOutcome = "win" | "lose" | "nothing";

export interface Blackout {
  outcome: BlackoutOutcome;
  /** Chips gained or lost (always positive; `outcome` says which way). */
  amount: number;
  /** What the player reads when they wake up. */
  text: string;
}

/**
 * The blackout roll. The odds are deliberately against the player (40% win, 45% lose, 15% nothing, with the same size
 * of swing either way), so drinking is never an exploit. More drinks in one sitting means a bigger possible swing,
 * capped at 30% of the balance so one bad night can't wipe anyone out.
 */
export function rollBlackout(balance: number, drinksThisSession: number, rand: () => number = Math.random): Blackout {
  const r = rand();
  if (balance < 1) return { outcome: "nothing", amount: 0, text: "You woke up on a couch with empty pockets. Nothing left to lose." };
  const pct = Math.min(0.3, 0.04 + 0.03 * Math.max(1, drinksThisSession)) * (0.5 + 0.5 * rand());
  const swing = Math.max(1, Math.floor(balance * pct));
  if (r < 0.4) {
    const amount = Math.max(5, swing);
    const lines = [
      `You woke up on a couch clutching a stranger's lucky chips. +$${amount.toLocaleString()}`,
      `You don't remember it, but the roulette table does. You're up $${amount.toLocaleString()}.`,
      `A dealer says you tipped nobody and won big. +$${amount.toLocaleString()}`,
    ];
    return { outcome: "win", amount, text: lines[Math.floor(rand() * lines.length)] };
  }
  if (r < 0.85) {
    const amount = Math.min(swing, Math.floor(balance));
    const lines = [
      `You woke up on a couch with lighter pockets. -$${amount.toLocaleString()}`,
      `You bought the whole bar a round. It cost you $${amount.toLocaleString()}.`,
      `Somebody "borrowed" your chips while you slept. -$${amount.toLocaleString()}`,
    ];
    return { outcome: "lose", amount, text: lines[Math.floor(rand() * lines.length)] };
  }
  return { outcome: "nothing", amount: 0, text: "You woke up on a couch. Somehow nothing changed. Lucky you." };
}

/** Text shown before the player can switch drinks on. Kept here so the page and the in-game popup say the same thing. */
export const DRINKS_WARNING = {
  title: "Before you turn on drinks",
  points: [
    "Drinks are a game feature. They are cartoon drinks that cost play money and make your screen wobbly.",
    "We do not condone drinking alcohol, especially underage drinking, or drinking until you black out. In real life blacking out is dangerous and a sign of serious harm.",
    "Nothing here is real gambling or real money. The blackout result is random, and the odds are set so you lose chips over time.",
    "If you are under the legal drinking age where you live, or this is not for you, leave it off. You can turn it off any time in Settings.",
  ],
  confirm: "I understand, turn drinks on",
};

/**
 * What your chat looks like when you're buzzed. Applied on the server (so it can't be skipped): letters stretch out
 * and the occasional hiccup sneaks in. Pure text, never longer than the chat limit.
 */
export function slurText(text: string, buzz: number, rand: () => number = Math.random, max = 80): string {
  if (buzz < 30) return text;
  const p = Math.min(0.35, buzz / 280);
  let out = "";
  for (const ch of text) {
    out += ch;
    if (/[a-zA-Z]/.test(ch) && rand() < p) out += ch.toLowerCase();
    if (/[sS]/.test(ch) && rand() < p * 0.6) out += "h";
  }
  if (buzz >= 60 && rand() < 0.5) out += " *hic*";
  return out.slice(0, max);
}
