// 製作筆記追蹤 → data/crafting-log/_index.json ＋ data/crafting-log/<職業 id>.json（給 /tools/crafting-log/）
//
// 來源全是台服客戶端：RecipeNotebookList（每一頁有哪些配方、照什麼順序）、NotebookDivision（頁名）、
// NotebookDivisionCategory（頁的分類）、Recipe、RecipeLevelTable。遊戲裡看到的頁就是這份。
//
// 列號的規則（沒有欄位寫，逐筆驗過：13,074 個配方的職業與等級全部對得上，對不上就中止）：
//   0–319    等級頁：職業 × 40 ＋ 區段（0＝1-5、1＝6-10 …）
//   1000 起  特別頁：1000 ＋（區段 id − 1000）× 8 ＋ 職業
//
// 區段 1062「検索対象外カテゴリ」是宇宙探索的專用配方，遊戲的製作筆記裡看不到，不收。
//
//   node scripts/build-crafting-log.mjs             # dry-run
//   node scripts/build-crafting-log.mjs --apply
//   node scripts/build-crafting-log.mjs --offline   # 只用快取

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { loadTcSheet } from "./lib/tc-datamining.mjs";
import { isTw } from "./lib/tw-text.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const APPLY = process.argv.includes("--apply"), offline = process.argv.includes("--offline");
const J = (f) => JSON.parse(readFileSync(join(ROOT, "data", f), "utf8"));
const die = (m) => { console.error("✗ " + m); process.exit(1); };

const o = { offline, keepUnnamed: true };
const [LIST, DIV, CAT, RECIPE, LEVEL] = await Promise.all(["RecipeNotebookList", "NotebookDivision", "NotebookDivisionCategory", "Recipe", "RecipeLevelTable"].map((n) => loadTcSheet(n, o)));
const byId = (a) => new Map(a.map((x) => [x.id, x]));
const div = byId(DIV), cat = byId(CAT), recipe = byId(RECIPE), level = byId(LEVEL);
const items = new Map(J("items.json").data.map((x) => [x.id, x]));
const JOBS = ["木工師", "鍛造師", "甲冑師", "金工師", "皮革師", "裁縫師", "鍊金術師", "烹調師"];
const quests = new Map(J("quests/_index.json").data.map((q) => [q[0], q[1].replace(/[\uE000-\uF8FF]/g, "").trim()]));
const HIDDEN = new Set([1062]);
const inMarket = new Set(J("items-market.json").data.map((r) => r[0])), inSim = new Set(J("craft-recipes.json").data.map((r) => r[0]));     // 連得過去的才給連結

/* ── 成就：累計完成並標記 N 種製作筆記中的木工配方 ── */
const ach = JOBS.map(() => []);
for (const a of J("achievements.json").data) {
  const m = a.desc.match(/累計完成並標記(\d+)種製作筆記中的(.+)配方/);
  if (!m) continue;
  const j = JOBS.findIndex((n) => n.startsWith(m[2]));
  if (j < 0) die("成就的職業認不出來：" + a.desc);
  ach[j].push([+m[1], a.id, a.name, a.item ? a.item.n : ""]);
}
ach.forEach((l, i) => { l.sort((a, b) => a[0] - b[0]); if (l.length < 6) die(JOBS[i] + " 的製作筆記成就少於 6 個"); });

const iconOf = (it) => +it.icon.match(/(\d{6})\.png/)[1];
const jobs = JOBS.map((name, i) => ({ id: 8 + i, name, pages: [], rec: [] })), mats = JOBS.map(() => new Map()), usedDiv = new Set(), noName = [];
for (const x of LIST) {
  const ids = [];
  for (let i = 0; `Recipe[${i}]` in x; i++) if (+x[`Recipe[${i}]`] > 0) ids.push(+x[`Recipe[${i}]`]);
  if (!ids.length) continue;
  if (ids.length !== +x.Count) die(`清單 ${x.id} 的配方數與 Count 不同`);
  const [j, d] = x.id < 1000 ? [Math.floor(x.id / 40), x.id % 40] : [(x.id - 1000) % 8, 1000 + Math.floor((x.id - 1000) / 8)];
  if (HIDDEN.has(d)) continue;
  const dv = div.get(d);
  if (!dv || !isTw(dv.Name) && !/^\d+-\d+$/.test(dv.Name)) die(`清單 ${x.id} 的頁名不對：${dv && dv.Name}`);
  const rows = [];
  for (const id of ids) {
    const r = recipe.get(id), lv = r && level.get(+r.RecipeLevelTable), it = r && items.get(+r["Item{Result}"]);
    if (!r || +r.CraftType !== j) die(`配方 ${id} 的職業與清單 ${x.id} 不同`);
    if (x.id < 1000) { const [a, b] = dv.Name.split("-").map(Number); if (+lv.ClassJobLevel < a || +lv.ClassJobLevel > b) die(`配方 ${id} 的等級不在 ${dv.Name}`); }
    if (!it || !isTw(it.name)) { noName.push(id); continue; }
    const ing = [];
    for (let k = 0; k < 8; k++) {
      const m = +r[`Item{Ingredient}[${k}]`], q = +r[`Amount{Ingredient}[${k}]`];
      if (!(m > 0 && q > 0)) continue;
      const mi = items.get(m);
      if (!mi || !isTw(mi.name)) die(`配方 ${id} 的素材 ${m} 沒有台服名`);
      ing.push(m, q); mats[j].set(m, mi);
    }
    rows.push([id, it.id, +lv.ClassJobLevel, +lv.Stars, +r["Amount{Result}"], ing, (inMarket.has(it.id) ? 1 : 0) | (inSim.has(id) ? 2 : 0)]);
    mats[j].set(it.id, it);
  }
  if (!rows.length) continue;
  usedDiv.add(d);
  jobs[j].pages.push([d, rows.length]);
  jobs[j].rec.push(...rows);
}
const all = jobs.flatMap((j) => j.rec.map((r) => r[0]));
if (new Set(all).size !== all.length) die("同一個配方出現在兩頁");

/* 頁的分類：等級頁自成一類；其餘照客戶端的 Index 排 */
const cats = [["等級", 0]], catAt = new Map();
[...new Set([...usedDiv].filter((d) => d >= 1000).map((d) => +div.get(d).NotebookDivisionCategory))].sort((a, b) => +cat.get(a).Index - +cat.get(b).Index).forEach((c) => { catAt.set(c, cats.length); cats.push([cat.get(c).Name, c]); });
const divs = {};
for (const d of [...usedDiv].sort((a, b) => a - b)) {
  const x = div.get(d), q = +x.QuestUnlock;
  divs[d] = [x.Name, d < 1000 ? 0 : catAt.get(+x.NotebookDivisionCategory)];
  if (q > 65535 && quests.has(q)) divs[d].push(q, quests.get(q));
}

/* 每職一檔：配方照遊戲順序；素材與成品的名稱、圖示放共用表 */
const patch = J("_meta.json").gamePatch, files = [];
jobs.forEach((j, i) => {
  const m = [...mats[i]].sort((a, b) => a[0] - b[0]);
  files.push([`${j.id}.json`, { job: j.id, pages: j.pages, rec: j.rec, item: Object.fromEntries(m.map(([id, it]) => [id, [it.name, iconOf(it)]])) }]);
});
files.push(["_index.json", {
  patch, note: "台服客戶端 RecipeNotebookList／NotebookDivision。職業檔 rec：[配方 id, 成品 id, 等級, 星數, 一次做幾個, [素材 id, 數量, …], 連得到的頁（1 市場・2 製作模擬器）]，照 pages 的 [頁 id, 幾個] 依序切",
  count: all.length, cats: cats.map((c) => c[0]), divs,
  jobs: jobs.map((j, i) => [j.id, j.name, j.rec.length, ach[i]]),
}]);

console.log(`連得到市場頁 ${jobs.flatMap((j) => j.rec).filter((r) => r[6] & 1).length}、製作模擬器 ${jobs.flatMap((j) => j.rec).filter((r) => r[6] & 2).length}`);
console.log(`配方 ${all.length} 個、頁 ${usedDiv.size} 種；沒有台服名而略過 ${noName.length}`);
jobs.forEach((j, i) => console.log(`  ${j.name} ${j.rec.length} 個／${j.pages.length} 頁；成就 ${ach[i].map((a) => a[0]).join("、")}`));
console.log("  分類：" + cats.map((c) => c[0]).join("、"));
files.forEach(([f, d]) => console.log(`  ${f} gzip ${(gzipSync(JSON.stringify(d)).length / 1024).toFixed(0)}KB`));
if (all.length < 11500) die("配方太少，中止");
if (!APPLY) { console.log("（dry-run；加 --apply 寫入）"); process.exit(0); }
mkdirSync(join(ROOT, "data", "crafting-log"), { recursive: true });
for (const [f, d] of files) writeFileSync(join(ROOT, "data", "crafting-log", f), JSON.stringify(d));
console.log("✓ 寫入 data/crafting-log/（9 檔）");
