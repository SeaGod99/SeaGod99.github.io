// 料理・藥品查詢回歸 — 改完 tools/food/、data/foods.json 或 build-foods.mjs 必跑。
//
// 最重要的三件：
// ① 加多少的算式（去小數、封頂、固定值不可以拿 0 去封頂）——錯了畫面上看不出來。
// ② 藥品不准寫經驗加成：ItemFood 的藥品列也填 3，但官方說明沒有這回事。
// ③ foods.json 抄了 items／recipes／vendor-prices 的欄位，那幾份重建後漏跑這支要會紅。
//
// 需要 jsdom：npm i jsdom --no-save
// 執行（repo 根目錄）：node scripts/validate-food.mjs

import { JSDOM, VirtualConsole } from "./lib/jsdom.mjs";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCsv } from "./lib/tc-datamining.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const R = (f) => readFileSync(join(ROOT, f), "utf8");
const J = (f) => JSON.parse(R("data/" + f));
const results = [];
const push = (n, ok, d = "") => results.push([n, ok, d]);

const DB = J("foods.json"), GP = J("_meta.json").gamePatch;
const byName = new Map(DB.data.map((x) => [x.name, x]));
const STAT = new Map(DB.stats.map((s) => [s[0], s[1]]));

// ── ① 資料 ────────────────────────────────────────
{
  const items = new Map(J("items.json").data.map((i) => [i.id, i]));
  const recs = new Map(J("recipes.json").data.map((r) => [r.id, r]));
  const vend = J("vendor-prices.json").data;
  push("料理與藥品都在", DB.data.filter((x) => x.k === "food").length > 400 && DB.data.filter((x) => x.k === "med").length > 100, DB.count + " 件");
  const stale = DB.data.filter((x) => { const i = items.get(x.id); return !i || i.name !== x.name || i.icon !== x.ic || (i.patch || null) !== x.pt || !!i.marketable !== !!x.mk; });
  push("  名稱、圖示、版本、可否交易＝items.json（漏跑會紅）", !stale.length, stale.slice(0, 3).map((x) => x.name).join("、"));
  const badR = DB.data.filter((x) => x.r && !(recs.get(x.r[0])?.itemId === x.id && recs.get(x.r[0]).job === x.r[1] && recs.get(x.r[0]).level === x.r[2]));
  push("  配方＝recipes.json", !badR.length && DB.data.filter((x) => x.r).length > 480, badR.slice(0, 3).map((x) => x.name).join("、"));
  const badV = DB.data.filter((x) => (vend[x.id] ? !x.v || x.v[0] !== vend[x.id].p || x.v[1] !== vend[x.id].n : x.v));
  push("  NPC 直購價＝vendor-prices.json", !badV.length, DB.data.filter((x) => x.v).length + " 件 " + badV.slice(0, 3).map((x) => x.name).join("、"));
  const badL = DB.data.filter((x) => x.v && x.v[3]).filter((x) => !J("npc-shops/" + x.v[3] + ".json").npcs.some((n) => n.n === x.v[1] && n.s.some((s) => s.tr.some((t) => t.g.some((g) => g[0] === x.id)))));
  push("  給連結的，商店目錄裡真的是那位 NPC 在賣", !badL.length, badL.slice(0, 3).map((x) => x.name).join("、"));

  push("藥品沒有經驗加成，料理每道都有", DB.data.every((x) => (x.k === "med" ? !x.x : x.x === 3 || x.x === 4)));
  push("屬性都有名字、百分比都有上限", DB.data.every((x) => x.b.every((b) => STAT.get(b[0]) && (!b[1] || (b[3] > 0 && b[5] >= b[3])))), DB.stats.length + " 種屬性");
  push("  有用到的屬性才列、每個都有用途", DB.stats.every((s) => ["battle", "craft", "gather", "other"].includes(s[2]) && DB.data.some((x) => x.b.some((b) => b[0] === s[0]))));

  // 與製作模擬器那份（來源是 Teamcraft）互相對帳
  const key = { cms: 70, ctl: 71, cp: 11 };
  const cc = J("craft-consumables.json").data, byId = new Map(DB.data.map((x) => [x.id, x]));
  const diff = cc.filter((c) => Object.entries(c.bonuses).some(([k, v]) => JSON.stringify(byId.get(c.id)?.b.find((b) => b[0] === key[k])?.slice(1)) !== JSON.stringify(v)));
  push("製作用的與製作模擬器那份逐值相同", !diff.length && cc.length > 50, cc.length + " 件 " + diff.slice(0, 3).map((c) => c.name).join("、"));

  // 本機有客戶端快取時再對一次原始表（CI 沒有，略過）
  const f = join(ROOT, "out_data/cache/tc-datamining/Item.csv");
  if (existsSync(f)) {
    const rows = parseCsv(readFileSync(f, "utf8")), h = rows[1], at = (n) => h.indexOf(n);
    const desc = new Map(rows.slice(3).map((r) => [+r[0], r[at("Description")]]));
    const bad = DB.data.filter((x) => { const m = (desc.get(x.id) || "").match(/持續時間[：:\s]*(\d+)\s*(分|秒)/); return m && +m[1] * (m[2] === "分" ? 60 : 1) !== x.sec; });
    push("持續時間與官方說明一致", !bad.length, bad.slice(0, 3).map((x) => x.name).join("、"));
  }
}

// ── ② 算式 ────────────────────────────────────────
{
  const w = {};
  new Function("window", R("tools/food/food-data.js"))(w);
  const F = w.FoodData, b = [27, 1, 8, 113, 10, 142];
  push("百分比：去小數、封頂", F.actual(b, true, 999) === 99 && F.actual(b, true, 1419) === 141 && F.actual(b, true, 1420) === 142 && F.actual(b, true, 9999) === 142 && F.actual(b, false, 999) === 79);
  push("  沒填數值＝最多加多少", F.actual(b, true, null) === 142 && F.actual(b, false, null) === 113);
  push("固定值照加，不會被上限 0 吃掉", F.actual([3, 0, 1, 0, 1, 0], true, 500) === 1 && F.actual([3, 0, 1, 0, 1, 0], false, null) === 1 && F.fullAt([3, 0, 1, 0, 1, 0], true) === 0);
  // 「要到多少才加滿」對全部資料用暴力解核對
  const seen = new Set(); let bad = 0;
  DB.data.forEach((x) => x.b.forEach((r) => [true, false].forEach((hq) => {
    if (!r[1]) return;
    const s = F.side(r, hq), k = s.join(); if (seen.has(k)) return; seen.add(k);
    let v = 0; while (Math.floor(v * s[1] / 100) < s[2]) v++;
    if (F.fullAt(r, hq) !== v) bad++;
  })));
  push("「多少才加滿」＝逐一試出來的最小值", bad === 0 && seen.size > 100, seen.size + " 種組合");
  push("持續時間寫得出來", F.duration(15) === "15 秒" && F.duration(900) === "15 分鐘" && F.duration(10800) === "3 小時");
}

// ── ③ 頁面 ────────────────────────────────────────
const HTML = R("tools/food/index.html").replace(/<script[^>]*src=[^>]*><\/script>/g, "").replace(/<link[^>]*>/g, "");
const PRICE = {};   // 物品 id → [nq, hq]；沒列到的沒人賣
async function open(qs, { ls = {}, fail = false, prices = PRICE } = {}) {
  const vc = new VirtualConsole(), errs = [];
  vc.on("jsdomError", (e) => errs.push(String(e.detail || e.message)));
  const dom = new JSDOM(HTML, { url: "https://x.test/tools/food/" + qs, runScripts: "outside-only", virtualConsole: vc });
  const w = dom.window, calls = [];
  Object.entries(ls).forEach(([k, v]) => w.localStorage.setItem(k, v));
  w.fetch = async (u) => ({ ok: true, json: async () => JSON.parse(R("data/" + u.split("/data/")[1])) });
  w.eval(R("assets/js/universalis.js")); Object.assign(w.Universalis, {
    WORLDS: { 4028: "伊弗利特", 4033: "巴哈姆特" }, worldName: (i) => ({ 4028: "伊弗利特", 4033: "巴哈姆特" })[i], fmtAge: () => "剛剛", clearCache() {},
    fetchAggregated: async (scope, ids) => {
      calls.push([scope, ids]);
      if (fail) return null;
      const side = (p) => ({ minListing: p ? { dc: { price: p, worldId: 4033 }, world: { price: p + 1 } } : {} });
      return { fetched: 1, items: Object.fromEntries(ids.filter((i) => prices[i]).map((i) => [i, { nq: side(prices[i][0]), hq: side(prices[i][1]) }])) };
    },
  });
  ["assets/js/patch-gate.js", "assets/js/official-terms.js", "assets/js/my-jobs.js", "tools/food/food-data.js", "tools/food/food.js"].forEach((f) => w.eval(R(f)));
  await new Promise((r) => setTimeout(r, 450));
  const $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)];
  return { w, $, $$, errs, calls, ids: () => $$(".it").map((e) => +e.dataset.id), sum: () => $("#sum").textContent,
    click: (s) => $(s).click(), type: (s, v, ev = "input") => { $(s).value = v; $(s).dispatchEvent(new w.Event(ev, { bubbles: true })); }, wait: (n = 400) => new Promise((r) => setTimeout(r, n)) };
}
const idOf = (x) => x.id, gainAt = (x, p, v) => { const b = x.b.find((r) => r[0] === p); const q = x.hq ? 4 : 2; return b[1] ? Math.min(Math.floor(v * b[q] / 100), b[q + 1]) : b[q]; };
const released = (x) => parseFloat(x.pt) <= parseFloat(GP);
const crit = DB.data.filter((x) => x.k === "food" && x.b.some((b) => b[0] === 27) && released(x));

{
  // 500 暴擊：好幾代的料理都加 50，最便宜的才是答案
  const tie = crit.filter((x) => gainAt(x, 27, 500) === 50);
  const cheap = tie[tie.length - 1];
  const p = await open("?s=27", { ls: { ffxiv_food_stats: '{"27":500}' }, prices: Object.fromEntries(crit.map((x) => [x.id, [900, x === cheap ? 7 : 800]])) });
  push("開頁沒有錯誤、?s= 帶得進來", !p.errs.length && p.$('[data-stat="27"]').getAttribute("aria-pressed") === "true", p.errs[0] || "");
  push("只列有這個屬性的，實際加成由大到小", p.ids().length === 60 && p.ids().every((id) => crit.some((x) => x.id === id)) && p.ids().every((id, i, a) => !i || gainAt(crit.find((x) => x.id === a[i - 1]), 27, 500) >= gainAt(crit.find((x) => x.id === id), 27, 500)));
  push("加得一樣多的數得對，並指出最便宜的那道", tie.length > 5 && p.sum().includes("+50") && p.sum().includes(tie.length + " 道加得一樣多") && p.sum().includes(cheap.name) && p.sum().includes("7 G"), p.sum());
  push("  「加最多」標在那幾道上", p.$$(".tag").length === tie.length);
  push("  還沒加滿時講差多少", /再 [\d,]+ 才加滿/.test(p.$(".it .on").textContent), p.$(".it .on").textContent);
  p.type("#v27", "3000");
  const best = Math.max(...crit.map((x) => gainAt(x, 27, 3000)));
  push("改數值馬上重算並存起來", p.sum().includes("+" + best) && JSON.parse(p.w.localStorage.getItem("ffxiv_food_stats"))["27"] === 3000, p.sum());
  push("  打字時輸入框沒有被重畫", p.$("#v27").value === "3000");
  p.type("#sortSel", "price", "change");
  await p.wait();
  push("便宜的先：最便宜的在第一列", p.ids()[0] === cheap.id);
  p.click('[data-stat="44"]');
  const both = crit.filter((x) => x.b.some((b) => b[0] === 44));
  p.type("#sortSel", "bonus", "change");
  push("再點一個屬性＝兩個都要有", p.ids().length === Math.min(60, both.length) && p.ids().every((id) => both.some((x) => x.id === id)), both.length + " 道");
  push("  點選順序看得出來、寫進網址", p.$('[data-stat="27"] .no').textContent === "1" && p.$('[data-stat="44"] .no').textContent === "2" && p.w.location.search.includes("s=27,44"), p.w.location.search);
  p.click('[data-stat="22"]');
  push("  三個副屬性沒有料理同時加，講得出來", p.sum() === "沒有同時加暴擊、信念、直擊的料理", p.sum());
  p.type("#hqSel", "nq", "change"); p.click('[data-stat="22"]'); p.click('[data-stat="44"]');
  push("換成 NQ：上限跟著變", p.sum().includes("+" + Math.max(...crit.map((x) => x.b.find((b) => b[0] === 27)[3]))), p.sum());
  p.click('[data-kind="med"]');
  push("換到藥品：留不住的屬性放掉、不會變成看不見的條件", !p.w.location.search.includes("s=") && p.ids().every((id) => DB.data.find((x) => x.id === id).k === "med"));
}
{
  const p = await open("?u=exp");
  const npc = DB.data.filter((x) => x.k === "food" && x.v).sort((a, b) => a.v[0] - b.v[0])[0];
  push("只要經驗：沒查到市價也有答案（NPC 直接賣）", p.sum().includes("+3%") && p.sum().includes(npc.v[0] + " G") && p.sum().includes("NPC"), p.sum());
  push("  品質、排序、屬性在這裡沒有意義，不顯示", ["#hqBox", "#sortBox", "#statRow"].every((s) => p.$(s).hidden));
  push("  hidden 真的藏得住（.f 是 display:flex）", /\[hidden\]\s*\{\s*display:\s*none\s*!important/.test(HTML));
  push("  查價一次帶全部、只查可以上市場的", p.calls.length === 1 && p.calls[0][1].every((id) => DB.data.find((x) => x.id === id).mk), p.calls[0][1].length + " 件");
}
{
  const p = await open("?k=med&s=1", { fail: true });
  push("藥品：力量最高的在最前面、寫得出持續時間", p.ids()[0] === DB.data.filter((x) => x.k === "med" && x.b[0]?.[0] === 1).sort((a, b) => b.b[0][5] - a.b[0][5])[0].id && p.$(".it .sub").textContent.includes("30 秒"));
  push("  藥品整頁沒有出現經驗", !p.$("#list").textContent.includes("經驗") && !p.$('[data-use="exp"]'));
  push("查價失敗：講出來、列表照樣在", p.$("#status").textContent.includes("連不上") && p.$("#retryBtn") && p.ids().length > 5);
}
{
  const p = await open("?s=99999,abc&u=xx&k=zz&scope=1", { ls: { ffxiv_food_stats: "{壞掉" } });
  push("亂的網址與壞掉的存檔：回到預設、照常顯示", !p.errs.length && p.ids().length === 60 && !p.w.location.search, p.errs[0] || p.w.location.search);
  p.click('[data-kind="med"]'); p.type("#qIn", "剛力之寶藥");
  push("名稱搜尋", p.ids().length > 1 && p.$$(".nm").every((e) => e.textContent.includes("剛力之寶藥")), p.$$(".nm").map((e) => e.textContent).join("、"));
  push("  台服還沒開放的不列", DB.data.every((x) => released(x) || !p.ids().includes(x.id)));
}
{
  push("nav.js 與首頁都登記", /tools\/food\//.test(R("assets/js/nav.js")) && /href="tools\/food\/"[^>]*data-added="\d{4}-\d\d-\d\d"/.test(R("index.html")));
  push("存檔鍵是 ffxiv_ 開頭（首頁備份掃得到）", /var LS = 'ffxiv_/.test(R("tools/food/food.js")));
}

let fail = 0;
for (const [n, ok, d] of results) { if (!ok) fail++; console.log(`${ok ? "✓" : "✗"} ${n}${d ? "　" + d : ""}`); }
console.log(`\n${results.length - fail}/${results.length} 通過`);
process.exit(fail ? 1 : 0);
