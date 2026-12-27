"use client";

import * as THREE from "three";
import { useEffect, useMemo, useState } from "react";
import { Boxes, hdr, neonFrame, type BoxSpec } from "./kit";

/** One row of GET /api/leaderboard. */
export interface BoardRow {
  username: string;
  money: number;
  vip: { name: string; emoji: string; color: string };
  gamesWon: number;
  gamesPlayed: number;
}

const W = 5.0;
const H = 3.6;
const CW = 1500;
const CH = Math.round((CW * H) / W);
const ROWS = 10;
const REFRESH_MS = 30_000;
const FONT = '"Trebuchet MS","Segoe UI",Arial,sans-serif';
const MEDAL = ["#ffd45a", "#d7dde6", "#d98a4a"];

/** Tells three the canvas changed (kept out of the effect body so the React Compiler lint sees a plain call). */
const markDirty = (t: THREE.Texture) => {
  t.needsUpdate = true;
};

const money = (n: number) => n.toLocaleString("en-US");

function fit(g: CanvasRenderingContext2D, text: string, max: number) {
  if (g.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && g.measureText(t + "…").width > max) t = t.slice(0, -1);
  return t + "…";
}

function coin(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  g.fillStyle = "#f0b429";
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = "#8a5a00";
  g.lineWidth = r * 0.18;
  g.stroke();
  g.fillStyle = "#fff3b0";
  g.beginPath();
  g.arc(x, y, r * 0.55, 0, Math.PI * 2);
  g.fill();
}

function crown(g: CanvasRenderingContext2D, cx: number, cy: number, s: number) {
  g.fillStyle = "#ffd45a";
  g.strokeStyle = "#7a4d00";
  g.lineWidth = s * 0.06;
  g.beginPath();
  g.moveTo(cx - s, cy + s * 0.55);
  g.lineTo(cx - s * 1.05, cy - s * 0.55);
  g.lineTo(cx - s * 0.5, cy);
  g.lineTo(cx, cy - s * 0.8);
  g.lineTo(cx + s * 0.5, cy);
  g.lineTo(cx + s * 1.05, cy - s * 0.55);
  g.lineTo(cx + s, cy + s * 0.55);
  g.closePath();
  g.fill();
  g.stroke();
  g.fillStyle = "#e0553a";
  g.beginPath();
  g.arc(cx, cy + s * 0.18, s * 0.14, 0, Math.PI * 2);
  g.fill();
}

/** Paints the whole board face. Cheap enough to redo every refresh (one 1500x1080 canvas). */
function paint(g: CanvasRenderingContext2D, rows: BoardRow[] | null, me: string | null, failed: boolean) {
  const bg = g.createLinearGradient(0, 0, 0, CH);
  bg.addColorStop(0, "#1d1030");
  bg.addColorStop(1, "#0d0716");
  g.fillStyle = bg;
  g.fillRect(0, 0, CW, CH);

  // header
  g.textBaseline = "middle";
  g.textAlign = "center";
  g.shadowColor = "#ffb347";
  g.shadowBlur = 26;
  g.fillStyle = "#ffd45a";
  g.font = `900 92px ${FONT}`;
  g.fillText("HIGH ROLLERS", CW / 2, 88);
  g.shadowBlur = 0;
  crown(g, 150, 88, 46);
  crown(g, CW - 150, 88, 46);
  g.fillStyle = "rgba(255,255,255,0.55)";
  g.font = `600 30px ${FONT}`;
  g.fillText("richest players on the floor, live", CW / 2, 152);
  g.fillStyle = "rgba(255,212,90,0.5)";
  g.fillRect(90, 184, CW - 180, 4);

  if (!rows) {
    g.fillStyle = "rgba(255,255,255,0.7)";
    g.font = `700 54px ${FONT}`;
    g.fillText(failed ? "Board is offline right now" : "Counting the chips…", CW / 2, CH / 2 + 40);
    return;
  }
  if (rows.length === 0) {
    g.fillStyle = "rgba(255,255,255,0.7)";
    g.font = `700 54px ${FONT}`;
    g.fillText("No one on the board yet. Be the first.", CW / 2, CH / 2 + 40);
    return;
  }

  const top = 205;
  const rh = (CH - top - 40) / ROWS;
  rows.slice(0, ROWS).forEach((r, i) => {
    const y = top + i * rh;
    const cy = y + rh / 2;
    const mine = me !== null && r.username.toLowerCase() === me.toLowerCase();
    if (mine) {
      g.fillStyle = "rgba(125,249,168,0.18)";
      g.fillRect(70, y + 3, CW - 140, rh - 6);
      g.strokeStyle = "#7df9a8";
      g.lineWidth = 3;
      g.strokeRect(70, y + 3, CW - 140, rh - 6);
    } else if (i % 2 === 0) {
      g.fillStyle = "rgba(255,255,255,0.045)";
      g.fillRect(70, y + 3, CW - 140, rh - 6);
    }
    // rank badge
    const med = MEDAL[i];
    g.fillStyle = med ?? "rgba(255,255,255,0.12)";
    g.beginPath();
    g.arc(150, cy, rh * 0.36, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = med ? "#2a1a00" : "#f2e9ff";
    g.font = `900 ${Math.round(rh * 0.42)}px ${FONT}`;
    g.textAlign = "center";
    g.fillText(String(i + 1), 150, cy + 3);
    // name
    g.textAlign = "left";
    g.fillStyle = mine ? "#b8ffd2" : "#ffffff";
    g.font = `800 ${Math.round(rh * 0.5)}px ${FONT}`;
    g.fillText(fit(g, r.username + (mine ? "  (you)" : ""), 560), 230, cy + 3);
    // vip tier
    g.fillStyle = r.vip.color;
    g.font = `700 ${Math.round(rh * 0.34)}px ${FONT}`;
    g.fillText(r.vip.name, 840, cy + 3);
    // money
    g.textAlign = "right";
    g.fillStyle = "#ffe08a";
    g.font = `900 ${Math.round(rh * 0.5)}px ${FONT}`;
    g.fillText(money(r.money), CW - 150, cy + 3);
    coin(g, CW - 150 - g.measureText(money(r.money)).width - 34, cy, rh * 0.2);
  });
}

/**
 * The leaderboard on the lobby wall behind the spawn point. It reads the same endpoint as the /leaderboard page, so the
 * numbers are the real server balances, and it repaints itself every 30 seconds while the tab is visible.
 */
export default function LeaderboardWall({ position, ry = Math.PI }: { position: [number, number, number]; ry?: number }) {
  const [rows, setRows] = useState<BoardRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [me, setMe] = useState<string | null>(null);

  const [canvas] = useState(() => {
    const c = document.createElement("canvas");
    c.width = CW;
    c.height = CH;
    return c;
  });
  const map = useMemo(() => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }, [canvas]);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const r = await fetch("/api/leaderboard", { cache: "no-store" });
        if (!r.ok) throw new Error(String(r.status));
        const d = await r.json();
        if (!alive) return;
        setRows(Array.isArray(d.leaderboard) ? d.leaderboard : []);
        setFailed(false);
      } catch {
        if (alive) setFailed(true);
      }
    };
    load();
    const id = setInterval(load, REFRESH_MS);
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => alive && setMe(d?.user?.username ?? null))
      .catch(() => {});
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  useEffect(() => {
    const g = canvas.getContext("2d");
    if (!g) return;
    paint(g, rows, me, failed);
    markDirty(map);
  }, [canvas, map, rows, me, failed]);

  useEffect(() => () => map.dispose(), [map]);

  const frame = useMemo<BoxSpec[]>(
    () => [
      { p: [0, 0, 0.04], s: [W + 0.28, H + 0.28, 0.08], c: "#e6b04f" },
      { p: [0, 0, 0.075], s: [W + 0.08, H + 0.08, 0.04], c: "#2a1630" },
    ],
    []
  );
  const glow = useMemo(() => neonFrame(W + 0.02, H + 0.02, "#ffb347", 2, 0.04, 0.1), []);

  return (
    <group position={position} rotation={[0, ry, 0]}>
      <Boxes specs={frame} roughness={0.45} />
      <Boxes specs={glow} glow />
      <mesh position={[0, 0, 0.108]}>
        <planeGeometry args={[W, H]} />
        <meshBasicMaterial map={map} toneMapped={false} color={hdr("#ffffff", 1.15)} />
      </mesh>
    </group>
  );
}
