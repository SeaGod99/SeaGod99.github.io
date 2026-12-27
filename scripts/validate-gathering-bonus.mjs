// 採集點加成回歸 — 改完 tools/gathering-bonus/、data/gathering-bonus.json 或 build-gathering-bonus.mjs 必跑。
//
// 最重要的兩件：
// ① 客戶端 GatheringPoint 的欄名錯位（知識庫 §4.121），接錯欄時每個採集點照樣有「加成」，畫面看不出來——拿獨立來源的值釘住。
// ② 「再加多少會多過幾個」要等於逐個採集點數出來的結果。
//
// 需要 jsdom：npm i jsdom --no-save
// 執行（repo 根目錄）：node scripts/validate-gathering-bonus.mjs

import { JSDOM, VirtualConsole } from "./lib/jsdom.mjs";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const R = (f) => readFileSync(join(ROOT, f), "utf8");
const J = (f) => JSON.parse(R("data/" + f));
const results = [];
const push = (n, ok, d = "") => results.push([n, ok, d]);
const DB = J("gathering-bonus.json"), node = new Map(DB.nodes.map((n) => [n[0], n]));

// ── ① 資料 ────────────────────────────────────────
{
  const G = new Map(J("gathering.json").data.map((n) => [n.id, n])), items = new Map(J("items.json").data.map((x) => [x.id, x.name])), maps = new Map(J("maps.json").data.map((m) => [m.id, m.name]));
  push("採集點、等級、地圖與 gathering.json 相同（漏跑會紅）", DB.nodes.every((n) => G.has(n[0]) && G.get(n[0]).level === n[2] && G.get(n[0]).coords.mapId === n[4] && maps.get(n[4]) === DB.maps[n[4]]) && DB.patch === J("_meta.json").gamePatch, DB.nodes.length + " 個");
  push("  物品名與 items.json 相同", Object.entries(DB.items).every(([i, n]) => items.get(+i) === n));
  // Garland Tools 的節點頁與 nodeBonusIndex（2026-12-26 抓）：節點 → 加成 id、加成 id → 條件與數值
  const N = { 979: "481,490,504", 594: "677,685,693", 11: "5,15", 397: "452" };
  const bad = Object.entries(N).filter(([i, v]) => node.get(+i)[8].slice().sort((a, b) => a - b).filter((x) => x > 4).join() !== v);
  push("加成接在對的採集點上（獨立來源）", !bad.length, bad.map(([i, v]) => i + " 應該是 " + v + "，現在 " + node.get(+i)[8]).join("；"));
  const B = { 5: "p,42,boon,40", 6: "p,52,boon,40", 15: "g,34,yield,1", 16: "g,57,yield,1", 328: "p,451,boon,20", 330: "p,455,boon,20", 327: "p,444,boon,20" };
  push("  條件與數值相同（獨立來源）", Object.entries(B).every(([i, v]) => DB.bonus[i].slice(0, 4).join() === v));
  push("  額外獎勵的上限一定比起點高", Object.values(DB.bonus).filter((b) => b[4]).every((b) => b[0] === "p" && b[4] > b[1] && b[5] > b[3]));
  // 同一等級段裡門檻要一致地往上：Lv95 以上的獲得力門檻都比 Lv85 以下的高
  const g = (lo, hi) => DB.nodes.filter((n) => n[2] > lo && n[2] <= hi && !n[7]).flatMap((n) => n[8].map((i) => DB.bonus[i])).filter((b) => b[0] === "g").map((b) => b[1]);
  push("  等級越高門檻越高", [[50, 60], [60, 70], [70, 80], [80, 90], [90, 100]].every(([a, b], i, l) => !i || Math.min(...g(a, b)) > Math.max(...g(...l[i - 1])) * 0.99));
  push("  遺物工具的條件都查得到名稱", Object.values(DB.bonus).filter((b) => b[0] === "item").every((b) => DB.items[b[1]]));
}

// ── ② 頁面 ────────────────────────────────────────
const HTML = R("tools/gathering-bonus/index.html").replace(/<script[^>]*src=[^>]*><\/script>/g, "").replace(/<link[^>]*>/g, "");
async function open(qs = "", ls = {}) {
  const vc = new VirtualConsole(), errs = [];
  vc.on("jsdomError", (e) => errs.push(String(e.detail || e.message)));
  const dom = new JSDOM(HTML, { url: "https://x.test/tools/gathering-bonus/" + qs, runScripts: "outside-only", virtualConsole: vc }), w = dom.window;
  Object.entries(ls).forEach(([k, v]) => w.localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v)));
  w.fetch = async (u) => ({ ok: true, json: async () => J(u.split("/data/")[1]) });
  w.eval(R("assets/js/official-terms.js")); w.eval(R("assets/js/my-jobs.js"));
  w.eval(R("tools/gathering-bonus/gathering-bonus.js"));
  await new Promise((r) => setTimeout(r, 100));
  const $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)];
  const type = (el, v) => { $(el).value = v; $(el).dispatchEvent(new w.Event("input", { bubbles: true })); };
  return { w, $, $$, errs, type, saved: () => w.localStorage.getItem("ffxiv_gather_stats") };
}
const inTier = (hi) => DB.nodes.filter((n) => n[2] > hi - 10 && n[2] <= hi && n[8].length);
{
  const p = await open(), list = inTier(100);
  push("開頁：91–100、沒填數值不說差多少", !p.errs.length && p.$$(".n").length === list.length && !p.$(".st") && /—/.test(p.$("#sum").textContent), p.errs[0] || list.length + " 個");
  p.type("#in-g", "4300");
  const need = list.flatMap((n) => n[8].map((i) => DB.bonus[i])).filter((b) => b[0] === "g").map((b) => b[1]), next = Math.min(...need.filter((x) => x > 4300));
  const t = p.$("#sum .sm").textContent;
  push("總表：過了幾個、再加多少會多過幾個，等於逐個數", t.includes(need.filter((x) => x <= 4300).length + "／" + need.length) && t.includes("再加 " + (next - 4300) + " 會多過 " + need.filter((x) => x === next).length + " 個"), t);
  push("  存進去了", p.saved() === JSON.stringify({ g: 4300, p: 0, gp: 0 }));
  p.type("#in-g", String(Math.max(...need)));
  push("  剛好等於最高門檻＝全部都過了", /全部都過了/.test(p.$("#sum .sm").textContent));
  p.type("#in-g", "-5");
  push("  亂填當成沒填", JSON.parse(p.saved()).g === 0 && !p.$(".st"));
}
{
  const p = await open("?lv=80", { ffxiv_gather_stats: { g: 1, p: 1326, gp: 1 } });
  push("鑑別力過了起點、還沒到上限：講出離上限差多少", p.$$(".st.ok").some((e) => /離上限差/.test(e.textContent)) && p.$$(".st.no").length > 0);
  p.$('[data-v="1"]').click();
  push("只看園藝師", p.$$(".n").length === inTier(80).filter((n) => n[1] === 1).length && p.w.location.search.includes("j=1"));
  const nm = DB.items[node.get(979)[9][0]];
  p.type("#q", nm);
  push("搜物品：不受等級段限制（職業還是照選的）", p.$$(".n").length === DB.nodes.filter((n) => n[1] === 1 && n[9].some((i) => DB.items[i].includes(nm))).length);
  p.type("#q", "沒有這種東西");
  push("  找不到就說找不到，總表收起來", /找不到/.test(p.$("#out").textContent) && p.$("#sum").hidden);
}
{
  const none = DB.nodes.find((n) => !n[8].length && n[9].length), p = await open("?q=" + encodeURIComponent(DB.items[none[9][0]]));
  push("搜得到沒有加成的採集點，並講明沒有", /這些採集點沒有加成/.test(p.$("#out").textContent), DB.items[none[9][0]]);
  const q = await open("?lv=77&j=9&t=z", { ffxiv_gather_stats: "{壞掉" });
  push("存檔與網址壞掉：照常顯示", !q.errs.length && q.$$(".n").length === inTier(100).length);
}
{
  push("nav.js 與首頁都登記", /tools\/gathering-bonus\//.test(R("assets/js/nav.js")) && /href="tools\/gathering-bonus\/"[^>]*data-added="\d{4}-\d\d-\d\d"/.test(R("index.html")));
  push("連過去的頁認得這些參數", /\.get\('m'\)/.test(R("tools/zone/zone.js")) && /qp\.get\('item'\)/.test(R("tools/market/market.js")));
}

let fail = 0;
for (const [n, ok, d] of results) { if (!ok) fail++; console.log(`${ok ? "✓" : "✗"} ${n}${d ? "　" + d : ""}`); }
console.log(`\n${results.length - fail}/${results.length} 通過`);
process.exit(fail ? 1 : 0);
