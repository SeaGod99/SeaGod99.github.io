// build-tome-plan.mjs — 產生 data/tome-plan.json（神典石兌換計畫，給 /tools/tome-plan/）
//
// ⚠ 商店直接讀**台服客戶端** SpecialShop，不走 scripts/lib/shops.mjs（Teamcraft）。
//   付神典石的欄位存的不是道具 id，是代號：1＝詩學、2＝現在沒有上限的、3＝現在每週有上限的，
//   哪一個代號是哪一種神典石要看同一版客戶端的 TomestonesItem。Teamcraft 的 shops.json 是用國際服
//   比較新的版本解的，代號 2 會變成數理、3 會變成台服還沒有的下一種（2026-12-26 量到，知識庫 §4.128）。
//   代號只在 UseCurrencyType＝2 或 4 的時候是神典石；秦娜娜的工票店也是 4，付的卻是工匠票據，靠店名排除。
// 只收「客戶端裡真的有 NPC 開著」的店：ENpcBase → 店，中間可能隔 TopicSelect／PreHandler／CustomTalk。
// 副本給的量：InstanceContent 的 BossCurrencyA–C ＋ FinalBossCurrencyA–C（A＝詩學、B＝天道、C＝數理）。
// 隨機任務的每日加成讀 data/roulettes.json。
//
// **換台服版本後、items／look-alikes／npcs／maps／quests／roulettes／dungeons 重建後要重跑**。
//
// 執行（repo 根目錄）：node scripts/build-tome-plan.mjs [--apply] [--offline]

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { loadTcSheet } from "./lib/tc-datamining.mjs";
import { isTw } from "./lib/tw-text.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const J = (f) => JSON.parse(readFileSync(join(ROOT, "data", f), "utf8"));
const argv = process.argv.slice(2), offline = argv.includes("--offline"), die = (m) => { console.error("✗ " + m); process.exit(1); };
const load = (n, require) => loadTcSheet(n, { offline, require, keepUnnamed: true });
const icon = (s) => +(/(\d{6})(?:_hr1)?\.\w+$/.exec(s || "") || [0, 0])[1];

const [shops, topics, pres, enpcs, talks, tomeItems, tomes, itemRows, inst, cfc] = await Promise.all([
  load("SpecialShop", ["Name", "Item{Receive}[0][0]", "Count{Receive}[0][0]", "Item{Cost}[0][0]", "Count{Cost}[0][0]", "Quest{Item}[0]", "Quest{Unlock}", "UseCurrencyType"]),
  load("TopicSelect", ["Shop[0]"]), load("PreHandler", ["Target"]), load("ENpcBase", ["ENpcData[0]"]), load("CustomTalk", ["Name"]),
  load("TomestonesItem", ["Item", "Tomestones"]), load("Tomestones", ["WeeklyLimit"]), load("Item", ["StackSize"]),
  load("InstanceContent", ["BossCurrencyA[0]", "FinalBossCurrencyA", "FinalBossCurrencyC"]), load("ContentFinderCondition", ["Content", "ContentLinkType"]),
]);
const site = new Map(J("items.json").data.map((x) => [x.id, x])), npcs = new Map(J("npcs.json").data.map((x) => [x.id, x])), maps = new Map(J("maps.json").data.map((m) => [m.id, m.name]));
const nameOf = (id) => { const n = site.get(id)?.name; return n && isTw(n) ? n : null; };

// ── 三種神典石 ────────────────────────────────────
const stack = new Map(itemRows.filter((r) => /神典石/.test(r.Name)).map((r) => [r.id, +r.StackSize]));
const TOME = [1, 2, 3].map((code) => {
  const id = +(tomeItems.find((t) => +t.Tomestones === code)?.Item || 0), x = site.get(id);
  if (!x) die("TomestonesItem 沒有代號 " + code);
  return { code, id, name: x.name, icon: icon(x.icon), week: +(tomes.find((t) => t.id === code)?.WeeklyLimit || 0), max: stack.get(id) };
});
if (TOME.filter((t) => t.week).length !== 1 || !TOME[2].week) die("每週有上限的應該剛好一種，而且是代號 3");

// ── 哪些店真的有 NPC 開 ───────────────────────────
const ids = { s: new Set(shops.map((r) => r.id)), t: new Set(topics.map((r) => r.id)), p: new Set(pres.map((r) => r.id)), c: new Set(talks.map((r) => r.id)) };
const up = new Map(), link = (child, parent) => (up.get(child) || up.set(child, new Set()).get(child)).add(parent), nums = (r) => new Set(Object.values(r).map(Number));
for (const r of topics) for (const v of nums(r)) if (v !== r.id && (ids.s.has(v) || ids.p.has(v))) link(v, r.id);
for (const r of pres) for (const v of nums(r)) if (v !== r.id && (ids.s.has(v) || ids.t.has(v))) link(v, r.id);
for (const r of talks) for (const v of nums(r)) if (v !== r.id && (ids.s.has(v) || ids.t.has(v) || ids.p.has(v))) link(v, r.id);
const byHandler = new Map();
for (const r of enpcs) for (const v of nums(r)) if (ids.s.has(v) || ids.t.has(v) || ids.p.has(v) || ids.c.has(v)) (byHandler.get(v) || byHandler.set(v, []).get(v)).push(r.id);
const keepers = (id, seen = new Set()) => (seen.has(id) ? [] : (seen.add(id), [...(byHandler.get(id) || []), ...[...(up.get(id) || [])].flatMap((p) => keepers(p, seen))]));

// ── 職業 ──────────────────────────────────────────
const look = J("look-alikes.json"), cls = new Map(); { let id = 0; look.id.forEach((d, i) => { id += d; cls.set(id, [look.class[i], look.level[i]]); }); }
const quests = new Map(J("quests/_index.json").data.map((q) => [Array.isArray(q) ? q[0] : q.id, Array.isArray(q) ? q[1] : q.name]));

const item = {}, usedCls = [], clsAt = new Map(), outShops = [], goods = [], lost = { npc: 0, name: 0 }, wrong = [], needQ = {};
const useItem = (id) => {
  if (item[id]) return true; const x = site.get(id), n = nameOf(id); if (!n) return false;
  const c = cls.get(id); let k = -1; if (c) { if (!clsAt.has(c[0])) { clsAt.set(c[0], usedCls.length); usedCls.push(look.classes[c[0]]); } k = clsAt.get(c[0]); }
  item[id] = [n, icon(x.icon), x.ilvl || 0, c ? c[1] : 0, k, x.category]; return true;
};
for (const r of shops) {
  if (!/^[24]$/.test(r.UseCurrencyType) || /票/.test(r.Name) || /測試/.test(r.Name)) continue;
  const list = [];
  for (let i = 0; i < 60; i++) {
    const cost = [0, 1, 2].map((j) => [+r[`Item{Cost}[${i}][${j}]`], +r[`Count{Cost}[${i}][${j}]`]]).filter((x) => x[0] && x[1]), give = [0, 1].map((j) => [+r[`Item{Receive}[${i}][${j}]`], +r[`Count{Receive}[${i}][${j}]`] || 1]).filter((x) => x[0]);
    const t = cost.filter((c) => c[0] <= 3); if (!give.length || !t.length) continue;
    if (t.length > 1) die("一次付兩種神典石：" + r.id);
    list.push([give, t[0][0] - 1, t[0][1], cost.filter((c) => c[0] > 3), +r[`Quest{Item}[${i}]`] || +r["Quest{Unlock}"] || 0]);
  }
  if (!list.length) continue;
  const who = [...new Set(keepers(r.id))].map((n) => npcs.get(n)).filter((n) => n && isTw(n.name) && n.coords && maps.get(n.coords.mapId)).map((n) => [n.name, n.coords.mapId, maps.get(n.coords.mapId), n.coords.x, n.coords.y]);
  if (!who.length) { lost.npc++; continue; }
  // 店名寫了是哪一種神典石的，代號要解得一樣
  const said = TOME.findIndex((t) => (r.Name || "").startsWith(t.name)); if (said >= 0 && list.some((g) => g[1] !== said)) wrong.push(r.Name);
  const at = outShops.length; let n = 0;
  for (const [give, t, c, extra, q] of list) {
    if (![...give, ...extra].every((x) => useItem(x[0]))) { lost.name++; continue; }
    if (q) { const qn = quests.get(q); if (!qn) die("找不到任務 " + q); needQ[q] = qn; }
    if (c > TOME[t].max) die("一次要付的比持有上限多：" + r.id);
    goods.push([at, t, c, give, ...(extra.length || q ? [extra] : []), ...(q ? [q] : [])]); n++;
  }
  if (n) outShops.push([r.id, r.Name || "", who.filter((w, i, a) => a.findIndex((y) => y[0] === w[0] && y[1] === w[1]) === i).slice(0, 4)]);
}
if (wrong.length) die("神典石代號解錯：" + wrong.slice(0, 3).join("、"));

// ── 去哪拿 ────────────────────────────────────────
const byInst = new Map(inst.map((r) => [r.id, r])), site2 = new Map(J("dungeons.json").data.map((d) => [d.id, d])), duty = {};
const sum = (r, k) => [0, 1, 2, 3, 4].reduce((s, i) => s + (+r[`BossCurrency${k}[${i}]`] || 0), 0) + (+r[`FinalBossCurrency${k}`] || 0);
for (const c of cfc) { const d = site2.get(c.id), r = +c.ContentLinkType === 1 && byInst.get(+c.Content); if (!d || !r || !isTw(d.name)) continue; const v = ["A", "B", "C"].map((k) => sum(r, k)); if (v.some(Boolean)) duty[c.id] = [d.name, v, d.levelReq || 0, d.type]; }
const R = J("roulettes.json");
if (R.tomes.join() !== TOME.map((t) => t.name).join()) die("roulettes.json 的神典石順序不一樣了");
const range = (pool, k) => { const v = pool.map((id) => duty[id]?.[1][k] || 0); return [Math.min(...v), Math.max(...v)]; };
const roulettes = R.roulettes.filter((r) => r.tome.some(Boolean)).map((r) => [r.id, r.name.replace("隨機任務：", ""), r.lv, r.il, [0, 1, 2].map((k) => { const [a, b] = range(r.pool, k); return [r.tome[k] + a, r.tome[k] + b]; })]);

const out = {
  schema: "tome-plan", patch: J("_meta.json").gamePatch, updated: new Date().toISOString().slice(0, 10), source: "台服客戶端 SpecialShop／ENpcBase／TomestonesItem／Tomestones／InstanceContent ＋ data/ 的 items、look-alikes、npcs、maps、quests、roulettes、dungeons",
  note: "tomes: 詩學、天道、數理；shops: [店 id, 店名, [[NPC, 地圖 id, 地名, x, y]…]]；goods: [店, 神典石, 價錢, [[道具, 個數]…], [另外要付的道具…]?, 任務?]；item: [名稱, 圖示, 品級, 裝備等級, classes 索引, 分類]；roulettes: [id, 名稱, 等級, 品級, 每種神典石[最少, 最多]]（每日加成＋副本本身）；duty: [名稱, 每種神典石, 等級, 類型]",
  count: goods.length, tomes: TOME.map((t) => [t.id, t.name, t.icon, t.week, t.max]), classes: usedCls, quests: needQ, shops: outShops, goods, item, roulettes, duty,
};
const s = JSON.stringify(out);
for (const [i, t] of TOME.entries()) { const g = goods.filter((x) => x[1] === i); console.log(`${t.name}（每週 ${t.week || "沒有上限"}、最多持有 ${t.max}）：${g.length} 種，${new Set(g.map((x) => x[0])).size} 間店`); }
console.log(`沒有 NPC 開的店 ${lost.npc} 間（舊版本的），沒有台服名的 ${lost.name} 種；隨機任務 ${roulettes.length}，給神典石的副本 ${Object.keys(duty).length}；${(s.length / 1024).toFixed(0)} KB，gzip ${(gzipSync(s).length / 1024).toFixed(0)} KB`);
console.log("隨機任務的數理：" + roulettes.map((r) => r[1] + " " + r[4][2].join("～")).join("、"));
if (goods.length < 1200 || !goods.some((g) => g[1] === 2)) die("件數不對");
if (argv.includes("--apply")) { writeFileSync(join(ROOT, "data/tome-plan.json"), s); console.log("✓ 寫入 data/tome-plan.json"); } else console.log("（dry-run，加 --apply 寫入）");
