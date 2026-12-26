// build-blue-quests.mjs — 產生 data/blue-quests.json（藍色任務清單，給 /tools/blue-quests/）
//
// 收哪些：台服客戶端 Quest.EventIconType 是 8 或 10 的＝藍色驚嘆號。
//   扣掉主線、季節活動、可重複的（武器強化的交納），以及職業任務——但「開啟一個職業」的那一個留著。
// 前置關係：PreviousQuest[0]、[2]、[3]（[1] 是別的東西），PreviousQuestJoin 1＝全部、2＝任一個。
//   前置裡不是藍色也不是主線的（一般任務、職業任務）一起收成 aux，頁面才說得出中間還卡著什麼。
//   m＝至少要做到哪個主線任務（往前追到底，「全部」取最後面的、「任一」取最前面的）。
// 解鎖什麼（u）：副本走 lib/duty-unlock.mjs；系統與職業走 system-unlocks.json；
//   表情、技能、一般技能、風脈泉、其他走 Quest 的報酬欄。查不出來就不寫。
// 名稱、等級、區域、接取點直接取 data/quests/（那邊已經過台服名守門），所以要在 build-quests 之後跑。
//
// 執行（repo 根目錄）：
//   node scripts/build-blue-quests.mjs            # dry-run
//   node scripts/build-blue-quests.mjs --apply    # 寫入
//   node scripts/build-blue-quests.mjs --offline  # 只用快取

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { loadTcSheet } from "./lib/tc-datamining.mjs";
import { loadDutyUnlock } from "./lib/duty-unlock.mjs";
import { isTw } from "./lib/tw-text.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const J = (f) => JSON.parse(readFileSync(join(ROOT, "data", f), "utf8"));
const argv = process.argv.slice(2), offline = argv.includes("--offline");
const load = (n, require, keepUnnamed = true) => loadTcSheet(n, { offline, require, keepUnnamed });
const clean = (s) => String(s || "").replace(/[\uE000-\uF8FF]/g, "").trim();
const die = (m) => { console.error("✗ " + m); process.exit(1); };

const [quests, cfcs, others, emotes, actions, generals, cats] = await Promise.all([
  load("Quest", ["Name", "EventIconType", "PreviousQuestJoin", "PreviousQuest[0]", "QuestLock[0]", "InstanceContent[0]", "Emote{Reward}", "Action{Reward}", "GeneralAction{Reward}[0]", "Other{Reward}", "BeastReputationRank"]),
  load("ContentFinderCondition", ["Name", "Content", "ContentLinkType"]), load("QuestRewardOther", ["Name"]), load("Emote", ["Name"]), load("Action", ["Name"]), load("GeneralAction", ["Name"]), load("ClassJobCategory", ["Name"]),
]);
const Q = new Map(quests.filter((q) => q.Name).map((q) => [q.id, q]));
const nameOf = (rows, id) => { const n = clean(rows.find((r) => r.id === id)?.Name); return n && isTw(n) ? n : null; };

// ── 站上既有的任務資料 ─────────────────────────────
const qi = J("quests/_index.json"), site = new Map(qi.data.map((r) => [r[0], r]));
const detail = new Map(qi.exps.map((e) => [e.id, J(`quests/${e.id}.json`)]));
const msq = J("msq.json").data, pos = new Map(msq.map((q, i) => [q.id, i])), msqName = new Map(msq.map((q) => [q.id, q.name]));
const sys = J("system-unlocks.json"), tribes = new Map(J("beast-tribes.json").data.map((t) => [t.id, t.name]));
const dungeons = new Map(J("dungeons.json").data.map((d) => [d.id, d.name]));
const ranks = J("beast-tribes.json").ranks || [];
const jobQuest = new Map(sys.jobs.filter((j) => j.quest).map((j) => [j.quest.id, j.name]));
const sysQuest = new Map(); for (const s of sys.data) for (const q of s.quests) sysQuest.set(q.id, s);

// ── 收哪些 ─────────────────────────────────────────
const genre = (id) => { const r = site.get(id); return r && r[4] >= 0 ? qi.genres[r[4]] : null; };
const isJobLine = (g) => /(師|士|者|僧|人|匠|客|家|獸)任務$/.test(g || "");
const blue = [...Q.values()].filter((q) => ["8", "10"].includes(q.EventIconType) && site.has(q.id) && !pos.has(q.id) && !+q.Festival
  && !/true/i.test(q.IsRepeatable) && (!isJobLine(genre(q.id)) || jobQuest.has(q.id)));
const blueSet = new Set(blue.map((q) => q.id));
const prevOf = (q) => [0, 2, 3].map((i) => +q[`PreviousQuest[${i}]`]).filter(Boolean);      // [1] 不是任務（值都在 255 以內），欄名錯位
// 前置裡查不到台服名的不能當條件，也不能默默拿掉——列出來
const nodes = new Set(blueSet), unknown = new Set();
for (const id of nodes) for (const p of prevOf(Q.get(id))) { if (pos.has(p)) continue; if (site.has(p) && Q.has(p)) nodes.add(p); else unknown.add(id + "←" + p); }

// ── 主線要做到哪 ───────────────────────────────────
const memo = new Map();
function need(id, path = new Set()) {
  if (pos.has(id)) return pos.get(id);
  if (memo.has(id)) return memo.get(id);
  if (path.has(id) || !Q.has(id)) return -1;
  path.add(id);
  const ps = prevOf(Q.get(id)).filter((p) => pos.has(p) || nodes.has(p)).map((p) => need(p, path));
  path.delete(id);
  const v = ps.length ? (Q.get(id).PreviousQuestJoin === "2" ? Math.min(...ps) : Math.max(...ps)) : -1;
  memo.set(id, v);
  return v;
}

// ── 解鎖什麼 ───────────────────────────────────────
const unlockOf = await loadDutyUnlock({ offline, prefer: new Set(pos.keys()) });
const opens = new Map(), dutyByContent = new Map();
for (const c of cfcs) {
  if (!dungeons.has(c.id)) continue;
  if (c.ContentLinkType === "1") dutyByContent.set(+c.Content, c.id);
  const u = unlockOf(c);
  if (u && u.id) (opens.get(u.id) || opens.set(u.id, []).get(u.id)).push(c.id);
}
const OTHER = new Map([[2, null]]);       // 2＝風脈泉，另外處理
for (const r of others) if (r.id > 2 && isTw(r.Name) && !/？/.test(r.Name)) OTHER.set(r.id, clean(r.Name));
const zoneOf = new Map(); for (const z of J("aether-currents.json").zones) for (const c of z.currents) if (c.questId) zoneOf.set(c.questId, [z.zone, c.id]);
// 任務名看不出用途、報酬欄也沒寫的，人工補。左邊是任務名（去掉括號），右邊的字都是台服客戶端裡的官方寫法；
// 開啟什麼照 consolegameswiki 的 Feature Quests（2026-12-26 核對）
const NOTES = {
  獄中鬥狼: ["狼獄停船場"], 法外紛爭: ["紛爭前線"], 天才美容師的過激絕技: ["美髮"], 遺失的挑戰筆記: ["挑戰筆記"],
  被遺忘的探索筆記: ["探索筆記", "/collections/exploration-log/"], 僱員大探險: ["僱員探險", "/tools/ventures/"],
  薰衣草苗圃的繁花屋: ["住宅區"], 海霧村的碧海屋: ["住宅區"], 高腳孤丘的奢華屋: ["住宅區"], 白銀鄉之夢: ["住宅區"], 開放的穹頂皓天: ["住宅區"],
  打開新世界的大門: ["收藏品交易"], 生意興隆: ["收藏品交易"], "誠信為本——莫雯卓越商會": ["收藏品交易"], 羅薇娜商會擴大規模: ["收藏品交易"], "新的交易——羅蒂娜商會": ["收藏品交易"],
};
const noted = new Set();
function unlocks(q) {
  const u = [], id = q.id;
  if (jobQuest.has(id)) u.push(["job", jobQuest.get(id)]);
  if (sysQuest.has(id)) u.push(["sys", sysQuest.get(id).name, sysQuest.get(id).tool || 0]);
  const base = clean(site.get(id)[1]).replace(/（[^（）]*）$/, "");
  if (NOTES[base]) { noted.add(base); u.push(["sys", NOTES[base][0], NOTES[base][1] || 0]); }
  for (const d of opens.get(id) || []) u.push(["duty", dungeons.get(d), d]);
  if (+q["Other{Reward}"] === 2) u.push(["wind", ...(zoneOf.get(id) || [0, 0])]);
  else if (OTHER.get(+q["Other{Reward}"])) u.push(["misc", OTHER.get(+q["Other{Reward}"])]);
  const e = +q["Emote{Reward}"] && nameOf(emotes, +q["Emote{Reward}"]); if (e) u.push(["emote", e, +q["Emote{Reward}"]]);
  for (const i of [0, 1]) { const g = +q[`GeneralAction{Reward}[${i}]`] && nameOf(generals, +q[`GeneralAction{Reward}[${i}]`]); if (g) u.push(["act", g]); }
  const a = +q["Action{Reward}"] && nameOf(actions, +q["Action{Reward}"]); if (a && !jobQuest.has(id)) u.push(["act", a]);
  return u;
}

// ── 組資料 ─────────────────────────────────────────
const table = () => { const list = [], at = new Map(); return { list, i(s) { if (!at.has(s)) { at.set(s, list.length); list.push(s); } return at.get(s); } }; };
const npcs = table(), places = table(), genres = table(), catT = table();
// 職業限制：列了一大串（所有戰鬥職業）的不算限制；「（設限特職除外）」去掉
const catName = (c) => { const n = (nameOf(cats, c) || "").replace(/（[^（）]*）$/, ""); return !n || n === "所有職業" || /^戰鬥精英.魔法導師$/.test(n) || n.split(" ").length > 6 ? null : n; };
const make = (id) => {
  const q = Q.get(id), r = site.get(id), shard = detail.get(qi.exps[r[3]].id), d = shard.data[id] || {};
  const o = { id, n: clean(r[1]), lv: r[2] };
  const prev = prevOf(q).filter((p) => pos.has(p) || nodes.has(p));
  if (prev.length) o.p = prev;
  if (prev.length > 1 && q.PreviousQuestJoin === "2") o.any = 1;
  if (d.n != null) o.np = npcs.i(shard.npcs[d.n]);
  if (d.a) { const [mid, ...nm] = shard.maps[d.a[0]].split("|"); o.at = [places.i(mid + "|" + nm.join("|")), d.a[1], d.a[2]]; }
  if (!blueSet.has(id)) return o;
  const g = genre(id); if (g) o.g = genres.i(g);
  const m = need(id); if (m >= 0) o.m = msq[m].id;
  const u = unlocks(q); if (u.length) o.u = u;
  const lock = [0, 1].map((i) => +q[`QuestLock[${i}]`]).filter((x) => blueSet.has(x)); if (lock.length) o.x = lock;
  const c = catName(+q["ClassJobCategory[0]"]); if (c && !jobQuest.has(id)) o.c = catT.i(c);
  const ic = dutyByContent.get(+q["InstanceContent[0]"]); if (ic) o.d = ic;
  if (+q.BeastTribe && tribes.has(+q.BeastTribe)) { o.t = +q.BeastTribe; if (+q.BeastReputationRank) o.tr = +q.BeastReputationRank; }
  return o;
};
const data = blue.map((q) => make(q.id)).sort((a, b) => a.lv - b.lv || a.id - b.id);
const aux = [...nodes].filter((id) => !blueSet.has(id)).map(make);

// 自己不解鎖東西的（系列的中間幾個）：往後找最近的一個會開副本或系統的
const kids = new Map(); for (const o of [...data, ...aux]) for (const p of o.p || []) (kids.get(p) || kids.set(p, []).get(p)).push(o);
let leads = 0;
for (const o of data) {
  if (o.u) continue;
  let layer = [o.id]; const seen = new Set(layer);
  for (let k = 0; k < 12 && layer.length && !o.to; k++) {
    const next = [];
    for (const id of layer) for (const c of kids.get(id) || []) { if (seen.has(c.id)) continue; seen.add(c.id); next.push(c); }
    const hit = next.filter((c) => c.u && c.u.some((u) => ["duty", "sys"].includes(u[0]))).sort((a, b) => a.lv - b.lv || a.id - b.id)[0];
    if (hit) { const u = hit.u.find((x) => ["duty", "sys"].includes(x[0])); o.to = [u[1], hit.id]; leads++; }
    layer = next.map((c) => c.id);
  }
}

// 部族的第一個任務自己沒有標部族，下一個才有 → 它開的就是那個部族
for (const o of data) {
  if (o.t || genres.list[o.g] !== "劇情任務") continue;
  const c = (kids.get(o.id) || []).find((x) => x.t);
  if (c) { o.t = c.t; o.u = [["tribe", tribes.get(c.t).split("：")[0], c.t], ...(o.u || [])]; }
}

// 種類（一個任務只歸一種，給頁面的篩選用）
for (const o of data) {
  const has = (k) => (o.u || []).some((u) => u[0] === k);
  o.k = o.t ? "tribe" : /職能/.test(genres.list[o.g] || "") ? "role" : has("duty") || (o.to && [...dungeons.values()].includes(o.to[0])) ? "duty" : has("job") ? "job" : has("wind") ? "wind" : o.u ? "func" : "other";
}

const used = new Set(data.filter((o) => o.d).map((o) => o.d));
const out = {
  schema: "blue-quests", patch: J("_meta.json").gamePatch, updated: new Date().toISOString().slice(0, 10),
  source: "台服客戶端 Quest（EventIconType／PreviousQuest／報酬欄）＋ data/quests、msq、system-unlocks、dungeons、aether-currents、beast-tribes",
  note: "data＝藍色任務、aux＝中間會經過的其他任務。p＝前置任務 id（any＝任一個就好）、m＝至少要做到的主線任務 id、u＝解鎖什麼 [種類, 名稱, 連結用的 id 或路徑]、to＝往後最近會開的 [名稱, 任務 id]、x＝接了它就不能接的、d＝要先通關的副本、t／tr＝部族與友好度階級、c＝職業限制、k＝種類。欄位見 data/SCHEMA.md",
  count: data.length, npcs: npcs.list, places: places.list, genres: genres.list, cats: catT.list,
  ranks: ranks.map((r) => r.name),
  tribes: Object.fromEntries([...new Set(data.filter((o) => o.t).map((o) => o.t))].map((t) => [t, tribes.get(t)])),
  duties: Object.fromEntries([...used].map((d) => [d, dungeons.get(d)])),
  data, aux,
};
const cnt = (l, f) => { const c = {}; l.forEach((x) => { const k = f(x); c[k] = (c[k] || 0) + 1; }); return Object.entries(c).sort((a, b) => b[1] - a[1]).map(([k, n]) => k + " " + n).join("、"); };
console.log(`藍色任務 ${data.length}（中間會經過的其他任務 ${aux.length}）`);
console.log(`  有主線條件 ${data.filter((o) => o.m).length}、有接取點 ${data.filter((o) => o.at).length}、要先通關副本 ${data.filter((o) => o.d).length}、部族 ${data.filter((o) => o.t).length}、互斥 ${data.filter((o) => o.x).length}`);
console.log(`  說得出解鎖什麼 ${data.filter((o) => o.u).length}（${cnt(data.flatMap((o) => o.u || []), (u) => u[0])}）、往後會開 ${leads}、都沒有 ${data.filter((o) => !o.u && !o.to).length}`);
console.log(`  都沒有的分類：${cnt(data.filter((o) => !o.u && !o.to), (o) => genres.list[o.g] || "無").slice(0, 900)}`);
console.log(`  種類：${cnt(data, (o) => o.k)}`);
console.log(`  職業限制：${catT.list.join("／").slice(0, 600)}`);
console.log(`  部族階級：${cnt(data.filter((o) => o.tr), (o) => o.tr)}　官方階名 ${JSON.stringify(ranks).slice(0, 300)}`);
if (unknown.size) console.log(`  前置查不到台服名（沒列進條件） ${unknown.size}：${[...unknown].slice(0, 12).join("、")}`);
const lost = Object.keys(NOTES).filter((n) => !noted.has(n));
if (lost.length) die("NOTES 裡的任務名對不到了（改名？）：" + lost.join("、"));
if (data.length < 900) die("藍色任務少得不合理");
if (data.some((o) => !isTw(o.n))) die("有任務名沒過台服守門");
const s = JSON.stringify(out); console.log(`  ${(s.length / 1024).toFixed(0)} KB，gzip ${(gzipSync(s).length / 1024).toFixed(0)} KB`);
if (!argv.includes("--apply")) console.log("（dry-run，加 --apply 才寫入）");
else { writeFileSync(join(ROOT, "data/blue-quests.json"), s); console.log("✓ 寫入 data/blue-quests.json"); }
