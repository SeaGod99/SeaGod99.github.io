// mob-positions.mjs — Teamcraft 怪物座標的兩個洞：混進來的假座標（拿掉）、整張沒有的三張圖（從 Garland Tools 補）
//
// ── cleanPositions()：拿掉不是怪物出沒地的點 ──
// ① **等級 0 的座標全是假的**。那是玩家的回報程式在怪還沒載完時就記下的：等級 0、血量是亂數、位置停在世界座標 X＝0
//    （地圖正中央那條直線）。2026-12-29 逐筆算過，1,347 筆等級 0 的點沒有一筆例外。
//    不拿掉的話，副本裡的歐米茄、納由多會變成「站在克扎瑪烏卡濕地正中央」。
// ② **玩家自己召喚的**：寶石獸、后型自走人偶、英雄的掠影、禮儀之鈴、地星…，客戶端 Pet 表裡的名字，加上不在表裡的五種。
//
// ── addGarlandMobs()：補上整張沒有的三張圖（黑衣森林中央林區、黑衣森林東部林區、拉諾西亞外地）──
// Teamcraft monsters.json 沒有這三張圖的任何一點（2026-12-29 確認上游就是沒有，不是接漏）。Garland Tools 有：
//   清單 /db/doc/browse/en/2/mob.json   [{ i, n, l:"15 - 20", z:地圖的 PlaceName id }]，i % 1e10＝BNpcName row id
//   單隻 /db/doc/mob/en/2/<i>.json      { coords:[x,y,z], lvl, zoneid, quest?:1 }
// 有 coords 的才收——只在任務裡出現的那些沒有座標。每隻只有一個點，不是整片出沒範圍。
// 準不準：拿 Teamcraft 有座標的地圖抽 15 隻比，14 隻離最近的點不到 0.8 格，地圖全部相同（2026-12-29）。
//
// 只補「完全沒有平常座標」的地圖，上游哪天補齊了就自動不再用這份。

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadTcSheet } from "./tc-datamining.mjs";

const CACHE = join(dirname(fileURLToPath(import.meta.url)), "../../out_data/cache/garland-mobs.json");
const SITE = "https://www.garlandtools.org/db/doc", ZONES = { 54: 4, 55: 5, 350: 30 };      // PlaceName id → mapId

/** 玩家召喚出來、但客戶端 Pet 表沒有的（英文名，全小寫）：白魔的禮儀之鈴、占星的地星、召喚的三隻寶石蠻神 */
const SUMMONED = new Set(["liturgic bell", "earthly star", "ruby ifrit", "topaz titan", "emerald garuda"]);

/** 就地清掉假座標（要在 applyMonsterNames() 填好台服名之後呼叫）。回傳 { zero, pet }＝各拿掉幾個點 */
export async function cleanPositions(data, { offline = false } = {}) {
  const pet = new Set((await loadTcSheet("Pet", { offline })).map((r) => r.Name).filter(Boolean));
  if (pet.size < 20) throw new Error(`客戶端 Pet 表只讀到 ${pet.size} 個名字，欄位可能變了`);
  let zero = 0, own = 0;
  for (const m of data) {
    if (pet.has(m.name) || SUMMONED.has(String(m.nameEn || "").toLowerCase())) { own += m.positions.length; m.positions = []; continue; }
    const keep = m.positions.filter((p) => p.level || p.src); zero += m.positions.length - keep.length; m.positions = keep;
  }
  return { zero, pet: own };
}

async function fetchMobs() {
  const get = async (u) => { const r = await fetch(SITE + u, { headers: { "User-Agent": "Mozilla/5.0" } }); if (!r.ok) throw new Error(`Garland ${u} HTTP ${r.status}`); return r.json(); };
  const todo = (await get("/browse/en/2/mob.json")).browse.filter((m) => ZONES[m.z]), out = [];
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (todo.length) { const { mob: d } = await get(`/mob/en/2/${todo.shift().i}.json`); if (d.coords) out.push({ id: d.id % 1e10, mapId: ZONES[d.zoneid], x: d.coords[0], y: d.coords[1], lvl: d.lvl }); }
  }));
  out.sort((a, b) => a.mapId - b.mapId || a.id - b.id || a.x - b.x);
  mkdirSync(dirname(CACHE), { recursive: true }); writeFileSync(CACHE, JSON.stringify(out));
  return out;
}

/** 就地補進 data（monsters.json 的 data[]），回傳補了幾隻；已經有的不重複加 */
export async function addGarlandMobs(data, { offline = false } = {}) {
  const mobs = offline || existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, "utf8")) : await fetchMobs();
  if (mobs.length < 60) throw new Error(`Garland 只給了 ${mobs.length} 隻有座標的怪，格式可能變了`);
  const by = new Map(data.map((m) => [m.baseId, m])), covered = new Set(data.flatMap((m) => m.positions.filter((p) => !p.fate && p.src !== "garland").map((p) => p.mapId)));
  let n = 0;
  const r1 = (v) => Math.round(v * 10) / 10;                        // 站上其他座標都是小數一位
  for (const g of mobs.map((g) => ({ ...g, x: r1(g.x), y: r1(g.y) }))) {
    const m = by.get(g.id), [lo, hi] = g.lvl.split(" - ").map((v) => parseInt(v, 10) || null);
    if (!m || covered.has(g.mapId) || m.positions.some((p) => p.src === "garland" && p.mapId === g.mapId && p.x === g.x && p.y === g.y)) continue;
    m.positions.push({ mapId: g.mapId, mapName: null, level: lo, ...(hi && hi !== lo ? { levelMax: hi } : {}), hp: null, x: g.x, y: g.y, z: null, src: "garland" });
    m.id ??= m.baseId; n++;
  }
  return n;
}
