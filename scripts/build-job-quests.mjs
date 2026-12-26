// build-job-quests.mjs — 產生 data/job-quests.json（戰鬥職業的職業任務與職能任務，給 /tools/job-quests/）
//
// 一條「線」＝一個基礎職業、進階職業或一個資料片的一種職能，裡面的任務照順序一個接一個。
//   ・順序、等級、前置：台服客戶端 Quest（PreviousQuest[0]、[2]、[3]；[1] 不是任務）
//   ・學到的技能：Action.UnlockLink 指到這個任務的（一個任務給好幾招時 Quest 的報酬欄只寫一招）
//   ・基礎職業有兩套開頭：一開始就選這個職業的，和之後才加入行會的。同名的併成一列，後者多出來的標 late
//   ・職能的收尾任務要「該資料片的職能任務全部做完」：客戶端前置欄只放得下 3 個，照
//     ffxiv.consolegameswiki.com/wiki/Role_Quests（2026-12-26 核對）補成全部
//   ・復甦的上古武器（元武起點）掛在職業任務的分類下，但不是職業劇情，不收
// 名稱、接取點、報酬直接取 data/quests/，主線順序取 data/msq.json——兩份重建後要重跑這支。
//
// 執行（repo 根目錄）：node scripts/build-job-quests.mjs [--apply] [--offline]

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { loadTcSheet } from "./lib/tc-datamining.mjs";
import { isTw } from "./lib/tw-text.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const J = (f) => JSON.parse(readFileSync(join(ROOT, "data", f), "utf8"));
const offline = process.argv.includes("--offline"), die = (m) => { console.error("✗ " + m); process.exit(1); };
const load = (n, require) => loadTcSheet(n, { offline, require, keepUnnamed: true });
const clean = (s) => String(s || "").replace(/[\uE000-\uF8FF]/g, "").trim();

const [quests, actions, cats] = await Promise.all([
  load("Quest", ["Name", "PreviousQuestJoin", "PreviousQuest[0]", "ClassJobCategory[0]"]), load("Action", ["Name", "UnlockLink", "IsPvP", "ClassJob"]),
  load("ClassJobCategory", ["Name", "PLD", "PCT"]),
]);
const Q = new Map(quests.filter((q) => q.Name).map((q) => [+q.id, q])), CAT = new Map(cats.map((c) => [+c.id, c]));
const qi = J("quests/_index.json"), site = new Map(qi.data.map((r) => [r[0], r])), detail = new Map(qi.exps.map((e) => [e.id, J(`quests/${e.id}.json`)]));
const msq = J("msq.json").data, pos = new Map(msq.map((q, i) => [q.id, i]));
const terms = J("official-terms.json").jobs, items = new Map(J("items.json").data.map((i) => [i.id, i.name]));

const skill = new Map();
for (const a of actions) {
  const id = +a.UnlockLink, n = clean(a.Name);
  if (id < 65536 || !Q.has(id) || a.IsPvP === "True" || !isTw(n)) continue;
  const l = skill.get(id) || skill.set(id, []).get(id); if (!l.includes(n)) l.push(n);
}

// ── 職業與線 ───────────────────────────────────────
const BASE = { PLD: "GLA", MNK: "PGL", WAR: "MRD", DRG: "LNC", BRD: "ARC", WHM: "CNJ", BLM: "THM", SMN: "ACN", SCH: "ACN", NIN: "ROG" };
// ClassJob 表的欄名從中段之後錯位（Role 的值不在 Role 欄），職能自己寫；出新職業會在下面中止
const ROLE = { tank: "PLD WAR DRK GNB", heal: "WHM SCH AST SGE", melee: "MNK DRG NIN SAM RPR VPR", range: "BRD MCH DNC", caster: "BLM SMN RDM PCT", blue: "BLU" };
const jobs = Object.entries(ROLE).flatMap(([r, l]) => l.split(" ").map((a) => ({ a, id: terms[a].id, n: terms[a].name, r, lv: BASE[a] || a })));
const miss = Object.entries(terms).filter(([a, t]) => t.id >= 19 && !["ACN", "ROG"].includes(a) && !jobs.some((j) => j.a === a)); if (miss.length) die("有沒寫職能的職業：" + miss.map((x) => x[1].name).join("、"));
const ofRole = (...r) => jobs.filter((j) => r.includes(j.r)).map((j) => j.a);
const lines = [];
for (const b of [...new Set(Object.values(BASE))]) lines.push({ k: b, n: terms[b].name + "任務", t: "base", j: jobs.filter((j) => j.lv === b).map((j) => j.a) });
for (const j of jobs) lines.push({ k: j.a, n: j.n + "任務", t: "job", j: [j.a] });
const ROLES = { 防護: ["tank"], 治療: ["heal"], 物理進攻: ["melee", "range"], 魔法進攻: ["caster"], 近戰: ["melee"], 遠程物理: ["range"], 遠程魔法: ["caster"] };
for (const g of qi.genres) {
  const m = /^(.+?)職能任務：(.+)$/.exec(g); if (m) { if (!ROLES[m[1]]) die("沒看過的職能：" + g); lines.push({ k: g, n: g, t: "role", x: m[2], j: ofRole(...ROLES[m[1]]) }); }
}
for (const g of qi.genres) { const m = /^職能劇情任務：(.+)$/.exec(g); if (m) lines.push({ k: g, n: g, t: "story", x: m[1], j: ofRole("tank", "heal", "melee", "range", "caster") }); }

// ── 每條線的任務 ───────────────────────────────────
const prevOf = (id) => [0, 2, 3].map((i) => +Q.get(id)[`PreviousQuest[${i}]`]).filter((p) => p >= 65536);
const RELIC = /^復甦的上古武器/, owner = new Map(), dropped = [];
for (const l of lines) {
  l.ids = qi.data.filter((r) => r[4] >= 0 && qi.genres[r[4]] === l.n && Q.has(r[0])).filter((r) => { const x = RELIC.test(r[1]); if (x) dropped.push(r[1]); return !x; }).map((r) => r[0]);
  if (!l.ids.length) die(l.n + " 一個任務都沒有");
}
lines.forEach((l) => l.ids.forEach((id) => owner.set(id, l)));
// 開啟職業的那一個（如何加入○○行會…）歸在「無分類」裡，往前找回來
const pulled = [];
for (const l of lines) for (const id of l.ids) for (const p of prevOf(id)) if (!owner.has(p) && !pos.has(p) && site.has(p)) { owner.set(p, l); l.ids.push(p); pulled.push(l.n + "←" + clean(Q.get(p).Name)); }

const table = () => { const list = [], at = new Map(); return { list, i(s) { if (!at.has(s)) { at.set(s, list.length); list.push(s); } return at.get(s); } }; };
const npcs = table(), places = table();
const battle = jobs.map((j) => j.a);
function make(l, id, late) {
  const q = Q.get(id), r = site.get(id), shard = detail.get(qi.exps[r[3]].id), d = shard.data[id] || {}, o = { id, n: clean(r[1]), lv: r[2] };
  if (d.n != null) o.np = npcs.i(shard.npcs[d.n]);
  if (d.a) o.at = [places.i(shard.maps[d.a[0]]), d.a[1], d.a[2]];
  const m = Math.max(-1, ...prevOf(id).filter((p) => pos.has(p)).map((p) => pos.get(p))); if (m >= 0) o.m = msq[m].id;
  const other = prevOf(id).filter((p) => !pos.has(p) && owner.get(p) !== l && site.has(p)); if (other.length) o.p = other;
  if (skill.has(id)) o.s = skill.get(id);
  const gifts = (d.r || []).filter((x) => items.has(x[0])).map((x) => [x[0], x[1], x[2] || 1]); if (gifts.length) o.r = gifts;
  // 開啟職業的那個任務，任何一個戰鬥職業夠等級就能接
  const c = CAT.get(+q["ClassJobCategory[0]"]), can = c ? battle.filter((a) => c[a] === "True") : [];
  if (l.t === "job" && can.length > 15) o.any = 1;
  if (late) o.late = 1;
  return o;
}
for (const l of lines) {
  const set = new Set(l.ids), done = [], left = new Set(l.ids);
  // 同名同等級的是同一個任務的兩種開頭
  const key = (id) => clean(site.get(id)[1]) + "|" + site.get(id)[2], groups = new Map();
  for (const id of l.ids) (groups.get(key(id)) || groups.set(key(id), []).get(key(id))).push(id);
  const twins = [...groups.values()].filter((g) => g.length > 1).flat(), root = l.t === "base" ? l.ids.find((id) => prevOf(id).length === 0 && twins.includes(id)) : 0;
  // 雙劍士不能一開始就選，沒有兩種開頭
  const late = (id) => { if (l.t !== "base" || l.k === "ROG" || twins.includes(id)) return false; const lv = site.get(id)[2]; return lv === 1 && id !== root; };
  while (left.size) {
    const ready = [...left].filter((id) => prevOf(id).filter((p) => set.has(p)).every((p) => !left.has(p) || Q.get(id).PreviousQuestJoin === "2")).sort((a, b) => site.get(a)[2] - site.get(b)[2] || a - b);
    if (!ready.length) die(l.n + " 的前置繞圈了");
    const id = ready[0]; left.delete(id); done.push(id);
  }
  l.q = [];
  for (const id of done) {
    const same = l.q.find((o) => o.n + "|" + o.lv === key(id));
    if (same) { (same.alt = same.alt || []).push(id); if (skill.has(id)) same.s = [...new Set([...(same.s || []), ...skill.get(id)])]; continue; }
    l.q.push(make(l, id, late(id)));
  }
}
// 「如何加入行會」排在最前面，再來才是第一個任務
for (const l of lines) if (l.t === "base") l.q.sort((a, b) => a.lv - b.lv || !/^如何加入/.test(a.n) - !/^如何加入/.test(b.n) || !!a.late - !!b.late || a.id - b.id);
const FINAL = { 漆黑之章: 69190, 曉月之章: 70000, 黃金之章: 70495 };       // 各資料片 x.0 的最後一個主線
const last = (l) => l.q[l.q.length - 1].id;
for (const l of lines) if (l.t === "story") {
  const roles = lines.filter((x) => x.t === "role" && x.x === l.x), i = l.x === "黃金之章" ? 1 : 0;       // 黃金的第一個是開場任務，第二個才要全部做完
  const q = l.q[i], known = prevOf(q.id).filter((p) => !pos.has(p));
  if (!known.every((p) => roles.some((r) => last(r) === p))) die(l.n + " 的前置不是職能任務的最後一個");
  q.p = roles.map(last); q.m = FINAL[l.x];
  if (!pos.has(q.m)) die(l.x + " 的主線結尾對不到");
}

// ── 檢查 ───────────────────────────────────────────
const all = lines.flatMap((l) => l.q);
for (const l of lines) {
  if (l.q.some((o) => !isTw(o.n))) die(l.n + " 有任務名沒過台服守門");
  if (l.t !== "job") for (let i = 1; i < l.q.length; i++) if (l.q[i].lv < l.q[i - 1].lv) die(l.n + " 的等級倒著走");
}
const E = (k) => lines.find((l) => l.k === k);
if (!E("PLD").q.find((o) => (o.s || []).includes("武裝戍衛") && o.lv === 70)) die("騎士 Lv70 應該學到武裝戍衛，對位可能錯了");
const out = {
  schema: "job-quests", patch: J("_meta.json").gamePatch, updated: new Date().toISOString().slice(0, 10),
  source: "台服客戶端 Quest・Action.UnlockLink・ClassJob ＋ data/quests、msq；職能收尾任務的條件 consolegameswiki",
  note: "lines＝一條一條的任務（k＝鍵、t＝base／job／role／story、j＝哪些職業能做、q＝照順序的任務）。q：m＝要做到的主線、p＝要先做完的別條線的任務、s＝學到的技能、r＝報酬 [物品 id, 名稱, 數量]、any＝任何戰鬥職業夠等級就能接、late＝之後才加入行會的人才有、alt＝同一個任務的另一種開頭",
  count: all.length, jobs, npcs: npcs.list, places: places.list, lines: lines.map(({ ids, ...l }) => l),
};
const s = JSON.stringify(out);
console.log("線", lines.length, "任務", all.length, "學到的技能", all.flatMap((o) => o.s || []).length, "有主線條件", all.filter((o) => o.m).length, "沒有接取點", all.filter((o) => !o.at).length);
console.log("往前找回來的", pulled.join("、"));
console.log("要先做別條線的", lines.flatMap((l) => l.q.filter((o) => o.p).map((o) => l.k + " " + o.n + "←" + o.p.map((p) => clean(Q.get(p).Name)).join("＋"))).join("；"));
console.log("之後才加入的", lines.flatMap((l) => l.q.filter((o) => o.late).map((o) => o.n)).join("、"), "；不收", dropped.length);
console.log(lines.map((l) => l.k + " " + l.q.length).join("、"));
console.log((s.length / 1024).toFixed(0) + "KB，gzip " + (gzipSync(s).length / 1024).toFixed(0) + "KB");
if (process.argv.includes("--apply")) { writeFileSync(join(ROOT, "data/job-quests.json"), s); console.log("✓ 寫入 data/job-quests.json"); } else console.log("（dry-run，加 --apply 寫入）");
