// shop-keepers.mjs — 台服客戶端裡，哪些 NPC 開哪一間店
//
// ENpcBase 的 ENpcData 直接指到商店，或經過 TopicSelect（選單）／PreHandler（條件）／CustomTalk（對話）再指到商店，
// 可以套好幾層。另外兩條路：
//   InclusionShop（廣域交易商、工票交易員那種「職業 → 分類」的大選單）→ Category → Series → SpecialShop
//   FateShop（雙色寶石商人）的列 id 就是 NPC 的 id
// 客戶端留著舊版本已經關掉的店，**有 NPC 連得到的才是現在開著的**（知識庫 §4.128）。
//
// 用法：const K = await loadShopKeepers({ offline, shopIds: new Set([...]) }); K.of(1770446) → [NPC id…]

import { loadTcSheet } from "./tc-datamining.mjs";

export async function loadShopKeepers({ offline = false, shopIds }) {
  const load = (n, need) => loadTcSheet(n, { offline, keepUnnamed: true, require: need });
  const [topics, pres, enpcs, talks, inc, incCat, incSer, fate] = await Promise.all([
    load("TopicSelect", ["Shop[0]"]), load("PreHandler", ["Target"]), load("ENpcBase", ["ENpcData[0]"]), load("CustomTalk", ["Name"]),
    load("InclusionShop", ["Category[0]"]), load("InclusionShopCategory", ["InclusionShopSeries"]), load("InclusionShopSeries", ["SpecialShop"]), load("FateShop", ["SpecialShop[0]"]),
  ]);
  const setOf = (rows) => new Set(rows.map((r) => r.id)), up = new Map(), byHandler = new Map();
  // 只讀真的放編號的那幾欄。⚠ 不可以整列都比：ENpcBase 後半是裝備外觀編號，和商店編號的範圍重疊（紗都的衣服會變成她開的店）
  const nums = (r, re) => new Set(Object.entries(r).filter(([k, v]) => +v && re.test(k)).map(([, v]) => Number(v)));
  const link = (child, parent) => (up.get(child) || up.set(child, new Set()).get(child)).add(parent);
  const keep = (handler, npc) => (byHandler.get(handler) || byHandler.set(handler, []).get(handler)).push(npc);
  const T = setOf(topics), P = setOf(pres), C = setOf(talks), I = setOf(inc);
  for (const r of topics) for (const v of nums(r, /^Shop\[/)) if (v !== r.id && (shopIds.has(v) || P.has(v) || I.has(v))) link(v, r.id);
  for (const r of pres) for (const v of nums(r, /^Target$/)) if (v !== r.id && (shopIds.has(v) || T.has(v) || I.has(v))) link(v, r.id);
  for (const r of talks) for (const v of nums(r, /^(Script\{Arg\}\[|SpecialLinks$)/)) if (v !== r.id && (shopIds.has(v) || T.has(v) || P.has(v) || I.has(v))) link(v, r.id);
  // 大選單：Series 的列 id 是「系列.第幾筆」
  const series = new Map(), cat = new Map(incCat.map((r) => [r.id, +r.InclusionShopSeries]));
  for (const r of incSer) { const k = Math.floor(r.id); (series.get(k) || series.set(k, []).get(k)).push(+r.SpecialShop); }
  for (const r of inc) for (const [k, v] of Object.entries(r)) if (/^Category\[/.test(k) && +v) for (const s of series.get(cat.get(+v)) || []) if (shopIds.has(s)) link(s, r.id);
  for (const r of enpcs) for (const v of nums(r, /^ENpcData\[/)) if (shopIds.has(v) || T.has(v) || P.has(v) || C.has(v) || I.has(v)) keep(v, r.id);
  for (const r of fate) for (const [k, v] of Object.entries(r)) if (/^SpecialShop\[/.test(k) && shopIds.has(+v)) keep(+v, r.id);
  const walk = (id, seen) => (seen.has(id) ? [] : (seen.add(id), [...(byHandler.get(id) || []), ...[...(up.get(id) || [])].flatMap((p) => walk(p, seen))]));
  return { of: (id) => [...new Set(walk(id, new Set()))].sort((a, b) => a - b) };
}
