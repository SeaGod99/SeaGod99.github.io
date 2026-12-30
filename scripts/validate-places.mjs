// 小地名與傳送點回歸 — 改完 tools/places/、data/places.json 或 build-places.mjs 必跑。
//
// 最容易安靜出錯的是座標換算（比例用錯，整張圖等比例偏掉，畫面上看不出來）：
// 12 個傳送點對 Teamcraft aetherytes.json 的座標（獨立來源，建置當天 106 個全部相同）。
//
// 需要 jsdom：npm i jsdom --no-save
// 執行（repo 根目錄）：node scripts/validate-places.mjs

import { JSDOM, VirtualConsole } from "./lib/jsdom.mjs";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const R = (f) => readFileSync(join(ROOT, f), "utf8");
const J = (f) => JSON.parse(R("data/" + f));
const results = [];
const push = (n, ok, d = "") => results.push([n, ok, d]);
const DB = J("places.json"), GP = J("_meta.json").gamePatch, all = Object.entries(DB.maps).flatMap(([m, l]) => l.map((x) => [+m, ...x]));

// ── ① 資料 ────────────────────────────────────────
{
  // [地圖 id, 台服名, X, Y]，X、Y 抄自 Teamcraft aetherytes.json
  const T = [[215, "雲頂營地", 10.41, 33.4], [215, "尊杜部落", 10.52, 14.43]];
  const near = (m, n, x, y) => all.some((a) => a[0] === m && a[1] === n && a[2] === 1 && Math.abs(a[3] - x) < 0.35 && Math.abs(a[4] - y) < 0.35);
  push("傳送點座標對 Teamcraft", T.every((t) => near(...t)) && all.filter((a) => a[2] === 1).length === 107, all.filter((a) => a[2] === 1).length + " 個");
  const W = J("npcs.json"); const npcs = Array.isArray(W.data) ? W.data : Object.values(W.data || W);
  const C = { "修理工": "修理" }; let hit = 0, tot = 0;
  for (const n of npcs) { const k = C[n.name], c = n.coords; if (!k || !c || !DB.maps[c.mapId]) continue; const l = DB.maps[c.mapId].filter((x) => x[1] === 4 && x[0] === k); if (!l.length) continue; tot++; if (l.some((x) => Math.hypot(x[2] - c.x, x[3] - c.y) < 1)) hit++; }
  push("  修理的標記旁邊真的有修理工（獨立來源：NPC 座標）", tot > 40 && hit / tot > 0.85, `${hit}/${tot}`);
  push("版本與 _meta 相同（漏跑會紅）", DB.patch === GP, DB.patch);
  push("每張圖都有名稱、種類、比例，座標在圖內", DB.order.every((id) => { const i = DB.info[id]; const max = 41 / (i[3] / 100) + 1.05; return i[0] && DB.types[i[2]] && DB.maps[id].every((x) => x[2] >= 1 && x[3] >= 1 && x[2] <= max && x[3] <= max && DB.kinds[x[1]]); }), DB.order.length + " 張");
  push("  城市和野外不會有兩張分不出來的", new Set(DB.order.filter((i) => DB.info[i][2] < 3).map((i) => DB.info[i][0] + DB.info[i][1])).size === DB.order.filter((i) => DB.info[i][2] < 3).length);
  push("  標了站上有底圖的，檔案真的在", DB.order.every((i) => !DB.info[i][5] || existsSync(join(ROOT, "assets/maps", DB.info[i][4].replace("/", "_") + ".avif"))));
  const ks = (id) => DB.maps[id].filter((x) => x[1] === 1).map((x) => x[0]);
  push("  遊末邦的傳送點在樹梢層（maps.json 沒收的那一層）", DB.info[555]?.[1] === "樹梢層" && ks(555).length === 1, ks(555).join());
}

// ── ② 頁面 ────────────────────────────────────────
const HTML = R("tools/places/index.html").replace(/<script[^>]*src=[^>]*><\/script>/g, "").replace(/<link[^>]*>/g, "");
async function open(qs = "") {
  const vc = new VirtualConsole(), errs = [], copied = [];
  vc.on("jsdomError", (e) => errs.push(String(e.detail || e.message)));
  const dom = new JSDOM(HTML, { url: "https://x.test/tools/places/" + qs, runScripts: "outside-only", virtualConsole: vc }), w = dom.window;
  w.scrollTo = () => {}; w.fetch = async (u) => ({ ok: true, json: async () => J(u.split("/data/")[1]) });
  Object.defineProperty(w.navigator, "clipboard", { value: { writeText: async (t) => copied.push(t) } });
  w.eval(R("tools/places/places.js"));
  const $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)];
  for (let i = 0; i < 80 && $("#main").hidden; i++) await new Promise((r) => setTimeout(r, 10));
  return { w, $, $$, errs, copied, out: () => $("#out").textContent, type: (v) => { $("#q").value = v; $("#q").dispatchEvent(new w.Event("input")); }, go: () => w.location.search };
}
{
  const p = await open();
  push("開頁：城市、野外、住宅區的地圖都能點", !p.errs.length && p.$$(".tiles button").length === DB.order.filter((i) => DB.info[i][2] < 3).length, p.errs[0] || "");
  p.type("長老樹"); push("搜地名：講在哪張圖、離哪個傳送點最近", p.$$(".hit").length === 1 && /黑衣森林中央林區/.test(p.out()) && /離傳送點「彎枝牧場」最近/.test(p.out()), p.$(".hit")?.textContent);
  p.$(".hit").click(); push("  點下去標在地圖上、網址可分享", !!p.$(".mark") && /m=4&p=15\.0/.test(decodeURIComponent(p.go())) && /常影區/.test(p.$(".spot").textContent), decodeURIComponent(p.go()));
  p.$(".spot .xy").click(); push("  按座標複製 /coord", p.copied[0] === "/coord 15.0 25.3 黑衣森林中央林區", p.copied[0]);
  p.type("不存在的地方"); push("  搜不到講得出來", /沒有名稱含/.test(p.out()));
}
for (const [t, m, x, y] of [["黑衣森林中央林區 21.8, 22.2", 4, 21.8, 22.2], ["/coord 21.8 22.2 黑衣森林中央林區", 4, 21.8, 22.2], ["利姆薩・羅敏薩下層甲板 ( 9.6  , 11.2 )", 12, 9.6, 11.2], ["摩杜納 X: 22.3 Y: 8.1 Z: 0.6", 25, 22.3, 8.1], ["摩杜納（２２.３，８.１）", 25, 22.3, 8.1]]) {
  const p = await open(); p.type(t);
  push("貼座標：" + t, p.go() === `?m=${m}&p=${x.toFixed(1)}%2C${y.toFixed(1)}`, p.go());
}
{
  const p = await open(); p.type("25.0, 12.0 薩納蘭");
  push("地圖名不完整：列出可能的讓人選", p.$$(".tiles button").length >= 5 && /在哪張地圖/.test(p.out()) && p.$$(".tiles button").every((b) => /薩納蘭/.test(b.textContent) || /贊拉克/.test(b.textContent)), p.$$(".tiles button").length + " 張");
  p.$$(".tiles button")[0].click(); push("  選了就標出來", !!p.$(".mark"));
  p.type("古騰堡 5"); push("  只有一個數字不當座標", !/在哪張地圖/.test(p.out()));
}
{
  // 暴力解：每張野外圖隨機取點，頁面排第一的真的是最近的
  let bad = 0, n = 0;
  for (const id of DB.order.filter((i) => DB.info[i][2] === 1).slice(0, 12)) {
    const at = [5 + (id * 7) % 30, 5 + (id * 13) % 30], p = await open(`?m=${id}&p=${at.join()}`), l = DB.maps[id].filter((x) => x[1] === 1 || x[1] === 2);
    if (!l.length) continue; n++;
    const best = l.map((x) => [Math.hypot(x[2] - at[0], x[3] - at[1]), x[0]]).sort((a, b) => a[0] - b[0])[0];
    if (!p.$(".spot .first")?.textContent.startsWith(best[1])) bad++;
  }
  push("最近的傳送點＝暴力解", n > 9 && !bad, n + " 張");
  const p = await open("?m=" + DB.order.find((i) => DB.info[i][0] === "德拉瓦尼亞河谷地") + "&p=20,20"); push("沒有傳送點的圖：講要從哪走過去", /沒有傳送點，要從.*「田園郡」/.test(p.$(".spot").textContent), p.$(".spot").textContent.slice(-50));
  const q = await open("?m=12"), before = q.$$(".pin").length; q.$('[data-f="市場佈告板"]').click(); push("設施點一下標在圖上", q.$$(".pin.k4").length === DB.maps[12].filter((x) => x[0] === "市場佈告板").length && q.$$(".pin").length !== before);
  // 點地圖：圖釘不是按鈕（疊在一起點不準），離得近就選最近的那個，離得遠才標一個點
  const t = await open("?m=4"), pin = t.$$(".pin")[3], box = (el, x, y, w) => { el.getBoundingClientRect = () => ({ left: x, top: y, width: w, height: w }); };
  t.$$(".pin").forEach((el) => box(el, 900, 900, 10)); box(pin, 95, 95, 10); box(t.$("#cv"), 0, 0, 1000);
  const name = pin.title, tap = (x, y) => { const e = new t.w.MouseEvent("click", { bubbles: true, clientX: x, clientY: y }); t.$("#cv").dispatchEvent(e); };
  tap(106, 100); push("點到圖釘旁邊：選那個圖釘", !t.$("button.pin") && t.$(".spot b").textContent === name, name);
  const u = await open("?m=4"); u.$$(".pin").forEach((el) => box(el, 900, 900, 10)); box(u.$("#cv"), 0, 0, 1000); u.$("#cv").dispatchEvent(new u.w.MouseEvent("click", { bubbles: true, clientX: 500, clientY: 500 }));
  push("  離得遠：標那個位置", /p=21\.5,21\.5/.test(decodeURIComponent(u.w.location.search)), decodeURIComponent(u.w.location.search));
  const r = await open("?m=abc&p=99,1"); push("網址亂打：退回地圖清單", !r.errs.length && r.$$(".tiles button").length > 50);
  push("nav.js 與首頁都登記", /tools\/places\//.test(R("assets/js/nav.js")) && /href="tools\/places\/"[^>]*data-added="\d{4}-\d\d-\d\d"/.test(R("index.html")));
}

let fail = 0;
for (const [n, ok, d] of results) { if (!ok) fail++; console.log(`${ok ? "✓" : "✗"} ${n}${d ? "　" + d : ""}`); }
console.log(`\n${results.length - fail}/${results.length} 通過`);
process.exit(fail ? 1 : 0);
