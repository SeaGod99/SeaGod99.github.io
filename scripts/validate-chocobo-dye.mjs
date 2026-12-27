// 陸行鳥染色計算回歸 — 改完 tools/chocobo-dye/、data/chocobo-dye.json 或 build-chocobo-dye.mjs 必跑。
//
// 餵錯要等 6 小時才知道，所以每一個算出來的組合都重新走一遍：
// ① 照步驟一顆一顆加，過程中三色不可以超出 0–255；② 最後離得最近的顏色就是目標；③ 起始色出發 84 個目標全部算得出來。
//
// 需要 jsdom：npm i jsdom --no-save
// 執行（repo 根目錄）：node scripts/validate-chocobo-dye.mjs

import { JSDOM, VirtualConsole } from "./lib/jsdom.mjs";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const R = (f) => readFileSync(join(ROOT, f), "utf8");
const J = (f) => JSON.parse(R("data/" + f));
const results = [];
const push = (n, ok, d = "") => results.push([n, ok, d]);
const DB = J("chocobo-dye.json"), LS = "ffxiv_chocobo_dye", col = (id) => DB.colors.find((c) => c[0] === id).slice(2, 5), name = (id) => DB.colors.find((c) => c[0] === id)[1];
const near = (v) => DB.colors.map((c) => [Math.hypot(...[0, 1, 2].map((i) => c[i + 2] - v[i])), c[0]]).sort((a, b) => a[0] - b[0])[0][1];

// ── ① 資料 ────────────────────────────────────────
{
  const items = new Map(J("items.json").data.map((x) => [x.id, x])), dyes = J("dyes.json").data;
  push("果實名與 items.json 相同、版本相同（漏跑會紅）", DB.fruits.every((f) => items.get(f[0]).name === f[1]) && items.get(DB.lemon[0]).name === DB.lemon[1] && DB.patch === J("_meta.json").gamePatch);
  const hex = (c) => "#" + c.slice(2, 5).map((x) => x.toString(16).padStart(2, "0")).join("");
  const both = DB.colors.filter((c) => dyes.some((d) => d.short === c[1]));
  push("顏色與染劑庫的色碼相同", both.length > 80 && both.every((c) => dyes.find((d) => d.short === c[1]).color === hex(c)), both.length + " 色對得到");
  push("沒染過＝陸行鳥黃 219／180／87", name(DB.start) === "陸行鳥黃" && col(DB.start).join() === "219,180,87");
  push("六種果實兩兩相反", [0, 2, 4].every((i) => [2, 3, 4].every((k) => DB.fruits[i][k] === -DB.fruits[i + 1][k])));
  // 外部核對：consolegameswiki Chocobo Colors 的顆數（蘋果 梨 漿果 梅 醋栗 鳳梨），2026-12-26 抄下來的一部分
  const W = { 1: "0 0 0 16 13 5", 4: "7 11 20 0 0 0", 6: "19 23 32 0 0 0", 9: "21 18 29 0 0 0", 10: "21 16 25 0 0 0", 13: "6 1 9 0 0 0", 26: "11 7 8 0 0 0", 34: "0 0 0 10 9 5", 37: "2 1 0 0 0 5", 45: "0 5 5 0 0 0", 48: "14 18 24 0 0 0", 57: "0 0 6 11 3 0", 60: "0 0 2 14 8 0", 64: "12 19 31 0 0 0", 73: "11 16 31 0 0 0", 74: "19 23 36 0 0 0", 77: "0 0 13 4 1 0", 82: "0 0 0 19 20 7", 85: "14 13 25 0 0 0" };
  const at = [0, 2, 4, 1, 3, 5], hit = (step) => Object.entries(W).filter(([id, n]) => near([0, 1, 2].map((i) => col(DB.start)[i] + step * n.split(" ").reduce((s, x, k) => s + x * DB.fruits[at[k]][i + 2], 0))) === +id).length;
  push("每顆 ±5：公開的顆數每一組都落在該顏色，±4、±6 不行", DB.step === 5 && hit(5) === Object.keys(W).length && hit(4) < 9 && hit(6) < 11, `±5 ${hit(5)}／±4 ${hit(4)}／±6 ${hit(6)}（共 ${Object.keys(W).length}）`);
}

// ── ② 頁面 ────────────────────────────────────────
const HTML = R("tools/chocobo-dye/index.html").replace(/<script[^>]*src=[^>]*><\/script>/g, "").replace(/<link[^>]*>/g, "");
async function open(qs = "", ls = {}, market = async (s, ids) => ({ items: Object.fromEntries(ids.map((i) => [i, { nq: { minListing: { dc: { price: 10 } } } }])) })) {
  const vc = new VirtualConsole(), errs = [];
  vc.on("jsdomError", (e) => errs.push(String(e.detail || e.message)));
  const dom = new JSDOM(HTML, { url: "https://x.test/tools/chocobo-dye/" + qs, runScripts: "outside-only", virtualConsole: vc }), w = dom.window;
  Object.entries(ls).forEach(([k, v]) => w.localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v)));
  w.fetch = async () => ({ ok: true, json: async () => J("chocobo-dye.json") });
  w.eval(R("assets/js/universalis.js")); Object.assign(w.Universalis, { fetchAggregated: market });
  w.eval(R("tools/chocobo-dye/chocobo-dye.js"));
  await new Promise((r) => setTimeout(r, 60));
  const $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)];
  return { w, $, $$, errs, get: () => JSON.parse(w.localStorage.getItem(LS) || "null"), wait: () => new Promise((r) => setTimeout(r, 20)) };
}
{
  const p = await open(), E = p.w.ChocoboDye, bad = [], t0 = Date.now(); let max = 0, sw = 0;
  const walk = (from, to) => {
    const s = E.solve(from, to);
    if (!s) return "算不出來";
    const v = col(from).slice(), left = Object.fromEntries(s.use.map((u) => [u[0], u[1]]));
    for (const [f, n] of s.steps) for (let i = 0; i < n; i++) { left[f]--; for (let k = 0; k < 3; k++) { v[k] += DB.step * DB.fruits[f][k + 2]; if (v[k] < 0 || v[k] > 255) return "中途超出"; } }
    if (Object.values(left).some(Boolean)) return "步驟加起來不等於顆數";
    if (s.use.some((a) => s.use.some((b) => a !== b && (a[0] >> 1) === (b[0] >> 1)))) return "同時餵了相反的兩種";
    max = Math.max(max, s.total); sw = Math.max(sw, s.steps.length);
    return near(v) === to ? "" : "變成" + name(near(v));
  };
  for (const c of DB.colors) if (c[0] !== DB.start) { const r = walk(DB.start, c[0]); if (r) bad.push(c[1] + r); }
  push("從陸行鳥黃出發：84 色全部算得出來，照步驟餵不會超出、結果就是目標", !p.errs.length && !bad.length, bad.slice(0, 5).join("；") || `最多 ${max} 顆、換 ${sw} 段`);
  const bad2 = []; for (let i = 0; i < 160; i++) { const a = DB.colors[(i * 37) % 85][0], b = DB.colors[(i * 53 + 11) % 85][0]; if (a === b) continue; const r = walk(a, b); if (r) bad2.push(name(a) + "→" + name(b) + r); }
  push("從別的顏色出發（抽 160 組）", !bad2.length, bad2.slice(0, 4).join("；") || Date.now() - t0 + " ms");
  push("開頁：還沒選之前有說明", /選一個想要的顏色/.test(p.$("#res").textContent) && p.$$(".pc").length === 85);
  p.$('[data-to="73"]').click();
  const s = E.solve(DB.start, 73);
  push("選皇室藍：顆數、順序、網址、存檔", p.$$(".us li").length === s.use.length && p.$(".us + .sm").textContent.includes(s.total + " 顆") && p.$$(".st li").length === s.steps.length && p.w.location.search === "?to=73" && p.get().to === 73, s.use.map((u) => DB.fruits[u[0]][1] + u[1]).join("、"));
  p.$("#price").click(); await p.wait(); await p.wait();
  push("查價：顆數 × 單價", p.$("#res").textContent.includes("約 " + (s.total * 10).toLocaleString("en-US") + " G"));
  p.$$(".st input").forEach((_, i) => { const x = p.$$(".st input")[i]; x.checked = true; x.dispatchEvent(new p.w.Event("change", { bubbles: true })); });
  push("全部勾完：提醒等 6 小時", /6 小時/.test(p.$("#res .ok").textContent) && p.get().done.length === s.steps.length);
  const q = await open("", { [LS]: p.get() }); push("  重開還在", q.$$(".st input").every((x) => x.checked));
  const r = await open("?to=10", { [LS]: p.get() }); push("  開別的顏色的連結：勾選清掉", !r.$$(".st input").some((x) => x.checked) && r.$("#res h2").textContent === name(10));
  p.$("#from").value = "73"; p.$("#from").dispatchEvent(new p.w.Event("change", { bubbles: true }));
  push("現在就是那個顏色：不叫人再餵", /現在就是/.test(p.$("#res").textContent) && !p.$(".st"));
}
{
  const p = await open("?to=999&from=abc", { [LS]: "{壞" }); push("存檔與網址壞掉：照常顯示", !p.errs.length && p.$$(".pc").length === 85);
  const q = await open("?to=1", {}, async () => null); q.$("#price").click(); await q.wait(); await q.wait(); push("查價失敗要講出來", /連不上/.test(q.$("#res").textContent));
  push("講明每顆的量不是官方公布的", /官方沒有公布/.test(R("tools/chocobo-dye/index.html")));
  push("nav.js 與首頁都登記", /tools\/chocobo-dye\//.test(R("assets/js/nav.js")) && /href="tools\/chocobo-dye\/"[^>]*data-added="\d{4}-\d\d-\d\d"/.test(R("index.html")));
}

let fail = 0;
for (const [n, ok, d] of results) { if (!ok) fail++; console.log(`${ok ? "✓" : "✗"} ${n}${d ? "　" + d : ""}`); }
console.log(`\n${results.length - fail}/${results.length} 通過`);
process.exit(fail ? 1 : 0);
