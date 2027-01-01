import * as THREE from "three";

/**
 * Canvas textures for the extra accessories (lounge rugs, hanging banners, wall clocks). Same idea as rooms/textures.ts:
 * painted once, lazily, on the client, and cached at module level so a re-mount never repaints anything.
 */
type G = CanvasRenderingContext2D;
const cache = new Map<string, THREE.CanvasTexture>();

function tex(key: string, w: number, h: number, draw: (g: G, w: number, h: number) => void, opts: { repeat?: boolean } = {}): THREE.CanvasTexture {
  const hit = cache.get(key);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (opts.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  cache.set(key, t);
  return t;
}

const SUITS = ["\u2660", "\u2665", "\u2666", "\u2663"] as const;
export type Suit = 0 | 1 | 2 | 3;

function diamond(g: G, x: number, y: number, rx: number, ry: number) {
  g.beginPath();
  g.moveTo(x, y - ry);
  g.lineTo(x + rx, y);
  g.lineTo(x, y + ry);
  g.lineTo(x - rx, y);
  g.closePath();
}

/** A woven lounge rug, 4.4 x 6.6 m: burgundy field, a gold border of diamonds, a big medallion with the four suits. */
export function loungeRug() {
  return tex("acc-lounge-rug", 512, 768, (g, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    g.fillStyle = "#e8d2a0";
    g.fillRect(0, 0, w, h);
    // fringe at both short ends
    g.strokeStyle = "#b99a62";
    g.lineWidth = 2;
    for (let x = 6; x < w; x += 8) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, 22);
      g.moveTo(x, h - 22);
      g.lineTo(x, h);
      g.stroke();
    }
    const body = { x: 0, y: 22, w, h: h - 44 };
    g.fillStyle = "#3a0f1c";
    g.fillRect(body.x, body.y, body.w, body.h);
    // border bands
    g.strokeStyle = "#e3b15c";
    g.lineWidth = 6;
    g.strokeRect(14, body.y + 14, w - 28, body.h - 28);
    g.lineWidth = 2;
    g.strokeRect(26, body.y + 26, w - 52, body.h - 52);
    g.fillStyle = "#7d2638";
    g.fillRect(34, body.y + 34, w - 68, body.h - 68);
    // diamonds walking round the border
    g.fillStyle = "#e3b15c";
    for (let x = 60; x < w - 40; x += 44) {
      diamond(g, x, body.y + 20, 8, 8);
      g.fill();
      diamond(g, x, body.y + body.h - 20, 8, 8);
      g.fill();
    }
    for (let y = body.y + 60; y < body.y + body.h - 40; y += 44) {
      diamond(g, 20, y, 8, 8);
      g.fill();
      diamond(g, w - 20, y, 8, 8);
      g.fill();
    }
    // field: a lattice of fine lines
    g.save();
    g.beginPath();
    g.rect(34, body.y + 34, w - 68, body.h - 68);
    g.clip();
    g.strokeStyle = "rgba(227,177,92,0.22)";
    g.lineWidth = 1.5;
    for (let k = -h; k < w + h; k += 40) {
      g.beginPath();
      g.moveTo(k, 0);
      g.lineTo(k + h, h);
      g.moveTo(k, h);
      g.lineTo(k + h, 0);
      g.stroke();
    }
    g.restore();
    // medallion
    const ring = (rx: number, ry: number, fill: string, stroke?: string) => {
      g.beginPath();
      g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      g.fillStyle = fill;
      g.fill();
      if (stroke) {
        g.strokeStyle = stroke;
        g.lineWidth = 4;
        g.stroke();
      }
    };
    ring(190, 250, "#2a0a14", "#e3b15c");
    ring(168, 226, "#5a1a2c");
    ring(120, 168, "#0f3a2a", "#e3b15c");
    g.fillStyle = "#e3b15c";
    diamond(g, cx, cy, 96, 140);
    g.lineWidth = 3;
    g.strokeStyle = "#e3b15c";
    g.stroke();
    g.fillStyle = "#0f3a2a";
    diamond(g, cx, cy, 86, 128);
    g.fill();
    g.font = "bold 140px serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = "#e3b15c";
    g.fillText("\u2665", cx, cy + 6);
    g.font = "bold 64px serif";
    SUITS.forEach((s, i) => {
      g.fillStyle = i % 2 ? "#ff8f7a" : "#e3b15c";
      const sx = i < 2 ? -1 : 1;
      const sy = i % 2 ? -1 : 1;
      g.fillText(s, cx + sx * 88, cy + sy * 172);
    });
  });
}

const BANNER_COL: { a: string; b: string; ink: string }[] = [
  { a: "#243a78", b: "#16224a", ink: "#f2d88a" }, // spade: navy
  { a: "#a8243a", b: "#6a1426", ink: "#ffe3b0" }, // heart: crimson
  { a: "#0f7a64", b: "#0a4a3e", ink: "#f2d88a" }, // diamond: emerald
  { a: "#6a2a78", b: "#40164c", ink: "#ffd9a0" }, // club: plum
];

/** A hanging banner with a swallow-tail bottom (transparent outside the cloth): a suit in a gold roundel. 1 : 2.4 */
export function banner(suit: Suit) {
  return tex(`acc-banner-${suit}`, 256, 620, (g, w, h) => {
    const c = BANNER_COL[suit];
    g.clearRect(0, 0, w, h);
    const notch = 70;
    const cloth = () => {
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(w, 0);
      g.lineTo(w, h);
      g.lineTo(w / 2, h - notch);
      g.lineTo(0, h);
      g.closePath();
    };
    cloth();
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, c.a);
    gr.addColorStop(1, c.b);
    g.fillStyle = gr;
    g.fill();
    // woven grain
    g.save();
    cloth();
    g.clip();
    g.strokeStyle = "rgba(255,255,255,0.05)";
    g.lineWidth = 1;
    for (let y = 0; y < h; y += 5) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(w, y);
      g.stroke();
    }
    g.restore();
    // gold border that follows the tail
    g.strokeStyle = "#e3b15c";
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(12, 12);
    g.lineTo(w - 12, 12);
    g.lineTo(w - 12, h - 26);
    g.lineTo(w / 2, h - notch - 22);
    g.lineTo(12, h - 26);
    g.closePath();
    g.stroke();
    g.lineWidth = 2;
    g.strokeStyle = "rgba(255,230,170,0.6)";
    g.strokeRect(26, 26, w - 52, h - notch - 70);
    // roundel
    const cx = w / 2;
    const cy = h * 0.4;
    g.beginPath();
    g.arc(cx, cy, 86, 0, Math.PI * 2);
    g.fillStyle = "rgba(0,0,0,0.32)";
    g.fill();
    g.lineWidth = 6;
    g.strokeStyle = "#e3b15c";
    g.stroke();
    g.font = "bold 128px serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = c.ink;
    g.fillText(SUITS[suit], cx, cy + 8);
    // little crown-ish pips above and below
    g.font = "bold 34px serif";
    g.fillStyle = "#e3b15c";
    for (const dx of [-58, 0, 58]) g.fillText("\u2666", cx + dx, h * 0.18);
    for (const dx of [-58, 0, 58]) g.fillText("\u2666", cx + dx, h * 0.62);
  });
}

/** A clock face: cream dial, dark numerals, gold ring. The hands are separate meshes. */
export function clockFace() {
  return tex("acc-clock-face", 512, 512, (g, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    g.clearRect(0, 0, w, h);
    g.beginPath();
    g.arc(cx, cy, 250, 0, Math.PI * 2);
    g.fillStyle = "#f6ead0";
    g.fill();
    g.lineWidth = 10;
    g.strokeStyle = "#8a5a2c";
    g.stroke();
    g.strokeStyle = "#3a2417";
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2;
      const big = i % 5 === 0;
      g.lineWidth = big ? 8 : 3;
      g.beginPath();
      g.moveTo(cx + Math.sin(a) * (big ? 200 : 216), cy - Math.cos(a) * (big ? 200 : 216));
      g.lineTo(cx + Math.sin(a) * 236, cy - Math.cos(a) * 236);
      g.stroke();
    }
    g.fillStyle = "#3a2417";
    g.font = "bold 58px Georgia, serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    for (let i = 1; i <= 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      g.fillText(String(i), cx + Math.sin(a) * 158, cy - Math.cos(a) * 158 + 3);
    }
    g.font = "bold 34px serif";
    g.fillStyle = "#a8243a";
    g.fillText("\u2665", cx, cy + 86);
    g.fillText("\u2660", cx, cy - 86);
  });
}
