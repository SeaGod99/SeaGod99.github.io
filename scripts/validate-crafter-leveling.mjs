// 製作職練級路線回歸 — 改完 tools/crafter-leveling/、data/crafter-leveling.json 或 build-crafter-leveling.mjs 必跑。
//
// 最重要的三件：
// ① 交收藏品給多少經驗：拿 wiki 抄下來的六件（和資料來源無關的另一份）逐值對。
// ② 照畫面列的路線一件一件交，真的剛好到得了目標；少交一件就到不了。
// ③ 材料＝配方 × 件數（一次做出好幾個的要進位），items／recipes／craft-leves 重建後漏跑建置會紅。
//
// 執行（repo 根目錄）：node scripts/validate-crafter-leveling.mjs

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM, VirtualConsole } from "./lib/jsdom.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const R = (f) => readFileSync(join(ROOT, f), "utf8"), J = (f) => JSON.parse(R("data/" + f));
let bad = 0, n = 0;
const push = (t, ok, d = "") => { n++; if (!ok) bad++; console.log((ok ? "✓ " : "✗ ") + t + (d ? "　" + d : "")); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const DB = J("crafter-leveling.json"), LV = J("craft-leves.json"), VEND = J("vendor-prices.json").data, need = LV.expToNext;
const items = new Map(J("items.json").data.map((x) => [x.id, x])), recipes = new Map(J("recipes.json").data.map((r) => [r.id, r]));
const row = (t) => Object.fromEntries(DB.columns.map((k, i) => [k, t[i]])), T = DB.turnIn.map(row);

// ── ① 資料 ────────────────────────────────────────
push("八個職業，重建各 4 件、收藏品各 27 件", DB.jobs.length === 8 && DB.jobs.every((_, j) => T.filter((t) => t.job === j && !t.kind).length === 4 && T.filter((t) => t.job === j && t.kind).length === 27), DB.count + " 件");
push("  名稱＝items.json", Object.entries(DB.names).every(([id, v]) => items.get(+id)?.name === v), Object.keys(DB.names).length + " 種");
push("  配方是那個職業的、等級就是可以開始交的等級", T.every((t) => { const r = recipes.get(t.recipeId); return r && r.itemId === t.itemId && r.jobId === t.job + 8 && r.level === t.lv; }));
{
  // consolegameswiki「Collectable Appraiser」木工師 91～100 級那一節（2026-12-31 抄下來的）：收藏價值三段、經驗三段
  const wiki = [[91, 451, 615, 779, 1953237, 2144463, 2335689], [93, 495, 675, 855, 2275416, 2498184, 2720952], [95, 539, 735, 931, 2611609, 2867291, 3122973], [97, 583, 795, 1007, 2996851, 3290249, 3583647], [99, 627, 855, 1083, 3401827, 3734873, 4067919]];
  const wrong = wiki.filter((w) => { const t = T.find((x) => x.job === 0 && x.kind && x.lv === w[0]); return !t || [t.rateLow, t.rateMid, t.rateHigh, t.expLow, t.expMid, t.expHigh].join() !== w.slice(1).join(); });
  push("  收藏品的門檻和經驗跟 wiki 逐值相同", !wrong.length, wrong.map((w) => "Lv" + w[0]).join("、") || wiki.length + " 件 × 6 個數字");
  const h = T.filter((t) => t.job === 0 && !t.kind).map((t) => [t.lv, t.to, t.expLow, t.expMid, t.expHigh].join("/"));
  push("  重建四件的等級範圍和經驗", h.join(" ") === "20/39/26696/47420/67771 40/59/90527/177985/359521 60/69/366198/372874/464875 70/79/496578/528280/755426");
}
push("  三段都是越高給越多", T.every((t) => t.rateLow < t.rateMid && t.rateMid < t.rateHigh && t.expLow < t.expMid && t.expMid < t.expHigh));
push("  收藏品最多用到高 9 級（再高會變成只給 1,000）、重建接到下一件為止", T.every((t) => (t.kind ? t.to === Math.min(99, t.lv + 9) : t.to < 80)));
push("  每一級都有收藏品可以交", DB.jobs.every((_, j) => Array.from({ length: 50 }, (_, i) => i + 50).every((lv) => T.some((t) => t.kind && t.job === j && t.lv <= lv && lv <= t.to))));
{
  const wants = [...T.map((t) => t.recipeId), ...LV.data.flatMap((l) => l.turnIn.map((t) => t.recipeId))], wrong = [...new Set(wants)].filter((id) => {
    const r = recipes.get(id), m = DB.mats[r?.itemId]; return !m || m[0] !== (r.yield || 1) && !wants.some((k) => k !== id && recipes.get(k)?.itemId === r.itemId);
  });
  push("材料：每一件要交的都查得到配方", !wrong.length, new Set(wants).size + " 個配方");
  const same = T.filter((t) => { const r = recipes.get(t.recipeId); return JSON.stringify(DB.mats[t.itemId]) !== JSON.stringify([r.yield || 1, ...r.ingredients.flatMap((g) => [g.itemId, g.qty])]); });
  push("  和 recipes.json 逐項相同（漏跑建置會紅）", !same.length, same.slice(0, 3).map((t) => DB.names[t.itemId]).join("、"));
}
{
  // 軍需品：gc-supply.json 是另一支腳本、另一個來源（Teamcraft）做的。同一件會出現在好幾級，那邊只留一個，所以比「哪個職業交什麼」
  const gc = new Map(J("gc-supply.json").data.jobs.map((j) => [j.jobId, new Set(j.items.map((x) => x.id))])), wrong = [];
  for (let lv = 1; lv < 100; lv++) DB.jobs.forEach((name, j) => { const a = DB.supply[lv][j + 1]; for (let i = 0; i < a.length; i += 2) if (!gc.get(j + 8).has(a[i])) wrong.push(name + "/" + DB.names[a[i]]); });
  push("軍需品：每個職業要的東西跟貨幣頁那份同一職業（客戶端那張表的職業順序不照編號）", !wrong.length, wrong.slice(0, 3).join("、"));
  push("  經驗逐級遞增、50 級以前剛好約一級", DB.supply.slice(2).every((s, i) => s[0] > DB.supply[i + 1][0]) && [20, 30, 40].every((lv) => DB.supply[lv][0] === need[lv]));
}
{
  const npcs = J("npcs.json").data, quests = new Map(J("quests/_index.json").data.map((q) => [q[0], q])), spots = [DB.npc.hwd, DB.npc.check, ...DB.npc.col];
  push("交納的人、解鎖任務都查得到", spots.every((s) => npcs.some((x) => x.name === s[0] && x.coords?.mapId === s[1] && x.coords.x === s[3])) && Object.values(DB.unlock).every((u) => quests.get(u[0])?.[1] === u[1] && quests.get(u[0])[2] === u[2]), spots[0][0] + "、" + spots[1][0]);
  const mk = new Set(J("items-market.json").data.map((x) => x[0])), cr = new Set(J("craft-recipes.json").data.map((r) => r[0]));
  push("  「算成本」「試做」連過去都認得", T.every((t) => mk.has(t.itemId) && cr.has(t.recipeId)));
}

// ── ② 算法 ────────────────────────────────────────
globalThis.window ??= {}; new Function("window", R("tools/crafter-leveling/plan.js"))(globalThis.window);
const P = globalThis.window.CrafterPlan, USE = { h: true, c: true, l: "need" };
/** 另外寫的一份：照列出來的一次一次交，回傳最後幾級 */
const run = (segs, lv, xp, drop = 0) => { const seq = segs.flatMap((s) => Array(s.n).fill(s.o)); seq.length -= drop; for (const o of seq) { xp += o.exp; while (lv < 100 && xp >= need[lv]) xp -= need[lv++]; } return lv; };
{
  const miss = [], extra = [], late = [], over = []; let routes = 0;
  for (let j = 0; j < 8; j++) for (const [lv, to, xp] of [[1, 100, 0], [20, 80, 9000], [57, 63, 400000], [99, 100, 0]]) for (const by of ["few", "item"]) for (const tier of [0, 2]) for (const use of [USE, { h: false, c: true, l: "need" }, { h: true, c: true, l: "any" }]) {
    const r = P.plan(DB, need, P.optionsOf(DB, LV, j, tier), { lv, xp, to, use, by, allow: 100 }), tag = DB.jobs[j] + lv + "→" + to; routes++;
    if (r.stuck || run(r.segs, lv, xp) < to) miss.push(tag); if (run(r.segs, lv, xp, 1) >= to) extra.push(tag);
    let at = lv; for (const s of r.segs) { if (s.from !== at || s.o.lv > s.from) late.push(tag); at = s.to; }
    if (use.l === "any" && lv >= 20 && P.totals(DB, r.segs).allow > 100) over.push(tag);
  }
  push("照路線一件一件交，真的到得了目標", !miss.length, miss.slice(0, 3).join("、") || routes + " 條路線");
  push("  少交最後一件就到不了", !extra.length, extra.slice(0, 3).join("、"));
  push("  段落首尾相接，每一段開始時等級都夠", !late.length, late.slice(0, 3).join("、"));
  push("  理符用掉的配額不超過填的上限", !over.length, over.slice(0, 3).join("、"));
}
{
  const opts = P.optionsOf(DB, LV, 0, 2), wrong = [], leve = [];
  for (let lv = 1; lv < 100; lv++) {
    const best = Math.max(...T.filter((t) => t.job === 0 && t.lv <= lv && lv <= t.to).map((t) => t.expHigh)), got = P.rank(DB, P.open(opts, lv, USE), "item")[0];
    if (lv >= 20 ? got.k === "l" || got.exp !== best : got.k !== "l") wrong.push(lv);
    if (P.open(opts, lv, { h: true, c: true, l: "any" }).some((o) => o.k === "l" && lv >= 90 && o.lv < 90)) leve.push(lv);
  }
  push("「做最少件」每一級挑的就是每件經驗最高的那一種；20 級以前接理符", !wrong.length, wrong.join("、"));
  push("  90 級以後不叫人接 90 級以前的理符（只給 1,000）", !leve.length);
  const more = DB.jobs.map((_, j) => { const o = P.optionsOf(DB, LV, j, 2), a = P.plan(DB, need, o, { lv: 1, to: 100, use: USE, by: "item" }), b = P.plan(DB, need, o, { lv: 1, to: 100, use: USE, by: "few" }); return [a.segs.length, b.segs.length, P.totals(DB, b.segs).made / P.totals(DB, a.segs).made]; });
  push("「少換幾種配方」真的少很多種，而且多做不到一成", more.every((m) => m[1] <= m[0] * 0.6 && m[2] < 1.1), more.map((m) => m[0] + "→" + m[1]).join("、"));
  const q = { lv: 20, to: 30, by: "item", use: { h: false, c: true, l: "no" } };
  push("  什麼都不交：說卡在幾級，不是無限迴圈", P.plan(DB, need, opts, q).stuck === 20 && P.plan(DB, need, opts, { ...q, lv: 45, to: 60, use: { h: true, c: false, l: "no" } }).stuck === 0);
  push("  配額 0 但沒別的可以交：還是會接理符", !P.plan(DB, need, opts, { lv: 1, to: 20, by: "item", use: { ...USE, l: "any" }, allow: 0 }).stuck);
}
{
  const o = P.optionsOf(DB, LV, 7, 2).find((x) => x.k === "l" && DB.mats[x.items[0][0]][0] > 1), m = DB.mats[o.items[0][0]], times = Math.ceil(7 / m[0]);
  push("材料：一次做出好幾個的照次數進位", JSON.stringify(P.materials(DB, [[o.items[0][0], 7]])) === JSON.stringify(Array.from({ length: (m.length - 1) / 2 }, (_, i) => [m[1 + i * 2], m[2 + i * 2] * times])), DB.names[o.items[0][0]] + " 一次 " + m[0] + " 個，做 7 個要 " + times + " 次");
  const L = [[5, 30], [3, 10], [9, 20]].map(([q, p]) => ({ quantity: q, pricePerUnit: p }));
  // 對照：把每一個單位攤開、排序、取前 n 個
  const flat = L.flatMap((l) => Array(l.quantity).fill(l.pricePerUnit)).sort((a, b) => a - b), brute = (k, v) => flat.concat(v ? Array(k).fill(v) : []).sort((a, b) => a - b).slice(0, k).reduce((a, b) => a + b, 0);
  push("  買 n 個：從便宜的掛單買起，貴過 NPC 就改跟 NPC 買", [1, 3, 4, 12, 17].every((k) => P.buy({ listings: L }, 0, k).g === brute(k)) && [1, 4, 15, 40].every((k) => P.buy({ listings: L }, 25, k).g === brute(k, 25)));
  const e = P.buy({ listings: L }, 0, 20); push("  掛單不夠：用最貴那筆估並標出來；沒人賣就說沒人賣", e.est === 3 && e.g === brute(17) + 90 && P.buy(null, 0, 5).none && P.buy(null, 7, 5).g === 35);
}
{
  // 「材料錢最少」：假價格下，每一級挑的都是每點經驗最便宜的
  const opts = P.optionsOf(DB, LV, 0, 2), price = (id) => (id * 7919) % 500 + 1, wrong = [], per = (o) => (o.items.reduce((s, [id, c]) => { const m = DB.mats[id]; for (let i = 1; i < m.length; i += 2) s += price(m[i]) * m[i + 1] * c / m[0]; return s; }, 0) - o.gil) / o.exp;
  for (let lv = 1; lv < 100; lv += 3) { const l = P.open(opts, lv, { h: true, c: true, l: "any" }), got = P.rank(DB, l, "gil", price)[0]; if (Math.abs(per(got) - Math.min(...l.map(per))) > 1e-9) wrong.push(lv); }
  push("「材料錢最少」每一級挑的是每點經驗最便宜的（理符要扣掉它給的金幣）", !wrong.length, wrong.join("、"));
}

// ── ③ 頁面 ────────────────────────────────────────
const HTML = R("tools/crafter-leveling/index.html");
async function visit(qs = "", ls = {}, market = true) {
  const errs = [], vc = new VirtualConsole(), asked = []; vc.on("jsdomError", (e) => { if (!/Not implemented/.test(String(e.message))) errs.push(String(e.detail?.stack || e.message)); });
  const dom = new JSDOM(HTML.replace(/<link[^>]*>/g, "").replace(/<script[\s\S]*?<\/script>/g, ""), { url: "https://x.test/tools/crafter-leveling/" + qs, runScripts: "outside-only", virtualConsole: vc }), w = dom.window;
  Object.entries(ls).forEach(([k, v]) => w.localStorage.setItem(k, JSON.stringify(v)));
  w.fetch = async (u) => {
    u = String(u); if (!/universalis/.test(u)) return { ok: true, status: 200, json: async () => J(u.split("/data/")[1]) };
    asked.push(u); if (!market) throw new Error("offline");
    const ids = u.split("?")[0].split("/").pop().split(",").map(Number);
    if (/aggregated/.test(u)) return { ok: true, status: 200, json: async () => ({ results: ids.map((id) => ({ itemId: id, nq: { minListing: { dc: { price: 10, worldId: 1 } } }, hq: {} })) }) };
    const rec = (id) => ({ itemID: id, listings: [{ pricePerUnit: 10, quantity: 100000, worldName: "x" }], lastUploadTime: Date.now() });
    return { ok: true, status: 200, json: async () => (ids.length > 1 ? { items: Object.fromEntries(ids.map((id) => [id, rec(id)])) } : rec(ids[0])) };
  };
  w.setTimeout = ((f) => (fn, ms, ...a) => f.call(w, fn, Math.min(ms || 0, 5), ...a))(w.setTimeout);
  w.Toast = { show() {} };
  for (const f of ["assets/js/official-terms.js", "assets/js/my-jobs.js", "assets/js/universalis.js", "tools/crafter-leveling/plan.js", "tools/crafter-leveling/crafter-leveling.js"]) w.eval(R(f));
  await sleep(150);
  const $ = (id) => w.document.getElementById(id), set = async (id, v) => { $(id).value = v; $(id).dispatchEvent(new w.Event($(id).tagName === "SELECT" ? "change" : "input")); await sleep(80); };
  return { w, $, set, errs, asked, text: (id) => $(id).textContent.replace(/\s+/g, " ") };
}
const nums = (s) => (s.match(/[\d,]+/g) || []).map((x) => +x.replace(/,/g, ""));
{
  const p = await visit("?job=WVR&lv=20&to=80"), rows = [...p.w.document.querySelectorAll("#segs li")], want = P.plan(DB, need, P.optionsOf(DB, LV, 5, 2), { lv: 20, to: 80, use: USE, by: "few" }), t = P.totals(DB, want.segs);
  push("頁面：網址的職業、等級、目標有吃進去", /裁縫師 Lv20 → Lv80/.test(p.text("route")) && rows.length === want.segs.length, rows.length + " 段");
  push("  每一段的件數、收藏價值、交給誰", rows.every((r, i) => { const s = want.segs[i]; return r.textContent.includes(DB.names[s.o.id] + "×" + s.n) && r.textContent.includes("收藏價值 " + s.o.rate + " 以上") && /波特金（蒼天街/.test(r.textContent); }), rows[0].querySelector(".nm").textContent);
  const cost = t.mats.reduce((s, [id, k]) => s + k * Math.min(10.5, VEND[id]?.p ?? 1e9), 0);
  push("  材料錢＝每一種材料 × 數量（含 5% 稅，NPC 比較便宜就算 NPC 的）", nums(p.$("route").querySelector(".sum").textContent).includes(Math.round(cost)), p.$("route").querySelector(".sum").textContent);
  push("  帶去市場頁的件數一樣", rows[0].querySelector(".acts a").getAttribute("href") === "../market/#craft=" + want.segs[0].o.id + ":" + want.segs[0].n && !!rows[0].querySelector('a[href="../crafting-sim/#r=' + want.segs[0].o.recipe + '"]'));
  push("  全部材料列出來，種數相同", p.$("mats").children.length === t.mats.length, t.mats.length + " 種");
  const s20 = DB.supply[20]; push("  每天的軍需品：經驗和要的東西", p.text("now").includes(s20[0].toLocaleString("en-US") + " 經驗，是這一級的 100%") && p.text("now").includes(DB.names[s20[6][0]]), p.$("now").querySelector(".day").textContent.slice(0, 60));
  push("  查過的價錢不重複查", new Set(p.asked).size === p.asked.length && p.asked.length <= 3, p.asked.length + " 次");
  await p.set("lv", 100); push("  滿級", /已經滿級/.test(p.text("route")) && p.$("now").hidden);
  await p.set("lv", 60); await p.set("to", 55); push("  目標不比現在高：講明白", /目標等級要比 Lv60 高/.test(p.text("route")));
  await p.set("to", 90); p.$("useH").click(); p.$("useC").click(); await p.set("useL", "no"); push("  全部關掉：說沒有東西可以交", /Lv60 沒有東西可以交/.test(p.text("route")) && !p.$("segs"));
  p.$("useC").click(); await p.set("by", "gil"); await sleep(150); push("  選「材料錢最少」：查完價錢才排，而且排得出來", p.w.document.querySelectorAll("#segs li").length > 0 && /by=gil/.test(p.w.location.search) && /h=0/.test(p.w.location.search), p.w.location.search);
  push("  沒有 NaN、undefined，也沒有程式錯誤", !/NaN|undefined|Infinity|\[object/.test(p.text("route") + p.text("now") + p.text("where")) && !p.errs.length, p.errs[0] || "");
}
{
  const p = await visit("?job=CUL&lv=33", {}, false);
  push("查不到市價：路線照樣有，並說沒查到、可以再查", p.w.document.querySelectorAll("#segs li").length > 2 && /市價沒查到/.test(p.text("route")) && !!p.$("retry") && !/查價中/.test(p.text("route")));
  await p.set("by", "gil"); await sleep(120); push("  這時選「材料錢最少」也不會卡在查價中", p.w.document.querySelectorAll("#segs li").length > 2);
  const q = await visit("", { ffxiv_job_quests: { lv: { ARM: 63 }, rec: ["ARM"] } });
  push("記錄過的職業和等級自動帶入；在這頁改等級不會動到記錄", /甲冑師 Lv63 → Lv80/.test(q.text("route")) && (await q.set("lv", 70), JSON.parse(q.w.localStorage.getItem("ffxiv_job_quests")).lv.ARM === 63));
}
{
  const body = HTML.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<!--[\s\S]*?-->/g, "");
  push("說明有講沒算進去的：製作本身的經驗", /做東西本身也會給經驗/.test(body) && /沒有算進去/.test(body));
  const nav = R("assets/js/nav.js"); push("導覽列和首頁都登記了", /tools\/crafter-leveling\//.test(nav) && /href="tools\/crafter-leveling\/"/.test(R("index.html")));
}
console.log(`\n${n - bad}/${n} 通過`); process.exitCode = bad ? 1 : 0;
