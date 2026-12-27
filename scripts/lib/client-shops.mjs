// client-shops.mjs — 用台服客戶端更正 Teamcraft 的商店內容（賣什麼、付什麼、付多少）
//
// Teamcraft shops.json 是**國際服最新版**的店：台服落後的那幾版裡，國際服改過的價錢、換掉的商品、
// 加上的新貨都已經是新的。2026-12-26 逐筆比對：價錢不同 142 筆、台服店裡根本沒有的 240 筆、
// 台服客戶端沒有的店 57 間，神典石 400 筆的幣別整批錯一種（知識庫 §4.128）。
// 所以只跟它借店的清單與「哪些 NPC 開這間店」，內容一律用台服客戶端的 SpecialShop／GilShopItem 重解：
//
//   · 客戶端有這間 → 交易內容整份換成客戶端的；是誰開的＝Teamcraft 寫的加上客戶端追到的（lib/shop-keepers.mjs；
//     兩邊互相核對過，客戶端追得到 97%，追不到的多半是金碟與宇宙探索的現場 NPC，所以兩份都要）
//   · 客戶端沒有這間 → 台服還沒開（或早就拿掉），整間不收
//   · Teamcraft 沒有、客戶端裡卻有 NPC 開著的 → 補進來。成就幣的喬納森就是這種：國際服換了一間新店，
//     台服還在用舊的那間（1770948）。「●」開頭的是還沒開放的日文半成品，不補；金幣商店也不補（全是只賣治療劑的樣板）
//   · 大國防聯軍的店（GCShop）逐筆比對過 857 筆全同，沿用；其他型別（古武交換）原樣留著
//
// ── 代價欄位 ─────────────────────────────────────────────
// Item{Cost} 不一定是道具 id。小於等於 7 的是代號，要看 UseCurrencyType：
//   2／4 而且店名沒有「票」＝神典石（代號 → TomestonesItem.Tomestones，**每一版指的東西會換**）
//   16，或店名有「票」     ＝工匠／大地票據（代號 → SCRIPS；3、5 沒出現過，出現就中止，不猜）。
//                          ⚠ 這裡的代號 1 是**詩學神典石**：861 筆全是羅薇娜商會的戰鬥裝備（「聖堂潛行裝備（530品級）」…）。
//                          Teamcraft 解成早就停用的巧手紅票，站上 12-26 前也跟著錯
//   8                     ＝金幣；數量寫 0 時價錢是道具自己的 Price{Mid}（393 筆驗過）
//   3／5                  ＝測試用的店，呼叫端用店名剔除，這裡原樣給 null
// 其他數字（25 狼印戰績、27 同盟徽章、29 金碟幣…）就是道具 id。

import { loadTcSheet } from "./tc-datamining.mjs";
import { loadShopKeepers } from "./shop-keepers.mjs";

/** UseCurrencyType 16 的代號 → [道具 id, 名字裡一定要有的字]：對不上名字就中止，免得哪一版把代號換掉 */
const SCRIPS = { 1: [28, "詩學神典石"], 2: [33913, "巧手紫票"], 4: [33914, "大地紫票"], 6: [41784, "巧手橙票"], 7: [41785, "大地橙票"] };

/** 票據店裡停用的格子，遊戲用「1 瓶治療劑（4551）換 999 張票」填著占位（29 格），不是真的能換 */
const SCRIP_IDS = new Set(Object.values(SCRIPS).map(([id]) => id));

/**
 * @param raw   Teamcraft shops.json
 * @param names Map(itemId → 台服名)，只用來核對代號沒有接錯
 * @returns { shops: 同一種形狀、內容換過的陣列, stats }
 */
export async function correctShops(raw, { offline = false, names }) {
  const load = (n, need) => loadTcSheet(n, { offline, keepUnnamed: true, require: need });
  const [special, gil, gilItems, items, tomes] = await Promise.all([
    load("SpecialShop", ["Item{Receive}[0][0]", "Count{Receive}[0][0]", "Item{Cost}[0][0]", "Count{Cost}[0][0]", "UseCurrencyType"]),
    load("GilShop", []), load("GilShopItem", ["Item"]), load("Item", ["Price{Mid}"]), load("TomestonesItem", ["Item", "Tomestones"]),
  ]);
  const price = new Map(items.map((r) => [r.id, +r["Price{Mid}"] || 0]));
  const tome = {}; for (const t of tomes) if (+t.Tomestones && +t.Item) tome[+t.Tomestones] = +t.Item;
  for (const [code, [id, nm]] of Object.entries(SCRIPS)) if (names && !(names.get(id) || "").includes(nm)) throw new Error(`票據代號 ${code} 應該是「${nm}」，道具 ${id} 卻叫「${names.get(id)}」`);
  if (Object.keys(tome).length < 3 || (names && !Object.values(tome).every((id) => /神典石/.test(names.get(id) || "")))) throw new Error("TomestonesItem 的代號對不到神典石");

  const costId = (r, v) => {
    if (v > 7) return v;
    const t = +r.UseCurrencyType, ticket = /票/.test(r.Name || "");
    if (t === 8) return v === 1 ? 1 : null;
    if (t === 16 || ticket) { if (!SCRIPS[v]) throw new Error(`店 ${r.id}「${r.Name}」用了沒見過的票據代號 ${v}`); return SCRIPS[v][0]; }
    if (t === 2 || t === 4) { if (!tome[v]) throw new Error(`店 ${r.id}「${r.Name}」用了沒見過的神典石代號 ${v}`); return tome[v]; }
    return null;
  };
  const trades = new Map();   // 店 id → 交易
  let unknown = 0;
  for (const r of special) {
    const list = [];
    for (let k = 0; k < 60; k++) {
      const gives = [0, 1].map((j) => ({ id: +r[`Item{Receive}[${k}][${j}]`] || 0, amount: +r[`Count{Receive}[${k}][${j}]`] || 0 })).filter((x) => x.id && x.amount);
      if (!gives.length) continue;
      let ok = true;
      const cost = [0, 1, 2].map((j) => {
        const v = +r[`Item{Cost}[${k}][${j}]`] || 0; let n = +r[`Count{Cost}[${k}][${j}]`] || 0;
        if (!v) return null;
        const id = costId(r, v);
        if (id === 1 && !n) n = price.get(gives[0].id) || 0;
        if (id == null) { ok = false; return null; }
        return n ? { id, amount: n } : null;
      }).filter(Boolean);
      if (!ok) { unknown++; continue; }
      if (gives.length === 1 && gives[0].id === 4551 && cost.length === 1 && cost[0].amount === 999 && SCRIP_IDS.has(cost[0].id)) continue;      // 停用的格子
      list.push({ currencies: cost, items: gives });
    }
    trades.set(r.id, list);
  }
  const gilIds = new Set(gil.map((r) => r.id)), byGil = new Map();
  for (const r of gilItems) { const k = Math.floor(r.id), id = +r.Item; if (id) (byGil.get(k) || byGil.set(k, new Map()).get(k)).set(id, { currencies: [{ id: 1, amount: price.get(id) || 0 }], items: [{ id, amount: 1 }] }); }

  const keepers = await loadShopKeepers({ offline, shopIds: new Set([...special, ...gil].map((r) => r.id)) });
  const stats = { special: 0, gil: 0, gone: 0, unknown, changed: 0, added: 0, found: 0 };
  const sig = (l) => l.map((t) => t.items.map((x) => x.id + "x" + x.amount).join("+") + "<" + t.currencies.map((x) => x.id + "x" + x.amount).join("+")).sort().join();
  const shops = [];
  for (const s of raw) {
    const mine = s.type === "SpecialShop" ? trades.get(s.id) : s.type === "GilShop" ? (gilIds.has(s.id) ? [...(byGil.get(s.id)?.values() || [])] : undefined) : null;
    if (mine === null) { shops.push(s); continue; }
    if (mine === undefined) { stats.gone++; continue; }
    stats[s.type === "GilShop" ? "gil" : "special"]++;
    if (sig(mine) !== sig(s.trades || [])) stats.changed++;
    const had = new Set(s.npcs || []), npcs = [...had, ...keepers.of(s.id).filter((n) => !had.has(n))];
    if (npcs.length > had.size) stats.found++;
    shops.push({ ...s, npcs, trades: mine });
  }
  const known = new Set(raw.map((s) => s.id));
  for (const r of special) {
    if (known.has(r.id) || /^●/.test(r.Name || "") || !trades.get(r.id).length) continue;
    const npcs = keepers.of(r.id);
    if (npcs.length) { shops.push({ id: r.id, type: "SpecialShop", npcs, trades: trades.get(r.id) }); stats.added++; }
  }
  return { shops, stats };
}
