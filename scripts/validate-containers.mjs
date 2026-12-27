// 箱子內容查詢回歸 — 改完 tools/containers/、data/containers.json 或 build-containers.mjs 必跑。
//
// 最重要的三件：不可以出現機率或期望值（資料沒有）、收藏的鍵對得到收藏頁真的有的格、查價失敗要講出來。
//
// 需要 jsdom：npm i jsdom --no-save
// 執行（repo 根目錄）：node scripts/validate-containers.mjs

import { JSDOM, VirtualConsole } from "./lib/jsdom.mjs";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const R = (f) => readFileSync(join(ROOT, f), "utf8");
const J = (f) => JSON.parse(R("data/" + f));
const results = [];
const push = (n, ok, d = "") => results.push([n, ok, d]);
const DB = J("containers.json"), box = (n) => DB.boxes.find((b) => DB.names[b[0]] === n), idOf = (n) => +Object.keys(DB.names).find((i) => DB.names[i] === n);

// ── ① 資料 ────────────────────────────────────────
{
  const items = new Map(J("items.json").data.map((x) => [x.id, x]));
  push("名稱、能不能賣與 items.json 相同（漏跑會紅）", Object.entries(DB.names).every(([i, n]) => items.get(+i)?.name === n) && DB.mk.every((i) => items.get(i).marketable) && DB.patch === J("_meta.json").gamePatch, DB.boxes.length + " 種箱子");
  push("每個箱子都有內容、內容都有名字、沒有重複", DB.boxes.every((b) => b[2].length && new Set(b[2]).size === b[2].length && b[2].every((i) => DB.names[i])) && new Set(DB.boxes.map((b) => b[0])).size === DB.boxes.length);
  push("不是箱子的沒有混進來", !DB.boxes.some((b) => /冒險錄|不定性|皺邊褲|的粗皮/.test(DB.names[b[0]])));
  push("種類分對", [["陳舊的地圖G10", "map"], ["九宮幻卡金包", "triad"], ["黃金寶藏", "maze"], ["南方戰線上鎖的寶箱", "field"], ["慶典禮物箱", "gift"], ["鑽石武器箱（品級525）", "gear"]].every(([n, k]) => box(n) && DB.kinds[box(n)[1]][0] === k));
  // 收藏：鍵對得到收藏頁資料裡真的有的格
  const { COLLECTIONS, TRIAD } = await import("./lib/collection-owners.mjs"), bad = [];
  const table = [...COLLECTIONS, TRIAD];
  const keys = DB.cols.map(([, path, sk]) => { const c = table.find((x) => x.storageKey === sk && x.path === path); const raw = J(c.file + ".json"), list = Array.isArray(raw) ? raw : raw.data; return new Set(list.map((x) => String(c.keyOf(x)))); });
  for (const [i, [c, k]] of Object.entries(DB.own)) for (const x of [].concat(k)) if (!keys[c].has(String(x))) bad.push(DB.names[i]);
  push("收藏對應：每一個鍵都是收藏頁真的有的格", !bad.length && Object.keys(DB.own).length > 200, bad.slice(0, 5).join("、") || Object.keys(DB.own).length + " 件");
  push("  收藏頁都在", DB.cols.every((c) => existsSync(join(ROOT, c[1], "index.html"))));
}

// ── ② 頁面 ────────────────────────────────────────
const HTML = R("tools/containers/index.html").replace(/<script[^>]*src=[^>]*><\/script>/g, "").replace(/<link[^>]*>/g, "");
async function open(qs = "", ls = {}, market = async (s, ids) => ({ items: Object.fromEntries(ids.map((i) => [i, { nq: { minListing: { dc: { price: i } } } }])) })) {
  const vc = new VirtualConsole(), errs = [];
  vc.on("jsdomError", (e) => errs.push(String(e.detail || e.message)));
  const dom = new JSDOM(HTML, { url: "https://x.test/tools/containers/" + qs, runScripts: "outside-only", virtualConsole: vc }), w = dom.window;
  Object.entries(ls).forEach(([k, v]) => w.localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v)));
  w.fetch = async () => ({ ok: true, json: async () => J("containers.json") });
  w.asked = []; w.eval(R("assets/js/universalis.js")); Object.assign(w.Universalis, { fetchAggregated: async (s, ids) => { w.asked.push(ids); return market(s, ids); } });
  w.ItemSources = { get: async (i) => [{ t: "測試", d: "來源" + i }], render: (r) => r.map((x) => "<p>" + x.d + "</p>").join("") };
  w.eval(R("assets/js/collection-owned.js")); w.eval(R("tools/containers/containers.js"));
  await new Promise((r) => setTimeout(r, 60));
  const $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)];
  const type = (v) => { $("#q").value = v; $("#q").dispatchEvent(new w.Event("input", { bubbles: true })); };
  return { w, $, $$, errs, type, wait: () => new Promise((r) => setTimeout(r, 20)) };
}
const names = (p) => p.$$(".bx .nm").map((e) => e.textContent);
{
  const p = await open();
  push("開頁：藏寶圖，一個都沒展開", !p.errs.length && names(p).length === DB.boxes.filter((b) => b[1] === 0).length && !p.$(".in-l"), p.errs[0] || "");
  p.type("獺獺");
  const want = DB.boxes.filter((b) => [b[0], ...b[2]].some((i) => DB.names[i].includes("獺獺"))).length;
  push("用裡面的東西反查：每一種開得出來的箱子都列、寫明有什麼", names(p).length === want && p.$$(".fd").length === want, want + " 種");
  p.type("黃金寶藏"); push("打箱子名：同名的排第一", names(p)[0] === "黃金寶藏");
  p.type("沒有這種東西"); push("找不到：說找不到，並提醒可能沒收到", /沒有箱子開得出/.test(p.$("#out").textContent) && /沒有收到/.test(p.$("#out").textContent));
}
{
  const b = box("黃金寶藏"), pet = b[2].find((i) => DB.own[i] && DB.cols[DB.own[i][0]][0] === "寵物"), total = b[2].filter((i) => DB.own[i]).length, sk = DB.cols[DB.own[pet][0]][2];
  const p = await open("?id=" + b[0], { [sk]: [DB.own[pet][1]] });
  push("深連結：直接展開那一個箱子，種類也對", p.$(".hd[aria-expanded=true] .nm").textContent === "黃金寶藏" && p.$('[data-k="maze"]').getAttribute("aria-pressed") === "true" && p.$$(".in-l li").length === b[2].length);
  push("收藏：標了一件就少缺一件", p.$(".hd[aria-expanded=true] b.miss").textContent === "還缺 " + (total - 1) && p.$$(".own.got").length === 1, total + " 件裡缺 " + (total - 1));
  push("  箱子哪裡來有填上", /來源/.test(p.$(".src").textContent));
  p.w.localStorage.removeItem(sk); p.w.dispatchEvent(new p.w.Event("storage"));
  push("  別的分頁改了收藏，這裡跟著變", p.$(".hd[aria-expanded=true] b.miss").textContent === "還缺 " + total);
  push("沒按之前不查價", !p.w.asked.length);
  p.$("[data-price]").click(); await p.wait(); await p.wait();
  const sell = b[2].filter((i) => DB.mk.includes(i)), first = p.$(".in-l a").textContent;
  push("查價：只問能賣的，貴的排前面", p.w.asked.length === 1 && p.w.asked[0].length === new Set([...sell, ...(DB.mk.includes(b[0]) ? [b[0]] : [])]).size && first === DB.names[Math.max(...sell)], first);
  push("  不能賣的寫明不能賣", b[2].length === sell.length || p.$$(".g").some((e) => e.textContent === "不能賣"));
  p.$$('[data-k="triad"]')[0].click();
  push("換種類：收起來、網址跟著變", !p.$(".in-l") && p.w.location.search === "?k=triad");
}
{
  const b = box("黃金寶藏"), p = await open("?id=" + b[0], {}, async () => null);
  p.$("[data-price]").click(); await p.wait(); await p.wait();
  push("查價失敗：講出來並可以再試", /連不上/.test(p.$(".pr").textContent) && !!p.$("[data-price]"));
}
{
  const all = {}; for (const [c, k] of Object.values(DB.own)) (all[DB.cols[c][2]] ||= []).push(...[].concat(k));
  const p = await open("?k=triad&m=1", all);
  push("只看還有缺的：全都有了就說都有了", !names(p).length && /都有了/.test(p.$("#out").textContent));
  const q = await open("?k=zzz&id=99999999", { ffxiv_minions_owned: "{壞" });
  push("網址與存檔壞掉：照常顯示", !q.errs.length && names(q).length > 0);
}
{
  const text = R("tools/containers/containers.js") + R("tools/containers/index.html");
  push("沒有機率、不算期望值（資料沒有）", !/期望值[^，。]*G|平均(可以)?(賺|開)[^多]/.test(text) && /沒有(開到的)?機率/.test(text));
  push("nav.js 與首頁都登記", /tools\/containers\//.test(R("assets/js/nav.js")) && /href="tools\/containers\/"[^>]*data-added="\d{4}-\d\d-\d\d"/.test(R("index.html")));
}

let fail = 0;
for (const [n, ok, d] of results) { if (!ok) fail++; console.log(`${ok ? "✓" : "✗"} ${n}${d ? "　" + d : ""}`); }
console.log(`\n${results.length - fail}/${results.length} 通過`);
process.exit(fail ? 1 : 0);
