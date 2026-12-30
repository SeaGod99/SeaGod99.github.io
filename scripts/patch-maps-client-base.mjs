// patch-maps-client-base.mjs — data/maps.json 的底圖、比例、偏移對齊台服客戶端的 Map 表
//
// 2026-12-26：用客戶端逐張比，有 11 張接到別張圖（多瑪飛地 463 接到 e3ea、金碟遊樂園 197 接到 w1eb、尋因星晶鏡 788…），
// 圖釘的座標對、底圖卻是另一張，看起來像座標錯了。多半是早年用 PlaceName 對圖，同名的地方對到第一張。
// 城市的 /01 與 /02 是同一張圖的不同時期（比例與偏移相同），站上本來就用 /01，不改。
//
//   node scripts/patch-maps-client-base.mjs [--apply] [--offline]
// 改完：node scripts/download-maps.mjs --id <印出來的 id>（舊底圖沒有別張在用時一併刪掉），再重建 quests、system-unlocks。冪等。

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadTcSheet } from "./lib/tc-datamining.mjs";

const FILE = join(dirname(fileURLToPath(import.meta.url)), "..", "data", "maps.json");
const db = JSON.parse(readFileSync(FILE, "utf8"));
const rows = new Map((await loadTcSheet("Map", { offline: process.argv.includes("--offline") })).map((r) => [+r.id, r]));
const changed = [];
for (const m of db.data) {
  const r = rows.get(m.id), key = r?.Id;
  if (!key || !m.image?.key) continue;
  const num = { sizeFactor: +r.SizeFactor, offsetX: +r["Offset{X}"], offsetY: +r["Offset{Y}"] };
  const sameNum = Object.keys(num).every((k) => (m[k] || 0) === num[k]), sameDir = key.split("/")[0] === m.image.key.split("/")[0];
  if (sameNum && sameDir) continue;
  const was = `${m.image.key} ${m.sizeFactor}/${m.offsetX}/${m.offsetY}`;
  Object.assign(m, num);
  m.image = { ...m.image, key, local: `/assets/maps/${key.replace("/", "_")}.avif`, url: `https://v2.xivapi.com/api/asset/map/${key}` };
  changed.push(m.id); console.log(`${m.id} ${m.name}：${was} → ${key} ${num.sizeFactor}/${num.offsetX}/${num.offsetY}`);
}
console.log(changed.length ? `共 ${changed.length} 張：${changed.join(",")}` : "底圖與台服客戶端一致。");
if (changed.length && process.argv.includes("--apply")) { writeFileSync(FILE, JSON.stringify(db)); console.log("已寫入。"); }
