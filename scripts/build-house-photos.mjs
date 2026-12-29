// build-house-photos.mjs — 產生 data/house-photos.json 與 assets/housing/<物品 id>.avif（給 /tools/house-gallery/）
//
// ── 照片哪來的 ──────────────────────────────────────────────────────
// consolegameswiki 的房屋圖集（外牆、房頂、內牆、桌上擺飾…一種一頁，一件一張），圖說是英文道具名，
// 用 out_data/en-items.msgpack 換成 id，只收 data/furniture.json（台服有的傢俱）裡的。
// 圖集沒有的，再到那一件自己的道具頁找：**檔名要以道具名開頭才算**。只看「頁面上有不是圖示的圖」會把
// 資料片橫幅、魔晶石圖都算進去。一件拍了好幾個角度的取正面那張。
// 活動傢俱常有一般版和「EX」版，擺出來一模一樣：客戶端 HousingFurniture／HousingYardObject 的 ModelKey 相同就合成一張
// （twins），其中一件有照片就夠。
// 那邊沒有寫授權條款，所以頁面上標出處並連回原圖集——改版面時不可以拿掉。
//
// 執行（repo 根目錄）：
//   node scripts/build-house-photos.mjs             # dry-run：每一區有幾件有照片
//   node scripts/build-house-photos.mjs --apply     # 下載缺的照片（已有的不重抓）並寫入
//   node scripts/build-house-photos.mjs --offline   # 只用快取重算清單，不下載
//   node scripts/build-house-photos.mjs --refresh   # 重抓圖集頁與道具頁（**換台服版本後要加**）
// **furniture.json 重建後要重跑**；跑完接 sync-meta.mjs --apply、build-cross-links.mjs --apply。

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { decode } from "@msgpack/msgpack";
import { loadTcSheet } from "./lib/tc-datamining.mjs";
import { api, delta, galleryPage, key, savePhotos } from "./lib/wiki-gallery.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const has = (a) => process.argv.includes(a), apply = has("--apply"), offline = has("--offline"), refresh = has("--refresh");
const die = (m) => { console.error("✗ " + m); process.exit(1); };
const CACHE = join(ROOT, "out_data/cache/house-photos"), OUT = join(ROOT, "assets/housing");
const SIZE = 640, QUALITY = 48, BATCH = 40, AT_ONCE = 4;

const PAGES = ["Exterior Wall Gallery", "Roof Decoration Gallery", "Exterior Wall Decoration Gallery", "Door Gallery", "Window Gallery", "Placard Gallery", "Fence Gallery", "Outdoor Furnishing Gallery",
  "Interior Wall Gallery", "Flooring Gallery", "Ceiling Light Gallery", "Rug Gallery", "Furnishing Gallery", "Table Gallery", "Tabletop Gallery", "Wall-mounted Gallery"];

const FURN = JSON.parse(readFileSync(join(ROOT, "data/furniture.json"), "utf8"));
const en = decode(readFileSync(join(ROOT, "out_data/en-items.msgpack")));
const ids = new Map(FURN.data.filter((x) => en[x[0]]?.en).map((x) => [key(en[x[0]].en), x[0]]));
if (ids.size < FURN.data.length * 0.98) die(`只有 ${ids.size}／${FURN.data.length} 件傢俱有英文名，en-items 可能是舊的`);

/* 圖集放錯照片的，寧可沒有：木製雪峰別墅用的是混合製那張（同系列的木製小屋、公館是白牆綠頂）。之後改好了就拿掉 */
const WRONG = new Set(["Highland Mansion Wall (Wood)"].map(key));

// ── 圖集頁 ────────────────────────────────────────
const url = new Map();
for (const t of PAGES) {
  const { pics } = await galleryPage(t, { cache: CACHE, offline, refresh }).catch((e) => die(e.message)), got = pics.filter(([n]) => ids.has(key(n)));
  if (got.length < pics.length * 0.6) die(`「${t}」${pics.length} 張只對到 ${got.length} 件，頁面格式可能變了`);
  for (const [n, u] of got) if (!WRONG.has(key(n)) && !url.has(ids.get(key(n)))) url.set(ids.get(key(n)), u);
}
const fromGallery = url.size;

// ── 單件道具頁：{ 英文名: 原圖網址或 null } ─────────
const FILE = join(CACHE, "items.json"), known = existsSync(FILE) && !refresh ? JSON.parse(readFileSync(FILE, "utf8")) : {};
const plain = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const ask = [...ids].filter(([, id]) => !url.has(id)).map(([, id]) => en[id].en).filter((n) => !(n in known));
if (ask.length && offline) die(`有 ${ask.length} 件的道具頁沒有快取，先不帶 --offline 跑一次`);
/** 同一件拍了好幾張：正面 > 沒寫角度的 > 其他；比大小用的那張不要 */
const rank = (f, n) => { const r = plain(f.slice(5).replace(/\.\w+$/, "")).slice(plain(n).length); return /front/.test(r) ? 0 : r === "" ? 1 : /^(image)?1?$/.test(r) ? 2 : /scale|rear|back/.test(r) ? 9 : 5; };
if (ask.length) {
  const cap = (s) => s[0].toUpperCase() + s.slice(1), pick = new Map(), chunks = []; let at = 0;
  for (let i = 0; i < ask.length; i += BATCH) chunks.push(ask.slice(i, i + BATCH));
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (at < chunks.length) {
      const c = chunks[at++], files = {}, to = {}; let more = {};
      do {
        const j = await api({ action: "query", titles: c.map(cap).join("|"), prop: "images", imlimit: "500", redirects: "1", ...more });
        for (const p of Object.values(j.query.pages)) (files[p.title] ??= []).push(...(p.images || []).map((x) => x.title));
        for (const r of j.query.redirects || []) to[r.from] = r.to;
        more = j.continue;
      } while (more);
      for (const n of c) {
        const f = (files[cap(n)] || files[to[cap(n)]] || []).filter((x) => !/icon/i.test(x) && plain(x.slice(5)).startsWith(plain(n))).sort((a, b) => rank(a, n) - rank(b, n) || a.length - b.length)[0];
        if (f && rank(f, n) < 9) pick.set(n, f); else known[n] = null;
      }
    }
  }));
  const names = [...pick];
  for (let i = 0; i < names.length; i += BATCH) {
    const c = names.slice(i, i + BATCH), j = await api({ action: "query", titles: c.map((x) => x[1]).join("|"), prop: "imageinfo", iiprop: "url", iilimit: "1" });
    const back = Object.fromEntries((j.query.normalized || []).map((x) => [x.to, x.from])), got = {};
    for (const p of Object.values(j.query.pages)) { const u = p.imageinfo?.[0]?.url; got[p.title] = u; if (back[p.title]) got[back[p.title]] = u; }
    for (const [n, f] of c) known[n] = got[f] || null;
  }
  mkdirSync(CACHE, { recursive: true }); writeFileSync(FILE, JSON.stringify(known));
}
for (const [n, id] of ids) if (!WRONG.has(n) && !url.has(id) && known[en[id].en]) url.set(id, known[en[id].en]);

// ── 擺出來一模一樣的合成一張 ─────────────────────
const groups = new Map(), mine = new Set(FURN.data.map((x) => x[0]));
for (const s of ["HousingFurniture", "HousingYardObject"]) for (const r of await loadTcSheet(s, { offline, keepUnnamed: true, require: ["ModelKey", "Item"] })) {
  if (!mine.has(+r.Item)) continue;
  const k = s + r.ModelKey; (groups.get(k) || groups.set(k, []).get(k)).push(+r.Item);
}
const twins = [];
for (const g of groups.values()) {
  const on = g.filter((i) => url.has(i)).sort((a, b) => a - b); if (g.length < 2 || !on.length) continue;
  on.slice(1).forEach((i) => url.delete(i)); twins.push([on[0], ...g.filter((i) => i !== on[0]).sort((a, b) => a - b)]);
}
twins.sort((a, b) => a[0] - b[0]);
const covered = new Set([...url.keys(), ...twins.flat()]), name = new Map(FURN.data.map((x) => [x[0], x[1]]));
if (twins.length < 100 || twins.some((g) => g.length > 4)) die(`一模一樣的有 ${twins.length} 組（最多 ${Math.max(...twins.map((g) => g.length))} 件一組），模型編號可能錯位了`);

// ── 樣式：名字裡就寫著的，跨分類 ─────────────────
const THEMES = [["海濱"], ["林間"], ["綠洲"], ["東洋", /東洋|東方/], ["雪峰"], ["碧海"], ["密林"], ["黃沙"], ["莊園"], ["伊修加爾德"], ["水晶都"], ["宇宙"], ["陸行鳥"], ["莫古利", /莫古/], ["仙人掌怪", /仙人掌/], ["卡邦庫爾"], ["猴面雀"], ["惡精靈"], ["金碟"],
  ["星芒節", /星芒/], ["降神祭", /降神祭|門松|鏡餅/], ["戀人節", /戀人節|戀心|情人/], ["尋蛋趣", /尋蛋趣|彩蛋|預言蛋/], ["守護天節", /守護天|南瓜|幽靈|鬼火/]];
const themes = THEMES.map(([n, re]) => ({ n, id: [...url.keys()].filter((i) => (re ? re.test(name.get(i)) : name.get(i).includes(n))).sort((a, b) => a - b) }));
for (const t of themes) if (t.id.length < 5) die(`樣式「${t.n}」只有 ${t.id.length} 件，名稱可能改譯了`);
console.log("樣式：" + themes.map((t) => t.n + " " + t.id.length).join("、"));

const stat = FURN.areas.map((a, i) => { const l = FURN.data.filter((x) => x[2] === i); return `${a} ${l.filter((x) => covered.has(x[0])).length}/${l.length}`; });
console.log(`有照片 ${covered.size}／${FURN.data.length} 件（圖集 ${fromGallery} 件；合成 ${url.size} 張，${twins.length} 組一模一樣）：${stat.join("、")}`);
if (covered.size < FURN.data.length * 0.55) die("有照片的不到 55%，來源可能改版了");

await savePhotos({ url, out: OUT, resize: [SIZE, SIZE, { fit: "inside", withoutEnlargement: true }], quality: QUALITY, download: apply && !offline }).catch((e) => die(e.message));

const id = [...url.keys()].sort((a, b) => a - b);
const out = {
  schema: "house-photos", patch: FURN.patch, updated: new Date().toISOString().slice(0, 10),
  source: "照片：Final Fantasy XIV Online Wiki（ffxiv.consolegameswiki.com）的房屋圖集與道具頁",
  note: "id 是差分陣列，還原後是物品 id＝assets/housing/<id>.avif；twins＝擺出來一模一樣的，第一個是有照片的那件；themes 的 id 也是差分。名稱、分類、能不能染色都看 furniture.json",
  count: id.length, id: delta(id), twins, themes: themes.map((t) => ({ n: t.n, id: delta(t.id) })),
};
if (apply) { writeFileSync(join(ROOT, "data/house-photos.json"), JSON.stringify(out)); console.log("✓ 已寫入 data/house-photos.json"); } else console.log("（dry-run；加 --apply 才下載與寫入）");
