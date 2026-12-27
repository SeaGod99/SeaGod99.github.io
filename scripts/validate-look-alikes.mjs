// 同外觀查詢回歸 — 改完 tools/look-alikes/、data/look-alikes.json 或 build-look-alikes.mjs 必跑。
//
// 最重要的三件：
// ① 兩層不可混：「一模一樣」是整串模型編號相同，「造型一樣」只差花色那一段。混在一起畫面照樣很正常。
// ② 欄式資料切回來要逐件對得上 items.json——件數錯一格，後面全部錯位而且不報錯。
// ③ 「最便宜的」要全部比過，不是只比畫面上列出來的。
//
// 需要 jsdom：npm i jsdom --no-save
// 執行（repo 根目錄）：node scripts/validate-look-alikes.mjs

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

const raw = J("look-alikes.json"), GP = J("_meta.json").gamePatch;
const w0 = {}; new Function("window", (await import("./lib/jsdom.mjs")).KIT)(w0); new Function("window", R("tools/look-alikes/look-data.js"))(w0);
const DB = w0.LookData.unpack(raw), all = Object.values(DB.byId), named = (n) => all.find((x) => x.name === n);

// ── ① 資料 ────────────────────────────────────────
{
  const items = new Map(J("items.json").data.map((i) => [i.id, i]));
  const bad = all.filter((x) => { const i = items.get(x.id); return !i || i.name !== x.name || i.icon !== w0.LookData.iconUrl(x.icon).replace("https://xivapi.com", "") || i.ilvl !== x.il || !!i.marketable !== x.mk; });
  push("切回來逐件＝items.json（名稱、圖示、品級、可否交易；漏跑會紅）", !bad.length && all.length === raw.count && all.length > 27000, all.length + " 件 " + bad.slice(0, 3).map((x) => x.name).join("、"));
  const jobs = all.filter((x) => { const e = items.get(x.id).equip; return x.cls.jobs.some((j) => !e.jobs.includes(j)) || x.lv !== e.level; });
  push("  裝備等級與職業＝items.json", !jobs.length, jobs.slice(0, 3).map((x) => x.name + x.cls.label).join("、"));
  push("  還沒開放的不收", all.every((x) => parseFloat(items.get(x.id).patch) <= parseFloat(GP)) && raw.patch === GP);
  // wiki 的 Shared Models 清單（2026-12-26 核對）
  const near = (n) => named(n).shape.looks.flat().map((x) => x.name).filter((x) => x !== n).sort().join("、");
  push("造型分組與 wiki 的清單相同", near("暗耀胸甲") === ["初學者胸甲", "保護者胸甲", "戰狼禦敵胸甲"].sort().join("、") && named("繼業者禦敵短衣").shape.n === 9 && named("無鋒劍柯塔納・天極").shape.n === 15, near("暗耀胸甲"));
  const d = named("繼業者禦敵短衣");
  push("  兩層分得開：禦敵的三件一模一樣，制敵、精準是別的配色", d.look.map((x) => x.name).sort().join() === ["繼業者禦敵短衣", "改良型繼業者禦敵短衣", "華美型繼業者禦敵短衣"].sort().join() && d.look !== named("繼業者制敵短衣").look && d.shape === named("繼業者制敵短衣").shape);
  const kinds = DB.shapes.filter((s) => new Set(s.looks.flat().map((x) => items.get(x.id).equip.slot)).size > 1);
  push("  不同部位不會被湊在一起", !kinds.length, kinds.slice(0, 2).map((s) => s.looks[0][0].name).join("、"));

  // 本機有客戶端快取時逐件對原始模型編號（CI 沒有，略過）
  const f = join(ROOT, "out_data/cache/tc-datamining/Item.csv");
  if (existsSync(f)) {
    const rows = parseCsv(readFileSync(f, "utf8")), h = rows[1], at = (n) => h.indexOf(n), M = new Map(rows.slice(3).map((r) => [+r[0], r]));
    const model = (x) => M.get(x.id)[at("Model{Main}")] + "|" + M.get(x.id)[at("Model{Sub}")];
    const keys = new Set(); let mix = 0;
    DB.shapes.forEach((s) => s.looks.forEach((l) => { const k = new Set(l.map(model)); if (k.size !== 1) mix++; keys.add(items.get(l[0].id).equip.slot + "|" + [...k][0]); }));
    push("每一組的模型編號都相同，而且沒有同一個編號被拆成兩組", !mix && keys.size === DB.shapes.reduce((n, s) => n + s.looks.length, 0), keys.size + " 種外觀");
    push("  可染幾色＝客戶端", all.every((x) => +M.get(x.id)[at("DyeCount")] === x.dye));
  }
}

// ── ② 頁面 ────────────────────────────────────────
const HTML = R("tools/look-alikes/index.html").replace(/<script[^>]*src=[^>]*><\/script>/g, "").replace(/<link[^>]*>/g, "");
async function open(qs, { prices = {}, fail = false, names = {} } = {}) {
  const vc = new VirtualConsole(), errs = [], calls = [], src = [];
  vc.on("jsdomError", (e) => errs.push(String(e.detail || e.message)));
  const dom = new JSDOM(HTML, { url: "https://x.test/tools/look-alikes/" + qs, runScripts: "outside-only", virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window;
  w.scrollTo = () => {};
  w.fetch = async (u) => ({ ok: true, json: async () => JSON.parse(R("data/" + u.split("/data/")[1])) });
  w.ItemSources = { getMany: async (ids) => { src.push(...ids); return new Map(ids.map((i) => [i, i % 2 ? [{ t: "可製作", d: "測試來源" + i }] : []])); }, render: (r) => r.map((x) => x.d).join() };
  w.ItemNames = { lookup: async (q) => (names[q] ? { tw: names[q] } : null) };
  w.eval(R("assets/js/universalis.js")); Object.assign(w.Universalis, { worldName: () => "巴哈姆特", fetchAggregated: async (scope, ids) => { calls.push(ids); return fail ? null : { items: Object.fromEntries(ids.filter((i) => prices[i]).map((i) => [i, { nq: {}, hq: { minListing: { dc: { price: prices[i], worldId: 4033 } } } }])) }; } });
  ["assets/js/official-terms.js", "tools/look-alikes/look-data.js", "tools/look-alikes/look-alikes.js"].forEach((f) => w.eval(R(f)));
  await new Promise((r) => setTimeout(r, 350));
  const $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)];
  return { w, $, $$, errs, calls, src, out: () => $("#out").textContent, ids: () => $$(".it").map((e) => +e.dataset.id), set: (s, v, ev) => { $(s).value = v; $(s).dispatchEvent(new w.Event(ev, { bubbles: true })); }, wait: () => new Promise((r) => setTimeout(r, 120)) };
}

const D = named("繼業者禦敵短衣"), aim = named("繼業者精準短衣");
{
  const p = await open("?id=" + D.id, { prices: { [D.id]: 5000, [aim.id]: 900 } });
  push("開頁沒有錯誤，選的那件在最上面", !p.errs.length && p.$("#meName").textContent === D.name, p.errs[0] || "");
  const h = p.$$(".sec h2").map((e) => e.textContent);
  push("  兩段分開列、件數正確", h[0].startsWith("一模一樣 2 件") && h[1].startsWith("造型一樣、配色不同 6 件") && p.ids().length === 8 && !p.ids().includes(D.id), h.join("／"));
  push("  最便宜的講得出是哪一層、差多少", p.$("#sum").textContent.includes("別的配色最便宜的是 繼業者精準短衣 900 G") && p.$("#sum").textContent.includes("便宜 4,100 G"), p.$("#sum").textContent);
  push("  每一列都有取得方式，沒收錄的講明", p.$$(".it").every((e) => /測試來源|本站沒收錄怎麼拿/.test(e.textContent)));
  const before = p.ids().join();
  p.$("#dyeBtn").click(); p.$("#mkBtn").click();
  push("條件疊加、寫進網址", p.w.location.search === `?id=${D.id}&mk=1&dye=1` && p.ids().every((i) => DB.byId[i].mk && DB.byId[i].dye), p.w.location.search);
  p.$("#dyeBtn").click(); p.$("#mkBtn").click();
  push("  拿掉條件順序不變", p.ids().join() === before);
  p.set("#jobSel", "WHM", "change");
  push("  職業穿不了的時候講明有幾件", p.out().includes("2 件裡沒有白魔道士能裝備"), p.$$(".empty").map((e) => e.textContent).join("／"));
  p.set("#jobSel", "", "change");
  p.$$(".it .nm")[0].click();
  const now = +new URLSearchParams(p.w.location.search).get("id");
  push("點清單裡的一件就換成查那件，可按上一頁回來", now !== D.id && p.$("#meName").textContent === DB.byId[now].name && p.w.history.length > 1);
}
{
  const big = DB.shapes.slice().sort((a, b) => b.n - a.n)[0], x = big.looks[0][0], mk = big.looks.flat().filter((y) => y.mk && y !== x), last = mk.sort((a, b) => b.lv - a.lv || b.id - a.id)[0];
  const p = await open("?id=" + x.id, { prices: Object.fromEntries(mk.map((y) => [y.id, y === last ? 3 : 700])) });
  push("一大串時先列 40 件，但最便宜的是全部比過的", p.ids().length === 40 && !p.ids().includes(last.id) && p.$("#sum").textContent.includes("別的配色更便宜，最便宜的是 " + last.name + " 3 G"), big.n + " 件 " + p.$("#sum").textContent);
  p.$("#moreBtn").click(); await p.wait();
  push("  全部列出＝造型件數減一", p.ids().length === big.n - 1 && !p.$("#moreBtn"));
}
{
  const p = await open("?q=繼業者禦敵短衣", { names: { "Diadochos Jacket of Fending": D.name } });
  push("搜尋：同名的排第一、列出各有幾件", p.$(".hit .hn").textContent === D.name && p.$(".hit .hc").textContent === "一模一樣 2 件・別的配色 6 件", p.$(".hit").textContent);
  p.set("#qIn", "Diadochos Jacket of Fending", "input"); await p.wait();
  push("  英文、日文原名也找得到", p.$(".hit .hn")?.textContent === D.name);
  p.set("#qIn", "沒有這件<b>", "input"); await p.wait();
  push("  查不到時講出找的是什麼（跳脫）", p.out().includes("沒有名稱含「沒有這件<b>」") && !p.$("#out b"));
  p.set("#qIn", "", "input");
  push("清空後回到清單：每種外觀左邊都不能交易、右邊都能", p.$$(".swaps li").length === 40 && p.$$(".swaps li").every((li) => [...li.querySelectorAll(".no .pk")].every((b) => !DB.byId[b.dataset.pick].mk) && [...li.querySelectorAll(".yes .pk")].every((b) => DB.byId[b.dataset.pick].mk)));
  push("  左右真的一模一樣", p.$$(".swaps li").every((li) => DB.byId[li.querySelector(".no .pk").dataset.pick].look === DB.byId[li.querySelector(".yes .pk").dataset.pick].look));
  p.set("#catSel", "弓", "change"); p.set("#jobSel", "BRD", "change");
  push("  依種類篩選", p.$$(".swaps .no .sub").length > 0 && p.$$(".swaps .no > div.sub").every((e) => e.textContent.startsWith("弓・")) && p.w.location.search.includes("cat=" + encodeURIComponent("弓")));
}
{
  const p = await open("?id=99999999&job=XXX&cat=zz", { fail: true });
  push("亂的網址：回到清單", !p.errs.length && p.$$(".swaps li").length === 40 && !p.w.location.search);
  push("  查價失敗講出來，不是一直轉", p.out().includes("查不到市價") && !p.$(".yes .pr").textContent.includes("…"));
}
{
  const G = R("tools/glamour/index.html");
  push("幻化圖鑑的裝備連過來，參數是這頁真的讀的", /\.\.\/look-alikes\/\?id=\$\{iid\}/.test(G) && /p\.get\('id'\)/.test(R("tools/look-alikes/look-alikes.js")));
  push("nav.js 與首頁都登記", /tools\/look-alikes\//.test(R("assets/js/nav.js")) && /href="tools\/look-alikes\/"[^>]*data-added="\d{4}-\d\d-\d\d"/.test(R("index.html")));
}

let fail = 0;
for (const [n, ok, d] of results) { if (!ok) fail++; console.log(`${ok ? "✓" : "✗"} ${n}${d ? "　" + d : ""}`); }
console.log(`\n${results.length - fail}/${results.length} 通過`);
process.exit(fail ? 1 : 0);
