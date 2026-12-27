#!/usr/bin/env node
/* 首頁回歸（2026-12-27）。首頁是「先選目的、再選工具」：10 個入口、8 句情境、搜尋、最近使用、進度備份。
   改完 index.html、assets/js/nav.js 的 TOOLS／CATS，或新增／移除工具頁後必跑。
   最重要的是 ①：首頁的分類與頂列搜尋面板（nav.js）是兩份，少一張卡、放錯類都不會報錯，只會找不到。 */
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM, VirtualConsole } from "./lib/jsdom.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => readFileSync(join(ROOT, f), "utf8");
const HTML = read("index.html"), NAV = read("assets/js/nav.js"), THEME = read("assets/js/theme.js");
let fail = 0, n = 0;
const push = (name, ok, detail = "") => { n++; if (!ok) fail++; console.log(`${ok ? "✓" : "✗"} ${name}${!ok && detail ? "　→ " + detail : ""}`); };
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

/** 開一次首頁。inline script 照跑、外部檔不載；nav 為真時另外把 nav.js 跑起來 */
async function open(hash = "", { nav = true, ls = {} } = {}) {
  const errors = [], vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Not implemented|Could not load/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(HTML, {
    url: "https://seagod99.github.io/" + hash, runScripts: "dangerously", virtualConsole: vc, pretendToBeVisual: true,
    beforeParse(w) {
      for (const [k, v] of Object.entries(ls)) w.localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v));
      w.Element.prototype.scrollIntoView = function () { w.__scrolled = this.id; };
      w.fetch = () => Promise.reject(new Error("offline"));
      w.eval(THEME.match(/window\.SGT_fold = function[^\n]*/)[0]);
      w.__SGT_ROOT__ = "./";
    },
  });
  const w = dom.window, d = w.document;
  if (nav) w.eval(NAV);
  await tick();
  const vis = (el) => { for (let e = el; e && e.nodeType === 1; e = e.parentElement) if (w.getComputedStyle(e).display === "none") return false; return true; };
  const type = (q) => { const i = d.getElementById("hubSearch"); i.value = q; i.dispatchEvent(new w.Event("input", { bubbles: true })); };
  const key = (k, extra = {}) => d.getElementById("hubSearch").dispatchEvent(new w.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...extra }));
  const click = (el, extra = {}) => el.dispatchEvent(new w.MouseEvent("click", { bubbles: true, cancelable: true, ...extra }));
  const groups = () => [...d.querySelectorAll(".tool-group")].filter(vis).map((g) => g.dataset.cat);
  return { w, d, vis, type, key, click, groups, errors, $: (s) => d.querySelector(s), $$: (s) => [...d.querySelectorAll(s)] };
}

// ── ① 首頁與 nav.js 是同一套 ─────────────────────────────────────────────
const P = await open();
const TOOLS = P.w.SGT_TOOLS, CATS = P.w.SGT_CATS;
const strip = (s) => s.replace(/外部網站 ↗|（[^）]*）/g, "").replace(/\s+/g, " ").trim();
const cards = P.$$(".tool-group .tool-card").map((c) => ({ href: c.getAttribute("href"), cat: c.closest(".tool-group").dataset.cat, title: strip(c.querySelector(".card-title").textContent), desc: c.querySelector(".card-desc").textContent.trim(), el: c }));
{
  const byHref = new Map(cards.map((c) => [c.href, c]));
  push("① 每張卡只出現一次", byHref.size === cards.length, cards.map((c) => c.href).filter((h, i, a) => a.indexOf(h) !== i).join("、"));
  const miss = TOOLS.filter((t) => !byHref.has(t.p || t.u)).map((t) => t.n), extra = cards.filter((c) => !TOOLS.some((t) => (t.p || t.u) === c.href)).map((c) => c.title);
  push(`  nav.js 的 ${TOOLS.length} 個工具首頁都有卡片，沒有多出來的`, !miss.length && !extra.length, `首頁少 ${miss.join("、")}；nav 少 ${extra.join("、")}`);
  const badCat = TOOLS.filter((t) => byHref.get(t.p || t.u)?.cat !== t.c).map((t) => `${t.n}：nav ${t.c}／首頁 ${byHref.get(t.p || t.u)?.cat}`);
  push("  每個工具在兩邊屬於同一類", !badCat.length, badCat.join("、"));
  const badName = TOOLS.filter((t) => byHref.get(t.p || t.u)?.title !== strip(t.n)).map((t) => `${t.n}／${byHref.get(t.p || t.u)?.title}`);
  push("  名稱兩邊相同", !badName.length, badName.join("、"));
  const label = CATS.map((c) => c.k + c.label.replace(/^\S+\s/, "")).join("|");
  const goals = P.$$(".goal").map((g) => g.dataset.cat + g.querySelector(".goal-name").textContent.replace(g.querySelector(".goal-emoji").textContent, "").trim()).join("|");
  const secs = P.$$(".tool-group").map((g) => g.dataset.cat + g.querySelector(".section-title").textContent.trim()).join("|");
  push("  分類的鍵、名稱、順序：nav.js＝入口＝區塊", label === goals && label === secs, [label, goals, secs].join("\n     "));
  push("  入口的連結指得到那一類", P.$$(".goal").every((g) => P.d.getElementById(g.getAttribute("href").slice(1))?.dataset.cat === g.dataset.cat));
  const order = TOOLS.map((t) => t.c), runs = order.filter((c, i) => c !== order[i - 1]);
  push("  nav.js 同一類的工具排在一起（不然面板會重複印分類標題）", runs.length === new Set(runs).size, runs.join(" "));
  const big = CATS.map((c) => [c.label, cards.filter((x) => x.cat === c.k).length]).filter(([, k]) => k > 13 || k < 2);
  push("  沒有一類超過 13 個（再多就該拆，不然又回到一面卡片牆）", !big.length, big.join("、"));
  push("  站內頁都存在、每張卡都有說明", cards.every((c) => c.desc && (/^https:/.test(c.href) || existsSync(join(ROOT, c.href, "index.html")))), cards.filter((c) => !c.desc).map((c) => c.title).join("、"));
}
// ── ② 情境句子 ─────────────────────────────────────────────────────────
{
  const bad = P.$$(".ask-list a").filter((a) => cards.find((c) => c.href === a.getAttribute("href"))?.title !== a.querySelector(".ask-t").textContent.trim()).map((a) => a.textContent.trim());
  push(`② 情境 ${P.$$(".ask-list a").length} 句都連到存在的工具，寫的工具名與卡片相同`, P.$$(".ask-list a").length >= 6 && !bad.length, bad.join("、"));
}
// ── ③ 顯示哪一塊 ────────────────────────────────────────────────────────
{
  push("③ 剛打開只有入口，沒有攤開任何一類", P.groups().length === 0 && P.vis(P.$("#goals")) && P.vis(P.$("#ask")) && !P.vis(P.$("#hubResults")), P.groups().join());
  push("  全部數量由卡片數算", P.$("#allLink").textContent.includes(` ${cards.length} `) && !/全部 \d+ 個工具/.test(HTML), P.$("#allLink").textContent);
  const g = P.$('.goal[data-cat="gear"]');
  P.click(g);
  push("  點一類只展開那一類，並標出選了哪個", P.groups().join() === "gear" && g.getAttribute("aria-current") === "true" && P.$$(".goal[aria-current]").length === 1 && P.w.location.hash === "#g-gear" && !P.vis(P.$("#ask")));
  push("  焦點移到那一類的標題", P.d.activeElement === P.$("#g-gear .section-title"));
  P.click(P.$('.goal[data-cat="craft"]'));
  push("  換一類就換過去", P.groups().join() === "craft");
  P.w.history.back(); await tick(60);
  push("  上一頁回到前一類", P.groups().join() === "gear" && P.w.location.hash === "#g-gear", P.groups().join() + P.w.location.hash);
  P.click(P.$('.goal[data-cat="gear"]'));
  push("  再點一次同一類就收起，網址的 # 也拿掉", P.groups().length === 0 && P.w.location.hash === "" && P.vis(P.$("#ask")));
  P.click(P.$("#allLink"));
  push("  看全部：每一類都在", P.groups().length === CATS.length && P.$("#allLink").textContent.includes("收起"));
  P.click(P.$("#allLink"));
  push("  再按一次收起", P.groups().length === 0);
  const before = P.w.location.hash; P.click(g, { ctrlKey: true });
  push("  按著 Ctrl 點（開新分頁）不攔", P.w.location.hash === before && P.groups().length === 0);
  const D = await open("#g-collect"), A = await open("#all"), X = await open("#g-nothing");
  push("  帶 #g-collect 進來直接是那一類；#all 是全部；不認得的回到入口", D.groups().join() === "collect" && A.groups().length === CATS.length && X.groups().length === 0 && X.$("body").dataset.view === "home");
  const raw = new JSDOM(HTML).window, off = [...raw.document.querySelectorAll(".tool-card")].filter((c) => { for (let e = c; e && e.nodeType === 1; e = e.parentElement) if (raw.getComputedStyle(e).display === "none") return true; return false; });
  push(`  沒有 JS 時 ${cards.length} 張卡都看得到`, off.length === 0, `${off.length} 張被藏`);
}
// ── ④ 搜尋 ────────────────────────────────────────────────────────────
{
  const S = await open("#g-gear"), titles = () => S.$$("#hubCards .card-title").map((x) => strip(x.textContent));
  S.type("triple triad");
  push("④ 打英文搜得到（吃 nav.js 的關鍵字）", titles().includes("幻卡追蹤"), titles().join());
  S.type("採集");
  push("  名稱開頭相符的排最前面", titles()[0].startsWith("採集") && titles().length > 3, titles().join());
  push("  搜尋時入口與各類都讓開", S.groups().length === 0 && !S.vis(S.$("#goals")) && S.vis(S.$("#hubResults")));
  S.type("裝備 查詢");
  push("  兩個詞要都命中", titles()[0] === "裝備查詢與比較", titles().join());
  const all = TOOLS.filter((t) => { S.type(strip(t.n)); return strip(t.n) !== titles()[0]; }).map((t) => t.n);
  push("  每個工具打全名都排第一", !all.length, all.join("、"));
  let went = null; S.d.addEventListener("click", (e) => { const a = e.target.closest("#hubCards a"); if (a) { went = a.getAttribute("href"); e.preventDefault(); } });
  S.type("天氣"); S.key("Enter", { isComposing: true });
  push("  選字中的 Enter 不送出", went === null);
  S.key("Enter"); push("  Enter 開第一個", went === "tools/weather/", String(went));
  S.type("沒有這種東西xyz");
  push("  找不到時講出來，並給下一步", S.$$("#hubCards *").length === 0 && S.$("#hubStatus").textContent.includes("沒有這種東西xyz") && S.vis(S.$("#hubMore")));
  S.click(S.$("#hubMore"));
  push("  「在坐騎、任務…裡找」把字帶進頂列的面板", S.$("#sgt-nav-overlay.open") && S.$("#sgt-nav-input").value === "沒有這種東西xyz" && S.$("#sgt-nav-list").textContent.includes("沒有這種東西xyz"));
  S.key("Escape");
  push("  Esc 清掉，回到原本那一類", S.$("#hubSearch").value === "" && S.groups().join() === "gear" && S.$("#hubSearchClear").hidden);
  const xss = '<img src=x onerror="window.__x=1">'; S.type(xss);
  push("  搜尋字原樣當文字", !S.$("#hubResults img") && S.$("#hubStatus").textContent.includes(xss));
  const N = await open("", { nav: false }); N.type("坐騎");
  push("  nav.js 還沒載到也能搜名稱", N.$("#hubCards .card-title")?.textContent === "坐騎收藏追蹤" && !N.errors.length, N.errors.join());
}
// ── ⑤ 頂列的搜尋鈕 ──────────────────────────────────────────────────────
{
  const T = await open(); T.click(T.$(".sgt-tb-search"));
  push("⑤ 頂列搜尋鈕開出來是空的（不會把滑鼠事件當成字）", T.$("#sgt-nav-input").value === "" && T.$$(".sgt-nav-cat").length === CATS.length, T.$("#sgt-nav-input").value);
}
// ── ⑥ 最近使用、備份 ─────────────────────────────────────────────────────
{
  const at = (l) => ({ ffxiv_recent_tools: l.map((p) => ({ p, at: 1 })) });
  const R = await open("", { ls: at(["tools/market/", "tools/gone/", "minions/"]) });
  push("⑥ 最近使用照順序列，下架的略過", R.vis(R.$("#recentBar")) && R.$$("#recentChips a").map((a) => a.getAttribute("href")).join() === "tools/market/,minions/");
  const E = await open("", { ls: { ffxiv_recent_tools: "{壞掉" } });
  push("  沒用過或紀錄壞掉就不顯示，也不出錯", !P.vis(P.$("#recentBar")) && !E.vis(E.$("#recentBar")) && !E.errors.length && E.$$(".goal").length === CATS.length, E.errors.join());
  const order = P.$("#goals").compareDocumentPosition(P.$("#progressDash")) & 4;
  push("  進度備份一直在，排在工具後面", P.vis(P.$("#pdExportBtn")) && P.vis(P.$("#pdImportBtn")) && !!order);
}
push("⑦ 沒有回來的東西：「新」「可用」徽章、建設中公告", !/card-badge|badge-new|badge-ready|wip-banner/.test(HTML));
push("⑧ 沒有程式錯誤", !P.errors.length, P.errors.join("；"));

console.log(`\n${n - fail}/${n} 通過`);
process.exit(fail ? 1 : 0);
