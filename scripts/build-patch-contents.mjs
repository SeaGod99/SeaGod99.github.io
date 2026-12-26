// build-patch-contents.mjs — 產生 data/patch-contents/（每個版本新增了什麼，給 /tools/patch-contents/）
//
// 一個版本一個檔（<版本>.json），_index.json 是版本清單和件數。
// 版本取各資料庫自己的 patch 欄：7.21 以前是國際服的版本表，7.25 起是台服客戶端前後兩版的差集
//（scripts/lib/tw-releases.mjs），所以同一件東西的版號可能和國際服的網站不同。
// 收藏品（坐騎、樂譜…）列在收藏那一邊，解鎖它的道具就不再列一次。
// 任務沒有版本欄，不收；台服還沒開放或沒有台服名的不收。
//
// **items、各收藏庫、dungeons、fishes、achievements、recipes 重建後要重跑**（漏跑 validate-patch-contents.mjs 會紅）。
// 刻意不進 minify-data.mjs。
//
// 執行（repo 根目錄）：node scripts/build-patch-contents.mjs [--apply] [--offline]

import { readFileSync, writeFileSync, mkdirSync, readdirSync, unlinkSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { COLLECTIONS, TRIAD, loadCollectionOwners } from "./lib/collection-owners.mjs";
import { pnum } from "./lib/tw-releases.mjs";
import { isTw, isTranslated } from "./lib/tw-text.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const J = (f) => JSON.parse(readFileSync(join(ROOT, "data", f), "utf8"));
const OUT = join(ROOT, "data/patch-contents"), offline = process.argv.includes("--offline"), die = (m) => { console.error("✗ " + m); process.exit(1); };
const GP = J("_meta.json").gamePatch, icon = (s) => +(/(\d{6})(?:_hr1)?\.\w+$/.exec(s || "") || [0, 0])[1];
const items = J("items.json").data, byId = new Map(items.map((i) => [i.id, i]));

// 共用對照表以外的三本：keyOf 與 storageKey 照各頁原始碼，validate-patch-contents.mjs 會核對
const MORE = [
  { file: "blue-magic", label: "青魔法", path: "collections/blue-magic/", storageKey: "ffxiv_bluemagic_learned", keyOf: (e) => "id:" + e.id },
  { file: "fishes", label: "魚", path: "tools/fishing/", storageKey: "ffxiv_fishing_owned", keyOf: (e) => String(e.itemId), pic: (e) => icon(byId.get(e.itemId)?.icon) },
  { file: "achievements", label: "成就", path: "collections/achievements/", storageKey: "ffxiv_achievements_done", keyOf: (e) => "id:" + e.id },
];
const LABEL = { facewear: "臉部配件" }, SHELF = [...COLLECTIONS, TRIAD, ...MORE];
// 副本類型的說法只有一份：副本圖鑑頁的 TYPES
const DUTY = Object.fromEntries([...readFileSync(join(ROOT, "tools/duty-codex/index.html"), "utf8").split("var TYPES = [")[1].split("];")[0].matchAll(/\['(\w+)',\s*'([^']+)'\]/g)].map((m) => [m[1], m[2]]));
const GROUPS = [
  ["武器", /^(格鬥武器|單手劍|大斧|弓|長槍|..[咒幻]杖|魔導書.*|雙劍|雙手劍|火槍|天球儀|武士刀|刺劍|青魔杖|槍刃|投擲武器|雙手鐮刀|賢具|二刀流武器|筆|盾)$/],
  ["製作採集工具", /工具（|捕魚用具/], ["防具", /防具$/], ["飾品", /^(項鍊|耳飾|手鐲|戒指)$/],
  ["傢俱與外牆", /^(傢俱|桌台|桌上|壁掛|地毯|庭具|內牆|地板|屋頂照明|房頂.*|外牆.*|窗戶|房門|門牌|院牆|繪畫作品)$/],
  ["食物與藥品", /^(食品|藥品)$/], ["素材", /^(石材|金屬|木材|布料|皮革|骨材|鍊金原料|食材|水產品|觸媒|組件|水晶|魔晶石|半魔晶石|栽培用品|染料|釣餌)$/], ["其他", /./],
];

const vers = new Map();          // 版本 → { c: [[圖鑑序, 列…]], i: {大類: {分類: 列}} }
const at = (p) => { const n = pnum(p); if (n == null || n > pnum(GP)) return null; const k = String(p).match(/^\d+\.\d+/)[0]; return vers.get(k) || vers.set(k, { shelf: {}, duty: [], item: {} }).get(k); };
const listed = new Map();        // 已經列在收藏那邊的道具 id → 版本
const owners = await loadCollectionOwners({ root: ROOT, offline }), ownItem = new Map();
for (const [id, o] of owners) for (const c of o.all) ownItem.set(o.path + "|" + c.key, id);

for (const s of SHELF) for (const e of J(s.file + ".json").data) {
  const v = at(e.patch); if (!v || !isTranslated(e.name)) continue;
  const key = s.keyOf(e), it = ownItem.get(s.path + "|" + key) || (s.file === "fishes" ? e.itemId : 0);
  if (it) listed.set(it, String(e.patch));
  const pic = s.pic ? s.pic(e) : icon(e.icon || e.iconHead) || icon(byId.get(it)?.icon);
  (v.shelf[s.file] = v.shelf[s.file] || []).push([e.name, pic, key]);
}
for (const d of J("dungeons.json").data) {
  const v = at(d.patch); if (!v || !isTw(d.name)) continue;
  if (!DUTY[d.type]) die("沒看過的副本類型：" + d.type);
  if (d.type !== "quest_battle") v.duty.push([d.name, d.id, DUTY[d.type], d.levelReq || 0]);
}
const made = new Set(J("recipes.json").data.map((r) => r.itemId));
for (const i of items) {
  const v = at(i.patch); if (!v || !isTranslated(i.name) || i.category === "停止流通道具" || (listed.has(i.id) && pnum(listed.get(i.id)) === pnum(i.patch))) continue;
  const cat = i.category || "其他", g = GROUPS.find((x) => x[1].test(cat))[0], b = (v.item[g] = v.item[g] || {});
  (b[cat] = b[cat] || []).push([i.id, i.name, icon(i.icon), i.ilvl || 0, made.has(i.id) ? 1 : 0]);
}

const order = [...vers.keys()].sort((a, b) => pnum(b) - pnum(a)), files = {};
const index = order.map((v) => {
  const x = vers.get(v), item = {}; for (const [g] of GROUPS) if (x.item[g]) item[g] = x.item[g];
  for (const g of Object.values(item)) for (const l of Object.values(g)) l.sort((a, b) => b[3] - a[3] || a[0] - b[0]);
  files[v] = JSON.stringify({ v, duty: x.duty, shelf: x.shelf, item });
  const n = {}; if (x.duty.length) n.duty = x.duty.length; for (const [k, l] of Object.entries(x.shelf)) n[k] = l.length;
  for (const [g, b] of Object.entries(item)) n[g] = Object.values(b).reduce((s, l) => s + l.length, 0);
  return [v, n];
});
const head = {
  schema: "patch-contents", patch: GP, updated: new Date().toISOString().slice(0, 10), source: "data/ 各資料庫的 patch 欄（7.25 起＝台服客戶端兩版差集）", count: order.length,
  note: "versions＝[版本, 各類件數]，新到舊。<版本>.json：duty＝[名稱, id, 類型, 等級]、shelf[圖鑑]＝[名稱, 圖示, 鍵]、item[大類][分類]＝[id, 名稱, 圖示, 品級, 可不可以製作]",
  shelves: Object.fromEntries(SHELF.map((s) => [s.file, [LABEL[s.file] || s.label, s.path, s.storageKey]])), groups: GROUPS.map((g) => g[0]), versions: index,
};
if (order[0] !== GP) die("最新的版本是 " + order[0] + "，不是台服現在的 " + GP);
console.log("版本", order.length, "個：", order.slice(0, 12).join(" "));
for (const [v, n] of index.slice(0, 4)) console.log("  ", v, Object.entries(n).map((x) => x.join(" ")).join("、"));
const sizes = order.map((v) => [v, gzipSync(files[v]).length]).sort((a, b) => b[1] - a[1]);
console.log("最大的檔", sizes.slice(0, 5).map((x) => x[0] + " " + (x[1] / 1024).toFixed(0) + "KB").join("、"), "全部", (Object.values(files).reduce((s, x) => s + x.length, 0) / 1048576).toFixed(1) + "MB（未壓縮）");
const odd = new Set(); for (const x of vers.values()) for (const k of Object.keys(x.item["其他"] || {})) odd.add(k); console.log("歸在其他的分類", [...odd].join("、"));
if (process.argv.includes("--apply")) {
  if (!existsSync(OUT)) mkdirSync(OUT);
  for (const f of readdirSync(OUT)) if (f !== "_index.json" && !files[f.replace(/\.json$/, "")]) unlinkSync(join(OUT, f));
  for (const [v, s] of Object.entries(files)) writeFileSync(join(OUT, v + ".json"), s);
  writeFileSync(join(OUT, "_index.json"), JSON.stringify(head)); console.log("✓ 寫入 data/patch-contents/");
} else console.log("（dry-run，加 --apply 寫入）");
