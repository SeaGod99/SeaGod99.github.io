// 由 data/items.json 產生 data/items-market.json（市場查價頁專用的精簡表）。
//
// 為什麼要這支：`tools/market/` 開頁時 `await fetch('data/items.json')`，
// **整包 10MB 下載並 JSON.parse 完之前，整頁不能動**。但實查那頁只用到六個欄位
// （id／name／category／icon／marketable／patch），沒碰 ilvl／rarity／stackSize。
//
// 三段瘦身，成果 10.0MB → 2.0MB（gzip 836KB → 471KB），解析成本同步降到 1/5：
//   1. 只留那六欄，並改成陣列列（省掉 43748 份重複的 key 名）
//   2. category 換成 `categories[]` 字典的索引（113 種，原本每筆都存整串中文）
//   3. icon 只存 6 位數編號——路徑格式固定是 `/i/<編號/1000*1000>/<編號>.png`，
//      **已對 43748 筆全數驗證資料夾都推得回來（0 筆例外）**，所以前端自己組即可
//
// 與 items-lite.json 的分工：lite 是「只要 id→名稱」的頁面用（採集兩頁），
// 這支是市場頁用。**兩支都得在改完 items.json 後重跑。**
//
// 列格式：[id, name, categoryIndex, iconNo, marketable(0/1), patch]
// marketable＝**能不能上市場板**：items.json 的 marketable（玩家之間可交易）而且台服客戶端的 ItemSearchCategory 不是 0。
//   只看前者的話，雙色寶石、金碟幣這 508 件會拿去問 Universalis、被回絕，畫面寫成「連不上」（2026-12-27）。
// 前端用法見 tools/market/index.html 的 `expandMarketItems()`。
//
// 同時產 data/item-brief/<片號>.json（2026-12-27）：物品小卡（assets/js/peek.js）只要知道「這個 id 叫什麼、什麼圖示、能不能交易」，
// 為此載整份 2.2MB 太貴，所以照 itemId >> 10 切片（片號算法與 item-sources、item-uses 相同），一次約 10KB。
//   d: { id: [名稱, 圖示編號, 分類序, 能不能掛市場板(1/0), 是無人島的東西(1，不是的不寫), 遊戲內說明] }，c 是這一片用到的分類名
//   遊戲內說明只給「取得管道分片層查不到」的那些（貨幣、停用的道具…）：小卡至少講得出它是什麼（所以要在 build-item-sources 之後跑）
//   無人島的東西（素材、工坊生產品、開拓工具）只在島上用得到，小卡要換一套內容（assets/js/peek-island.js），
//   而它們在 items.json 的分類全是「其他」，只能從 island-*.json 認。**重建無人島資料後也要重跑這支。**
//
// 執行：node scripts/build-items-market.mjs

import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadTcSheet } from "./lib/tc-datamining.mjs";
import { isTw } from "./lib/tw-text.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SRC = join(__dirname, "..", "data", "items.json");
const OUT = join(__dirname, "..", "data", "items-market.json");

const src = JSON.parse(readFileSync(SRC, "utf8"));

// icon 路徑必須真的能由編號推回，否則前端組出來的圖會 404 而且不會有人發現
let iconBad = 0;
for (const it of src.data) {
  if (!it.icon) continue;
  const m = String(it.icon).match(/^\/i\/(\d{6})\/(\d{6})\.png$/);
  if (!m) { iconBad++; continue; }
  const folder = String(Math.floor(Number(m[2]) / 1000) * 1000).padStart(6, "0");
  if (folder !== m[1]) iconBad++;
}
if (iconBad > 0) {
  console.error(`✗ 有 ${iconBad} 筆的 icon 路徑不符「資料夾 = 編號/1000*1000」的規則，`
    + `前端無法由編號組回路徑 → 請改回直接存路徑，中止。`);
  process.exit(1);
}

const categories = [...new Set(src.data.map((i) => i.category || ""))];
const catIndex = new Map(categories.map((c, i) => [c, i]));

// 台服客戶端還沒有的新物品（解包落後時）沒得查，維持 items.json 的說法
const client = await loadTcSheet("Item", { offline: process.argv.includes("--offline"), require: ["ItemSearchCategory", "Description"] });
const searchCat = new Map(client.map((r) => [r.id, Number(r.ItemSearchCategory) || 0]));
if (searchCat.get(5371) === 0 || searchCat.get(26807) !== 0) { console.error("✗ ItemSearchCategory 欄位對不上（胡桃木材要有分類、雙色寶石要沒有），中止"); process.exit(1); }
const listable = (it) => it.marketable && searchCat.get(it.id) !== 0;

const rows = [];
let noName = 0, unlisted = 0;
for (const it of src.data) {
  if (!it.name) { noName++; continue; }   // 無繁中名＝台服未開放，本就不該被查到
  if (it.marketable && !listable(it)) unlisted++;
  const m = it.icon && String(it.icon).match(/(\d{6})\.png$/);
  rows.push([
    it.id,
    it.name,
    catIndex.get(it.category || ""),
    // 缺 icon 用 -1，不能用 0——**編號 0 是真的存在的**（`/i/000000/000000.png`，
    // 目前 1 筆：24225 演技教材·神典石），拿 0 當「沒有」會把它的圖示弄丟
    m ? Number(m[1]) : -1,
    listable(it) ? 1 : 0,
    it.patch || "",
  ]);
}

const out = {
  schema: "items-market",
  patch: src.patch,
  updated: new Date().toISOString().slice(0, 10),
  source: "data/items.json（scripts/build-items-market.mjs 精簡）",
  count: rows.length,
  categories,
  data: rows,
};
writeFileSync(OUT, JSON.stringify(out) + "\n");

const island = new Set(["materials", "craftworks", "recipes"].flatMap((n) =>
  JSON.parse(readFileSync(join(__dirname, "..", "data", `island-${n}.json`), "utf8")).data.map((x) => x.itemId)));

const SOURCES = join(__dirname, "..", "data", "item-sources"), hasSrc = new Set();
for (const f of readdirSync(SOURCES)) if (/^\d+\.json$/.test(f)) for (const [id, l] of Object.entries(JSON.parse(readFileSync(join(SOURCES, f), "utf8")).data)) if (l.length) hasSrc.add(+id);
const desc = new Map(client.map((r) => [r.id, String(r.Description || "").replace(/[\uE000-\uF8FF]/g, "").trim().replace(/\s*\n\s*/g, "\n")]).filter((x) => x[1] && isTw(x[1]) && !/<|Indent/.test(x[1])));

const BRIEF = join(__dirname, "..", "data", "item-brief"), BITS = 10, shards = new Map();
let described = 0;
for (const r of rows) {
  const s = r[0] >> BITS;
  if (!shards.has(s)) shards.set(s, { c: [], d: {} });
  const o = shards.get(s), name = categories[r[2]];
  let c = o.c.indexOf(name); if (c < 0) c = o.c.push(name) - 1;
  o.d[r[0]] = [r[1], r[3], c, r[4]];
  if (island.has(r[0])) o.d[r[0]].push(1);
  else if (!hasSrc.has(r[0]) && desc.has(r[0])) { o.d[r[0]].push(0, desc.get(r[0])); described++; }
}
mkdirSync(BRIEF, { recursive: true });
for (const f of readdirSync(BRIEF)) if (/^\d+\.json$/.test(f) && !shards.has(parseInt(f, 10))) rmSync(join(BRIEF, f));
for (const [s, o] of shards) writeFileSync(join(BRIEF, s + ".json"), JSON.stringify(o));
writeFileSync(join(BRIEF, "_index.json"), JSON.stringify({ schema: "item-brief-index", updated: out.updated, source: out.source,
  note: "片號 = itemId >> 10。d[id] = [名稱, 圖示編號(-1=沒有), 這一片 c[] 的分類序, 能不能掛市場板, 是無人島的東西(不是的不寫), 遊戲內說明(查不到取得管道的才有)]", shardBits: BITS, count: rows.length, shards: shards.size }));

const mb = (n) => (n / 1024 / 1024).toFixed(2) + " MB";
console.log(`items.json    ${src.data.length} 筆 / ${mb(readFileSync(SRC).length)}`);
console.log(`items-market  ${rows.length} 筆 / ${mb(readFileSync(OUT).length)}（略過無名 ${noName} 筆、${categories.length} 種分類）`);
console.log(`可以交易、但上不了市場板的 ${unlisted} 件（貨幣、收藏用的魚…）`);
console.log(`✅ 已寫入 data/items-market.json、data/item-brief/（${shards.size} 片；附遊戲內說明 ${described} 件）`);
