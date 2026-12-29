// 房屋實景圖鑑回歸 — 改完 tools/house-gallery/、photo-viewer.js、build-house-photos.mjs、data/house-photos.json、assets/housing/，或重建 furniture.json 後必跑。
//
// 最重要的三件：
// ① 清單上的每一張照片都真的有檔（少一張，畫面只是一塊灰色，不報錯）。
// ② furniture 重建後漏跑 build-house-photos.mjs：新傢俱會安靜地不見，這裡會紅。
// ③「擺出來一模一樣」不可以亂合：同一組要同分類，名稱也要看得出是同一樣東西的不同版本或同一個模型。
//
// 需要 jsdom：npm i jsdom --no-save
// 執行（repo 根目錄）：node scripts/validate-house-gallery.mjs

import { JSDOM, VirtualConsole } from "./lib/jsdom.mjs";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const R = (f) => readFileSync(join(ROOT, f), "utf8"), J = (f) => JSON.parse(R("data/" + f));
const results = [], push = (n, ok, d = "") => results.push([n, ok, d]);
const undelta = (a) => { let at = 0; return a.map((d) => (at += d)); };
const P = J("house-photos.json"), F = J("furniture.json"), ROW = new Map(F.data.map((r) => [r[0], r])), ids = undelta(P.id), has = new Set(ids);
const twin = new Map(P.twins.map((g) => [g[0], g])), all = ids.flatMap((i) => twin.get(i) || [i]), named = (n) => F.data.find((r) => r[1] === n);
const items = (i) => (twin.get(i) || [i]).map((x) => ROW.get(x)), theme = (n) => undelta(P.themes.find((t) => t.n === n).id);

// ── ① 資料與圖檔 ───────────────────────────────────
{
  push("照片清單和傢俱圖鑑是同一版（furniture 重建後漏跑會紅）", P.patch === F.patch && P.patch === J("_meta.json").gamePatch && all.every((i) => ROW.has(i)) && P.count === ids.length, `${ids.length} 張，${all.length} 件`);
  const files = readdirSync(join(ROOT, "assets/housing")), on = new Set(files);
  const lost = ids.filter((i) => !on.has(i + ".avif")), extra = files.filter((f) => !/^\d+\.avif$/.test(f) || !has.has(parseInt(f, 10)));
  push("每一張都真的有檔，也沒有多出來的檔", !lost.length && !extra.length, [...lost, ...extra].slice(0, 5).join("、"));
  const odd = [], seen = new Map(), same = [];
  for (const i of ids) if (on.has(i + ".avif")) {
    const b = readFileSync(join(ROOT, "assets/housing", i + ".avif")), at = b.indexOf("ispe", 0, "latin1"), w = b.readUInt32BE(at + 8), h = b.readUInt32BE(at + 12);
    if (b.toString("latin1", 4, 12) !== "ftypavif" || b.length < 800 || Math.min(w, h) < 110 || Math.max(w, h) > 640) odd.push(i);
    const k = createHash("md5").update(b).digest("hex"); if (seen.has(k)) same.push([seen.get(k), i]); seen.set(k, i);
  }
  push("  每一個檔都是大小正常的 AVIF", !odd.length, odd.slice(0, 5).map((i) => ROW.get(i)[1]).join("、"));
  const bare = (i) => ROW.get(i)[1].replace(/^EX|^複製原畫|海報$|[《》]/g, ""), cross = same.filter(([a, b]) => bare(a) !== bare(b));      // EX 版、海報與原畫本來就是同一張
  push("  沒有兩件不同的東西用到同一張（圖集放錯照片）", !cross.length, cross.slice(0, 4).map((p) => p.map((i) => ROW.get(i)[1]).join("＝")).join("、") || same.length + " 組同圖");
  const flat = P.twins.flat(), mixed = P.twins.filter((g) => g.length < 2 || !has.has(g[0]) || g.slice(1).some((i) => has.has(i)) || new Set(g.map((i) => ROW.get(i)[2])).size > 1);
  push("一模一樣的：每件只在一組、同分類、第一件有照片", new Set(flat).size === flat.length && !mixed.length, `${P.twins.length} 組；` + mixed.slice(0, 3).map((g) => g.map((i) => ROW.get(i)[1]).join("＝")).join("、"));
  const area = F.areas.map((n, a) => [n, F.data.filter((r) => r[2] === a).length, all.filter((i) => ROW.get(i)[2] === a).length]);
  push("每一區都有，內外裝和地毯幾乎全到", area.every((x) => x[2] > 0) && area.filter((x) => /內裝|外裝|地毯/.test(x[0])).every((x) => x[2] >= x[1] * 0.95), area.map((x) => `${x[0]} ${x[2]}/${x[1]}`).join("、"));
  const east = theme("東洋"), nm = [["木製東洋別墅外牆", "東洋"], ["混合製雪峰別墅外牆", "雪峰"], ["石製綠洲別墅外牆", "綠洲"], ["混合製海濱別墅外牆", "海濱"], ["大型陸行鳥外牆", "陸行鳥"]];
  push("樣式對得上：五種房子各抽一面外牆", east.length > 40 && nm.every(([n, t]) => { const r = named(n); return r && theme(t).includes([...twin].find(([, g]) => g.includes(r[0]))?.[0] ?? r[0]); }), P.themes.length + " 種樣式");
}

// ── ② 頁面 ────────────────────────────────────────
const HTML = R("tools/house-gallery/index.html").replace(/<script[^>]*src=[^>]*><\/script>/g, "").replace(/<link[^>]*>/g, "");
async function open(qs, { fail = false } = {}) {
  const vc = new VirtualConsole(), errs = []; vc.on("jsdomError", (e) => errs.push(String(e.detail || e.message)));
  const dom = new JSDOM(HTML, { url: "https://x.test/tools/house-gallery/" + qs, runScripts: "outside-only", virtualConsole: vc, pretendToBeVisual: true }), w = dom.window;
  w.scrollTo = () => {};
  w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  w.HTMLDialogElement.prototype.close = function () { if (!this.hasAttribute("open")) return; this.removeAttribute("open"); this.dispatchEvent(new w.Event("close")); };
  w.fetch = async (u) => (fail ? { ok: false, status: 500 } : { ok: true, json: async () => JSON.parse(R("data/" + u.split("/data/")[1])) });
  w.ItemSources = { getMany: async (l) => new Map(l.map((i) => [i, i % 2 ? [{ t: "兌換", d: "來源" }] : []])), render: (r) => r.map((x) => `<div class="is-row">${x.d}</div>`).join("") };
  for (const f of ["assets/js/photo-viewer.js", "tools/house-gallery/house-gallery.js"]) w.eval(R(f));
  const tick = (ms = 60) => new Promise((r) => setTimeout(r, ms)); await tick(200);
  const $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)];
  return { w, $, $$, errs, tick, ids: () => $$("#out [data-id]").map((a) => +a.dataset.id), q: () => new URLSearchParams(w.location.search), total: () => parseInt($("#cnt").textContent, 10),
    set: (s, v, ev = "change") => { const e = $(s); if (e.type === "checkbox") e.checked = v; else e.value = v; e.dispatchEvent(new w.Event(ev, { bubbles: true })); }, key: (k) => $("#vw").dispatchEvent(new w.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })) };
}
const sub = (n) => F.subs.indexOf(n), wall = (f = () => true) => ids.filter((i) => ROW.get(i)[3] === sub("外牆") && ROW.get(i)[2] === 7 && f(items(i)));
{
  const p = await open(""), cs = p.$$("#pick [data-c]"), ts = p.$$("#pick [data-t]");
  const n = (a) => parseInt(/(\d+) 種/.exec(a.textContent)[1], 10);
  push("開頁：每個分類一格，加起來＝全部照片", !p.errs.length && cs.length === 17 && cs.reduce((s, a) => s + n(a), 0) === ids.length, p.errs[0] || `${cs.length} 類`);
  push("  每一種樣式一格，種數＝資料", ts.length === P.themes.length && ts.every((a) => n(a) === theme(a.dataset.t).length));
  push("  封面都有照片，也沒有兩格用同一張", (() => { const s = p.$$("#pick img").map((i) => i.getAttribute("src")); return s.every((u) => has.has(parseInt(u.split("/").pop(), 10))) && new Set(s).size >= s.length - 2; })());
  cs.find((a) => a.dataset.c === "外牆").click();
  push("點分類：列出全部", p.q().get("c") === "外牆" && p.total() === wall().length && p.ids().length === 60 && p.$("#pick").hidden, p.$("#cnt").textContent);
  p.$('#size [data-z="小型"]').click(); const small = wall((l) => l[0][8].includes("小型"));
  push("  房屋大小：只剩小型的", p.total() === small.length && p.q().get("sz") === "小型" && small.length > 20 && p.ids().every((i) => ROW.get(i)[8].includes("小型")), small.length + " 面");
  p.set("#thm", "東洋"); const a = p.ids();
  push("  再疊樣式", a.length > 0 && a.every((i) => theme("東洋").includes(i) && ROW.get(i)[8].includes("小型")), a.length + " 面");
  p.set("#thm", ""); p.$('#size [data-z=""]').click(); p.set("#mk", true);
  push("  市場板有的", p.total() === wall((l) => l.some((r) => r[5] & 2)).length && p.q().get("mk") === "1");
  p.set("#mk", false); p.set("#cat", "傢俱");
  push("  傢俱沒有房屋大小，改有細分類", p.$("#size").hidden && !p.$("#sub").hidden && p.total() === ids.filter((i) => ROW.get(i)[2] === 0).length);
  p.set("#dye", true); push("  可染色的", p.total() === ids.filter((i) => ROW.get(i)[2] === 0 && items(i).some((r) => r[5] & 1)).length);
  p.set("#dye", false); p.set("#q", "沒有<b>這件", "input");
  push("  查不到：指去傢俱圖鑑（跳脫）", p.$("#out").textContent.includes("沒有符合「沒有<b>這件」") && !p.$("#out b") && p.$('#out a[href^="../furniture/?q="]'));
  p.$("#back").click(); push("  回到全部分類", !p.$("#pick").hidden && p.$("#main").hidden && !p.w.location.search);
}
{
  const p = await open("?t=" + encodeURIComponent("東洋")), heads = p.$$("#out .sec").map((h) => h.firstChild.textContent);
  push("整套看：照分類分段，種數對", heads.length >= 6 && p.total() === theme("東洋").length && heads.includes("外牆") && heads.includes("房頂"), heads.join("、"));
}
{
  const g = P.twins[0], p = await open("?id=" + g[1]);
  push("帶一模一樣的另一件的 id：打開同一張照片，每件都寫怎麼拿", p.$("#vw").open && p.$("#vImg").getAttribute("src").endsWith(`/${g[0]}.avif`) && g.every((i) => p.$(`#vB .same a[href*="item=${i}"]`)) && p.$$("#vB .src").every((e) => !e.textContent.includes("載入中")) && p.$("#vB").textContent.includes(`一模一樣的 ${g.length} 件`), g.map((i) => ROW.get(i)[1]).join("＝"));
  p.$("#vX").click(); await p.tick(); push("  關掉留在同一類", !p.q().get("id") && p.q().get("c") && p.ids().length > 0, p.q().get("c"));
  const list = p.ids(); p.$$("#out [data-id]")[1].click(); await p.tick(); const n0 = p.$("#vN").textContent;
  p.key("ArrowRight"); const third = +p.q().get("id"); p.key("ArrowLeft"); p.key("ArrowLeft"); p.key("ArrowLeft");
  push("  左右鍵照清單翻，到頭就停", n0.startsWith("2 / ") && third === list[2] && +p.q().get("id") === list[0] && p.$("#vL").getAttribute("aria-disabled") === "true", n0);
  const wallNode = p.$("#out ul"); p.w.history.back(); await p.tick(); push("  按上一頁＝關掉大圖，清單不重畫", !p.$("#vw").open && p.$("#out ul") === wallNode && !p.errs.length, p.errs[0]);
}
{
  const r = named("木製東洋別墅外牆"), p = await open("?id=" + r[0]), m = p.$$("#vB .sib [data-to]");
  push("大圖：官方說明、同樣式的其他（先別的分類）、看整套", p.$("#vB .ds").textContent === r[8] && m.length === 12 && new Set(m.slice(0, 6).map((b) => ROW.get(+b.dataset.to)[2] * 100 + ROW.get(+b.dataset.to)[3])).size === 6 && p.$('#vB a[data-t="東洋"]'), m.length + " 件");
  p.$('#vB a[data-t="東洋"]').click(); await p.tick(); push("  看整套：關掉大圖、換成那個樣式", !p.$("#vw").open && p.q().get("t") === "東洋" && !p.q().get("id") && !p.q().get("c") && p.total() === theme("東洋").length);
  const no = F.data.find((x) => !all.includes(x[0])), n = await open("?id=" + no[0]); push("沒有照片的 id、亂的網址：回到分類，不壞", !n.errs.length && !n.$("#vw").open && !n.$("#pick").hidden, no[1]);
  const z = await open("?c=zz&k=1&t=zz&sz=zz&id=x"); push("  亂的網址不會壞", !z.errs.length && !z.$("#pick").hidden && !z.w.location.search);
  const f = await open("", { fail: true }); push("載入失敗講出來", f.$("#load").textContent.startsWith("載入失敗") && !f.$("#load").hidden);
}
{
  const h = R("tools/house-gallery/index.html");
  push("照片出處寫在頁面上（那邊沒有授權條款，不可以拿掉）", (h.match(/ffxiv\.consolegameswiki\.com\/wiki\/Category:Housing_Galleries/g) || []).length === 2);
  push("兩個圖鑑共用大圖與照片牆，沒有各寫一份", ["house-gallery", "weapon-gallery"].every((d) => { const s = R(`tools/${d}/index.html`), j = R(`tools/${d}/${d}.js`); return s.includes("assets/js/photo-viewer.js") && s.includes("assets/css/photo-wall.css") && j.includes("PhotoViewer(") && !j.includes("showModal"); }));
  push("nav.js 與首頁都在", /p: 'tools\/house-gallery\/', c: 'glam'/.test(R("assets/js/nav.js")) && R("index.html").includes('href="tools/house-gallery/" class="tool-card available" data-added="2026-12-30"'));
}

for (const [n, ok, d] of results) console.log(`${ok ? "✓" : "✗"} ${n}${d ? (ok ? `（${d}）` : `：${d}`) : ""}`);
const fail = results.filter((r) => !r[1]).length;
console.log(`\n${results.length - fail}/${results.length} 通過`);
process.exit(fail ? 1 : 0);
