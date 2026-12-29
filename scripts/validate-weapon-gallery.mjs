// 武器圖鑑回歸 — 改完 tools/weapon-gallery/、look-data.js、data/weapon-photos.json、assets/weapons/，或重建 look-alikes 後必跑。
//
// 最重要的三件：
// ① 清單上的每一張照片都真的有檔（少一張，畫面只是一塊灰色，不報錯），而且沒有兩種不同的外觀共用同一張。
// ② look-alikes 重建後漏跑 build-weapon-photos.mjs：新武器會安靜地不見，這裡會紅。
// ③ 大圖的上一把／下一把照目前的篩選結果翻；關掉大圖、按上一頁都要回到原本的位置。
//
// 需要 jsdom：npm i jsdom --no-save
// 執行（repo 根目錄）：node scripts/validate-weapon-gallery.mjs

import { JSDOM, VirtualConsole, KIT } from "./lib/jsdom.mjs";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const R = (f) => readFileSync(join(ROOT, f), "utf8"), J = (f) => JSON.parse(R("data/" + f));
const results = [], push = (n, ok, d = "") => results.push([n, ok, d]);
const undelta = (a) => { let at = 0; return a.map((d) => (at += d)); };

const P = J("weapon-photos.json"), L = J("look-alikes.json");
const w0 = {}; new Function("window", KIT)(w0); new Function("window", R("tools/look-alikes/look-data.js"))(w0); new Function("window", R("assets/js/official-terms.js"))(w0);
const { shapes, byId } = w0.LookData.unpack(L), ids = undelta(P.id), has = new Set(ids), OT = w0.OfficialTerms;
const looks = shapes.filter((s) => P.pages[s.cat]).flatMap((s) => s.looks), photoOf = (l) => l.find((x) => has.has(x.id))?.id;
const named = (n) => Object.values(byId).find((x) => x.name === n);

// ── ① 資料與圖檔 ───────────────────────────────────
{
  push("照片清單和同外觀資料是同一版（look-alikes 重建後漏跑會紅）", P.patch === L.patch && P.patch === J("_meta.json").gamePatch && ids.every((i) => byId[i]) && P.count === ids.length, `${ids.length} 張`);
  const twice = looks.filter((l) => l.filter((x) => has.has(x.id)).length > 1);
  push("  一種外觀只有一張，而且都是武器或主工具", !twice.length && ids.every((i) => P.pages[byId[i].shape.cat]), twice.slice(0, 3).map((l) => l[0].name).join("、"));
  const none = looks.filter((l) => !photoOf(l));
  push("  99% 以上的外觀有照片", none.length < looks.length * 0.01, `${looks.length - none.length}/${looks.length}；沒有的多半是舊版遺留的「過期」武器`);
  const files = readdirSync(join(ROOT, "assets/weapons")), on = new Set(files);
  const lost = ids.filter((i) => !on.has(i + ".avif")), extra = files.filter((f) => !has.has(parseInt(f, 10)) || !/^\d+\.avif$/.test(f));
  push("每一張都真的有檔，也沒有多出來的檔", !lost.length && !extra.length, [...lost, ...extra].slice(0, 5).join("、"));
  // 檔頭：真的是 AVIF、600×600（ispe 盒）
  const seen = new Map(), same = [], odd = [];
  for (const i of ids) if (on.has(i + ".avif")) {
    const b = readFileSync(join(ROOT, "assets/weapons", i + ".avif")), at = b.indexOf("ispe", 0, "latin1");
    if (b.toString("latin1", 4, 12) !== "ftypavif" || b.readUInt32BE(at + 8) !== b.readUInt32BE(at + 12) || b.length < 1500) odd.push(i);
    const h = createHash("md5").update(b).digest("hex"); if (seen.has(h)) same.push([seen.get(h), i]); seen.set(h, i);
  }
  push("  每一個檔都是正方形的 AVIF", !odd.length, odd.slice(0, 5).map((i) => byId[i].name).join("、"));
  const far = same.filter(([a, b]) => byId[a].shape !== byId[b].shape);
  push("  沒有兩把造型不同的武器共用同一張照片", !far.length, far.slice(0, 5).map((p) => p.map((i) => byId[i].name).join("＝")).join("、") || (same.length ? `同造型不同配色共用的 ${same.length} 組：` + same.slice(0, 4).map((p) => p.map((i) => byId[i].name).join("＝")).join("、") : ""));
  // 系列：用台服的名字當獨立對照——名字裡就寫著系列的，要落在那個系列
  const ser = Object.fromEntries(P.series.map((s) => [s.n, new Set(undelta(s.id))])), inSer = (n, x) => ser[n].has(photoOf(x.look));
  const chk = [["穿心槍蓋博爾格", "上古武器・黃道武器"], ["穿心槍蓋博爾格・究極", null], ["幻影長槍・半影", "幻影武器"], ["曼德維爾長劍", "曼德維爾武器"], ["天鋼手鋸", "天鋼工具"], ["宇宙手鋸", "宇宙工具"]];
  const wrong = chk.filter(([n, s]) => { const x = named(n); return !x || (s ? !inSer(s, x) : false); });
  push("系列對得上：蓋博爾格、幻影、曼德維爾、天鋼、宇宙各抽一把", !wrong.length, wrong.map((x) => x[0]).join("、"));
  const pre = (re, n) => Object.values(byId).filter((x) => re.test(x.name) && P.pages[x.shape.cat] && photoOf(x.look)), miss = [[/^幻影.*・(本影|半影)$/, "幻影武器"], [/^天鋼/, "天鋼工具"]].map(([re, n]) => [n, pre(re).filter((x) => !inSer(n, x)).map((x) => x.name)]);
  push("  名字開頭就是那個系列的一把都沒漏", miss.every((m) => !m[1].length), miss.map((m) => m[0] + "：" + m[1].slice(0, 3).join("、")).join("；"));
  const duty = R("tools/duty-codex/index.html");
  push("  極、絕的說法和副本圖鑑相同", ["討伐殲滅戰・極", "絕殲滅戰"].every((n) => ser[n]?.size > 80 && duty.includes(`'${n}'`)));
}

// ── ② 頁面 ────────────────────────────────────────
const HTML = R("tools/weapon-gallery/index.html").replace(/<script[^>]*src=[^>]*><\/script>/g, "").replace(/<link[^>]*>/g, "");
async function open(qs, { fail = false } = {}) {
  const vc = new VirtualConsole(), errs = []; vc.on("jsdomError", (e) => errs.push(String(e.detail || e.message)));
  const dom = new JSDOM(HTML, { url: "https://x.test/tools/weapon-gallery/" + qs, runScripts: "outside-only", virtualConsole: vc, pretendToBeVisual: true }), w = dom.window;
  w.scrollTo = () => {};
  w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  w.HTMLDialogElement.prototype.close = function () { if (!this.hasAttribute("open")) return; this.removeAttribute("open"); this.dispatchEvent(new w.Event("close")); };
  w.fetch = async (u) => (fail ? { ok: false, status: 500 } : { ok: true, json: async () => JSON.parse(R("data/" + u.split("/data/")[1])) });
  w.ItemSources = { getMany: async (l) => new Map(l.map((i) => [i, i % 2 ? [1, 2, 3, 4].map((n) => ({ t: "兌換", d: `來源${n}` })) : []])), render: (r) => r.map((x) => `<div class="is-row">${x.d}</div>`).join("") };
  for (const f of ["assets/js/official-terms.js", "tools/look-alikes/look-data.js", "assets/js/photo-viewer.js", "tools/weapon-gallery/weapon-gallery.js"]) w.eval(R(f));
  const tick = (ms = 60) => new Promise((r) => setTimeout(r, ms)); await tick(350);
  const $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)];
  return { w, $, $$, errs, tick, ids: () => $$(".cards [data-id]").map((a) => +a.dataset.id), q: () => new URLSearchParams(w.location.search), total: () => parseInt($("#cnt").textContent, 10),
    set: (s, v, ev = "change") => { const e = $(s); if (e.type === "checkbox") e.checked = v; else e.value = v; e.dispatchEvent(new w.Event(ev, { bubbles: true })); }, key: (k) => $("#vw").dispatchEvent(new w.KeyboardEvent("keydown", { key: k, bubbles: true })) };
}
const want = (job, f = () => true) => looks.filter((l) => photoOf(l) && l.some((x) => x.cls.jobs.includes(job)) && f(l));

{
  const p = await open("");
  const tiles = p.$$("#pick [data-job]"), all = OT.jobGroups.flatMap((g) => g[1]);
  push("開頁：每個職業一格，種數＝資料", !p.errs.length && tiles.length === all.length && tiles.every((t) => t.querySelector("small").textContent === want(t.dataset.job).length + " 種"), p.errs[0] || `${tiles.length} 個職業`);
  push("  封面是那個職業的主手武器", tiles.every((t) => { const x = byId[parseInt(t.querySelector(".wp img").getAttribute("src").split("/").pop(), 10)]; return x.shape.cat !== "盾" && x.look.some((y) => y.cls.jobs.includes(t.dataset.job)); }));
  tiles.find((t) => t.dataset.job === "PLD").click();
  push("點職業：列出全部，種類有劍和盾", p.q().get("job") === "PLD" && p.total() === want("PLD").length && p.$$("#kinds [data-k]").map((b) => b.dataset.k).join() === ",單手劍,盾" && p.ids().length === 60 && p.$("#pick").hidden, p.$("#cnt").textContent);
  const lv = p.ids().map((i) => Math.min(...byId[i].look.map((x) => x.lv)));
  push("  等級高的在前", lv[0] === 100 && p.$(".cards .tg").textContent.startsWith("Lv100"));
  p.$$("#kinds [data-k]")[2].click();
  push("  只看盾", p.total() === want("PLD", (l) => l[0].shape.cat === "盾").length && p.ids().every((i) => byId[i].shape.cat === "盾") && p.q().get("k") === "盾");
  p.set("#ser", "義軍武器"); const a = p.ids();
  push("  再疊系列", a.length > 3 && a.length === p.total() && a.every((i) => undelta(P.series.find((s) => s.n === "義軍武器").id).includes(i)), a.length + " 面盾");
  p.set("#job", "DRK");
  push("  換職業留著系列、種類歸零", p.q().get("s") === "義軍武器" && !p.q().get("k") && p.ids().length > 3 && p.ids().every((i) => byId[i].shape.cat === "雙手劍"));
  p.set("#ser", ""); p.set("#one", true);
  push("  同造型合併＝造型數", p.total() === new Set(want("DRK").map((l) => l[0].shape)).size, String(p.total()));
  p.set("#one", false); p.set("#dye", true); p.set("#mk", true);
  push("  可染＋市場板", p.total() === want("DRK", (l) => l.some((x) => x.dye) && l.some((x) => x.mk)).length && p.q().get("dye") === "1" && p.q().get("mk") === "1");
  p.set("#dye", false); p.set("#mk", false); p.set("#lv", "50");
  push("  等級段", p.total() > 20 && p.$$(".cards .tg").every((e) => +/^Lv(\d+)/.exec(e.textContent)[1] <= 50));
  p.set("#lv", ""); p.set("#q", "沒有<b>這把", "input");
  push("  查不到講出找的是什麼（跳脫）", p.$("#out").textContent.includes("暗黑騎士沒有名稱含「沒有<b>這把」的武器") && !p.$("#out b"));
  p.set("#q", "", "input"); p.$("#more").click();
  push("  再顯示：接著往下長，焦點在新的第一張", p.ids().length === 120 && p.w.document.activeElement === p.$$(".cards [data-id]")[60]);
  p.$("#back").click();
  push("  回到全部職業", !p.$("#pick").hidden && p.$("#main").hidden && !p.w.location.search);
}
{
  const p = await open("?job=DRG&s=" + encodeURIComponent("曼德維爾武器")), list = p.ids();
  p.$$(".cards [data-id]")[1].click(); await p.tick();
  const x = byId[list[1]];
  push("點照片開大圖：第幾張、照片、網址都對", p.$("#vw").open && p.$("#vN").textContent === `2 / ${list.length}` && p.$("#vImg").getAttribute("src").endsWith(`/${list[1]}.avif`) && +p.q().get("id") === list[1], p.$("#vN").textContent);
  const li = p.$$("#vB .same li a.sgt-ref").map((a) => +new URLSearchParams(a.getAttribute("href").split("?")[1]).get("item"));
  push("  同外觀的每一件都列出來，連得到小卡", li.length === x.look.length && x.look.every((y) => li.includes(y.id)), li.length + " 件");
  push("  怎麼拿：最多三種，沒收錄的講明", p.$$("#vB .src").every((e) => (+e.dataset.src % 2 ? e.querySelectorAll(".is-row").length === 3 && e.textContent.includes("還有 1 種") : e.textContent === "本站資料沒有收怎麼拿")));
  p.key("ArrowRight"); const third = +p.q().get("id"); p.key("ArrowLeft"); p.key("ArrowLeft"); p.key("ArrowLeft");
  push("  左右鍵照篩選結果翻，到頭就停", third === list[2] && +p.q().get("id") === list[0] && p.$("#vL").getAttribute("aria-disabled") === "true" && p.$("#vR").getAttribute("aria-disabled") === "false");
  p.$("#vX").click(); await p.tick();
  push("  關掉：網址拿掉 id，焦點回到那一張，篩選還在", !p.$("#vw").open && !p.q().get("id") && p.q().get("s") === "曼德維爾武器" && p.w.document.activeElement === p.$$(".cards [data-id]")[0]);
  const grid = p.$(".cards"); p.$$(".cards [data-id]")[2].click(); p.w.history.back(); await p.tick();
  push("  按上一頁＝關掉大圖，清單不重畫", !p.$("#vw").open && !p.q().get("id") && p.$(".cards") === grid && p.ids().length === list.length);
  p.set("#ser", ""); const l = want("DRG", (y) => y[0].shape.looks.filter(photoOf).length > 2 && p.ids().includes(photoOf(y)))[0];
  p.$(`.cards [data-id="${photoOf(l)}"]`).click(); const b = p.$$(".sib [data-to]");
  push("  其他配色＝同造型的其餘每一種，點了就換過去", b.length === l[0].shape.looks.filter(photoOf).length - 1 && (() => { const to = b[0].dataset.to; b[0].click(); return p.q().get("id") === to && !p.errs.length; })(), p.errs[0] || b.length + " 種");
}
{
  const y = looks.find((l) => photoOf(l) && l.length > 1 && l[0].id !== photoOf(l) && l[0].cls.jobs.includes("NIN")) || looks.find((l) => photoOf(l) && l.length > 1), o = y.find((x) => x.id !== photoOf(y));
  const p = await open("?id=" + o.id);
  push("只帶物品 id：自己找到職業，同外觀的另一件也打得開", p.$("#vw").open && p.$("#vImg").getAttribute("src").endsWith(`/${photoOf(y)}.avif`) && y.some((x) => x.cls.jobs.includes(p.q().get("job"))), o.name);
  p.$("#vX").click(); await p.tick();
  push("  關掉留在這一頁", p.w.location.pathname === "/tools/weapon-gallery/" && !p.q().get("id"));
  const no = looks.find((l) => !photoOf(l))[0], n = await open("?id=" + no.id);
  push("沒有照片的那幾把：講明，不是破圖", n.$("#vN").textContent === "這把還沒有照片" && n.$("#vImg").hidden && !n.errs.length, no.name);
  const z = await open("?job=XXX&k=zz&s=zz&lv=7&id=1");
  push("亂的網址：回到選職業", !z.errs.length && !z.$("#pick").hidden && !z.w.location.search);
  const f = await open("", { fail: true });
  push("載入失敗講出來", f.$("#load").textContent.startsWith("載入失敗") && !f.$("#load").hidden);
}
{
  const p = await open("?job=SCH");
  const from = p.$$("#from a").map((a) => a.textContent);
  push("照片出處連回原圖集（那邊沒有授權條款，不可以拿掉）", from.includes("Scholar's Arm Gallery") && p.$$("#from a").every((a) => a.href.startsWith("https://ffxiv.consolegameswiki.com/wiki/")) && /class="footer-text"[\s\S]*consolegameswiki\.com/.test(HTML), from.join("、"));
  push("樣式沒有用到頂列搜尋框的 .ph（會把搜尋框塗黑）", !/\.ph\b|"ph"/.test(R("tools/weapon-gallery/index.html").replace(/\/\*[\s\S]*?\*\//g, "") + R("tools/weapon-gallery/weapon-gallery.js")));
  push("nav.js 與首頁都登記", /tools\/weapon-gallery\//.test(R("assets/js/nav.js")) && /href="tools\/weapon-gallery\/"[^>]*data-added="\d{4}-\d\d-\d\d"/.test(R("index.html")));
}

let bad = 0;
for (const [n, ok, d] of results) { if (!ok) bad++; console.log(`${ok ? "✓" : "✗"} ${n}${d ? "　" + d : ""}`); }
console.log(`\n${results.length - bad}/${results.length} 通過`);
process.exit(bad ? 1 : 0);
