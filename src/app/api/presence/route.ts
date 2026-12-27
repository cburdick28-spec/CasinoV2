import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { all, get, run } from "@/lib/db";
import { parseAvatar } from "@/lib/avatar";
import { currentBuzz, slurText } from "@/lib/drinks";

const STALE_MS = 6000;
const MAX_PLAYERS = 40;
const SAY_VISIBLE_MS = 8000;
const SAY_MIN_GAP_MS = 1000;
const SAY_MAX = 80;

/** Strip control/invisible characters, collapse whitespace, cap the length. */
function cleanSay(v: unknown): string {
  if (typeof v !== "string") return "";
  return v
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, SAY_MAX);
}

interface Row {
  user_id: number;
  username: string;
  avatar: string;
  x: number;
  z: number;
  yaw: number;
  seated: string;
  say: string;
  say_at: number;
}

/**
 * Online presence without websockets or a third-party realtime service: each client posts its own pose
 * a few times a second and gets back everyone else seen in the last few seconds. Plain Postgres (Neon),
 * so it works on Vercel's serverless functions.
 */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not logged in" }, { status: 401 });
  const b = await req.json().catch(() => null);
  const num = (v: unknown, lim: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(-lim, Math.min(lim, v)) : 0);
  const seated = typeof b?.seated === "string" ? b.seated.replace(/[^a-z-]/g, "").slice(0, 24) : "";
  const now = Date.now();

  await run(
    `INSERT INTO presence (user_id, x, z, yaw, seated, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET x = EXCLUDED.x, z = EXCLUDED.z, yaw = EXCLUDED.yaw, seated = EXCLUDED.seated, updated_at = EXCLUDED.updated_at`,
    [user.id, num(b?.x, 200), num(b?.z, 200), num(b?.yaw, 100), seated, now],
  );
  let say = cleanSay(b?.say);
  if (say) {
    // Chat gets slurry when you're buzzed (only players who switched drinks on can be).
    const d = await get<{ drinks_enabled: number; buzz: number; buzz_at: number }>("SELECT drinks_enabled, buzz, buzz_at FROM users WHERE id = ?", [user.id]);
    if (d?.drinks_enabled === 1) say = slurText(say, currentBuzz(d.buzz, d.buzz_at, now), Math.random, SAY_MAX);
  }
  // At most one message per second per player, enforced here as well as in the client.
  if (say) await run("UPDATE presence SET say = ?, say_at = ? WHERE user_id = ? AND say_at <= ?", [say, now, user.id, now - SAY_MIN_GAP_MS]);
  const rows = await all<Row>(
    `SELECT p.user_id, u.username, u.avatar, p.x, p.z, p.yaw, p.seated, p.say, p.say_at
     FROM presence p JOIN users u ON u.id = p.user_id
     WHERE p.updated_at > ? AND p.user_id <> ? ORDER BY p.updated_at DESC LIMIT ?`,
    [now - STALE_MS, user.id, MAX_PLAYERS],
  );
  return NextResponse.json({
    players: rows.map((r) => ({
      id: r.user_id,
      name: r.username,
      avatar: parseAvatar(r.avatar),
      x: r.x,
      z: r.z,
      yaw: r.yaw,
      seated: r.seated || null,
      say: r.say_at > now - SAY_VISIBLE_MS && r.say ? r.say : null,
      sayAt: r.say_at,
    })),
  });
}
