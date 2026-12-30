// 怪物查詢回歸 — 改完 tools/bestiary/、scripts/build-bestiary.mjs、lib/mob-positions.mjs，或重建 monsters／hunting-log／relic-note／hunts／blue-magic／places 後必跑。
//
// 最重要的三件：
// ① 假座標不可以回來：上游有 1,300 多筆等級 0、停在地圖正中央的點，混進來的話副本裡的歐米茄會變成站在野外（知識庫 §4.157）。
// ② 漏跑重建：頁面吃的是 data/bestiary/，monsters.json 變了而它沒變時這裡會紅。
// ③ 同名不同怪：Lv11 的炸彈是討伐筆記的目標、Lv1 的不是；標籤和掉落要跟著地圖走。
//
// 需要 jsdom：npm i jsdom --no-save
// 執行（repo 根目錄）：node scripts/validate-bestiary.mjs

import { JSDOM, VirtualConsole } from "./lib/jsdom.mjs";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const R = (f) => readFileSync(join(ROOT, f), "utf8"), J = (f) => JSON.parse(R("data/" + f));
const results = [], push = (n, ok, d = "") => results.push([n, ok, d]);
const DB = J("bestiary/_index.json"), MON = J("monsters.json"), BY = new Map(DB.data.map((r) => [r[0], r])), MAP = new Map(DB.maps.map((m) => [m[0], m]));
const SH = Object.fromEntries(readdirSync(join(ROOT, "data/bestiary")).filter((f) => /^\d+\.json$/.test(f)).map((f) => [parseInt(f, 10), J("bestiary/" + f)]));
const at = (r, m) => r[2].find((x) => x[0] === m);

// ── ① 資料 ─────────────────────────────────────────
{
  const all = MON.data.flatMap((m) => m.positions.map((p) => [m, p]));
  const zero = all.filter(([, p]) => !p.level && !p.src);
  push("monsters.json 沒有等級 0 的假座標（重建後沒清會紅）", !zero.length && all.length > 30000, zero.length ? `${zero.length} 筆，例：${zero[0][0].name}` : `${all.length} 個點`);
  const own = MON.data.filter((m) => ["后型自走人偶", "英雄的掠影", "卡邦庫爾-紅寶石", "禮儀之鈴", "地星", "黃晶泰坦"].includes(m.name) && m.positions.length);
  push("  玩家自己召喚的不算怪", !own.length, own.map((m) => m.name).join("、"));
  const wild = ["德爾塔", "納由多", "佐狄亞克", "斷罪之樁"].filter((n) => at(BY.get(n) || [0, 0, []], 858));
  push("  副本裡的怪沒有跑到克扎瑪烏卡濕地", !wild.length, wild.join("、"));
  const three = [4, 5, 30].map((m) => all.filter(([, p]) => p.mapId === m && p.src === "garland").length);
  push("Teamcraft 沒有的三張圖補上了", three.every((n) => n >= 15), three.join("／"));

  // 頁面資料＝monsters.json 重算
  const want = new Map(), key = (m, n, x, y) => `${m}|${n}|${Math.round(x * 10)}|${Math.round(y * 10)}`;
  for (const [m, p] of all) if (m.name && MAP.has(p.mapId) && BY.has(m.name)) want.set(key(p.mapId, m.name, p.x, p.y), (want.get(key(p.mapId, m.name, p.x, p.y)) ?? 1) & (p.fate ? 1 : 0));
  let got = 0, wrong = 0, both = 0;
  for (const [m, s] of Object.entries(SH)) for (const [n, l] of Object.entries(s)) l.forEach((a, f) => { for (let i = 0; i < a.length; i += 2) { const k = `${m}|${n}|${a[i]}|${a[i + 1]}`; got++; if (!want.has(k)) wrong++; else if (want.get(k) !== f) both++; } });
  push("每一個點都和 monsters.json 相同（漏跑重建會紅）", !wrong && got >= want.size && DB.patch === MON.patch && DB.patch === J("_meta.json").gamePatch, `${got} 個點、對不上 ${wrong}`);
  push("  在平常與 FATE 都出現過的同一點很少", both < 200, String(both));
  const lv = DB.data.flatMap((r) => r[2].filter((x) => !(x[3] & 2)).map((x) => [r, x])).filter(([, x]) => !x[1] || x[1] > x[2]);
  push("  有座標的都有等級，而且下限不大於上限", !lv.length, lv.slice(0, 3).map(([r]) => r[0]).join("、"));
  const rep = DB.data.flatMap((r) => r[2].filter((x) => !(x[3] & 2)).map((x) => [r[0], x])).filter(([n, x]) => { const l = SH[x[0]][n].flat(), X = Math.round(x[4] * 10), Y = Math.round(x[5] * 10); for (let i = 0; i < l.length; i += 2) if (l[i] === X && l[i + 1] === Y) return false; return true; });
  push("  圖釘標的是真的有人看到過的點", !rep.length, rep.slice(0, 3).map((x) => x[0]).join("、"));

  // 獨立來源：官方討伐筆記寫的地點（客戶端 MonsterNoteTarget）和玩家回報的座標
  const P = J("places.json"), dist = [];
  for (const c of J("hunting-log.json").data) for (const e of c.entries) for (const t of e.targets) for (const z of t.zones) {
    const pl = (P.maps[z.mapId] || []).find((p) => p[0] === z.spot), s = SH[z.mapId]?.[t.name]?.[0]; if (!pl || !s?.length) continue;
    let d = 99; for (let i = 0; i < s.length; i += 2) d = Math.min(d, Math.hypot(s[i] / 10 - pl[2], s[i + 1] / 10 - pl[3])); dist.push([d, t.name]);
  }
  const near = dist.filter((x) => x[0] < 8).length, far = dist.filter((x) => x[0] > 12);
  push("對官方討伐筆記：座標落在官方寫的地點附近", dist.length > 500 && near > dist.length * 0.94 && !far.length, `${near}/${dist.length} 在 8 格內，其餘也沒有超過 12 格${far.length ? "：" + far[0][1] : ""}`);

  const log = new Set(J("hunting-log.json").data.flatMap((c) => c.entries.flatMap((e) => e.targets.map((t) => t.baseId)))), blue = new Set(J("blue-magic.json").data.map((s) => s.id)), book = new Set(J("relic-note.json").data.map((b) => b.name));
  const uses = DB.data.flatMap((r) => r[4]), bad = uses.filter((u) => !(u[0] === "log" ? log.has(u[4]) : u[0] === "blue" ? blue.has(u[1]) : u[0] === "note" ? book.has(u[1]) : u[0] === "bill"));
  push("「誰要找牠」的每一條，目的頁都真的有", uses.length > 800 && !bad.length, `${uses.length} 條`);
  const drop = new Set(MON.data.flatMap((m) => (m.name ? m.drops.map((d) => d.itemId) : []))), miss = [...drop].filter((i) => !DB.items[i]);
  push("會掉的東西一種都沒少", !miss.length && Object.keys(DB.items).length >= 230, miss.length + " 種沒收");
  push("每張圖的底圖都存在站上", DB.maps.every((m) => existsSync(join(ROOT, "assets/maps", m[3] + ".avif"))), DB.maps.length + " 張");
}

// ── ② 頁面 ────────────────────────────────────────
const HTML = R("tools/bestiary/index.html").replace(/<script[^>]*src=[^>]*><\/script>/g, "").replace(/<link[^>]*>/g, "");
async function open(qs, { fail = "" } = {}) {
  const vc = new VirtualConsole(), errs = []; vc.on("jsdomError", (e) => errs.push(String(e.detail || e.message)));
  const dom = new JSDOM(HTML, { url: "https://x.test/tools/bestiary/" + qs, runScripts: "outside-only", virtualConsole: vc, pretendToBeVisual: true }), w = dom.window, copied = [];
  w.scrollTo = () => {}; w.SGT_copy = (s) => { copied.push(s); return Promise.resolve(true); };
  w.fetch = async (u) => (fail && u.includes(fail) ? { ok: false, status: 500 } : { ok: true, json: async () => JSON.parse(R("data/" + u.split("/data/")[1])) });
  for (const f of ["assets/js/official-terms.js", "tools/bestiary/bestiary.js"]) w.eval(R(f));
  const tick = (ms = 40) => new Promise((r) => setTimeout(r, ms)); await tick(90);
  const $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)];
  return { w, $, $$, errs, tick, copied, q: () => new URLSearchParams(w.location.search), main: () => $("#main").textContent, li: (n) => $$(".ft").find((e) => e.dataset.n === n), pick: async (n) => { $$(".rw").find((b) => b.dataset.pick === n).click(); await tick(); }, type: async (v) => { $("#q").value = v; $("#q").dispatchEvent(new w.Event("input")); await tick(190); } };
}
const pts = (m, n, f = 0) => (SH[m][n][f] || []).length / 2;
{
  const p = await open(""), t = p.$$(".tile");
  push("開頁：每張圖一格，照資料片分組", !p.errs.length && t.length === DB.maps.length && p.$$("#main h3").length === 7, p.errs[0] || `${t.length} 張圖、${p.$$("#main h3").length} 組`);
  const lvOf = (id) => t.find((a) => a.getAttribute("href") === "?m=" + id).textContent;
  push("  等級範圍不被任務放進來的一兩隻拉開", lvOf(17).includes("Lv30–50") && lvOf(7).includes("Lv1–49"), lvOf(17));
  t.find((a) => a.getAttribute("href") === "?m=17").click(); await p.tick();
  const here = DB.data.filter((r) => at(r, 17)), usual = here.filter((r) => !r[1] && !(at(r, 17)[3] & 5));
  push("點地圖：平常就在的全部列出來，照等級排", p.q().get("m") === "17" && p.$$(".mobs .ft").length === usual.length && (() => { const l = p.$$(".mobs .ft").map((e) => at(BY.get(e.dataset.n), 17)[1] || 999); return l.every((v, i) => !i || v >= l[i - 1]); })(), usual.length + " 種");
  push("  圖釘和清單的號碼一一對應", p.$$(".pin").length === usual.filter((r) => at(r, 17)[4]).length && p.$$(".pin").every((e) => p.li(e.dataset.pick).querySelector(".no").textContent === e.textContent));
  push("  只在 FATE 出現的收起來，另外寫", p.$('details[data-k="fate"]') && !p.$('details[data-k="fate"]').open && p.$$('details[data-k="fate"] .ft').length === here.filter((r) => !r[1] && at(r, 17)[3] & 1).length);
  const el = here.filter((r) => r[1]);
  push("  精英寫在上面，連去狩獵目標", el.length >= 3 && el.every((r) => p.$(".elite").textContent.includes(r[0]) && !p.li(r[0])) && p.$(".elite a").getAttribute("href") === "../hunts/?m=17", el.map((r) => r[0]).join("、"));

  const n = "碧企鵝"; await p.pick(n);
  push("點一種怪：地圖畫出每一個位置", p.q().get("n") === n && p.$$(".dot:not(.f)").length === pts(17, n) && pts(17, n) > 5 && p.$(".pin.hot").dataset.pick === n && p.$(".key").textContent.includes(n), pts(17, n) + " 個點");
  const xy = [...p.li(n).querySelectorAll(".xy")].map((b) => b.dataset.flag), real = new Set(); for (let i = 0; i < SH[17][n][0].length; i += 2) real.add(`${(SH[17][n][0][i] / 10).toFixed(1)} ${(SH[17][n][0][i + 1] / 10).toFixed(1)}`);
  push("  聚集處最多五個，都是真的有人看到過的點", xy.length >= 1 && xy.length <= 5 && xy.every((f) => real.has(f.split(" ").slice(1, 3).join(" ")) && f.endsWith(" 東拉諾西亞")), xy.join("、"));
  p.li(n).querySelector(".xy").click(); await p.tick();
  push("  按座標複製 /coord", p.copied[0] === xy[0]);
  push("  掉落、誰要找牠、傳送點都寫出來", BY.get(n)[3].every((i) => p.li(n).querySelector(`.more a[href*="item=${i}"]`)) && /離傳送點「.+」最近/.test(p.li(n).textContent) && p.li(n).querySelector('.more a[href*="hunting-log/?id="]'));
  p.li(n).querySelector(".rw").focus(); await p.pick(n);
  push("  再點一次收起來，焦點留在那一列", !p.q().get("n") && !p.$(".dot") && !p.$(".more") && p.w.document.activeElement === p.li(n).querySelector(".rw"));
  const f = p.$('details[data-k="fate"]'); f.open = true; const fn = f.querySelector(".ft").dataset.n; await p.pick(fn);
  push("  FATE 的怪：點的顏色不同，那一段保持打開", p.$('details[data-k="fate"]').open && p.$$(".dot.f").length === pts(17, fn, 1) && p.$(".key").textContent.includes("只在 FATE 期間"), fn);
  const s = p.$("#mapSel"); s.value = "862"; s.dispatchEvent(new p.w.Event("change", { bubbles: true })); await p.tick();
  push("  換地圖", p.q().get("m") === "862" && !p.q().get("n") && p.$("h2").textContent.startsWith("憶想之地"));
  p.w.history.back(); await p.tick(80);
  push("  上一頁回到剛剛那張圖", p.q().get("m") === "17" && p.$("h2").textContent.startsWith("東拉諾西亞") && !p.errs.length, p.errs[0]);
}
{
  const p = await open("?m=17"), q = await open("?m=20"), tag = (x) => [...x.li("炸彈").querySelectorAll(".kd")].map((e) => e.textContent).join();
  push("同名不同怪：西薩納蘭的炸彈是討伐筆記的目標，東拉諾西亞的不是", tag(q).includes("討伐筆記") && !tag(p).includes("討伐筆記"));
  const r = await open("?m=862&n=" + encodeURIComponent("風元精"));
  push("  掉落也跟著地圖：Lv99 的風元精不寫會掉風之碎晶", r.$(".more") && !r.li("風元精").querySelector('a[href*="item=4"]') && !r.li("風元精").querySelector(".ic"));
}
{
  let bad = [];
  const p = await open("?i=5291"), here = (i) => DB.data.filter((r) => r[3].includes(i));
  push("材料反查：會掉柔軟的粗皮的一種都沒少", p.$$(".hit").length + (p.$(".empty") ? here(5291).length - p.$$(".hit").length : 0) === here(5291).length && here(5291).every((r) => p.main().includes(r[0])) && p.$('#main a[href*="item=5291"]'), here(5291).length + " 種");
  for (const i of Object.keys(DB.items).filter((_, k) => k % 12 === 0)) { const x = await open("?i=" + i); if (x.errs.length || !here(+i).every((r) => x.main().includes(r[0]))) bad.push(i); }
  push("  抽 20 種材料都列得完整", !bad.length, bad.join());
  const go = p.$$(".hit .wh a").find((a) => a.getAttribute("href").startsWith("?m=")); go.click(); await p.tick();
  push("  點地圖直接選中那隻怪", p.q().get("m") && p.$(".ft.on")?.dataset.n === p.q().get("n") && p.$$(".dot").length > 0, p.q().get("n"));
}
{
  const p = await open(""); await p.type("粗皮");
  push("搜尋材料的名稱", p.$$(".mats a").length === Math.min(24, Object.values(DB.items).filter((x) => x[0].includes("粗皮")).length) && p.q().get("q") === "粗皮");
  await p.type("元精"); const l = DB.data.filter((r) => r[0].includes("元精")).length;
  push("  搜尋怪物的名稱", p.$$(".hit").length === Math.min(60, l), l + " 種");
  await p.type("沒有<b>這隻"); push("  查不到講清楚收了什麼（跳脫）", p.main().includes("沒有叫「沒有<b>這隻」") && p.main().includes("副本裡的怪沒有收") && !p.$("#main b"));
  const s = DB.data.find((r) => r[1] === "S" && r[2].length);
  const e = await open("?n=" + encodeURIComponent(s[0])); push("只帶精英的名字：連去狩獵目標", e.$(`.hit a[href="../hunts/?m=${s[2][0][0]}&r=S"]`) && !e.errs.length, s[0]);
  const m = await open("?n=" + encodeURIComponent("凶蛛蠍")); push("只帶怪物名字：自己找到地圖", m.q().get("m") === "4" && m.$(".ft.on").dataset.n === "凶蛛蠍");
  const z = await open("?m=99999&n=%3Cimg%3E&i=1"); push("亂的網址不會壞", !z.errs.length && z.main().includes("沒有叫「<img>」") && !z.$("#main img"));
  const no = DB.data.find((r) => !r[1] && r[2].some((x) => x[3] & 2 && x[6] && x[4])), x0 = no[2].find((x) => x[3] & 2 && x[4]);
  const o = await open(`?m=${x0[0]}&n=${encodeURIComponent(no[0])}`); push("沒有確切位置的：寫官方的地名，不裝作有座標", o.li(no[0]).textContent.includes(`官方只寫「${x0[6]}」一帶`) && o.li(no[0]).textContent.includes("沒有人回報過確切位置") && !o.$(".dot"), no[0]);
}
{
  const f = await open("", { fail: "_index" }); push("載入失敗講出來", f.main().includes("資料讀不到"));
  const g = await open("?m=17&n=" + encodeURIComponent("碧企鵝"), { fail: "/17.json" }); push("  只有座標檔載不到：清單照用，給代表位置", !g.errs.length && g.li("碧企鵝").querySelectorAll(".xy").length === 1);
  const src = R("tools/bestiary/index.html"); push("寫明資料來源與限制（沒列掉落不代表不會掉）", /ffxivteamcraft\.com/.test(src) && /garlandtools\.org/.test(src) && src.includes("不代表不會掉"));
  push("nav.js 與首頁都在", /p: 'tools\/bestiary\/', c: 'battle'/.test(R("assets/js/nav.js")) && R("index.html").includes('href="tools/bestiary/" class="tool-card available" data-added="2026-12-30"'));
}

for (const [n, ok, d] of results) console.log(`${ok ? "✓" : "✗"} ${n}${d ? (ok ? `（${d}）` : `：${d}`) : ""}`);
const fail = results.filter((r) => !r[1]).length;
console.log(`\n${results.length - fail}/${results.length} 通過`);
process.exit(fail ? 1 : 0);
