// FATE 查詢 → data/fates.json（給 /tools/fates/）
//
// 來源：
//   台服客戶端 Fate              名稱、說明、等級、種類（地圖圖示）
//   Teamcraft fates.json         地圖與座標（客戶端的 Fate.Location 是場景檔裡的物件編號，不是 Level 的 row id）
//   out_data/obtainable-methods  指定從哪個 FATE 拿到的東西
//   data/relic-note.json         黃道武器文書的 FATE 目標
//
// 座標接的是不是同一列（知識庫 §4.110 的教訓）：每一列的 Location 與等級都要和客戶端逐筆相同，差一筆就中止。
// 另外 2026-12-26 拿 consolegameswiki 五張圖的表逐一核對：112 個 FATE 種類與等級全部相同、110 個座標在 1.6 以內；
// 剩下兩個（DISPUTED）兩邊差很多、分不出誰對，只列名稱不給座標。抽樣留在 validate-fates.mjs。
//
//   node scripts/build-fates.mjs             # dry-run
//   node scripts/build-fates.mjs --apply
//   node scripts/build-fates.mjs --offline   # 只用快取

import { decode } from "@msgpack/msgpack";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { loadCollectionOwners } from "./lib/collection-owners.mjs";
import { loadTcSheet } from "./lib/tc-datamining.mjs";
import { isTw } from "./lib/tw-text.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const APPLY = process.argv.includes("--apply"), offline = process.argv.includes("--offline");
const J = (f) => JSON.parse(readFileSync(join(ROOT, "data", f), "utf8"));
const die = (m) => { console.error("✗ " + m); process.exit(1); };
const TC_FATES = "https://raw.githubusercontent.com/ffxiv-teamcraft/ffxiv-teamcraft/staging/libs/data/src/lib/json/fates.json";

async function tcFates() {
  const f = join(ROOT, "out_data", "cache", "tc-fates.json");
  if (!offline) try {
    const r = await fetch(TC_FATES); if (!r.ok) throw new Error(r.status);
    const s = await r.text(); JSON.parse(s); writeFileSync(f, s);
  } catch (e) { console.log(`⚠ Teamcraft fates.json 抓不到（${e.message}），改用快取`); }
  if (!existsSync(f)) die("沒有 tc-fates.json，去掉 --offline 跑一次");
  return JSON.parse(readFileSync(f, "utf8"));
}

/* 地圖上的圖示就是種類：討伐小怪／討伐頭目／收集交納／防衛／護送 */
const KIND = { 60501: "S", 60502: "N", 60503: "G", 60504: "D", 60505: "E", 60801: "S", 60802: "N", 60803: "G", 60804: "D", 60958: "N" };
/* 活動與跨作品聯動：活動專用的開場字幕（ScreenImage）；大炎獸歸來是 2.x 紅蓮祭，用的是一般字幕，看音樂 */
const EVENT_BANNER = new Set(["123", "104", "129", "134", "704"]), EVENT_MUSIC = new Set(["166"]);
const RETIRED = new Set([138, 122]);          // wiki 標 retired：小巧小巧陸行鳥、不友好的新鄰居
const DISPUTED = new Set(["Economic Peril", "Little Gate of Horrors"]);
const SPECIAL = new Set([414, 467, 484, 515, 606, 665, 967]);      // 優雷卡四區、博茲雅兩區、新月島
const LV_KIND = (m) => (m === 967 ? 0 : [414, 467, 484, 515].includes(m) ? 2 : 1);   // 0 沒有等級、2 元素等級

const [FATE, NAME, EVENT, T, owners] = await Promise.all([
  loadTcSheet("Fate", { offline, keepUnnamed: true }), loadTcSheet("BNpcName", { offline, keepUnnamed: true }), loadTcSheet("EventItem", { offline, keepUnnamed: true }),
  tcFates(), loadCollectionOwners({ root: ROOT, offline }),
]);
const maps = new Map(J("maps.json").data.map((m) => [m.id, m])), items = new Map(J("items.json").data.map((x) => [x.id, x]));
const ref = { BNpcName: new Map(NAME.map((x) => [x.id, x.Singular])), EventItem: new Map(EVENT.map((x) => [x.id, x.Singular])) };
function text(s, id) {
  const t = s.replace(/<Sheet\((\w+),(\d+),\d+\)\/>/g, (m, sh, n) => { const v = ref[sh] && ref[sh].get(+n); if (!v) die(`FATE ${id} 用到的 ${sh} ${n} 查不到名稱`); return v; });
  if (/<[^>]+>/.test(t)) die(`FATE ${id} 有沒處理的標記：${t.match(/<[^>]+>/)[0]}`);
  return t.replace(/\r\n/g, "\n").trim();
}

/* 指定從這個 FATE 拿到的東西（連到市場頁，那邊沒有的不列） */
const inMarket = new Set(J("items-market.json").data.map((r) => r[0]));
const gives = new Map();
for (const [iid, list] of Object.entries(decode(readFileSync(join(ROOT, "out_data", "obtainable-methods.msgpack"))))) {
  const it = items.get(+iid);
  if (!it || !isTw(it.name) || !inMarket.has(+iid)) continue;
  if (+iid === 26807) continue;                 // 雙色寶石：上游只標到 6.x 的地圖，列出來會讓人以為 7.x 的沒有
  for (const m of list) if (m.type === "fate") for (const x of m.data && m.data.length ? m.data : [{ id: m.fateId }]) (gives.get(x.id) || gives.set(x.id, new Set()).get(x.id)).add(+iid);
}
const RELIC = J("relic-note.json").data, book = new Map(RELIC.flatMap((b) => (b.fates || []).map((f) => [f.id, b.id])));

const rows = new Map(), skip = { 活動: 0, 沒有座標: 0, 沒有台服名: [], 城鎮或工程: 0, 已移除: 0 }, used = new Set();
for (const f of FATE) {
  if (!f.Name) continue;
  const t = T[f.id];
  if (!t || t.location !== +f.Location || t.level !== +f.ClassJobLevel) die(`FATE ${f.id} ${f.Name} 的 Location／等級和 Teamcraft 不同，座標不能信`);
  const p = t.position, m = p && maps.get(p.map), kind = KIND[f["Icon{Map}"]];
  if (EVENT_BANNER.has(f["ScreenImage{Accept}"]) || EVENT_MUSIC.has(f.Music) || f.AdventEvent === "True") { skip.活動++; continue; }
  if (RETIRED.has(f.id)) { skip.已移除++; continue; }
  if (!p) { skip.沒有座標++; continue; }
  if (!m || !(m.type === "field" || SPECIAL.has(m.id)) || !kind) { skip.城鎮或工程++; continue; }
  const name = text(f.Name, f.id), desc = text(f.Description, f.id);
  if (!isTw(name) || !isTw(desc)) { skip.沒有台服名.push(f.id); continue; }
  const k = kind === "N" && f["Icon{Map}"] === "60958" && /幸福兔|魔法甕|調查支援/.test(name) ? "X" : kind;
  const lk = LV_KIND(m.id), lv = lk ? +f.ClassJobLevel : 0, max = lk === 1 ? Math.min(100, +f["ClassJobLevel{Max}"]) : lv;   // 97 級以上的上限填到 101、104，等級上限是 100
  const pt = DISPUTED.has(t.name.en) ? null : [p.x, p.y];
  /* 同一隻頭目在同一張圖有好幾個出現點，客戶端是一點一列（上古鬥神——奧汀） */
  const key = [m.id, name, lv].join("|"), old = rows.get(key);
  const it = [...(gives.get(f.id) || [])];
  if (old) { if (pt) old[6].push(pt); it.forEach((i) => old[8].includes(i) || old[8].push(i)); }
  else rows.set(key, [f.id, name, k, lv, max, m.id, pt ? [pt] : [], desc, it, book.get(f.id) || 0]);
  it.forEach((i) => used.add(i));
}
const data = [...rows.values()].sort((a, b) => a[5] - b[5] || a[3] - b[3] || a[0] - b[0]);
/* 一張圖幾乎每個 FATE 都給的（十二魂晶、優雷卡的水晶與寶箱）改記在地圖上，不要每一列都重複一次 */
const mapWide = {}, cnt = new Map();
for (const r of data) for (const i of r[8]) cnt.set(r[5] + "|" + i, (cnt.get(r[5] + "|" + i) || 0) + 1);
const size = new Map(); data.forEach((r) => size.set(r[5], (size.get(r[5]) || 0) + 1));
const wide = new Set();
for (const [k, n] of cnt) { const [m, i] = k.split("|").map(Number); if (n >= 10 && n / size.get(m) >= 0.7) { (mapWide[m] = mapWide[m] || []).push(i); wide.add(i); } }
for (const r of data) r[8] = r[8].filter((i) => !(mapWide[r[5]] || []).includes(i) && !(wide.has(i) && cnt.get(r[5] + "|" + i) === 1));
const itemOut = {};
for (const i of [...used].sort((a, b) => a - b)) {
  const it = items.get(i), own = owners.get(i);
  itemOut[i] = [it.name, +it.icon.match(/(\d{6})\.png/)[1], ...(own ? [[own.path, own.storageKey, own.ownKey]] : [])];
}
for (const id of book.keys()) if (!data.some((r) => r[9] && r[0] === id)) console.log(`⚠ 文書目標 ${id} 沒有收到`);

const by = (k) => { const c = {}; data.forEach((r) => (c[r[k]] = (c[r[k]] || 0) + 1)); return c; };
console.log(`FATE ${data.length} 個（出現點 ${data.reduce((n, r) => n + r[6].length, 0)}）、地圖 ${new Set(data.map((r) => r[5])).size} 張；種類 ${JSON.stringify(by(2))}`);
console.log(`略過：活動 ${skip.活動}、沒有座標 ${skip.沒有座標}、城鎮或工程 ${skip.城鎮或工程}、已移除 ${skip.已移除}、沒有台服名 ${skip.沒有台服名.join(" ")}`);
console.log(`指定掉落 ${used.size} 件：` + Object.values(itemOut).map((x) => x[0] + (x[2] ? "★" : "")).join("、"));
console.log("整張圖都給的：" + Object.entries(mapWide).map(([m, l]) => maps.get(+m).name + " " + l.map((i) => itemOut[i][0]).join("、")).join("；"));
console.log(`文書目標 ${data.filter((r) => r[9]).length}；沒給座標的 ${data.filter((r) => !r[6].length).map((r) => r[1]).join("、")}`);
if (data.length < 900) die("數量不對，中止");

const out = {
  patch: J("_meta.json").gamePatch,
  note: "data：[id, 名稱, 種類（S 討伐小怪・N 討伐頭目・G 收集交納・D 防衛・E 護送・X 其他）, 等級（0＝沒有）, 不必等級同步的上限, 地圖 id, [[x, y], …], 說明, [指定掉落], 文書 id]；items：id → [名稱, 圖示, [收藏頁, 存檔鍵, 格]]；mapItems：這張圖大部分 FATE 都給的；books：文書 id → 書名；elem：等級是元素等級的地圖",
  elem: [414, 467, 484, 515], special: [...SPECIAL], mapItems: mapWide, books: Object.fromEntries(RELIC.map((b) => [b.id, b.name])), items: itemOut, data,
};
const s = JSON.stringify(out);
console.log(`${(s.length / 1024).toFixed(0)}K 字元、gzip ${(gzipSync(s).length / 1024).toFixed(0)}KB`);
if (!APPLY) { console.log("（dry-run；加 --apply 寫入）"); process.exit(0); }
writeFileSync(join(ROOT, "data", "fates.json"), s);
console.log("✓ 寫入 data/fates.json");
