// build-npc-outfits.mjs — 產生 data/npc-outfits.json（NPC 身上穿的是哪些裝備，給 /tools/npc-outfits/）
//
// ── 怎麼查出 NPC 穿什麼 ─────────────────────────────────────────────
// 台服客戶端 ENpcBase 有每個 NPC 各部位的模型編號，和 Item.Model{Main} 是同一種編號：
//   防具、飾品　一個整數＝套號＋花色×65536　　武器　[模型, 本體, 花色, 0]
// 優先順序（2026-12-26 拿 Garland Tools 獨立算的 17 個 NPC 核對，全部相同）：
//   ENpcBase 自己有值就用自己的；-1（4294967295）＝這個部位沒穿；0 才看 NpcEquip 那張共用表。
// ⚠ 兩張表的欄名從 Visor 之後錯開一格（身體的模型在標 Dye{Body} 的欄），所以照欄序讀，不看欄名（知識庫 §4.127）。
//
// 對照分三種：
//   0 一模一樣（整個編號相同）　1 造型一樣、配色不同（只差花色）　2 沒有對得到的（NPC 專用）
// 套號 9900 以上是「空手、赤腳」這類，不算一件。
//
// models[] 只存一件代表，其他一模一樣的由前端從 data/look-alikes.json 展開（**那份與 items.json 重建後要重跑這支**）。
// 版本取自 Teamcraft patch-content 的 enpcresident；比台服版本新的 NPC（客戶端預載）不收。
//
// 執行（repo 根目錄）：
//   node scripts/build-npc-outfits.mjs            # dry-run
//   node scripts/build-npc-outfits.mjs --apply    # 寫入
//   node scripts/build-npc-outfits.mjs --offline  # 只用快取

import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadTcSheet } from "./lib/tc-datamining.mjs";
import { isTw } from "./lib/tw-text.mjs";
import { cleanName } from "./lib/client-names.mjs";
import { pnum } from "./lib/tw-releases.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const J = (f) => JSON.parse(readFileSync(join(ROOT, f), "utf8"));
const apply = process.argv.includes("--apply"), offline = process.argv.includes("--offline");
const die = (m) => { console.error("✗ " + m); process.exit(1); };

// 開頁先列的主要角色（台服客戶端的名字；對不到就中止）
const MAIN = ["桑克瑞德", "雅・修朵拉", "尤里安傑", "阿爾菲諾", "阿莉塞", "塔塔露", "艾斯蒂尼安", "古・拉哈・提亞", "可露兒", "烏克・拉瑪特", "艾倫維爾", "柯納",
  "水晶公", "琳", "零", "敏菲利亞", "帕帕力莫", "莉瑟", "飛燕", "夕霧", "艾默里克", "露琪亞", "奧爾什方", "希爾迪布蘭德", "娜娜莫・烏爾・娜莫", "勞班"];
const SLOTS = ["頭", "身", "手", "腿", "腳", "耳", "頸", "腕", "指", "武器", "副手"];
const NONE = 4294967295, BARE = 9900;
// EquipSlotCategory → 部位；15 之後是連身的（佔好幾個部位），模型記在身體，18（腿＋腳）記在腿
const AT = { 3: 0, 4: 1, 5: 2, 7: 3, 8: 4, 9: 5, 10: 6, 11: 7, 12: 8, 15: 1, 16: 1, 18: 3, 19: 1, 20: 1, 21: 1, 22: 1, 1: 9, 13: 9, 2: 10 };

const T = (name, require) => loadTcSheet(name, { offline, keepUnnamed: true, require });
const [base, equip, resident, items, stains, races, chara] = await Promise.all([
  T("ENpcBase", ["Race", "Gender", "ModelChara", "NpcEquip", "Model{MainHand}", "Model{Head}"]), T("NpcEquip", ["Model{MainHand}", "Model{Head}"]),
  T("ENpcResident", ["Singular", "Title"]), T("Item", ["Name", "EquipSlotCategory", "Model{Main}"]), T("Stain", ["Name", "Color"]), T("Race", ["Masculine"]),
  T("ModelChara", ["Type"]),
]);
const GP = pnum(J("data/_meta.json").gamePatch);
const site = new Map(J("data/items.json").data.map((i) => [i.id, i]));
const places = new Map(J("data/npcs.json").data.map((n) => [n.id, n.coords]));
const mapName = new Map(J("data/maps.json").data.map((m) => [m.id, m.name]));
const patchOf = new Map();
{
  const names = J("out_data/cache/tc-patch-names.json"), content = J("out_data/cache/tc-patch-content.json");
  for (const [id, c] of Object.entries(content)) for (const n of c.enpcresident || []) patchOf.set(+n, names[id].version);
  if (patchOf.size < 30000) die("版本表的 NPC 只有 " + patchOf.size);
}

// ── 模型編號 → 拿得到的裝備 ────────────────────────────
const look = new Set();
{ let id = 0; for (const d of J("data/look-alikes.json").id) look.add((id += d)); }
const exact = new Map(), shape = new Map();
for (const it of items) {
  const s = AT[it.EquipSlotCategory], x = site.get(+it.id);
  if (s == null || !x || !isTw(x.name) || !(pnum(x.patch) <= GP) || !look.has(+it.id)) continue;
  const m = it["Model{Main}"].split(",").map((v) => +v.trim());
  if (!m[0]) continue;
  const full = s + "|" + (s >= 9 ? m.slice(0, 3).join() : m.slice(0, 2).join()), part = s + "|" + (s >= 9 ? m.slice(0, 2).join() : m[0]);
  // 代表：可以上市場的優先、再來是裝備等級低的（好拿）
  const better = (a, b) => !b || (site.get(a).marketable ? 1 : 0) - (site.get(b).marketable ? 1 : 0) > 0 || (!!site.get(a).marketable === !!site.get(b).marketable && site.get(a).equip.level < site.get(b).equip.level);
  if (better(x.id, exact.get(full))) exact.set(full, x.id);
  if (better(x.id, shape.get(part))) shape.set(part, x.id);
}

// ── 每個 NPC 的裝備 ────────────────────────────────
const cols = Object.keys(equip[0]), first = cols.indexOf("Model{MainHand}"), slotCols = cols.slice(first);
if (slotCols.slice(0, 9).join() !== "Model{MainHand},Dye{MainHand},Dye2{MainHand},Model{OffHand},Dye{OffHand},Dye2{OffHand},Model{Head},Dye{Head},Dye2{Head}") die("NpcEquip 欄位變了：" + slotCols.slice(0, 9));
/** 照欄序：主手 3、副手 3、頭 3、兩個布林、之後身體起每個部位 3（模型、染色 1、染色 2） */
function wear(r) {
  const v = slotCols.map((c) => r[c]), at = (i) => [v[i], +v[i + 1], +v[i + 2]];
  if (!/^(True|False)$/.test(v[9]) || !/^(True|False)$/.test(v[10]) || !/^\d+$/.test(v[11])) die("欄位錯開的格數變了，id " + r.id);
  return [at(6), ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((k) => at(11 + k * 3)), at(0), at(3)];     // 0–4 防具、5–7 飾品、8–9 左右戒指、10 主手、11 副手
}
const shared = new Map(equip.map((r) => [+r.id, wear(r)]));
const names = new Map(resident.map((r) => [+r.id, [cleanName(r.Singular), cleanName(r.Title)]]));

const models = [], modelAt = new Map(), usedStain = new Set(), usedMap = new Set(), patches = [];
function modelIdx(s, kind, rep) {
  const k = [s, kind, rep].join();
  if (!modelAt.has(k)) { modelAt.set(k, models.length); models.push(kind === 2 ? [s, 2] : [s, kind, rep]); }
  return modelAt.get(k);
}
// ModelChara 不是 0 通常是怪物外形，但第 1 類是「專屬臉型的人」（水晶公、老人、小孩），裝備照樣看那兩張表
const human = new Set(chara.filter((c) => +c.Type === 1).map((c) => +c.id));
const people = new Map(), cut = { 不是人形: 0, 沒有台服名: 0, 比台服版本新: 0, 沒穿東西: 0 };
for (const b of base) {
  if (+b.Race === 0 || (+b.ModelChara !== 0 && !human.has(+b.ModelChara))) { cut.不是人形++; continue; }
  const [name, title] = names.get(+b.id) || [];
  if (!name || !isTw(name)) { cut.沒有台服名++; continue; }
  const patch = patchOf.get(+b.id) || "";
  if (patch && pnum(patch) > GP) { cut.比台服版本新++; continue; }
  const own = wear(b), sh = shared.get(+b.NpcEquip), pieces = [];
  let twoHand = false;
  own.forEach((o, i) => {
    const weapon = i >= 10, s = weapon ? i - 1 : Math.min(i, 8);
    const zero = (v) => (weapon ? /^0,/.test(v[0]) : +v[0] === 0);
    const v = zero(o) && sh ? sh[i] : o;
    if (zero(v)) return;
    let full, part;
    if (weapon) {
      const m = v[0].split(",").map((x) => +x.trim());
      if (m[0] >= 9000 || (s === 10 && twoHand)) return;       // 9000 以上是道具（杯子、書…）；雙手武器的副手是同一件
      full = s + "|" + m.slice(0, 3).join(); part = s + "|" + m.slice(0, 2).join();
    } else {
      const n = +v[0];
      if (n === NONE || n % 65536 >= BARE) return;
      full = s + "|" + (n % 65536) + "," + Math.floor(n / 65536); part = s + "|" + (n % 65536);
    }
    const rep = exact.get(full) ?? shape.get(part), kind = exact.has(full) ? 0 : rep ? 1 : 2;
    if (s === 9 && rep && +items.find((x) => +x.id === rep).EquipSlotCategory === 13) twoHand = true;
    if (s === 8 && pieces.some((p) => models[p[0]][0] === 8 && p[0] === modelIdx(s, kind, rep || 0))) return;   // 左右戴同一枚
    if (kind === 2 && s === 10 && !part) return;
    const dye = [v[1], v[2]].map((d) => (d && stainOf(d) ? d : 0));
    dye.forEach((d) => d && usedStain.add(d));
    pieces.push([modelIdx(s, kind, rep || 0), ...dye]);
  });
  if (!pieces.length) { cut.沒穿東西++; continue; }
  if (!people.has(name)) people.set(name, { titles: new Set(), fits: new Map() });
  const p = people.get(name), who = +b.Race * 2 + +b.Gender, key = who + "|" + pieces.join("|");
  if (title && isTw(title)) p.titles.add(title);
  if (!p.fits.has(key)) p.fits.set(key, { who, patch, pieces, at: [] });
  const f = p.fits.get(key), c = places.get(+b.id);
  if (patch && (!f.patch || pnum(patch) < pnum(f.patch))) f.patch = patch;
  if (c && mapName.get(c.mapId) && !f.at.some((x) => x[0] === c.mapId) && f.at.length < 4) { f.at.push([c.mapId, c.x, c.y]); usedMap.add(c.mapId); }
}
function stainOf(id) { return stains.find((s) => +s.id === id && cleanName(s.Name)); }

for (const n of MAIN) if (!people.has(n)) console.error("  主要角色對不到：" + n);
if (MAIN.some((n) => !people.has(n))) die("MAIN 有對不到的名字");

for (const p of people.values()) for (const f of p.fits.values()) if (!patches.includes(f.patch)) patches.push(f.patch);
patches.sort((a, b) => (pnum(a) || 0) - (pnum(b) || 0));
const npcs = [...people].map(([name, p]) => [name, [...p.titles].slice(0, 2).join("、"),
  [...p.fits.values()].sort((a, b) => (pnum(b.patch) || 0) - (pnum(a.patch) || 0)).map((f) => [patches.indexOf(f.patch), f.who, f.at.flat(), f.pieces.flat()])]);
const fits = npcs.flatMap((n) => n[2]), all = (f) => { for (let i = 0; i < f[3].length; i += 3) if (models[f[3][i]][1] !== 0) return false; return true; };
const hex = (c) => ("000000" + (+c).toString(16)).slice(-6);
const out = {
  schema: "npc-outfits", patch: J("data/_meta.json").gamePatch, updated: new Date().toISOString().slice(0, 10),
  source: "台服客戶端 ENpcBase／NpcEquip／ENpcResident／Stain；版本 Teamcraft patch-content；位置 data/npcs.json",
  note: "npcs[]：[名稱, 頭銜, [[patches 索引, 種族×2＋性別, [mapId, x, y…], [models 索引, 染色 1, 染色 2…]]…]]；models[]：[部位, 0 一模一樣／1 造型一樣／2 NPC 專用, 代表的物品 id]",
  count: npcs.length, slots: SLOTS, main: MAIN, patches,
  races: Object.fromEntries(races.filter((r) => cleanName(r.Masculine)).map((r) => [r.id, cleanName(r.Masculine)])),
  maps: Object.fromEntries([...usedMap].sort((a, b) => a - b).map((m) => [m, mapName.get(m)])),
  stains: Object.fromEntries([...usedStain].sort((a, b) => a - b).map((s) => [s, [cleanName(stainOf(s).Name), hex(stainOf(s).Color)]])),
  models, npcs,
};
const text = JSON.stringify(out);
console.log(`NPC ${npcs.length} 個名字、${fits.length} 套；整套都一模一樣 ${fits.filter(all).length} 套；沒有固定位置 ${fits.filter((f) => !f[2].length).length} 套；沒有版本 ${fits.filter((f) => !patches[f[0]]).length} 套`);
console.log("模型", models.length, "種（一模一樣／造型一樣／專用）", [0, 1, 2].map((k) => models.filter((m) => m[1] === k).length).join("／"), "；略過", JSON.stringify(cut));
console.log("染色", Object.keys(out.stains).length, "色；地圖", usedMap.size, "張；種族", JSON.stringify(out.races));
console.log(`大小 ${(text.length / 1024).toFixed(0)}K 字，gzip ${(gzipSync(text).length / 1024).toFixed(0)}KB`);
if (process.argv.includes("--names")) console.log(npcs.filter((n) => n[2].length >= 5).sort((a, b) => b[2].length - a[2].length).map((n) => n[0] + n[2].length).join("、"));
if (!apply) console.log("dry-run；加 --apply 寫入");
else { writeFileSync(join(ROOT, "data/npc-outfits.json"), text); console.log("✓ 寫入 data/npc-outfits.json"); }
