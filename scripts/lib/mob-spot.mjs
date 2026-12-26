// mob-spot.mjs — 一隻怪挑一個「拿去找牠」的座標
//
// 用在官方有寫出沒地的清單（討伐筆記、黃道文書）：`data/monsters.json` 的一隻怪可能有上百個
// 座標、跨好幾張圖（花甲蟲在中拉諾西亞／拉諾西亞低地／西薩納蘭都有），直接拿第一個會把人
// 帶去別張圖。規則三條：
//   ① **只認官方出沒地那幾張圖**。座標全在別張圖的（例：第三大隊騎士，官方寫黑衣森林東部林區、
//      座標只有北薩納蘭）不給座標——給了就是叫人去錯的地方，寧可只留地名。
//   ② 不用只在 FATE 期間出現的點（positions[].fate）。平常去那裡什麼都沒有。
//   ③ 剩下的挑**離其他點最近的那一點**（medoid）：怪是一群一群的，第一筆可能是落單在邊緣的那隻。
//
// 2026-12-26 建立。之前兩支建置腳本各寫一份「拿 positions[0]」，加上 monsters.json 的座標整批
// 接錯怪（知識庫 §4.110），討伐筆記 116 個座標只有 33 個在對的地圖上。

/**
 * @param positions  monsters.json 的 positions
 * @param zoneNames  官方出沒地的地圖名（字串陣列）
 * @param mapById    Map(mapId → maps.json 的一筆)
 * @returns { mapId, mapName, x, y, level } | null
 */
export function mobSpot(positions, zoneNames, mapById) {
  const want = new Set((zoneNames || []).filter(Boolean));
  for (const zone of want) {
    const pts = (positions || []).filter((p) => !p.fate && p.x != null && p.y != null
      && mapById.get(p.mapId)?.name === zone);
    if (!pts.length) continue;
    // 同名地圖有兩張時（黑衣森林東部林區 5 是野外、180 是任務用的副本圖）先看野外那張，再看點多的，不跨圖算距離
    const byMap = new Map();
    for (const p of pts) byMap.set(p.mapId, [...(byMap.get(p.mapId) || []), p]);
    const field = (g) => (mapById.get(g[0].mapId)?.type === "field" ? 0 : 1);
    const group = [...byMap.values()].sort((a, b) => field(a) - field(b) || b.length - a.length || a[0].mapId - b[0].mapId)[0];
    let best = null, bestSum = Infinity;
    for (const p of group) {
      const sum = group.reduce((s, q) => s + Math.hypot(p.x - q.x, p.y - q.y), 0);
      if (sum < bestSum) { best = p; bestSum = sum; }
    }
    return { mapId: best.mapId, mapName: zone, x: best.x, y: best.y, level: best.level ?? null };
  }
  return null;
}
