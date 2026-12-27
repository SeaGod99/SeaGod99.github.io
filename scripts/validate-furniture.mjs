// 傢俱圖鑑回歸 — 改完 tools/furniture/、data/furniture.json 或 build-furniture.mjs 必跑。
//
// 最重要的三件：清單的存檔壞掉不可以覆蓋、取得方式遮罩與 item-source-types.json 同一份、查價的總額＝單價 × 數量（沒人賣的要講出來）。
//
// 需要 jsdom：npm i jsdom --no-save
// 執行（repo 根目錄）：node scripts/validate-furniture.mjs

import { JSDOM, VirtualConsole } from "./lib/jsdom.mjs";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const R = (f) => readFileSync(join(ROOT, f), "utf8");
const J = (f) => JSON.parse(R("data/" + f));
const results = [];
const push = (n, ok, d = "") => results.push([n, ok, d]);
const DB = J("furniture.json"), LS = "ffxiv_furniture_list", by = (n) => DB.data.find((x) => x[1] === n), craftIds = new Set(J("recipes.json").data.map((r) => r.itemId));

// ── ① 資料 ────────────────────────────────────────
{
  const items = new Map(J("items.json").data.map((x) => [x.id, x])), all = [...DB.data, ...DB.fish];
  push("名稱與 items.json 相同、沒有漏掉的（漏跑會紅）", all.every((x) => items.get(x[0])?.name === x[1]) && DB.patch === J("_meta.json").gamePatch && [...items.values()].filter((x) => ["傢俱", "桌台", "桌上", "壁掛", "地毯", "庭具", "內牆", "地板", "屋頂照明", "房頂", "外牆", "院牆"].includes(x.category)).every((x) => DB.data.some((d) => d[0] === x.id)), DB.data.length + " 件＋" + DB.fish.length + " 種魚");
  push("  可上市、可製作的旗標對", DB.data.every((x) => !!(x[5] & 2) === !!items.get(x[0]).marketable && !!(x[5] & 4) === craftIds.has(x[0])));
  const T = J("item-source-types.json"), m = new Map(); for (let i = 0, id = 0; i < T.d.length; i += 2) { id += T.d[i]; m.set(id, T.d[i + 1]); }
  push("取得方式與 item-source-types.json 相同", DB.types.join() === T.types.join() && DB.data.every((x) => x[7] === (m.get(x[0]) || 0)));
  push("細分類、分區都對得到名稱", DB.data.every((x) => DB.areas[x[2]] && (x[3] === -1 || DB.subs[x[3]])) && by("林間圓桌") && DB.subs[by("林間圓桌")[3]] === "桌子");
  push("水族箱等級與官方說明相同", DB.fish.every((x) => x[7].includes(`可以飼養在${x[3]}級以上的水族箱`)) && DB.waters[1] === "淡水" && DB.waters[2] === "海水");
  push("染色：同一組樣式的可以、獎盃不行", by("林間圓桌")[5] & 1 && !(by("第1賽季群狼獎盃")[5] & 1));
}

// ── ② 頁面 ────────────────────────────────────────
const HTML = R("tools/furniture/index.html").replace(/<script[^>]*src=[^>]*><\/script>/g, "").replace(/<link[^>]*>/g, "");
async function open(qs = "", ls = {}, market = async (s, ids) => ({ items: Object.fromEntries(ids.map((i) => [i, { nq: { minListing: { dc: { price: 100 } } } }])) })) {
  const vc = new VirtualConsole(), errs = [];
  vc.on("jsdomError", (e) => errs.push(String(e.detail || e.message)));
  const dom = new JSDOM(HTML, { url: "https://x.test/tools/furniture/" + qs, runScripts: "outside-only", virtualConsole: vc }), w = dom.window;
  Object.entries(ls).forEach(([k, v]) => w.localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v)));
  w.fetch = async () => ({ ok: true, json: async () => J("furniture.json") });
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event("close")); };
  w.asked = []; w.eval(R("assets/js/universalis.js")); Object.assign(w.Universalis, { fetchAggregated: async (s, ids) => { w.asked.push(ids); return market(s, ids); } });
  w.ItemSources = { get: async (i) => [{ d: "來源" + i }], render: (r) => r.map((x) => x.d).join("") };
  w.Toast = { msgs: [], show(m) { this.msgs.push(m); } }; w.confirm = () => true;
  w.eval(R("tools/furniture/furniture.js"));
  await new Promise((r) => setTimeout(r, 60));
  const $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)];
  const set = (el, v, ev = "change") => { const x = $(el); if (x.type === "checkbox") x.checked = v; else x.value = v; x.dispatchEvent(new w.Event(ev, { bubbles: true })); };
  return { w, $, $$, errs, set, count: () => parseInt($("#cnt").textContent.replace(/[^\d]/g, ""), 10), saved: () => w.localStorage.getItem(LS), wait: () => new Promise((r) => setTimeout(r, 20)) };
}
const area = (a) => DB.data.filter((x) => x[2] === a);
{
  const p = await open();
  push("開頁：第一區、一次只畫 120 件", !p.errs.length && p.count() === area(0).length && p.$$(".cd").length === 120, p.errs[0] || "");
  p.$("#more").click(); push("  再顯示", p.$$(".cd").length === 240);
  p.set("#dye", true); push("可以染色", p.count() === area(0).filter((x) => x[5] & 1).length);
  p.set("#get", "可製作"); const i = DB.types.indexOf("可製作");
  push("疊取得方式", p.count() === area(0).filter((x) => x[5] & 1 && x[7] & (1 << i)).length, p.count() + " 件");
  push("  選單上的件數＝選了之後的件數", p.$$("#sub option").slice(1).every((o) => parseInt(o.textContent.match(/（(\d+)）/)[1]) === area(0).filter((x) => String(x[3]) === o.value && x[5] & 1 && x[7] & (1 << i)).length));
  p.$('[data-a="5"]').click(); push("換分區：條件清掉重算", p.count() === area(5).filter((x) => x[5] & 1).length);
  p.set("#q", "圓桌", "input"); push("搜尋：不分區", p.count() === DB.data.filter((x) => x[1].includes("圓桌") && x[5] & 1).length);
  p.$('[data-a="fish"]').click(); push("水族箱的魚", p.$("#cnt").textContent.includes(String(DB.fish.length)) && p.$("#get").hidden && p.$("#dyeBox").hidden);
  p.set("#sub", "2-4"); push("  海水、4 級以上", p.$$(".cd").length === DB.fish.filter((x) => x[2] === 2 && x[3] === 4).length);
}
{
  const a = by("林間圓桌"), b = by("第1賽季群狼獎盃"), c = by("海濱座椅"), p = await open("?id=" + a[0]);
  push("深連結：打開那一件，有取得方式與官方說明", p.$("#dt").open && p.$("#dtT").textContent === "林間圓桌" && /來源6603/.test(p.$("#dtS").textContent) && p.$(".ds").textContent === a[8]);
  p.$("#dtA").click(); push("加到清單、存進去", p.saved() === `{"${a[0]}":1}` && /在清單裡/.test(p.$("#dtA").textContent));
  p.$("#dtX").click(); push("  關掉之後網址不留 id", !p.$("#dt").open && !/id=/.test(p.w.location.search));
  const q = await open("?a=list", { [LS]: { [a[0]]: 3, [b[0]]: 1, [c[0]]: 2, 999999999: 5 } });
  push("清單：認不得的 id 不顯示也不刪", q.$$(".ls li").length === 3 && JSON.parse(q.saved())[999999999] === 5);
  q.$("#priceList").click(); await q.wait(); await q.wait();
  push("總價＝單價 × 數量，只問能買賣的", q.w.asked[0].length === 2 && /500 G/.test(q.$(".lb").textContent) && /不能買賣/.test(q.$(".ls").textContent), q.$(".lb p").textContent);
  push("  能做的帶去市場頁", q.$("#toCraft").getAttribute("href") === `../market/#craft=${[a, c].sort((x, y) => x[0] - y[0]).map((x) => x[0] + ":" + (x === a ? 3 : 2)).join(",")}`);
  q.set(`[data-qty="${a[0]}"]`, "0"); push("  數量改 0 就拿掉", !JSON.parse(q.saved())[a[0]] && q.$$(".ls li").length === 2);
  const n = await open("?a=list", { [LS]: { [a[0]]: 1 } }, async () => null); n.$("#priceList").click(); await n.wait(); await n.wait();
  push("查價失敗要講出來，並能再查", /連不上/.test(n.$(".lb").textContent) && !!n.$("#priceList"));
  const m = await open("?a=list", { [LS]: { [a[0]]: 1, [c[0]]: 1 } }, async (s, ids) => ({ items: { [ids[0]]: { nq: { minListing: { dc: { price: 7 } } } } } })); m.$("#priceList").click(); await m.wait(); await m.wait();
  push("沒人賣的講出來，不當成 0 元混過去", /1 種沒人賣/.test(m.$(".lb").textContent));
}
{
  const p = await open("?a=77&s=9999&g=亂打", { [LS]: "[壞" }); p.$(".ad").click();
  push("存檔與網址壞掉：照常顯示、不覆蓋、講出來", !p.errs.length && p.$$(".cd").length === 120 && p.saved() === "[壞" && p.w.Toast.msgs.length >= 2);
  push("  我的清單是空的時候有說明", /還沒有東西/.test((await open("?a=list")).$("#out").textContent));
  push("nav.js 與首頁都登記", /tools\/furniture\//.test(R("assets/js/nav.js")) && /href="tools\/furniture\/"[^>]*data-added="\d{4}-\d\d-\d\d"/.test(R("index.html")));
}

let fail = 0;
for (const [n, ok, d] of results) { if (!ok) fail++; console.log(`${ok ? "✓" : "✗"} ${n}${d ? "　" + d : ""}`); }
console.log(`\n${results.length - fail}/${results.length} 通過`);
process.exit(fail ? 1 : 0);
