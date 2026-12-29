// build-bestiary.mjs — 產生 data/bestiary/（給 /tools/bestiary/）：一種怪在哪張圖、幾級、站在哪裡、掉什麼、誰要找牠
//
// 全部由站上已有的資料整理，不連網：
//   data/monsters.json      名稱（台服客戶端）、每一次被看到的座標與等級、掉落、狩獵階級。整份 5.8MB，不能直接給頁面載
//   data/hunting-log.json   討伐筆記的目標與官方地點
//   data/relic-note.json    黃道文書的目標與官方地點
//   data/hunts.json         精英在哪張圖、通緝令的一般目標與地點
//   data/blue-magic.json    青魔法跟哪隻怪學
//   data/places.json        官方地點的座標（沒有怪物座標時用）
//
// **以名稱為單位**：同名而 id 不同的（不同地圖、任務版、FATE 版）在遊戲裡看起來是同一種怪，合成一筆，等級和座標分地圖記。
// 「只在 FATE 出現」照地圖分：同一種怪可能在甲圖平常就有、在乙圖只有 FATE 才出來。
//
// 輸出：
//   data/bestiary/_index.json   maps[] = [mapId, 名稱, 比例, 底圖, 版本(特殊場景是空的), 傳送點 [[名稱, x, y]…]]、items（掉落物的名稱與圖示）、
//        data[] = [名稱, 階級, 地圖[], 掉落物 id[], 用途[], 掉落只限哪幾張圖?]（最後一格同下，{ 物品 id: 地圖[] }，沒有就省略）
//        地圖 = [mapId, 等級下限, 等級上限, 旗標(1＝只在 FATE 2＝沒有怪物座標 4＝只被看到過一次，多半是任務怪), 代表點 x, y, 官方地點]
//        用途 = ['log', 筆記, 階, 要幾隻, 筆記的目標 baseId]｜['note', 文書]｜['bill']｜['blue', 青魔法 id, 名稱]
//               最後面多一個陣列時＝只有這幾張圖的才算（同名的有好幾種，例：Lv11 的炸彈是討伐筆記的目標、Lv1 的不是）
//   data/bestiary/<mapId>.json  { 名稱: [平常的點 [x,y,x,y…], FATE 的點] }，座標 ×10 取整數
//
//   node scripts/build-bestiary.mjs            # dry-run
//   node scripts/build-bestiary.mjs --apply    # 寫入（之後接 sync-meta.mjs --apply、build-cross-links.mjs --apply）
// **上面任何一份重建後都要重跑**。分片目錄，刻意不進 minify-data.mjs。

import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { mobSpot } from "./lib/mob-spot.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), ".."), OUT = join(ROOT, "data/bestiary"), apply = process.argv.includes("--apply");
const J = (f) => JSON.parse(readFileSync(join(ROOT, "data", f), "utf8")), die = (m) => { console.error("✗ 中止：" + m); process.exit(1); };

const MON = J("monsters.json"), PLACES = J("places.json"), HUNTS = J("hunts.json"), mapById = new Map(J("maps.json").data.map((m) => [m.id, m]));
const RANK = ["SS", "S", "A", "B"];

// ── 名稱 → 一筆 ─────────────────────────────────────
const idMaps = new Map(MON.data.map((m) => [m.baseId, m.positions.map((p) => p.mapId)]));      // 這個 id 在哪幾張圖
const by = new Map(), rec = (n) => by.get(n) || by.set(n, { n, rank: "", pos: [], drops: new Map(), spots: new Map(), uses: [] }).get(n);
for (const m of MON.data) {
  if (!m.name || !(m.positions.length || m.drops.length || m.huntRank)) continue;
  const r = rec(m.name);
  if (m.huntRank && (!r.rank || RANK.indexOf(m.huntRank) < RANK.indexOf(r.rank))) r.rank = m.huntRank;
  r.pos.push(...m.positions.filter((p) => p.x != null && p.y != null)); m.drops.forEach((d) => { const s = r.drops.get(d.itemId) || r.drops.set(d.itemId, new Set()).get(d.itemId); m.positions.forEach((p) => s.add(p.mapId)); });
}
const spot = (n, mapId, place) => { if (!mapId) return; const s = rec(n).spots; if (!s.get(mapId)) s.set(mapId, place || ""); };
for (const c of J("hunting-log.json").data) for (const e of c.entries) for (const t of e.targets) {
  t.zones.forEach((z) => spot(t.name, z.mapId, z.spot));
  const u = rec(t.name).uses; if (!u.some((x) => x[0] === "log" && x[1] === c.name && x[2] === e.rank)) u.push(["log", c.name, e.rank, t.count, t.baseId, new Set([...(idMaps.get(t.baseId) || []), ...t.zones.map((z) => z.mapId)])]);
}
const mapNamed = new Map([...mapById.values()].filter((m) => m.type === "field").map((m) => [m.name, m.id]));
for (const b of J("relic-note.json").data) for (const t of b.mobs) { t.zones.forEach((z) => spot(t.name, mapNamed.get(z.zone), z.spot)); rec(t.name).uses.push(["note", b.name, new Set([...(idMaps.get(t.baseId) || []), ...t.zones.map((z) => mapNamed.get(z.zone))])]); }
for (const z of HUNTS.data) for (const [n, k] of z.marks) { spot(n, z.m, ""); rec(n).rank ||= k; }
for (const t of HUNTS.targets) if (!t.f) { spot(t.n, t.m, t.p); const u = rec(t.n).uses; if (!rec(t.n).rank) { const b = u.find((x) => x[0] === "bill"); if (b) b[1].add(t.m); else u.push(["bill", new Set([t.m])]); } }
for (const s of J("blue-magic.json").data) for (const l of s.learnFrom || []) if (l.type === "野外") for (const n of l.mobs || []) if (by.has(n) && !by.get(n).uses.some((x) => x[1] === s.id && x[0] === "blue")) by.get(n).uses.push(["blue", s.id, s.name]);

// ── 分地圖 ─────────────────────────────────────────
const placeAt = (mapId, name) => (PLACES.maps[mapId] || []).find((p) => p[0] === name && [0, 1, 5].includes(p[1]));     // 官方多半寫區域（彎枝、荊棘森）
const shards = new Map(), data = [], dedupe = (l) => { const s = new Set(), out = []; for (const p of l) { const x = Math.round(p.x * 10), y = Math.round(p.y * 10), k = x * 1000 + y; if (!s.has(k)) { s.add(k); out.push(x, y); } } return out; };
let nowhere = 0, byPlace = 0;
for (const r of by.values()) {
  const ids = [...new Set([...r.pos.map((p) => p.mapId), ...r.spots.keys()])].filter((id) => PLACES.info[id] && mapById.has(id)), maps = [];
  for (const id of ids) {
    const all = r.pos.filter((p) => p.mapId === id), usual = all.filter((p) => !p.fate), use = usual.length ? usual : all, lv = use.flatMap((p) => [p.level, p.levelMax]).filter(Boolean), place = r.spots.get(id) || "";
    let x = 0, y = 0;
    if (use.length) {
      ({ x, y } = mobSpot(use.map((p) => ({ ...p, fate: null })), [mapById.get(id).name], new Map([[id, mapById.get(id)]])));
      (shards.get(id) || shards.set(id, {}).get(id))[r.n] = usual.length === all.length ? [dedupe(usual)] : [dedupe(usual), dedupe(all.filter((p) => p.fate))];
    } else if (place) { const at = placeAt(id, place); if (at) { [, , x, y] = at; byPlace++; } }
    const once = usual.length === 1 && !usual[0].src && !r.rank && !r.drops.size && !r.uses.length && !place;     // 沒有人要找、沒有掉落、只出現過一次
    const row = [id, lv.length ? Math.min(...lv) : 0, lv.length ? Math.max(...lv) : 0, (use.length && !usual.length ? 1 : 0) | (use.length ? 0 : 2) | (once ? 4 : 0), +x.toFixed(1), +y.toFixed(1)];
    if (place) row.push(place); maps.push([row, usual.length]);
  }
  maps.sort((a, b) => (a[0][3] - b[0][3]) || b[1] - a[1] || a[0][0] - b[0][0]);
  if (!maps.length) { if (!r.drops.size) continue; nowhere++; }
  const here = maps.map((m) => m[0][0]);
  const uses = r.uses.map((u) => { const s = u.at(-1); if (!(s instanceof Set)) return u; const l = here.filter((id) => s.has(id)); return l.length === here.length ? u.slice(0, -1) : [...u.slice(0, -1), l]; });
  const ids4 = [...new Set(MON.data.filter((m) => m.name === r.n && (m.positions.length || m.drops.length)).map((m) => m.baseId))].length, only = {};
  if (ids4 > 1) for (const [i, s] of r.drops) { const l = here.filter((id) => s.has(id)); if (l.length < here.length) only[i] = l; }     // 同名有好幾種，會掉的只是其中一種
  data.push([r.n, r.rank, maps.map((m) => m[0]), [...r.drops.keys()], uses, ...(Object.keys(only).length ? [only] : [])]);
}
data.sort((a, b) => (a[2][0]?.[0] ?? 9999) - (b[2][0]?.[0] ?? 9999) || (a[2][0]?.[1] || 0) - (b[2][0]?.[1] || 0) || (a[0] < b[0] ? -1 : 1));

// ── 掉落物的名稱與圖示 ───────────────────────────────
const items = {}, full = new Map(J("items.json").data.map((x) => [x.id, x]));
for (const r of data) r[3] = r[3].filter((i) => { const x = full.get(i); if (!x?.name) return false; items[i] ??= [x.name, parseInt(String(x.icon).split("/").pop(), 10) || 0]; return true; });

// ── 檢查 ───────────────────────────────────────────
const pts = [...shards.values()].flatMap((s) => Object.values(s)).reduce((n, p) => n + p.reduce((a, l) => a + l.length / 2, 0), 0);
const used = [...new Set(data.flatMap((r) => r[2].map((m) => m[0])))], order = PLACES.order.filter((id) => used.includes(id));
console.log(`${data.length} 種怪、${order.length} 張圖、${pts} 個點；掉落 ${Object.keys(items).length} 種；沒有怪物座標、改用官方地點 ${byPlace} 處；只知道會掉什麼 ${nowhere} 種`);
if (data.length < 2000 || order.length < 40 || pts < 20000) die("數量少太多，monsters.json 可能壞了");
const bad = data.filter((r) => r[2].some((m) => m[4] && (m[4] < 1 || m[5] < 1 || m[4] > 43 || m[5] > 43))); if (bad.length) die("座標超出地圖：" + bad.slice(0, 5).map((r) => r[0]));
const head = { schema: "bestiary", patch: MON.patch, updated: new Date().toISOString().slice(0, 10), source: "monsters、hunting-log、relic-note、hunts、blue-magic、places" };
const maps = order.map((id) => { const [name, , type, scale, key, local] = PLACES.info[id], m = mapById.get(id); if (!local) die(name + "沒有站內底圖"); return [id, name, scale, key.replace("/", "_"), type === 1 ? m.patch : "", PLACES.maps[id].filter((p) => p[1] === 1).map((p) => [p[0], p[2], p[3]])]; });
const index = { ...head, count: data.length, maps, items, data };
const size = (s) => `${(s.length / 1024).toFixed(0)}KB（gzip ${(gzipSync(s).length / 1024).toFixed(0)}KB）`;
console.log(`_index.json ${size(JSON.stringify(index))}；分片最大 ${size([...shards.values()].map((s) => JSON.stringify(s)).sort((a, b) => b.length - a.length)[0])}`);
if (apply) {
  mkdirSync(OUT, { recursive: true });
  for (const f of existsSync(OUT) ? readdirSync(OUT) : []) if (/^\d+\.json$/.test(f) && !shards.has(parseInt(f, 10))) unlinkSync(join(OUT, f));
  for (const [id, s] of shards) writeFileSync(join(OUT, id + ".json"), JSON.stringify(s));
  writeFileSync(join(OUT, "_index.json"), JSON.stringify(index)); console.log("✓ 已寫入 data/bestiary/");
} else console.log("（dry-run；加 --apply 才寫入）");
