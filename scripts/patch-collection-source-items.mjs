// patch-collection-source-items.mjs — 收藏頁「取得方式」寫到的道具（代價、箱子、卡包）接上道具 id
//
// 「喬納森：成就幣 ×6」「白金寶藏」「需 同盟徽章 x500」——名稱寫在字裡，要知道那個東西怎麼拿還得自己去搜。
// 這支寫 sources[].item = [道具 id, 名稱]，畫面由 CollectionTracker.sourceText() 把那幾個字變成連結（點了開小卡）。
//
// 只認「一整段就是道具名」的（用標點切開後逐段比對），同名道具不只一件的不接、不做部分比對。
// 商城賣的就是收藏品自己、副本名剛好和道具同名的，都不是「另一件道具」，不接。
//
// 執行（repo 根目錄，不連網，冪等）：
//   node scripts/patch-collection-source-items.mjs           # dry-run
//   node scripts/patch-collection-source-items.mjs --apply   # 寫入（直接寫壓縮格式）
// 重建收藏資料或 items.json 後要重跑；漏跑 validate-tracker-pages 會紅。

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { itemNames, itemOf } from "./lib/source-items.mjs";

const DATA = join(dirname(fileURLToPath(import.meta.url)), "..", "data");
const J = (f) => JSON.parse(readFileSync(join(DATA, f), "utf8"));
// 臉部配件由 build-facewear.mjs 自己寫；幻卡的代價與卡包走 patch-triple-triad-items.mjs
const FILES = ["mounts", "minions", "orchestrion", "barding", "emotes", "ornaments"];

const apply = process.argv.includes("--apply"), names = itemNames(J("items.json").data);
for (const f of FILES) {
  const db = J(f + ".json"), by = {}; let n = 0, changed = 0;
  for (const e of db.data) for (const s of e.sources || []) {
    const it = itemOf(e, s, names), was = JSON.stringify(s.item || null);
    if (it) { s.item = it; n++; by[it[1]] = (by[it[1]] || 0) + 1; } else delete s.item;
    if (JSON.stringify(it) !== was) changed++;
  }
  const top = Object.entries(by).sort((a, b) => b[1] - a[1]);
  console.log(`${f}：${n} 筆接上 ${top.length} 種道具，這次變動 ${changed}　${top.slice(0, 60).map((x) => x.join(" ")).join("、")}`);
  if (apply && changed) writeFileSync(join(DATA, f + ".json"), JSON.stringify(db));
}
console.log(apply ? "✓ 已寫入" : "（dry-run，未寫入；加 --apply 才寫）");
