// build-furniture.mjs — 產生 data/furniture.json（傢俱圖鑑，給 /tools/furniture/）
//
// 傢俱、庭具、內外裝：data/items.json 的 17 種物品分類；細分類＝台服客戶端的傢俱圖錄
//   （FurnitureCatalogItemList／YardCatalogItemList → …CatalogCategory）。圖錄沒收的多半是季節活動與獎盃，細分類記 -1。
// 可不可以染色＝客戶端 Item.DyeCount；說明＝客戶端 Item.Description（擺放數量限制寫在裡面）；取得方式＝data/item-source-types.json。
// 水族箱的魚：客戶端 AquariumFish（水質、Size＝至少要幾級水族箱，與每條魚的官方說明逐條核對，對不上就中止）。
//
// 執行（repo 根目錄）：
//   node scripts/build-furniture.mjs            # dry-run
//   node scripts/build-furniture.mjs --apply    # 寫入
//   node scripts/build-furniture.mjs --offline  # 只用快取
// items.json、item-source-types.json、recipes.json 重建後要重跑。

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { loadTcSheet } from "./lib/tc-datamining.mjs";
import { isTw } from "./lib/tw-text.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const J = (f) => JSON.parse(readFileSync(join(ROOT, "data", f), "utf8"));
const argv = process.argv.slice(2), offline = argv.includes("--offline");
const die = (m) => { console.error("✗ " + m); process.exit(1); };
const load = (n, require) => loadTcSheet(n, { offline, require, keepUnnamed: true });

// 畫面上的分區 → 物品分類。順序就是分頁順序
const AREAS = [
  ["傢俱", ["傢俱"]], ["桌台", ["桌台"]], ["桌上", ["桌上"]], ["壁掛", ["壁掛"]], ["地毯", ["地毯"]], ["庭具", ["庭具"]],
  ["內裝", ["內牆", "地板", "屋頂照明"]], ["外裝", ["房頂", "外牆", "窗戶", "房門", "房頂裝飾", "外牆裝飾", "門牌", "院牆"]],
];
const [rows, fCat, yCat, fList, yList, fish, water] = await Promise.all([
  load("Item", ["DyeCount", "Description"]), load("FurnitureCatalogCategory", ["Category"]), load("YardCatalogCategory", ["Category"]),
  load("FurnitureCatalogItemList", ["Category", "Item"]), load("YardCatalogItemList", ["Category", "Item"]), load("AquariumFish", ["AquariumWater", "Size", "Item"]), load("AquariumWater", ["Name"]),
]);
const row = new Map(rows.map((r) => [r.id, r])), items = new Map(J("items.json").data.map((x) => [x.id, x])), craft = new Set(J("recipes.json").data.map((r) => r.itemId));
const clean = (s) => String(s || "").replace(/\s*\n\s*/g, "\n").trim();

const sub = new Map();
for (const [cats, list] of [[fCat, fList], [yCat, yList]]) {
  const name = new Map(cats.map((c) => [c.id, c.Category]));
  for (const x of list) if (+x.Item) sub.set(+x.Item, name.get(+x.Category));
}
const T = J("item-source-types.json"), mask = new Map();
for (let i = 0, id = 0; i < T.d.length; i += 2) { id += T.d[i]; mask.set(id, T.d[i + 1]); }

const subs = [], data = [];
AREAS.forEach(([, cats], a) => {
  const list = [...items.values()].filter((x) => cats.includes(x.category));
  if (!list.length) die("沒有「" + cats.join("／") + "」這種物品分類了");
  for (const x of list) {
    if (!isTw(x.name)) die("沒有台服名：" + x.id);
    const r = row.get(x.id), s = cats.length > 1 ? x.category : sub.get(x.id);
    let si = -1;
    if (s) { if (!isTw(s)) die("細分類不是台服名：" + s); si = subs.indexOf(s); if (si < 0) si = subs.push(s) - 1; }
    const m = mask.get(x.id) || 0;
    data.push([x.id, x.name, a, si, +(x.icon.match(/(\d+)\.png$/) || [0, 0])[1], (+r.DyeCount ? 1 : 0) | (x.marketable ? 2 : 0) | (craft.has(x.id) ? 4 : 0), x.patch || "", m, isTw(clean(r.Description)) ? clean(r.Description) : ""]);
  }
});
data.sort((a, b) => a[2] - b[2] || (a[3] < 0) - (b[3] < 0) || a[3] - b[3] || a[0] - b[0]);

const fishes = [];
for (const f of fish) {
  const x = items.get(+f.Item);
  if (!x) continue;
  const t = clean(row.get(x.id).Description), lv = +(t.match(/可以飼養在(\d)級以上的水族箱/) || [0, 0])[1];
  if (lv !== +f.Size) die(`${x.name}：官方說明寫 ${lv} 級，AquariumFish 是 ${f.Size}`);
  fishes.push([x.id, x.name, +f.AquariumWater, lv, +(x.icon.match(/(\d+)\.png$/) || [0, 0])[1], x.marketable ? 2 : 0, x.patch || "", t]);
}
fishes.sort((a, b) => a[2] - b[2] || a[3] - b[3] || a[0] - b[0]);
if (data.length < 2000 || fishes.length < 200) die("件數不對");
const out = {
  schema: "furniture", patch: J("_meta.json").gamePatch, updated: new Date().toISOString().slice(0, 10),
  source: "data/items.json ＋ 台服客戶端 傢俱圖錄（Furniture／YardCatalog…）、Item、AquariumFish ＋ item-source-types.json、recipes.json",
  note: "data: [id, 名稱, 分區, 細分類（-1＝遊戲的傢俱圖錄沒收）, 圖示編號, 旗標 1可染色 2可上市 4可製作, 版本, 取得方式遮罩（第 n 位＝types[n]）, 官方說明]。fish: [id, 名稱, 1淡水／2海水, 至少幾級水族箱, 圖示, 旗標, 版本, 官方說明]",
  count: data.length, areas: AREAS.map((a) => a[0]), subs, types: T.types, waters: water.map((w) => w.Name), data, fish: fishes,
};
AREAS.forEach(([n], a) => { const l = data.filter((d) => d[2] === a), c = {}; l.forEach((d) => { const k = d[3] < 0 ? "（圖錄沒有）" : subs[d[3]]; c[k] = (c[k] || 0) + 1; }); console.log(`  ${n} ${l.length}：${Object.entries(c).map((x) => x.join(" ")).join("、")}`); });
console.log(`傢俱 ${data.length}（可染 ${data.filter((d) => d[5] & 1).length}、可上市 ${data.filter((d) => d[5] & 2).length}、可製作 ${data.filter((d) => d[5] & 4).length}、不知道怎麼拿 ${data.filter((d) => !d[7]).length}），魚 ${fishes.length}`);
const s = JSON.stringify(out); console.log(`${(s.length / 1024).toFixed(0)} KB，gzip ${(gzipSync(s).length / 1024).toFixed(0)} KB`);
if (!argv.includes("--apply")) console.log("（dry-run，加 --apply 才寫入）");
else { writeFileSync(join(ROOT, "data/furniture.json"), s); console.log("✓ 寫入 data/furniture.json"); }
