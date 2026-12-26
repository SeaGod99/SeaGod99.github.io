// build-foods.mjs — 產生 data/foods.json（料理與藥品的屬性加成，給 /tools/food/）
//
// ── 來源（全部是台服客戶端解包，名稱不必翻）────────────────────────
//   Item.ItemAction → ItemAction.Type  844／845＝料理、846＝藥品
//                     ItemAction.Data[1]＝ItemFood 的 row id、Data[2]＝持續秒數
//   ItemFood          最多三組 {屬性, 是否百分比, NQ 值／上限, HQ 值／上限}＋經驗加成
//   BaseParam         屬性的台服官方名
// 圖示、版本、可否交易取 data/items.json；配方取 recipes.json；NPC 金幣直購取 vendor-prices.json
//（**那三份重建後要重跑這支**，漏跑 validate-food.mjs 會紅）。
//
// ── 兩個照抄會寫錯的地方 ────────────────────────────────────────────
// ① `ItemFood.EXPBonus%` 每一列都填 3，**藥品那幾列也是**，但藥品的官方說明完全沒提經驗。
//    所以經驗只在官方說明寫得出「經驗」時才收，而且數字要一致，不一致就中止。
// ② 持續時間用官方說明裡的「持續時間：15分」核對 Data[2]，對不上就中止（欄位位移時會抓到）。
//
// 另拿 Teamcraft 的 foods.json／medicines.json（全球版）逐件比數值，只報告不中止——
// 全球版比台服新，改過數值的話台服客戶端才是對的。
//
// 執行（repo 根目錄）：
//   node scripts/build-foods.mjs            # dry-run
//   node scripts/build-foods.mjs --apply    # 寫入
//   node scripts/build-foods.mjs --offline  # 只用快取

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadTcSheet } from "./lib/tc-datamining.mjs";
import { isTw } from "./lib/tw-text.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data");
const apply = process.argv.includes("--apply");
const offline = process.argv.includes("--offline");
const J = (f) => JSON.parse(readFileSync(join(DATA, f), "utf8"));
const die = (m) => { console.error("✗ " + m); process.exit(1); };

// 屬性屬於哪一種用途。沒列到的一律歸「其他」（各種耐性、精煉度…），不會安靜消失。
const USE = {
  battle: [1, 2, 4, 5, 27, 22, 44, 45, 46, 19, 6, 3],
  craft: [70, 71, 11],
  gather: [72, 73, 10],
};
const useOf = (p) => Object.keys(USE).find((u) => USE[u].includes(p)) || "other";

const [foods, params, actions, tcItems] = await Promise.all([
  loadTcSheet("ItemFood", { offline, require: ["EXPBonus%", "BaseParam[0]", "IsRelative[0]", "Value[0]", "Max[0]", "Value{HQ}[0]", "Max{HQ}[0]"] }),
  loadTcSheet("BaseParam", { offline, require: ["Name"] }),
  loadTcSheet("ItemAction", { offline, require: ["Type", "Data[1]", "Data[2]"] }),
  loadTcSheet("Item", { offline, require: ["Name", "Description", "ItemAction", "CanBeHq", "Level{Item}"] }),
]);
const foodById = new Map(foods.map((f) => [f.id, f]));
const actById = new Map(actions.map((a) => [a.id, a]));
const paramName = new Map(params.map((p) => [p.id, p.Name]));
const items = new Map(J("items.json").data.map((i) => [i.id, i]));
const vendors = J("vendor-prices.json").data;

const recipeOf = new Map();
for (const r of J("recipes.json").data) if (!recipeOf.has(r.itemId)) recipeOf.set(r.itemId, r);

/* NPC 直購的連結只給「商店目錄裡真的有這位 NPC 賣這件」的（同 patch-collection-shop-links 的規則）。
   價錢與賣家照樣寫，只是不連過去。 */
const shopCache = new Map();
function inCatalogue(mapId, npcName, itemId) {
  if (!shopCache.has(mapId)) {
    const f = join(DATA, "npc-shops", mapId + ".json");
    shopCache.set(mapId, existsSync(f) ? JSON.parse(readFileSync(f, "utf8")).npcs : []);
  }
  return shopCache.get(mapId).some((n) => n.n === npcName && n.s.some((sh) => sh.tr.some((t) => t.g.some((g) => g[0] === itemId))));
}

/** 官方說明裡的「持續時間：15分」「持續時間 30分」→ 秒 */
function descSeconds(d) {
  const m = d.match(/持續時間[：:\s]*(\d+)\s*(分|秒)/);
  return m ? +m[1] * (m[2] === "分" ? 60 : 1) : null;
}

const out = [], usedParams = new Set();
const skipped = [], bad = [];
for (const it of tcItems) {
  if (!it.Name) continue;
  const a = actById.get(+it.ItemAction);
  if (!a || !["844", "845", "846"].includes(a.Type)) continue;
  const site = items.get(it.id);
  if (!site || !isTw(site.name)) { skipped.push(`${it.id} ${it.Name}`); continue; }
  const f = foodById.get(+a["Data[1]"]);
  if (!f) { bad.push(`${it.id} ${it.Name}：ItemFood 沒有 ${a["Data[1]"]}`); continue; }

  const bonuses = [];
  for (const k of [0, 1, 2]) {
    const p = +f[`BaseParam[${k}]`];
    if (!p) continue;
    const name = paramName.get(p);
    if (!isTw(name) && !/^[A-Z]{2}$/.test(name || "")) { bad.push(`${it.id} ${it.Name}：屬性 ${p} 沒有台服名`); continue; }
    const rel = f[`IsRelative[${k}]`] === "True";
    const row = [p, rel ? 1 : 0, +f[`Value[${k}]`], +f[`Max[${k}]`], +f[`Value{HQ}[${k}]`], +f[`Max{HQ}[${k}]`]];
    if (rel && !(row[3] > 0 && row[5] >= row[3])) bad.push(`${it.id} ${it.Name}：${name} 是百分比卻沒有上限`);
    usedParams.add(p);
    bonuses.push(row);
  }

  const sec = +a["Data[2]"], dsec = descSeconds(it.Description);
  if (dsec != null && dsec !== sec) bad.push(`${it.id} ${it.Name}：持續 ${sec} 秒，官方說明寫 ${dsec} 秒`);
  const exp = it.Description.match(/經驗[^\d]*(\d+)\s*%|經驗[^\d]*增加\s*(\d+)\s*%/);
  const kind = a.Type === "846" ? "med" : "food";
  const expPct = exp ? +(exp[1] || exp[2]) : 0;
  if (exp && expPct !== +f["EXPBonus%"]) bad.push(`${it.id} ${it.Name}：經驗 ${f["EXPBonus%"]}%，官方說明寫 ${expPct}%`);
  if (kind === "food" && !exp) bad.push(`${it.id} ${it.Name}：料理的官方說明沒有經驗加成`);

  const row = { id: it.id, name: site.name, k: kind, il: +it["Level{Item}"], ic: site.icon, pt: site.patch || null, sec, b: bonuses };
  if (expPct) row.x = expPct;
  if (it.CanBeHq === "True") row.hq = 1;
  if (site.marketable) row.mk = 1;
  const r = recipeOf.get(it.id);
  if (r) row.r = [r.id, r.job, r.level];
  const v = vendors[it.id];
  if (v) row.v = [v.p, v.n, v.m, inCatalogue(v.mi, v.n, it.id) ? v.mi : 0];
  out.push(row);
}
if (bad.length) die(`${bad.length} 件對不上，不寫檔：\n    ` + bad.slice(0, 12).join("\n    "));
if (out.length < 550) die(`只有 ${out.length} 件，少得不正常`);
out.sort((a, b) => b.il - a.il || a.id - b.id);

const order = [...Object.values(USE).flat(), ...[...usedParams].filter((p) => useOf(p) === "other").sort((a, b) => a - b)];
const stats = order.filter((p) => usedParams.has(p)).map((p) => [p, paramName.get(p), useOf(p)]);

// ── 與 Teamcraft（全球版）比對：只報告 ────────────────────────────
const tcFile = (f) => join(ROOT, "out_data/cache/craft-sim", f);
if (existsSync(tcFile("foods.json")) && existsSync(tcFile("medicines.json"))) {
  const T = new Map([...JSON.parse(readFileSync(tcFile("foods.json"), "utf8")), ...JSON.parse(readFileSync(tcFile("medicines.json"), "utf8"))].map((t) => [t.ID, t]));
  let same = 0; const diff = [], missing = [];
  for (const x of out) {
    const t = T.get(x.id);
    if (!t) { missing.push(x.name); continue; }
    const tb = new Map(Object.values(t.Bonuses || {}).map((b) => [b.ID, b]));
    const ok = x.b.length === tb.size && x.b.every(([p, rel, nq, nm, hq, hm]) => {
      const b = tb.get(p);
      return b && !!b.Relative === !!rel && b.Value === nq && (b.ValueHQ ?? b.Value) === hq && (!rel || (b.Max === nm && (b.MaxHQ ?? b.Max) === hm));
    });
    if (ok) same++; else diff.push(x.name);
  }
  console.log(`  與 Teamcraft 比對：${same} 件數值相同、${diff.length} 件不同${diff.length ? "（" + diff.slice(0, 6).join("、") + "）" : ""}、${missing.length} 件對方沒收`);
}

const n = (k) => out.filter((x) => x.k === k).length;
console.log(`  料理 ${n("food")}、藥品 ${n("med")}；屬性 ${stats.length} 種（${stats.map((s) => s[1]).join("、")}）`);
console.log(`  有配方 ${out.filter((x) => x.r).length}、NPC 賣 ${out.filter((x) => x.v).length}（目錄連得過去 ${out.filter((x) => x.v && x.v[3]).length}）、可交易 ${out.filter((x) => x.mk).length}`);
if (skipped.length) console.log(`  · 站上沒有這件物品，不收 ${skipped.length} 件：${skipped.slice(0, 5).join("、")}`);

const db = {
  schema: "foods", patch: J("_meta.json").gamePatch, updated: new Date().toISOString().slice(0, 10),
  source: "台服客戶端解包 ItemFood／ItemAction／BaseParam × items.json、recipes.json、vendor-prices.json",
  columns: { b: ["屬性 id", "是否百分比", "NQ 值", "NQ 上限", "HQ 值", "HQ 上限"], r: ["配方 id", "職業", "等級"], v: ["金幣", "NPC", "地圖", "商店目錄 mapId（0＝目錄沒有）"] },
  stats, count: out.length, data: out,
};
const text = JSON.stringify(db);
if (!apply) { console.log(`（dry-run，${(text.length / 1024).toFixed(0)}KB；加 --apply 寫入）`); process.exit(0); }
writeFileSync(join(DATA, "foods.json"), text);
console.log(`✓ data/foods.json — ${out.length} 件`);
