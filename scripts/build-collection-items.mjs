// build-collection-items.mjs — 產生 data/collection-items.json（物品 → 它解鎖的那一格收藏）
//
// 市場頁的物品詳情用它回答「這件是收藏品嗎？你有沒有？」（2026-12-14，第八輪 ①）。
// 收藏頁每一格都有「💰 市場行情」連到市場頁，但反方向沒有：在市場頁查一支坐騎笛或一首樂譜，
// 畫面不會說它是收藏品、你收了沒。
//
// 對照一律走共用的 scripts/lib/collection-owners.mjs（storageKey／keyOf 與各收藏頁原始碼逐字一致，
// validate-currency-shop 在驗）。**不要在這裡另抄一份**——副本圖鑑抄過一份，樂譜頁 11-30 拿掉
// 4 件之後留下 4 個死連結（知識庫 §4.109）。
//
// 只收台服已開放的格（patch ≤ gamePatch；同 build-npc-shops.mjs），收藏頁看不到的格連過去是空的。
//
// 格式（前端 tools/market/market.js 的 renderColl() 讀）：
//   cols:  [{ p: 收藏頁路徑, sk: localStorage key, lb: 圖鑑名 }]
//   items: { itemId: [cols 的索引, 收藏頁的鍵] }，**一件道具解鎖好幾格**時第二欄是鍵的陣列
//   （只有表情：「演技教材・雀躍」一次給雀躍 1～5，共 9 件；走共用表的 `all`，見 collection-owners.mjs 檔頭）。
//   前端：全標了＝已有、標了一部分＝「已標 N／M 個」、連到第一格。
//   鍵照收藏頁原樣存（寵物頁是純數字），前端經 CollectionOwned 轉字串比對。
//   **刻意不存收藏名**：畫面上物品名就是標題（「戰獅角笛」），圖鑑名說「坐騎」就夠；
//   存了名字 gzip 從 ~12KB 變 34KB。
//
// **各收藏庫重建後要重跑這支**（validate-item-uses 會拿共用表逐筆比對，漏跑會紅）。
//
// 執行：
//   node scripts/build-collection-items.mjs            # dry-run，只印摘要
//   node scripts/build-collection-items.mjs --apply    # 寫入
//   node scripts/build-collection-items.mjs --offline  # 幻卡道具對照只用快取
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { loadCollectionOwners } from "./lib/collection-owners.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "data", "collection-items.json");
const APPLY = process.argv.includes("--apply");
const OFFLINE = process.argv.includes("--offline");

const owner = await loadCollectionOwners({ root: ROOT, offline: OFFLINE });
const gp = JSON.parse(readFileSync(join(ROOT, "data", "_meta.json"), "utf8")).gamePatch;
const pnum = (p) => { const m = String(p ?? "").match(/^(\d+)\.(\d+)/); return m ? parseFloat(m[1] + "." + m[2].padEnd(2, "0")) : null; };
const released = (p) => pnum(p) == null || pnum(p) <= pnum(gp);

const cols = [], colIdx = new Map(), items = {};
const byLabel = {};
let skipped = 0, multi = 0;
for (const [itemId, o] of [...owner].sort((a, b) => a[0] - b[0])) {
  const keys = o.all.filter((c) => released(c.patch)).map((c) => c.key);
  if (!keys.length) { skipped++; continue; }
  let ci = colIdx.get(o.path);
  if (ci == null) {
    ci = cols.length;
    colIdx.set(o.path, ci);
    cols.push({ p: o.path, sk: o.storageKey, lb: o.label });
  } else if (cols[ci].sk !== o.storageKey) {
    throw new Error(`${o.path} 有兩個 storageKey：${cols[ci].sk}／${o.storageKey}`);
  }
  if (keys.length > 1) multi++;
  items[itemId] = [ci, keys.length > 1 ? keys : keys[0]];
  byLabel[o.label] = (byLabel[o.label] || 0) + 1;
}

const count = Object.keys(items).length;
if (count < 2000) throw new Error(`只收到 ${count} 件收藏品，共用對照表可能沒載齊`);

const out = {
  schema: "collection-items",
  updated: new Date().toISOString().slice(0, 10),
  source: "scripts/lib/collection-owners.mjs（各收藏庫＋幻卡 Item.AdditionalData）",
  note: "物品 → 它解鎖的收藏格；只收台服已開放（patch ≤ gamePatch）的格。市場頁物品詳情用",
  gamePatch: gp,
  count,
  cols,
  items,
};
const json = JSON.stringify(out);

console.log(`收藏品 ${count} 件（${Object.entries(byLabel).map(([k, v]) => `${k} ${v}`).join("、")}）`);
console.log(`  一件解鎖好幾格的 ${multi} 件；略過：台服未開放 ${skipped}`);
console.log(`  ${cols.length} 本圖鑑；檔案 ${(json.length / 1024).toFixed(1)}KB、gzip ${(gzipSync(json).length / 1024).toFixed(1)}KB`);

if (!APPLY) { console.log("（dry-run，未寫入；加 --apply 才會寫 data/collection-items.json）"); process.exit(0); }
writeFileSync(OUT, json);
console.log("✓ 已寫入 data/collection-items.json");
