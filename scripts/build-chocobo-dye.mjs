// build-chocobo-dye.mjs — 產生 data/chocobo-dye.json（陸行鳥染色計算，給 /tools/chocobo-dye/）
//
// 顏色：台服客戶端 Stain 的 1–85（一般色；金屬、柔彩那些餵果實染不出來）。
// 果實：哪一種讓哪個顏色變深／變淡，逐件對台服官方說明；起始色「陸行鳥黃」來自系統訊息 LogMessage 4499／4642。
// **每顆改變多少，遊戲資料沒有**：±5 是玩家整理的值（consolegameswiki Chocobo Colors）。
//   2026-12-26 拿那一頁的 84 組顆數配上客戶端的顏色算過：±5 有 78 組落在該顏色，±4 只有 25 組、±6 只有 32 組。
//
// 執行（repo 根目錄）：
//   node scripts/build-chocobo-dye.mjs            # dry-run
//   node scripts/build-chocobo-dye.mjs --apply    # 寫入
//   node scripts/build-chocobo-dye.mjs --offline  # 只用快取

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadTcSheet } from "./lib/tc-datamining.mjs";
import { isTw } from "./lib/tw-text.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const J = (f) => JSON.parse(readFileSync(join(ROOT, "data", f), "utf8"));
const argv = process.argv.slice(2), offline = argv.includes("--offline");
const die = (m) => { console.error("✗ " + m); process.exit(1); };
const load = (n, require) => loadTcSheet(n, { offline, require, keepUnnamed: true });

// 道具 id → [R, G, B] 的方向；第 4 欄是官方說明裡一定要有的字
const FRUITS = [[8157, 1, -1, -1, "紅色變深"], [8158, -1, 1, 1, "紅色變淡"], [8159, -1, 1, -1, "綠色變深"], [8160, 1, -1, 1, "綠色變淡"], [8161, -1, -1, 1, "藍色變深"], [8162, 1, 1, -1, "藍色變淡"]];
const LEMON = 8163, START = 36;

const [stains, rows, logs] = await Promise.all([load("Stain", ["Name", "Color", "Shade"]), load("Item", ["Description"]), load("LogMessage", [])]);
const items = new Map(J("items.json").data.map((x) => [x.id, x])), row = new Map(rows.map((r) => [r.id, r]));
const shadeName = new Map(J("dyes.json").data.map((d) => [d.shade, d.shadeName]));
const colors = stains.filter((s) => s.id >= 1 && s.id <= 85).map((s) => [s.id, s.Name, (+s.Color >> 16) & 255, (+s.Color >> 8) & 255, +s.Color & 255, +s.Shade]);
if (colors.length !== 85 || colors.some((c) => !isTw(c[1]) || !shadeName.has(c[5]))) die("一般色不是 85 種，或有的沒有台服名");
const start = colors.find((c) => c[0] === START), text = (id) => Object.values(logs.find((l) => l.id === id) || {}).join("");
if (![4499, 4642].every((id) => text(id).includes("變回了" + start[1]))) die("起始色的系統訊息不是「" + start[1] + "」了");
const fruits = FRUITS.map(([id, r, g, b, word]) => {
  if (!row.get(id)?.Description.includes(word)) die(`${id} 的官方說明沒有「${word}」`);
  return [id, items.get(id).name, r, g, b, items.get(id).marketable ? 1 : 0];
});
if (!row.get(LEMON).Description.includes("變回出生時的顏色")) die("檸檬的官方說明變了");
const out = {
  schema: "chocobo-dye", patch: J("_meta.json").gamePatch, updated: new Date().toISOString().slice(0, 10),
  source: "台服客戶端 Stain、Item、LogMessage；每顆改變的量是玩家整理的值（consolegameswiki Chocobo Colors）",
  note: "colors: [Stain id, 名稱, R, G, B, 色系]。fruits: [道具 id, 名稱, R／G／B 的方向（乘 step）, 可上市]。step 不是遊戲資料",
  count: colors.length, step: 5, start: START, lemon: [LEMON, items.get(LEMON).name, items.get(LEMON).marketable ? 1 : 0],
  shades: Object.fromEntries([...new Set(colors.map((c) => c[5]))].map((s) => [s, shadeName.get(s)])), fruits, colors,
};
console.log(`顏色 ${colors.length}，色系 ${Object.values(out.shades).join("、")}，起始 ${start.slice(1, 5).join(" ")}，果實 ${fruits.map((f) => f[1]).join("、")}`);
if (!argv.includes("--apply")) console.log("（dry-run，加 --apply 才寫入）");
else { writeFileSync(join(ROOT, "data/chocobo-dye.json"), JSON.stringify(out)); console.log("✓ 寫入 data/chocobo-dye.json"); }
