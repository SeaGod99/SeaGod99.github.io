// FATE 查詢回歸 — 改完 tools/fates/、data/fates.json 或 build-fates.mjs 必跑。
//
// 最重要的三件：
// ① 座標接的是同一個 FATE：拿獨立來源（consolegameswiki 五張圖的表，2026-12-26）逐筆比種類、等級、位置。
// ② 活動與聯動的 FATE 不可以混進來（平常根本不會出現）。
// ③ 等級：元素等級（優雷卡）與沒有等級的（新月島）不可以拿職業等級去比。
//
// 需要 jsdom：npm i jsdom --no-save
// 執行（repo 根目錄）：node scripts/validate-fates.mjs

import { JSDOM, VirtualConsole } from "./lib/jsdom.mjs";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isTw } from "./lib/tw-text.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const R = (f) => readFileSync(join(ROOT, f), "utf8");
const J = (f) => JSON.parse(R("data/" + f));
const results = [];
const push = (n, ok, d = "") => results.push([n, ok, d]);

const DB = J("fates.json"), D = DB.data, MAPS = new Map(J("maps.json").data.map((m) => [m.id, m])), by = new Map(D.map((r) => [r[0], r]));
const EUREKA = [414, 467, 484, 515], normal = (r) => r[3] && !DB.elem.includes(r[5]);

/* id 種類 等級 X Y（雷克蘭德、黑衣森林中央林區、基拉巴尼亞邊區、奧闊帕恰山、庫爾札斯西部高地） */
const WIKI = "1496 S 71 8.6 9.8,1505 D 71 29.1 23.2,1504 S 71 17.6 12,1507 N 71 14.6 18.5,1503 S 71 17.6 12,1510 N 71 20.6 28.1,1509 D 71 20.6 28.1,1499 S 71 19.4 21.5,1506 S 71 32.6 17.6,1500 G 71 21.8 24.1,1501 D 71 24.1 26.2,1497 S 71 10.3 22.1,1508 S 71 18.2 13.6,1498 N 71 34.7 9.8,1502 D 71 25.6 12.8,121 S 4 25 18,136 D 5 24 20,120 S 5 25 19,208 S 7 29 21,127 S 8 30 23,123 N 8 23 24,126 N 9 31 21,128 N 9 25 25,131 S 10 18 19,140 S 10 27 24,141 S 11 22 26,124 S 11 27 29,139 S 12 18 27,137 N 13 20 30,142 N 14 14 25,601 G 30 15 20,600 S 31 14.7 17.8,209 N 31 13 22,602 S 31 13 19,603 G 33 11 16,125 N 34 17 22,604 N 43 11 18,1115 S 60 12.2 11.1,1118 N 60 11.9 16.7,1122 D 60 23.6 11.2,1114 N 60 9 16.3,1119 N 60 18.1 11.4,1121 E 60 23.7 14,1120 E 60 28.6 12,1113 S 60 8.8 16.3,1126 S 60 12.7 13.5,1124 S 60 27.5 10.2,1116 S 60 10.1 12.6,1112 S 60 8.5 16.7,1140 S 61 13.7 20.2,1125 S 61 10.3 29,1128 S 61 10.6 18.9,1127 D 61 11.5 22.4,1130 N 61 17.7 17.2,1117 S 61 12 25.8,1129 N 61 14.5 23.7,1139 N 67 30.8 21.4,1135 N 67 30.8 21.4,1138 N 67 28.3 17.1,1137 N 67 27.8 27.8,1132 N 67 29.7 23.9,1133 G 67 27.3 25.3,1134 S 67 35.7 28.4,1131 D 67 31.4 29.6,1141 S 67 31.8 25.6,1136 G 67 34.4 26.1,1880 N 90 32 21.1,1881 S 90 32.8 15.6,1878 N 90 25.5 17.9,1883 S 91 25.6 9.8,1884 S 91 13.9 8.1,1882 S 91 23.2 13.3,1877 S 91 18.4 8,1885 D 91 20.4 10.4,1879 S 91 17 15.8,1890 N 93 15.9 22.5,1891 S 93 23 27.5,1893 S 93 28.5 28.4,1892 N 93 23 27.5,1887 S 93 19.7 28.6,1888 S 93 8.5 23.4,1894 D 93 24.6 24.8,1889 S 93 15.9 22.5,1886 S 93 36 27,809 S 50 26 18,792 N 50 30 21,814 N 50 27 26,810 N 50 26 18,796 N 50 27 14,787 S 50 27 31,807 N 50 30 28,789 S 50 24 22,801 S 50 33 14,788 S 50 31 31,813 S 50 31 34,816 S 50 31 32,815 N 50 31 32,791 S 50 30 21,794 S 51 19 21,812 N 51 19 14,793 N 51 20 33,811 S 51 19 14,800 S 51 13 19,798 S 51 8 10,805 S 51 17 13,802 S 51 12 10,795 S 51 16 20,817 N 51 17 22,909 N 56 12 23,908 S 56 23 27".split(",").map((l) => l.split(" "));

// ── ① 資料 ────────────────────────────────────────
{
  const gone = WIKI.filter(([i]) => !by.has(+i)), hit = WIKI.filter(([i]) => by.has(+i));
  push("獨立來源的 110 個 FATE 都有收", !gone.length && WIKI.length === 110, gone.map((x) => x[0]).join(" "));
  const kl = hit.filter(([i, k, lv]) => by.get(+i)[2] !== k || by.get(+i)[3] !== +lv);
  push("  種類與等級全部相同", !kl.length, kl.slice(0, 4).join("；"));
  const far = hit.filter(([i, , , x, y]) => by.get(+i)[6].length && !by.get(+i)[6].some((p) => Math.max(Math.abs(p[0] - x), Math.abs(p[1] - y)) <= 1.65));
  const none = hit.filter(([i]) => !by.get(+i)[6].length);
  push("  位置都在 1.6 以內；兩邊說法不同的兩個不給座標", !far.length && none.map((x) => x[0]).sort().join() === "1505,1508" && D.filter((r) => !r[6].length).length === 2, far.slice(0, 4).join("；"));

  push("沒有季節活動與聯動", !D.some((r) => /尋蛋趣|紅蓮祭|星芒祭|奪糕|切糕|雷光降世|不可思議的魔物|星歌異聞|炎獸|機械士兵|除蟲大作戰|咿咻打虎|露天公演/.test(r[1])), D.filter((r) => /祭/.test(r[1])).map((r) => r[1]).join("、"));
  push("名稱與說明都是台服字串、沒有沒換掉的標記", D.every((r) => isTw(r[1]) && isTw(r[7]) && !/[<>※]/.test(r[1] + r[7])));
  push("  說明裡引用的怪物名有換進去", by.get(1862)[1] === "惡魔的火種——" + J("monsters.json").data.find((m) => m.id === 13525)?.name, by.get(1862)[1]);
  push("地圖都查得到、座標在範圍內、沒有重複", D.every((r) => MAPS.has(r[5]) && r[6].every((p) => p[0] >= 1 && p[0] <= 43 && p[1] >= 1 && p[1] <= 43)) && by.size === D.length && new Set(D.map((r) => [r[1], r[3], r[5]].join())).size === D.length, D.length + " 個、" + new Set(D.map((r) => r[5])).size + " 張圖");
  push("  野外地圖一張都沒漏", [...MAPS.values()].filter((m) => m.type === "field").every((m) => D.some((r) => r[5] === m.id)));
  push("等級上限不超過 100", D.every((r) => r[4] >= r[3] && r[4] <= 100) && DB.elem.join() === EUREKA.join() && D.filter((r) => !r[3]).every((r) => r[5] === 967));

  const relic = J("relic-note.json").data.flatMap((b) => (b.fates || []).map((f) => [f.id, b.name, f.name]));
  const rb = relic.filter(([i, b]) => !by.has(i) || DB.books[by.get(i)[9]] !== b);
  push("文書的 FATE 目標全部標在對的書上", !rb.length && D.filter((r) => r[9]).length === relic.length, relic.length + " 個 " + rb.join("；"));
  const it = new Map(J("items.json").data.map((x) => [x.id, x])), mk = new Set(J("items-market.json").data.map((r) => r[0])), used = new Set([...D.flatMap((r) => r[8]), ...Object.values(DB.mapItems).flat()]);
  push("指定掉落：名稱＝items.json、市場頁都查得到", [...used].every((i) => DB.items[i] && it.get(i)?.name === DB.items[i][0] && mk.has(i)), used.size + " 件");
  const files = { "minions/": ["minions.json", (e) => String(e.id)], "collections/barding/": ["barding.json", (e) => "id:" + e.id], "collections/triple-triad/": ["triple-triad.json", (e) => "id:" + e.id], "collections/orchestrion/": ["orchestrion.json", (e) => "id:" + e.id] };
  const own = Object.values(DB.items).filter((x) => x[2]).map((x) => x[2]), badOwn = own.filter(([p, sk, k]) => !files[p] || !R(p + "index.html").includes(sk) || ![].concat(k).every((q) => J(files[p][0]).data.some((e) => files[p][1](e) === String(q))));
  push("  收藏品對得到收藏頁真的有的格", own.length > 10 && !badOwn.length, own.length + " 件 " + badOwn.slice(0, 3).join("；"));
  push("  整張圖都給的（十二魂晶、優雷卡水晶）記在地圖上，不逐列重複", Object.keys(DB.mapItems).length > 25 && D.every((r) => !(DB.mapItems[r[5]] || []).some((i) => r[8].includes(i))));
  push("版本＝目前台服版本（漏跑會紅）", DB.patch === J("_meta.json").gamePatch);
}

// ── ② 頁面 ────────────────────────────────────────
const HTML = R("tools/fates/index.html").replace(/<script[^>]*src=[^>]*><\/script>/g, "").replace(/<link[^>]*>/g, "");
const SCR = ["assets/js/official-terms.js", "assets/js/collection-owned.js", "assets/js/my-jobs.js", "tools/fates/fates.js"].map(R);
async function open(qs = "", ls = {}) {
  const vc = new VirtualConsole(), errs = [], copied = [];
  vc.on("jsdomError", (e) => { if (!/scrollTo/.test(String(e.message))) errs.push(String(e.detail || e.message)); });
  const dom = new JSDOM(HTML, { url: "https://x.test/tools/fates/" + qs, runScripts: "outside-only", virtualConsole: vc });
  const w = dom.window;
  Object.entries(ls).forEach(([k, v]) => w.localStorage.setItem(k, v));
  w.fetch = async (u) => ({ ok: true, json: async () => JSON.parse(R("data/" + u.split("/data/")[1])) });
  w.scrollTo = () => {};
  Object.defineProperty(w.navigator, "clipboard", { value: { writeText: async (t) => { copied.push(t); } } });
  SCR.forEach((s) => w.eval(s));
  await new Promise((r) => setTimeout(r, 60));
  const $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)];
  const type = async (s, v) => { $(s).value = v; $(s).dispatchEvent(new w.Event("input", { bubbles: true })); await new Promise((r) => setTimeout(r, 200)); };
  return { w, $, $$, errs, copied, type };
}
{
  const p = await open();
  push("開頁沒有錯誤，每張地圖一格，特殊場景排最後", !p.errs.length && p.$$(".tile").length === new Set(D.map((r) => r[5])).size && p.$$("h3").pop().textContent === "特殊場景探索" && p.$("h3").textContent.includes("新生艾奧傑亞"), p.errs[0] || p.$$("h3").map((e) => e.textContent).join("、"));
  await p.type("#lvIn", "58");
  const want = new Set(D.filter((r) => normal(r) && r[3] <= 58 && r[4] >= 58).map((r) => r[5]));
  push("填等級：只留有適合的地圖，優雷卡與新月島不拿來比", p.$$(".tile").length === want.size && p.$$(".tile").every((a) => want.has(+a.dataset.m)) && !p.$$(".tile").some((a) => DB.special.includes(+a.dataset.m)), want.size + " 張");
  const m = [...want][0], n = D.filter((r) => r[5] === m && r[3] <= 58 && r[4] >= 58).length;
  push("  格子上的「適合幾個」算得對", p.$(`.tile[data-m="${m}"] .fit`).textContent === `適合 Lv58 的 ${n} 個` && p.w.location.search === "?lv=58");
  push("  等級記得住", p.w.localStorage.getItem("ffxiv_fates_lv") === "58");
  await p.type("#lvIn", "abc"); await p.type("#lvIn", "");
  push("  清掉就全部回來", p.$$(".tile").length === new Set(D.map((r) => r[5])).size && p.w.localStorage.getItem("ffxiv_fates_lv") === null);
}
{
  const l = D.filter((r) => r[5] === 4), pts = l.reduce((s, r) => s + r[6].length, 0), p = await open("?m=4");
  push("一張圖：每個 FATE 一列、每個出現點一根圖釘", !p.errs.length && p.$$(".ft").length === l.length && p.$$(".pin").length === pts && p.$("h2").textContent.startsWith("黑衣森林中央林區"), l.length + " 列 " + pts + " 釘");
  const row = p.$('.ft[data-id="196"]'), pins = p.$$('.pin[data-id="196"]').map((e) => e.textContent);
  push("  好幾個出現點的，座標上的編號＝圖釘編號", pins.length === 2 && [...row.querySelectorAll(".xy i")].map((e) => e.textContent).join() === pins.join() && row.querySelector(".no").textContent === pins.join("–"), pins.join());
  const xy = by.get(121)[6][0], sf = MAPS.get(4).sizeFactor / 100, pin = p.$('.pin[data-id="121"]');
  push("  圖釘位置＝座標換算", Math.abs(parseFloat(pin.style.left) - (xy[0] - 1) * sf / 41 * 100) < 0.02 && Math.abs(parseFloat(pin.style.top) - (xy[1] - 1) * sf / 41 * 100) < 0.02);
  p.$('.ft[data-id="121"] .xy').click(); await new Promise((r) => setTimeout(r, 10));
  push("  按座標複製 /coord", p.copied[0] === `/coord ${xy[0].toFixed(1)} ${xy[1].toFixed(1)} 黑衣森林中央林區`, p.copied[0]);
  p.$('[data-k="N"]').click();
  push("  篩種類：列與圖釘一起變，可以複選", p.$$(".ft").length === l.filter((r) => r[2] === "N").length && p.$$(".pin").every((e) => e.classList.contains("kN")) && p.w.location.search === "?m=4&k=N");
  p.$('[data-k="D"]').click();
  push("    再選一種", p.$$(".ft").length === l.filter((r) => "ND".includes(r[2])).length && p.w.location.search === "?m=4&k=ND");
  const rl = l.find((r) => r[9]), a = p.$(`.ft[data-id="${rl[0]}"] a[href*="relic-note"]`);
  push("  文書目標連到那一本（文書頁認得的寫法）", decodeURIComponent(a.getAttribute("href")) === "../relic-note/?id=book:" + DB.books[rl[9]] && /indexOf\('book:'\)/.test(R("tools/relic-note/index.html")), a.textContent);
}
{
  const p = await open("?id=1505");
  push("?id= 攤開那張圖並標出那一個；沒有座標的講出來", p.$(".ft.hit")?.dataset.id === "1505" && /不列/.test(p.$(".ft.hit .ps").textContent) && !p.$('.pin[data-id="1505"]'));
  const q = await open("?m=414&lv=30"), r = await open("?m=967");
  push("優雷卡寫元素等級、不標「要等級同步」；新月島不寫等級", /元素Lv/.test(q.$("h2").textContent) && !/等級同步/.test(q.$("#main").textContent) && !q.$(".unfit") && !/Lv|・/.test(r.$("h2").textContent), q.$("h2").textContent + "｜" + r.$("h2").textContent);
  const s = await open("?m=4&lv=60"), low = D.filter((x) => x[5] === 4 && x[4] < 60).length;
  push("超過上限的標「要等級同步」", s.$$(".ft").filter((e) => /要等級同步/.test(e.textContent)).length === low, low + " 個");
}
{
  const p = await open("?q=" + encodeURIComponent("奧汀"));
  push("搜名稱：列出每張圖的，連得過去", p.$$(".ft").length === D.filter((r) => r[1].includes("奧汀") || r[8].some((i) => DB.items[i][0].includes("奧汀"))).length && p.$$(".ft a[data-m]").length === p.$$(".ft").length, p.$$(".ft").length + " 個");
  await p.type("#q", "處女之魂晶");
  push("搜整張圖都給的東西：給地圖", p.$$(".tile").length === 1 && +p.$(".tile").dataset.m === 4 && !p.$(".ft"));
  await p.type("#q", "<b>x");
  push("找不到就講出來，不當成標籤", /沒有叫「<b>x」/.test(p.$("#main").textContent));
  p.$("#q").value = "";
}
{
  const e = Object.entries(DB.items).find(([, x]) => x[2] && x[2][0] === "minions/"), row = D.find((r) => r[8].includes(+e[0]));
  const p = await open("?m=" + row[5]), q = await open("?m=" + row[5], { ffxiv_minions_owned: JSON.stringify([+e[1][2][2]]) });
  const t = (x) => x.$(`.ft[data-id="${row[0]}"] .gv`).textContent;
  push("收藏品標出有沒有（寵物存的是數字）", /還沒有/.test(t(p)) && /✓ 已有/.test(t(q)), e[1][0]);
  push("  連到收藏頁那一格", p.$(`.ft[data-id="${row[0]}"] .gv a`).getAttribute("href") === "../../minions/?id=" + e[1][2][2]);
}
{
  push("nav.js 與首頁都登記", /tools\/fates\//.test(R("assets/js/nav.js")) && /href="tools\/fates\/"[^>]*data-added="\d{4}-\d\d-\d\d"/.test(R("index.html")));
  push("頁面有載收藏進度與官方名詞", /collection-owned\.js/.test(R("tools/fates/index.html")) && /official-terms\.js/.test(R("tools/fates/index.html")) && existsSync(join(ROOT, "assets/css/common.css")) && /common\.css/.test(R("tools/fates/index.html")));
}

let fail = 0;
for (const [n, ok, d] of results) { if (!ok) fail++; console.log(`${ok ? "✓" : "✗"} ${n}${d ? "　" + d : ""}`); }
console.log(`\n${results.length - fail}/${results.length} 通過`);
process.exit(fail ? 1 : 0);
