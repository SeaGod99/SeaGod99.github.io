// build-side-stories.mjs — 產生 data/side-stories.json（支線故事清單，給 /tools/side-stories/）
//
// 把主線以外的任務接成一條一條的故事。分組照台服客戶端的日誌分類（JournalGenre → JournalCategory）：
//   一章就是一條故事  編年史（15–30）、友好部族的劇情任務（32–51）、各族盟友（52）、主線外傳（53）、
//                     非著名調查員（54）、武器強化（55）、特殊內容（56）、支線劇情（57）、
//                     中庸工藝館・薩雷安魔法大學・珠串萬貨街（89–91）；三集以上才收
//   一串就是一條故事  各地支線（58–84）與「重建伊修加爾德：支線任務」：用前置任務接起來，可以跨地圖；四集以上才收
// 不收：主線、季節活動、來訪者任務、職業與職能任務、軍隊任務、可重複的、
//       日誌分類是 0 的（遊戲裡已經拿掉的舊任務），以及只是開功能的（FUNC）。
// 各地支線常有一兩個任務掛在同一個開頭上、和故事無關：只留通到最後一兩集的那幾條，其餘不算進集數。
// 三大國防聯軍各一份的同名任務算一集（ids 放三個）。
//
// 介紹（it）是自己寫的，在 lib/side-story-intros.mjs，鍵是第一集的任務 id；不搬官方日誌原文。
// 名稱、等級、接取點、報酬取自 data/quests/；開啟什麼（u）取自 data/blue-quests.json；
// 收藏對應走 lib/collection-owners.mjs。所以要在 build-quests、build-blue-quests 與各收藏庫之後跑。
//
// 執行（repo 根目錄）：
//   node scripts/build-side-stories.mjs            # dry-run
//   node scripts/build-side-stories.mjs --apply    # 寫入
//   node scripts/build-side-stories.mjs --offline  # 只用快取

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { loadTcSheet } from "./lib/tc-datamining.mjs";
import { isReleased, loadCollectionOwners } from "./lib/collection-owners.mjs";
import { INTROS } from "./lib/side-story-intros.mjs";
import { isTw } from "./lib/tw-text.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const J = (f) => JSON.parse(readFileSync(join(ROOT, "data", f), "utf8"));
const argv = process.argv.slice(2), offline = argv.includes("--offline");
const load = (n, require) => loadTcSheet(n, { offline, require, keepUnnamed: true });
const clean = (s) => String(s || "").replace(/[\uE000-\uF8FF]/g, "").trim();
const die = (m) => { console.error("✗ " + m); process.exit(1); };

const [quests, genres, cats, cfcs, jobCats] = await Promise.all([
  load("Quest", ["Name", "JournalGenre", "Festival", "IsRepeatable", "PreviousQuestJoin", "PreviousQuest[0]", "InstanceContent[0]", "BeastReputationRank", "ClassJobCategory[0]"]),
  load("JournalGenre", ["Name", "JournalCategory"]), load("JournalCategory", ["Name", "JournalSection"]),
  load("ContentFinderCondition", ["Content", "ContentLinkType"]), load("ClassJobCategory", ["Name"]),
]);
const Q = new Map(quests.map((q) => [q.id, q])), G = new Map(genres.map((g) => [g.id, g])), C = new Map(cats.map((c) => [c.id, c]));
const catOf = (q) => +(G.get(+q.JournalGenre)?.JournalCategory || 0);
const prevOf = (q) => [0, 2, 3].map((i) => +q[`PreviousQuest[${i}]`]).filter(Boolean);      // [1] 不是任務，欄名錯位（同 build-blue-quests）

// ── 站上既有的資料 ─────────────────────────────────
const qi = J("quests/_index.json"), site = new Map(qi.data.map((r) => [r[0], r]));
const shard = new Map(qi.exps.map((e) => [e.id, J(`quests/${e.id}.json`)]));
const msq = J("msq.json").data, pos = new Map(msq.map((q, i) => [q.id, i]));
const blueDb = J("blue-quests.json"), blue = new Map(blueDb.data.map((o) => [o.id, o]));
const ranks = J("beast-tribes.json").ranks || [];
const dungeons = new Map(J("dungeons.json").data.map((d) => [d.id, d.name]));
const gamePatch = J("_meta.json").gamePatch;
const owners = await loadCollectionOwners({ root: ROOT, offline });
const emotes = new Map(J("emotes.json").data.map((e) => [e.id, e]));
const dutyByContent = new Map(); for (const c of cfcs) if (c.ContentLinkType === "1" && dungeons.has(c.id)) dutyByContent.set(+c.Content, c.id);

// ── 分組 ───────────────────────────────────────────
// 開功能用的任務，不是故事（名稱比對，換版後新的同類任務會自動跟上）
const FUNC = /理符開放|老主顧|狩獵任務|^前往遊樂園$/;
const KIND = (c) => c >= 15 && c <= 30 ? "chron" : c >= 32 && c <= 52 ? "tribe" : c === 53 || c === 54 || c === 57 ? "series" : c === 55 ? "relic" : c === 56 ? "content" : c >= 58 && c <= 84 ? "zone" : c >= 89 && c <= 91 ? "craft" : null;
const CHAINED = /^重建伊修加爾德：支線任務$/;           // 章名是一章，裡面是好幾條不相干的
const pool = quests.filter((q) => site.has(q.id) && !pos.has(q.id) && KIND(catOf(q)) && !+q.Festival && !/true/i.test(q.IsRepeatable) && !FUNC.test(q.Name));
const inPool = new Set(pool.map((q) => q.id));
const genreName = (q) => +q.JournalGenre === 143 ? "支線任務：嘆息海" : clean(G.get(+q.JournalGenre)?.Name).replace(/·/g, "・");      // 143 在客戶端誤寫成「安穆・艾蘭」，它上一層的分類是嘆息海
const isChain = (q) => KIND(catOf(q)) === "zone" || CHAINED.test(genreName(q));

function components(ids) {
  const par = new Map([...ids].map((i) => [i, i])), root = (x) => { while (par.get(x) !== x) x = par.get(x); return x; };
  for (const i of ids) for (const p of prevOf(Q.get(i))) if (par.has(p)) par.set(root(i), root(p));
  const out = new Map(); for (const i of ids) (out.get(root(i)) || out.set(root(i), []).get(root(i))).push(i);
  return [...out.values()];
}
/** 只留通到最後一兩集的：掛在旁邊的短支線拿掉 */
function mainline(ids) {
  const set = new Set(ids), dep = new Map();
  const d = (i) => { if (!dep.has(i)) { dep.set(i, 1); dep.set(i, 1 + Math.max(0, ...prevOf(Q.get(i)).filter((p) => set.has(p)).map(d))); } return dep.get(i); };
  const max = Math.max(...ids.map(d)), used = new Set(ids.flatMap((i) => prevOf(Q.get(i)))), keep = new Set();
  const up = (i) => { if (keep.has(i)) return; keep.add(i); prevOf(Q.get(i)).filter((p) => set.has(p)).forEach(up); };
  if (max >= 3) ids.filter((i) => !used.has(i) && dep.get(i) >= max - 1).forEach(up);      // 最長才兩集的不是故事，是同一個開頭掛了好幾個任務
  return keep;
}
const groups = [];
const chains = new Set(pool.filter(isChain).map((q) => q.id));
let side = 0;
(function split(ids) {
  for (const c of components(ids)) {
    const keep = mainline(c);
    if (!keep.size) { if (c.length >= 4) side += c.length; continue; }
    for (const g of components(keep)) groups.push({ ids: g, chain: true });
    split(c.filter((i) => !keep.has(i)));       // 掛在旁邊、但自己也夠長的，另外成一條
  }
})([...chains]);
const byGenre = new Map(); for (const q of pool) if (!isChain(q)) (byGenre.get(q.JournalGenre) || byGenre.set(q.JournalGenre, []).get(q.JournalGenre)).push(q.id);
for (const ids of byGenre.values()) groups.push({ ids, chain: false });

// ── 每條故事的集 ───────────────────────────────────
const baseName = (n) => clean(n).replace(/（[^（）]*）$/, "");
/** 前置在前面、同樣可以接的照任務編號 */
function order(ids) {
  const left = new Set(ids), out = [];
  while (left.size) {
    const next = [...left].filter((i) => !prevOf(Q.get(i)).some((p) => left.has(p))).sort((a, b) => a - b)[0] ?? Math.min(...left);
    left.delete(next); out.push(next);
  }
  return out;
}
const table = () => { const list = [], at = new Map(); return { list, i(s) { if (!at.has(s)) { at.set(s, list.length); list.push(s); } return at.get(s); } }; };
const npcs = table(), places = table(), catT = table(), colT = table(), cols = [];
const catName = (c) => { const n = clean(jobCats.find((x) => x.id === c)?.Name).replace(/（[^（）]*）$/, ""); return !n || !isTw(n) || n === "所有職業" || /^戰鬥精英.魔法導師$/.test(n) || n.split(" ").length > 6 ? null : n; };
const memo = new Map();
/** 至少要做到哪個主線任務（msq 的位置；-1＝不用） */
function need(id, path = new Set()) {
  if (pos.has(id)) return pos.get(id);
  if (memo.has(id)) return memo.get(id);
  if (path.has(id) || !Q.has(id)) return -1;
  path.add(id);
  const ps = prevOf(Q.get(id)).map((p) => need(p, path));
  path.delete(id);
  const v = ps.length ? (Q.get(id).PreviousQuestJoin === "2" ? Math.min(...ps) : Math.max(...ps)) : -1;
  memo.set(id, v);
  return v;
}
const detail = (id) => { const s = shard.get(qi.exps[site.get(id)[3]].id); return [s, s.data[id] || {}]; };

const stories = [];
for (const g of groups) {
  const eps = [], at = new Map();
  const names = g.ids.map((i) => baseName(Q.get(i).Name));
  for (const id of order(g.ids)) {
    const b = baseName(Q.get(id).Name), dup = names.filter((n) => n === b).length > 1;
    const old = dup && eps.find((e) => e.b === b);
    if (old) { old.ids.push(id); at.set(id, eps.indexOf(old)); } else { at.set(id, eps.length); eps.push({ b, ids: [id], n: dup ? b : clean(Q.get(id).Name) }); }
  }
  if (eps.length < (g.chain ? 4 : 3)) continue;
  stories.push({ ...g, eps, first: eps[0].ids[0] });
}
const storyOf = new Map(); for (const s of stories) for (const i of s.ids) storyOf.set(i, s);

const own = (list, o) => {
  if (!o || list.some((x) => x.id === o.id)) return;
  list.push(o);
};
const data = [];
for (const s of stories) {
  const q0 = Q.get(s.first), cat = catOf(q0), kind = CHAINED.test(genreName(q0)) ? "craft" : KIND(cat);
  const out = { id: s.first, k: kind };
  const tribe = cat >= 32 && cat <= 51;
  out.n = s.chain ? s.eps[0].n : tribe ? clean(C.get(cat).Name).replace(/任務$/, "") : genreName(q0).replace(/^(第七星曆編年史：)/, "");
  const zones = table(); if (s.chain) for (const i of s.eps.flatMap((e) => e.ids)) zones.i(genreName(Q.get(i)).replace(/^支線任務：/, "")); if (s.chain) out.z = zones.list.slice(0, 3);
  const inThis = new Set(s.ids), won = [];
  let top = -1;
  out.e = s.eps.map((e, idx) => {
    const id = e.ids[0], q = Q.get(id), r = site.get(id), [sh, d] = detail(id), o = { i: e.ids.length > 1 ? e.ids : id, n: e.n, lv: r[2] };
    if (d.n != null) o.np = npcs.i(sh.npcs[d.n]);
    if (d.a) { const [mid, ...nm] = sh.maps[d.a[0]].split("|"); o.at = [places.i(mid + "|" + nm.join("|")), d.a[1], d.a[2]]; }
    const ps = [...new Set(e.ids.flatMap((i) => prevOf(Q.get(i))))];
    const inner = [...new Set(ps.filter((p) => inThis.has(p)).map((p) => s.eps.findIndex((x) => x.ids.includes(p))))].filter((i) => i !== idx).sort((a, b) => a - b);
    if (inner.join() !== String(idx - 1) && !(idx === 0 && !inner.length)) o.p = inner;     // 沒寫 p＝接在上一集後面
    if (inner.length > 1 && q.PreviousQuestJoin === "2") o.any = 1;
    // 別條故事的前置：[那一條, 看到第幾集（從 1 算）]，同一條只留最後面的；不在任何故事裡的前置放 r
    const after = new Map(), pre = [];
    for (const p of ps) {
      if (inThis.has(p) || pos.has(p) || !site.has(p)) continue;
      const t = storyOf.get(p);
      if (t) after.set(t.first, Math.max(t.eps.findIndex((x) => x.ids.includes(p)) + 1, after.get(t.first) || 0)); else if (!s.eps.some((x) => x.b === baseName(Q.get(p).Name))) pre.push([p, clean(Q.get(p).Name)]);      // 同名的是改版前的舊任務
    }
    if (after.size) o.a = [...after];
    if (pre.length) o.r = pre;
    const m = Math.min(...e.ids.map((i) => need(i))); if (m > top) { o.m = msq[m].id; top = m; }
    if (+q.BeastTribe && +q.BeastReputationRank && ranks[+q.BeastReputationRank]) o.tr = +q.BeastReputationRank;
    const ic = dutyByContent.get(+q["InstanceContent[0]"]); if (ic) o.d = ic;
    const u = (blue.get(id)?.u || []); if (u.length) o.u = u;
    for (const i of e.ids) {
      for (const it of detail(i)[1].r || []) { const w = owners.get(it[0]); if (w && isReleased(w.patch, gamePatch)) own(won, { id: "i" + it[0], n: it[1].replace(/^管弦樂琴樂譜：/, ""), w }); }
      const em = emotes.get(+Q.get(i)["Emote{Reward}"]);
      if (em && isReleased(em.patch, gamePatch)) own(won, { id: "e" + em.id, n: em.name, w: { label: "表情", path: "collections/emotes/", storageKey: "ffxiv_emotes_owned", ownKey: "id:" + em.id } });
    }
    return o;
  });
  // 從幾級開始：任務自己寫的常比實際低（友好部族寫 1 級），主線要做到哪也算進來
  out.lv = Math.max(out.e[0].lv, out.e[0].m ? msq[pos.get(out.e[0].m)].lv : 0);
  const jc = catName(+q0["ClassJobCategory[0]"]); if (jc) out.c = catT.i(jc);
  if (won.length) out.w = won.map((x) => { const key = x.w.storageKey + "|" + x.w.path; const i = colT.i(key); cols[i] ||= { p: x.w.path, sk: x.w.storageKey, lb: x.w.label }; return [i, x.w.ownKey, x.n]; });
  if (INTROS[s.first]) out.it = INTROS[s.first];
  data.push(out);
}
const KO = ["chron", "series", "zone", "tribe", "relic", "content", "craft"];
data.sort((a, b) => KO.indexOf(a.k) - KO.indexOf(b.k) || a.lv - b.lv || a.id - b.id);

// ── 檢查 ───────────────────────────────────────────
const ids = new Set(data.map((s) => s.id));
if (ids.size !== data.length) die("有兩條故事的第一集相同");
const seen = new Set(); for (const s of data) for (const e of s.e) for (const i of [].concat(e.i)) { if (seen.has(i)) die("任務 " + i + " 出現在兩條故事裡"); seen.add(i); }
const badName = data.flatMap((s) => [s.n, ...s.e.map((e) => e.n)]).filter((n) => !isTw(n)); if (badName.length) die("沒有台服名：" + badName.slice(0, 5).join("、"));
const stale = Object.keys(INTROS).filter((k) => !ids.has(+k)); if (stale.length) die("介紹對不到故事（第一集換了？）：" + stale.join("、"));
const noIntro = data.filter((s) => !s.it);

const out = { schema: "side-stories", patch: gamePatch, updated: new Date().toISOString().slice(0, 10), source: "台服客戶端 Quest／JournalGenre 分章與前置；名稱、接取點、報酬 data/quests；介紹自己寫", count: data.length, eps: seen.size, npcs: npcs.list, places: places.list, cats: catT.list, cols, ranks, duties: Object.fromEntries([...new Set(data.flatMap((s) => s.e.map((e) => e.d).filter(Boolean)))].map((d) => [d, dungeons.get(d)])), data };
const text = JSON.stringify(out);
const by = {}; for (const s of data) by[s.k] = (by[s.k] || 0) + 1;
console.log(`故事 ${data.length} 條、${data.reduce((n, s) => n + s.e.length, 0)} 集（${seen.size} 個任務）　${JSON.stringify(by)}　拿掉的順路任務 ${side}`);
console.log(`有收藏品的 ${data.filter((s) => s.w).length} 條；要先看別條的 ${data.filter((s) => s.e.some((e) => e.a)).length} 條；還沒寫介紹 ${noIntro.length} 條`);
if (argv.includes("--list")) for (const s of data) console.log([s.id, s.k, s.n, s.e.length + "集", "Lv" + s.lv, (s.z || []).join("→"), s.e[0].a ? "先看" + JSON.stringify(s.e[0].a) : "", s.e[0].r ? "先做" + s.e[0].r.map((p) => p[1]).join("、") : "", s.c != null ? catT.list[s.c] : "", s.w ? "得" + s.w.map((w) => cols[w[0]].lb + w[2]).join("、") : "", s.it ? "" : "（沒介紹）"].filter(Boolean).join(" "));
console.log(`${(text.length / 1024).toFixed(0)}K 字、gzip ${(gzipSync(text).length / 1024).toFixed(1)}KB`);
const FILE = join(ROOT, "data", "side-stories.json");
if (argv.includes("--apply")) { let u = out.updated; try { const old = J("side-stories.json"); if (JSON.stringify({ ...old, updated: 0 }) === JSON.stringify({ ...out, updated: 0 })) u = old.updated; } catch { /* 第一次 */ } writeFileSync(FILE, JSON.stringify({ ...out, updated: u })); console.log("✓ 已寫入 data/side-stories.json"); }
else console.log("（dry-run，加 --apply 才寫入）");
