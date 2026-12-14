// collection-owners.mjs — 「這件物品是哪本收藏圖鑑的哪一格」的對照表（單一來源）
//
// 用途：兌換清單要標出「這件是收藏品、你有沒有」時，前端得知道兩件事——
//   ① 進度存在哪個 localStorage key（storageKey）
//   ② 那本圖鑑用什麼格式記這一格（keyOf 的輸出）
// 兩者都必須與該收藏頁的實際設定**逐字一致**，否則讀不到進度，而且**不會報錯**：
// 畫面只會安靜地把你已經有的東西算成「還缺」。
//
// ⚠ 2026-11-23 抽出來之前，這張表寫在 build-gold-saucer.mjs 裡，幻卡的 storageKey 寫成
//   "ffxiv_triple_triad_owned"——幻卡頁實際用的是 "ffxiv_triadcards_owned"。金碟頁 36 張
//   幻卡從上線起就永遠顯示「還沒有」。`validate-currency-shop.mjs` 現在會逐頁比對原始碼。
//
// keyOf **不統一格式**：多數頁是 'id:<id>'（collection-tracker 的預設）、寵物頁是純數字、
// 臉部配件是 'glasses:<款式 id>'。那是使用者的存檔鍵，改它會動到進度（知識庫 §2.5）。
//
// 用法：
//   import { loadCollectionOwners } from "./lib/collection-owners.mjs";
//   const owner = await loadCollectionOwners({ root: ROOT, offline });
//   owner.get(itemId)  // → { collection, label, path, storageKey, key, name, patch, all } 或 undefined
//
// 不收的：成就、討伐筆記這類不是「一件道具解鎖一格」的。
//
// ⚠ 髮型 2026-12-13 才補進來：舊註解寫「hairstyles.json 沒有解鎖道具 id 所以不收」，但它的 `id`
//   **就是**樣式書的道具 id（44/44，名稱也逐字相同）——只是欄位不叫 itemId。所以那之前貨幣頁、
//   金碟頁、市場頁用途區的收藏缺口都沒算髮型，副本圖鑑則自己抄了一份對照（現在也改吃這份）。
//   沒有 itemId 欄位的圖鑑用 `itemOf` 指明道具 id 在哪一欄。
//
// ⚠ **一件道具解鎖好幾格**（2026-12-14 量到：只有表情，已開放的 9 件——「演技教材・雀躍」一次給
//   雀躍 1～5、四色陸行鳥之筆、戰隊演武正／逆…）：`key`／`name`／`patch` 是**資料裡最後一格**
//   （歷來如此，金碟、貨幣、用途區、NPC 商店目錄、副本圖鑑的資料都是照它產的，不動它）；
//   **`all` 是全部的格** `[{ key, name, patch }]`（依資料順序）。只看 `key` 判斷「有沒有」的話，
//   標了雀躍 1 沒標雀躍 5 的人會被說成「還沒有」——新寫的請用 `all`（市場頁物品詳情的
//   `build-collection-items.mjs` 已改用）。
//   **寫進前端資料的鍵用 `ownKey`**（2026-12-14 第八輪 §5-4）：台服已開放的格只有一格＝字串、
//   好幾格＝陣列（依資料順序）。前端 `CollectionOwned` 的 `has()` 遇到陣列＝**任何一格標了就算有**
//   （用了道具就全部解鎖，使用者只是沒逐格標——兌換清單問的是「還要不要換」，標了看書的人不該被叫去
//   再換一本），連結用 `CollectionOwned.firstKey()`。金碟、貨幣變現、用途層、NPC 商店目錄、副本掉落都走它。

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { loadCardMap } from "./triple-triad-map.mjs";

// 以解鎖道具 itemId 對應的圖鑑。path 是站內相對路徑（不含開頭的 /）。
export const COLLECTIONS = [
  { file: "mounts", label: "坐騎", path: "collections/mounts/", storageKey: "ffxiv_mounts_owned", keyOf: (e) => "id:" + e.id },
  { file: "minions", label: "寵物", path: "minions/", storageKey: "ffxiv_minions_owned", keyOf: (e) => String(e.id) },
  { file: "orchestrion", label: "樂譜", path: "collections/orchestrion/", storageKey: "ffxiv_orchestrion_owned", keyOf: (e) => "id:" + e.id },
  { file: "barding", label: "鳥鞍", path: "collections/barding/", storageKey: "ffxiv_barding_owned", keyOf: (e) => "id:" + e.id },
  { file: "emotes", label: "表情", path: "collections/emotes/", storageKey: "ffxiv_emotes_owned", keyOf: (e) => "id:" + e.id },
  { file: "ornaments", label: "時尚配飾", path: "collections/ornaments/", storageKey: "ffxiv_ornaments_owned", keyOf: (e) => "id:" + e.id },
  // 臉部配件與時尚配飾同一頁、同一個 storageKey，靠前綴分開（collections/ornaments/index.html 的 keyOf）
  { file: "facewear", label: "時尚配飾", path: "collections/ornaments/", storageKey: "ffxiv_ornaments_owned", keyOf: (e) => "glasses:" + e.id },
  // 髮型的 id 就是樣式書道具 id（見檔頭）
  { file: "hairstyles", label: "髮型", path: "collections/hairstyles/", storageKey: "ffxiv_hairstyles_owned", keyOf: (e) => "id:" + e.id, itemOf: (e) => e.id },
];

// 幻卡沒有 itemId 欄位，走可證對照（Item.AdditionalData → TripleTriadCard，§4.10）
export const TRIAD = { file: "triple-triad", label: "幻卡", path: "collections/triple-triad/", storageKey: "ffxiv_triadcards_owned", keyOf: (c) => "id:" + c.id };

/**
 * @returns Map<itemId, { collection, label, path, storageKey, key, name, patch, all, ownKey }>
 */
export async function loadCollectionOwners({ root, offline = false } = {}) {
  const DATA = join(root, "data");
  const owner = new Map();
  for (const c of COLLECTIONS) {
    const db = JSON.parse(await readFile(join(DATA, `${c.file}.json`), "utf8")).data;
    for (const e of db) {
      const itemId = c.itemOf ? c.itemOf(e) : e.itemId;
      if (!itemId) continue;
      const cell = { key: c.keyOf(e), name: e.name, patch: e.patch ?? null };
      const prev = owner.get(itemId);
      const all = prev && prev.path === c.path ? [...prev.all, cell] : [cell];
      owner.set(itemId, { collection: c.file, label: c.label, path: c.path, storageKey: c.storageKey, ...cell, all });
    }
  }
  const cardMap = await loadCardMap({ root, cache: join(root, "out_data/cache/tt-card-items.json"), offline });
  const triad = JSON.parse(await readFile(join(DATA, "triple-triad.json"), "utf8")).data;
  const triadById = new Map(triad.map((c) => [c.id, c]));
  for (const [card, itemId] of cardMap.cardToItem) {
    const c = triadById.get(card);
    if (!c) continue;
    const cell = { key: TRIAD.keyOf(c), name: c.name, patch: c.patch ?? null };
    owner.set(itemId, { collection: TRIAD.file, label: TRIAD.label, path: TRIAD.path, storageKey: TRIAD.storageKey, ...cell, all: [cell] });
  }
  // ownKey：台服已開放的格（patch ≤ gamePatch）的鍵；一格＝字串、好幾格＝陣列。一格都沒開放的照舊給 key
  const gp = JSON.parse(await readFile(join(DATA, "_meta.json"), "utf8")).gamePatch;
  for (const o of owner.values()) {
    const keys = o.all.filter((c) => isReleased(c.patch, gp)).map((c) => c.key);
    o.ownKey = keys.length > 1 ? keys : keys.length ? keys[0] : o.key;
  }
  return owner;
}

const pnum = (p) => { const m = String(p ?? "").match(/^(\d+)\.(\d+)/); return m ? parseFloat(m[1] + "." + m[2].padEnd(2, "0")) : null; };
/** patch 沒填的當成已開放（舊資料）；"7.25" 與 "7.3" 依小數比（7.25 < 7.30） */
export const isReleased = (patch, gamePatch) => pnum(patch) == null || pnum(patch) <= pnum(gamePatch);

/** 前端用的精簡形狀（金碟頁與貨幣變現排行共用同一種 `own` 欄位）。`k` 可能是陣列，見檔頭 */
export const ownField = (o) => ({ c: o.collection, label: o.label, path: o.path, sk: o.storageKey, k: o.ownKey });
