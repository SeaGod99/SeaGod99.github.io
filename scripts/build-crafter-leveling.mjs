// build-crafter-leveling.mjs — 產生 data/crafter-leveling.json（製作職練級路線，給 /tools/crafter-leveling/）
//
// 做什麼交給誰、一件給多少經驗：
//   重建伊修加爾德 台服客戶端 HWDCrafterSupply → HWDCrafterSupplyReward：20／40／60／70 級各一件，三段收藏價值各給固定經驗。
//                 只收第四期（index 17–22，現在還在收的那一批）、且 80 級以前的（80 級以後每件只給 1,000）。
//                 重建期間與結束後兩組獎勵的經驗相同，不同就中止。
//   收藏品交納    CollectablesShop（RewardType 1）→ CollectablesShopItem → Refine（要多少收藏價值）＋ RewardScrip（給多少）。
//                 經驗＝「LevelMax 那一級升級所需經驗」× ExpRatio ÷ 1000；配方等級一律等於 LevelMax，所以做得出來的人拿到的就是這個數字。
//                 等級太高會變成只給 1,000（從哪一級開始不一定，最早是高 10 級），所以只算到配方等級 +9（知識庫 §4.161）。
//   製作理符      頁面自己讀 craft-leves.json；這裡只補「交的那一件要哪些材料」。
//   軍需品調達    GCSupplyDuty（列號＝等級）＋ GCSupplyDutyReward 的 Experience{Supply}。
//
// 兩份交納的數值逐件和 Teamcraft collectables.json 核對，對不上就中止。
// **換台服版本後、items／recipes／craft-leves／npcs 重建後要重跑**。
//
// 執行（repo 根目錄）：node scripts/build-crafter-leveling.mjs [--apply] [--offline]

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { loadTcSheet } from "./lib/tc-datamining.mjs";
import { jobNameById } from "./lib/official-terms.mjs";
import { isTw } from "./lib/tw-text.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const J = (f) => JSON.parse(readFileSync(join(ROOT, "data", f), "utf8"));
const argv = process.argv.slice(2), offline = argv.includes("--offline"), die = (m) => { console.error("✗ " + m); process.exit(1); };
const load = (n, require) => loadTcSheet(n, { offline, require });

const TC_CACHE = join(ROOT, "out_data", "cache", "tc-collectables-now.json");
const TC_URL = "https://raw.githubusercontent.com/ffxiv-teamcraft/ffxiv-teamcraft/staging/libs/data/src/lib/json/collectables.json";
if (!existsSync(TC_CACHE)) {
  if (offline) die("--offline 但找不到 " + TC_CACHE);
  const r = await fetch(TC_URL); if (!r.ok) die(TC_URL + " HTTP " + r.status);
  writeFileSync(TC_CACHE, await r.text());
}
const LATE = 9;   // 收藏品最多用到配方等級 +9
const teamcraft = JSON.parse(readFileSync(TC_CACHE, "utf8"));

const [hwd, hwdReward, shop, shopItem, refine, scrip, duty, dutyReward] = await Promise.all([
  load("HWDCrafterSupply", ["Item{TradeIn}[17]", "Level[17]", "LevelMax[17]", "BaseCollectable{Rating}[17]", "HighCollectable{Reward}[PostPhase][17]"]),
  load("HWDCrafterSupplyReward", ["ScriptReward{Amount}", "ExpReward"]),
  load("CollectablesShop", ["RewardType", "Quest", "ShopItems[0]"]), load("CollectablesShopItem", ["Item", "LevelMin", "LevelMax", "CollectablesShopRefine", "CollectablesShopRewardScrip"]),
  load("CollectablesShopRefine", ["LowCollectability", "MidCollectability", "HighCollectability"]),
  load("CollectablesShopRewardScrip", ["Currency", "LowReward", "ExpRatioLow", "ExpRatioMid", "ExpRatioHigh"]),
  load("GCSupplyDuty", ["Item[0][0]", "ItemCount[0][0]"]), load("GCSupplyDutyReward", ["Experience{Supply}"]),
]);
const site = new Map(J("items.json").data.map((x) => [x.id, x])), leves = J("craft-leves.json");
const recipes = J("recipes.json").data, byId = new Map(recipes.map((r) => [r.id, r])), byItem = new Map();
for (const r of recipes) (byItem.get(r.itemId) || byItem.set(r.itemId, []).get(r.itemId)).push(r);
const nameOf = (id) => { const n = site.get(id)?.name; return n && isTw(n) ? n : null; };
const JOBS = [8, 9, 10, 11, 12, 13, 14, 15].map(jobNameById);

const names = {}, mats = {}, use = (id) => { const n = nameOf(id); if (!n) die(`物品 ${id} 沒有台服名`); names[id] = n; return id; };
/** 做一次要哪些材料：[一次做出幾個, 材料, 數量, …] */
function addMats(r) {
  if (!r || mats[r.itemId]) return;
  use(r.itemId); mats[r.itemId] = [r.yield || 1, ...r.ingredients.flatMap((g) => [use(g.itemId), g.qty])];
}

// ── 重建與收藏品 ───────────────────────────────────────────
const turnIn = [], off = [], T = ["Base", "Mid", "High"], T3 = ["Low", "Mid", "High"];
const reward = new Map(hwdReward.map((r) => [r.id, r]));
const check = (id, lv, rate, exp, amount) => {
  const t = teamcraft[id]; if (!t) { off.push(`${id} ${nameOf(id)}：Teamcraft 沒有`); return; }
  const a = [lv, ...rate, ...exp, ...amount].join(), b = [t.level, ...["base", "mid", "high"].map((k) => t[k].rating), ...["base", "mid", "high"].map((k) => t[k].exp), ...["base", "mid", "high"].map((k) => t[k].scrip)].join();
  if (a !== b) off.push(`${id} ${nameOf(id)}：${a} ≠ ${b}`);
};
const jobRecipe = (id, j) => (byItem.get(id) || []).find((r) => r.jobId === j + 8);

hwd.filter((r) => r.id >= 1 && r.id <= 8).forEach((r, j) => {
  for (let i = 17; i <= 22; i++) {
    const id = +r[`Item{TradeIn}[${i}]`], lv = +r[`Level[${i}]`]; if (!id || lv >= 80) continue;
    if (!/^第四期/.test(nameOf(id) || "")) die(`HWDCrafterSupply 第 ${i} 欄不是第四期：${id} ${nameOf(id)}`);
    const rate = T.map((k) => +r[`${k}Collectable{Rating}[${i}]`]), rw = T.map((k) => reward.get(+r[`${k}Collectable{Reward}[PostPhase][${i}]`]));
    T.forEach((k, n) => { if (reward.get(+r[`${k}Collectable{Reward}[${i}]`]).ExpReward !== rw[n].ExpReward) die(`${id}：重建期間和結束後給的經驗不同，要人工確認現在是哪一組`); });
    const exp = rw.map((x) => +x.ExpReward), amount = rw.map((x) => +x["ScriptReward{Amount}"]), rec = jobRecipe(id, j);
    if (!rec) die(`${id} ${nameOf(id)} 沒有 ${JOBS[j]} 的配方`);
    check(id, lv, rate, exp, amount); addMats(rec);
    turnIn.push([0, j, use(id), rec.id, lv, +r[`LevelMax[${i}]`], ...rate, ...exp, 28063, ...amount]);
  }
});

const R = new Map(refine.map((r) => [r.id, r])), S = new Map(scrip.map((r) => [r.id, r]));
// 給經驗的只有「一流工匠的新工作」開的那一間：RewardType 2 是換材料，3866627（沒有解鎖任務）回收的是舊版收藏品
const okShop = shop.filter((r) => r.RewardType === "1" && +r.Quest === 67631); if (okShop.length !== 1) die(`CollectablesShop 給經驗的店應該是 1 間，現在 ${okShop.length} 間`);
const rowsOf = new Set(okShop.flatMap((r) => Object.entries(r).filter(([k, v]) => /^ShopItems/.test(k) && +v).map(([, v]) => +v)));
if (!rowsOf.size) die("CollectablesShop 讀不到商品欄，欄名可能改了");
const rawItems = shopItem.filter((r) => rowsOf.has(Math.trunc(r.id)) && +r.Item);
for (const r of rawItems) {
  const f = R.get(+r.CollectablesShopRefine), s = S.get(+r.CollectablesShopRewardScrip); if (!f || !s || !+f.LowCollectability || !+s.ExpRatioHigh) continue;
  const id = +r.Item, recs = (byItem.get(id) || []).filter((x) => x.jobId <= 15); if (!recs.length || !nameOf(id)) continue;   // 採集的收藏品沒有配方
  const lv = +r.LevelMin, top = +r.LevelMax, rate = T3.map((k) => +f[k + "Collectability"]), ratio = T3.map((k) => +s["ExpRatio" + k]), amount = T3.map((k) => +s[k + "Reward"]), money = teamcraft[id]?.reward;
  if (!nameOf(money) || !/票$/.test(nameOf(money))) die(`${id} ${nameOf(id)} 給的票據查不到：${money}`);
  check(id, lv, rate, ratio, amount);
  if (top > 99) continue;   // 100 級才做得出來的，已經沒有經驗可以練
  const exp = ratio.map((x) => Math.floor(leves.expToNext[top] * x / 1000));
  for (const rec of recs) {
    if (rec.level !== top) die(`${id} ${nameOf(id)}：配方 Lv${rec.level} 不等於 LevelMax ${top}，經驗的算法要重新確認`);
    addMats(rec); turnIn.push([1, rec.jobId - 8, use(id), rec.id, top, Math.min(99, top + LATE), ...rate, ...exp, use(money), ...amount]);
  }
}
use(28063);
if (off.length) { console.error(off.slice(0, 10).join("\n")); die(`有 ${off.length} 件和 Teamcraft 對不上`); }
turnIn.sort((a, b) => a[1] - b[1] || a[0] - b[0] || a[4] - b[4] || a[2] - b[2]);

// ── 理符交的那一件 ─────────────────────────────────────────
let noRecipe = 0;
for (const l of leves.data) for (const t of l.turnIn) { const r = byId.get(t.recipeId); if (r) addMats(r); else noRecipe++; }

// ── 軍需品：列號＝等級，三欄是輪流出現的三種 ───────────────
// ⚠ 職業那一維**不是** ClassJob 的順序：第 0–7 格依序是木工、烹調、鍊金、甲冑、皮革、金工、裁縫、鍛造。逐級和 Teamcraft 核對，順序錯了一定對不上
const DUTY_AT = [0, 7, 3, 5, 4, 6, 2, 1];
const tcSupply = JSON.parse(readFileSync(join(ROOT, "out_data", "cache", "tc-gc-supply.json"), "utf8")), supply = [0]; let seen = 0, none = 0;
for (let lv = 1; lv < 100; lv++) {
  const d = duty.find((r) => r.id === lv), xp = +dutyReward.find((r) => r.id === lv)["Experience{Supply}"];
  supply.push([xp, ...JOBS.map((_, j) => {
    const out = []; for (let k = 0; k < 3; k++) { const id = +d[`Item[${k}][${DUTY_AT[j]}]`], n = +d[`ItemCount[${k}][${DUTY_AT[j]}]`]; if (id && nameOf(id) && !out.includes(id)) { const was = tcSupply[lv]?.[j + 8]?.find((x) => x.itemId === id)?.reward.xp; if (was !== xp) die(`軍需品 Lv${lv} ${nameOf(id)}：${xp} ≠ Teamcraft 的 ${was}`); seen++; out.push(use(id), n); } }
    if (!out.length) none++; return out;   // 客戶端這一格是空的：15 格，全在 41 級以前
  })]);
}

if (none > 15) die(`軍需品有 ${none} 格是空的（7.3 是 15 格），欄位可能錯位`);

const npc = new Map(J("npcs.json").data.map((n) => [n.id, n])), mapName = new Map(J("maps.json").data.map((m) => [m.id, m.name]));
const spot = (id) => { const n = npc.get(id); if (!n?.coords || !isTw(n.name)) die("NPC " + id); return [n.name, n.coords.mapId, mapName.get(n.coords.mapId), n.coords.x, n.coords.y]; };
const quest = new Map(J("quests/_index.json").data.map((q) => [q[0], q])), unlock = (id) => { const q = quest.get(id); if (!q) die("任務 " + id); return [id, q[1], q[2]]; };
// 收藏品交易員：三大城和摩杜納不用解鎖，其他的要先做完當地的任務，畫面只列前四位
const APPRAISER = [1003632, 1003076, 1001616, 1013396];
for (const id of APPRAISER) if (npc.get(id)?.name !== "收藏品交易員") die("收藏品交易員的編號變了：" + id);

const count = [0, 1].map((k) => turnIn.filter((t) => t[0] === k).length);
for (const [k, n] of [["重建", count[0]], ["收藏品", count[1]]]) console.log(`${k} ${n} 件（每個職業 ${[...new Set(JOBS.map((_, j) => turnIn.filter((t) => t[1] === j && t[0] === (k === "重建" ? 0 : 1)).length))].join("／")}）`);
if (JOBS.some((_, j) => turnIn.filter((t) => t[1] === j && !t[0]).length !== 4)) die("每個職業的重建交納應該是 4 件");
for (let lv = 50; lv < 100; lv++) for (let j = 0; j < 8; j++) if (!turnIn.some((t) => t[0] === 1 && t[1] === j && t[4] <= lv && t[5] >= lv)) die(`${JOBS[j]} Lv${lv} 沒有收藏品可以交`);
console.log(`理符的成品查不到配方 ${noRecipe} 件；配方 ${Object.keys(mats).length} 個；軍需品和 Teamcraft 對過 ${seen} 件`);

const db = {
  schema: "crafter-leveling", patch: J("_meta.json").gamePatch, updated: new Date().toISOString().slice(0, 10),
  source: "台服客戶端 HWDCrafterSupply(Reward)／CollectablesShop*／GCSupplyDuty(Reward) ＋ data/recipes.json、craft-leves.json、npcs.json；交納數值逐件和 Teamcraft 核對",
  note: "turnIn 每列見 columns：kind 0＝重建、1＝收藏品；lv–to＝哪些等級交才給這麼多；rate＝要多少收藏價值；money＝另外給的票據。mats[物品]＝[一次做出幾個, 材料, 數量, …]。supply[等級]＝[經驗, 各職業 [物品, 數量, …]]。",
  count: turnIn.length, jobs: JOBS,
  npc: { hwd: spot(1031677), check: spot(1031693), col: APPRAISER.map(spot) }, unlock: { hwd: unlock(69208), col: unlock(67631) },
  columns: ["kind", "job", "itemId", "recipeId", "lv", "to", "rateLow", "rateMid", "rateHigh", "expLow", "expMid", "expHigh", "money", "low", "mid", "high"],
  turnIn, supply, mats, names,
};
const s = JSON.stringify(db);
console.log(`${(s.length / 1024).toFixed(0)}KB（gzip ${(gzipSync(s).length / 1024).toFixed(1)}KB）`);
if (!argv.includes("--apply")) console.log("（dry-run，未寫入；加 --apply 才寫）");
else { writeFileSync(join(ROOT, "data", "crafter-leveling.json"), s); console.log("✓ data/crafter-leveling.json；接著跑 sync-meta.mjs --apply"); }
