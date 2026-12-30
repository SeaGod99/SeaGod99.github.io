// 幻化配裝圖鑑的頁面回歸 — 改完 tools/glamour/index.html、build_site.py 的 dye_colors.js 那段，或配裝資料重建後必跑。
//
// 把整頁真的跑起來（真的 Bootstrap、真的資料檔）。會壞在哪：
//   ① 小卡：裝備、染劑點了開物品小卡。台服還沒開放的（沒有中文名）給了連結會開出空卡；染劑對錯 id 會開到別的顏色
//   ② 彈窗：上下套之後關不掉（2026-12-27 前就是這樣——show() 對已經開著的彈窗不會有 shown 事件，旗標卡住）、
//      按 ✕ 之後網址還留著 ?id=，重新整理又打開
//   ③ ?item=<id>「有穿這件的配裝」：別頁的物品小卡都連到這裡，數量要等於自己從資料數出來的
//
// 執行（repo 根目錄）：node scripts/validate-glamour-page.mjs

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM, VirtualConsole } from "./lib/jsdom.mjs";
import { ITEM_BITS } from "./build-cross-links.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), ".."), G = join(ROOT, "tools/glamour");
const read = (f) => readFileSync(join(G, f), "utf8"), J = (f) => JSON.parse(readFileSync(join(ROOT, "data", f), "utf8"));
const results = [], push = (n, ok, d = "") => results.push([n, !!ok, String(d)]);
const wait = (n) => new Promise((r) => setTimeout(r, n));

const HTML = read("index.html"), INLINE = [...HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const MAIN = INLINE.reduce((a, b) => (b.length > a.length ? b : a));   // 另外有一小段是開頁先收起篩選條件
const BARE = HTML.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<link[^>]*>/g, "");

/** 開一頁；fail＝哪一份資料載不到 */
async function open(query = "", fail = "") {
  const dom = new JSDOM(BARE, { url: "https://seagod99.github.io/tools/glamour/" + query, runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: new VirtualConsole() });
  const w = dom.window, errs = [];
  await new Promise((r) => (w.document.readyState === "complete" ? r() : w.addEventListener("load", r)));
  w.addEventListener("error", (e) => errs.push(e.message)); w.scrollTo = () => {}; w.fetch = () => Promise.reject(new Error("off"));
  const add = w.document.head.appendChild.bind(w.document.head);
  const run = (code) => { const s = w.document.createElement("script"); s.textContent = code; add(s); };
  w.document.head.appendChild = (el) => {                     // 頁面動態載的資料檔：直接從硬碟給
    if (el.tagName !== "SCRIPT" || !el.getAttribute("src")) return add(el);
    const f = el.getAttribute("src");
    setTimeout(() => { if (f === fail) return el.onerror(); run(read(f)); el.onload(); }, 0);
    return el;
  };
  for (const f of ["vendor/bootstrap/bootstrap.bundle.min.js", "curated_outfits.js", "dye_colors.js", "share-card.js", "mirapri_head.js"]) run(read(f));
  run(MAIN);
  w.document.dispatchEvent(new w.Event("DOMContentLoaded"));
  const E = (c) => w.eval(c);
  for (let i = 0; i < 200 && !E("miraLoaded && setsLoaded && !!ITEM_SRC"); i++) await wait(25);
  await wait(30);
  return { w, E, errs, $: (s) => w.document.querySelector(s), $$: (s) => [...w.document.querySelectorAll(s)] };
}
const { w, E, errs, $, $$ } = await open();
push("頁面跑得起來，三份資料都載完", !errs.length && E("ALL_OUTFITS.length") > 7000 && E("SETS.length") > 2000, errs[0] || `${E("ALL_OUTFITS.length")} 套配裝、${E("SETS.length")} 套官方套裝`);

// ── ① 小卡 ────────────────────────────────────────────
{
  const dyes = J("dyes.json").data, map = JSON.parse(E("JSON.stringify(DYE_ITEMS)")), col = E("Object.keys(DYE_COLORS).length");
  push("① 染色名 → 染劑：一色不少，id 都對", Object.keys(map).length === dyes.length && col === dyes.length && dyes.every((d) => map[d.short] === d.id), `${dyes.length} 色`);
  const shards = {}, has = (id) => ((shards[id >> 10] ??= existsSync(join(ROOT, `data/item-brief/${id >> 10}.json`)) ? J(`item-brief/${id >> 10}.json`) : { d: {} }).d[id]);   // 新版本的 id 還沒有切片
  const all = JSON.parse(E(`JSON.stringify([...ALL_OUTFITS.flatMap(e => outfitPieces(e).filter(p => p && p.iid).map(p => [p.iid, p.zh || ""])), ...SETS.flatMap(s => s.pieces.map(p => [p.id, p.zh || ""]))])`));
  const uniq = [...new Map(all.map((x) => [x[0] + x[1], x])).values()], bad = uniq.filter(([id, zh]) => !!zh !== !!has(id));
  push("  有中文名的裝備小卡都查得到，沒有的都查不到（給不給連結就看這個）", !bad.length, bad.slice(0, 3).map((x) => x.join(" ")).join("、") || `${uniq.length} 種`);

  const i = E(`filtered.findIndex(e => e.type === "mirapri" && e.hasPieceDyes && e.equipments.some(p => p.iid && !p.zh) && e.equipments.some(p => p.zh))`);
  E(`openModal(${i})`); await wait(400);
  const ps = JSON.parse(E(`JSON.stringify(filtered[${i}].equipments)`)), go = $$('#modal a.chip-go[href^="../market/?item="]');
  push("  社群配裝：有中文名的每件都有「詳情」，其他的沒有", i >= 0 && go.length === ps.filter((p) => p.iid && p.zh).length && go.length < ps.length, `${go.length}/${ps.length} 件`);
  push("  連結不擋事件（擋了 nav.js 就攔不到，會整頁跳走）", go.every((a) => !a.hasAttribute("onclick")));
  const dl = $$("#modal .dye-cell a.sgt-ref"), want = ps.flatMap((p) => [p.dye1, p.dye2]).filter((d) => d && d !== "—");
  push("  染劑名都是連結", dl.length === want.length && dl.every((a, k) => a.textContent === want[k] && a.href.endsWith("?item=" + map[want[k]])), `${dl.length} 個`);
  E(`closeModal()`); await wait(400);
  E(`setView("sets")`); const k = E(`filtered.findIndex(e => e.pieces.every(p => p.zh))`); E(`openModal(${k})`); await wait(400);
  push("  官方套裝也有", $$("#modal a.chip-go").length === E(`filtered[${k}].pieces.length`) && k >= 0);
  E(`closeModal()`); await wait(400); E(`setView("outfits")`);
}

// ── ② 彈窗 ────────────────────────────────────────────
{
  const shown = () => $("#modal").classList.contains("show"), q = () => w.location.search;
  E("openModal(0)"); await wait(400);
  push("② 打開：網址記住是哪一套", shown() && /[?&]id=/.test(q()), q());
  $("#close-btn").click(); await wait(400);
  push("  按 ✕：關掉，網址也清掉", !shown() && !/[?&]id=/.test(q()), q());
  E("openModal(0)"); await wait(400); const t = $("#modal-title").textContent; $("#next-btn").click(); await wait(100);
  const moved = $("#modal-title").textContent !== t || E("currentIdx") === 1; $("#close-btn").click(); await wait(400);
  push("  翻到下一套之後，✕ 還是關得掉", moved && !shown() && !/[?&]id=/.test(q()), q());
  E("openModal(0)"); await wait(400); $("#next-btn").click(); await wait(100); E('searchItem("帽")'); await wait(400);
  push("  翻頁之後點裝備名：關掉並改成搜尋", !shown() && E("q") === "帽" && E("filtered.length") < E("ALL_OUTFITS.length"));
  E("resetFilters()"); E("openModal(0)"); await wait(400);
  const dlg = w.document.createElement("dialog"); dlg.setAttribute("open", ""); w.document.body.appendChild(dlg);
  const key = () => w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })); key();
  const still = E("currentIdx") === 0; dlg.remove(); key();
  push("  小卡開著時方向鍵不翻後面的套裝，關掉就恢復", still && E("currentIdx") === 1);
  w.SGT_copy = () => Promise.resolve(false); $("#copy-btn").click(); await wait(20); const no = $("#copy-btn").textContent;
  w.SGT_copy = () => Promise.resolve(true); $("#copy-btn").click(); await wait(20);
  push("  複製清單：沒複製到不打勾", !/✅/.test(no) && /✅/.test($("#copy-btn").textContent));
  E("closeModal()"); await wait(400);
}

// ── ③ 有穿這件的配裝 ───────────────────────────────────
{
  const count = (id) => E(`ALL_OUTFITS.filter(e => outfitPieces(e).some(p => p && Number(p.iid) === ${id})).length`);
  const li = J("links-item.json"), bit = 1 << ITEM_BITS.indexOf("glam"), ids = new Set(); for (let i = 0, id = 0; i < li.d.length; i += 2) { id += li.d[i]; if (li.d[i + 1] & bit) ids.add(id); }
  const page = new Set(JSON.parse(E("JSON.stringify([...itemOutfitIndex().keys()])"))), known = new Set(J("items.json").data.map((x) => x.id));
  const miss = [...ids].filter((i) => !page.has(i)), lost = [...page].filter((i) => known.has(i) && !ids.has(i));
  push("③ 連過來的每一件，這頁真的有人穿；有人穿的也都連得到", ids.size > 5000 && !miss.length && !lost.length, miss.length || lost.length ? `多 ${miss.length}、少 ${lost.length}（漏跑 build-cross-links.mjs）` : `${ids.size} 件`);

  const id = [...ids].find((i) => count(i) >= 3), name = J("items.json").data.find((x) => x.id === id).name;
  E('openModal(0)'); await wait(400); E('q = "zzz"; favOnly = true');
  const a = w.document.createElement("a"); a.href = `https://seagod99.github.io/tools/glamour/?item=${id}`; w.document.body.appendChild(a); a.click(); await wait(500);
  push("  小卡的「看玩家怎麼搭」：不重載，關彈窗、清掉先前的條件、套上這一件", E("filtered.length") === count(id) && !$("#modal").classList.contains("show") && w.location.search === "?item=" + id, `${name}：${E("filtered.length")} 套`);
  push("  條件看得到、寫得出名稱", !$("#item-filter-chip").classList.contains("d-none") && $("#item-filter-chip").textContent === "有穿：" + name, $("#item-filter-chip").textContent);
  $("#item-filter-chip").click();
  push("  點一下清除", E("filtered.length") === E("ALL_OUTFITS.length") && !/item=/.test(w.location.search));

  const b = await open("?item=" + id);
  push("  直接開網址：一樣的結果，名稱載完會補上", b.E("filtered.length") === count(id) && b.$("#item-filter-chip").textContent === "有穿：" + name && b.w.location.search === "?item=" + id);
  const c = await open("?item=2");
  push("  沒有人穿的：說清楚，不是空白", /沒有人穿這一件/.test(c.$("#outfit-grid").textContent));
  const d = await open("?item=" + id, "mirapri_outfits.js");
  push("  社群配裝載不到時講出來，不說成「沒有人穿」", /沒有載到/.test(d.$("#outfit-grid").textContent), d.$("#outfit-grid").textContent.trim().slice(0, 20));
}

for (const [n, ok, d] of results) console.log(`${ok ? "✓" : "✗"} ${n}${d ? (ok ? `（${d}）` : `：${d}`) : ""}`);
const fail = results.filter((r) => !r[1]).length;
console.log(`\n${results.length - fail}/${results.length} 通過`);
process.exit(fail ? 1 : 0);
