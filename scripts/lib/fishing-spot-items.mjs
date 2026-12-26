// fishing-spot-items.mjs — 每個釣場釣得到哪些魚（台服客戶端 FishingSpot 的 Item[0]～Item[9]）
// 2026-12-26 前兩支補魚腳本各自抓國服 datamining 的 CSV、用欄位序號取值，只在有人想到時才跑，7.15 的 5 種魚因此漏了。

import { loadTcSheet } from "./tc-datamining.mjs";

/** @returns {Promise<Map<number, number[]>>} 釣場 id → 道具 id（依遊戲內順序） */
export async function fishItemsBySpot({ offline = false } = {}) {
  const rows = await loadTcSheet("FishingSpot", { offline, keepUnnamed: true, require: ["Item[0]", "Item[9]", "TerritoryType"] });
  const out = new Map();
  for (const r of rows) {
    const items = Array.from({ length: 10 }, (_, i) => +r[`Item[${i}]`] || 0).filter((x) => x > 0);
    if (items.length) out.set(r.id, items);
  }
  return out;
}
