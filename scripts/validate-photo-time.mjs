// 截圖時間與天氣回歸 — 改完 tools/photo-time/（讀檔名的規則在 when.js）、eorzea-weather.js、window-calc.js、ics.js 後必跑。
//
// 最重要的三件：
// ① 檔名讀成對的時間：日月年和年月日會搞混、下午要加 12 小時，錯了畫面上看不出來。
// ② 天氣和 ET 和天氣頁用的是同一份算法；「下次什麼時候」每一段都真的是那個時間、那個天氣（拿笨方法每 10 秒看一次）。
// ③ 截圖不離開瀏覽器：沒有任何上傳，也不存圖。
//
// 需要 jsdom：npm i jsdom --no-save
// 執行（repo 根目錄）：node scripts/validate-photo-time.mjs

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

process.env.TZ = "Asia/Taipei";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), ".."), R = (f) => readFileSync(join(ROOT, f), "utf8");
const { JSDOM } = await import("./lib/jsdom.mjs");
const { fromName, fromFile } = await import("../tools/photo-time/when.js");
const results = [], push = (n, ok, d = "") => results.push([n, ok, d]);
const NOW = new Date(2026, 11, 29, 20, 0, 0).getTime(), at = (...a) => new Date(a[0], a[1] - 1, ...a.slice(2)).getTime();

// ── ① 檔名 ─────────────────────────────────────────
{
  const T = [
    ["ffxiv_31072021_164028_968.png", at(2021, 7, 31, 16, 40, 28)], ["ffxiv_05122026_010203_004.jpg", at(2026, 12, 5, 1, 2, 3)], ["20231220213305_1.jpg", at(2023, 12, 20, 21, 33, 5)],
    ["FINAL FANTASY XIV_20231220213305.png", at(2023, 12, 20, 21, 33, 5)], ["ffxiv_dx11 2023-12-20 21-33-05.png", at(2023, 12, 20, 21, 33, 5)], ["Final Fantasy XIV 2023.12.20 - 21.33.05.07.png", at(2023, 12, 20, 21, 33, 5)],
    ["螢幕擷取畫面 2023-12-20 213305.png", at(2023, 12, 20, 21, 33, 5)], ["FINAL FANTASY XIV 2023_12_20 下午 09_33_05.png", at(2023, 12, 20, 21, 33, 5)], ["FINAL FANTASY XIV 2023_12_20 上午 12_03_05.png", at(2023, 12, 20, 0, 3, 5)],
    ["Screenshot 2023-12-20 at 9.33.05 PM.png", at(2023, 12, 20, 21, 33, 5)], ["截圖 2023-12-20 下午12.33.05.png", at(2023, 12, 20, 12, 33, 5)], ["ffxiv_dx11 2023-2-3 1_02_03.jpg", at(2023, 2, 3, 1, 2, 3)], ["20201010101010_1.jpg", at(2020, 10, 10, 10, 10, 10)],
  ];
  const wrong = T.filter(([n, t]) => fromName(n, NOW) !== t);
  push(`檔名讀出拍攝時間：${T.length} 種寫法`, !wrong.length, wrong.map((x) => x[0] + " → " + fromName(x[0], NOW)).join("；"));
  const none = ["image.png", "IMG_1234.HEIC", "未命名.png", "ffxiv_99999999_164028_968.png", "20120101_120000.png", "ffxiv_31022024_164028_968.png", "ffxiv_01012030_164028_968.png", "123456789012345678.png", "1920x1080.png", "", null];
  const got = none.filter((n) => fromName(n, NOW) != null);
  push("  沒有時間、不可能的日期、還沒到的日期都不硬猜", !got.length, got.join("、"));
  // 日月年與年月日：2013～2026 的每一天兩種寫法都要讀成同一天
  let bad = 0, n = 0;
  for (let d = at(2013, 8, 27, 12); d < NOW; d += 864e5) {
    const x = new Date(d), y = x.getFullYear(), p = (v) => String(v).padStart(2, "0"), m = p(x.getMonth() + 1), a = p(x.getDate()); n++;
    if (fromName(`ffxiv_${a}${m}${y}_120000_000.png`, NOW) !== d || fromName(`${y}${m}${a}120000_1.jpg`, NOW) !== d) bad++;
  }
  push(`  開服到現在 ${n} 天，日月年和年月日都讀成同一天`, !bad, String(bad));
  const f = (name, ago) => fromFile({ name, lastModified: NOW - ago }, NOW);
  push("  檔名沒有才用修改時間；剛存下來的不算", f("a.png", 9e6).from === "file" && f("a.png", 9e6).ms === NOW - 9e6 && f("image.png", 500).from === "" && f("image.png", 500).ms === null && f("ffxiv_31072021_164028_968.png", 500).from === "name");
}

// ── ② 頁面 ─────────────────────────────────────────
const dom = new JSDOM(R("tools/photo-time/index.html").replace(/<script[^>]*src=[^>]*><\/script>/g, "").replace(/<link[^>]*>/g, ""), { url: "https://x.test/tools/photo-time/", runScripts: "outside-only", pretendToBeVisual: true }), w = dom.window;
const asked = [];
Object.assign(globalThis, { document: w.document, location: w.location, localStorage: w.localStorage, history: w.history, window: w, fetch: async (u) => (asked.push(u), { ok: true, json: async () => JSON.parse(R("data/maps.json")) }) });
for (const k of ["OfficialTerms", "SGT_ics"]) w.eval(R(k === "OfficialTerms" ? "assets/js/official-terms.js" : "assets/js/ics.js"));
let made = 0; w.URL.createObjectURL = globalThis.URL.createObjectURL = () => "blob:x" + ++made; w.URL.revokeObjectURL = globalThis.URL.revokeObjectURL = () => {};
await import("../tools/photo-time/photo-time.js"); await new Promise((r) => setTimeout(r, 200));
const { getWeatherAt, wi, fmtET } = await import("../assets/js/eorzea-weather.js");
const $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)], q = () => new URLSearchParams(w.location.search);
const set = (s, v) => { const e = $(s); if (e.type === "checkbox") e.checked = v; else e.value = v; e.dispatchEvent(new w.Event("change", { bubbles: true })); };
const drop = (name, ago = 9e8, type = "image/png") => { const e = new w.Event("drop", { bubbles: true, cancelable: true }); e.dataTransfer = { files: [{ name, type, lastModified: Date.now() - ago }] }; w.document.dispatchEvent(e); };
{
  const ids = $$("#map option[value]").map((o) => +o.value).filter(Boolean), wx = R("tools/weather/index.html"), W = [...wx.slice(wx.indexOf("const GROUPS"), wx.indexOf("\n};", wx.indexOf("const GROUPS"))).matchAll(/mapId:\s*(\d+)/g)].map((m) => +m[1]);
  const lost = W.filter((i) => !ids.includes(i)), name = $$("#map option").map((o) => o.textContent);
  push("地圖選單：天氣頁有的都有，沒有同名的兩張", !$("#main").hidden && $("#load").hidden && !lost.length && new Set(name).size === name.length && ids.length > 65, `${ids.length} 張；缺 ${lost.join("、")}`);
  const t = at(2021, 7, 31, 16, 40, 28);
  drop("ffxiv_31072021_164028_968.png");
  push("拖一張截圖進來：時間、預覽、ET", $("#at").value === "2021-07-31T16:40:28" && $("#shot").src === "blob:x1" && $("#src").textContent.includes("檔名") && $("#out").textContent.includes(fmtET(t)) && +q().get("t") === t / 1000);
  push("  還沒選地圖就請人選", $("#out").textContent.includes("選是在哪張地圖拍的") && !$("#next").textContent);
  set("#map", 857);
  const k = getWeatherAt(857, t);
  push("  選了地圖：天氣和天氣頁的算法相同", $(".big").textContent.includes(wi(k).name) && q().get("m") === "857" && w.localStorage.getItem("ffxiv_photo_map") === "857", wi(k).name);
  // 笨方法：清單的每一段，每 10 秒看一次都要是那個時間（前後 1 小時）、那個天氣；而且中間沒有漏掉的
  const rows = () => $$(".nx li").map((li) => new URL(li.querySelector("a").href).searchParams.get("dates").split("/").map((s) => Date.parse(s.replace(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/, "$1-$2-$3T$4:$5:$6Z"))));
  const et = (x) => (x / 175000) % 24, near = (x, y, tol) => { const d = Math.abs(et(x) - et(y)); return Math.min(d, 24 - d) <= tol + 0.02; };
  const scan = (l, map, tol, same) => { const until = l[l.length - 1][1]; let bad = 0, n = 0; for (let x = Math.max(Date.now(), l[0][0]) + 5000; x < until; x += 10000) { const yes = near(x, t, tol) && (!same || getWeatherAt(map, x) === k), edge = l.some(([a, b]) => Math.abs(x - a) < 12000 || Math.abs(x - b) < 12000); n++; if (!edge && yes !== l.some(([a, b]) => x >= a && x < b)) bad++; } return [bad, n]; };
  let l = rows(), [bad, n] = scan(l, 857, 1, true);
  push("  接下來 10 次＝每 10 秒看一次時間和天氣的笨方法", l.length === 10 && !bad && n > 500, `${n} 個時刻，不同 ${bad}`);
  set("#same", false); l = rows();
  push("  不管天氣：每 70 分鐘一次", q().get("any") === "1" && l.length === 10 && scan(l, 857, 1, false)[0] === 0 && l.slice(2).every((x, i) => Math.abs(x[0] - l[i + 1][0] - 4200000) < 2000));
  set("#same", true); set("#tol", "30"); l = rows();
  push("  前後差 30 分：每一段不超過半小時的兩倍", q().get("w") === "30" && l.every(([a, b]) => b - a <= 175000 + 1000) && scan(l, 857, 0.5, true)[0] === 0);
  let saved = null; const real = w.SGT_ics.save; w.SGT_ics.save = (e, f) => { saved = [e, f]; return e.length; }; $("#ics").click(); w.SGT_ics.save = real;
  push("  存成行事曆：筆數、編號不重複、寫得出地圖和天氣", saved[0].length === l.length && new Set(saved[0].map((e) => e.uid)).size === l.length && saved[0].every((e) => e.title.includes("奧闊帕恰山") && e.title.includes(wi(k).name)) && $("#said").textContent.includes("10 分鐘"));
  // 跨午夜
  const m = Math.floor(t / 4200000) * 4200000 + 175000 * 0.2; set("#at", (() => { const d = new Date(m), p = (v) => String(v).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; })()); set("#same", false); set("#tol", "120"); l = rows();
  push("  拍攝時間在 ET 午夜前後：前後差要跨過去", l.length === 10 && l.slice(1).every(([a, b]) => Math.abs(b - a - 700000) < 4000), JSON.stringify(l[1]?.map((x) => et(x).toFixed(2))));
}
{
  $("#clearWx").open = true; $("#clearWx").dispatchEvent(new w.Event("toggle"));
  const b = $$("#all [data-m]"), t = +q().get("t") * 1000;
  push("不記得在哪拍：每張地圖各在一種天氣底下，而且對", b.length === $$("#map option").length - 1 && b.every((x) => x.closest(".wxr").querySelector("b").textContent.includes(wi(getWeatherAt(+x.dataset.m, t)).name)));
  b.find((x) => x.dataset.m === "53").click();
  push("  點地圖就選那一張", $("#map").value === "53" && q().get("m") === "53" && $('#all [aria-pressed="true"]').dataset.m === "53");
  drop("image.png", 100);
  push("貼上的圖沒有時間：講明，時間留白，不拿現在當拍攝時間", $("#src").textContent.includes("沒有帶拍攝時間") && !$("#at").value && !q().get("t") && !$("#out").textContent.trim());
  drop("download.png", 9e8);
  push("  只有修改時間：用，但提醒可能是下載時間", $("#src").textContent.includes("下載") && !!$("#at").value);
  set("#at", "2010-01-01T00:00:00");
  push("  開服以前的時間不算", $("#src").textContent.includes("還沒開") && !$("#out").textContent.trim());
  const before = $("#at").value; drop("notes.txt", 9e8, "text/plain");
  push("  拖別種檔案進來不理它", $("#at").value === before);
}
{
  const src = R("tools/photo-time/photo-time.js") + R("tools/photo-time/when.js"), html = R("tools/photo-time/index.html");
  push("截圖不離開瀏覽器：只讀 maps.json，沒有上傳，存檔裡沒有圖", asked.length === 1 && asked[0].endsWith("data/maps.json") && !/fetch\(|XMLHttp|sendBeacon|FormData|toDataURL|FileReader|indexedDB/.test(src) && w.localStorage.length === 1);
  push("載入失敗的字、頁尾、nav.js 與首頁都在", /載入失敗/.test(src) && /page-footer/.test(html) && /tools\/photo-time\//.test(R("assets/js/nav.js")) && /href="tools\/photo-time\/"[^>]*data-added="\d{4}-\d\d-\d\d"/.test(R("index.html")));
}

let bad = 0;
for (const [n, ok, d] of results) { if (!ok) bad++; console.log(`${ok ? "✓" : "✗"} ${n}${d ? "　" + d : ""}`); }
console.log(`\n${results.length - bad}/${results.length} 通過`);
process.exit(bad ? 1 : 0);
