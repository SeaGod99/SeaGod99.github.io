// patch-monster-positions.mjs — 修 data/monsters.json 的座標：拿掉假座標與玩家召喚物、補上 Teamcraft 沒有的三張圖
//
// 規則與出處見 lib/mob-positions.mjs。build-monsters.mjs 重建時會自己做同一件事，這支給「不重抓整份」用；冪等。
//   node scripts/patch-monster-positions.mjs            # dry-run（第一次要連網抓 309 筆，約 15 秒；之後吃快取）
//   node scripts/patch-monster-positions.mjs --apply    # 寫入（--offline 只用快取）
// 跑完接 build-hunting-log、build-relic-note、build-hunts、build-market-sources、build-bestiary（都 --apply）→ minify-data → sync-meta。
import { readFileSync, writeFileSync } from "node:fs";
import { addGarlandMobs, cleanPositions } from "./lib/mob-positions.mjs";
import { applyMonsterNames } from "./patch-monster-names.mjs";

const F = new URL("../data/monsters.json", import.meta.url), db = JSON.parse(readFileSync(F, "utf8")), offline = process.argv.includes("--offline");
const n = await addGarlandMobs(db.data, { offline });
await applyMonsterNames(db, { offline, log: false });
const { zero, pet } = await cleanPositions(db.data, { offline });
console.log(`拿掉等級 0 的假座標 ${zero} 個、玩家召喚物 ${pet} 個；從 Garland 補 ${n} 處`);
if (!(zero + pet + n)) console.log("已經修過了，沒有要改的");
else if (process.argv.includes("--apply")) { db.updated = new Date().toISOString().slice(0, 10); writeFileSync(F, JSON.stringify(db)); console.log("✓ 已寫入 data/monsters.json"); }
else console.log("（dry-run；加 --apply 才寫入）");
