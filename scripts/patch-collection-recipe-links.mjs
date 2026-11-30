// patch-collection-recipe-links.mjs — 收藏頁的「製作」來源補上配方（連到市場頁與製作模擬器）
//
// 第六輪路線圖 ①（2026-11-30）：寵物 36、坐騎 2、鳥鞍 39、樂譜 88 筆取得方式是「製作」，
// 其中 104 筆只有類型、樂譜那 61 筆的細節是官方說明（「道具製作 主要素材：…」）——**沒有一筆說得出哪個職業、幾級**。
// 這支替它們補 `recipe: [[配方 id, 道具 id, 職業, 等級, 星數], …]`，由共用的 CollectionTracker.sourceWhere()
// 統一畫成「🔨 製作配方：鍛造師 Lv90 ★1　看材料與成本・試做」（各頁不用改）。
//
// 規則（對不到就不接，不猜）：
//   - 只認 type === "製作" 的來源，配方來自 data/recipes.json（依成品道具 id）
//   - 道具要在 items-market.json 裡（＝有台服名、市場頁搜得到）；否則市場頁那個連結會開到空頁
//   - 職業名要是台服官方名（data/official-terms.json）——recipes.json 10-11 起已是，這裡再擋一次
//   - 一件有多個配方時全列（依等級），最多 3 個；目前 165 筆每件剛好一個
//   - 只寫在 detail 原樣不動的前提下：不改文字、不新增來源（「有配方但沒寫製作」的收藏品 11-30 量過是 0 件）
//
// 冪等：跑第二次是 0 筆變動。重建收藏資料或 recipes.json 之後再跑一次即可。
//
// 執行（repo 根目錄）：
//   node scripts/patch-collection-recipe-links.mjs           # dry-run
//   node scripts/patch-collection-recipe-links.mjs --apply   # 寫回（保留各檔原本的 minified／pretty 格式）

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data");
const apply = process.argv.includes("--apply");
const readJson = (f) => JSON.parse(readFileSync(join(DATA, f), "utf8"));

export const FILES = ["minions", "mounts", "barding", "orchestrion", "emotes", "ornaments", "hairstyles", "facewear"];
const MAX = 3;

/** 官方製作職業名：從 official-terms.json 裡收「…師」的字串（木工師…烹調師）。 */
function officialCrafters() {
  const s = JSON.stringify(readJson("official-terms.json"));
  return new Set(s.match(/[一-鿿]{2,4}師/g) || []);
}

function main() {
  const R = readJson("recipes.json");
  const byItem = new Map();
  for (const r of R.data || R) (byItem.get(r.itemId) || byItem.set(r.itemId, []).get(r.itemId)).push(r);
  const IM = readJson("items-market.json");
  const market = new Set((IM.data || []).map((x) => (Array.isArray(x) ? x[0] : x.id)));
  const jobs = officialCrafters();
  if (market.size < 40000) throw new Error(`items-market.json 只有 ${market.size} 件，欄位可能變了`);

  const stat = { add: 0, same: 0, noRecipe: 0, notMarket: 0, badJob: 0 };
  const miss = [];
  for (const f of FILES) {
    const path = join(DATA, f + ".json");
    const raw = readFileSync(path, "utf8");
    const minified = !raw.includes('\n  "');
    const db = JSON.parse(raw);
    let changed = 0;
    for (const e of db.data) {
      for (const s of e.sources || []) {
        if (s.type !== "製作") continue;
        const rs = (byItem.get(e.itemId) || []).slice().sort((a, b) => a.level - b.level || a.stars - b.stars || a.id - b.id);
        let recipe = null;
        if (!rs.length) { stat.noRecipe++; miss.push(`${f}｜${e.name}（沒有配方）`); }
        else if (!market.has(e.itemId)) { stat.notMarket++; miss.push(`${f}｜${e.name}（市場頁搜不到這件）`); }
        else if (rs.some((r) => !jobs.has(r.job))) { stat.badJob++; miss.push(`${f}｜${e.name}（職業名不是官方名：${rs.map((r) => r.job).join("、")}）`); }
        else recipe = rs.slice(0, MAX).map((r) => [r.id, e.itemId, r.job, r.level, r.stars || 0]);
        const before = JSON.stringify(s.recipe ?? null);
        if (before === JSON.stringify(recipe)) { if (recipe) stat.same++; continue; }
        if (recipe) s.recipe = recipe; else delete s.recipe;
        if (recipe) stat.add++;
        changed++;
      }
    }
    if (apply && changed) writeFileSync(path, minified ? JSON.stringify(db) + (raw.endsWith("\n") ? "\n" : "") : JSON.stringify(db, null, 2) + "\n");
    console.log(`${f.padEnd(12)} 變動 ${changed} 筆`);
  }
  console.log(`\n補上配方 ${stat.add}、已是最新 ${stat.same}；不接：沒有配方 ${stat.noRecipe}、市場頁搜不到 ${stat.notMarket}、職業名不對 ${stat.badJob}`);
  if (miss.length) console.log("  不接的：" + miss.join("　／　"));
  if (!apply) console.log("\n（dry-run，未寫入；加 --apply 才寫）");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
