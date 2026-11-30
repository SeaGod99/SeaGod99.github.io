/**
 * patch-minion-item-ids.mjs — 寵物補上解鎖道具 id（2026-12-01）
 *
 * 對照取自遊戲自己的關聯（道具 ItemAction「召喚寵物」的 Data[0] = Companion row id），
 * 見 scripts/lib/minion-items.mjs。只補 `itemId` 是 null、且道具在 items.json 裡的列
 * （不在 items.json＝台服還沒開放，那些列頁面本來就藏著）；已經有 `itemId` 的列只核對、不改，
 * 對不上就中止。
 *
 * 為什麼需要：舊的建置用圖示編號配道具，釣魚釣上來的 6 隻寵物一直配不上（道具圖示是魚），
 * `itemId` 是 null 時市場頁「補收藏」把它們當成買不到、寵物頁也沒有「💰 市場行情」連結。
 *
 * 執行：
 *   node scripts/patch-minion-item-ids.mjs             # dry-run
 *   node scripts/patch-minion-item-ids.mjs --apply     # 寫入
 *   node scripts/patch-minion-item-ids.mjs --offline   # 只用 out_data/cache/minion-items.json
 *   node scripts/patch-minion-item-ids.mjs --refresh   # 重抓對照（台服升版、新寵物出現後）
 * 寫入後接：node scripts/sync-meta.mjs --apply、node scripts/validate-data.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadMinionItems } from "./lib/minion-items.mjs";
import { isTranslated } from "./lib/tw-text.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const APPLY = process.argv.includes("--apply");
const OFFLINE = process.argv.includes("--offline");
const REFRESH = process.argv.includes("--refresh");

const FILE = join(ROOT, "data", "minions.json");
const raw = readFileSync(FILE, "utf8");
const db = JSON.parse(raw);
const items = new Map(JSON.parse(readFileSync(join(ROOT, "data", "items.json"), "utf8")).data.map((i) => [i.id, i]));
const { companionToItem, size } = await loadMinionItems({ offline: OFFLINE, refresh: REFRESH });
console.log(`召喚寵物的道具 ${size} 件，對到 ${companionToItem.size} 隻寵物`);

const mismatch = [], filled = [], notReleased = [], noItem = [];
for (const e of db.data) {
  const item = companionToItem.get(e.id);
  if (e.itemId) {
    if (item !== e.itemId) mismatch.push(`${e.id} ${e.name}：資料 ${e.itemId}、遊戲 ${item ?? "沒有道具"}`);
    continue;
  }
  if (!item) { noItem.push(`${e.id} ${e.name}`); continue; }
  const it = items.get(item);
  if (!it) { notReleased.push(`${e.id} ${e.nameEn}→${item}`); continue; }
  filled.push(`${e.id} ${e.name} → ${item} ${it.name}${it.name === e.name ? "" : "（名稱不同！）"}${it.marketable ? "（可交易）" : ""}`);
  e.itemId = item;
  e.marketable = !!it.marketable;
  if (e._noTwName && isTranslated(e.name) && e.name !== e.nameEn) delete e._noTwName;
}

if (mismatch.length) {
  console.log(`\n✗ 既有的道具 id 與遊戲對不上 ${mismatch.length} 列（不覆蓋，先查清楚）：`);
  for (const m of mismatch) console.log("  " + m);
  process.exit(1);
}
console.log(`\n補上道具 id：${filled.length} 列`);
for (const f of filled) console.log("  " + f);
console.log(`道具不在 items.json（台服未開放，略過）：${notReleased.length} 列`);
console.log(`遊戲裡就沒有解鎖道具：${noItem.length} 列${noItem.length ? "（" + noItem.join("、") + "）" : ""}`);

if (!filled.length) { console.log("\n沒有要改的。"); process.exit(0); }
if (!APPLY) { console.log("\n（dry-run，加 --apply 寫入）"); process.exit(0); }
db.updated = new Date().toLocaleDateString("sv-SE");   // 本地日期（toISOString 是 UTC，台灣早上 8 點前會寫成前一天）
writeFileSync(FILE, JSON.stringify(db) + (raw.endsWith("\n") ? "\n" : ""));
console.log(`\n✓ 已寫入 data/minions.json；接著跑 node scripts/sync-meta.mjs --apply`);
