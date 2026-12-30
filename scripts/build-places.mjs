// 小地名與傳送點 → data/places.json（/tools/places/ 用）
//
// 執行（repo 根目錄）：node scripts/build-places.mjs [--apply] [--offline]
//
// 來源：台服客戶端 MapMarker（遊戲地圖上畫的每一個標記）＋ Map ＋ PlaceName ＋ Aetheryte ＋ MapSymbol（圖示的圖例）。
//   ・MapMarker 的 id 是「範圍.序號」，範圍＝Map.MapMarkerRange；X、Y 是地圖圖檔的像素（0–2048），
//     座標＝41 ÷ (SizeFactor/100) × 像素/2048 ＋ 1。換算式用 106 個傳送點對 Teamcraft aetherytes.json 驗過（2026-12-26 全部相同）
//   ・Data{Type}：1＝通往另一張圖（Key＝Map id）、3＝乙太之光（Key＝Aetheryte id）、4＝都市傳送網（Key＝PlaceName id）
//   ・沒有名字但圖示在圖例裡的是設施（商店、修理、傳喚鈴…），名字用圖例的
//   ・傳送費的算法不在資料裡，不收
//   ・底圖和比例用客戶端 Map 自己的，不用 maps.json 的：那份有 11 張副本圖接到同名的另一張（例如多瑪飛地 463）。
//     maps.json 沒收的分層也補進來（遊末邦的傳送點就在沒收的樹梢層）

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { loadTcSheet } from "./lib/tc-datamining.mjs";
import { isTw } from "./lib/tw-text.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const APPLY = process.argv.includes("--apply"), offline = process.argv.includes("--offline");
const J = (f) => JSON.parse(readFileSync(join(ROOT, "data", f), "utf8"));
const die = (m) => { console.error("✗ " + m); process.exit(1); };
const T = (n, require) => loadTcSheet(n, { offline, keepUnnamed: true, require });

const [marker, map, place, aeth, symbol, terr] = await Promise.all([
  T("MapMarker", ["X", "Y", "PlaceName{Subtext}", "Data{Type}", "Data{Key}", "Icon"]), T("Map", ["MapMarkerRange", "SizeFactor", "Id", "PlaceName{Sub}", "TerritoryType"]),
  T("PlaceName", ["Name"]), T("Aetheryte", ["PlaceName"]), T("MapSymbol", ["Icon", "PlaceName"]), T("TerritoryType", ["PlaceName"]),
]);
const text = (s) => String(s || "").replace(/\s*[\r\n]+\s*/g, " ").trim();
const names = new Map(place.map((p) => [+p.id, text(p.Name)])), mapRow = new Map(map.map((m) => [+m.id, m]));
const aethName = new Map(aeth.map((a) => [+a.id, names.get(+a.PlaceName)]));
const legend = new Map(symbol.map((s) => [+s.Icon, names.get(+s.PlaceName)]).filter((x) => x[0] && x[1]));
const TYPES = ["city", "field", "housing", "dungeon", "instance"], zone = new Map(terr.map((t) => [t.id + "", names.get(+t.PlaceName)]));
// 有幾張圖自己沒名字（雲冠群島），用所在區域的
const site = J("maps.json").data.map((m) => ({ id: m.id, name: m.name || zone.get(mapRow.get(m.id)?.TerritoryType) || "", type: m.type })).filter((m) => m.name);
for (const m of site.filter((x) => x.type !== "instance" && x.type !== "dungeon")) for (const r of map) {
  if (r.TerritoryType === mapRow.get(m.id)?.TerritoryType && +r.MapMarkerRange && names.get(+r["PlaceName{Sub}"]) && names.get(+r.PlaceName) && !site.some((x) => x.id === +r.id)) site.splice(site.findIndex((x) => x.name === m.name) + 1, 0, { id: +r.id, name: names.get(+r.PlaceName), type: m.type });
}
const siteName = new Map(site.map((m) => [m.id, m.name]));
const groups = new Map();
for (const k of marker) { const r = Math.floor(+k.id); (groups.get(r) || groups.set(r, []).get(r)).push(k); }

// 種類：0 地點、1 傳送點、2 都市傳送網、3 通往別張圖、4 設施、5 大範圍的地名（地圖上只有字，沒有圖示）
const KINDS = ["地點", "傳送點", "都市傳送網", "通往", "設施", "區域"], out = {}, seen = new Set(), skip = {}, noTw = new Set(), info = {}, n = [0, 0, 0, 0, 0, 0];
for (const m of site) {
  const row = mapRow.get(m.id), range = +row?.MapMarkerRange;
  if (!range || seen.has(range + "|" + m.name)) continue;
  seen.add(range + "|" + m.name);
  const c = +row.SizeFactor / 100, list = [], dup = new Set(), full = (names.get(+row["PlaceName{Sub}"]) || "").replace(/^\[(.+?)\].*/, "$1");
  let same0 = 0; while (same0 < full.length && full[same0] === m.name[same0]) same0++;
  const sub = m.name.includes(full) ? "" : same0 > 1 ? full.slice(same0) : full;     // 「烏爾達哈飛艇坪」只留「飛艇坪」
  for (const k of groups.get(range) || []) {
    const t = +k["Data{Type}"], key = +k["Data{Key}"], icon = +k.Icon, x = +(41 / c * (+k.X / 2048) + 1).toFixed(1), y = +(41 / c * (+k.Y / 2048) + 1).toFixed(1);
    let name = names.get(+k["PlaceName{Subtext}"]) || "", kind;
    if (+k.X === 0 && +k.Y === 0) continue;
    if (t === 3) { kind = 1; name = aethName.get(key) || name; }
    else if (t === 4) { kind = 2; name = names.get(key) || name; }
    else if (t === 1) { kind = 3; name = name || siteName.get(key) || ""; }
    else if (name) kind = icon ? 0 : 5;
    else { kind = 4; name = legend.get(icon) || ""; }
    if (!name) { skip["沒有名字"] = (skip["沒有名字"] || 0) + 1; continue; }
    if (!isTw(name) && kind !== 1) { noTw.add(name); continue; }
    const e = [name, kind, x, y];
    if (kind === 3 && siteName.has(key) && key !== m.id) e.push(key);
    else if (kind === 0 && legend.has(icon)) e.push(legend.get(icon));
    const id = e.join("|"); if (dup.has(id)) continue; dup.add(id);
    list.push(e); n[kind]++;
  }
  if (list.length) info[m.id] = [m.name, sub, TYPES.indexOf(m.type), +row.SizeFactor, row.Id, existsSync(join(ROOT, "assets/maps", row.Id.replace("/", "_") + ".avif")) ? 1 : 0], out[m.id] = list.sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0], "zh-Hant") || a[2] - b[2]);
}
const all = Object.entries(out).flatMap(([m, l]) => l.map((x) => [+m, ...x]));
const twin = Object.values(info).map((x) => x[0] + x[1]), same = twin.filter((x, i) => twin.indexOf(x) !== i);
if (Object.values(info).some((x) => x[2] < 3 && same.includes(x[0] + x[1]))) die("城市或野外有兩張分不出來的地圖：" + same.join("、"));
const has = (m, name, k) => out[m]?.some((x) => x[0] === name && x[1] === k);
if (n[1] < 107) die("傳送點只有 " + n[1] + " 個");
if (!has(4, "彎枝牧場", 1) || !has(4, "塔姆・塔拉墓園", 0) || !has(4, "陸行鳥欄", 0)) die("黑衣森林中央林區對不上，欄位可能搬家了");

const db = {
  schema: 1, patch: J("_meta.json").gamePatch, updated: new Date().toISOString().slice(0, 10), source: "台服客戶端 MapMarker・Map・PlaceName・Aetheryte・MapSymbol",
  note: "maps[地圖 id]＝[[名稱,種類(kinds 的索引),X,Y,通往的地圖 id 或圖例名稱]]。座標是遊戲裡的座標。info[地圖 id]＝[名稱,分層,種類(types 的索引),比例,底圖代號,站上有沒有存底圖]，照顯示順序看 order", count: all.length, kinds: KINDS, types: TYPES, order: site.map((m) => m.id).filter((id) => out[id]), info, maps: out,
};
const json = JSON.stringify(db);
console.log("地圖", Object.keys(out).length, "；", KINDS.map((k, i) => k + " " + n[i]).join("、"), "；略過", JSON.stringify(skip), "同名副本圖", same.length, "不是台服名", [...noTw].filter((x) => !/^\d+$/.test(x)).join("、"));
const f = {}; all.filter((x) => x[2] === 4).forEach((x) => (f[x[1]] = (f[x[1]] || 0) + 1));
console.log("設施", Object.entries(f).sort((a, b) => b[1] - a[1]).map((x) => x.join("")).join("、"));
console.log("沒有傳送點的野外", site.filter((m) => m.type === "field" && !out[m.id]?.some((x) => x[1] === 1)).map((m) => m.name).join("、"), "大小", (json.length / 1024).toFixed(0) + "K 字，gzip", (gzipSync(json).length / 1024).toFixed(0) + "KB");
if (APPLY) { writeFileSync(join(ROOT, "data/places.json"), json); console.log("✓ 寫入 data/places.json"); } else console.log("（dry-run，加 --apply 寫入）");
