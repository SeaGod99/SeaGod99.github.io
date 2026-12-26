// hunts-data.js — 狩獵目標頁的純函式（不碰 DOM），資料是 data/hunts.json。
//
// data[]    { m: mapId, marks: [[名稱, "S"|"A"|"B"]], ss?: 名稱, pts: [[x, y, 階級旗標]] }
// bills[]   { id, n: 通緝令名稱, w?: 1（每週・精英）, o: [ 一張通緝令 = [[targets 的索引, 要打幾隻], …] ] }
// targets[] { n: 名稱, m: mapId, p?: 地點, x?, y?, f?: FATE 名稱, r?: "B"（精英） }

export const RANKS = ['S', 'A', 'B'];
/** 出現點的階級旗標，與 scripts/build-hunts.mjs 的 BIT 一致 */
export const BIT = { S: 4, A: 2, B: 1 };

/** 這張圖上某個階級會出現的點（r 空字串＝全部）；no 是固定編號，換階級不會重編 */
export const pointsOf = (zone, r) => zone.pts.map(([x, y, f], i) => ({ no: i + 1, x, y, f, key: x + ',' + y })).filter((p) => !r || (p.f & BIT[r]));

/**
 * 用目標的名字找通緝令。query 以空白分開的每一段都要在這張通緝令裡找得到（名稱或 FATE 名）。
 * 名稱完全相同的排前面，其餘照遊戲裡的順序。type＝只看哪一種通緝令（null＝全部）。
 * query 空白時：有選種類就列出那一種的全部，沒選就不列。
 */
export function searchBills(db, query, type, fold) {
  const terms = fold(query.trim()).split(/\s+/).filter(Boolean);
  if (!terms.length && type == null) return [];
  const whole = fold(query.trim());
  const out = [];
  for (const b of db.bills) {
    if (type != null && b.id !== type) continue;
    b.o.forEach((list, i) => {
      const names = list.map(([t]) => fold(db.targets[t].n + (db.targets[t].f ? '\n' + db.targets[t].f : '')));
      if (!terms.every((q) => names.some((n) => n.indexOf(q) >= 0))) return;
      out.push({ bill: b, i, key: b.id + '-' + i, exact: list.some(([t]) => fold(db.targets[t].n) === whole),
        hit: list.map((_, k) => terms.length > 0 && terms.some((q) => names[k].indexOf(q) >= 0)) });
    });
  }
  return out.sort((a, b) => b.exact - a.exact);      // sort 是穩定的，同組維持原順序
}

/** 通緝令的鍵 "種類-第幾張" → { bill, i, list }；不認得回 null */
export function billOf(db, key) {
  const m = /^(\d+)-(\d+)$/.exec(String(key)), bill = m && db.bills.find((b) => b.id === +m[1]);
  return bill && bill.o[+m[2]] ? { bill, i: +m[2], key: String(key), list: bill.o[+m[2]] } : null;
}

/** 加入一張：同一種通緝令一次只能接一張，所以換掉原本那張。回傳新的清單 */
export const addPick = (picks, key) => picks.filter((k) => k.split('-')[0] !== key.split('-')[0]).concat(key);

/** 已加入的通緝令 → 依地圖分組（地圖照 mapId、組內照通緝令的順序，勾掉不會移動） */
export function groupPicks(db, picks) {
  const by = new Map();
  for (const b of picks.map((k) => billOf(db, k)).filter(Boolean).sort((a, z) => a.bill.id - z.bill.id)) {
    b.list.forEach(([t, count], k) => {
      const target = db.targets[t];
      if (!by.has(target.m)) by.set(target.m, []);
      by.get(target.m).push({ key: b.key + '-' + k, target, count, bill: b.bill });
    });
  }
  return [...by].sort((a, b) => a[0] - b[0]).map(([m, rows]) => ({ m, rows }));
}
