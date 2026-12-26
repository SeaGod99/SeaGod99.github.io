// build-gear-stats.mjs — 產生 data/gear-stats.json（每件裝備的數值，給 /tools/gear-finder/）
//
// 只存數值：名稱、圖示、等級、品級、職業、染色用 data/look-alikes.json（兩份的裝備清單要一樣，不一樣就中止）。
// 數值取自台服客戶端 Item。HQ 只在 CanBeHq 而且 ItemSpecialBonus＝1 時算（加的是 BaseParam{Special}）；
// 其他種類的 ItemSpecialBonus 是套裝效果、神應效果、優雷卡／天佑女王／新月島專用效果，另外放在 bonus。
//
// **換台服版本後、look-alikes 重建後要重跑**。
//
// 執行（repo 根目錄）：node scripts/build-gear-stats.mjs [--apply] [--offline]

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { loadTcSheet } from "./lib/tc-datamining.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const J = (f) => JSON.parse(readFileSync(join(ROOT, "data", f), "utf8"));
const argv = process.argv.slice(2), offline = argv.includes("--offline"), die = (m) => { console.error("✗ " + m); process.exit(1); };
const load = (n, require) => loadTcSheet(n, { offline, require, keepUnnamed: true });
const FIX = [["Damage{Phys}", 12], ["Damage{Mag}", 13], ["Delay<ms>", 14], ["BlockRate", 17], ["Block", 18], ["Defense{Phys}", 21], ["Defense{Mag}", 24]];
const PART = { MainHand: "主手", OffHand: "副手", Head: "頭部", Body: "身體", Gloves: "手部", Legs: "腿部", Feet: "腳部" };
const [rows, params, bonusName, slots] = await Promise.all([
  load("Item", [...FIX.map((f) => f[0]), "BaseParam[5]", "BaseParamValue[5]", "BaseParam{Special}[5]", "BaseParamValue{Special}[5]", "ItemSpecialBonus", "ItemSpecialBonus{Param}", "CanBeHq", "IsUnique", "MateriaSlotCount", "IsAdvancedMeldingPermitted", "EquipSlotCategory"]),
  load("BaseParam", ["Name"]), load("ItemSpecialBonus", ["Name"]), load("EquipSlotCategory", Object.keys(PART)),
]);
const pname = new Map(params.map((p) => [p.id, p.Name])), yes = (v) => /true/i.test(v);
for (const [n, id] of [["物理基本性能", 12], ["魔法基本性能", 13], ["攻擊間隔", 14], ["格擋發動力", 17], ["格擋性能", 18], ["物理防禦力", 21], ["魔法防禦力", 24], ["暴擊", 27], ["信念", 44]]) if (pname.get(id) !== n) die(`BaseParam ${id} 不是「${n}」了`);

const look = J("look-alikes.json"); let at = 0; const want = new Set(look.id.map((d) => (at += d)));
const byId = new Map(rows.map((r) => [r.id, r])), out = { id: [], p: [], v: [], f: [], m: [] }, pats = new Map(), used = new Set(), bonus = {}, hides = {};
const multi = new Map(slots.map((s) => [s.id, Object.keys(PART).filter((k) => +s[k] === -1).map((k) => PART[k])]));
const pairs = (x, k) => { const o = []; for (let i = 0; i < 6; i++) { const a = +x[`BaseParam${k}[${i}]`], v = +x[`BaseParamValue${k}[${i}]`]; if (a && v) o.push([a, v]); } return o; };
let last = 0;
for (const id of [...want].sort((a, b) => a - b)) {
  const x = byId.get(id) || die("客戶端沒有裝備 " + id), hqOk = yes(x.CanBeHq), kind = +x.ItemSpecialBonus;
  const nq = [...FIX.map(([c, p]) => [p, +x[c]]).filter((y) => y[1]), ...pairs(x, "")], hq = hqOk && kind === 1 ? pairs(x, "{Special}") : [];
  if (new Set(nq.map((y) => y[0])).size !== nq.length) die(x.Name + " 的同一種數值出現兩次");
  for (const [p] of [...nq, ...hq]) used.add(p);
  const key = nq.map((y) => y[0]).join() + "|" + hq.map((y) => y[0]).join(); if (!pats.has(key)) pats.set(key, pats.size);
  out.id.push(id - last); last = id; out.p.push(pats.get(key)); for (const [, v] of [...nq, ...hq]) out.v.push(v);
  out.f.push((hqOk ? 1 : 0) | (yes(x.IsUnique) ? 2 : 0) | (yes(x.IsAdvancedMeldingPermitted) ? 4 : 0)); out.m.push(+x.MateriaSlotCount);
  if (kind > 1) { const b = pairs(x, "{Special}"); if (b.length) { const n = bonusName.find((r) => r.id === kind)?.Name.replace(/[：:]\s*$/, "") || die("沒有名字的特殊效果 " + kind); b.forEach((y) => used.add(y[0])); bonus[id] = [n, b, ...(+x["ItemSpecialBonus{Param}"] ? [+x["ItemSpecialBonus{Param}"]] : [])]; } }
  const h = multi.get(+x.EquipSlotCategory); if (h?.length && +x.EquipSlotCategory !== 13) hides[id] = h.join("、");
}
for (const p of used) if (!pname.get(p)) die("沒有名字的數值 " + p);
const doc = {
  schema: "gear-stats", patch: J("_meta.json").gamePatch, updated: new Date().toISOString().slice(0, 10), source: "台服客戶端 Item／BaseParam／ItemSpecialBonus／EquipSlotCategory", count: out.id.length,
  note: "id 是差分（由小到大）；p＝pats 的索引，pats[i]＝「NQ 的數值代號|HQ 多加的數值代號」；v＝所有數值依序接起來；f＝1 可HQ 2 獨占 4 可禁忌鑲嵌；m＝保證鑲嵌孔數；bonus[id]＝[種類, [[數值, 值]…], 等級上限?]；hides[id]＝穿了就不能再穿的部位。攻擊間隔的單位是毫秒",
  params: Object.fromEntries([...used].sort((a, b) => a - b).map((p) => [p, pname.get(p)])), pats: [...pats.keys()], ...out, bonus, hides,
};
const s = JSON.stringify(doc);
console.log(`裝備 ${doc.count}，數值組合 ${pats.size} 種，可HQ ${out.f.filter((f) => f & 1).length}，有特殊效果 ${Object.keys(bonus).length}，佔多格 ${Object.keys(hides).length}；${(s.length / 1024).toFixed(0)} KB，gzip ${(gzipSync(s).length / 1024).toFixed(0)} KB`);
console.log("數值：" + Object.values(doc.params).join("、"));
if (argv.includes("--apply")) { writeFileSync(join(ROOT, "data/gear-stats.json"), s); console.log("✓ 寫入 data/gear-stats.json"); } else console.log("（dry-run，加 --apply 寫入）");
