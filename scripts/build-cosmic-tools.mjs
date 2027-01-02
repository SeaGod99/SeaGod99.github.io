// build-cosmic-tools.mjs — 產生 data/cosmic-tools.json（宇宙工具還要做幾個任務，給 /tools/cosmic-tools/）
//
// 全部取自台服客戶端。這幾張表的 CSV 都沒有欄名，欄位意思是拿 XIVAPI v2（有欄名）同一列對出來的，下面逐項斷言，對不上就中止：
//   WKSCosmoToolDataAmount  一列、140 格：每種資料 28 格，前 14 格＝升到第 n 階要的分析值，後 14 格＝在第 n 階時的上限值（上限 0＝這一階還拿不到這種資料）。
//                           分析值是累計的，升階不會扣掉。
//   WKSCosmoToolClass       每職一列：_c14～_c27＝14 階的工具道具 id。
//   WKSCosmoToolPassiveBuff 加成的範圍：第 1 列 [9,1,9]＝「有幾個職業到了第 9 階」加成第 1～9 階；第 2 列 [14,10,14] 是中級計畫的。
//   WKSMissionUnit          _c0 名稱、_c5 緊急任務、_c6 難度（1 D、2 C、3 B、4 A、5 高難、6 高難+）、_c7 時限（秒）、_c8 獎勵的列、_c15 時間或天氣、_c16 前一個任務。
//   WKSMissionReward        [_c6 職業, _c7 第幾種資料, _c8 點數]、[_c9…]、[_c12…]，是普通評價的點數。
//   WKSMissionLotterySpecialCond  [開始, 結束（ET 小時）, 天氣 id]
//
// 客戶端裡沒有的（STAR、BONUS）：銀星 4 倍、金星 5 倍；同一個計畫完成 1／3／5 把 → +50／100／150%，乘在星級後面、小數捨去。
// 出處與核對見知識庫 §4.164。緊急任務（66 個）要等伺服器發生、又沒有星級，不收。
//
// **換台服版本後要重跑**；items 重建後也要重跑（工具名）。
//   node scripts/build-cosmic-tools.mjs [--apply] [--offline]

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { loadTcSheet } from "./lib/tc-datamining.mjs";
import { isTw } from "./lib/tw-text.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const J = (f) => JSON.parse(readFileSync(join(ROOT, "data", f), "utf8"));
const argv = process.argv.slice(2), offline = argv.includes("--offline"), die = (m) => { console.error("✗ " + m); process.exit(1); };
const need = (ok, m) => { if (!ok) die(m); };
const load = async (n) => { const t = await loadTcSheet(n, { offline, keepUnnamed: true }), r = t.rows || t; return r instanceof Map ? [...r.values()] : Object.values(r); };
const c = (row, i) => Number(row["_c" + i]);

const JOB = "CRP BSM ARM GSM LTW WVR ALC CUL MIN BTN FSH".split(" "), STAGES = 14, TIERS = [[1, 9], [10, 14]];
const STAR = [1, 4, 5], BONUS = [0, 50, 50, 100, 100, 150];
const MOON = 544;                                     // 列號 1～544 是渴望灣、545 起是行星法恩娜（下面用任務地點核對）

const [amount, cls, buff, name, unit, reward, cond, place, weather] = await Promise.all(
  ["WKSCosmoToolDataAmount", "WKSCosmoToolClass", "WKSCosmoToolPassiveBuff", "WKSCosmoToolName", "WKSMissionUnit", "WKSMissionReward", "WKSMissionLotterySpecialCond", "PlaceName", "Weather"].map(load));

// ── 每一階要多少 ──
const a = amount.find((x) => +x.id === 1), kinds = [];
need(Object.keys(a).filter((k) => /^_c\d+$/.test(k)).length === 140, "WKSCosmoToolDataAmount 不是 140 格，階段或資料種類變多了");
for (let k = 0; k < 5; k++) {
  const req = [], cap = []; for (let s = 0; s < STAGES; s++) { req.push(c(a, k * 28 + s)); cap.push(c(a, k * 28 + 14 + s)); }
  need(req.every((v, i) => !i || v >= req[i - 1]) && cap.every((v, i) => v >= req[i]), `第 ${k + 1} 種資料的需要量不是遞增，或超過上限`);
  need(req.every((v, i) => !i || v <= cap[i - 1]), `第 ${k + 1} 種資料在前一階存不到下一階要的量`);
  kinds.push({ req, cap });
}
need(kinds[0].req[1] === 200 && kinds[4].req[13] === 1500, "WKSCosmoToolDataAmount 的排列變了");
need(JSON.stringify(buff.slice(1, 3).map((b) => [0, 1, 2].map((i) => c(b, i)))) === "[[9,1,9],[14,10,14]]", "加成的範圍變了（WKSCosmoToolPassiveBuff）");

// ── 職業與工具 ──
const site = new Map(J("items.json").data.map((x) => [x.id, x])), dataName = new Map(name.map((x) => [+x.id, x._c0]));
const jobs = JOB.map((abbr, i) => {
  const row = cls.find((x) => +x.id === i + 1), tools = Array.from({ length: STAGES }, (_, s) => c(row, 14 + s));
  for (const t of tools) { const x = site.get(t); need(x && isTw(x.name) && x.equip?.jobs?.length === 1 && x.equip.jobs[0] === abbr, `${abbr} 的工具 ${t} 對不上（${x?.name}）`); }
  // 資料名：木工宇宙資料I（第 1～4 種的列號在 _c42～_c45，第 5 種在 _c46）
  const names = [42, 43, 44, 45, 46].map((k) => dataName.get(c(row, k)) || ""), stem = names[0].replace(/I$/, "");
  need(/宇宙資料$/.test(stem) && ["I", "II", "III", "IV", "V"].every((r, k) => names[k] === stem + r), `${abbr} 的資料名對不上：${names.join("、")}`);
  return [abbr, stem, tools];
});

// ── 任務 ──
const rw = new Map(reward.map((x) => [+x.id, x])), sp = new Map(cond.map((x) => [+x.id, x])), wn = new Map(weather.map((x) => [+x.id, x.Name])), pn = new Map(place.map((x) => [+x.id, x.Name]));
const clean = (s) => String(s || "").replace(/[\uE000-\uF8FF]/g, "").trim();
const missions = []; let critical = 0;
for (const u of unit) {
  const n = clean(u._c0), id = +u.id; if (!n) continue;
  if (u._c5 === "True") { critical++; continue; }
  need(isTw(n), `任務 ${id} 沒有台服名：${n}`);
  const g = c(u, 6), r = rw.get(c(u, 8)); need(g >= 1 && g <= 6 && r, `任務 ${id} 的難度或獎勵對不上`);
  need(g < 5 ? !n.startsWith("【") : n.startsWith(g === 5 ? "【高難】" : "【高難+】"), `任務 ${id}「${n}」的難度和名稱對不上`);
  const give = [6, 9, 12].map((i) => [c(r, i), c(r, i + 1), c(r, i + 2)]).filter((x) => x[0] && x[2]).map((x) => [x[0] - 1, x[1] - 1, x[2]]).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  need(give.length && give.every((x) => x[0] < 11 && x[1] < 5), `任務 ${id} 的獎勵對不上`);
  let when = 0; if (c(u, 15)) { const s = sp.get(c(u, 15)); when = c(s, 2) ? wn.get(c(s, 2)) : [c(s, 0), c(s, 1)]; need(when && (typeof when === "string" ? isTw(when) : when[1] > when[0]), `任務 ${id} 的時間或天氣讀不出來`); }
  missions.push([id, n, g, when, c(u, 16), c(u, 7), give]);
}
const byId = new Map(missions.map((m) => [m[0], m]));
for (const m of missions) if (m[4]) { const p = byId.get(m[4]); need(p && (p[0] > MOON) === (m[0] > MOON) && p[6][0][0] === m[6][0][0], `連續任務 ${m[0]} 的前一個（${m[4]}）對不上`); }
const where = new Map(); for (const u of unit) { const p = c(u, 20); if (p && byId.has(+u.id)) { const on = +u.id > MOON; need(!where.has(p) || where.get(p) === on, `地點「${pn.get(p)}」兩顆星球都有，任務的分界可能變了`); where.set(p, on); } }
need(missions.length + critical === 1039 && missions.filter((m) => m[0] <= MOON).length === 511, `任務數變了：${missions.length}＋緊急 ${critical}。開了新的星球要重看 MOON 和頁面的說明`);
for (let j = 0; j < 11; j++) for (let k = 0; k < 5; k++) need(missions.some((m) => m[6].some((x) => x[0] === j && x[1] === k)), `${JOB[j]} 沒有給第 ${k + 1} 種資料的任務`);

const npc = J("npcs.json"), at = (npc.data || npc)[1052583] || (Array.isArray(npc.data) && npc.data.find((x) => x.id === 1052583)); need(at?.name && at.coords?.mapId === 1003, "找不到「宇宙研究」的 NPC");
const names = {}; for (const [, , t] of jobs) for (const id of t) { const x = site.get(id); names[id] = [x.name, +(/(\d{6})\.png/.exec(x.icon) || [0, 0])[1]]; }
const lv = jobs[0][2].map((id) => site.get(id).equip.level); need(jobs.every(([, , t]) => t.every((id, s) => site.get(id).equip.level === lv[s])), "同一階的工具裝備等級不一樣了");
const planets = [5219, 5301].map((i) => pn.get(i)); need(planets.join() === "渴望灣,行星法恩娜", "星球的名稱變了：" + planets);

const out = {
  schema: "cosmic-tools", patch: J("_meta.json").gamePatch, updated: new Date().toISOString().slice(0, 10),
  source: "台服客戶端 WKSCosmoToolDataAmount／WKSCosmoToolClass／WKSMissionUnit／WKSMissionReward；星級與加成的倍率見知識庫 §4.164",
  note: "kinds[資料]={req:升到第 n 階要的分析值, cap:第 n 階的上限值}；jobs=[縮寫, 資料名, 14 階工具 id]；lv=第 n 階工具的裝備等級；names=道具 id → [名稱, 圖示]；missions=[id, 名稱, 難度 1–6, 時段[起,迄]｜天氣｜0, 前一個任務 id, 時限秒, [[職業序, 資料序, 普通評價的點數]…]]",
  count: missions.length, star: STAR, lv, bonus: BONUS, tiers: TIERS, moon: MOON, planets, npc: [at.name, at.title, at.coords.mapId, at.coords.x, at.coords.y], kinds, jobs, names, missions,
};
const s = JSON.stringify(out);
const t = (f) => missions.filter(f).length;
console.log(`任務 ${missions.length}（${planets[0]} ${t((m) => m[0] <= MOON)}、${planets[1]} ${t((m) => m[0] > MOON)}；限時段或天氣 ${t((m) => m[3])}、連續 ${t((m) => m[4])}、兩個職業一起 ${t((m) => new Set(m[6].map((x) => x[0])).size > 1)}），緊急 ${critical} 個不收`);
console.log(`${(s.length / 1024).toFixed(0)}KB，gzip ${(gzipSync(s).length / 1024).toFixed(1)}KB；${at.name} ${at.coords.x} ${at.coords.y}`);
if (!argv.includes("--apply")) console.log("（dry-run；加 --apply 寫入）");
else { writeFileSync(join(ROOT, "data", "cosmic-tools.json"), s); console.log("✓ data/cosmic-tools.json；接著跑 sync-meta.mjs --apply、build-cross-links.mjs --apply"); }
