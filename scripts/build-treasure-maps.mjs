// 產生 data/treasure-maps.json（藏寶圖挖寶地點）
//
// 執行（repo 根目錄）：
//   node scripts/build-treasure-maps.mjs            # dry-run，印各等級與和現有檔的差異
//   node scripts/build-treasure-maps.mjs --apply    # 寫入
//   node scripts/build-treasure-maps.mjs --offline  # 只用快取
//
// 來源（2026-12-26 起全部是台服客戶端；先前抓 Teamcraft treasures.json，只跑過一次，7.3 的 G18 因此漏了）：
//   TreasureHuntRank  一種寶圖一列：道具、人數、開出來有沒有傳送魔紋（InstanceMap 不是 0）
//   TreasureSpot      「列.第幾點」→ Location（Level 的列）
//   Level             地圖與世界座標 → 照 Map 的比例換成遊戲內座標
//   換來源時 18 種 717 個地點逐點對得上（差最多 0.06，是四捨五入）。
// 繁中名稱／圖示：data/items.json；地圖名稱／資料片：data/maps.json。
//
// ⚠ locations 的順序不能改：data/treasure-fragments.json 用「第幾個」對碎圖。
//    現有檔裡的寶圖只要逐點對得上（差 0.11 以內）就原樣沿用；有碎圖的對不上就中止。
// 陳舊的地圖 S# 與某些 G# 的地點完全相同（S 圖必定出現傳送魔紋），收成那一種的 aliases。

import { readFile, writeFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadTcSheet } from "./lib/tc-datamining.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const OUT = join(ROOT, "data", "treasure-maps.json");

const APPLY = process.argv.includes("--apply"), OFFLINE = process.argv.includes("--offline");

// 資料片名：台服官方（data/official-terms.json＝台服客戶端 ExVersion；站主 2026-10-10 拍板改官方，
// 舊寫法「原初之地…」只留作別名）。不要在這裡另寫一份對照表——那是 10-10 前四份表各自漂掉的原因。
const EXPANSION_BY_MAJOR = Object.fromEntries(
  JSON.parse(readFileSync(join(ROOT, "data", "official-terms.json"), "utf8")).expansions.map((e) => [e.major, e.name]));

// 名稱 → 等級：陳舊的地圖G8 / 陳舊的地圖S1
const GRADE_RE = /^陳舊的地圖([GS])(\d+)$/;

// 名稱裡沒有等級的寶圖：給一個短稱放在選單上，排在同資料片的最後。
// 19770 深層傳送魔紋的地圖俗稱「綠圖」
const SPECIAL_MAPS = new Map([
  [7884, { grade: "神秘地圖", series: "X", gradeNum: 96 }],
  [8156, { grade: "隱藏地圖", series: "X", gradeNum: 97 }],
  [9900, { grade: "索恩朝地圖", series: "X", gradeNum: 98 }],
  [19770, { grade: "綠圖", series: "X", gradeNum: 99 }],
]);

/** 台服客戶端 → [{ item, map, coords, partySize, portal }] */
async function loadTreasures() {
  const load = (n, need) => loadTcSheet(n, { offline: OFFLINE, keepUnnamed: true, require: need });
  const [spots, ranks, levels, maps] = await Promise.all([
    load("TreasureSpot", ["Location"]), load("TreasureHuntRank", ["ItemName", "MaxPartySize", "InstanceMap"]), load("Level", ["X", "Z", "Map"]), load("Map", ["SizeFactor", "Offset{X}", "Offset{Y}"]),
  ]);
  const level = new Map(levels.map((r) => [r.id, r])), map = new Map(maps.map((r) => [r.id, r])), rank = new Map(ranks.map((r) => [r.id, r])), out = [];
  for (const s of spots) {
    const r = rank.get(Math.floor(s.id)), l = level.get(+s.Location), m = l && map.get(+l.Map);
    if (!r || !+r.ItemName || !m) continue;
    const k = +m.SizeFactor / 100, at = (v, o) => (41 / k) * (((+v + +o) * k + 1024) / 2048) + 1;
    out.push({ item: +r.ItemName, map: m.id, coords: { x: at(l.X, m["Offset{X}"]), y: at(l.Z, m["Offset{Y}"]) }, partySize: +r.MaxPartySize || 1, portal: +r.InstanceMap > 0 });
  }
  return out;
}

const majorOf = (patch) => Number(String(patch || "").split(".")[0]) || 0;

async function main() {
  const treasures = await loadTreasures();
  console.log(`  原始挖寶座標 ${treasures.length} 筆`);

  const itemsDb = JSON.parse(await readFile(join(ROOT, "data", "items.json"), "utf8"));
  const mapsDb = JSON.parse(await readFile(join(ROOT, "data", "maps.json"), "utf8"));
  const itemById = new Map(itemsDb.data.map((i) => [i.id, i]));
  const mapById = new Map(mapsDb.data.map((m) => [m.id, m]));

  // 依道具 id 分組
  const byItem = new Map();
  for (const t of treasures) {
    const item = t.item ?? t.itemId;
    if (item == null) continue;
    if (!byItem.has(item)) byItem.set(item, []);
    byItem.get(item).push(t);
  }

  const data = [];
  const skipped = [];
  for (const [itemId, locs] of byItem) {
    const item = itemById.get(itemId);
    const m = item && GRADE_RE.exec(item.name || "");
    const special = item && SPECIAL_MAPS.get(itemId);
    if (!m && !special) { skipped.push(itemId); continue; } // 非等級圖（或台服無譯名）

    const series = m ? m[1] : special.series;             // G / S / X（特殊圖）
    const gradeNum = m ? Number(m[2]) : special.gradeNum; // 1..17；特殊圖排最後
    const grade = m ? series + gradeNum : special.grade;

    // 去重（同地圖同座標）＋反查地圖名
    const seen = new Set();
    const locations = [];
    const patchTally = new Map();
    for (const l of locs) {
      const mapId = l.map;
      const map = mapById.get(mapId);
      if (!map) continue; // 無 maps.json 對應 → 無法定位，略過
      const x = Number((l.coords?.x ?? 0).toFixed(1));
      const y = Number((l.coords?.y ?? 0).toFixed(1));
      const key = `${mapId}:${x}:${y}`;
      if (seen.has(key)) continue;
      seen.add(key);
      locations.push({ mapId, x, y, partySize: l.partySize ?? 1 });
      const mj = majorOf(map.patch);
      if (mj) patchTally.set(mj, (patchTally.get(mj) || 0) + 1);
    }
    if (!locations.length) continue;

    // 資料片＝該等級挖寶區域中最常見的主版本
    const major = [...patchTally.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
    locations.sort((a, b) => a.mapId - b.mapId || a.x - b.x || a.y - b.y);

    data.push({
      id: itemId,
      grade,
      series,
      gradeNum,
      name: item.name,
      icon: item.icon || null,
      expansion: EXPANSION_BY_MAJOR[major] || null,
      major,
      ...(locs.some((l) => l.portal) ? { portal: 1 } : {}),   // 開寶箱後可能出現傳送魔紋（組隊寶物庫）
      locations,
    });
  }

  // S 系列（陳舊的地圖S#）與某些 G 系列挖寶座標完全相同，是台服的同內容別名圖。
  // 合併：把座標相同的 S 圖收成 G 圖的 aliases，避免介面出現重複等級。
  const sig = (g) => g.locations.map((l) => `${l.mapId}:${l.x}:${l.y}`).sort().join("|");
  const gEntries = data.filter((g) => g.series === "G");
  const sEntries = data.filter((g) => g.series === "S");
  const gBySig = new Map(gEntries.map((g) => [sig(g), g]));
  const leftoverS = [];
  for (const s of sEntries) {
    const match = gBySig.get(sig(s));
    if (match) {
      (match.aliases ||= []).push({ grade: s.grade, id: s.id, name: s.name });
    } else {
      leftoverS.push(s); // 無對應 G 圖 → 保留為獨立等級
    }
  }

  // 排序：G 系列在前、未合併的 S 系列次之、特殊圖（X）最後，各依等級升序
  const xEntries = data.filter((g) => g.series === "X");
  const merged = [...gEntries, ...leftoverS, ...xEntries];
  const seriesRank = { G: 0, S: 1, X: 2 };
  merged.sort((a, b) =>
    (seriesRank[a.series] ?? 9) - (seriesRank[b.series] ?? 9) || a.gradeNum - b.gradeNum
  );
  data.length = 0;
  data.push(...merged);

  const out = {
    schema: "treasure-maps",
    patch: JSON.parse(await readFile(join(ROOT, "data", "_meta.json"), "utf8")).gamePatch,
    updated: new Date().toISOString().slice(0, 10),
    source: "台服客戶端 TreasureHuntRank／TreasureSpot／Level／Map",
    count: data.length,
    data,
  };
  // 碎圖是用「第幾個地點」對的：地點對得上就原樣沿用，對不上而且有碎圖就中止
  const samePlaces = (a, b) => {
    const left = [...b];
    return a.length === b.length && a.every((p) => {
      const i = left.findIndex((q) => q.mapId === p.mapId && Math.abs(q.x - p.x) < 0.11 && Math.abs(q.y - p.y) < 0.11);
      return i >= 0 && left.splice(i, 1);
    });
  };
  const frags = JSON.parse(await readFile(join(ROOT, "data", "treasure-fragments.json"), "utf8")).data;
  const old = existsSync(OUT) ? JSON.parse(await readFile(OUT, "utf8")).data : [];
  for (const g of old) {
    const now = data.find((x) => x.id === g.id), same = now && samePlaces(g.locations, now.locations);
    if (same) now.locations = g.locations;
    if (!same && frags[g.id]) throw new Error(`${g.name} 的地點和現有檔不同，碎圖會對錯：先重新對照 treasure-fragments.json`);
    if (!same) console.log(`  ⚠ ${g.name} 的地點有變`);
  }
  const fresh = data.filter((g) => !old.some((x) => x.id === g.id));
  if (fresh.length) console.log(`  新增：${fresh.map((g) => g.name).join("、")}`);
  if (APPLY) await writeFile(OUT, JSON.stringify(out, null, 0));

  const totalLoc = data.reduce((a, d) => a + d.locations.length, 0);
  console.log(APPLY ? `\n✓ 已寫入 ${OUT}` : "\n（dry-run，未寫入；加 --apply 才寫）");
  console.log(`  藏寶圖等級 ${data.length} 種、挖寶座標 ${totalLoc} 個`);
  console.log("  各等級：", data.map((d) =>
    `${d.grade}${d.aliases ? "＝" + d.aliases.map((a) => a.grade).join("＝") : ""}(${d.locations.length})`
  ).join(" "));
  if (skipped.length) console.log(`  略過非等級圖 ${skipped.length} 種（item id）：${skipped.join(", ")}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
