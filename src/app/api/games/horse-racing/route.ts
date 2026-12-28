import { NextRequest, NextResponse } from "next/server";
import { clampBet, jsonError, requireUser } from "@/lib/api";
import { addMoney, recordGame } from "@/lib/account";
import { randInt } from "@/lib/rng";
import { MAX_BET } from "@/lib/vip";
import { HORSES, runRace } from "@/lib/games/horses";

export async function GET() {
  return NextResponse.json({ horses: HORSES });
}

export async function POST(req: NextRequest) {
  const result = await requireUser();
  if ("error" in result) return result.error;
  const { user, money } = result;
  const body = await req.json().catch(() => null);
  const bet = clampBet(body?.bet, money, MAX_BET);
  const horseIdx = Number(body?.horse);
  if (bet === null) return jsonError("Invalid bet amount");
  if (!Number.isInteger(horseIdx) || horseIdx < 0 || horseIdx >= HORSES.length) {
    return jsonError("Invalid horse selection");
  }

  const { steps, finishOrder, winnerIdx } = runRace(randInt);
  const won = winnerIdx === horseIdx;
  const payout = won ? Math.floor(bet * HORSES[horseIdx].odds) : 0;

  await addMoney(user.id, payout - bet);
  await recordGame(user.id, "\u{1F407} Horse Racing", won, bet, payout);

  return NextResponse.json({
    steps,
    finishOrder,
    winnerIdx,
    won,
    payout,
    balance: await addMoney(user.id, 0),
  });
}
