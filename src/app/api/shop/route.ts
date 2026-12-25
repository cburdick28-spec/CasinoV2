import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { all, get, run } from "@/lib/db";
import { effectiveMoney, isDevAccount } from "@/lib/account";
import { ITEM_BY_ID, dailyDeals, dealsEndAt, parseAvatar, priceNow } from "@/lib/avatar";
import { getOwnedItems } from "@/lib/shop";

/** The player's wardrobe: what they own, their balance and the avatar they currently wear. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not logged in" }, { status: 401 });
  const owned = await getOwnedItems(user.id);
  const row = await get<{ avatar: string }>("SELECT avatar FROM users WHERE id = ?", [user.id]);
  return NextResponse.json({
    owned: [...owned],
    money: effectiveMoney(user),
    avatar: parseAvatar(row?.avatar, user.is_dev === 1 ? undefined : owned),
    deals: dailyDeals(),
    dealsEndAt: dealsEndAt(),
  });
}

/** Buy one item. Money is taken with a guarded UPDATE so two quick clicks can never overspend or double-buy. */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not logged in" }, { status: 401 });
  const body = await req.json().catch(() => null);
  const item = typeof body?.itemId === "string" ? ITEM_BY_ID[body.itemId] : undefined;
  if (!item) return NextResponse.json({ error: "Unknown item" }, { status: 400 });
  if (item.price <= 0) return NextResponse.json({ error: "That item is free" }, { status: 400 });

  // The server decides the price. If a deal ended between the page loading and the click, tell the player instead of
  // quietly charging more than they saw.
  const price = priceNow(item);
  const expected = typeof body?.price === "number" ? body.price : price;
  if (price > expected) {
    return NextResponse.json({ error: `That deal just ended, it now costs $${price.toLocaleString()}`, deals: dailyDeals(), dealsEndAt: dealsEndAt() }, { status: 409 });
  }

  // Claim ownership first: a second request for the same item gets no row back and is refused.
  const claimed = await all<{ item_id: string }>(
    "INSERT INTO avatar_items (user_id, item_id, acquired_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING RETURNING item_id",
    [user.id, item.id, Date.now()],
  );
  if (claimed.length === 0) return NextResponse.json({ error: "You already own this" }, { status: 409 });

  if (!isDevAccount(user)) {
    const paid = await all<{ money: number }>(
      "UPDATE users SET money = money - ? WHERE id = ? AND money >= ? RETURNING money",
      [price, user.id, price],
    );
    if (paid.length === 0) {
      await run("DELETE FROM avatar_items WHERE user_id = ? AND item_id = ?", [user.id, item.id]);
      return NextResponse.json({ error: "Not enough money" }, { status: 402 });
    }
  }
  const owned = await getOwnedItems(user.id);
  const fresh = await get<{ money: number }>("SELECT money FROM users WHERE id = ?", [user.id]);
  return NextResponse.json({ owned: [...owned], money: isDevAccount(user) ? effectiveMoney(user) : (fresh?.money ?? 0) });
}
