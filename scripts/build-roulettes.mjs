// build-roulettes.mjs — 產生 data/roulettes.json（隨機任務會抽到哪些副本，給 /tools/roulettes/）
//
// ── 來源（全部是台服客戶端解包）──────────────────────────────────────
//   ContentRoulette         名稱、需要等級與品級、三種神典石（Reward{TomeA/B/C}）、OpenRule
//   ContentFinderCondition  每一種隨機任務一個旗標欄（LevelingRoulette…），True 的就在池子裡
//   TomestonesItem          Tomestones 1／2／3 ＝ TomeA／B／C 是哪一種神典石
//   Quest                   解鎖任務（scripts/lib/duty-unlock.mjs）
//
// 2026-12-26 拿 consolegameswiki 的 Duty Roulette 核對：十種的神典石數量逐一相同；
// OpenRule 2 的三種（高難度、滿級、指導者）正是寫「要全部解鎖才開放」的那幾種。
// OpenRule 1 的查得到「解鎖 2 個以上」的只有部分，沒查到的不寫（need 留 null）。
//
// 不收「每日挑戰：紛爭前線」（戰場每天固定一張，不是抽的）、水晶衝突、金碟的賽鳥。
//
// 執行（repo 根目錄）：
//   node scripts/build-roulettes.mjs            # dry-run
//   node scripts/build-roulettes.mjs --apply    # 寫入
//   node scripts/build-roulettes.mjs --offline  # 只用快取

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadTcSheet } from "./lib/tc-datamining.mjs";
import { loadDutyUnlock } from "./lib/duty-unlock.mjs";
import { isTw } from "./lib/tw-text.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const J = (f) => JSON.parse(readFileSync(join(ROOT, "data", f), "utf8"));
const apply = process.argv.includes("--apply"), offline = process.argv.includes("--offline");
const die = (m) => { console.error("✗ " + m); process.exit(1); };

// 隨機任務的 id → 池子的旗標欄、開放條件。all＝要全部解鎖（OpenRule 2）、2＝解鎖兩個以上（wiki 有寫的）
const POOL = {
  5: ["ExpertRoulette", "all"], 8: ["LevelCapRoulette", "all"], 2: ["HighLevelRoulette", 2], 1: ["LevelingRoulette", null], 6: ["TrialRoulette", 2],
  3: ["MSQRoulette", null], 4: ["GuildHestRoulette", 2], 15: ["AllianceRoulette", 2], 17: ["NormalRaidRoulette", null], 9: ["MentorRoulette", "all"],
};

const [rows, cfc, tomes, items, unlockOf] = await Promise.all([
  loadTcSheet("ContentRoulette", { offline, require: ["Name", "RequiredLevel", "ItemLevel{Required}", "Reward{TomeA}", "Reward{TomeB}", "Reward{TomeC}", "OpenRule", "SortKey"] }),
  loadTcSheet("ContentFinderCondition", { offline, require: ["Name", "ContentLinkType", "Content", "ClassJobLevel{Required}", "ItemLevel{Required}", ...Object.values(POOL).map((p) => p[0])] }),
  loadTcSheet("TomestonesItem", { offline, keepUnnamed: true, require: ["Item", "Tomestones"] }),
  loadTcSheet("Item", { offline, require: ["Name"] }),
  loadDutyUnlock({ offline, prefer: new Set(J("msq.json").data.map((q) => q.id)) }),
]);
const GP = parseFloat(J("_meta.json").gamePatch);
const site = new Map(J("dungeons.json").data.map((d) => [d.id, d]));
const quests = new Set(J("quests/_index.json").data.map((q) => q[0]));

const tomeName = (n) => {
  const t = tomes.filter((x) => +x.Tomestones === n);
  if (t.length !== 1) die(`TomestonesItem 的 Tomestones=${n} 有 ${t.length} 列`);
  return items.find((i) => i.id === +t[0].Item).Name;
};

const duties = {}, noQuest = [], cut = [];
const roulettes = Object.entries(POOL).map(([id, [flag, need]]) => {
  const r = rows.find((x) => x.id === +id);
  if (!r || !isTw(r.Name)) die("ContentRoulette 沒有 " + id);
  if ((need === "all") !== (r.OpenRule === "2")) die(`${r.Name} 的 OpenRule 變成 ${r.OpenRule}，開放條件要重查`);
  const pool = cfc.filter((c) => c.Name && c[flag] === "True").filter((c) => {
    const d = site.get(c.id);
    if (!d || !d.name) die(`${r.Name} 的 ${c.Name} 不在 dungeons.json`);
    if (d.patch && parseFloat(d.patch) > GP) { cut.push(c.Name); return false; }
    return true;
  }).sort((a, b) => +a["ClassJobLevel{Required}"] - +b["ClassJobLevel{Required}"] || +a.SortKey - +b.SortKey);
  if (pool.length < 2) die(r.Name + " 的池子只有 " + pool.length + " 個");
  for (const c of pool) {
    if (duties[c.id]) continue;
    const q = unlockOf(c);
    if (!q) noQuest.push(c.Name);
    if (q && q.id && !quests.has(q.id)) die(`${c.Name} 的解鎖任務 ${q.id} ${q.name} 不在任務查詢頁`);
    duties[c.id] = [site.get(c.id).name, +c["ClassJobLevel{Required}"], +c["ItemLevel{Required}"], ...(q ? [q.id, q.name, q.lv] : [])];
  }
  return { id: +id, name: r.Name, lv: +r.RequiredLevel, il: +r["ItemLevel{Required}"], tome: ["A", "B", "C"].map((k) => +r[`Reward{Tome${k}}`]), need, pool: pool.map((c) => c.id) };
});

const out = {
  schema: "roulettes", patch: J("_meta.json").gamePatch, updated: new Date().toISOString().slice(0, 10),
  source: "台服客戶端 ContentRoulette／ContentFinderCondition／TomestonesItem／Quest",
  note: "duties: {副本 id: [名稱, 需要等級, 需要品級, 解鎖任務 id（0＝依職業或軍團拆成好幾份）, 解鎖任務名, 任務等級]}；沒有後三欄＝客戶端沒寫解鎖任務",
  count: roulettes.length, tomes: [1, 2, 3].map(tomeName), roulettes, duties,
};
console.log(roulettes.map((r) => `${r.name}　Lv${r.lv} 品級 ${r.il}　神典石 ${r.tome.join("/")}　${r.pool.length} 個${r.need ? "（" + (r.need === "all" ? "要全部解鎖" : "解鎖 2 個以上") + "）" : ""}`).join("\n"));
console.log("神典石", out.tomes.join("、"), "；副本", Object.keys(duties).length, "個，沒有解鎖任務的", noQuest.length, "：", noQuest.join("、"));
if (cut.length) console.log("還沒開放、不收：", cut.join("、"));
if (!apply) console.log("dry-run；加 --apply 寫入");
else { writeFileSync(join(ROOT, "data/roulettes.json"), JSON.stringify(out)); console.log("✓ 寫入 data/roulettes.json"); }
