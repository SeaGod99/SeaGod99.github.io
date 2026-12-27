// validate-achievements.mjs — 成就追蹤頁（/collections/achievements/）的回歸
//
// 什麼時候跑：改了 collections/achievements/、scripts/build-achievements.mjs、
// data/achievements.json，或命令面板索引（build-site-index.mjs）之後。
//
// 最重要的三條：
//   ① **畫面上的字都要是台服字串**。分類名與稱號名 2026-10-04 起取自台服客戶端解包
//      （thewakingsands/ffxiv-datamining-tc，建置時與 Teamcraft 成就名比對一致才收）；
//      英文分類名只能拿來搜尋，**畫面上不准出現英文詞**——台服本身就用拉丁字的官方字串
//      （「PvP」、聯動稱號「Monster Hunter」）是唯一的例外，而且例外名單由資料自己長出來。
//   ② 物品獎勵連到收藏頁時，`?id=` 的值要真的對得到該頁的 keyOf（寵物頁是純 id、其餘是 id:<id>），
//      對不上的話連過去會安靜地捲不到東西。
//   ③ 命令面板索引裡「成就」要排在**最後一類**：面板目前只取索引順序前 40 筆、不依相關度排序，
//      成就 3,349 筆排前面會把職業行會等小類別擠出去（搜「騎士」）。面板改成依相關度排序後可拿掉。
//
// 相依：jsdom（npm i jsdom --no-save）
// 執行（repo 根目錄）：node scripts/validate-achievements.mjs

import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { isTw, isTranslated } from "./lib/tw-text.mjs";

let JSDOM, VirtualConsole;
try { ({ JSDOM, VirtualConsole } = await import("./lib/jsdom.mjs")); }
catch { console.error("需要 jsdom：npm i jsdom --no-save"); process.exit(2); }

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PAGE = "collections/achievements/index.html";
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const results = [];
const push = (n, ok, d = "") => results.push([n, !!ok, d]);

// ───────────────────────── 資料層 ─────────────────────────
const db = JSON.parse(read("data/achievements.json"));
const A = db.data;
const meta = JSON.parse(read("data/_meta.json"));
const pnum = (p) => { const m = p == null ? null : String(p).match(/^(\d+)\.(\d+)/); return m ? parseFloat(`${m[1]}.${m[2].padEnd(2, "0")}`) : null; };
const released = (p) => { const v = pnum(p), g = pnum(meta.gamePatch); return v == null || g == null || v <= g; };
const visible = A.filter((a) => a.name && released(a.patch));

push("成就數量 ≥ 3,000 且 count 與資料一致", A.length >= 3000 && db.count === A.length, `${A.length} 筆`);
push("每筆成就名都過台服守門 isTw()", A.every((a) => isTw(a.name)), A.filter((a) => !isTw(a.name)).slice(0, 3).map((a) => a.id).join(","));
push("達成條件不是 null 就要過 isTw()", A.every((a) => a.desc == null || isTw(a.desc)));
// 10-04 起多了條件結構：sr 系列、ck 條件種類、lk 站內連結、h 遊戲內隱藏、pre 前置、inf 推論（都不是稱號名／分類名）
const ALLOWED = new Set(["id", "name", "desc", "pts", "patch", "icon", "item", "title", "ord", "ct", "sr", "ck", "lk", "h", "pre", "inf"]);
const extra = new Set();
for (const a of A) for (const k of Object.keys(a)) if (!ALLOWED.has(k)) extra.add(k);
push("資料只有既定的欄位", extra.size === 0, [...extra].join(","));
// 稱號：台服稱號名（字串），男女角色不同時是兩個字串；查不到台服名才退回旗標 1
const okTitle = (t) => t === undefined || t === 1 || (typeof t === "string" && isTranslated(t)) ||
  (Array.isArray(t) && t.length === 2 && t.every((x) => typeof x === "string" && isTranslated(x)) && t[0] !== t[1]);
push("稱號名都是台服字串（男女不同時才是兩個）", A.every((a) => okTitle(a.title)), A.filter((a) => !okTitle(a.title)).slice(0, 3).map((a) => a.id).join(","));
/* 客戶端解包落後時（2026-11-17，台服 7.3）：稱號名只有客戶端的 Title 表有（Teamcraft 沒有台服稱號表），這一版新成就的
   稱號暫時退回旗標 1。只放行「台服版本清單最後一筆是 Teamcraft 來源、而且成就在那份清單裡」的——其餘照舊不准退回 */
const { TW_RELEASES } = await import("./lib/tw-releases.mjs");
const lastRel = TW_RELEASES[TW_RELEASES.length - 1];
const pendingTitle = new Set(!lastRel.client ? JSON.parse(read(join("scripts", "lib", lastRel.file))).achievements : []);
const noTitle = A.filter((a) => a.title === 1);
push("  有稱號獎勵的成就都有稱號名（沒有退回旗標的；客戶端解包還沒出的這一版除外）", noTitle.every((a) => pendingTitle.has(a.id)),
  `${noTitle.length} 個沒有名字` + (noTitle.length ? `（${noTitle.filter((a) => pendingTitle.has(a.id)).length} 個是台服 ${lastRel.version} 的、等客戶端解包）` : ""));
// 分類：信封的 kinds／cats，每個成就的 ct 都查得到；名稱是台服字串，英文只當參照
const KINDS = db.kinds || {}, CATS = db.cats || {};
push("每個成就的分類都查得到（ct → cats → kinds）", A.every((a) => CATS[a.ct] && KINDS[CATS[a.ct][0]]), `${Object.keys(KINDS).length} 個大分類、${Object.keys(CATS).length} 個分類`);
push("  分類名是台服字串、附英文參照", Object.values(CATS).every((c) => isTranslated(c[1]) && c[2] && /[A-Za-z]/.test(c[2])) &&
  Object.values(KINDS).every((k) => isTranslated(k[0]) && k[1]), "");
push("  建置時有比對台服解包與 Teamcraft 的一致率（低於 99% 中止）", /rate < 0\.99/.test(read("scripts/build-achievements.mjs")), "");
// ck 是本站自己的描述性分類，值只能是建置腳本 KIND_OF_TYPE 裡的那幾個字（**不准變成遊戲內的分類名**）
const BUILD = read("scripts/build-achievements.mjs");
const kindBlock = (BUILD.match(/const KIND_OF_TYPE = \{([\s\S]*?)\};/) || [])[1] || "";
const OUR_KINDS = new Set([...kindBlock.matchAll(/"([^"]+)"/g)].map((m) => m[1]).concat(["其他"]));
const badCk = A.filter((a) => a.ck && !OUR_KINDS.has(a.ck));
push("條件種類 ck 只用本站自己的描述性分類（不是遊戲內分類名）", OUR_KINDS.size > 5 && badCk.length === 0, [...new Set(badCk.map((a) => a.ck))].slice(0, 3).join(","));
const ords = A.map((a) => a.ord).sort((x, y) => x - y);
push("ord 是 0..N-1 的連續名次", ords.every((v, i) => v === i));
push("資料順序就是 ord 順序（頁面的「預設排序」＝遊戲內排列）", A.every((a, i) => a.ord === i));
push("物品獎勵名都過 isTw()", A.every((a) => !a.item || isTw(a.item.n)));

// ② 收藏頁連結的 key 要對得到該頁的 keyOf
const KEYOF = {
  "collections/mounts/": ["mounts", (e) => "id:" + e.id],
  "minions/": ["minions", (e) => String(e.id)],
  "collections/orchestrion/": ["orchestrion", (e) => "id:" + e.id],
  "collections/emotes/": ["emotes", (e) => "id:" + e.id],
  "collections/barding/": ["barding", (e) => "id:" + e.id],
  "collections/ornaments/": ["ornaments", (e) => "id:" + e.id],
  "collections/triple-triad/": ["triple-triad", (e) => "id:" + e.id],
};
const keySets = {};
for (const [p, [f, fn]] of Object.entries(KEYOF)) keySets[p] = new Set(JSON.parse(read(`data/${f}.json`)).data.map(fn));
const linked = A.filter((a) => a.item && a.item.p);
const badLinks = linked.filter((a) => !keySets[a.item.p] || !keySets[a.item.p].has(a.item.k));
push("物品獎勵的收藏頁連結全部對得到該頁的 keyOf", linked.length > 0 && badLinks.length === 0, `${linked.length} 條，錯 ${badLinks.length}：${badLinks.slice(0, 3).map((a) => a.id).join(",")}`);

// ── 獎勵內容（2026-10-04）──
{
  const items = new Map(JSON.parse(read("data/items.json")).data.map((x) => [x.id, x]));
  const equip = JSON.parse(read("data/equip.json"));
  const jobNames = new Set(Object.values(equip.names));
  const rewarded = A.filter((a) => a.item);
  push("每個物品獎勵都有種類標籤", rewarded.every((a) => a.item.c && isTw(a.item.c)), rewarded.filter((a) => !a.item.c).slice(0, 3).map((a) => a.id).join(","));
  push("  有圖示的道具都帶了圖示", rewarded.every((a) => !items.get(a.item.id)?.icon || a.item.i === items.get(a.item.id).icon));
  const gear = rewarded.filter((a) => items.get(a.item.id)?.equip);
  push("裝備獎勵都有部位／裝備等級／品級／可裝備職業", gear.length > 0 && gear.every((a) => a.item.eq && a.item.eq.slot && a.item.eq.lv && a.item.eq.il && a.item.eq.jobs), `${gear.length} 件`);
  /* 職業名鐵則：個別職業一律是 equip.json 的名字（10-11 起 equip.json 就是台服官方名：木工師…漁師）。
     jobCategories 只准用它的兩個群組字串——它的單一職業字串有時寫法不同，而且要跟全站同一個來源。 */
  const GROUPS = new Set(["所有職業", "戰鬥精英 魔法導師"]);
  const badJobs = gear.filter((a) => !GROUPS.has(a.item.eq.jobs) && !a.item.eq.jobs.split("、").every((n) => jobNames.has(n)));
  push("  可裝備職業只用 equip.json 的職業名（或兩個官方群組字串），沒有舊譯", badJobs.length === 0, badJobs.slice(0, 3).map((a) => a.item.eq.jobs).join(" ｜ "));
  const cards = rewarded.filter((a) => a.item.p === "collections/triple-triad/");
  const tt = new Map(JSON.parse(read("data/triple-triad.json")).data.map((c) => ["id:" + c.id, c]));
  push("幻卡獎勵連到幻卡頁，而且卡名與道具名對得上", cards.length >= 20 && cards.every((a) => a.item.n === "九宮幻卡：" + tt.get(a.item.k)?.name), `${cards.length} 張`);
}

// ───────────────────────── 登記 ─────────────────────────
const m = meta.databases.find((d) => d.file === "achievements.json");
push("_meta.json 有登記且筆數一致", m && m.count === A.length, m ? `${m.count}` : "沒登記");
push("nav.js 的 TOOLS 有這頁", /p:\s*'collections\/achievements\/'/.test(read("assets/js/nav.js")));
push("首頁有入口卡片且帶 data-added", /href="collections\/achievements\/"[^>]*data-added="\d{4}-\d{2}-\d{2}"/.test(read("index.html")));
const idx = JSON.parse(read("data/site-index.json"));
const ti = idx.types.findIndex((t) => t.label === "成就");
// 10-03 起「任務」（5,130 筆）也是大類別，與成就一起排在最後；兩個都在其他類別之後就對了
const tailFrom = idx.types.findIndex((t) => t.label === "成就" || t.label === "任務");
push("③ 命令面板索引的「成就」排在一般類別之後（大類別區）", ti >= 0 && ti >= tailFrom && idx.types.slice(tailFrom).every((t) => t.label === "成就" || t.label === "任務"), idx.types.map((t) => t.label).join(","));
const idxN = idx.data.filter((r) => r[1] === ti).length;
push("索引裡的成就數＝頁面可見數（同一道版本閘門）", idxN === visible.length, `索引 ${idxN}／頁面 ${visible.length}`);

// ───────────────────────── 頁面（jsdom） ─────────────────────────
async function boot(query = "", seed = null) {
  const html = read(PAGE);
  const vc = new VirtualConsole();
  const errors = [];
  vc.on("jsdomError", (e) => errors.push(e.message));
  vc.on("error", (...a) => errors.push(a.join(" ")));
  const blocks = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)];
  let stripped = html;
  for (const b of blocks) stripped = stripped.replace(b[0], "");
  const dom = new JSDOM(stripped, {
    runScripts: "dangerously",
    url: "https://seagod99.github.io/collections/achievements/" + query,
    virtualConsole: vc,
    beforeParse(window) {
      window.fetch = async (url) => {
        const rel = String(url).replace(/^.*?(data|assets)\//, "$1/");
        return { ok: true, json: async () => JSON.parse(read(rel)) };
      };
      window.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
      window.HTMLElement.prototype.scrollIntoView = function () {};
      if (seed) for (const [k, v] of Object.entries(seed)) window.localStorage.setItem(k, v);
    },
  });
  const { window } = dom;
  for (const f of ["assets/js/toast.js", "assets/js/patch-gate.js", "assets/js/collection-tracker.js"]) window.eval(read(f));
  for (const b of blocks) { try { window.eval(b[1]); } catch (e) { errors.push("inline: " + e.message); } }
  await new Promise((r) => setTimeout(r, 1200));
  return { window, doc: window.document, errors };
}

{
  const { doc, errors } = await boot();
  push("頁面渲染出控制面且 console 乾淨", doc.querySelector("#ct-clear") && errors.length === 0, errors.slice(0, 2).join(" | "));
  push("進度分母＝可見成就數", doc.querySelector("#ct-total")?.textContent === String(visible.length), doc.querySelector("#ct-total")?.textContent);
  const cards = [...doc.querySelectorAll(".col-card")];
  push("一頁 60 張卡", cards.length === 60, `${cards.length}`);
  // ① 畫面上不得出現英文詞（No.／ver 是本站自己的標籤）
  // 例外名單由資料長出來：台服官方的拉丁字串（大分類「PvP」、聯動稱號…）
  const official = [...Object.values(db.kinds || {}).map((k) => k[0]), ...Object.values(db.cats || {}).map((c) => c[1]),
    ...A.flatMap((a) => (Array.isArray(a.title) ? a.title : typeof a.title === "string" ? [a.title] : []))]
    .filter((x) => /[A-Za-z]/.test(x)).sort((x, y) => y.length - x.length);
  let gridText = doc.querySelector("#ct-root").textContent.replace(/No\.\d+|ver \d+\.\d+/g, "");
  for (const o of official) gridText = gridText.split(o).join("");
  const eng = gridText.match(/[A-Za-z]{3,}/g) || [];
  push("① 控制面與卡片沒有英文詞（台服官方的拉丁字串除外）", eng.length === 0, eng.slice(0, 5).join(","));
  const pts = visible.reduce((s, a) => s + a.pts, 0);
  const line = () => doc.querySelector("#ac-points")?.textContent || "";
  push("點數合計：一開始是 0 / 總點數", line().includes(`0 / ${pts.toLocaleString("en-US")}`), line());
  const first = visible[0];
  cards[0].querySelector(".ct-check")?.click();
  await new Promise((r) => setTimeout(r, 50));
  push("勾第一張後，已達成點數＝該成就點數", line().includes(`已達成點數 ${first.pts} /`), line());
  const firstTitled = visible.slice(0, 60).find((a) => a.title);
  const titledCard = firstTitled && cards.find((c) => c.textContent.includes(firstTitled.name));
  const tt = firstTitled && (Array.isArray(firstTitled.title) ? firstTitled.title.join("／") : firstTitled.title);
  push("有稱號獎勵的卡片顯示台服稱號名", !firstTitled || (titledCard && titledCard.textContent.includes(tt)), tt);
  const catOf = (a) => db.kinds[db.cats[a.ct][0]][0] + "・" + db.cats[a.ct][1];
  push("卡片標出分類（大分類・分類）", cards[0].textContent.includes(catOf(visible[0])), catOf(visible[0]));
}

{
  // ② 深連結：頑強騎士（id 921）在遊戲內排列第 93 位 → 第 2 頁；獎勵連到坐騎頁
  const target = A.find((a) => a.item && a.item.p === "collections/mounts/");
  const { doc } = await boot("?id=" + encodeURIComponent("id:" + target.id));
  const card = [...doc.querySelectorAll(".col-card")].find((c) => c.textContent.includes(target.name));
  push("?id=id:<成就 id> 會翻到那一筆所在的分頁", !!card, `${target.id} ${target.name}`);
  const a = card && card.querySelector(".ac-reward a");
  push("物品獎勵連到收藏頁的 ?id=", a && a.getAttribute("href") === `../../collections/mounts/?id=${encodeURIComponent(target.item.k)}`, a && a.getAttribute("href"));
}

{
  const { doc } = await boot("?f_reward=title");
  const cards = [...doc.querySelectorAll(".col-card")];
  push("「獎勵：稱號」篩選後每張卡都有稱號標籤", cards.length > 0 && cards.every((c) => /稱號/.test(c.textContent)), `${cards.length} 張`);
}

{
  // 獎勵內容的畫面：依種類篩、裝備那一行、幻卡連結
  const { doc } = await boot("?f_reward=" + encodeURIComponent("k:坐騎"));
  const cards = [...doc.querySelectorAll(".col-card")];
  const want = visible.filter((a) => a.item && a.item.c === "坐騎").length;
  push("「獎勵：坐騎」只列出獎勵是坐騎的成就", cards.length === Math.min(60, want) && cards.every((c) => c.querySelector(".ac-rw-kind")?.textContent === "坐騎"), `${cards.length}／${want}`);
  push("  獎勵篩選的種類由資料長出（含裝備、幻卡）", /裝備/.test(doc.querySelector("#ct-root").textContent) && /幻卡/.test(doc.querySelector("#ct-root").textContent), "");
  const g = await boot("?f_reward=" + encodeURIComponent("k:裝備"));
  const eqLine = g.doc.querySelector(".ac-rw-eq")?.textContent || "";
  push("裝備獎勵的卡片多一行部位・裝備等級・品級・職業", /裝備等級 \d+・品級 \d+・/.test(eqLine), eqLine);
  const t = await boot("?f_reward=" + encodeURIComponent("k:幻卡"));
  const a = t.doc.querySelector(".ac-reward a.ac-rw-name");
  push("幻卡獎勵連到幻卡頁的 ?id=id:<卡 id>", !!a && /collections\/triple-triad\/\?id=id%3A\d+/.test(a.getAttribute("href")), a && a.getAttribute("href"));
  push("  這幾條路徑 console 都乾淨", [g, t].every((x) => x.errors.length === 0), [g, t].flatMap((x) => x.errors).slice(0, 1).join(""));
}

{
  // 收藏頁的「成就」來源連到這頁（2026-10-03）：連過來的每一筆都要真的在頁面上（台服已開放、非舊版）
  const vis = new Set(visible.map((a) => a.id));
  let n = 0, miss = [];
  for (const f of ["mounts", "minions", "orchestrion", "barding", "emotes", "triple-triad", "hairstyles", "ornaments"]) {
    for (const e of JSON.parse(read(`data/${f}.json`)).data) for (const s of e.sources || []) {
      if (s.achievementId == null) continue;
      n++; if (!vis.has(s.achievementId)) miss.push(`${f}:${s.achievementId}`);
    }
  }
  push("收藏頁的成就來源都連得到這頁（台服已開放、非舊版）", n > 0 && miss.length === 0, `${n} 筆，缺 ${miss.length}：${miss.slice(0, 3).join(",")}`);
  const dom = new JSDOM("<!doctype html><body>", { runScripts: "outside-only", url: "https://seagod99.github.io/collections/mounts/" });
  dom.window.eval(read("assets/js/patch-gate.js"));
  dom.window.eval(read("assets/js/collection-tracker.js"));
  const h = dom.window.CollectionTracker.sourceWhere({ type: "成就", detail: "x", achievementId: 921 });
  push("  共用的 sourceWhere() 會畫出成就追蹤連結", /collections\/achievements\/\?id=id%3A921/.test(h), h.slice(0, 120));
}

// ── 條件結構（2026-10-04，第二輪路線圖 §10）──
{
  const byId = new Map(A.map((a) => [a.id, a]));
  const series = new Map();
  A.forEach((a) => { if (a.sr) { if (!series.has(a.sr[0])) series.set(a.sr[0], []); series.get(a.sr[0]).push(a); } });
  const badSeries = [...series.values()].filter((arr) => {
    const t = arr.map((a) => a.sr[1]).sort((x, y) => x - y);
    return arr.length < 2 || !t.every((v, i) => v === i + 1) || !arr.every((a) => a.sr[2] === arr.length);
  });
  push("系列：≥300 個，每個系列的階數是 1..N 連續", series.size >= 300 && badSeries.length === 0, `${series.size} 個系列，錯 ${badSeries.length}`);
  push("前置成就的 id 都在資料裡", A.every((a) => !a.pre || a.pre.every((id) => byId.has(id))));
  /* 連結要名稱對得上：任務連結的名稱一定出現在說明裡（或說明寫的是它去掉括號的部分）；
     釘住已知的錯配——#1165 說明寫羅波那但 Key 是俾斯麥的任務（#3626 原本也列在這裡，10-10 查證是誤判，見下） */
  // 中點摺成一種：說明是 7.25 客戶端（「・」），比對來源可能是舊版（「·」）——與建置腳本的 sp() 同一套
  const sp = (x) => String(x || "").replace(/[\s　]/g, "").replace(/[・·•‧]/g, "・");
  const badQ = A.filter((a) => (a.lk || []).some((l) => l[0] === "任務" && !sp(a.desc).includes(sp(l[1]).split("（")[0])));
  push("任務連結的任務名都寫在說明裡（名稱對得上才連）", A.some((a) => (a.lk || []).some((l) => l[0] === "任務")) && badQ.length === 0, badQ.slice(0, 3).map((a) => a.id).join(","));
  /* 10-10 任務名改取台服客戶端後，名字對得上的新任務（7.25）任務查詢頁還沒收——連過去是空白頁 */
  const qIdx = new Set(JSON.parse(read("data/quests/_index.json")).data.map((r) => r[0]));
  const badQT = A.filter((a) => (a.lk || []).some((l) => l[0] === "任務" && !qIdx.has(+String(l[2]).split("id=")[1])));
  push("  任務連結都指向任務查詢頁收錄的任務（data/quests/_index.json）", badQT.length === 0, badQT.slice(0, 3).map((a) => a.id).join(","));
  push("  已知錯配不連：#1165 沒有任務連結（說明寫羅波那、Key 是俾斯麥的任務）",
    !(byId.get(1165)?.lk || []).some((l) => l[0] === "任務"), "");
  /* #3626 原本也被當成錯配（「說明寫極、Key 對到一般難度」），10-10 查清楚是誤判：Key 20101 → CFC 1031 就是
     「極 澤蓮尼亞殲滅戰」，與說明一致。當時沒連上是因為 1031 的站內名是非官方的「澤蓮尼婭殲殛戰」；
     副本名改取台服客戶端後名字對上了。改釘「要連到極、不是一般難度（1030）」。 */
  push("  #3626 連到「極 澤蓮尼亞殲滅戰」（1031），不是一般難度",
    (byId.get(3626)?.lk || []).some((l) => l[0] === "副本" && l[2] === "tools/duty-codex/?id=duty:1031") &&
    !(byId.get(3626)?.lk || []).some((l) => l[2] === "tools/duty-codex/?id=duty:1030"), JSON.stringify(byId.get(3626)?.lk || null));
  const dun = new Set(JSON.parse(read("data/dungeons.json")).data.filter((d) => d.name).map((d) => "tools/duty-codex/?id=duty:" + d.id));
  push("副本連結都指向 dungeons.json 的 id", A.every((a) => (a.lk || []).every((l) => l[0] !== "副本" || dun.has(l[2]))));
  const STORES = new Set(["ffxiv_mounts_owned", "ffxiv_minions_owned", "ffxiv_orchestrion_owned", "ffxiv_barding_owned",
    "ffxiv_ornaments_owned", "ffxiv_triadcards_owned", "ffxiv_aether_currents_unlocked"]);
  const infAll = A.flatMap((a) => (a.inf || []).map((x) => [a, x]));
  push("推論只讀已知收藏頁的存檔，而且條件不是空的", infAll.length > 100 && infAll.every(([, x]) => STORES.has(x[0]) && (x[1] === "min" ? x[2] > 0 : x[2].length > 0)), `${infAll.length} 條`);
  push("  討伐筆記不推論（那頁把同一隻怪算成各職業共用）", !infAll.some(([, x]) => /hunting/.test(x[0])), "");
  push("  獎勵收藏品的推論只用在「只能從成就取得」的那件", infAll.filter(([, x]) => x[1] === "all" && x[0] !== "ffxiv_aether_currents_unlocked").every(([a]) => a.item && a.item.only), "");
  push("部族聲望頁收 ?tribe=（成就頁的部族關係連過去）", /new URLSearchParams\(location\.search\)\.get\('tribe'\)/.test(read("tools/beast-tribes/index.html")), "");
}
{
  // 勾高階 → 同系列低階一併勾、可復原
  const s3 = visible.find((a) => a.sr && a.sr[1] === 3 && !a.pre);
  const tier = (t) => visible.find((a) => a.sr && a.sr[0] === s3.sr[0] && a.sr[1] === t);
  const { window, doc } = await boot("?id=" + encodeURIComponent("id:" + s3.id));
  const card = [...doc.querySelectorAll(".col-card")].find((c) => c.textContent.includes(s3.name));
  card.querySelector(".ct-check").click();
  await new Promise((r) => setTimeout(r, 50));
  const done = () => new Set(JSON.parse(window.localStorage.getItem("ffxiv_achievements_done") || "[]"));
  push("勾系列第 3 階時，第 1、2 階一併勾上", done().has("id:" + s3.id) && done().has("id:" + tier(1).id) && done().has("id:" + tier(2).id), `${s3.name}`);
  const undo = [...doc.querySelectorAll(".sgt-sticky button")].find((b) => b.textContent === "復原");
  undo && undo.click();
  await new Promise((r) => setTimeout(r, 50));
  push("  提示可以復原（只取消一併勾上的，剛勾的那個保留）", !!undo && done().has("id:" + s3.id) && !done().has("id:" + tier(1).id), "");
}
{
  // 其他頁的標記 → 推論；反向提示
  const mountOnly = visible.find((a) => a.item && a.item.only && a.item.p === "collections/mounts/");
  const r = await boot("", { ffxiv_mounts_owned: JSON.stringify([mountOnly.item.k]) });
  const sum = r.doc.getElementById("ac-infer-sum").textContent;
  push("坐騎頁標了「只能從成就取得」的獎勵 → 推論出那個成就", !r.doc.getElementById("ac-infer").hidden && /1/.test(sum) && r.doc.getElementById("ac-infer-body").textContent.includes(mountOnly.name), sum);
  r.doc.getElementById("ac-infer-apply").click();
  await new Promise((x) => setTimeout(x, 50));
  push("  按「全部標記」後那個成就變成已達成，推論面板收起", JSON.parse(r.window.localStorage.getItem("ffxiv_achievements_done")).includes("id:" + mountOnly.id) && r.doc.getElementById("ac-infer").hidden, "");
  const v = await boot("", { ffxiv_achievements_done: JSON.stringify(["id:" + mountOnly.id]) });
  const a = v.doc.querySelector("#ac-infer-body .ac-rev a");
  push("成就已達成但獎勵沒在收藏頁標 → 給收藏頁連結（不替別頁改進度）", !!a && a.getAttribute("href").includes("collections/mounts/?id=") && v.window.localStorage.getItem("ffxiv_mounts_owned") === null, a && a.getAttribute("href"));
}
{
  const q = await boot("?f_series=next");
  const shown = q.doc.querySelector("#ct-meta")?.textContent || "";
  const seriesN = new Set(visible.filter((a) => a.sr).map((a) => a.sr[0])).size;
  const want = visible.filter((a) => !a.sr).length + seriesN;
  push("「每個系列只顯示下一階」：清單變成 非系列 ＋ 每系列一張", shown.includes("顯示 " + want + " /"), `${shown.slice(0, 30)}（預期 ${want}）`);
  const k = await boot("?f_ck=" + encodeURIComponent("任務"));
  push("「條件：任務」篩選", [...k.doc.querySelectorAll(".col-card")].length > 0 && k.doc.querySelector(".ac-links a[href*='quest-finder']"), "");
  const sp = await boot("?f_hid=cond", { ffxiv_achievements_spoiler: "1" });
  const btn = sp.doc.querySelector(".ac-reveal");
  push("防劇透打開時，遊戲內看不到條件的成就先遮住", !!btn && sp.doc.querySelectorAll(".col-card .ac-reveal").length === sp.doc.querySelectorAll(".col-card").length, "");
  btn.click();
  await new Promise((x) => setTimeout(x, 50));
  push("  按「顯示條件」只打開那一張", sp.doc.querySelectorAll(".col-card .ac-reveal").length === sp.doc.querySelectorAll(".col-card").length - 1, "");
  const rows = sp.doc.querySelectorAll("#ac-break-body tbody tr").length;
  push("進度明細有版本與條件種類兩張表", rows >= 6 + 10, `${rows} 列`);
  push("  這幾條路徑 console 都乾淨", [q, k, sp].every((x) => x.errors.length === 0), [q, k, sp].flatMap((x) => x.errors).slice(0, 1).join(""));
}

// ── 分類與稱號的畫面（2026-10-04）──
{
  const cid = Object.keys(db.cats).find((k) => db.cats[k][2] === "Dungeons");
  const c = await boot("?f_cat=" + encodeURIComponent("c:" + cid));
  const cards = [...c.doc.querySelectorAll(".col-card")];
  const want = visible.filter((a) => String(a.ct) === cid).length;
  const label = db.kinds[db.cats[cid][0]][0] + "・" + db.cats[cid][1];
  push("「分類」篩選到「戰鬥・迷宮探險」只列那一類", cards.length === Math.min(60, want) && cards.every((x) => x.textContent.includes(label)), `${label} ${cards.length}／${want}`);
  const kid = Object.keys(db.kinds).find((k) => db.kinds[k][1] === "Battle");
  const k = await boot("?f_cat=" + encodeURIComponent("k:" + kid));
  const kn = visible.filter((a) => String(db.cats[a.ct][0]) === kid).length;
  push("  選大分類會列出它底下所有分類", (k.doc.querySelector("#ct-meta")?.textContent || "").includes("顯示 " + kn + " /"), `${db.kinds[kid][0]} ${kn}`);
  const opts = [...c.doc.querySelectorAll(".filter-select option")].map((o) => o.textContent);
  push("  分類選單依遊戲內順序：大分類後面接它的分類", opts.some((o) => o.startsWith(db.kinds[kid][0] + "（")) && opts.some((o) => o.includes(label)), opts.slice(1, 4).join(" ｜ "));
  const e = await boot("?q=Dungeons");
  push("英文分類名可以搜尋（只當參照、不顯示）", [...e.doc.querySelectorAll(".col-card")].length > 0 && !e.doc.querySelector("#ct-grid").textContent.includes("Dungeons"), "");
  const g = visible.find((a) => Array.isArray(a.title));
  const t = await boot("?id=" + encodeURIComponent("id:" + g.id));
  const card = [...t.doc.querySelectorAll(".col-card")].find((x) => x.textContent.includes(g.name));
  push("男女稱號不同時兩個都列，滑過說明", card && card.textContent.includes(g.title.join("／")) && /男性角色.*女性角色/.test(card.querySelector(".ac-reward [title]")?.getAttribute("title") || ""), g.title.join("／"));
  push("  這幾條路徑 console 都乾淨", [c, k, e, t].every((x) => x.errors.length === 0), [c, k, e, t].flatMap((x) => x.errors).slice(0, 1).join(""));
}

// ───────────────────────── 報告 ─────────────────────────
let fail = 0;
for (const [n, ok, d] of results) {
  if (!ok) fail++;
  console.log(`${ok ? "✓" : "✗"} ${n}${d ? `　（${d}）` : ""}`);
}
console.log(`\n${results.length - fail}/${results.length} 通過`);
process.exit(fail ? 1 : 0);
