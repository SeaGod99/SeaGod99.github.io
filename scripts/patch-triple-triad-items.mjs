// patch-triple-triad-items.mjs — 幻卡接上道具：每張卡是哪個道具、用什麼東西換（2026-12-27）
//
// 幻卡頁要讓道具點了開物品小卡，得先知道道具 id：
//   · itemId               這張卡的道具（「九宮幻卡：渡渡鳥」），對照走 lib/triple-triad-map.mjs（Item.AdditionalData）
//   · sources[].itemCost   換這張卡要付的東西 [{itemId, name, qty}]，取自台服客戶端的商店表（lib/shops.mjs）
//
// 同時把商店類的 detail 統一成「NPC（地名）」。原本那幾十筆是從外站文字轉來的，寫法有五種，
// 貨幣名也不是台服的（「傭兵印章」是同盟徽章、「博茲雅水晶」是博茲雅晶簇），安登的價錢還寫錯（40，實際 60）。
// 付什麼、付多少只放 itemCost，畫面自己接在後面。
//
// 另外：副本來源已經接上副本圖鑑、文字卻是空的，補上副本名（畫面原本只印「副本 ×1」）。
//
// 規則（只改確定的）：
//   · 來源有寫 NPC 的，只看那位 NPC 開的店；沒寫的，台服商店只有一種代價才用
//   · 卡片兌換員有賣、頁面沒列的補一筆「MGP商店」
//   · 對不到的列出來，不猜
//
// 冪等。重建幻卡（build-triple-triad-all、patch-triple-triad-*）或換台服版本後最後跑這支，
// 再接 build-item-sources.mjs --apply（物品小卡的「幻卡對戰」讀這份的 itemId）。
// 執行（repo 根目錄）：node scripts/patch-triple-triad-items.mjs [--apply] [--offline]

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadShops } from "./lib/shops.mjs";
import { loadCardMap } from "./lib/triple-triad-map.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const APPLY = process.argv.includes("--apply"), offline = process.argv.includes("--offline");
const FILE = join(ROOT, "data", "triple-triad.json"), PREFIX = "九宮幻卡：";
const EXCHANGER = 1010478;                                  // 卡片兌換員（金碟遊樂園）
const IS_SHOP = /商店|博茲雅|無人島/;
/** 「蒼穹石板」不是遊戲裡的東西，那間店收的是蒼天街振興票 */
const TYPE = { "蒼穹石板商店": "商店" };

const raw = readFileSync(FILE, "utf8"), db = JSON.parse(raw);
const S = await loadShops({ root: ROOT, offline });
const cards = await loadCardMap({ root: ROOT, cache: join(ROOT, "out_data/cache/tt-card-items.json"), offline });
const titles = new Map(JSON.parse(readFileSync(join(ROOT, "data", "npcs.json"), "utf8")).data.map((n) => [n.id, n.title || null]));
const nm = (id) => (id === 1 ? "金幣" : S.itemById.get(id)?.name || null);
const costOf = (t) => t.cost.map((c) => ({ itemId: c.itemId, name: nm(c.itemId), qty: c.amount }));
const key = (l) => l.map((c) => c.itemId + "x" + c.qty).join();
const placed = (n) => ({ npcId: n.id, npcName: n.name, npcTitle: titles.get(n.id) ?? null, ...(n.at ? { location: n.at } : {}), detail: n.name + (n.at?.mapName ? `（${n.at.mapName}）` : "") });

const bad = [], open = [], log = { item: 0, cost: [], add: [], duty: [] };
for (const c of db.data) {
  const id = cards.cardToItem.get(c.id), it = id && S.itemById.get(id);
  if (!it) { if (c.name) open.push(`${c.id} ${c.name}：找不到道具`); continue; }
  if (it.name !== PREFIX + c.name) { bad.push(`${c.id} ${c.name} ≠ ${it.name}`); continue; }
  if (c.itemId !== id) { c.itemId = id; log.item++; }

  const sold = (S.byItem.get(id) || []).filter((x) => x.trade.cost.length && x.trade.cost.every((q) => nm(q.itemId)));
  for (const s of c.sources || []) {
    if (!s.detail && s.duty?.length === 1) { s.detail = s.duty[0][1]; log.duty.push(`${c.name}：${s.detail}`); }
    if (!IS_SHOP.test(s.type)) continue;
    const before = JSON.stringify(s), said = (n) => s.npcId === n.id || String(s.detail || "").startsWith(n.name);
    const named = sold.filter((x) => x.shop.npcs.some(said)), T = named.length ? named : sold;
    const costs = [...new Map(T.map((x) => { const l = costOf(x.trade); return [key(l), l]; })).values()];
    if (costs.length !== 1) { open.push(`${c.id} ${c.name}：${s.type}／${s.detail}｜台服 ${costs.map((l) => l.map((q) => q.name + "×" + q.qty).join("＋")).join(" 或 ") || "沒有店賣"}`); continue; }
    s.type = TYPE[s.type] || s.type;
    const npcs = T.flatMap((x) => x.shop.npcs), who = npcs.find((n) => said(n) && n.at) || npcs.find(said) || npcs.find((n) => n.at) || npcs[0];
    if (who) Object.assign(s, placed(who));
    else s.detail = String(s.detail).replace(/，\d+ 個.*$/, "");      // 沒有 NPC 資料的只留地點
    s.itemCost = costs[0];
    if (JSON.stringify(s) !== before) log.cost.push(`${c.name}：${JSON.parse(before).detail} → ${s.detail}　${s.itemCost.map((q) => q.name + " ×" + q.qty).join("＋")}`);
  }
  const mgp = sold.find((x) => x.shop.npcs.some((n) => n.id === EXCHANGER));
  if (mgp && !(c.sources || []).some((s) => s.npcId === EXCHANGER && s.itemCost)) {
    const n = mgp.shop.npcs.find((q) => q.id === EXCHANGER);
    (c.sources ||= []).push({ type: "MGP商店", ...placed(n), itemCost: costOf(mgp.trade) });
    log.add.push(`${c.name}　${costOf(mgp.trade).map((q) => q.name + " ×" + q.qty).join("＋")}`);
  }
}

if (bad.length) { console.error(`✗ ${bad.length} 張卡名和道具名對不上，沒有寫入：\n  ` + bad.join("\n  ")); process.exit(1); }
console.log(`補上道具 id ${log.item} 張（共 ${db.data.filter((c) => c.itemId).length}／${db.data.length}）`);
console.log(`對齊商店 ${log.cost.length} 筆`); log.cost.forEach((l) => console.log("    " + l));
if (log.duty.length) console.log(`補上副本名 ${log.duty.length} 筆：${log.duty.join("、")}`);
console.log(`補上卡片兌換員有賣、頁面沒列的 ${log.add.length} 張`); log.add.forEach((l) => console.log("    " + l));
if (open.length) console.log(`沒有把握、不動的 ${open.length} 筆：\n  ` + open.join("\n  "));
const out = JSON.stringify(db);
if (out === JSON.stringify(JSON.parse(raw))) console.log("沒有變動");
else if (APPLY) { db.updated = new Date().toISOString().slice(0, 10); writeFileSync(FILE, JSON.stringify(db)); console.log("✓ 已寫入 data/triple-triad.json"); }
else console.log("（dry-run，加 --apply 寫入）");
