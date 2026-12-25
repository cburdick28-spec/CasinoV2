/**
 * Avatars: a body (skin, hair/shirt/pants colours) plus one item per slot. Items are bought with casino money;
 * free "starter" items cost 0. The same file runs in the browser (shop UI, 3D model) and on the server (validation).
 */
export type Slot = "hairStyle" | "top" | "bottom" | "shoes" | "hat" | "glasses" | "neck" | "back" | "aura";

export interface ShopItem {
  id: string;
  slot: Slot;
  name: string;
  price: number;
}

export const SLOTS: { slot: Slot; label: string }[] = [
  { slot: "hairStyle", label: "Hair" },
  { slot: "hat", label: "Hats" },
  { slot: "glasses", label: "Eyewear" },
  { slot: "top", label: "Tops" },
  { slot: "bottom", label: "Bottoms" },
  { slot: "shoes", label: "Shoes" },
  { slot: "neck", label: "Neck" },
  { slot: "back", label: "Back" },
  { slot: "aura", label: "Effects" },
];

const i = (slot: Slot, id: string, name: string, price: number): ShopItem => ({ id, slot, name, price });

export const CATALOG: ShopItem[] = [
  i("hairStyle", "bald", "Bald", 0),
  i("hairStyle", "short", "Short", 0),
  i("hairStyle", "long", "Long", 0),
  i("hairStyle", "spiky", "Spiky", 0),
  i("hairStyle", "ponytail", "Ponytail", 150),
  i("hairStyle", "bun", "Top bun", 150),
  i("hairStyle", "mohawk", "Mohawk", 300),
  i("hairStyle", "afro", "Afro", 400),

  i("hat", "none", "No hat", 0),
  i("hat", "cap", "Baseball cap", 150),
  i("hat", "beanie", "Beanie", 200),
  i("hat", "cowboy", "Cowboy hat", 600),
  i("hat", "headphones", "Headphones", 900),
  i("hat", "tophat", "Top hat", 1500),
  i("hat", "wizard", "Wizard hat", 3000),
  i("hat", "halo", "Halo", 8000),
  i("hat", "crown", "Gold crown", 25000),

  i("glasses", "none", "No glasses", 0),
  i("glasses", "round", "Round specs", 150),
  i("glasses", "shades", "Shades", 400),
  i("glasses", "monocle", "Monocle", 1200),
  i("glasses", "visor", "Neon visor", 4000),

  i("top", "tee", "T-shirt", 0),
  i("top", "hoodie", "Hoodie", 300),
  i("top", "varsity", "Varsity jacket", 800),
  i("top", "bomber", "Bomber jacket", 1200),
  i("top", "suit", "Suit jacket", 3000),
  i("top", "tux", "Tuxedo", 7500),
  i("top", "gold", "Golden jacket", 40000),

  i("bottom", "pants", "Pants", 0),
  i("bottom", "shorts", "Shorts", 100),
  i("bottom", "joggers", "Joggers", 250),
  i("bottom", "cargo", "Cargo pants", 500),
  i("bottom", "slacks", "Suit trousers", 1000),

  i("shoes", "sneakers", "Sneakers", 0),
  i("shoes", "boots", "Boots", 300),
  i("shoes", "dress", "Dress shoes", 800),
  i("shoes", "lightup", "Light-up kicks", 2500),
  i("shoes", "goldshoes", "Golden shoes", 15000),

  i("neck", "none", "Nothing", 0),
  i("neck", "scarf", "Scarf", 250),
  i("neck", "bowtie", "Bow tie", 400),
  i("neck", "tie", "Necktie", 400),
  i("neck", "chain", "Gold chain", 3500),
  i("neck", "medal", "Champion medal", 12000),

  i("back", "none", "Nothing", 0),
  i("back", "backpack", "Backpack", 300),
  i("back", "cape", "Hero cape", 2000),
  i("back", "jetpack", "Jetpack", 6000),
  i("back", "wings", "Angel wings", 20000),

  i("aura", "none", "No effect", 0),
  i("aura", "sparkles", "Sparkles", 3000),
  i("aura", "ring", "Neon ring", 6000),
  i("aura", "flames", "Flames", 15000),
];

export const ITEM_BY_ID: Record<string, ShopItem> = Object.fromEntries(CATALOG.map((it) => [it.id, it]));
export const itemsFor = (slot: Slot) => CATALOG.filter((c) => c.slot === slot);

/* ------------------------------- daily deals -------------------------------- */

export interface Deal {
  id: string;
  /** Fraction taken off the normal price (0.4 = 40% off). */
  off: number;
  /** Price you pay today. */
  price: number;
}

const DAY_MS = 86_400_000;
export const dealsEndAt = (now = Date.now()) => (Math.floor(now / DAY_MS) + 1) * DAY_MS;

// Small seeded PRNG (mulberry32) so server and client agree on a day's picks without storing anything.
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Four discounted items that rotate every UTC midnight: two cheap, one mid-range, one high-end. */
export function dailyDeals(now = Date.now()): Deal[] {
  const rand = rng(Math.floor(now / DAY_MS) * 2654435761);
  const paid = CATALOG.filter((i) => i.price > 0);
  const bands = [
    { min: 100, max: 600, off: 0.5 },
    { min: 100, max: 1000, off: 0.4 },
    { min: 1000, max: 5000, off: 0.3 },
    { min: 5000, max: 30000, off: 0.25 },
  ];
  const taken = new Set<string>();
  const out: Deal[] = [];
  for (const b of bands) {
    const pool = paid.filter((i) => i.price >= b.min && i.price <= b.max && !taken.has(i.id));
    if (!pool.length) continue;
    const it = pool[Math.floor(rand() * pool.length)];
    taken.add(it.id);
    out.push({ id: it.id, off: b.off, price: Math.max(1, Math.round(it.price * (1 - b.off))) });
  }
  return out;
}

/** What an item costs right now (sale price when it is one of today's deals). */
export function priceNow(item: ShopItem, now = Date.now()): number {
  return dailyDeals(now).find((d) => d.id === item.id)?.price ?? item.price;
}

export type Rarity = "starter" | "common" | "rare" | "epic" | "legendary";
export function rarityOf(price: number): Rarity {
  if (price <= 0) return "starter";
  if (price < 1000) return "common";
  if (price < 5000) return "rare";
  if (price < 15000) return "epic";
  return "legendary";
}
export const RARITY_COLOR: Record<Rarity, string> = {
  starter: "#9aa0ad",
  common: "#6fd08a",
  rare: "#4aa3ff",
  epic: "#b36bff",
  legendary: "#f2c14e",
};

export interface AvatarConfig {
  skin: string;
  hair: string;
  shirt: string;
  pants: string;
  hairStyle: string;
  top: string;
  bottom: string;
  shoes: string;
  hat: string;
  glasses: string;
  neck: string;
  back: string;
  aura: string;
}

export const SKIN_TONES = ["#f7d7c0", "#e8b894", "#c98f65", "#9a6540", "#6b4328", "#3f2a1c"];
export const CLOTHING = ["#c1273a", "#e8793a", "#f2c14e", "#3fa66b", "#2f8fd8", "#6a4fd0", "#d94fa0", "#2b2f3a", "#e9e9ef"];
export const HAIR_COLORS = ["#16110d", "#4a2c17", "#8a5a2b", "#d9b36a", "#b5392b", "#9aa0ad", "#6a4fd0", "#2f8fd8", "#3fd0a0", "#e8e8f0"];

export const FREE_DEFAULTS: Record<Slot, string> = {
  hairStyle: "short",
  top: "tee",
  bottom: "pants",
  shoes: "sneakers",
  hat: "none",
  glasses: "none",
  neck: "none",
  back: "none",
  aura: "none",
};

export const DEFAULT_AVATAR: AvatarConfig = {
  skin: SKIN_TONES[1],
  hair: HAIR_COLORS[1],
  shirt: CLOTHING[0],
  pants: CLOTHING[7],
  ...FREE_DEFAULTS,
};

const HEX = /^#[0-9a-fA-F]{6}$/;
const hex = (v: unknown, d: string) => (typeof v === "string" && HEX.test(v) ? v.toLowerCase() : d);

// Avatars saved before the shop existed used numeric hair styles and hats.
const LEGACY_HAIR = ["bald", "short", "long", "spiky"];
const LEGACY_HAT = ["none", "tophat", "cap", "crown"];

function item(slot: Slot, v: unknown, legacy?: string[]): string {
  const id = typeof v === "number" && legacy ? legacy[v] : v;
  if (typeof id === "string" && ITEM_BY_ID[id]?.slot === slot) return id;
  return FREE_DEFAULTS[slot];
}

/**
 * Cleans untrusted input. With `owned`, any paid item the player doesn't own falls back to the free default
 * (server-side check, so nobody can equip something they haven't bought).
 */
export function sanitizeAvatar(raw: unknown, owned?: ReadonlySet<string>): AvatarConfig {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: AvatarConfig = {
    skin: hex(o.skin, DEFAULT_AVATAR.skin),
    hair: hex(o.hair, DEFAULT_AVATAR.hair),
    shirt: hex(o.shirt, DEFAULT_AVATAR.shirt),
    pants: hex(o.pants, DEFAULT_AVATAR.pants),
    hairStyle: item("hairStyle", o.hairStyle, LEGACY_HAIR),
    top: item("top", o.top),
    bottom: item("bottom", o.bottom),
    shoes: item("shoes", o.shoes),
    hat: item("hat", o.hat, LEGACY_HAT),
    glasses: item("glasses", o.glasses),
    neck: item("neck", o.neck),
    back: item("back", o.back),
    aura: item("aura", o.aura),
  };
  if (owned) {
    for (const { slot } of SLOTS) {
      const it = ITEM_BY_ID[out[slot]];
      if (it && it.price > 0 && !owned.has(it.id)) out[slot] = FREE_DEFAULTS[slot];
    }
  }
  return out;
}

export function parseAvatar(text: string | null | undefined, owned?: ReadonlySet<string>): AvatarConfig {
  if (!text) return DEFAULT_AVATAR;
  try {
    return sanitizeAvatar(JSON.parse(text), owned);
  } catch {
    return DEFAULT_AVATAR;
  }
}

/** Slots whose equipped item costs money the player hasn't paid. */
export function unownedEquipped(a: AvatarConfig, owned: ReadonlySet<string>): ShopItem[] {
  return SLOTS.map(({ slot }) => ITEM_BY_ID[a[slot]]).filter((it) => it && it.price > 0 && !owned.has(it.id));
}
