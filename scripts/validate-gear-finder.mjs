// 裝備查詢與比較回歸 — 改完 tools/gear-finder/、build-gear-stats.mjs、look-data.js，或重建 look-alikes／gear-calc／item-source-types 後必跑。
//
// 需要 jsdom：npm i jsdom --no-save
// 執行（repo 根目錄）：node scripts/validate-gear-finder.mjs

import { JSDOM, VirtualConsole } from "./lib/jsdom.mjs";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const R = (f) => readFileSync(join(ROOT, f), "utf8");
const J = (f) => JSON.parse(R("data/" + f));
const results = [];
const push = (n, ok, d = "") => results.push([n, ok, d]);
const G = J("gear-stats.json"), L = J("look-alikes.json");

// ── ① 資料 ────────────────────────────────────────
const byId = new Map();
{
  let id = 0, k = 0;
  const pats = G.pats.map((s) => s.split("|").map((l) => (l ? l.split(",").map(Number) : [])));
  G.id.forEach((d, i) => {
    id += d;
    const [a, b] = pats[G.p[i]], s = {};
    a.forEach((p) => { s[p] = [G.v[k], G.v[k]]; k++; });
    b.forEach((p) => { s[p] = s[p] || [0, 0]; s[p][1] += G.v[k++]; });
    byId.set(id, { s, f: G.f[i], m: G.m[i] });
  });
  let at = 0;
  const look = new Set(L.id.map((d) => (at += d)));
  push("裝備清單和同外觀那份相同（look-alikes 重建後漏跑會紅）", look.size === byId.size && [...look].every((x) => byId.has(x)) && G.patch === J("_meta.json").gamePatch, byId.size + " 件");
  push("數值剛好用完、每個代號都有名字", k === G.v.length && G.pats.every((s) => s.split(/[|,]/).filter(Boolean).every((p) => /\S/.test(G.params[p] || ""))));
  // 和製作採集配裝那份（另一支腳本算的 NQ／HQ）逐件比
  const C = J("gear-calc.json"), key = { 作業精度: 70, 加工精度: 71, CP: 11, 獲得力: 72, 鑑別力: 73, GP: 10 }, bad = [];
  let n = 0;
  for (const g of C.gear) {
    const x = byId.get(g[0]);
    if (!x) { bad.push(g[1]); continue; }
    for (const [s, nq, hq] of g[8]) { n++; const v = x.s[key[C.stats[s]]]; if (!v || v[0] !== nq || v[1] !== (hq ?? nq)) bad.push(g[1] + C.stats[s]); }
    if (x.m !== g[7]) bad.push(g[1] + "孔");
  }
  push("製作採集裝的 NQ／HQ 和配裝計算那份相同", !bad.length && n > 5000, bad.slice(0, 3).join("、") || n + " 個數值");
  const s = byId.get(46553).s;
  push("抽一件核對（改良型王國傳奇之劍，2026-12-26 對過 XIVAPI）", s[12][0] === 151 && s[1][0] === 511 && s[3][0] === 556 && s[27][0] === 296 && s[44][0] === 207 && s[14][0] === 2240);
  push("武器有基本性能、防具有防禦力", [...byId.values()].filter((x) => x.s[12] || x.s[13]).length > 6000 && [...byId.values()].filter((x) => x.s[21] || x.s[24]).length > 14000);
  push("特殊效果用官方說法", Object.values(G.bonus).every((b) => /^(套裝效果|神應效果|優雷卡專用效果|天佑女王專用效果|新月島專用效果)/.test(b[0])), Object.keys(G.bonus).length + " 件");
}

// ── ② 頁面 ────────────────────────────────────────
const HTML = R("tools/gear-finder/index.html").replace(/<script[^>]*src=[^>]*><\/script>/g, "").replace(/<link[^>]*>/g, "");
async function open(qs = "", fail = () => false) {
  const vc = new VirtualConsole(), errs = [];
  vc.on("jsdomError", (e) => errs.push(String(e.detail || e.message)));
  const dom = new JSDOM(HTML, { url: "https://x.test/tools/gear-finder/" + qs, runScripts: "outside-only", virtualConsole: vc }), w = dom.window;
  w.fetch = async (u) => (fail(u) ? { ok: false, status: 404 } : { ok: true, json: async () => J(u.split("/data/")[1]) });
  w.ItemSources = { getMany: async (ids) => new Map(ids.map((i) => [i, i === 46553 ? [{ t: "兌換", d: "測試", w: "某人" }] : []])) };
  w.eval(R("assets/js/official-terms.js"));
  w.eval(R("assets/js/my-jobs.js"));
  w.eval(R("tools/look-alikes/look-data.js"));
  w.eval(R("tools/gear-finder/gear-finder.js"));
  const $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)], wait = (t = 30) => new Promise((r) => setTimeout(r, t));
  await wait(60);
  const set = async (s, v) => { $(s).value = v; $(s).dispatchEvent(new w.Event($(s).tagName === "SELECT" ? "change" : "input", { bubbles: true })); await wait(190); };
  const cells = (t) => { const r = $$("#cmp tbody tr").find((x) => x.querySelector("th").textContent === t); return r ? [...r.querySelectorAll("td")].map((c) => c.textContent) : null; };
  const total = () => +($("#count").textContent.match(/共 ([\d,]+)/) || [0, "0"])[1].replace(/,/g, "");
  return { w, $, $$, errs, wait, set, cells, total, click: async (s) => { $(s).click(); await wait(); } };
}
{
  // 從練級裝備、神典石計畫、配裝計算帶一件過來（?c=…&view=cmp）
  const p = await open("?c=46553&view=cmp"), x = 46553;
  push("只帶一件來比：有鈕可以找同部位、品級相近的", !p.errs.length && !!p.$("#near") && p.$("#cmp").firstElementChild.contains(p.$("#near")));
  const slot = p.cells("部位")[0], lv = +p.cells("品級")[0]; await p.click("#near");
  push("  按了就換到清單，條件設好、那一件還在比較裡", !p.$("#find").hidden && p.total() > 1 && p.total() < 400 && p.$('[data-slot="' + slot + '"]').getAttribute("aria-pressed") === "true" && p.$("#job").value === "PLD" && p.$$("#list .sub").every((e) => Math.abs(+e.textContent.match(/品級 (\d+)/)[1] - lv) <= 20) && /c=46553/.test(p.w.location.search), slot + " " + p.total() + " 件");
  const two = await open("?c=46553,46630&view=cmp"); push("  兩件以上就不用了", !two.$("#near"));
  push("清單每一列與比較表都有別頁的連結區", p.$$("#list li").every((li) => li.querySelector('.xl-s[data-xl="item"][data-here="gear"]').dataset.id === li.dataset.id) && two.$$('.src .xl-s').length === 2);
  const n = p.$("#jobLinks"); push("選了職業才有「這個職業」", n.dataset.id === "PLD" && n.dataset.name === "騎士" && (await open()).$("#jobLinks").dataset.id === "");
}
const il = (e) => +e.textContent.match(/品級 (\d+)/)[1], num = (s) => +s.replace(/,/g, "");
{
  const p = await open();
  push("開頁列出全部，品級高的在前", !p.errs.length && p.total() === byId.size && p.$$("#list li").length === 60 && il(p.$("#list .sub")) === Math.max(...L.ilvl), p.errs[0] || "");
  await p.set("#job", "PLD");
  await p.click('[data-slot="主手"]');
  push("職業＋部位", p.$$("#list .sub").every((e) => /騎士/.test(e.textContent)) && p.$$("#list li").length > 20 && /j=PLD/.test(p.w.location.search), p.total() + " 件");
  push("  數值只列這種裝備有的", p.$('[data-st="1"]') && !p.$('[data-st="4"]') && !p.$('[data-st="70"]'), p.$$("#stats button").map((b) => b.textContent).join("、"));
  const n = p.total();
  await p.click('[data-st="27"]');
  await p.click('[data-st="44"]');
  push("  兩個數值都要有", p.total() < n && p.$$("#list li").every((li) => /暴擊/.test(li.textContent) && /信念/.test(li.textContent)), n + " → " + p.total());
  await p.set("#il0", "750");
  await p.set("#il1", "760");
  push("  品級範圍", p.$$("#list .sub").every((e) => il(e) >= 750 && il(e) <= 760) && /il=750-760/.test(p.w.location.search));
  await p.set("#sort", "44");
  const v = p.$$("#list li").map((li) => num(li.textContent.match(/信念 ([\d,]+)/)[1]));
  push("  依數值排序", v.length > 2 && v.every((x, i) => !i || v[i - 1] >= x), v.join());
  await p.click("#clear");
  push("  清掉條件", p.total() === byId.size && p.w.location.search === "");
  await p.set("#q", "女王騎士");
  push("用名稱找", p.total() > 5 && p.$$("#list .nm a").every((a) => /女王騎士/.test(a.textContent)));
  await p.set("#q", "沒有這種東西");
  push("  找不到時講出來", /沒有符合的裝備/.test(p.$("#list").textContent));
  await p.click("#clear");
  await p.set("#src", "可製作");
  push("取得方式", p.total() > 1000 && p.total() < byId.size, p.total() + " 件");
  await p.click("#clear");
  for (let i = 0; i < 7; i++) p.$$("#list [data-add]")[i].click();
  await p.wait();
  push("最多比 6 件，第 7 件講出來", p.$$('#list [aria-pressed="true"]').length === 6 && /最多比 6 件/.test(p.$("#msg").textContent) && /6 件/.test(p.$("#tCmp").textContent));
}
{
  const p = await open("?c=46553,46630,999999,46553&view=cmp"), d = p.cells("暴擊");
  push("比較：從網址還原、沒有的與重複的不算", !p.errs.length && p.$$("#cmp thead th").length === 2);
  push("  差多少", d[0] === "296" && d[1] === "209−87" && p.cells("信念")[1] === "299+92" && p.cells("攻擊間隔")[1] === "2.24 秒一樣", d.join(" / "));
  push("  兩件都沒有的數值不列", !p.cells("直擊") && !p.cells("智力"));
  push("  取得方式", /兌換：測試/.test(p.cells("取得方式")[0]) && /本站資料未收錄/.test(p.cells("取得方式")[1]));
  await p.click('[data-base="46630"]');
  push("  換基準", p.cells("暴擊")[1] === "296+87" && /c=46630,46553/.test(p.w.location.search));
  await p.click('[data-del="46630"]');
  push("  拿掉一件", p.$$("#cmp thead th").length === 1 && p.$("#tCmp").textContent === "比較 1 件");
  await p.click('[data-del="46553"]');
  push("  全部拿掉", /還沒有挑裝備/.test(p.$("#cmp").textContent));
}
{
  const hq = [...byId].find(([, x]) => x.f & 1 && x.s[27] && x.s[27][1] > x.s[27][0]), a = await open(`?c=${hq[0]}&view=cmp`), b = await open(`?c=${hq[0]}&view=cmp&nq=1`);
  push("HQ 是預設，勾了才看 NQ", num(a.cells("暴擊")[0]) === hq[1].s[27][1] && num(b.cells("暴擊")[0]) === hq[1].s[27][0] && a.$("#cmp i") && !b.$("#cmp i"), hq[1].s[27].join(" → "));
  const c = await open("?c=31811,46630&view=cmp");
  push("特殊效果與部位不同的提醒", /^套裝效果：GP \+9$/.test(c.cells("特殊效果")[0]) && /部位不一樣/.test(c.$("#cmp").textContent), c.cells("特殊效果")[0]);
  const x = await open("?j=XXX&s=%E4%BA%82&st=9,abc&o=zzz&il=a-b");
  push("網址亂打：當沒帶", !x.errs.length && x.w.location.search === "" && x.total() === byId.size);
  const e = await open("", (u) => /gear-stats/.test(u));
  push("載入失敗要講出來", /載入失敗/.test(e.$("#load").textContent));
  const s = await open("", (u) => /item-source-types/.test(u));
  push("取得方式那份讀不到：其他照常", s.total() === byId.size && s.$("#src").closest("label").hidden);
  push("nav.js 與首頁都登記", /tools\/gear-finder\//.test(R("assets/js/nav.js")) && /href="tools\/gear-finder\/"[^>]*data-added="\d{4}-\d\d-\d\d"/.test(R("index.html")));
}

let fail = 0;
for (const [n, ok, d] of results) { if (!ok) fail++; console.log(`${ok ? "✓" : "✗"} ${n}${d ? "　" + d : ""}`); }
console.log(`\n${results.length - fail}/${results.length} 通過`);
process.exit(fail ? 1 : 0);
