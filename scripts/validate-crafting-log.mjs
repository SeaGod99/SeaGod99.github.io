// 製作筆記追蹤回歸 — 改完 tools/crafting-log/、data/crafting-log/ 或 build-crafting-log.mjs 必跑。
//
// 最重要的三件：
// ① 頁的歸屬：客戶端沒有欄位寫「這一列是哪個職業的哪一頁」，是從列號算出來的，算錯一格整頁都是別的職業的配方。
// ② 存檔照職業分開；讀不出來時不可以覆蓋。
// ③ 「只看沒做過的」時勾一個，那一列要留在原地——一勾就消失會讓人勾到下一列。
//
// 需要 jsdom：npm i jsdom --no-save
// 執行（repo 根目錄）：node scripts/validate-crafting-log.mjs

import { JSDOM, VirtualConsole } from "./lib/jsdom.mjs";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const R = (f) => readFileSync(join(ROOT, f), "utf8");
const J = (f) => JSON.parse(R("data/" + f));
const results = [];
const push = (n, ok, d = "") => results.push([n, ok, d]);
const IX = J("crafting-log/_index.json"), F = Object.fromEntries(IX.jobs.map((j) => [j[0], J(`crafting-log/${j[0]}.json`)]));
const cut = (d) => { let at = 0; return Object.fromEntries(d.pages.map(([p, n]) => [p, d.rec.slice(at, at += n)])); };

// ── ① 資料 ────────────────────────────────────────
{
  const items = new Map(J("items.json").data.map((x) => [x.id, x])), site = new Map(J("recipes.json").data.map((r) => [r.id, r]));
  const ids = IX.jobs.flatMap((j) => F[j[0]].rec.map((r) => r[0]));
  push("八個職業、一萬兩千個左右的配方，沒有重複", IX.jobs.length === 8 && new Set(ids).size === ids.length && ids.length === IX.count && IX.patch === J("_meta.json").gamePatch, ids.length + " 個");
  push("  索引的總數＝職業檔的配方數＝各頁加起來", IX.jobs.every((j) => F[j[0]].rec.length === j[2] && F[j[0]].pages.reduce((a, p) => a + p[1], 0) === j[2]));
  const bad = [], lv = [], diff = [];
  let same = 0;
  for (const [job, name] of IX.jobs) {
    const pages = cut(F[job]);
    for (const [p, list] of Object.entries(pages)) for (const r of list) {
      const s = site.get(r[0]);
      if (p < 1000) { const [a, b] = IX.divs[p][0].split("-").map(Number); if (r[2] < a || r[2] > b) lv.push(r[0]); }
      if (!s) continue;                                                                                 // 染劑那 200 個站上的配方庫沒收
      if (s.job !== name) { bad.push(r[0]); continue; }
      const ing = []; for (let i = 0; i < r[5].length; i += 2) ing.push(r[5][i] + "x" + r[5][i + 1]);
      if (s.itemId === r[1] && s.level === r[2] && s.stars === r[3] && s.yield === r[4] && ing.sort().join() === s.ingredients.map((g) => g.itemId + "x" + g.qty).sort().join()) same++; else diff.push(r[0]);
    }
  }
  push("每一頁都是那個職業、那個等級區段的配方", !bad.length && !lv.length, bad.length + "／" + lv.length);
  // 站上的配方庫來自另一個來源（Teamcraft，資料比台服新一版），差的只該是「染劑改版」那幾個
  push("成品、等級、星數、素材與站上的配方庫相同", same > 11500 && diff.length < 20, same + " 個相同，不同 " + diff.length + "：" + diff.slice(0, 9).join(" "));
  const wrong = IX.jobs.flatMap((j) => Object.entries(F[j[0]].item)).filter(([id, x]) => items.get(+id)?.name !== x[0]);
  push("  名稱＝items.json（漏跑會紅）", !wrong.length, wrong.slice(0, 3).map((x) => x[1][0]).join("、"));
  push("  配方用到的素材都在共用表裡", IX.jobs.every((j) => F[j[0]].rec.every((r) => F[j[0]].item[r[1]] && r[5].every((x, i) => i % 2 || F[j[0]].item[x]))));
  push("沒有宇宙探索的配方，也沒有日文頁名", !JSON.stringify(F).includes("宇宙飛船用的") && !/[\u3041-\u3096\u30A1-\u30FA]/.test(JSON.stringify(IX)));
  const A = new Map(J("achievements.json").data.map((a) => [a.id, a])), Q = new Map(J("quests/_index.json").data.map((q) => [q[0], q]));
  push("成就對得到成就頁，門檻遞增", IX.jobs.every((j) => j[3].length >= 6 && j[3].every((a, i) => A.get(a[1])?.desc.includes(`標記${a[0]}種製作筆記中的`) && A.get(a[1]).desc.includes(j[1].slice(0, 2)) && (!i || a[0] > j[3][i - 1][0]))));
  push("頁的解鎖任務都查得到", Object.values(IX.divs).filter((d) => d[2]).every((d) => Q.has(d[2])), Object.values(IX.divs).filter((d) => d[2]).length + " 頁有");
  const m = new Set(J("items-market.json").data.map((r) => r[0])), s = new Set(J("craft-recipes.json").data.map((r) => r[0]));
  push("給連結的都連得過去（市場頁、製作模擬器）", IX.jobs.every((j) => F[j[0]].rec.every((r) => !!(r[6] & 1) === m.has(r[1]) && !!(r[6] & 2) === s.has(r[0]))));
}

// ── ② 頁面 ────────────────────────────────────────
const HTML = R("tools/crafting-log/index.html").replace(/<script[^>]*src=[^>]*><\/script>/g, "").replace(/<link[^>]*>/g, "");
const LS = "ffxiv_crafting_log";
async function open(qs = "", ls = {}) {
  const vc = new VirtualConsole(), errs = [], toasts = [], undo = [], got = [];
  vc.on("jsdomError", (e) => errs.push(String(e.detail || e.message)));
  const w = new JSDOM(HTML, { url: "https://x.test/tools/crafting-log/" + qs, runScripts: "outside-only", virtualConsole: vc }).window;
  Object.entries(ls).forEach(([k, v]) => w.localStorage.setItem(k, v));
  w.fetch = async (u) => { got.push(u); return { ok: true, json: async () => J(u.split("/data/")[1]) }; };
  w.Toast = { show: (t) => toasts.push(t), action: (t, o) => undo.push(o.onClick) };
  w.eval(R("assets/js/my-jobs.js"));
  w.eval(R("tools/crafting-log/crafting-log.js"));
  const wait = (n = 60) => new Promise((r) => setTimeout(r, n)); await wait(150);
  const $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)];
  return { w, $, $$, errs, toasts, undo, got, wait, saved: () => w.localStorage.getItem(LS) };
}
const pages8 = cut(F[8]), P = F[8].pages[3][0], ids = pages8[P].map((r) => r[0]);
{
  const p = await open("?job=8&page=" + P);
  push("開頁沒有錯誤，只載選到的職業", !p.errs.length && p.$$(".job").length === 8 && p.got.filter((u) => /\/\d+\.json/.test(u)).length === 1, p.errs[0] || p.got.length + " 個檔");
  push("  頁的順序與遊戲相同，選到的那一頁攤開", p.$$(".rc").map((x) => +x.dataset.id).join() === ids.join() && p.$('.pg[aria-current="true"]').dataset.page == P);
  push("  左邊一欄與窄螢幕的選單是同一份", p.$$(".pg").map((x) => x.dataset.page).join() === p.$$("#pageSel option").map((x) => x.value).join());
  p.$("#leftBtn").click(); await p.wait();
  p.$(".rc input").click(); await p.wait();
  push("只看沒做過的：勾一個，那一列留在原地", p.$$(".rc").length === ids.length && p.$(".rc").classList.contains("on") && p.saved() === JSON.stringify({ 8: [ids[0]] }), p.saved());
  push("  數字跟著變（標題、左欄、職業）", p.$("h2 span").textContent.startsWith("1／") && p.$('.pg[aria-current] .pc').textContent.startsWith("1／") && p.$('.job[aria-pressed="true"] .jc').textContent.startsWith("1／"));
  push("  離下一個成就還差幾種", p.$("#ach b").textContent === String(IX.jobs[0][3][0][0] - 1), p.$("#ach").textContent);
  p.$("#allBtn").click(); await p.wait();
  push("整頁勾起來", JSON.parse(p.saved())[8].length === ids.length && p.$("#list").textContent.includes("全部都做過了") && p.$("#allBtn").textContent.includes("取消"));
  p.undo[0](); await p.wait();
  push("  復原只退回這次勾的，原本勾的還在", p.saved() === JSON.stringify({ 8: [ids[0]] }), p.saved());
}
{
  const p = await open("?job=8&page=" + P, { [LS]: JSON.stringify({ 8: [ids[0]], 15: [1, 2, 3] }) });
  const need = new Map(); pages8[P].slice(1).forEach((r) => { for (let i = 0; i < r[5].length; i += 2) need.set(r[5][i], (need.get(r[5][i]) || 0) + r[5][i + 1]); });
  const got = p.$$(".ms li").map((l) => l.querySelector("span").firstChild.textContent.trim() + l.querySelector("b").textContent.replace(/,/g, ""));
  push("素材合計只算沒做過的", got.length === need.size && [...need].every(([id, n]) => got.includes(F[8].item[id][0] + n)), got.length + " 種");
  push("  水晶類排在最後", /碎晶|水晶|晶簇/.test(got.at(-1)) && !/碎晶|水晶|晶簇/.test(got[0]));
  const c = p.$(".cart a").getAttribute("href").split("#craft=")[1].split(",");
  push("  帶去市場頁的不超過製作清單上限", c.length === Math.min(100, ids.length - 1) && c.every((x) => /^\d+:1$/.test(x)) && /MAX_CRAFT_ITEMS = 100;/.test(R("tools/market/market.js")));
  p.w.localStorage.setItem(LS, JSON.stringify({ 8: [ids[0], ids[1]], 15: [1, 2, 3] }));                   // 別的分頁剛勾了第二個
  p.$$(".rc input")[2].click(); await p.wait();
  push("別的分頁勾的、別的職業的都不會被蓋掉", p.saved() === JSON.stringify({ 8: [ids[0], ids[1], ids[2]].sort((a, b) => a - b), 15: [1, 2, 3] }), p.saved());
  p.$("#q").value = "木材"; p.$("#q").dispatchEvent(new p.w.Event("input")); await p.wait(250);
  const want = F[8].rec.filter((r) => F[8].item[r[1]][0].includes("木材")).length;
  push("搜尋跨頁找，標出在哪一頁", p.$$(".rc").length === want && p.$(".rc .lv").innerHTML.includes("<br>") && !p.$("#allBtn"), want + " 個");
}
{
  const p = await open("?job=99&page=x", { [LS]: "[壞掉" });
  push("存檔壞掉、網址亂打：照常顯示、講出來", !p.errs.length && p.$$(".rc").length > 0 && p.toasts.length === 1);
  p.$(".rc input").click(); await p.wait();
  push("  勾選不會覆蓋壞掉的存檔，勾也退回去", p.saved() === "[壞掉" && !p.$(".rc input").checked && p.toasts.length === 2);
}
push("nav.js 與首頁都登記", /tools\/crafting-log\//.test(R("assets/js/nav.js")) && /href="tools\/crafting-log\/"[^>]*data-added="\d{4}-\d\d-\d\d"/.test(R("index.html")));

let fail = 0;
for (const [n, ok, d] of results) { if (!ok) fail++; console.log(`${ok ? "✓" : "✗"} ${n}${d ? "　" + d : ""}`); }
console.log(`\n${results.length - fail}/${results.length} 通過`);
process.exit(fail ? 1 : 0);
