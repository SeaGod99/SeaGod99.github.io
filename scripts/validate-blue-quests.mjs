// 藍色任務清單回歸 — 改完 tools/blue-quests/、data/blue-quests.json 或 build-blue-quests.mjs 必跑。
//
// 最重要的四件：
// ① 主線條件（m）＝前置往前追到底的結果（「任一」取最早、「全部」取最晚），錯了會把接不到的列成可以接。
// ② 「做過了」往前推時，「任一」的前置不能推——不知道做的是哪一個。
// ③ 推出來的不寫進存檔；存檔壞掉不覆蓋。
// ④ 章節名要對：全球版重編過 JournalGenre，2026-12-26 之前任務查詢頁有 4,000 多個任務的章節是錯的。
//
// 需要 jsdom：npm i jsdom --no-save
// 執行（repo 根目錄）：node scripts/validate-blue-quests.mjs

import { JSDOM, VirtualConsole } from "./lib/jsdom.mjs";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const R = (f) => readFileSync(join(ROOT, f), "utf8");
const J = (f) => JSON.parse(R("data/" + f));
const results = [];
const push = (n, ok, d = "") => results.push([n, ok, d]);

const DB = J("blue-quests.json"), MSQ = J("msq.json").data, pos = new Map(MSQ.map((q, i) => [q.id, i]));
const all = new Map([...DB.data, ...DB.aux].map((o) => [o.id, o])), by = (n) => DB.data.find((o) => o.n === n);
const QI = J("quests/_index.json"), site = new Map(QI.data.map((r) => [r[0], r]));

// ── ① 資料 ────────────────────────────────────────
{
  push("藍色任務都在任務查詢頁裡，名稱與等級相同（漏跑會紅）", DB.data.length > 950 && DB.data.every((o) => site.has(o.id) && site.get(o.id)[1].replace(/[\uE000-\uF8FF]/g, "").trim() === o.n && site.get(o.id)[2] === o.lv) && DB.patch === J("_meta.json").gamePatch, DB.data.length + " 個");
  push("  主線任務不混進來、沒有重複", !DB.data.some((o) => pos.has(o.id)) && all.size === DB.data.length + DB.aux.length);
  push("  前置都查得到（主線或本頁的任務）", [...all.values()].every((o) => (o.p || []).every((p) => pos.has(p) || all.has(p))));
  // 自己重算一次主線條件
  const memo = new Map();
  const need = (id, path = []) => {
    if (pos.has(id)) return pos.get(id);
    if (memo.has(id)) return memo.get(id);
    if (path.includes(id)) return -1;
    const o = all.get(id), v = (o.p || []).map((p) => need(p, [...path, id])), r = v.length ? (o.any ? Math.min(...v) : Math.max(...v)) : -1;
    memo.set(id, r);
    return r;
  };
  const bad = DB.data.filter((o) => (o.m ? pos.get(o.m) : -1) !== need(o.id));
  push("主線條件＝前置追到底的結果", !bad.length, bad.slice(0, 3).map((o) => o.n).join("、"));
  const T = { "決鬥！九宮幻卡": "前往遊樂園", "聖劍天佑女王": null };
  push("  幻卡的前置是「前往遊樂園」", by("決鬥！九宮幻卡").p.some((p) => all.get(p)?.n === T["決鬥！九宮幻卡"]));
  // 章節（④）：拿名字裡看得出來的核對
  const g = (o) => (o.g == null ? "" : DB.genres[o.g]);
  const gc = DB.data.filter((o) => /（(黑渦團|雙蛇黨|不滅隊)）$/.test(o.n) && /團任務|黨任務|隊任務/.test(g(o)));
  push("章節對得上：軍隊任務的章節＝名字裡的軍隊", gc.length >= 12 && gc.every((o) => g(o).startsWith(o.n.match(/（(.+)）$/)[1])), gc.length + " 個");
  const siteG = (n) => { const r = QI.data.find((x) => x[1].replace(/[\uE000-\uF8FF]/g, "").trim() === n); return r && r[4] >= 0 ? QI.genres[r[4]] : ""; };
  push("  任務查詢頁也對：園藝師的任務在園藝師底下", siteG("首席園藝師弗弗茶") === "園藝師任務" && siteG("招募冒險者") !== "支線任務：庫爾札斯", siteG("首席園藝師弗弗茶"));
  const tiers = DB.data.filter((o) => (o.u || []).some((u) => u[0] === "duty" && /^(伊甸|萬魔殿|巴哈姆特|亞歷山大)(?!零式)/.test(u[1])));
  push("  大型任務的章節與副本名同一個系列", tiers.length > 30 && tiers.filter((o) => g(o) && !/外傳/.test(g(o))).every((o) => o.u.some((u) => u[1].startsWith(g(o).slice(0, 2)))), tiers.length + " 個");
  // 解鎖什麼
  const duty = new Map(J("dungeons.json").data.map((d) => [d.id, d.name])), rou = J("roulettes.json").duties;
  push("開啟的副本與隨機任務頁同一套", DB.data.every((o) => (o.u || []).every((u) => u[0] !== "duty" || duty.get(u[2]) === u[1])) && Object.entries(rou).filter(([, d]) => d[3] && by(d[4])).every(([id, d]) => (all.get(d[3])?.u || []).some((u) => u[0] === "duty" && u[2] === +id)));
  const emo = new Map(J("emotes.json").data.map((e) => [e.id, e.name])), badE = DB.data.flatMap((o) => o.u || []).filter((u) => u[0] === "emote" && emo.get(u[2]) !== u[1]);
  push("  表情連結對得到表情頁的同一個", !badE.length, badE.map((u) => u[1]).join("、"));
  const cur = new Map(J("aether-currents.json").zones.flatMap((z) => z.currents.map((c) => [c.id, [z.zone, c.questId]])));
  const w = DB.data.flatMap((o) => (o.u || []).filter((u) => u[0] === "wind" && u[2]).map((u) => [o.id, u]));
  push("  風脈泉對得到風脈泉頁的同一個", w.length > 90 && w.every(([id, u]) => cur.get(u[2])?.[1] === id && cur.get(u[2])[0] === u[1]), w.length + " 個");
  const one = DB.data.filter((o) => o.x && !o.x.every((x) => all.get(x)?.x?.includes(o.id))).map((o) => o.n);
  push("  互斥除了兩個單向的以外都是雙向", one.sort().join() === ["冒險者們的無人島", "古代亞拉戈文明的遺產"].sort().join(), one.join("、"));
  push("  沒有遊戲圖示的私用區字元", !/[\uE000-\uF8FF]/.test(JSON.stringify(DB)));
}

// ── ② 頁面 ────────────────────────────────────────
const HTML = R("tools/blue-quests/index.html").replace(/<script[^>]*src=[^>]*><\/script>/g, "").replace(/<link[^>]*>/g, "");
async function open(qs = "", ls = {}) {
  const vc = new VirtualConsole(), errs = [], toasts = [];
  vc.on("jsdomError", (e) => errs.push(String(e.detail || e.message)));
  const dom = new JSDOM(HTML, { url: "https://x.test/tools/blue-quests/" + qs, runScripts: "outside-only", virtualConsole: vc });
  const w = dom.window;
  Object.entries(ls).forEach(([k, v]) => w.localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v)));
  w.fetch = async (u) => ({ ok: true, json: async () => J(u.split("/data/")[1]) });
  w.Toast = { show: (t) => toasts.push(t), action: (t, o) => toasts.push([t, o]) };
  w.eval(R("tools/blue-quests/blue-quests.js"));
  await new Promise((r) => setTimeout(r, 150));
  const $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)];
  return { w, $, $$, errs, toasts, n: (s) => +$(`[data-st="${s}"] b`).textContent, saved: () => w.localStorage.getItem("ffxiv_blue_quests"), row: (o) => $(`.q[data-id="${o.id}"]`), type: (t) => { $("#q").value = t; $("#q").dispatchEvent(new w.Event("input")); } };
}
const last = (g) => MSQ.filter((q) => q.genre === g).pop().id;
{
  const p = await open();
  push("沒設主線進度：看全部，並請人去設", !p.errs.length && p.$('[data-st="all"]').getAttribute("aria-pressed") === "true" && /先告訴這一頁主線做到哪/.test(p.$("#msq").textContent) && p.n("all") === DB.data.length, p.errs[0] || "");
  push("  各狀態加起來＝全部", ["now", "chain", "msq", "done"].reduce((s, k) => s + p.n(k), 0) === DB.data.length);
  const e = await open("", { ffxiv_msq_at: String(MSQ[MSQ.length - 1].id) });
  push("主線全破：沒有「主線還沒到」的，預設看可以接的", e.n("msq") === 0 && e.$('[data-st="now"]').getAttribute("aria-pressed") === "true");
  const at = last(3), a = await open("?st=msq", { ffxiv_msq_at: String(at) });
  push("做到蒼天：主線條件剛好在那之後的才算沒到", a.n("msq") === DB.data.filter((o) => o.m && pos.get(o.m) > pos.get(at)).length, a.n("msq") + " 個");
}
{
  // 一條鏈：勾後面的，前面的一起算做過，但只存自己勾的
  const o = DB.data.find((x) => x.p?.length === 1 && all.get(x.p[0])?.k && all.get(x.p[0]).p?.length === 1 && all.get(all.get(x.p[0]).p[0])?.k);
  const p1 = all.get(o.p[0]), p2 = all.get(p1.p[0]), p = await open("?st=all", { ffxiv_msq_at: String(MSQ[MSQ.length - 1].id) });
  p.type(o.n);
  p.row(o).querySelector("input").click();
  push("勾一個：只有它寫進存檔", p.saved() === JSON.stringify([o.id]), o.n);
  p.type(p2.n);
  push("  前面的任務推成做過，而且不能取消", p.row(p2).querySelector("input").checked && p.row(p2).querySelector("input").disabled);
  p.toasts[0][1].onClick();
  push("  復原：存檔與推出來的都回去", p.saved() === "[]" && !p.row(p2).querySelector("input").checked);
  // 任一前置：不推
  const any = DB.data.find((x) => x.any && x.p.some((i) => !pos.has(i) && all.get(i).k));
  if (any) {
    const q = await open("?st=all", { ffxiv_blue_quests: [any.id] }), pre = any.p.map((i) => all.get(i)).find((x) => x?.k);
    q.type(pre.n);
    push("  「任一個就好」的前置不推", !q.row(pre).querySelector("input").checked, any.n + " ← " + pre.n);
  }
}
{
  // 前面還有任務：說得出先做哪一個，而且那一個現在真的能做
  const p = await open("?st=chain", { ffxiv_msq_at: String(MSQ[MSQ.length - 1].id) }), b = p.$(".did"), id = +b.dataset.did, li = b.closest(".q"), before = p.n("chain");
  push("前面還有任務的：指出現在就能做的那一個", (all.get(id).p || []).every((x) => pos.has(x) || false) || !all.get(id).p, all.get(id).n);
  b.click();
  push("  按「做過了」就往前推一格", JSON.parse(p.saved()).join() === String(id) && p.n("chain") <= before, li.querySelector(".nm").textContent);
}
{
  const o = DB.data.find((x) => (x.u || []).some((u) => u[0] === "duty") && !x.x), d = o.u.find((u) => u[0] === "duty")[2];
  const wq = DB.data.find((x) => (x.u || []).some((u) => u[0] === "wind" && u[2])), c = wq.u.find((u) => u[0] === "wind")[2];
  const p = await open("?st=all", { ffxiv_duty_unlocked: [d], ffxiv_aether_currents_unlocked: ["ac:" + c] });
  p.type(o.n); const a = p.row(o).querySelector("input").checked; p.type(wq.n);
  push("隨機任務頁勾的副本、風脈泉頁勾的任務算做過，不寫進存檔", a && p.row(wq).querySelector("input").checked && p.saved() === null, o.n + "、" + wq.n);
  const x = DB.data.find((y) => y.x?.length === 2), g = await open("?st=done", { ffxiv_blue_quests: [x.id] });
  push("三選一的：做了一個，其他的說不能接", x.x.every((i) => /不能接/.test(g.row(all.get(i))?.textContent || "")), x.n);
}
{
  const p = await open("?st=x&k=y&s=z", { ffxiv_blue_quests: "{壞掉", ffxiv_msq_at: "123" });
  push("存檔與網址壞掉：照常顯示、講出來", !p.errs.length && p.$$(".q").length > 0 && p.toasts.length === 1, p.toasts[0]);
  p.$(".q input").click();
  push("  勾選不會覆蓋壞掉的存檔", p.saved() === "{壞掉" && p.toasts.length === 2);
  p.$('[data-st="all"]').click();
  p.$("#more").click();
  push("  再顯示 80 個", p.$$(".q").length === 160);
  p.type("沒有這種任務");
  push("  搜不到就說找不到", /找不到符合的任務/.test(p.$("#out").textContent) && p.w.location.search.includes("q="));
  p.type("九宮幻卡");
  push("  解鎖的東西也搜得到", p.$$(".q").some((e) => /決鬥！九宮幻卡/.test(e.textContent)));
}
{
  push("nav.js 與首頁都登記", /tools\/blue-quests\//.test(R("assets/js/nav.js")) && /href="tools\/blue-quests\/"[^>]*data-added="\d{4}-\d\d-\d\d"/.test(R("index.html")));
  const js = R("tools/blue-quests/blue-quests.js");
  push("讀的存檔鍵是那三頁真的在寫的", /var LS = 'ffxiv_msq_at'/.test(R("tools/msq/index.html")) && /var LS = 'ffxiv_duty_unlocked'/.test(R("tools/roulettes/roulettes.js")) && /storageKey: 'ffxiv_aether_currents_unlocked'/.test(R("tools/aether-currents/index.html")) && /return 'ac:' \+ c\.id/.test(R("tools/aether-currents/index.html")) && ["ffxiv_msq_at", "ffxiv_duty_unlocked", "ffxiv_aether_currents_unlocked"].every((k) => js.includes(k)));
  const tools = DB.data.flatMap((o) => o.u || []).filter((u) => u[0] === "sys" && u[2]).map((u) => u[2]);
  push("連過去的頁都在、認得這些參數", tools.every((t) => { try { return R(t.slice(1) + "index.html").length > 0; } catch { return false; } }) && /p\.get\('id'\)/.test(R("tools/quest-finder/index.html")) && /get\('tribe'\)/.test(R("tools/beast-tribes/index.html")));
}

let fail = 0;
for (const [n, ok, d] of results) { if (!ok) fail++; console.log(`${ok ? "✓" : "✗"} ${n}${d ? "　" + d : ""}`); }
console.log(`\n${results.length - fail}/${results.length} 通過`);
process.exit(fail ? 1 : 0);
