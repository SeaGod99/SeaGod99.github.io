// build-hotbar.mjs — 產生 data/hotbar.json（每個職業放得上快速鍵的技能，給 /tools/hotbar/）
//
// ── 來源（全部是台服客戶端解包）──────────────────────────────────────
//   Action             職業技能與職能技能（IsPlayerAction、不是 PvP、等級 > 0；0 級的是宇宙探索、特殊場地才有的）
//   CraftAction        製作職的技能（八職各一個 id、圖示不同）；只收 craft-actions.json 有的，舊版已經刪掉的不收
//   AozAction          青魔法（指令是「青魔法技能」不是「設置」）
//   ReplaceAction      練到幾級會被哪個技能取代：Type＝3 時 Param＝Trait 的列號
//   TraitTransient     同一件事的文字版「A變為B」。巨岩、毀滅、注藥這幾串沒有寫在 ReplaceAction 裡（那邊的取代目標是 0），靠這個補
//   ActionTransient    說明寫「無法設置到快速鍵」的不收
//   GeneralAction      衝刺、傳送、隨機坐騎這些（指令是「共通技能」）
//
// ⚠ Trait.csv 的欄名錯位：等級在標「Quest」的欄。下面拿 ReplaceAction 的每一筆去對取代後技能的學習等級，對不上就中止。
//
// 執行：node scripts/build-hotbar.mjs（dry-run）／--apply／--offline

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { loadTcSheet } from "./lib/tc-datamining.mjs";
import { isTw } from "./lib/tw-text.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const J = (f) => JSON.parse(readFileSync(join(ROOT, "data", f), "utf8"));
const apply = process.argv.includes("--apply"), offline = process.argv.includes("--offline");
const die = (m) => { console.error("✗ " + m); process.exit(1); };
const sheet = (n, require) => loadTcSheet(n, { offline, require });

const JOBS = "PLD WAR DRK GNB WHM SCH AST SGE MNK DRG NIN SAM RPR VPR BRD MCH DNC BLM SMN RDM PCT BLU CRP BSM ARM GSM LTW WVR ALC CUL MIN BTN FSH".split(" ");
const CRAFT = JOBS.slice(22, 30), LAND = JOBS.slice(30);

const [act, actT, craft, rep, trait, traitT, cat, cjc, cj, aoz, general] = await Promise.all([
  sheet("Action", ["Name", "Icon", "ActionCategory", "ClassJobLevel", "IsRoleAction", "IsPvP", "IsPlayerAction", "ClassJobCategory"]), sheet("ActionTransient", ["Description"]),
  sheet("CraftAction", ["Name", "Description", "Icon", "ClassJob", "ClassJobLevel"]), sheet("ReplaceAction", ["Action", "Type1", "Param1", "ReplaceAction1"]),
  sheet("Trait", ["Name", "Quest"]), sheet("TraitTransient", ["Description"]), sheet("ActionCategory", ["Name"]), sheet("ClassJobCategory", ["PLD", "PCT"]), sheet("ClassJob", ["Abbreviation"]),
  sheet("AozAction", ["Action"]), sheet("GeneralAction", ["Name", "Icon", "UIPriority"]),
]);
const by = (rows) => new Map(rows.map((r) => [+r.id, r]));
const A = by(act), T = by(trait), C = by(cjc), CAT = by(cat), DESC = by(actT), TT = by(traitT);
const yes = (v) => v === "True" || v === true;
const cats = ["戰技", "魔法", "青魔法", "能力", "職能技能", "製作技能", "採集技能"];                       // 畫面照這個順序
const ci = (n) => { const i = cats.indexOf(n); if (i < 0) die("沒看過的技能種類：" + n); return i; };

const acts = {}, jobs = {}, noTw = [], noSlot = [];
const put = (id, name, icon, lv, c) => { acts[id] = [name, +icon, +lv, ci(c)]; };

// ── 每個職業能用的 ──
const pool = act.filter((x) => yes(x.IsPlayerAction) && !yes(x.IsPvP) && x.Name && +x.ClassJobLevel > 0);
const blue = new Set(aoz.map((r) => +r.Action).filter(Boolean));
for (const j of JOBS) {
  jobs[j] = pool.filter((x) => yes(C.get(+x.ClassJobCategory)?.[j])).filter((x) => {
    if (!isTw(x.Name)) { noTw.push(x.Name); return false; }
    if (/無法設置到快速鍵/.test(DESC.get(+x.id)?.Description || "")) { noSlot.push(x.Name); return false; }
    if (j === "BLU" && !yes(x.IsRoleAction)) return blue.has(+x.id);                      // 讚歌有兩列，只有一列在青魔法書裡
    return true;
  }).map((x) => {
    const role = yes(x.IsRoleAction) && !LAND.includes(j);
    put(x.id, x.Name, x.Icon, x.ClassJobLevel, blue.has(+x.id) ? "青魔法" : role ? "職能技能" : CRAFT.includes(j) ? "製作技能" : LAND.includes(j) ? "採集技能" : CAT.get(+x.ActionCategory).Name);
    return +x.id;
  });
}
// 製作職的 CraftAction：id 走 craft-actions.json（舊版刪掉的技能還留在 CraftAction 裡，不能整張收）
const CA = by(craft), abbr = by(cj);
for (const x of J("craft-actions.json").data) {
  if (x.nameSrc !== "craft") continue;                                                       // 其餘的在 Action 裡，上面收過了
  const slot = !/無法設置到快速鍵/.test(CA.get(x.ids[0])?.Description || ""); if (!slot) { noSlot.push(x.name); continue; }
  for (const id of x.ids) {                                                                  // 職業看這一列自己的 ClassJob：ids 的順序不是每個技能都照職業排（精修、觀察）
    const r = CA.get(id), j = abbr.get(+r?.ClassJob)?.Abbreviation; if (r?.Name !== x.name || !CRAFT.includes(j)) die(`CraftAction ${id} 不是「${x.name}」`);
    put(id, r.Name, r.Icon, r.ClassJobLevel, "製作技能"); jobs[j].push(id);
  }
}
for (const j of CRAFT) {
  const have = jobs[j].map((i) => acts[i][0]), miss = J("craft-actions.json").data.map((x) => x.name).filter((n) => !have.includes(n) && !noSlot.includes(n));
  if (new Set(have).size !== have.length || miss.length) die(`${j} 的製作技能重複或少了：${miss.join("、")}`);
}

// ── 練到幾級被取代 ──
const next = new Map();                                                                    // 舊 id → [[等級, 新 id]…]
const link = (a, b, lv) => { if (!next.has(a)) next.set(a, []); if (!next.get(a).some((x) => x[1] === b)) next.get(a).push([lv, b]); };
let direct = 0, fromText = 0;
for (const r of rep) for (const k of [1, 2, 3]) {
  if (r["Type" + k] !== "3") continue;
  const a = +r.Action, b = +r["ReplaceAction" + k], lv = +T.get(+r["Param" + k])?.Quest;
  if (!acts[a] || !acts[b]) continue;
  if (acts[b][2] !== lv) die(`${acts[a][0]} → ${acts[b][0]}：特性等級 ${lv}，技能等級 ${acts[b][2]}（Trait 的欄位位移了？）`);
  link(a, b, lv); direct++;
}
for (const j of JOBS.slice(0, 21)) {
  const id = new Map(jobs[j].map((i) => [acts[i][0], i]));
  for (const t of trait) {
    if (!yes(C.get(+t.Level)?.[j])) continue;                                               // 標「Level」的欄其實是 ClassJobCategory
    for (const m of (TT.get(+t.id)?.Description || "").replace(/<[^>]*>/g, "").matchAll(/(?:^|[\n，、])([^\n，、：]+?)變為([^\n，、。]+)/g)) {
      const a = id.get(m[1].trim()), b = id.get(m[2].trim()), lv = +t.Quest;
      if (!a || !b || acts[b][2] !== lv || next.get(a)?.some((x) => x[1] === b)) continue;   // 等級對不上＝那是「某個狀態中暫時變成」，不是升級
      link(a, b, lv); fromText++;
    }
  }
}
// 串成「基本款 → 進階款 → …」：基本款＝沒有誰會變成它
const group = (ids) => {
  const mine = new Set(ids), to = new Set(ids.flatMap((i) => (next.get(i) || []).map((x) => x[1]))), out = [];
  for (const i of ids) {
    if (to.has(i)) continue;
    const seen = new Set([i]), q = [i];
    while (q.length) for (const [, b] of next.get(q.pop()) || []) if (mine.has(b) && !seen.has(b)) { seen.add(b); q.push(b); }
    const g = [...seen].sort((a, b) => acts[a][2] - acts[b][2]);
    if (new Set(g.map((x) => acts[x][2])).size !== g.length) die(`同一級有兩個進階款：${g.map((x) => acts[x][0]).join("、")}`);
    out.push(g);
  }
  const flat = out.flat(); if (new Set(flat).size !== ids.length || flat.length !== ids.length) die("分組後數量不對：" + ids.filter((i) => flat.filter((x) => x === i).length !== 1).map((i) => acts[i][0]).join("、"));
  return out.sort((a, b) => acts[a[0]][3] - acts[b[0]][3] || acts[a[0]][2] - acts[b[0]][2] || a[0] - b[0]);
};
for (const j of JOBS) jobs[j] = group(jobs[j]);

const gen = general.filter((g) => +g.UIPriority > 0 && isTw(g.Name) && !/^輔助技能/.test(g.Name)).sort((a, b) => a.UIPriority - b.UIPriority || a.id - b.id).map((g) => [+g.id, g.Name, +g.Icon]);

const out = {
  schema: "hotbar", patch: J("_meta.json").gamePatch, updated: new Date().toISOString().slice(0, 10),
  source: "台服客戶端 Action・CraftAction・AozAction・ReplaceAction・Trait・GeneralAction",
  note: "acts[id]＝[名稱,圖示,學習等級,cats 的索引]；jobs[職業]＝[[基本款 id,練到等級後取代它的 id…]…]；general＝[id,名稱,圖示]（指令用「共通技能」）",
  count: Object.keys(acts).length, cats, acts, jobs, general: gen,
};
for (const j of JOBS) console.log(j.padEnd(4), String(jobs[j].length).padStart(3), jobs[j].filter((g) => g.length > 1).map((g) => g.map((i) => acts[i][0] + acts[i][2]).join("→")).join("  "));
console.log(`技能 ${out.count}、取代關係 ReplaceAction ${direct}＋特性說明 ${fromText}；不能放快速鍵 ${[...new Set(noSlot)].join("、") || "無"}；沒有台服名 ${noTw.length}`);
console.log("共通技能：" + gen.map((g) => g[1]).join("、"));
const s = JSON.stringify(out); console.log(`${(s.length / 1024).toFixed(1)}KB（gzip ${(gzipSync(s).length / 1024).toFixed(1)}KB）`);
if (!apply) console.log("dry-run；加 --apply 寫入"); else { writeFileSync(join(ROOT, "data/hotbar.json"), s); console.log("✓ data/hotbar.json"); }
