import { all } from "./db";

export async function getOwnedItems(userId: number): Promise<Set<string>> {
  const rows = await all<{ item_id: string }>("SELECT item_id FROM avatar_items WHERE user_id = ?", [userId]);
  return new Set(rows.map((r) => r.item_id));
}
