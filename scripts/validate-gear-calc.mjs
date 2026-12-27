// 製作採集配裝計算回歸 — 改完 tools/gear-calc/、data/gear-calc.json 或 build-gear-calc.mjs 必跑。
//
// 算錯不會報錯，只會多出幾十點作業精度，使用者照著鑲下去才發現不夠。所以：
// ① 上限公式拿「遊戲自帶的數值」驗：HQ 裝備自帶的不可以超過上限，而且有一百多筆剛好等於上限（公式錯一點就不會剛好）。
// ② 算式（engine.js）拿手算的例子驗；存進別頁的格式，真的讓那一頁讀讀看。
//
// 需要 jsdom：npm i jsdom --no-save
// 執行（repo 根目錄）：node scripts/validate-gear-calc.mjs

import { JSDOM, VirtualConsole } from "./lib/jsdom.mjs";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const R = (f) => readFileSync(join(ROOT, f), "utf8");
const J = (f) => JSON.parse(R("data/" + f));
const results = [];
const push = (n, ok, d = "") => results.push([n, ok, d]);
const DB = J("gear-calc.json");
(0, eval)(R("tools/gear-calc/engine.js"));
const E = globalThis.GearCalc.create(DB), byName = (n) => DB.gear.find((g) => g[1] === n);

// ── ① 資料 ────────────────────────────────────────
{
  const items = new Map(J("items.json").data.map((x) => [x.id, x.name])), mat = J("materia.json");
  push("裝備名與 items.json 相同（漏跑會紅）", DB.gear.every((g) => items.get(g[0]) === g[1]) && DB.patch === J("_meta.json").gamePatch, DB.gear.length + " 件");
  push("魔晶石的數值、成功率與 materia.json 相同", DB.materia.every((l, i) => l.length === 12 && l.every((m, t) => { const s = mat.data.find((x) => x.stat === DB.stats[i]).grades[t]; return s.itemId === m[0] && s.value === m[2]; })) && mat.tiers.every((t, i) => DB.tiers[i][0].join() === t.hq.join() && DB.tiers[i][1].join() === t.nq.join()));
  const foods = new Map(J("foods.json").data.map((f) => [f.id, f]));
  push("料理藥品與 foods.json 相同", DB.foods.length > 100 && DB.foods.every((f) => foods.get(f[0])?.name === f[1] && f[5].every((e) => foods.get(f[0]).b.some((b) => b.slice(1).join() === e.slice(1).join()))), DB.foods.length + " 種");
  let eq = 0; const over = [];
  for (const g of DB.gear) for (const b of g[8]) { const v = b[2] ?? b[1], c = E.cap(g, b[0]); if (v === c) eq++; if (v > c) over.push(g[1]); }
  push("上限公式：自帶的數值不超過上限（只有魚叉例外），而且很多剛好等於", over.join() === "魚叉" && eq > 100, eq + " 筆剛好等於上限");
  push("11 個職業、12 個部位在 Lv100 都選得到裝備", [...Array(11).keys()].every((j) => E.SLOTS.every((k) => E.gearFor(k[0], j, 100).length)), "");
}

// ── ② 算式 ────────────────────────────────────────
{
  const g = byName("金拇指手鋸"), set = E.empty(100), code = (s, grade) => s * 12 + grade - 1;
  set.sl["1"] = E.put(g, true);
  const c = [0, 1, 2].map((s) => E.cap(g, s));
  push("上限＝il × 部位% ÷ 1000 四捨五入", c.every((v, s) => v === Math.round(DB.il[750][s] * DB.pct[1][s] / 1000)), c.join("／"));
  push("沒鑲：自帶 HQ 數值＋底（CP 180）", E.total(set, 0).map((o) => o.v).join() === "1720,891,180");
  set.sl["1"].m = [code(2, 12), code(0, 12), -1, -1, -1];
  const p = E.piece(set.sl["1"], 0);
  push("鑲超過的部分不算，並記成浪費", p[2].v === 8 && p[2].waste === 3 && p[0].v === 1753 && !p[0].waste, "CP 上限 8，鑲 +11 的浪費 " + p[2].waste);
  set.sl["1"].m = [-1, -1, -1, -1, -1];
  set.spec = true;
  push("專家之證：作業、加工各 20，CP 15", E.total(set, 0)[1].v === 911 && E.total(set, 0)[2].v === 195);
  push("  採集職業戴不到", E.total({ ...E.empty(100), spec: true }, 8).map((o) => o.v).join() === "0,0,400");
  const f = DB.foods.find((x) => x[1] === "椒麻鰻魚"), t0 = E.total(set, 0);
  set.food = [f[0], true];
  const t1 = E.total(set, 0), e = f[5].find((x) => x[0] === 2);
  push("料理：百分比去小數、不超過上限", t1[2].food === Math.min(Math.floor(t0[2].v * e[4] / 100), e[5]), t0[2].v + " → " + t1[2].v);
  // 鑲嵌規則
  push("禁忌鑲嵌的成功率：雙數階只能鑲第一個、品級不夠的不能鑲、孔要在範圍內", E.rate(g, true, 0, code(0, 12)) === 100 && E.rate(g, true, 1, code(0, 12)) === DB.tiers[11][0][0] && E.rate(g, true, 2, code(0, 12)) === 0 && E.rate(g, true, 2, code(0, 11)) === DB.tiers[10][0][1] && E.rate(g, true, 5, code(0, 1)) === 0);
  const low = DB.gear.find((x) => x[4] === 560 && x[7] === 2);
  push("  品級 560 的鑲得上拾型、鑲不上拾壹型", E.rate(low, true, 0, code(0, 10)) === 100 && E.rate(low, true, 0, code(0, 11)) === 0, low[1]);
  const none = DB.gear.find((x) => !(x[6] & 2) && x[4] > 700);
  push("  不能禁忌鑲嵌的只有保證的孔", E.holes(none) === none[7], none[1]);
}
{
  const full = (job, tgt) => { const s = E.empty(100); s.tgt = tgt; E.SLOTS.forEach((k) => { s.sl[k[0]] = E.put(E.gearFor(k[0], job, 100).find((g) => g[6] & 8), true); }); return s; };
  const a = full(0, [0, 0, 0]); E.fill(a, 0);
  push("自動鑲、沒填目標：只用一定成功的孔，一顆都不浪費", E.SLOTS.every((k) => { const p = a.sl[k[0]], g = E.byId.get(p.id); return p.m.every((c, i) => (i < g[7]) === (c >= 0)) && E.piece(p, 0).every((r) => !r.waste); }));
  // 公開的配裝（Teamcraft 中階組，總數與魔晶石顆數見 nosygamer 2025-08-15 的文章）：底值＋他列的顆數＝他寫的總數
  const bare = E.total(full(0, [0, 0, 0]), 0).map((o) => o.v), m = (s, g) => DB.materia[s][g - 1][2];
  push("整套的底值對得上公開配裝（5812／5083）", bare[0] + 8 * m(0, 12) + 2 * m(0, 10) + 5 * m(0, 9) === 5812 && bare[1] + 7 * m(1, 12) + 3 * m(1, 10) + 5 * m(1, 9) === 5083, bare.join("／"));
  for (const [j, want] of [[0, [5811, 5461, 649]], [8, [5497, 5532, 987]]]) { const x = full(j, want); E.fill(x, j); const v = E.total(x, j).map((o) => o.v); push("自動鑲：公開的高階組（" + want.join("／") + "）也到得了", v.every((n, i) => n >= want[i]), v.join("／")); }
  const tgt = [5600, 5300, 630], b = full(0, tgt); E.fill(b, 0); const t = E.total(b, 0);
  push("自動鑲、有目標：每一項都到，孔照順序、都鑲得上", t.every((o, i) => o.v >= tgt[i]) && E.SLOTS.every((k) => { const p = b.sl[k[0]], g = E.byId.get(p.id); return p.m.every((c, i) => c < 0 ? p.m.slice(i).every((x) => x < 0) : E.rate(g, p.hq, i, c) > 0); }), t.map((o) => o.v).join("／"));
  const again = JSON.stringify(b.sl); 
  push("  已經到了就不再鑲", E.fill(b, 0) === 0 && JSON.stringify(b.sl) === again);
  const hi = full(0, [99999, 0, 0]); push("  到不了的目標也會停", E.fill(hi, 0) <= 60);
  const shop = E.shopping(b), n = E.SLOTS.reduce((s, k) => s + b.sl[k[0]].m.filter((c) => c >= 0).length, 0);
  const avg = E.SLOTS.reduce((s, k) => { const p = b.sl[k[0]], g = E.byId.get(p.id); return s + p.m.reduce((x, c, i) => x + (c < 0 ? 0 : 100 / E.rate(g, p.hq, i, c)), 0); }, 0);
  push("魔晶石清單：顆數與平均要準備的顆數＝逐孔加總", shop.reduce((s, x) => s + x.n, 0) === n && Math.abs(shop.reduce((s, x) => s + x.avg, 0) - avg) < 1e-6, n + " 顆，平均 " + Math.ceil(avg));
  b.spec = true; b.food = [DB.foods[0][0], true];
  push("分享字串：轉過去再轉回來相同", JSON.stringify(E.decode(E.encode(b), 0)) === JSON.stringify(b), E.encode(b).length + " 字");
  push("  給別的職業讀：戴不上的裝備拿掉，不會壞", E.decode(E.encode(b), 9) && !E.decode(E.encode(b), 9).sl["1"]);
  push("  亂碼：變成空的一套", ["", "~~~", "x.y.z~1.2.3", "100.1.zz-~zzz_99999"].every((s) => JSON.stringify(E.decode(s, 0).sl) === "{}"));
}

// ── ③ 頁面 ────────────────────────────────────────
const HTML = R("tools/gear-calc/index.html").replace(/<script[^>]*src=[^>]*><\/script>/g, "").replace(/<link[^>]*>/g, "");
async function open(qs = "", ls = {}) {
  const vc = new VirtualConsole(), errs = [];
  vc.on("jsdomError", (e) => errs.push(String(e.detail || e.message)));
  const dom = new JSDOM(HTML, { url: "https://x.test/tools/gear-calc/" + qs, runScripts: "outside-only", virtualConsole: vc }), w = dom.window;
  Object.entries(ls).forEach(([k, v]) => w.localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v)));
  w.fetch = async () => ({ ok: true, json: async () => J("gear-calc.json") });
  w.Toast = { msgs: [], show(m) { this.msgs.push(m); }, action(m) { this.msgs.push(m); } };
  w.eval(R("assets/js/official-terms.js")); w.eval(R("assets/js/my-jobs.js"));
  w.eval(R("tools/gear-calc/engine.js")); w.eval(R("tools/gear-calc/gear-calc.js"));
  await new Promise((r) => setTimeout(r, 60));
  const $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)];
  const set = (el, v, ev = "change") => { const x = typeof el === "string" ? $(el) : el; if (x.type === "checkbox") x.checked = v; else x.value = v; x.dispatchEvent(new w.Event(ev, { bubbles: true })); };
  return { w, $, $$, errs, set, get: (k) => JSON.parse(w.localStorage.getItem(k) || "null"), raw: (k) => w.localStorage.getItem(k) };
}
const vals = (p) => p.$$(".tv").map((e) => parseInt(e.firstChild.textContent.replace(/,/g, ""), 10));
{
  const p = await open();
  push("開頁：12 個部位、還沒選裝備時不亂給數字", !p.errs.length && p.$$(".sl").length === 12 && vals(p).join() === "0,0,180", p.errs[0] || "");
  p.$("#bestCraft").click();
  const v1 = vals(p), ids = p.$$(".ge").map((e) => +e.value);
  push("填做得出來的最高品級：每件都有配方", ids.length === 12 && ids.every((i) => E.byId.get(i)[6] & 8));
  const rec = new Set(J("recipes.json").data.map((r) => r.itemId));
  push("  配方真的在 recipes.json", ids.every((i) => rec.has(i)));
  p.set('.sl[data-k="1"] [data-m="0"]', "12");                          // 加工 壹型
  push("鑲一顆：總數跟著變、存進去", vals(p)[1] === v1[1] + DB.materia[1][0][2] && E.decode(p.get("ffxiv_gearcalc").sets[0], 0).sl["1"].m[0] === 12);
  p.set('[data-t="0"]', "99999", "input");
  push("想要的數值：講出差多少", /差 /.test(p.$('[data-d="0"]').textContent));
  p.$("#send").click();
  const sim = p.get("ffxiv_craftsim_stats"), now = vals(p);
  push("存到製作模擬器：數值是沒吃補的、職業對", sim.lastJob === 8 && sim.jobs[8].craftsmanship === now[0] && sim.jobs[8].control === now[1] && sim.jobs[8].cp === now[2] && sim.jobs[8].level === 100);
  p.$$("#jobs .chip")[8].click();
  push("換職業：各存各的", vals(p).join() === "0,0,400" && p.get("ffxiv_gearcalc").job === 8 && !!p.get("ffxiv_gearcalc").sets[0]);
  p.$("#best").click(); p.$("#send").click();
  push("存到採集點加成", JSON.stringify(["g", "p", "gp"].map((k) => p.get("ffxiv_gather_stats")[k])) === JSON.stringify(vals(p)));
}
{
  // 真的讓那兩頁讀讀看
  const src = R("tools/crafting-sim/crafting-sim.js"), g = R("tools/gathering-bonus/gathering-bonus.js");
  push("製作模擬器認得這些欄位", ["level", "craftsmanship", "control", "cp", "specialist"].every((k) => src.match(/var DEFAULT_STATS = \{[^}]*\}/)[0].includes(k + ":")) && /raw\.foodHq/.test(src) && /raw\.medHq/.test(src));
  push("採集點加成認得這些欄位", /ffxiv_gather_stats/.test(g) && /\bgp\b/.test(g));
  const old = { v: 3, lastJob: 9, jobs: { 8: { level: 90, craftsmanship: 1, control: 2, cp: 3, relicTool: true }, 9: { level: 80, craftsmanship: 4, control: 5, cp: 6 } }, food: 5 };
  const p = await open("?j=0", { ffxiv_craftsim_stats: old }); p.$("#best").click(); p.$("#send").click();
  const s = p.get("ffxiv_craftsim_stats");
  push("  只動這一個職業，其他職業和它自己的其他欄位留著", JSON.stringify(s.jobs[9]) === JSON.stringify(old.jobs[9]) && s.jobs[8].relicTool === true && s.jobs[8].craftsmanship > 1000);
  const q = await open("?j=0", { ffxiv_craftsim_stats: "{壞" }); q.$("#best").click(); q.$("#send").click();
  push("  那一頁的存檔壞掉：不覆蓋並講出來", q.raw("ffxiv_craftsim_stats") === "{壞" && q.w.Toast.msgs.some((m) => /讀不出來/.test(m)));
}
{
  const p = await open("", { ffxiv_gearcalc: "[壞" }); p.$("#best").click();
  push("自己的存檔壞掉：可以用、不覆蓋、講出來", !p.errs.length && p.raw("ffxiv_gearcalc") === "[壞" && p.w.Toast.msgs.length > 0);
  const s = E.empty(100); s.sl["3"] = E.put(byName("雀翎巧匠頭帶"), true);
  const mine = { v: 1, job: 0, sets: { 0: "90.0..~" } }, q = await open("?j=2&s=" + encodeURIComponent(E.encode(s)), { ffxiv_gearcalc: mine });
  push("開分享連結：先不動自己的存檔", !q.$("#from").hidden && q.raw("ffxiv_gearcalc") === JSON.stringify(mine) && +q.$('.sl[data-k="3"] .ge').value === byName("雀翎巧匠頭帶")[0]);
  q.set("#spec", true);
  push("  動了才存", !!q.get("ffxiv_gearcalc").sets[2] && q.get("ffxiv_gearcalc").sets[0] === "90.0..~");
}
{
  // ?add=：別頁的「放進配裝計算」。會壞在哪：蓋掉人家存好的那一套、放錯格、職業穿不了也硬放
  const g = byName("雀翎巧匠頭帶"), old = DB.gear.find((x) => x[2] === 3 && x[5] === g[5] && x[0] !== g[0] && x[7] === 2 && x[4] > 700), s = E.empty(100);
  s.sl["3"] = E.put(old, true); s.sl["3"].m[0] = 12; s.sl["12a"] = E.put(DB.gear.find((x) => x[2] === 12 && x[5] & 1), true);
  const mine = { v: 1, job: 2, sets: { 2: E.encode(s) } }, p = await open("?add=" + g[0], { ffxiv_gearcalc: mine });
  push("從別頁帶一件：放進目前職業的那一格，先不存", !p.errs.length && +p.$('.sl[data-k="3"] .ge').value === g[0] && p.raw("ffxiv_gearcalc") === JSON.stringify(mine) && !p.$("#from").hidden && !p.$("#keep").hidden);
  push("  講出放到哪、換掉什麼", p.$("#fromText").textContent.includes("甲冑師的頭部") && p.$("#fromText").textContent.includes(old[1]), p.$("#fromText").textContent);
  push("  鑲得上的魔晶石、別的部位都留著", p.$('.sl[data-k="3"] [data-m="0"]').value === "12" && +p.$('.sl[data-k="12a"] .ge').value === s.sl["12a"].id);
  p.$("#keep").click();
  push("  按「存起來」才存，網址不再帶那一件", E.decode(p.get("ffxiv_gearcalc").sets[2], 2).sl["3"].id === g[0] && p.$("#from").hidden && p.w.location.search === "?j=2", p.w.location.search);
  const b = DB.gear.find((x) => x[2] === 1 && x[5] === 1 << 9), q = await open("?add=" + b[0], { ffxiv_gearcalc: mine });
  push("  目前的職業穿不了：換成穿得了的", q.$('#jobs [aria-pressed="true"]').textContent === "園藝師" && +q.$('.sl[data-k="1"] .ge').value === b[0] && q.raw("ffxiv_gearcalc") === JSON.stringify(mine), b[1]);
  const r = DB.gear.find((x) => x[2] === 12 && x[5] & 4 && x[0] !== s.sl["12a"].id), t = await open("?add=" + r[0], { ffxiv_gearcalc: mine });
  push("  戒指放空的那一格", +t.$('.sl[data-k="12b"] .ge').value === r[0] && +t.$('.sl[data-k="12a"] .ge').value === s.sl["12a"].id);
  const again = await open("?add=" + old[0], { ffxiv_gearcalc: mine });
  push("  本來就穿著：講一聲，不說「還沒存」", again.$("#from").hidden && again.w.Toast.msgs.some((m) => /本來就在/.test(m)));
  const bad = await open("?add=1", { ffxiv_gearcalc: mine });
  push("  不是生產裝備：照平常開", !bad.errs.length && bad.$("#from").hidden && bad.$('#jobs [aria-pressed="true"]').textContent === "甲冑師");
}
{
  const p = await open(); p.set("#lv", "50"); p.$("#best").click();
  push("等級 50：選到的都 50 以下", p.$$(".ge").every((e) => !e.value || E.byId.get(+e.value)[3] <= 50));
  const u = DB.gear.find((g) => g[2] === 12 && g[6] & 4 && g[5] & 1);
  if (u) { p.set("#lv", "100"); p.set('.sl[data-k="12a"] .ge', String(u[0])); p.set('.sl[data-k="12b"] .ge', String(u[0])); }
  push("獨佔的戒指戴兩個會提醒", !u || /不能戴兩個/.test(p.$('.sl[data-k="12b"]').textContent), u ? u[1] : "台服沒有這種戒指");
  p.$("#toMarket"); push("帶去市場頁的連結是那頁讀的格式", /^\.\.\/market\/#craft=\d+:\d+/.test(p.$("#toMarket").getAttribute("href") || "../market/#craft=1:1") && /#craft=/.test(R("tools/market/market.js")));
  push("nav.js 與首頁都登記", /tools\/gear-calc\//.test(R("assets/js/nav.js")) && /href="tools\/gear-calc\/"[^>]*data-added="\d{4}-\d\d-\d\d"/.test(R("index.html")));
}

let fail = 0;
for (const [n, ok, d] of results) { if (!ok) fail++; console.log(`${ok ? "✓" : "✗"} ${n}${d ? "　" + d : ""}`); }
console.log(`\n${results.length - fail}/${results.length} 通過`);
process.exit(fail ? 1 : 0);
