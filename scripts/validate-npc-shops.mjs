// validate-npc-shops.mjs — NPC 商店目錄（/tools/npc-shops/）回歸
//
// 改完 tools/npc-shops/、scripts/build-npc-shops.mjs 或 data/npc-shops/ 必跑。
// 2026-11-24 起目錄也收「台服客戶端沒有店名」的店（第四輪 §5-6），會安靜出錯、畫面上看不出來的地方：
//   ① 無名店的標題是「無店名・付 ○○」——○○ 是建置端算好的 p（代價依筆數排序的前 2 種），不是店名。
//      p 要真的是那間店收的東西、而且照筆數排，否則標題會指向錯的貨幣。
//   ② 同一位 NPC 名下代價相同的無名店要合併（軍票補給負責人 11 間、喬納森 4 間），否則同一張卡上
//      是一串一模一樣的標題。
//   ③ **活動圖層（Teamcraft npcs.json 的 festival）上的無名店不收**：幾乎全是往年季節活動的攤位，
//      平常不在那張圖上。漏了這道，格里達尼亞舊街會從 28 人變 64 人、多的全是 2019–2021 年的活動 NPC。
//      這條要讀 out_data/cache/tc-npcs.json（不進 git）——本機有快取時才逐筆驗，CI 只驗「付往年活動貨幣的無名店是 0」。
//   ④ 有店名的店維持原樣（金色標題），無名店灰字、排在有店名的店後面。
//
// 相依：jsdom（npm i jsdom --no-save）
// 執行（repo 根目錄）：node scripts/validate-npc-shops.mjs

import { readFileSync, existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isTranslated } from "./lib/tw-text.mjs";
import { COLLECTIONS, TRIAD } from "./lib/collection-owners.mjs";

let JSDOM, VirtualConsole;
try { ({ JSDOM, VirtualConsole } = await import("./lib/jsdom.mjs")); }
catch { console.error("需要 jsdom：npm i jsdom --no-save"); process.exit(2); }

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const rj = (p) => JSON.parse(read(p));
const results = [];
const push = (n, ok, d = "") => results.push([n, !!ok, d]);

const IDX = rj("data/npc-shops/_index.json");
const SHARDS = IDX.maps.map((m) => rj(`data/npc-shops/${m.mapId}.json`));
const ITEMS = new Map(rj("data/items.json").data.map((i) => [i.id, i]));
const HTML = read("tools/npc-shops/index.html");
// 台服客戶端的店號（本機有快取才驗；CI 沒有）
let tcSheets = null;
try { const { loadTcSheet } = await import("./lib/tc-datamining.mjs"); tcSheets = new Set((await loadTcSheet("SpecialShop", { offline: true, keepUnnamed: true })).map((r) => r.id)); } catch { /* 沒有快取 */ }
const mapIdOf = (name) => IDX.maps.find((m) => m.map === name)?.mapId;

const all = [];                     // [shard, npc, shop]
for (const sh of SHARDS) for (const npc of sh.npcs) for (const s of npc.s) all.push([sh, npc, s]);
const anon = all.filter(([, , s]) => !s.n);

// ── 資料層 ─────────────────────────────────────────────
{
  push("每張圖的分片都在、索引的數字對得上", SHARDS.length === IDX.maps.length &&
    IDX.maps.every((m, i) => SHARDS[i].npcs.length === m.npcCount && SHARDS[i].npcs.reduce((a, n) => a + n.s.length, 0) === m.shopCount),
    `${SHARDS.length} 張圖`);
  const badNamed = all.filter(([, , s]) => s.n && !isTranslated(s.n));
  push("有店名的店名都過守門", badNamed.length === 0, badNamed.slice(0, 3).map(([, , s]) => s.n).join("、"));

  const cnt = (s) => { const m = new Map(); for (const t of s.tr) for (const id of new Set(t.c.map(([c]) => c))) m.set(id, (m.get(id) || 0) + 1); return m; };
  const badP = anon.filter(([, , s]) => {
    const c = cnt(s);
    if (!Array.isArray(s.p) || !s.p.length || s.p.length > 2 || s.pn !== c.size) return true;
    if (s.p.some((id) => !c.has(id))) return true;
    const sorted = [...c].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([id]) => id).slice(0, 2);
    return JSON.stringify(sorted) !== JSON.stringify(s.p);
  });
  push("① 無名店：p 是這間店收的代價、照筆數排的前 2 種，pn＝總共幾種", anon.length >= 90 && badP.length === 0,
    badP.length ? badP.slice(0, 3).map(([sh, n, s]) => `${n.n}@${sh.map}:${JSON.stringify(s.p)}/${s.pn}`).join("、") : `${anon.length} 間`);
  /* 店的內容以台服客戶端為準（scripts/lib/client-shops.mjs）。12-26 前照抄國際服，下面每一條都真的錯過 */
  const has = (give, pay, n) => all.some(([, , s]) => s.tr.some((t) => t.g.some(([g]) => ITEMS.get(g)?.name === give) && t.c.some(([c, k]) => ITEMS.get(c)?.name === pay && (n == null || k === n))));
  push("① 價錢是台服的：木薯 15 張巧手橙票、不是國際服降價後的 10", has("木薯", "巧手橙票", 15) && !has("木薯", "巧手橙票", 10));
  push("  羅薇娜商會的戰鬥裝備付詩學神典石，沒有店收停用的「巧手紅票」", has("改良型斯卡艾瓦詠咒皮靴", "亞拉戈詩學神典石", 345) &&
    !all.some(([, , s]) => s.tr.some((t) => t.c.some(([c]) => /^(巧手|大地)紅票$/.test(ITEMS.get(c)?.name || "")))));
  const sellers = new Set(all.map(([, n]) => n.n));
  push("  賣家不含劇情角色（把裝備外觀編號當成店號時，紗都、可可布奇會變成店員）", !sellers.has("紗都") && !sellers.has("可可布奇") && new Set(all.map(([, n]) => n.id)).size < 800, `${new Set(all.map(([, n]) => n.id)).size} 人`);
  if (existsSync(join(ROOT, "out_data/cache")) && tcSheets) {
    const ghost = all.filter(([, , s]) => s.id >= 1769472 && s.id < 1835008 && !tcSheets.has(s.id));
    push("  每一間兌換店台服客戶端都有（沒有＝之後的版本才開）", ghost.length === 0, ghost.slice(0, 3).map(([sh, n, s]) => `${s.id} ${n.n}＠${sh.map}`).join("、"));
  }

  const noName = anon.filter(([, , s]) => s.p.some((id) => id !== 1 && !(ITEMS.get(id)?.name && isTranslated(ITEMS.get(id).name))));
  push("  標題用到的代價都有台服名（金幣除外，前端顯示「金幣」）", noName.length === 0, noName.slice(0, 3).map(([, n]) => n.n).join("、"));

  let dupKey = 0, dupTr = 0, order = 0;
  for (const sh of SHARDS) for (const npc of sh.npcs) {
    const keys = npc.s.filter((s) => !s.n).map((s) => s.p.join(","));
    if (new Set(keys).size !== keys.length) dupKey++;
    for (const s of npc.s.filter((x) => !x.n)) { const k = s.tr.map((t) => JSON.stringify(t)); if (new Set(k).size !== k.length) dupTr++; }
    const firstAnon = npc.s.findIndex((s) => !s.n);
    if (firstAnon >= 0 && npc.s.slice(firstAnon).some((s) => s.n)) order++;
  }
  push("② 同一位 NPC 名下沒有兩間代價相同的無名店（合併了）", dupKey === 0, `${dupKey} 位`);
  push("  合併後的無名店沒有重複的交易", dupTr === 0, `${dupTr} 間`);
  push("④ 有店名的店排在無名店前面", order === 0, `${order} 位`);

  const find = (npc, map) => all.filter(([sh, n]) => n.n === npc && sh.map === map).map(([, , s]) => s);
  const jon = find("喬納森", "格里達尼亞舊街").filter((s) => !s.n);
  push("案例：喬納森（成就幣，4 間無名店）合併成一間「付 成就幣」", jon.length === 1 && jon[0].p[0] === 21172 && jon[0].tr.length >= 30,
    jon.map((s) => `${s.p}:${s.tr.length}`).join("、"));
  const kuro = find("庫洛・阿里亞珀", "田園郡").filter((s) => !s.n);
  push("案例：庫洛・阿里亞珀收三種獎狀 → 三間、標題各不相同", kuro.length === 3 && new Set(kuro.map((s) => s.p[0])).size === 3,
    kuro.map((s) => ITEMS.get(s.p[0])?.name).join("、"));
  const gcIds = [20, 21, 22];
  const gc = gcIds.map((id) => anon.filter(([, n, s]) => /補給負責人$/.test(n.n) && s.t === "GCShop" && s.p[0] === id));
  push("案例：三國軍票補給負責人各一間「付 ○○軍票」（11 間合併成 1 間）", gc.every((g) => g.length === 1 && g[0][2].tr.length > 200),
    gc.map((g) => g.map(([, n, s]) => `${n.n}:${s.tr.length}`).join("")).join("、"));

  // ③ 往年活動攤位：CI 沒有 Teamcraft npcs.json 快取，先驗一條不需要快取的——付「年份結尾」活動貨幣的無名店是 0
  const yearly = anon.filter(([, , s]) => s.p.some((id) => /20\d\d$/.test(ITEMS.get(id)?.name || "")));
  push("③ 沒有無名店收往年活動貨幣（戀人巧克力2021、紅蓮祭票據2020…）", yearly.length === 0,
    yearly.slice(0, 3).map(([sh, n, s]) => `${n.n}@${sh.map}:${ITEMS.get(s.p[0])?.name}`).join("、") || `${anon.length} 間無名店`);
  const cache = join(ROOT, "out_data/cache/tc-npcs.json");
  if (existsSync(cache)) {
    const tc = JSON.parse(readFileSync(cache, "utf8"));
    const fest = anon.filter(([, n]) => tc[n.id]?.festival);
    const festNamed = all.filter(([, n, s]) => s.n && tc[n.id]?.festival).length;
    push("  活動圖層上的 NPC 沒有無名店（本機有 Teamcraft npcs.json 快取才驗）", fest.length === 0,
      fest.length ? fest.slice(0, 3).map(([sh, n]) => `${n.n}@${sh.map}`).join("、") : `有店名的活動 NPC 店 ${festNamed} 間維持原樣（候選 8）`);
  } else push("  活動圖層上的 NPC 沒有無名店", true, "沒有 out_data/cache/tc-npcs.json，略過（CI）");

  // ⑤ 季節活動期間才出現的 NPC（ev，第四輪 §5-8）：依官方頭銜／店名判別，宇宙探索的常駐 NPC 不標
  const evs = SHARDS.flatMap((sh) => sh.npcs.filter((n) => n.ev).map((n) => [sh, n]));
  const byName = (name, map) => SHARDS.filter((sh) => sh.map === map).flatMap((sh) => sh.npcs.filter((n) => n.n === name));
  push("⑤ 季節活動期間限定的 NPC 有標（30–60 個）", evs.length >= 30 && evs.length <= 60, `${evs.length} 個`);
  push("  案例：星芒祭執行委員（頭銜「季節商店」）有標、渴望灣的梅蘇艾東克／歌吉斯（宇宙探索常駐）不標",
    byName("星芒祭執行委員", "格里達尼亞舊街").length > 0 && byName("星芒祭執行委員", "格里達尼亞舊街").every((n) => n.ev) &&
    byName("梅蘇艾東克", "渴望灣").length > 0 && [...byName("梅蘇艾東克", "渴望灣"), ...byName("歌吉斯", "渴望灣")].every((n) => !n.ev));
  push("  案例：特別紀念品兌換員（沒頭銜，店名「季節活動報酬」）有標", byName("特別紀念品兌換員", "金碟遊樂園").length > 0 &&
    byName("特別紀念品兌換員", "金碟遊樂園").every((n) => n.ev));
  push("  有標的 NPC 沒有無名店（無名的活動攤位整間不收）", evs.every(([, n]) => n.s.every((s) => s.n)));
  const evOrder = SHARDS.filter((sh) => { const i = sh.npcs.findIndex((n) => n.ev); return i >= 0 && sh.npcs.slice(i).some((n) => !n.ev); });
  push("  同一張圖裡季節活動 NPC 排在常駐的後面", evOrder.length === 0, evOrder.map((sh) => sh.map).join("、"));
  if (existsSync(cache)) {
    const tc = JSON.parse(readFileSync(cache, "utf8"));
    const notFest = evs.filter(([, n]) => !tc[n.id]?.festival);
    const kept = new Set(SHARDS.flatMap((sh) => sh.npcs.filter((n) => !n.ev && tc[n.id]?.festival).map((n) => n.n)));
    push("  有標的都在活動圖層上；在活動圖層上卻不標的只有渴望灣那兩位（本機有快取才驗）", notFest.length === 0 &&
      [...kept].every((n) => n === "梅蘇艾東克" || n === "歌吉斯"), [...kept].join("、") || "—");
  }
}

// ── 頁面（jsdom）─────────────────────────────────────────
async function boot(query = "", ls = {}) {
  const vc = new VirtualConsole();
  const errs = [];
  vc.on("jsdomError", (e) => errs.push(e.message));
  const dom = new JSDOM(HTML, { runScripts: "outside-only", url: "https://seagod99.github.io/tools/npc-shops/" + query, virtualConsole: vc, pretendToBeVisual: true });
  const { window } = dom;
  window.localStorage.clear();
  for (const [k, v] of Object.entries(ls)) window.localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v));
  window.fetch = async (u) => {
    const rel = String(u).replace(/^.*?(data|assets)\//, "$1/");
    if (!existsSync(join(ROOT, rel))) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => JSON.parse(read(rel)) };
  };
  window.eval(read("assets/js/collection-owned.js"));
  for (const sc of window.document.querySelectorAll("script:not([src])")) window.eval(sc.textContent);
  await new Promise((r) => setTimeout(r, 400));
  return { window, doc: window.document, errs };
}
const cardOf = (doc, name) => [...doc.querySelectorAll(".npc-card")].find((c) => c.querySelector(".npc-name")?.textContent === name);

{
  const { doc, errs } = await boot("?m=" + mapIdOf("格里達尼亞舊街"));
  const jon = cardOf(doc, "喬納森");
  const h = jon && jon.querySelector(".shop-h");
  push("① 頁面：喬納森的店標題是灰字「無店名・付 成就幣」", errs.length === 0 && h && h.classList.contains("anon") && /^無店名・付 成就幣 \d+ 項$/.test(h.textContent),
    errs[0] || (h ? h.textContent : "沒有喬納森的卡片"));
  const named = [...doc.querySelectorAll(".shop-h:not(.anon)")];
  push("④ 有店名的標題照舊（金色、不帶「無店名」）", named.length > 20 && named.every((x) => !/無店名/.test(x.textContent)), `${named.length} 個`);
  push("  說明有講「無店名」不是店名、活動攤位不列", /無店名・付 ○○/.test(doc.querySelector(".info-note").textContent) &&
    /季節活動期間才出現的 NPC/.test(doc.querySelector(".info-note").textContent) && !!doc.querySelector('.info-note a[href="../seasonal-shop/"]'));
  push("③ 頁面：往年活動的瓦倫提昂家的女僕沒有無名店（只剩有店名的那間）", !cardOf(doc, "瓦倫提昂家的女僕") ||
    [...doc.querySelectorAll(".npc-card")].filter((c) => c.querySelector(".npc-name").textContent === "瓦倫提昂家的女僕").every((c) => !c.querySelector(".shop-h.anon")));
}

{
  const { doc } = await boot("?m=" + mapIdOf("格里達尼亞舊街"));
  const cards = [...doc.querySelectorAll(".npc-card")];
  const evCards = cards.filter((c) => c.querySelector("a.ev-tag"));
  const star = cardOf(doc, "星芒祭執行委員");
  push("⑤ 頁面：季節活動 NPC 卡片有「季節活動期間限定」、連到季節活動商店", star && star.querySelector('a.ev-tag[href="../seasonal-shop/"]')?.textContent === "季節活動期間限定");
  push("  常駐 NPC 沒有標籤、季節活動的卡片全排在後面", !cardOf(doc, "喬納森").querySelector(".ev-tag") && evCards.length > 0 &&
    cards.indexOf(evCards[0]) === cards.length - evCards.length, `${cards.length} 張、標了 ${evCards.length} 張`);
  push("  狀態列講出有幾個只在季節活動期間出現", new RegExp(`其中 ${evCards.length} 個只在季節活動期間出現`).test(doc.getElementById("statusLine").textContent),
    doc.getElementById("statusLine").textContent);
  const { doc: d2 } = await boot("?m=" + mapIdOf("渴望灣"));
  push("  渴望灣（宇宙探索常駐）一張標籤都沒有", d2.querySelectorAll(".npc-card").length > 0 && !d2.querySelector(".ev-tag"));
}

{
  const { doc } = await boot("?m=" + mapIdOf("格里達尼亞舊街") + "&q=" + encodeURIComponent("成就幣"));
  push("用代價的名字搜得到無名店（?q=成就幣 → 喬納森）", !!cardOf(doc, "喬納森") && doc.querySelectorAll(".npc-card").length >= 1,
    doc.getElementById("statusLine").textContent);
}

{
  // 代價超過 2 種的寫「等 N 種」
  const many = anon.find(([, , s]) => s.pn > 2);
  const [sh, npc, s] = many;
  const { doc } = await boot("?m=" + sh.mapId + "&q=" + encodeURIComponent(npc.n));
  const hs = [...(cardOf(doc, npc.n)?.querySelectorAll(".shop-h.anon") || [])].map((x) => x.textContent);
  push("① 代價超過 2 種的標題寫「等 N 種」", hs.some((t) => t.includes(`等 ${s.pn} 種`)), `${npc.n}@${sh.map}：${hs.join("／")}`);
}

{
  const { doc } = await boot("?m=" + mapIdOf("田園郡") + "&q=" + encodeURIComponent("庫洛"));
  const hs = [...(cardOf(doc, "庫洛・阿里亞珀")?.querySelectorAll(".shop-h.anon") || [])].map((x) => x.textContent.replace(/ \d+ 項$/, ""));
  push("② 頁面：庫洛・阿里亞珀三間無名店的標題各不相同", hs.length === 3 && new Set(hs).size === 3, hs.join("／"));
}

// ── ⑥ 收藏品標示（2026-12-13，第七輪 ④）──────────────────────
/* 每張圖的檔帶 own＝{ itemId: [收藏頁路徑, 那一格的鍵] }、sk、lb（scripts/build-npc-shops.mjs，走共用的 collection-owners.mjs）。
   安靜的錯有三種：連到收藏頁沒有的格、存檔鍵拼錯（已有的永遠算缺）、寵物頁存數字（字串比永遠對不到）。 */
{
  const META = rj("data/_meta.json");
  const pnum = (p) => { const m = String(p ?? "").match(/^(\d+)\.(\d+)/); return m ? parseFloat(m[1] + "." + m[2].padEnd(2, "0")) : null; };
  const released = (e) => pnum(e.patch) == null || pnum(e.patch) <= pnum(META.gamePatch);
  const keysAt = new Map(), skAt = new Map(), lbAt = new Map(), byItem = new Map();
  for (const c of [...COLLECTIONS, TRIAD]) {
    const s = keysAt.get(c.path) || new Set();
    for (const e of rj(`data/${c.file}.json`).data) {
      if (!released(e)) continue;
      s.add(String(c.keyOf(e)));
      const iid = c === TRIAD ? null : (c.itemOf ? c.itemOf(e) : e.itemId);
      if (iid) byItem.set(iid, c);
    }
    keysAt.set(c.path, s); skAt.set(c.path, c.storageKey); lbAt.set(c.path, c.label);
  }
  let total = 0; const dead = [], badSk = [], notSold = [], missed = [];
  for (const sh of SHARDS) {
    const sold = new Set();
    sh.npcs.forEach((n) => n.s.forEach((s) => s.tr.forEach((t) => t.g.forEach(([i]) => sold.add(i)))));
    for (const [iid, [p, k]] of Object.entries(sh.own || {})) {
      total++;
      // k 是陣列＝一件解鎖好幾格（collection-owners.mjs 的 ownKey），每一格都要對得到
      if (![].concat(k).every((x) => keysAt.get(p)?.has(String(x)))) dead.push(`${sh.map}:${iid}→${p}?id=${k}`);
      if (!sold.has(+iid)) notSold.push(`${sh.map}:${iid}`);
    }
    for (const [p, sk] of Object.entries(sh.sk || {})) if (skAt.get(p) !== sk || lbAt.get(p) !== sh.lb?.[p]) badSk.push(`${sh.map}:${p}`);
    // 反向：這張圖賣的東西是收藏品（幻卡以外；幻卡的對照要客戶端快取）卻沒標
    for (const i of sold) if (byItem.has(i) && !(sh.own && sh.own[i])) missed.push(`${sh.map}:${i}`);
  }
  push("⑥ 收藏品標示：每一件都連得到收藏頁真的有、台服已開放的那一格", total >= 700 && dead.length === 0, dead.slice(0, 3).join("、") || `${total} 筆（各圖重複算）`);
  push("  存檔鍵與圖鑑名＝共用對照表；own 只收這張圖真的賣的", badSk.length === 0 && notSold.length === 0, [...badSk, ...notSold].slice(0, 3).join("、"));
  push("  這張圖賣的收藏品都有標（幻卡以外逐件核對）", missed.length === 0, missed.slice(0, 3).join("、"));
  push("  頁面讀進度走共用的 collection-owned.js，不自己讀 localStorage", /assets\/js\/collection-owned\.js/.test(HTML) &&
    !/localStorage\.getItem/.test(HTML.replace(/\/\*[\s\S]*?\*\//g, "")));

  const GS = mapIdOf("金碟遊樂園");
  const gsShard = SHARDS.find((s) => s.mapId === GS);
  const gsOwn = Object.entries(gsShard.own);
  const a = await boot("?m=" + GS);
  const st = () => a.doc.getElementById("statusLine").textContent;
  push("⑥ 頁面：沒有進度時，狀態列「收藏品 N 件，你還缺 N 件」、交易列標「缺」", new RegExp(`收藏品 ${gsOwn.length} 件，你還缺 ${gsOwn.length} 件`).test(st()) &&
    a.doc.querySelectorAll(".coll-tag").length > 0 && !a.doc.querySelector(".coll-tag.have"), st());
  // 寵物頁存的是數字：拿一隻在這張圖賣的寵物
  const [mid, [mp, mk]] = gsOwn.find(([, [p]]) => p === "minions/");
  const b = await boot("?m=" + GS, { ffxiv_minions_owned: [Number(mk)] });
  const tag = [...b.doc.querySelectorAll(".coll-tag.have")];
  push("  在寵物頁標了一隻（存數字）→ 那一件標「✓ 寵物・已有」、品名降對比、狀態列少一件", tag.length >= 1 && tag.every((x) => x.textContent === "✓ 寵物・已有") &&
    tag[0].getAttribute("href") === `../../${mp}?id=${encodeURIComponent(mk)}` && !!b.doc.querySelector(`.tr-get a.own[href="../market/?item=${mid}"]`) &&
    new RegExp(`你還缺 ${gsOwn.length - 1} 件`).test(b.doc.getElementById("statusLine").textContent), tag[0]?.getAttribute("href"));
  const gapOf = (doc) => [...doc.querySelectorAll(".npc-gap")].map((x) => x.textContent).join("|");
  push("  NPC 卡片「收藏品 N・還缺 M」跟著少一件", gapOf(a.doc) !== gapOf(b.doc) && /還缺/.test(gapOf(a.doc)), gapOf(b.doc).slice(0, 60));

  // 篩選
  const h = await boot("?m=" + GS + "&c=has");
  const rows = [...h.doc.querySelectorAll(".tr-row")];
  push("⑥ 篩選「只看賣收藏品的店」：每一列都是收藏品、店標題寫「N／總數 項」", rows.length > 0 && rows.every((r) => r.querySelector(".coll-tag")) &&
    [...h.doc.querySelectorAll(".shop-h .cnt")].every((x) => /^\d+／\d+ 項$/.test(x.textContent)), `${rows.length} 列`);
  const n0 = await boot("?m=" + GS + "&c=need");
  push("  「只看賣我還沒收的收藏」沒有進度時講明「沒有讀到任何收藏進度」", !n0.doc.getElementById("ownNote").hidden);
  const allOwn = {};
  for (const [, [p, k]] of gsOwn) (allOwn[gsShard.sk[p]] = allOwn[gsShard.sk[p]] || []).push(k);
  const n1 = await boot("?m=" + GS + "&c=need", allOwn);
  push("  全部都有 →「這張地圖賣的收藏品你都有了 ✓」、提示收起來", n1.doc.querySelectorAll(".npc-card").length === 0 &&
    /你都有了/.test(n1.doc.getElementById("bodyWrap").textContent) && n1.doc.getElementById("ownNote").hidden);
  // 另一個分頁勾了：storage 事件 → 重畫
  for (const [k, v] of Object.entries(allOwn)) n0.window.localStorage.setItem(k, JSON.stringify(v));
  n0.window.dispatchEvent(new n0.window.StorageEvent("storage", { key: Object.keys(allOwn)[0] }));
  await new Promise((r) => setTimeout(r, 50));
  push("  另一個分頁勾了收藏（storage 事件）→ 這頁跟著重算", n0.doc.querySelectorAll(".npc-card").length === 0, `${n0.doc.querySelectorAll(".npc-card").length} 張`);
  const sel = h.doc.getElementById("collSel");
  sel.value = "need"; sel.dispatchEvent(new h.window.Event("change"));
  await new Promise((r) => setTimeout(r, 50));
  push("  選單改了寫回網址 ?c=、網址帶 c= 進來選單也對", /[?&]c=need/.test(h.window.location.search) && n0.doc.getElementById("collSel").value === "need", h.window.location.search);
  const plain = SHARDS.find((s) => !s.own);
  const p = await boot("?m=" + plain.mapId + "&c=has");
  push("  沒賣收藏品的地圖選「只看賣收藏品」→ 講明這張圖沒有", /沒有賣收藏品/.test(p.doc.getElementById("bodyWrap").textContent), plain.map);
  push("  這幾條路徑都沒有 console error", [a, b, h, n0, n1, p].every((x) => x.errs.length === 0), [a, b, h, n0, n1, p].flatMap((x) => x.errs)[0] || "");

  /* 一件解鎖好幾格（12-14）：蒼天街的「演技教材・看書」＝看書＋認真看書。只標其中一個也算有——
     用了道具兩個都會解鎖；連結到第一格。只記最後一格的話，標了看書的人會被說成還缺 */
  const bk = SHARDS.find((s) => s.own && s.own[30111]);
  const bkTag = (d) => [...d.querySelectorAll(".tr-row")].find((r) => /演技教材・看書/.test(r.textContent))?.querySelector(".coll-tag");
  if (bk) {
    const k0 = await boot("?m=" + bk.mapId), k1 = await boot("?m=" + bk.mapId, { ffxiv_emotes_owned: ["id:207"] }), k2 = await boot("?m=" + bk.mapId, { ffxiv_emotes_owned: ["id:296"] });
    const t0 = bkTag(k0.doc), t1 = bkTag(k1.doc), t2 = bkTag(k2.doc);
    push("⑥ 一件解鎖好幾格：own 存全部的格；沒標＝缺、連第一格；只標看書或只標認真看書都算已有",
      JSON.stringify(bk.own[30111][1]) === '["id:207","id:296"]' && !!t0 && !t0.classList.contains("have") &&
      t0.getAttribute("href") === "../../collections/emotes/?id=id%3A207" && !!t1 && t1.classList.contains("have") && !!t2 && t2.classList.contains("have") &&
      [k0, k1, k2].every((x) => x.errs.length === 0), `${bk.map}：${t0 && t0.getAttribute("href")}`);
  } else push("⑥ 一件解鎖好幾格：own 存全部的格；沒標＝缺、連第一格；只標看書或只標認真看書都算已有", false, "找不到賣演技教材・看書的地圖");
}

// ── 報告 ──
let fail = 0;
for (const [n, ok, d] of results) {
  if (!ok) fail++;
  console.log(`${ok ? "✓" : "✗"} ${n}${d ? `（${d}）` : ""}`);
}
console.log(`\n${results.length - fail}/${results.length} 通過`);
process.exit(fail ? 1 : 0);
