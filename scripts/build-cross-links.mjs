// build-cross-links.mjs — 頁跟頁之間的連結：這張地圖／這件物品／這個任務，站上還有哪幾頁查得到
//
// 產出三份小對照表，給共用元件 assets/js/cross-links.js：
//   data/links-map.json    mapId → 哪幾頁有這張圖（地圖待辦、小地名、狩獵目標、FATE、商店、天氣、怪物、新月島找寶）
//   data/links-item.json   物品 id → 哪幾頁有這件（同外觀、裝備比較、誰在穿、傢俱、箱子、料理、神典石、採集點加成、配裝計算、幻化圖鑑的配裝、新月島兌換、武器照片、房屋照片、哪些怪會掉）
//   data/links-quest.json  任務 id → 藍色任務清單有沒有、支線故事清單有沒有、哪個職業的任務、開了哪個系統
// 只收「點過去那一頁真的查得到」的：每一項都從那一頁自己讀的資料算，不另外維護名單。
//
//   node scripts/build-cross-links.mjs            # dry-run
//   node scripts/build-cross-links.mjs --apply    # 寫入
// 不連網。上面任何一頁的資料重建後都要重跑（validate-cross-links.mjs 會抓到漏跑）。

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { buildZones } from "../tools/zone/zone-data.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const J = (f) => JSON.parse(readFileSync(join(ROOT, "data", f), "utf8")), T = (f) => readFileSync(join(ROOT, f), "utf8");
const die = (m) => { throw new Error(m); };
const meta = J("_meta.json"), today = new Date().toISOString().slice(0, 10);

/* 位元順序＝畫面上的順序，與 assets/js/cross-links.js 的 MAP／ITEM 一致（validate-cross-links.mjs 會比） */
export const MAP_BITS = ["zone", "places", "hunts", "fates", "shops", "weather", "mobs", "moon"];
export const ITEM_BITS = ["look", "gear", "worn", "furn", "box", "from", "food", "med", "tome1", "tome2", "tome3", "bonus", "calc", "glam", "photo", "house", "mobs", "moon", "space"];

const pnum = (v) => { const m = /^(\d+)\.(\d+)/.exec(String(v ?? "")); return m ? +(m[1] + "." + (m[2] + "0").slice(0, 2)) : null; };
const released = (p) => { const v = pnum(p), g = pnum(meta.gamePatch); return v == null || g == null || v <= g; };

/** 從各頁的資料算出三份對照表（回歸拿它跟檔案比，抓漏跑） */
export function buildLinks() {
// ── 地圖 ────────────────────────────────────────────
const maps = new Map();
const addMap = (id, k) => maps.set(+id, (maps.get(+id) || 0) | (1 << MAP_BITS.indexOf(k)));
const gi = J("items-gathering.json");
for (const { map } of buildZones({
  maps: J("maps.json").data, aether: J("aether-currents.json").zones, explog: J("exploration-log.json").data, hunting: J("hunting-log.json").data,
  triad: J("triple-triad.json").data, nodes: J("gathering.json").data, gatherItems: gi.data || gi, fishes: J("fishes.json").data, spots: J("fishing-spots.json").data, released,
}).zones) addMap(map.id, "zone");
for (const id of J("places.json").order) addMap(id, "places");
for (const z of J("hunts.json").data) addMap(z.m, "hunts");
for (const r of J("fates.json").data) addMap(r[5], "fates");
for (const m of J("npc-shops/_index.json").maps) addMap(m.mapId, "shops");
const wx = T("tools/weather/index.html"), at = wx.indexOf("const GROUPS = {");
const wxIds = [...wx.slice(at, wx.indexOf("\n};", at)).matchAll(/\{\s*mapId:\s*(\d+),/g)].map((m) => +m[1]);
if (at < 0 || wxIds.length < 60) die(`天氣頁的 GROUPS 只解析出 ${wxIds.length} 張圖，寫法可能變了`);
for (const id of wxIds) addMap(id, "weather");
const mobs = J("bestiary/_index.json"); for (const m of mobs.maps) addMap(m[0], "mobs");

const moon = J("crescent.json"); addMap(moon.map[0], "moon"); for (const m in moon.bunny) addMap(+m, "moon");

// ── 物品 ────────────────────────────────────────────
const items = new Map();
const addItem = (id, k) => items.set(+id, (items.get(+id) || 0) | (1 << ITEM_BITS.indexOf(k)));
const win = {}; new Function("window", T("tools/look-alikes/look-data.js"))(win);
const { byId } = win.LookData.unpack(J("look-alikes.json"));
const stats = J("gear-stats.json"); let gid = 0; const hasStats = new Set(stats.id.map((d) => (gid += d)));
const outfits = J("npc-outfits.json"), wornLook = new Set(), wornShape = new Set();
for (const m of outfits.models) if (m[2]) { const x = byId[m[2]]; if (x) (m[1] ? wornShape.add(x.shape) : wornLook.add(x.look)); }
for (const x of Object.values(byId)) {
  if (x.shape.n > 1) addItem(x.id, "look");                 // 只有自己一件的，點過去沒有東西可看
  if (hasStats.has(x.id)) addItem(x.id, "gear");
  if (wornLook.has(x.look) || wornShape.has(x.shape)) addItem(x.id, "worn");
}
const furn = J("furniture.json"); for (const x of [...furn.data, ...furn.fish]) addItem(x[0], "furn");
for (const [id, , inside] of J("containers.json").boxes) { addItem(id, "box"); for (const i of inside) addItem(i, "from"); }
for (const f of J("foods.json").data) addItem(f.id, f.k === "med" ? "med" : "food");
for (const [, t, , gives] of J("tome-plan.json").goods) for (const [i] of gives) addItem(i, "tome" + (t + 1));
for (const i of Object.keys(J("gathering-bonus.json").items)) addItem(i, "bonus");
for (const g of J("gear-calc.json").gear) addItem(g[0], "calc");
// 幻化圖鑑：精選＋社群配裝穿到的裝備。社群那份是緊湊編碼，每件的第一格就是道具 id（tools/glamour/scripts/mira_codec.py）
const glam = (f, v) => new Function(T("tools/glamour/" + f) + ";return " + v)();
const known = new Set(J("items.json").data.map((x) => x.id)), worn = new Set();
for (const o of glam("curated_outfits.js", "_CURATED_RAW")) for (const p of o.pieces || []) worn.add(+p.iid);
for (const o of glam("mirapri_outfits.js", "_MIRAPRI_RAW").o) for (const p of o.q || []) if (Array.isArray(p)) worn.add(+p[0]);
if (worn.size < 5000) die(`幻化圖鑑只讀到 ${worn.size} 種裝備，資料格式可能變了`);
for (const id of worn) if (known.has(id)) addItem(id, "glam");     // 投稿裡有台服還沒開放的，站上其他頁都查不到
{ let pid = 0; for (const d of J("weapon-photos.json").id) for (const x of byId[(pid += d)].look) addItem(x.id, "photo"); }     // 一種外觀一張照片，同外觀的每一件都連得到
{ const h = J("house-photos.json"); let id = 0; for (const d of h.id) addItem((id += d), "house"); for (const g of h.twins) for (const i of g) addItem(i, "house"); }     // 擺出來一模一樣的共用一張
for (const r of mobs.data) for (const i of r[3]) addItem(i, "mobs");
for (const i of [...moon.sets.flatMap((s) => s[3].flat()), ...moon.goods.map((g) => g[2])]) addItem(i, "moon");
for (const [, , tools] of J("cosmic-tools.json").jobs) for (const i of tools) addItem(i, "space");

// ── 任務 ────────────────────────────────────────────
const quests = {}; const q = (id) => (quests[id] ??= {});
for (const x of J("blue-quests.json").data) q(x.id).b = 1;
const jq = J("job-quests.json"), jobs = new Set(jq.jobs.map((j) => j.a));
for (const l of jq.lines) { const j = l.j.find((a) => jobs.has(a)); if (j) for (const x of l.q) q(x.id).j ??= j; }
const su = J("system-unlocks.json");
for (const s of J("side-stories.json").data) for (const e of s.e) for (const id of [].concat(e.i)) q(id).s = 1;
for (const s of su.data) for (const x of s.quests) q(x.id).u ??= "sys:" + s.key;
for (const j of su.jobs) if (j.quest?.id) q(j.quest.id).u ??= "job:" + j.abbr;

return { maps, items, quests };
}

// ── 寫出 ────────────────────────────────────────────
export const enc = (m) => { let p = 0; const d = []; for (const id of [...m.keys()].sort((a, b) => a - b)) { d.push(id - p, m.get(id)); p = id; } return d; };
if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
const { maps, items, quests } = buildLinks();
const head = (source) => ({ schema: 1, updated: today, source });
const out = {
  "links-map.json": { ...head("各地圖頁自己讀的資料（地圖待辦、小地名、狩獵目標、FATE、NPC 商店目錄、天氣、怪物查詢、新月島）"), bits: MAP_BITS, count: maps.size, d: enc(maps) },
  "links-item.json": { ...head("各物品頁自己讀的資料（同外觀、裝備查詢、NPC 服裝、傢俱、箱子、料理、神典石、採集點加成、配裝計算、幻化圖鑑、新月島、宇宙工具、武器圖鑑、房屋實景圖鑑、怪物查詢）"), bits: ITEM_BITS, count: items.size, d: enc(items) },
  "links-quest.json": { ...head("blue-quests、side-stories、job-quests、system-unlocks"), count: Object.keys(quests).length, data: quests },
};
const tally = (bits, m) => bits.map((b, i) => `${b} ${[...m.values()].filter((v) => v & (1 << i)).length}`).join("、");
console.log(`地圖 ${maps.size}：${tally(MAP_BITS, maps)}`);
console.log(`物品 ${items.size}：${tally(ITEM_BITS, items)}`);
const qv = Object.values(quests); console.log(`任務 ${qv.length}：藍色 ${qv.filter((x) => x.b).length}、支線故事 ${qv.filter((x) => x.s).length}、職業 ${qv.filter((x) => x.j).length}、系統／職業解鎖 ${qv.filter((x) => x.u).length}`);
for (const k of MAP_BITS) if (![...maps.values()].some((v) => v & (1 << MAP_BITS.indexOf(k)))) die(`地圖的「${k}」一筆都沒有`);
for (const k of ITEM_BITS) if (![...items.values()].some((v) => v & (1 << ITEM_BITS.indexOf(k)))) die(`物品的「${k}」一筆都沒有`);
for (const [f, j] of Object.entries(out)) {
  const s = JSON.stringify(j); console.log(`${f}：${(s.length / 1024).toFixed(1)}KB（gzip ${(gzipSync(s).length / 1024).toFixed(1)}KB）`);
  if (process.argv.includes("--apply")) writeFileSync(join(ROOT, "data", f), s);
}
console.log(process.argv.includes("--apply") ? "已寫入。接著：node scripts/sync-meta.mjs --apply" : "dry-run，加 --apply 才寫入。");
}
