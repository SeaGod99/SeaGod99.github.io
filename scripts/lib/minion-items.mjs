/**
 * 寵物 ↔ 解鎖道具的對照（2026-12-01）。
 *
 * 依據是遊戲自己的關聯：道具的 `ItemAction` 是「召喚寵物」（Action 853）時，
 * `ItemAction.Data[0]` 就是 `Companion` 的 row id（同坐騎笛 1322、時尚配飾 20086 那套）。
 *
 * ── 為什麼不用圖示編號配 ─────────────────────────────────────────────────────
 * 舊做法是「道具圖示 = 寵物外觀圖示 + 55000」，對大多數寵物成立，但**釣魚釣上來的寵物**
 * （堅鋼幼龜、巨蝌蚪、魔法水桶、巧兒海陸行鳥、龍之孫、魟魟）道具圖示是魚的圖示（029xxx），
 * 一直配不上：這 6 隻的 `itemId` 是 null，市場頁「補收藏」把它們當成買不到、寵物頁也沒有市場行情連結。
 * 改用這份對照後，其餘 549 列的道具 id 與舊資料逐列相同（0 筆不符）。
 *
 * ── XIVAPI 的坑：翻頁也要帶 fields ─────────────────────────────────────────
 * 搜尋 API 一頁 500 筆，召喚寵物的道具有 584 件、要翻一頁。**cursor 網址不帶 `fields` 的話，
 * 第二頁之後只回預設欄位**，`ItemAction.Data` 全是空的，而且不報錯——看起來就像「那 84 件沒有解鎖對象」。
 * 第六輪路線圖 §4 曾因此把寵物 560「幻夢」（道具 46786，剛好在第二頁）判成「沒有解鎖道具」。
 * 所以每一頁都帶 fields，並且任何一筆取不到 Data 就中止。
 *
 * 用法：
 *   const { companionToItem } = await loadMinionItems({ offline });
 *   companionToItem.get(67)  // → 6987
 * 快取在 out_data/cache/minion-items.json（不進 git），`offline: true` 時沒有快取就拋錯。
 */
import { existsSync } from "node:fs";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CACHE = join(ROOT, "out_data", "cache", "minion-items.json");
const SEARCH = "https://v2.xivapi.com/api/search";
const SUMMON_MINION = 853;

async function getJson(url) {
  for (let i = 0; ; i++) {
    const r = await fetch(url);
    if (r.ok) return r.json();
    if (r.status < 500 || i >= 2) throw new Error(`HTTP ${r.status} ${url}`);
    await new Promise((res) => setTimeout(res, 300 * (i + 1)));
  }
}

async function fetchPairs() {
  const fields = encodeURIComponent("ItemAction.Data@as(raw)");
  const query = encodeURIComponent(`ItemAction.Action=${SUMMON_MINION}`);
  const pairs = [];
  let cursor = null;
  for (;;) {
    // 翻頁的 cursor 網址也要帶 fields（見檔頭）
    const url = cursor
      ? `${SEARCH}?cursor=${cursor}&fields=${fields}&limit=500`
      : `${SEARCH}?sheets=Item&query=${query}&fields=${fields}&limit=500`;
    const d = await getJson(url);
    for (const x of d.results) {
      const comp = x.fields?.ItemAction?.fields?.["Data@as(raw)"]?.[0];
      if (comp == null) throw new Error(`道具 ${x.row_id} 取不到 ItemAction.Data——翻頁的網址有沒有帶 fields？`);
      pairs.push([comp, x.row_id]);
    }
    cursor = d.next;
    if (!cursor) break;
  }
  return pairs;
}

/**
 * 遊戲裡就沒有解鎖道具的寵物（2026-12-01 反查全部 584 件召喚寵物道具確認）。
 * `validate-data` 用它檢查「頁面上看得到的寵物都要有道具 id」——新寵物沒配上道具時會紅，
 * 那時跑 `patch-minion-item-ids.mjs --refresh`；真的沒有道具才登記到這裡。
 */
export const NO_ITEM = new Map([
  [119, "幻龍米德加爾特：沒有任何道具的 ItemAction 指向它"],
]);

/** @returns {{ companionToItem: Map<number, number>, size: number }} */
export async function loadMinionItems({ offline = false, refresh = false } = {}) {
  let pairs;
  if (!refresh && existsSync(CACHE)) {
    pairs = JSON.parse(await readFile(CACHE, "utf8"));
  } else {
    if (offline) throw new Error(`--offline 但找不到快取 ${CACHE}（先不帶 --offline 跑一次）`);
    pairs = await fetchPairs();
    await mkdir(dirname(CACHE), { recursive: true });
    await writeFile(CACHE, JSON.stringify(pairs));
  }
  const companionToItem = new Map();
  for (const [comp, item] of pairs) {
    // 一隻寵物對到兩件道具時不猜哪一件（2026-12-01 實測 0 筆），要人看過
    if (companionToItem.has(comp) && companionToItem.get(comp) !== item) {
      throw new Error(`寵物 ${comp} 對到兩件道具：${companionToItem.get(comp)}、${item}`);
    }
    companionToItem.set(comp, item);
  }
  return { companionToItem, size: pairs.length };
}
