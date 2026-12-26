// build-gathering-bonus.mjs — 產生 data/gathering-bonus.json（採集點加成，給 /tools/gathering-bonus/）
//
// 台服客戶端 GatheringPoint → GatheringPointBonus（條件 GatheringCondition、效果 GatheringPointBonusType）。
// ⚠ GatheringPoint 的欄名與內容錯位（知識庫 §4.121）：節點 id 在「Count」、兩個加成在「GatheringPointBonus[1]」與「TerritoryType」。
//   GatheringPointBonus 的 _c2／_c5 沒有欄名：只有「上升型」有值，成對出現（鑑別力 3307～4266、20～60），當成上限。
// 2026-12-26 拿 Garland Tools 的 nodeBonusIndex 核對：站上採集點用到的條件與數值全部相同。
// 節點、座標、物品取自 data/gathering.json；沒有地圖座標的特殊區域（141 個）不收。
//
// 執行（repo 根目錄）：
//   node scripts/build-gathering-bonus.mjs            # dry-run
//   node scripts/build-gathering-bonus.mjs --apply    # 寫入
//   node scripts/build-gathering-bonus.mjs --offline  # 只用快取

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
const [points, rows, conds, types] = await Promise.all([
  load("GatheringPoint", ["Count", "GatheringPointBonus[1]", "TerritoryType"]), load("GatheringPointBonus", ["Condition", "ConditionValue", "BonusType", "BonusValue"]),
  load("GatheringCondition"), load("GatheringPointBonusType"),
]);
const bonus = new Map(rows.map((r) => [r.id, r]));
// 條件與效果的編號對到的官方文字：對不上就是表改了
const text = (list, id) => Object.values(list.find((x) => x.id === id) || {}).join("");
for (const [id, w] of [[14, "獲得力"], [15, "鑑別力"], [19, "GP上限"], [20, "裝備時"]]) if (!text(conds, id).includes(w)) die(`GatheringCondition ${id} 不是「${w}」了`);
for (const [id, w] of [[14, "獲得數＋"], [18, "採集次數/耐久＋"], [22, "額外採集獎勵發生率＋"], [23, "（上升型）"], [3, "可獲得"]]) if (!text(types, id).includes(w)) die(`GatheringPointBonusType ${id} 不是「${w}」了`);
const STAT = { 14: "g", 15: "p", 19: "gp", 20: "item" }, EFF = { 14: "yield", 18: "times", 22: "boon", 23: "boon", 3: "item" };

const items = new Map(J("items.json").data.map((x) => [x.id, x.name])), maps = new Map(J("maps.json").data.map((m) => [m.id, m.name]));
const byNode = new Map();
for (const p of points) if (+p.Count) (byNode.get(+p.Count) || byNode.set(+p.Count, []).get(+p.Count)).push([+p["GatheringPointBonus[1]"], +p.TerritoryType].filter(Boolean));

const usedB = {}, usedI = {}, nodes = [];
let noMap = 0, none = 0, odd = 0;
for (const n of J("gathering.json").data) {
  if (!n.coords || !maps.has(n.coords.mapId)) { noMap++; continue; }
  const pts = byNode.get(n.id) || [], ids = [...new Set(pts.flat())];
  const list = [];
  for (const id of ids) {
    const b = bonus.get(id), s = STAT[b?.Condition], e = EFF[b?.BonusType];
    if (!s || !e) { odd++; continue; }               // 新手採集點那幾個「靈巧」「連鎖」條件，60 級之後就沒有了
    if (s === "item") { const nm = items.get(+b.ConditionValue); if (!nm || !isTw(nm)) die("遺物工具查不到名稱 " + b.ConditionValue); usedI[b.ConditionValue] = nm; }
    usedB[id] = [s, +b.ConditionValue, e, +b.BonusValue, ...(+b._c2 ? [+b._c2, +b._c5] : [])];
    list.push(id);
  }
  const its = [...n.items, ...(n.hiddenItems || [])].filter((i) => i > 19 && isTw(items.get(i) || ""));      // 2–19 是碎晶、水晶、晶簇，到處都有
  its.forEach((i) => { usedI[i] = items.get(i); });
  if (!list.length) none++;
  const order = { g: 0, gp: 1, p: 2, item: 3 };
  list.sort((a, b) => order[usedB[a][0]] - order[usedB[b][0]] || a - b);
  nodes.push([n.id, n.job === "採掘師" ? 0 : 1, n.level, n.typeName, n.coords.mapId, Math.round(n.coords.x * 10) / 10, Math.round(n.coords.y * 10) / 10, n.legendary ? 2 : n.ephemeral ? 3 : n.limited ? 1 : 0, list, its]);
}
nodes.sort((a, b) => a[2] - b[2] || a[0] - b[0]);
const out = {
  schema: "gathering-bonus", patch: J("_meta.json").gamePatch, updated: new Date().toISOString().slice(0, 10),
  source: "台服客戶端 GatheringPoint／GatheringPointBonus ＋ data/gathering.json",
  note: "nodes: [節點 id, 0採掘師／1園藝師, 等級, 種類, mapId, x, y, 0常駐／1限時／2傳說／3短暫, 加成 id（一處最多帶兩項，同一片的各處不一定一樣）, 物品 id]。bonus[id]: [條件 g獲得力／p鑑別力／gp／item裝備道具, 門檻, 效果 yield獲得數／times次數／boon額外獎勵率／item採得到, 數值, 上限門檻, 上限數值]",
  count: nodes.length, maps: Object.fromEntries([...new Set(nodes.map((n) => n[4]))].map((m) => [m, maps.get(m)])), items: usedI, bonus: usedB, nodes,
};
console.log(`採集點 ${nodes.length}（沒有加成 ${none}、沒有地圖不收 ${noMap}、認不得的條件略過 ${odd}），加成 ${Object.keys(usedB).length} 種，物品 ${Object.keys(usedI).length} 件`);
if (nodes.length < 550 || Object.keys(usedB).length < 180) die("數量少得不合理");
if (Object.values(usedB).some((b) => b[4] && (b[4] <= b[1] || b[5] <= b[3]))) die("上升型的上限比起點小，欄位可能變了");
const s = JSON.stringify(out); console.log(`${(s.length / 1024).toFixed(0)} KB，gzip ${(gzipSync(s).length / 1024).toFixed(0)} KB`);
if (!argv.includes("--apply")) console.log("（dry-run，加 --apply 才寫入）");
else { writeFileSync(join(ROOT, "data/gathering-bonus.json"), s); console.log("✓ 寫入 data/gathering-bonus.json"); }
