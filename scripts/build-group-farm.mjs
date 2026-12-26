// build-group-farm.mjs — 產生 data/group-farm.json（揪團刷收藏：哪個副本拿得到哪些收藏品）
//
// 兩個來源取聯集：
//   ① data/duty-drops.json（掉落資料反查，build-duty-drops.mjs）
//   ② 各收藏庫的 sources[].duty（patch-collection-duty-links.mjs 寫的）與青魔法的 learnFrom[].contentId
// 只收台服已開放的格與副本。
//
// ⚠⚠ **cells 的順序就是代碼的格式，只能往後加，不能重排、不能刪。**
//   玩家分享的代碼是「第幾格有沒有」的位元串，順序一動，所有發出去的代碼會安靜地對到別的收藏品。
//   所以每次建置都先讀上一版的 cells 照原順序放好，新的接在後面；不再列的格留著（沒有副本指到它就不會顯示）。
//   上一版的檔不見了就直接中止（第一次建才用 --init）。回歸另外釘住前 N 格的雜湊。
//
//   node scripts/build-group-farm.mjs            # dry-run
//   node scripts/build-group-farm.mjs --apply    # 寫入（直寫 minified）
// 不連網（--offline 可給可不給）。各收藏庫、duty-drops、dungeons 重建後要重跑。

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { COLLECTIONS, TRIAD, isReleased } from "./lib/collection-owners.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const apply = process.argv.includes("--apply"), init = process.argv.includes("--init");
const OUT = join(ROOT, "data/group-farm.json");
const J = (f) => JSON.parse(readFileSync(join(ROOT, "data", f), "utf8"));
const die = (m) => { console.error("✗ " + m); process.exit(1); };
const gp = J("_meta.json").gamePatch;

// 收藏種類。順序＝代碼裡「有沒有在記這一種」的位元，一樣只能往後加
const BLUE = { file: "blue-magic", label: "青魔法", path: "collections/blue-magic/", storageKey: "ffxiv_bluemagic_learned", keyOf: (e) => "id:" + e.id };
const SRC = [...COLLECTIONS.filter((c) => c.file !== "emotes"), TRIAD, BLUE];      // 表情沒有副本掉的
const KINDS = ["坐騎", "寵物", "樂譜", "幻卡", "鳥鞍", "時尚配飾", "髮型", "青魔法"].map((l) => { const c = SRC.find((x) => x.label === l) || die("沒有「" + l + "」的對照"); return [c.label, c.path, c.storageKey]; });
const kindOf = (path) => KINDS.findIndex((k) => k[1] === path);

// ── 副本 → 收藏格 ──
const duties = new Map(J("dungeons.json").data.filter((d) => isReleased(d.patch, gp) && d.type !== "quest_battle").map((d) => [d.id, d]));   // 任務戰鬥只能一個人進
const cellInfo = new Map(), byDuty = new Map(), miss = new Set();                    // "種類|鍵" → { name, trade }
const link = (duty, id) => { if (!duties.has(duty)) { miss.add(duty); return; } (byDuty.get(duty) || byDuty.set(duty, new Set()).get(duty)).add(id); };
const trade = new Set(J("items.json").data.filter((i) => i.marketable).map((i) => i.id));
for (const c of SRC) {
  const k = kindOf(c.path);
  for (const e of J(c.file + ".json").data) {
    if (!isReleased(e.patch, gp)) continue;
    const id = k + "|" + c.keyOf(e);
    cellInfo.set(id, { name: e.name.replace(/^髮型樣式：/, ""), item: e.itemId || (c.itemOf ? c.itemOf(e) : 0) });
    for (const s of e.sources || []) for (const [d] of s.duty || []) link(d, id);
    for (const s of e.learnFrom || []) if (s.contentId) link(s.contentId, id);
  }
}
const dd = J("duty-drops.json"), tradable = new Set();
for (const [did, list] of Object.entries(dd.data)) for (const iid of list) {
  const it = dd.items[iid]; if (!it[2] || kindOf(it[2]) < 0) continue;
  for (const key of [].concat(it[3])) { const id = kindOf(it[2]) + "|" + key; if (!cellInfo.has(id)) continue; link(+did, id); if (it[4]) tradable.add(id); }
}
for (const [id, c] of cellInfo) if (trade.has(c.item)) tradable.add(id);

// ── 順序：上一版的照放，新的接在後面 ──
const prev = existsSync(OUT) ? J("group-farm.json").cells.map((c) => c[0] + "|" + c[1]) : init ? [] : die("data/group-farm.json 不見了。順序就是代碼的格式，不能重排：從 git 還原再跑（真的是第一次建才加 --init）");
const used = new Set([...byDuty.values()].flatMap((s) => [...s]));
const known = new Set(prev), fresh = [...used].filter((id) => !known.has(id)).sort((a, b) => +a.split("|")[0] - +b.split("|")[0] || +a.replace(/\D+/g, "") - +b.replace(/\D+/g, "") || (a < b ? -1 : 1));
const order = [...prev, ...fresh], at = new Map(order.map((id, i) => [id, i]));
const cells = order.map((id) => { const [k, key] = [+id.slice(0, id.indexOf("|")), id.slice(id.indexOf("|") + 1)], c = cellInfo.get(id); return [k, key, c ? c.name : "", tradable.has(id) ? 1 : 0]; });

const TYPES = [...readFileSync(join(ROOT, "tools/duty-codex/index.html"), "utf8").split("var TYPES = [")[1].split("];")[0].matchAll(/\['(\w+)',\s*'([^']+)'\]/g)].map((m) => [m[1], m[2]]);
const list = [...byDuty].map(([id, set]) => { const d = duties.get(id), t = TYPES.findIndex((x) => x[0] === d.type); if (t < 0) die("副本類型沒有說法：" + d.type); return [id, d.name, t, d.levelReq || 0, d.expansionId ?? 0, [...set].map((x) => at.get(x)).sort((a, b) => a - b)]; })
  .sort((a, b) => a[3] - b[3] || a[0] - b[0]);
const typesUsed = [...new Set(list.map((d) => d[2]))].sort((a, b) => a - b), tIdx = new Map(typesUsed.map((t, i) => [t, i]));
list.forEach((d) => { d[2] = tIdx.get(d[2]); });

const out = {
  schema: "group-farm", patch: gp, updated: new Date().toISOString().slice(0, 10),
  source: "data/duty-drops.json ＋ 各收藏庫 sources[].duty／青魔法 learnFrom（scripts/build-group-farm.mjs）",
  note: "kinds＝[名稱, 收藏頁, 存檔鍵]；cells＝[種類, 收藏頁的鍵, 名稱, 可交易]，**順序是分享代碼的格式，只能往後加**；duties＝[副本 id, 名稱, types 序號, 等級, 資料片 0～5, [cells 序號…]]。資料列為此副本的產出，不含機率",
  count: list.length, kinds: KINDS, types: typesUsed.map((t) => TYPES[t][1]), cells, duties: list,
};
const json = JSON.stringify(out), per = KINDS.map((k, i) => k[0] + " " + cells.filter((c, j) => c[0] === i && used.has(order[j])).length);
console.log(`副本 ${list.length} 個、收藏格 ${cells.length}（${per.join("、")}），可交易 ${cells.filter((c) => c[3]).length}`);
console.log(`上一版 ${prev.length} 格，新增 ${fresh.length}${fresh.length && prev.length ? "：" + fresh.slice(0, 12).map((id) => cellInfo.get(id).name).join("、") : ""}；不再有副本指到的 ${prev.filter((id) => !used.has(id)).length}`);
if (miss.size) console.log("來源指到還沒開放、任務戰鬥或不在副本庫的副本（不列）：" + [...miss].join("、"));
console.log("類型：" + out.types.map((t, i) => t + " " + list.filter((d) => d[2] === i).length).join("、"));
console.log(`大小 ${(json.length / 1024).toFixed(0)}KB／gzip ${(gzipSync(json).length / 1024).toFixed(1)}KB；代碼約 ${Math.ceil((cells.length / 8 + 20) * 4 / 3) + 3} 個字`);
if (cells.some((c, i) => used.has(order[i]) && !/[一-鿿A-Za-z]/.test(c[2]))) die("有格子沒有名稱");
if (!apply) { console.log("\n（dry-run，加 --apply 才寫入）"); process.exit(0); }
writeFileSync(OUT, json);
console.log("\n✓ data/group-farm.json");
