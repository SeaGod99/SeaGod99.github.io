// 建立 obtainable-methods.json 物品取得方式資料庫
//
// 來源：
//   out_data/obtainable-methods.msgpack  物品取得方式（已整理好的結構，含繁中地名）
//   scripts/lib/shops.mjs                兌換與 NPC 商店：台服客戶端的店賣什麼、付什麼（2026-12-26 起）
//   out_data/npcs.msgpack                twNpcs NPC 繁中名
//   out_data/tw-items.msgpack            道具的繁中名
//
// ⚠ 上游 dump 的兌換（specialshop）是國際服的內容：幣別、價錢、有沒有賣都跟台服有出入，
//   所以兌換整批改由 loadShops() 重做，dump 只留不在 SpecialShop 裡的（重建、工票交納那些）。
//   有 NPC 開著的店優先；一家都沒有才列沒有 NPC 的。
//   代價不只一種時 currency 是第一種、其餘在 also；一次換到不只一個時 gets＝個數。
//
// 輸出：data/obtainable-methods.json
//   格式：{ itemId: [ { type, typeName, detail, ... } ] }
//   只輸出在 tw-items 中有繁中名的物品（台服已開放）
//
// 執行（repo 根目錄）：
//   node scripts/build-obtainable.mjs [--offline]

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { decode } from "@msgpack/msgpack";
import { loadShops, describeShops } from "./lib/shops.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_DATA = join(__dirname, "..", "out_data");
const DATA = join(__dirname, "..", "data");
const OUT = join(DATA, "obtainable-methods.json");

async function main() {
  console.log("讀取 msgpack…");
  const om      = decode(await readFile(join(OUT_DATA, "obtainable-methods.msgpack")));
  const twItems = decode(await readFile(join(OUT_DATA, "tw-items.msgpack")));
  const S = await loadShops({ root: join(__dirname, ".."), offline: process.argv.includes("--offline") });
  console.log(describeShops(S));
  const shopType = new Map(S.raw.map((s) => [s.id, s.type]));
  const npcsRaw  = decode(await readFile(join(OUT_DATA, "npcs.msgpack")));

  const twNpcs  = npcsRaw.twNpcs;    // { "npcId": { tw } }

  // helper
  const shopName = (id) => S.shopName(id);
  const npcName  = (id) => twNpcs[String(id)]?.tw ?? null;
  const itemName = (id) => twItems[String(id)]?.tw ?? null;

  const money = (c) => ({ itemId: c.itemId, name: itemName(c.itemId), amount: c.amount });
  /** 這件東西在台服的兌換處：有人開的店優先；同一間店同樣的代價只列一次 */
  function exchanges(id) {
    const all = (S.byItem.get(id) || []).filter((x) => x.shop.type === "SpecialShop" && x.trade.cost.length);
    const open = all.filter((x) => x.shop.npcIds.length), seen = new Set(), out = [];
    for (const { shop, trade } of open.length ? open : all) {
      const gets = trade.gives.filter((g) => g.itemId === id).reduce((a, g) => a + g.amount, 0), [first, ...rest] = trade.cost;
      const key = shop.id + "|" + gets + "|" + trade.cost.map((c) => c.itemId + "x" + c.amount).join();
      if (seen.has(key)) continue;
      seen.add(key);
      const npcs = shop.npcIds.map((n) => ({ id: n, name: npcName(n) || S.npcInfo(n)?.name })).filter((n) => n.name);
      out.push({ type: "specialshop", typeName: "兌換", shopId: shop.id, shopName: shop.name, currency: money(first), ...(rest.length ? { also: rest.map(money) } : {}), ...(gets > 1 ? { gets } : {}), npcs: npcs.length ? npcs : null });
    }
    return out;
  }
  /** 金幣商店：有 NPC 開的店賣就算；dump 說有、客戶端的店裡也真的有的（FATE 打完才擺攤的那種）照留 */
  const gilShops = (id) => (S.byItem.get(id) || []).filter((x) => x.shop.type === "GilShop");

  // 整理每個 type 的欄位，輸出精簡結構
  function processMethod(m) {
    const base = { type: m.type, typeName: m.typeName };

    switch (m.type) {
      case "craft":
        return { ...base, recipeId: m.recipeId ? Number(m.recipeId) : null, jobId: m.job ?? null, level: m.level ?? null };

      case "gathering":
        return { ...base, gatheringType: m.gatheringType ?? null, level: m.level ?? null };

      case "alarm": // 限時採集（同 gathering，有 spawns）
        return { ...base, gatheringType: m.gatheringType ?? null, level: m.level ?? null };

      case "vendor": {
        // npcIds 轉繁中名
        const npcs = (m.npcIds || []).map(id => ({ id, name: npcName(id) })).filter(n => n.name);
        return { ...base, npcs: npcs.length ? npcs : null };
      }

      case "specialshop": {
        const name = shopName(m.shopId) ?? m.shopName?.en ?? null;
        const currency = m.currencyItemId ? { itemId: m.currencyItemId, name: itemName(m.currencyItemId), amount: m.currencyAmount ?? 1 } : null;
        const npcs = (m.npcIds || []).map(id => ({ id, name: npcName(id) })).filter(n => n.name);
        return { ...base, shopId: m.shopId ?? null, shopName: name, currency, npcs: npcs.length ? npcs : null };
      }

      case "instance":
        return { ...base, instanceContentTypes: m.instanceContentTypes ?? null, totalInstances: m.totalInstances ?? null };

      case "quest":
        return { ...base, questId: m.questId ?? null, questName: m.questName || null };

      case "achievement":
        return { ...base, achievementIds: m.achievementIds ?? null };

      case "mogstation":
        return { ...base, productId: m.productId ?? null };

      case "treasure":
        return { ...base, count: m.count ?? null };

      case "voyage":
        return { ...base, totalVoyages: m.totalVoyages ?? null };

      case "venture":
        return { ...base };

      case "drop":
        return { ...base };

      case "reduction":
        return { ...base, count: m.count ?? null };

      case "desynth":
        return { ...base, count: m.count ?? null };

      case "gardening":
        return { ...base, seedItemId: m.seedItemId ?? null, seedName: m.seedItemId ? itemName(m.seedItemId) : null, duration: m.duration ?? null };

      case "fate":
        return { ...base, fateId: m.fateId ?? null, fateName: m.fateName || null, level: m.level ?? null };

      case "masterbook":
        return { ...base, masterbookItemIds: (m.masterbookItemIds || []).map(b => b.id ?? b) };

      case "requirement":
        return { ...base, drops: m.drops ?? null };

      case "islandcrop":
        return { ...base, seedItemId: m.seedItemId ?? null, seedName: m.seedItemId ? itemName(m.seedItemId) : null };

      case "islandpasture":
        return { ...base, count: m.count ?? null };

      default:
        return base;
    }
  }

  console.log(`處理 ${Object.keys(om).length} 個物品…`);

  const result = {};
  let skipped = 0;
  let total = 0;

  for (const [itemIdStr, methods] of Object.entries(om)) {
    // 只輸出台服有開放的物品（tw-items 有繁中名）
    if (!twItems[itemIdStr]?.tw) { skipped++; continue; }

    const id = Number(itemIdStr);
    const kept = methods.filter((m) => !(m.type === "specialshop" && (shopType.get(m.shopId) === "SpecialShop" || (m.shopId >= 1769000 && m.shopId < 1780000))) && !(m.type === "vendor" && !gilShops(id).length));
    // 兌換放回 dump 原本第一筆兌換的位置（顯示端會再依種類排）
    const at = methods.findIndex((m) => m.type === "specialshop"), ex = exchanges(id), before = at < 0 ? kept.length : methods.slice(0, at).filter((m) => kept.includes(m)).length;
    const processed = [...kept.slice(0, before).map(processMethod), ...ex, ...kept.slice(before).map(processMethod)];
    if (!processed.length) continue;
    result[id] = processed;
    total++;
  }
  // dump 還沒收、台服的店裡已經買得到的
  for (const id of S.byItem.keys()) {
    if (id in result || id === 1 || !twItems[id]?.tw) continue;
    const list = [...(gilShops(id).some((x) => x.shop.npcIds.length) ? [{ type: "vendor", typeName: "NPC商店", npcs: null }] : []), ...exchanges(id)];
    if (list.length) { result[id] = list; total++; }
  }

  // 統計
  const typeCounts = {};
  for (const methods of Object.values(result)) {
    for (const m of methods) {
      typeCounts[m.type] = (typeCounts[m.type] || 0) + 1;
    }
  }

  const out = {
    schema: "obtainable-methods",
    patch: JSON.parse(await readFile(join(DATA, "_meta.json"), "utf8")).gamePatch,
    updated: new Date().toISOString().slice(0, 10),
    source: "mixed",
    count: total,
    data: result,
  };

  await writeFile(OUT, JSON.stringify(out));

  console.log(`\n寫入 ${OUT}`);
  console.log(`  收錄物品: ${total} 筆，略過（台服未開放）: ${skipped} 筆`);
  console.log("  各類型筆數:");
  for (const [t, c] of Object.entries(typeCounts).sort((a, b) => b[1] - a[1])) {
    console.log(`    ${t}: ${c}`);
  }
  console.log("\n完成。");
}

main().catch((e) => { console.error(e); process.exit(1); });
