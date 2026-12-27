import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { get, run } from "@/lib/db";

/** Per-player switches. Right now just the bar in the 3D casino, which is off until the player turns it on. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not logged in" }, { status: 401 });
  const row = await get<{ drinks_enabled: number }>("SELECT drinks_enabled FROM users WHERE id = ?", [user.id]);
  return NextResponse.json({ drinksEnabled: row?.drinks_enabled === 1 });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not logged in" }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (typeof body?.drinksEnabled !== "boolean") return NextResponse.json({ error: "Nothing to change" }, { status: 400 });
  if (body.drinksEnabled) {
    // The client shows the warning first; the server insists the player said they read it.
    if (body.acknowledged !== true) return NextResponse.json({ error: "Please read and accept the warning first" }, { status: 400 });
    await run("UPDATE users SET drinks_enabled = 1 WHERE id = ?", [user.id]);
  } else {
    // Turning it off also sobers you up straight away.
    await run("UPDATE users SET drinks_enabled = 0, buzz = 0, drinks_session = 0, buzz_at = ? WHERE id = ?", [Date.now(), user.id]);
  }
  return NextResponse.json({ drinksEnabled: body.drinksEnabled });
}
