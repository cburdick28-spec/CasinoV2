import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { get, run } from "@/lib/db";
import { parseAvatar, sanitizeAvatar } from "@/lib/avatar";
import { getOwnedItems } from "@/lib/shop";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not logged in" }, { status: 401 });
  const [row, owned] = await Promise.all([get<{ avatar: string }>("SELECT avatar FROM users WHERE id = ?", [user.id]), getOwnedItems(user.id)]);
  return NextResponse.json({ avatar: parseAvatar(row?.avatar, user.is_dev === 1 ? undefined : owned) });
}

/** Saves what you're wearing. Paid items you haven't bought are swapped for the free default. */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not logged in" }, { status: 401 });
  const body = await req.json().catch(() => null);
  const owned = user.is_dev === 1 ? undefined : await getOwnedItems(user.id);
  const avatar = sanitizeAvatar(body?.avatar, owned);
  await run("UPDATE users SET avatar = ? WHERE id = ?", [JSON.stringify(avatar), user.id]);
  return NextResponse.json({ avatar });
}
