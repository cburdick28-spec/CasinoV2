import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { all, get } from "@/lib/db";
import { addMoney, effectiveMoney } from "@/lib/account";
import { BLACKOUT_AT, COOLDOWN_MS, DRINKS, DRINK_BY_ID, currentBuzz, rollBlackout } from "@/lib/drinks";

interface DrinkRow {
  money: number;
  is_dev: number;
  drinks_enabled: number;
  buzz: number;
  buzz_at: number;
  drinks_session: number;
}

const COLS = "money, is_dev, drinks_enabled, buzz, buzz_at, drinks_session";

/** Menu plus where this player stands right now (settings flag, buzz, balance). */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not logged in" }, { status: 401 });
  const row = await get<DrinkRow>(`SELECT ${COLS} FROM users WHERE id = ?`, [user.id]);
  if (!row) return NextResponse.json({ error: "Not logged in" }, { status: 401 });
  const now = Date.now();
  return NextResponse.json({
    enabled: row.drinks_enabled === 1,
    buzz: row.drinks_enabled === 1 ? currentBuzz(row.buzz, row.buzz_at, now) : 0,
    serverNow: now,
    money: row.is_dev === 1 ? effectiveMoney(user) : row.money,
    menu: DRINKS,
    blackoutAt: BLACKOUT_AT,
  });
}

/**
 * Order a drink. The server owns every number: the price, how much buzz it adds, whether that tips you into a blackout
 * and what the blackout does to your chips. The UPDATE is guarded by `buzz_at` (a version stamp) and the balance, so two
 * quick clicks can never both pay for, or both count, the same buzz.
 */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not logged in" }, { status: 401 });
  const body = await req.json().catch(() => null);
  const drink = typeof body?.drinkId === "string" ? DRINK_BY_ID[body.drinkId] : undefined;
  if (!drink) return NextResponse.json({ error: "We don't serve that" }, { status: 400 });

  const row = await get<DrinkRow>(`SELECT ${COLS} FROM users WHERE id = ?`, [user.id]);
  if (!row) return NextResponse.json({ error: "Not logged in" }, { status: 401 });
  if (row.drinks_enabled !== 1) return NextResponse.json({ error: "Drinks are turned off. You can turn them on in Settings." }, { status: 403 });

  const dev = row.is_dev === 1;
  const now = Math.max(Date.now(), row.buzz_at + 1);
  if (Date.now() - row.buzz_at < COOLDOWN_MS) return NextResponse.json({ error: "Easy there, one at a time" }, { status: 429 });
  if (!dev && row.money < drink.price) return NextResponse.json({ error: "Not enough chips for that" }, { status: 402 });

  const before = currentBuzz(row.buzz, row.buzz_at, now);
  const buzz = Math.max(0, before + drink.buzz);
  // Water doesn't count as a drink; a fresh sitting (fully sober) starts the count over.
  const session = drink.buzz < 0 ? (buzz === 0 ? 0 : row.drinks_session) : (before === 0 ? 0 : row.drinks_session) + 1;

  const paid = await all<{ money: number }>(
    `UPDATE users SET money = CASE WHEN is_dev = 1 THEN money ELSE money - ? END, buzz = ?, buzz_at = ?, drinks_session = ?
     WHERE id = ? AND buzz_at = ? AND drinks_enabled = 1 AND (is_dev = 1 OR money >= ?) RETURNING money`,
    [drink.price, Math.min(BLACKOUT_AT, buzz), now, session, user.id, row.buzz_at, drink.price],
  );
  if (paid.length === 0) return NextResponse.json({ error: "Too fast, try again" }, { status: 409 });
  let money = paid[0].money;

  let blackout: ReturnType<typeof rollBlackout> | null = null;
  if (buzz >= BLACKOUT_AT) {
    blackout = dev ? { outcome: "nothing", amount: 0, text: "You woke up on a couch. Nothing changed. Dev perks." } : rollBlackout(money, session);
    const delta = blackout.outcome === "win" ? blackout.amount : blackout.outcome === "lose" ? -blackout.amount : 0;
    const after = await all<{ money: number }>(
      "UPDATE users SET money = GREATEST(0, money + ?), buzz = 0, drinks_session = 0, buzz_at = ? WHERE id = ? AND buzz_at = ? RETURNING money",
      [delta, now + 1, user.id, now],
    );
    if (after.length) money = after[0].money;
    await addMoney(user.id, 0); // runs the VIP/"broke" achievement checks on the new balance
  }

  return NextResponse.json({
    buzz: blackout ? 0 : Math.min(BLACKOUT_AT, buzz),
    session: blackout ? 0 : session,
    serverNow: Date.now(),
    money: dev ? effectiveMoney(user) : money,
    drink: { id: drink.id, name: drink.name },
    blackout,
  });
}
