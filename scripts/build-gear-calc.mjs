// build-gear-calc.mjs — 產生 data/gear-calc.json（製作採集配裝計算，給 /tools/gear-calc/）
//
// 裝備：台服客戶端 Item 裡有作業精度／加工精度／CP／獲得力／鑑別力／GP 的裝備，可裝備職業取自 ClassJobCategory。
//   HQ 的數值＝BaseParamValue ＋ BaseParam{Special} 同一項的值。
// 單件上限（鑲魔晶石會撞到的那個）＝四捨五入（ItemLevel[數值] × BaseParam[部位%] ÷ 1000）。
//   與 Teamcraft 的 materia.service.ts 同一條公式；本檔另外檢查：HQ 自帶的數值不可以超過上限（只有魚叉的 GP 例外）。
// 魔晶石：data/materia.json（數值、禁忌鑲嵌成功率）；魔晶石本身的品級＝裝備至少要多少品級才能鑲。
// 料理藥品：data/foods.json。沒有任何加成時的底：CP 180、GP 400（Teamcraft stats.service.ts）。
//
// 執行（repo 根目錄）：
//   node scripts/build-gear-calc.mjs            # dry-run
//   node scripts/build-gear-calc.mjs --apply    # 寫入
//   node scripts/build-gear-calc.mjs --offline  # 只用快取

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
const JOBS = ["CRP", "BSM", "ARM", "GSM", "LTW", "WVR", "ALC", "CUL", "MIN", "BTN", "FSH"];
const STATS = [70, 71, 11, 72, 73, 10], COL = ["Craftsmanship", "Control", "CP", "Gathering", "Perception", "GP"];
// 部位：EquipSlotCategory → BaseParam 的部位欄（欄名以客戶端 csv 為準）
const SLOT = { 1: "1HWpn%", 2: "OH<%>", 3: "Head<%>", 4: "Chest<%>", 5: "Hands<%>", 7: "Legs<%>", 8: "Feet<%>", 9: "Earring<%>", 10: "Necklace<%>", 11: "Bracelet<%>", 12: "Ring<%>" };

const [rows, cats, params, levels] = await Promise.all([
  load("Item", ["EquipSlotCategory", "Level{Item}", "Level{Equip}", "MateriaSlotCount", "IsAdvancedMeldingPermitted", "IsUnique", "CanBeHq", "BaseParam[0]", "BaseParamValue[0]", "BaseParam{Special}[0]", "BaseParamValue{Special}[0]", "ClassJobCategory"]),
  load("ClassJobCategory", JOBS), load("BaseParam", ["Name", ...Object.values(SLOT)]), load("ItemLevel", COL),
]);
const cat = new Map(cats.map((c) => [c.id, JOBS.reduce((m, j, i) => m | (/true/i.test(c[j]) ? 1 << i : 0), 0)]));
const bp = new Map(params.map((p) => [p.id, p])), il = new Map(levels.map((l) => [l.id, l])), site = new Map(J("items.json").data.map((x) => [x.id, x]));
["作業精度", "加工精度", "CP", "獲得力", "鑑別力", "GP"].forEach((n, i) => { if (bp.get(STATS[i])?.Name !== n) die(`BaseParam ${STATS[i]} 不是「${n}」了`); });
const pct = Object.fromEntries(Object.keys(SLOT).map((s) => [s, STATS.map((p) => +bp.get(p)[SLOT[s]])]));
const cap = (ilv, slot, i) => Math.round((+il.get(ilv)[COL[i]] * pct[slot][i]) / 1000);
const recipe = new Set(); { const r = J("recipes.json"), k = (r.columns || []).indexOf("itemId"); for (const x of r.data) recipe.add(Array.isArray(x) ? x[k] : x.itemId ?? x.result ?? x.id); }

const gear = [], usedIl = new Set(), over = [], skipped = {};
let crystal = null;
for (const x of rows) {
  const slot = +x.EquipSlotCategory;
  if (!slot) continue;
  const b = [];
  for (let i = 0; i < 6; i++) {
    const s = STATS.indexOf(+x[`BaseParam[${i}]`]);
    if (s < 0) continue;
    const nq = +x[`BaseParamValue[${i}]`]; let hq = nq;
    for (let j = 0; j < 6; j++) if (+x[`BaseParam{Special}[${j}]`] === STATS[s]) hq += +x[`BaseParamValue{Special}[${j}]`];
    b.push([s, nq, hq]);
  }
  if (!b.length) continue;
  const name = site.get(x.id)?.name;
  if (!name || !isTw(name)) continue;
  if (slot === 17) { const v = [0, 1, 2].map((s) => b.find((y) => y[0] === s)?.[1] || 0); if (crystal && crystal.join() !== v.join()) die("專家之證的數值不一致"); crystal = v; continue; }
  if (!SLOT[slot]) { skipped[slot] = (skipped[slot] || 0) + 1; continue; }
  const jobs = cat.get(+x.ClassJobCategory) || 0;
  if (!jobs) { skipped["沒有生產職業"] = (skipped["沒有生產職業"] || 0) + 1; continue; }
  const ilv = +x["Level{Item}"], hqOk = /true/i.test(x.CanBeHq);
  usedIl.add(ilv);
  for (const [s, nq, hq] of b) if ((hqOk ? hq : nq) > cap(ilv, slot, s)) over.push(name);
  gear.push([x.id, name, slot, +x["Level{Equip}"], ilv, jobs, (hqOk ? 1 : 0) | (/true/i.test(x.IsAdvancedMeldingPermitted) ? 2 : 0) | (/true/i.test(x.IsUnique) ? 4 : 0) | (recipe.has(x.id) ? 8 : 0), +x.MateriaSlotCount, b.map(([s, nq, hq]) => (hqOk && hq !== nq ? [s, nq, hq] : [s, nq]))]);
}
gear.sort((a, b) => b[4] - a[4] || a[0] - b[0]);
const mat = J("materia.json"), itemRow = new Map(rows.map((r) => [r.id, r]));
const materia = STATS.map((p) => (mat.data.find((m) => m.baseParam === p) || die("materia.json 沒有 " + p)).grades.map((g) => [g.itemId, g.name, g.value, +itemRow.get(g.itemId)["Level{Item}"]]));
const foods = J("foods.json").data.filter((f) => f.b.some((e) => STATS.includes(e[0]))).map((f) => [f.id, f.name, f.k === "food" ? 0 : 1, f.il, f.hq ? 1 : 0, f.b.filter((e) => STATS.includes(e[0])).map((e) => [STATS.indexOf(e[0]), ...e.slice(1)])]);
const out = {
  schema: "gear-calc", patch: J("_meta.json").gamePatch, updated: new Date().toISOString().slice(0, 10),
  source: "台服客戶端 Item／ItemLevel／BaseParam／ClassJobCategory ＋ data/materia.json、foods.json、recipes.json",
  note: "stats 的順序＝作業精度、加工精度、CP、獲得力、鑑別力、GP。gear: [id, 名稱, 部位, 裝備等級, 品級, 職業位元（CRP＝1…FSH＝1024）, 旗標 1可HQ 2可禁忌鑲嵌 4獨佔 8可製作, 保證鑲嵌孔, [[stat, NQ, HQ?]…]]。il[品級]、pct[部位] 是上限的兩個因子（相乘÷1000 四捨五入）。materia[stat]: [道具 id, 名稱, 數值, 裝備最低品級]。foods: [id, 名稱, 0料理／1藥品, 品級, 可HQ, [[stat, 是不是%, NQ值, NQ上限, HQ值, HQ上限]…]]",
  count: gear.length, stats: STATS.map((p) => bp.get(p).Name), base: [0, 0, 180, 0, 0, 400], crystal,
  il: Object.fromEntries([...usedIl].sort((a, b) => a - b).map((l) => [l, COL.map((c) => +il.get(l)[c])])), pct,
  tiers: mat.tiers.map((t) => [t.hq, t.nq]), materia, foods, gear,
};
console.log(`裝備 ${gear.length}，品級 ${usedIl.size} 種，料理藥品 ${foods.length}，專家之證 ${crystal}，略過 ${JSON.stringify(skipped)}`);
console.log(`  每個部位：${Object.keys(SLOT).map((s) => s + ":" + gear.filter((g) => g[2] === +s).length).join(" ")}`);
console.log(`  自帶數值超過上限：${over.join("、") || "無"}`);
if (over.length > 1 || gear.length < 2000) die("上限公式或件數不對");
const s = JSON.stringify(out); console.log(`${(s.length / 1024).toFixed(0)} KB，gzip ${(gzipSync(s).length / 1024).toFixed(0)} KB`);
if (!argv.includes("--apply")) console.log("（dry-run，加 --apply 才寫入）");
else { writeFileSync(join(ROOT, "data/gear-calc.json"), s); console.log("✓ 寫入 data/gear-calc.json"); }
