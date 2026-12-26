// hunt-marks.mjs — 狩獵目標（精英）的階級與所在地圖，唯一一份（2026-12-26）
//
// 階級的權威是遊戲的 `NotoriousMonster.Rank`：1＝B、2＝A、3＝S。
// 哪一隻在哪張圖：`TerritoryType.NotoriousMonsterTerritory` → `NotoriousMonsterTerritory.NotoriousMonsters[]`。
//
// ⚠ 不要從通緝令推階級。`MobHuntOrder` 是「通緝令要打什麼」，裡面絕大多數是路邊的雜兵與 FATE 的怪；
//   build-monsters.mjs 以前拿它當 A／B，結果「B 級」是巨虻、狂野野豬，真正的 A 級 77 隻一隻都沒標到（知識庫 §4.112）。
//
// SS 與它的隨從：同一個 BNpcName 掛在整個資料片的每一張圖上，用「出現在 2 張圖以上」認，不寫死名單。

import { xiv } from "./xivapi.mjs";

const RANK = { 1: "B", 2: "A", 3: "S" };

/**
 * @returns { zones: [{ territory, mapId, marks: [{ nameId, rank }], ss: nameId|null }], rankOf: Map(BNpcName id → "SS"|"S"|"A"|"B") }
 *          SS 的隨從不是狩獵目標，不收。
 */
export async function loadHuntMarks({ offline = false, cacheDir = "out_data/cache" } = {}) {
  const opt = (f) => ({ cache: `${cacheDir}/${f}`, offline });
  const nm = new Map((await xiv.sheet("NotoriousMonster", "BNpcName@as(raw),Rank", opt("hunt-nm.json"))).map((r) => [r.id, r.f]));
  const groups = await xiv.sheet("NotoriousMonsterTerritory", "NotoriousMonsters@as(raw)", opt("hunt-nm-territory.json"));
  const terr = await xiv.sheet("TerritoryType", "NotoriousMonsterTerritory@as(raw),Map@as(raw)", opt("hunt-territory.json"));

  const terrOf = new Map();
  for (const t of terr) {
    const g = t.f["NotoriousMonsterTerritory@as(raw)"];
    if (!g) continue;
    if (terrOf.has(g)) throw new Error(`NotoriousMonsterTerritory ${g} 同時掛在 territory ${terrOf.get(g).id} 與 ${t.id}，不知道是哪張圖`);
    terrOf.set(g, { id: t.id, mapId: t.f["Map@as(raw)"] });
  }

  const raw = [];
  const seenIn = new Map();                       // BNpcName → 出現在幾張圖
  for (const g of groups) {
    const ids = (g.f["NotoriousMonsters@as(raw)"] || []).filter(Boolean);
    if (!ids.length) continue;
    const at = terrOf.get(g.id);
    if (!at) throw new Error(`NotoriousMonsterTerritory ${g.id} 沒有任何 TerritoryType 指到它`);
    const list = new Map();
    for (const id of ids) {
      const f = nm.get(id), rank = f && RANK[f.Rank];
      if (!rank || !f["BNpcName@as(raw)"]) throw new Error(`NotoriousMonster ${id} 的階級或名稱不認得：${JSON.stringify(f)}`);
      list.set(f["BNpcName@as(raw)"], rank);
    }
    for (const n of list.keys()) seenIn.set(n, (seenIn.get(n) || 0) + 1);
    raw.push({ ...at, list });
  }

  const rankOf = new Map(), zones = [];
  for (const z of raw) {
    const marks = [];
    let ss = null;
    for (const [nameId, rank] of z.list) {
      if (seenIn.get(nameId) > 1) {
        if (rank === "S") { ss = nameId; rankOf.set(nameId, "SS"); }
        continue;                                 // 隨從（階級欄寫 B，但不是狩獵目標）
      }
      marks.push({ nameId, rank });
      rankOf.set(nameId, rank);
    }
    zones.push({ territory: z.id, mapId: z.mapId, marks, ss });
  }
  // 三隻哨兵：表的意思如果變了，這裡先中止
  for (const [id, want] of [[2956, "S"], [2939, "A"], [2923, "B"], [8915, "SS"]]) {
    if (rankOf.get(id) !== want) throw new Error(`BNpcName ${id} 應該是 ${want} 級，讀到 ${rankOf.get(id)}`);
  }
  return { zones, rankOf };
}
