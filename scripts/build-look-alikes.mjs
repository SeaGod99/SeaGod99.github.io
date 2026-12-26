// build-look-alikes.mjs — 產生 data/look-alikes.json（長得一樣的武器防具，給 /tools/look-alikes/）
//
// ── 怎麼判斷「長得一樣」──────────────────────────────────────────────
// 台服客戶端 Item 的 Model{Main} 是模型編號（逗號分四段）：
//   防具、飾品　[模型, 花色, 0, 0]
//   武器、工具　[模型, 本體, 花色, 0]
// 所以分兩層：
//   造型一樣　＝花色以外的段都相同（wiki 的「Shared Models」就是這一層）
//   一模一樣　＝整串相同，而且副模型 Model{Sub}（雙手工具的另一隻手）也相同
// 2026-12-26 拿 consolegameswiki 六件裝備的 Shared Models 清單核對，六組逐件相同
//（暗耀胸甲、繼業者禦敵短衣、無鋒劍柯塔納・天極、曼德維爾長劍、曼德維爾威嚴之劍、女王之榮耀）；
// 其中四組寫成 CHECK，對不上就中止。
// 只在同一個部位（EquipSlotCategory）裡面比：不同部位的編號各自獨立，數字相同不代表什麼。
//
// 沒收的：IsGlamourous。字面像「能不能當投影素材」，但它說天極武器不行、wiki 說可以，
// 查不出誰對，所以頁面不寫這件事。
//
// 名稱、圖示、可否交易、版本取 data/items.json（**重建那份之後要重跑**，漏跑 validate-look-alikes.mjs 會紅）。
//
// 執行（repo 根目錄）：
//   node scripts/build-look-alikes.mjs            # dry-run
//   node scripts/build-look-alikes.mjs --apply    # 寫入
//   node scripts/build-look-alikes.mjs --offline  # 只用快取

import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadTcSheet } from "./lib/tc-datamining.mjs";
import { isTw } from "./lib/tw-text.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const J = (f) => JSON.parse(readFileSync(join(ROOT, "data", f), "utf8"));
const apply = process.argv.includes("--apply"), offline = process.argv.includes("--offline");
const die = (m) => { console.error("✗ " + m); process.exit(1); };

// 造型相同的件數（含自己）；台服名 → 該有的同造型夥伴（取自 wiki 的 Shared Models）
const CHECK = {
  暗耀胸甲: 4, 繼業者禦敵短衣: 9, "無鋒劍柯塔納・天極": 15, 曼德維爾長劍: 4,
};
const WEAPON = new Set([1, 2, 13]);           // 主手、副手、雙手；第三段才是花色
const SOUL = 17;                              // 靈魂水晶，沒有外觀
// 進階職在就不必再寫基礎職
const BASE = { GLA: ["PLD"], PGL: ["MNK"], MRD: ["WAR"], LNC: ["DRG"], ARC: ["BRD"], CNJ: ["WHM"], THM: ["BLM"], ACN: ["SMN", "SCH"], ROG: ["NIN"] };

const [items, cats] = await Promise.all([
  loadTcSheet("Item", { offline, require: ["Name", "EquipSlotCategory", "Model{Main}", "Model{Sub}", "DyeCount", "EquipRestriction", "ClassJobCategory", "Level{Equip}", "Level{Item}"] }),
  loadTcSheet("ClassJobCategory", { offline, require: ["Name", "PLD", "PCT"] }),
]);
const site = new Map(J("items.json").data.map((i) => [i.id, i]));
const GP = parseFloat(J("_meta.json").gamePatch);
const jobs = J("official-terms.json").jobs;
const codes = Object.keys(jobs);
if (!codes.every((c) => c in cats[0])) die("ClassJobCategory 少了職業欄：" + codes.filter((c) => !(c in cats[0])).join("、"));

// ── 職業限制 ──────────────────────────────────────
const classes = [], classAt = new Map();
function classIdx(id) {
  if (!classAt.has(id)) {
    const row = cats.find((c) => c.id === id);
    if (!row) die("ClassJobCategory 沒有 " + id);
    const all = codes.filter((c) => row[c] === "True");
    const show = all.filter((c) => !(BASE[c] || []).some((a) => all.includes(a)));
    // 官方有現成短名的（所有職業、戰鬥精英、能工巧匠…）照用；逐一列職業的改用頓號、拿掉基礎職
    const listed = row.Name.trim().split(/\s+/).every((n) => codes.some((c) => jobs[c].name === n));
    // 只有一個進階職時把基礎職也寫出來（Lv5 的劍是「劍術士、騎士」，不是只有騎士能拿）
    const label = listed ? (show.length === 1 ? all : show).map((c) => jobs[c].name).join("、") : row.Name.trim().split(/\s+/).join("、");
    const same = classes.findIndex((c) => c[0] === label && c[1] === show.join(","));
    if (same < 0) classes.push([label, show.join(",")]);
    classAt.set(id, same < 0 ? classes.length - 1 : same);
  }
  return classAt.get(id);
}

// ── 分組 ─────────────────────────────────────────
const catNames = [], shapes = new Map();
const cut = { 沒有台服名: 0, 還沒開放: 0, 沒有模型: 0 };
let n = 0;
for (const it of items) {
  const slot = +it.EquipSlotCategory;
  if (!it.Name || !slot || slot === SOUL) continue;
  const s = site.get(it.id);
  if (!s || !isTw(s.name)) { cut.沒有台服名++; continue; }
  if (!(parseFloat(s.patch) <= GP)) { cut.還沒開放++; continue; }
  const m = it["Model{Main}"].split(",").map((x) => +x.trim());
  if (m.length !== 4 || m.some(Number.isNaN)) die(`${it.id} ${it.Name} 的模型編號格式變了：${it["Model{Main}"]}`);
  if (!m[0]) { cut.沒有模型++; continue; }
  const shapeKey = slot + "|" + (WEAPON.has(slot) ? m[0] + "-" + m[1] : m[0]);
  const lookKey = it["Model{Main}"] + "|" + it["Model{Sub}"];
  if (!catNames.includes(s.category)) catNames.push(s.category);
  if (!shapes.has(shapeKey)) shapes.set(shapeKey, { cat: catNames.indexOf(s.category), looks: new Map() });
  const sh = shapes.get(shapeKey);
  if (!sh.looks.has(lookKey)) sh.looks.set(lookKey, []);
  const lim = +it.EquipRestriction;           // 1＝不限、2＝限男性、3＝限女性、4 以上＝限某個種族
  sh.looks.get(lookKey).push([
    it.id, s.name, +(s.icon.match(/(\d+)\.png$/) || [])[1] || 0, +it["Level{Equip}"], +it["Level{Item}"], classIdx(+it.ClassJobCategory),
    (s.marketable ? 1 : 0) + (+it.DyeCount << 1) + (Math.min(Math.max(lim - 1, 0), 3) << 3),
  ]);
  n++;
}

const data = [...shapes.values()].map((s) => [s.cat, [...s.looks.values()]]);
const sizeOf = new Map(data.flatMap((s) => { const k = s[1].reduce((a, l) => a + l.length, 0); return s[1].flatMap((l) => l.map((r) => [r[1], k])); }));
for (const [name, want] of Object.entries(CHECK)) if (sizeOf.get(name) !== want) die(`「${name}」同造型應該有 ${want} 件（含自己），算出 ${sizeOf.get(name)} 件`);

// 欄式存放：27,524 列寫成物件陣列要 304KB（gzip），拆成欄並把 id、圖示改差分之後剩 204KB。
// 前端 LookData.unpack() 照 shapes 的件數一段一段切回來，兩邊的寫法由 validate-look-alikes.mjs 逐件核對。
const rows = data.flatMap((s) => s[1].flat());
const delta = (k) => { let p = 0; return rows.map((r) => { const d = r[k] - p; p = r[k]; return d; }); };
const out = {
  schema: "look-alikes", patch: J("_meta.json").gamePatch, updated: new Date().toISOString().slice(0, 10),
  source: "台服客戶端 Item（Model{Main}／Model{Sub}）、ClassJobCategory；名稱與圖示 data/items.json",
  count: n, cats: catNames, classes,
  shapes: data.map((s) => [s[0], ...s[1].map((l) => l.length)]),   // [種類, 每種外觀各幾件…]
  id: delta(0), name: rows.map((r) => r[1]).join("\n"), icon: delta(2),
  level: rows.map((r) => r[3]), ilvl: rows.map((r) => r[4]), class: rows.map((r) => r[5]), flags: rows.map((r) => r[6]),
};
const looks = data.flatMap((s) => s[1]);
const text = JSON.stringify(out);
console.log(`裝備 ${n} 件；造型 ${data.length} 種、外觀 ${looks.length} 種；有雙胞胎的外觀 ${looks.filter((l) => l.length > 1).length}；有別的配色的造型 ${data.filter((s) => s[1].length > 1).length}`);
console.log("略過", JSON.stringify(cut), "職業限制", classes.length, "種");
console.log(classes.map((c) => c[0]).join(" ｜ "));
console.log(`大小 ${(text.length / 1024).toFixed(0)}K 字，gzip ${(gzipSync(text).length / 1024).toFixed(0)}KB`);
if (!apply) console.log("dry-run；加 --apply 寫入");
else { writeFileSync(join(ROOT, "data/look-alikes.json"), text); console.log("✓ 寫入 data/look-alikes.json"); }
