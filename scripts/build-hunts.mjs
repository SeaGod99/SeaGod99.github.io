// build-hunts.mjs — 產生 data/hunts.json（狩獵目標：精英的出現點 ＋ 通緝令的目標組合）
//
// ── 資料來源 ────────────────────────────────────────────────────────
//   精英的階級與所在地圖   遊戲的 NotoriousMonster／NotoriousMonsterTerritory／TerritoryType（lib/hunt-marks.mjs）
//   精英的出現點           HuntHelper（imaginary-png，MIT 授權）的 SpawnPointData.json：
//                          每張圖的出現點，各自標明 S／A／B 會不會出現在那裡。**遊戲資料表裡沒有這個**（在地圖的 LGB 裡）
//   通緝令                 XIVAPI v2 MobHuntOrderType（哪一種通緝令）→ MobHuntOrder（一張＝一列、底下的子列＝各個目標）
//                          → MobHuntTarget（怪、地圖、地點、要不要打 FATE）
//   一般目標的座標         data/monsters.json（挑點規則在 lib/mob-spot.mjs；只給目標指定的那張圖上的）
//   FATE 座標              Teamcraft fates.json
//   名稱                   一律台服客戶端優先（lib/client-names.mjs）；查不到台服名就中止，不寫英文
//
// ── 出現點不是官方資料，所以要驗 ─────────────────────────────────────
//   Teamcraft monsters.json 有玩家實際回報的精英位置，跟 HuntHelper 各自獨立收集。
//   每次建置都拿它來比：離最近的出現點，中位數要在 0.6 格以內（2026-12-26 實測 0.25～0.35；隨機一點是 4.2），
//   而且「站在某個出現點上、那一點卻標明這個階級不會出現」要是 0 筆。不符就中止。
//
// 執行（repo 根目錄）：
//   node scripts/build-hunts.mjs            # dry-run
//   node scripts/build-hunts.mjs --apply    # 寫入（之後接 sync-meta.mjs --apply、build-site-index.mjs --apply）
//   node scripts/build-hunts.mjs --offline  # 只用快取

import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { decode } from "@msgpack/msgpack";
import { xiv } from "./lib/xivapi.mjs";
import { loadTwLocales, twName } from "./lib/tw-locales.mjs";
import { preferClient, logStats } from "./lib/client-names.mjs";
import { isTw } from "./lib/tw-text.mjs";
import { mobSpot } from "./lib/mob-spot.mjs";
import { loadHuntMarks } from "./lib/hunt-marks.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data"), CACHE = join(ROOT, "out_data", "cache");
const apply = process.argv.includes("--apply"), offline = process.argv.includes("--offline");
const SPAWNS = "https://raw.githubusercontent.com/imaginary-png/HuntHelper/main/HuntHelper/Data/SpawnPointData.json";
const TC_FATES = "https://raw.githubusercontent.com/ffxiv-teamcraft/ffxiv-teamcraft/staging/libs/data/src/lib/json/fates.json";
const BIT = { S: 4, A: 2, B: 1 };                 // 出現點的階級旗標（前端 tools/hunts/hunts.js 的 BIT 要一致）

const die = (m) => { console.error("\n✗ 中止：" + m); process.exit(1); };
const json = async (f) => JSON.parse((await readFile(f, "utf8")).replace(/^\uFEFF/, ""));

async function cachedJson(url, name) {
  const cache = join(CACHE, name);
  if (!offline) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error("HTTP " + r.status);
      const t = (await r.text()).replace(/^\uFEFF/, "");
      const v = JSON.parse(t);
      await writeFile(cache, JSON.stringify(v));
      return v;
    } catch (e) { console.log(`  ⚠ ${name} 抓不到（${e.message}），改用快取`); }
  }
  return json(cache);
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** 出現點編號：讓號碼相鄰的點在地圖上也相鄰（最近鄰居起頭 ＋ 2-opt）。只是編號好讀，不是推薦路線。 */
export function numberPoints(pts) {
  const n = pts.length;
  const len = (p) => p.slice(1).reduce((s, q, i) => s + dist(p[i], q), 0);
  let best = null;
  for (let s = 0; s < n; s++) {
    const left = pts.map((_, i) => i), path = [left.splice(s, 1)[0]];
    while (left.length) {
      const c = pts[path[path.length - 1]];
      let k = 0;
      for (let i = 1; i < left.length; i++) if (dist(pts[left[i]], c) < dist(pts[left[k]], c)) k = i;
      path.push(left.splice(k, 1)[0]);
    }
    let p = path.map((i) => pts[i]);
    for (let moved = true; moved;) {
      moved = false;
      for (let i = 0; i < n - 1; i++) for (let j = i + 1; j < n; j++) {
        const a = i ? dist(p[i - 1], p[i]) : 0, b = j < n - 1 ? dist(p[j], p[j + 1]) : 0;
        const c = i ? dist(p[i - 1], p[j]) : 0, d = j < n - 1 ? dist(p[i], p[j + 1]) : 0;
        if (c + d < a + b - 1e-9) { p = [...p.slice(0, i), ...p.slice(i, j + 1).reverse(), ...p.slice(j + 1)]; moved = true; }
      }
    }
    if (!best || len(p) < len(best) - 1e-9) best = p;
  }
  // 頭尾哪邊當 1 號：靠北的那一端
  return best[0][1] <= best[n - 1][1] ? best : best.reverse();
}

async function main() {
  const opt = (f, label) => ({ cache: "out_data/cache/" + f, offline, label });
  const { zones: hz, rankOf } = await loadHuntMarks({ offline });
  const spawns = new Map((await cachedJson(SPAWNS, "hunthelper-spawns.json")).map((s) => [s.MapID, s]));
  const tcFates = await cachedJson(TC_FATES, "tc-fates.json");
  const types = await xiv.sheet("MobHuntOrderType", "Type,EventItem@as(raw),OrderStart@as(raw),OrderAmount", opt("hunt-order-type.json"));
  const orders = await xiv.sheet("MobHuntOrder", "NeededKills,Target@as(raw)", opt("hunt-order.json"));
  const targets = new Map((await xiv.sheet("MobHuntTarget", "Name@as(raw),PlaceName@as(raw),Map@as(raw),FATE@as(raw)", opt("hunt-target.json"))).map((r) => [r.id, r.f]));

  const tw = await loadTwLocales();
  const N = {
    地名: await preferClient(decode(await readFile(join(ROOT, "out_data", "places.msgpack"))).twPlaces, "place", { offline }),
    怪物: await preferClient(tw.mobs, "mob", { offline }),
    FATE: await preferClient(tw.fates, "fate", { offline }),
    道具: await preferClient(tw.eventItems, "eventItem", { offline }),
  };
  for (const [k, t] of Object.entries(N)) logStats(k, t);
  const name = (kind, id) => { const s = twName(N[kind], id); if (!isTw(s)) die(`${kind} ${id} 沒有台服名（讀到「${s}」）`); return s; };

  const maps = new Map((await json(join(DATA, "maps.json"))).data.map((m) => [m.id, m]));
  const monsters = new Map((await json(join(DATA, "monsters.json"))).data.map((m) => [m.baseId, m]));

  // ── 精英 ──
  const zones = [];
  const near = { S: [], A: [], B: [] };
  let flagBad = 0;
  for (const z of hz) {
    const map = maps.get(z.mapId), sp = spawns.get(z.territory);
    if (!map || !isTw(map.name)) die(`地圖 ${z.mapId} 不在 maps.json 或沒有台服名`);
    if (!sp || !sp.Positions.length) die(`${map.name} 沒有出現點`);
    if (sp.MapName.toLowerCase() !== String(map.nameEn).toLowerCase()) die(`出現點對錯圖：territory ${z.territory} 是 ${map.nameEn}，HuntHelper 寫 ${sp.MapName}`);
    // 來源有 3 處同一點寫了兩次（西拉諾西亞、東薩納蘭、黑衣森林中央林區），合併；階級取聯集
    const uniq = new Map();
    for (const p of sp.Positions) {
      const k = p.X + "," + p.Y, f = (p.S ? BIT.S : 0) | (p.A ? BIT.A : 0) | (p.B ? BIT.B : 0);
      uniq.set(k, [p.X, p.Y, f | (uniq.get(k)?.[2] || 0)]);
    }
    const pts = numberPoints([...uniq.values()]);
    for (const p of pts) if (!p[2] || p[0] < 1 || p[1] < 1 || p[0] > 42 || p[1] > 42) die(`${map.name} 有不合理的出現點 ${JSON.stringify(p)}`);
    const marks = z.marks.map((m) => ({ ...m, name: name("怪物", m.nameId) }));
    for (const r of ["S", "A", "B"]) {
      if (!marks.some((m) => m.rank === r)) die(`${map.name} 沒有 ${r} 級`);
      if (!pts.some((p) => p[2] & BIT[r])) die(`${map.name} 沒有 ${r} 級的出現點`);
    }
    for (const m of marks) for (const p of (monsters.get(m.nameId)?.positions || [])) {
      if (p.mapId !== z.mapId) continue;
      const q = pts.reduce((a, b) => (dist(b, [p.x, p.y]) < dist(a, [p.x, p.y]) ? b : a));
      const d = dist(q, [p.x, p.y]);
      near[m.rank].push(d);
      if (d < 1 && !(q[2] & BIT[m.rank])) flagBad++;
    }
    zones.push({ m: z.mapId, marks: marks.sort((a, b) => BIT[b.rank] - BIT[a.rank] || a.nameId - b.nameId).map((m) => [m.name, m.rank]),
      ...(z.ss ? { ss: name("怪物", z.ss) } : {}), pts });
  }
  const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
  console.log(`\n精英：${zones.length} 張圖、${zones.reduce((n, z) => n + z.marks.length, 0)} 隻，出現點 ${zones.reduce((n, z) => n + z.pts.length, 0)} 個`);
  for (const r of ["S", "A", "B"]) {
    console.log(`  ${r} 級：玩家回報 ${near[r].length} 筆，離最近的出現點中位數 ${med(near[r]).toFixed(2)} 格`);
    if (near[r].length < 50 || med(near[r]) > 0.6) die(`${r} 級的出現點與玩家回報對不起來`);
  }
  if (flagBad) die(`${flagBad} 筆玩家回報站在「標明這個階級不會出現」的點上`);

  // ── 通緝令 ──
  const zoneOfMark = new Map(hz.flatMap((z) => z.marks.map((m) => [m.nameId, z.mapId])));
  const tIdx = new Map(), outT = [];
  const stat = { mob: 0, mobAt: 0, fate: 0, fateAt: 0, elite: 0 };
  const addTarget = (id) => {
    if (tIdx.has(id)) return tIdx.get(id);
    const f = targets.get(id);
    if (!f) die(`MobHuntTarget ${id} 不存在`);
    const nameId = f["Name@as(raw)"], mapId = f["Map@as(raw)"], fateId = f["FATE@as(raw)"], map = maps.get(mapId);
    if (!map || !isTw(map.name)) die(`通緝令目標 ${id} 的地圖 ${mapId} 不在 maps.json`);
    const place = f["PlaceName@as(raw)"] ? twName(N.地名, f["PlaceName@as(raw)"]) : null;
    const t = { n: name("怪物", nameId), m: mapId };
    if (isTw(place) && place !== map.name) t.p = place;
    if (rankOf.has(nameId)) {
      // 每週通緝令的精英：地圖要跟狩獵表講的是同一張（兩張表各自獨立）
      if (zoneOfMark.get(nameId) !== mapId) die(`${t.n}：通緝令說在 ${map.name}，狩獵表說在 ${maps.get(zoneOfMark.get(nameId))?.name}`);
      t.r = rankOf.get(nameId); stat.elite++;
    } else if (fateId) {
      stat.fate++;
      t.f = name("FATE", fateId);
      const pos = tcFates[fateId]?.position;
      if (pos && pos.map === mapId) { t.x = pos.x; t.y = pos.y; stat.fateAt++; }
    } else {
      stat.mob++;
      const at = mobSpot((monsters.get(nameId)?.positions || []).filter((p) => p.mapId === mapId), [map.name], maps);
      if (at) { t.x = at.x; t.y = at.y; stat.mobAt++; }
    }
    outT.push(t);
    tIdx.set(id, outT.length - 1);
    return outT.length - 1;
  };
  const byOrder = new Map();
  for (const o of orders) (byOrder.get(o.id) || byOrder.set(o.id, []).get(o.id)).push(o);
  const bills = types.map((t) => {
    const list = [];
    for (let i = 0; i < t.f.OrderAmount; i++) {
      const rows = (byOrder.get(t.f["OrderStart@as(raw)"] + i) || []).filter((r) => r.f["Target@as(raw)"]).sort((a, b) => a.sub - b.sub);
      const want = t.f.Type === 2 ? 1 : 5;        // 每日通緝令 5 個目標、每週精英 1 個
      if (rows.length !== want) die(`通緝令 ${t.id} 的第 ${i} 張有 ${rows.length} 個目標，應該是 ${want}`);
      list.push(rows.map((r) => [addTarget(r.f["Target@as(raw)"]), r.f.NeededKills]));
    }
    return { id: t.id, n: name("道具", t.f["EventItem@as(raw)"]), ...(t.f.Type === 2 ? { w: 1 } : {}), o: list };
  });
  const eliteBad = bills.filter((b) => b.w).flatMap((b) => b.o.flat()).filter(([i]) => outT[i].r !== "B");
  if (eliteBad.length) die(`每週通緝令有 ${eliteBad.length} 個目標不是 B 級`);

  const pct = (a, b) => `${a}/${b}（${((a / b) * 100).toFixed(0)}%）`;
  console.log(`\n通緝令：${bills.length} 種、${bills.reduce((n, b) => n + b.o.length, 0)} 張、目標 ${outT.length} 個`);
  for (const b of bills) console.log(`  ${String(b.id).padStart(2)} ${b.n}　${b.o.length} 張${b.w ? "（每週・精英）" : ""}　${maps.get(outT[b.o[0][0][0]].m).name}`);
  console.log(`  一般怪有座標 ${pct(stat.mobAt, stat.mob)}　FATE 有座標 ${pct(stat.fateAt, stat.fate)}　精英 ${stat.elite}`);

  const db = {
    schema: "hunts", updated: new Date().toISOString().slice(0, 10),
    source: "XIVAPI v2 NotoriousMonster／NotoriousMonsterTerritory／TerritoryType／MobHuntOrderType／MobHuntOrder／MobHuntTarget ＋ 台服客戶端（名稱）＋ monsters.json／Teamcraft fates.json（通緝令目標的座標）",
    credit: "精英的出現點取自 HuntHelper（https://github.com/imaginary-png/HuntHelper），Copyright (c) 2022 imaginary-png，MIT License；授權全文見 /tools/hunts/LICENSE-HuntHelper.txt",
    count: zones.length, data: zones, bills, targets: outT,
  };
  const s = JSON.stringify(db);
  console.log(`\n${(s.length / 1024).toFixed(0)}KB`);
  if (!apply) { console.log("（dry-run，未寫入；加 --apply 才寫）"); return; }
  await writeFile(join(DATA, "hunts.json"), s);
  console.log("✓ data/hunts.json　接著跑 sync-meta.mjs --apply、build-site-index.mjs --apply");
}

if (process.argv[1] && process.argv[1].endsWith("build-hunts.mjs")) main().catch((e) => { console.error(e); process.exit(1); });
