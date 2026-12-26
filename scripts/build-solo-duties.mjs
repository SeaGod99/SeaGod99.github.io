// build-solo-duties.mjs — 產生 data/solo-duties.json（一個人能打的副本，給 /tools/solo-duties/）
//
// ── 來源（全部是台服客戶端解包）──────────────────────────────────────
//   DawnContent               劇情輔助器與親信戰友支援哪些副本。欄位沒有名字，解法：
//                               Content              → ContentFinderCondition id（＝dungeons.json 的 id）
//                               _c3 是 True          → 遊戲裡寫「將在今後開放」（Addon 14815），**現在還不能打**
//                               Exp{BelowExMaxLvl} 是 True → 親信戰友也支援（討伐戰與 70 級以前只有劇情輔助器）
//   DawnContentParticipable   第一欄「<DawnContent id>.<n>」→ DawnQuestMember（0＝空位）
//   DawnQuestMember           Class → DawnMemberUIParam（_c1＝名字）、_c0 → DawnMember._c0＝職業 id
//   GcArmyCapture             冒險者分隊攻略任務：_c0＝InstanceContent id、_c1＝等級
//   Quest                     解鎖任務走 scripts/lib/duty-unlock.mjs；InstanceContent[n]＝接這個任務要先打過哪些副本
//   ContentMemberType         _c6＝最多幾個人
//
// 2026-12-26 核對：官網遊玩手冊「劇情輔助器」逐條列「已支援／預計支援」，預計支援的 4 個正是 _c3＝True 的那 4 個；
// 7.1／7.2／7.3 官方更新筆記寫的新增支援（3 個迷宮、1 個討伐戰）也都對得上。
//
// ⚠ 只數 DawnContent 有幾列會多算 4 個還不能打的。
// 執行：node scripts/build-solo-duties.mjs（dry-run）／--apply／--offline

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
const sheet = (n, require) => loadTcSheet(n, { offline, keepUnnamed: true, require });

const [dawn, quest, member, ui, cj, cfc, army, qs, cmt] = await Promise.all([
  sheet("DawnContent", ["Content", "Exp{BelowExMaxLvl}"]), sheet("DawnQuestMember", ["Class"]), sheet("DawnMember"), sheet("DawnMemberUIParam"),   // _c 開頭的是沒有名字的欄，不能列進 require；位移了下面的斷言會擋
  sheet("ClassJob", ["Name"]), sheet("ContentFinderCondition", ["Name", "Content", "ContentLinkType", "ContentMemberType"]), sheet("GcArmyCapture"),
  sheet("Quest", ["Name", "InstanceContent[0]", "InstanceContentJoin"]), sheet("ContentMemberType"),
]);
await sheet("DawnContentParticipable").catch(() => {});                              // 只為了把快取放好；它的列號是「1.0」，要自己拆
const partRows = readFileSync(join(ROOT, "out_data/cache/tc-datamining/DawnContentParticipable.csv"), "utf8").split(/\r?\n/).slice(3).filter(Boolean).map((l) => l.split(","));
const msq = J("msq.json").data, pos = new Map(msq.map((q, i) => [q.id, i]));
const unlockOf = await loadDutyUnlock({ offline, prefer: new Set(msq.map((q) => q.id)) });
const GP = parseFloat(J("_meta.json").gamePatch);
const site = new Map(J("dungeons.json").data.filter((d) => d.name && !(parseFloat(d.patch) > GP)).map((d) => [d.id, d]));
const quests = new Set(J("quests/_index.json").data.map((q) => q[0]));
const by = (rows) => new Map(rows.map((r) => [+r.id, r]));
const Q = by(quest), M = by(member), U = by(ui), C = by(cj), CF = by(cfc), MT = by(cmt);
const byIC = new Map(cfc.filter((c) => c.ContentLinkType === "1" && c.Name).map((c) => [+c.Content, +c.id]));

// ── 和 NPC 打 ──
const names = [], jobs = [], idx = (l, v) => { const i = l.indexOf(v); return i < 0 ? l.push(v) - 1 : i; };
const part = new Map(); for (const [k, v] of partRows) { const c = +k.split(".")[0]; if (+v) (part.get(c) || part.set(c, []).get(c)).push(+v); }
const npc = new Map(), soon = [];
for (const r of dawn) {
  const id = +r.Content; if (!id) continue;
  if (!site.has(id)) die(`DawnContent ${r.id} 指到不在副本庫的 ${id} ${CF.get(id)?.Name}`);
  if (r._c3 === "True") { soon.push(id); continue; }
  const who = [];
  for (const m of part.get(+r.id) || []) {
    const q = Q.get(m), n = q && U.get(+q.Class)?._c1, j = q && C.get(+M.get(+q._c0)?._c0)?.Name;
    if (!n) continue;                                                                // 空位
    if (!isTw(n) || !isTw(j || "")) die(`${site.get(id).name} 的隊友 ${m} 名字或職業不對：${n}／${j}`);
    who.push([idx(names, n), idx(jobs, j)]);
  }
  if (who.length < 3) die(`${site.get(id).name} 只解出 ${who.length} 個隊友`);
  npc.set(id, { trust: r["Exp{BelowExMaxLvl}"] === "True", who });
}
for (const [id, n] of npc) { const d = site.get(id); if (n.trust !== (d.type === "dungeon" && d.levelReq > 70)) die(`${d.name} 的親信戰友旗標和「71 級以後的迷宮」不一致，欄位解法要重查`); }

// ── 冒險者分隊 ──
const squad = new Set();
for (const r of army) { if (!+r._c0) continue; const id = byIC.get(+r._c0), d = site.get(id); if (!d || d.levelReq !== +r._c1) die(`分隊攻略任務 ${r.id} 的等級 ${r._c1} 和 ${d?.name}（${d?.levelReq}）對不上`); squad.add(id); }

// ── 主線會遇到的 ──
// 主線任務開的 ＋ 主線任務要求先打過的（InstanceContent）＋ 水晶塔三個：它們不是主線任務開的，遊戲資料也沒寫，
// 但 5.3 起主線到「慶功會為誰而開」（A Time to Every Purpose）之後要先打完整個系列才能繼續（consolegameswiki 的 Crystal Tower 頁）。
const CRYSTAL = { quest: 65961, name: "慶功會為誰而開", duties: [92, 102, 111] };
if (msq[pos.get(CRYSTAL.quest)]?.name !== CRYSTAL.name || CRYSTAL.duties.some((d) => !/^水晶塔 /.test(site.get(d)?.name || ""))) die("水晶塔那一段對不上任務或副本，要重查");
const need = new Map(CRYSTAL.duties.map((d) => [d, [CRYSTAL.quest, 1]]));
for (const q of qs) if (pos.has(+q.id)) for (const k of [0, 1, 2]) { const id = byIC.get(+q[`InstanceContent[${k}]`]); if (id && !need.has(id)) need.set(id, [+q.id, 0]); }

const TYPES = { dungeon: 0, trial_hard: 1, alliance_raid: 2 };
const rows = [];
for (const d of site.values()) {
  const c = CF.get(d.id), story0 = need.get(d.id);
  if (!(d.type in TYPES) || d.type === "alliance_raid" && !story0 || /^活動挑戰/.test(d.name)) continue;   // 活動挑戰只在季節活動期間開
  const u = c && unlockOf(c), main = u && pos.has(u.id) ? [u.id, 0] : story0 ? [story0[0], story0[1] + 1] : 0;   // [任務, 0＝它開的／1＝接它之前要打過／2＝它之後要打完才能繼續]
  const n = npc.get(d.id), size = +MT.get(+c.ContentMemberType)?._c6;
  if (![4, 8, 24].includes(size)) die(`${d.name} 的人數是 ${size}`);
  if (u && u.id && !quests.has(u.id)) die(`${d.name} 的解鎖任務 ${u.id} 不在任務查詢頁`);
  rows.push([d.id, d.name, TYPES[d.type], d.levelReq, d.ilvlReq || 0, d.expansionId ?? 0, size, (n ? 1 : 0) | (n && n.trust ? 2 : 0) | (squad.has(d.id) ? 4 : 0) | (soon.includes(d.id) ? 8 : 0), u ? [u.id, u.name, u.lv] : 0, main, n ? n.who : 0]);
}
rows.sort((a, b) => a[3] - b[3] || a[0] - b[0]);
const story = rows.filter((r) => r[9]), can = (r) => r[7] & 1;
const out = {
  schema: "solo-duties", patch: J("_meta.json").gamePatch, updated: new Date().toISOString().slice(0, 10),
  source: "台服客戶端 DawnContent／DawnContentParticipable／DawnQuestMember／GcArmyCapture／Quest",
  note: "data＝[副本 id, 名稱, 0 迷宮挑戰／1 討伐殲滅戰／2 大型任務, 等級, 品級, 資料片 0～5, 最多幾人, 旗標（1 劇情輔助器、2 親信戰友、4 冒險者分隊、8 遊戲裡寫將在今後開放）, 解鎖任務 [id, 名稱, 等級] 或 0, 主線 [任務 id, 0 那個任務開的／1 接那個任務要先打過／2 那個任務之後要先打完] 或 0, 隊友 [[names 序號, jobs 序號]…] 或 0]",
  count: rows.length, names, jobs, data: rows,
};
console.log(`和 NPC 打 ${npc.size} 個（迷宮 ${rows.filter((r) => can(r) && r[2] === 0).length}、討伐戰 ${rows.filter((r) => can(r) && r[2] === 1).length}），其中親信戰友 ${rows.filter((r) => r[7] & 2).length}；將在今後開放：${soon.map((i) => site.get(i).name).join("、")}`);
console.log(`冒險者分隊 ${squad.size} 個，其中劇情輔助器沒有的：${rows.filter((r) => r[7] & 4 && !can(r)).map((r) => r[1]).join("、")}`);
console.log(`主線會遇到 ${story.length} 個，要找真人 ${story.filter((r) => !can(r)).length} 個；迷宮裡要找真人的主線副本：${story.filter((r) => !can(r) && r[2] === 0).map((r) => r[1]).join("、") || "沒有"}`);
console.log(`全部 ${rows.length} 個；隊友名字 ${names.length} 個、職業 ${jobs.join("、")}；沒有解鎖任務的 ${rows.filter((r) => !r[8]).length} 個`);
const s = JSON.stringify(out); console.log((s.length / 1024).toFixed(0) + "KB");
if (!apply) console.log("dry-run；加 --apply 寫入"); else { writeFileSync(join(ROOT, "data/solo-duties.json"), s); console.log("✓ data/solo-duties.json"); }
