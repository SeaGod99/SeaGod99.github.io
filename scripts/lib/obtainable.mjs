// obtainable.mjs — 取得管道（obtainable-methods）→ 前端可讀條目的共用轉換
//
// 為什麼要抽出來：`data/obtainable-methods.json` 是站內最完整的取得方式庫
// （36,336 件物品、21 種管道），但它 7.7MB，前端載不動，所以一定要有一層
// 「挑欄位、翻成人話、排優先序」的轉換。這層原本只存在於 build-market-sources.mjs 裡，
// 而依賴它的提案有七個（item-source-hub、housing-furniture-codex、
// market-source-enrichment、leveling-gear-route、collection-festival-badge、
// glamour-event-availability、seasonal-items-data-layer）。
// 七案各抄一份＝七種「兌換」的寫法、七種優先序。
//
// 這支只負責**單筆管道 → 一個顯示條目**，不決定收哪些物品、也不決定怎麼切檔，
// 那是各腳本自己的事（市場頁只要配方相關的、分片層要全部的）。
//
// 條目形狀：{ t: 類型, d: 說明, w?: 地點/NPC, map?: mapId }
// 欄位名刻意用單字母——這些檔案是前端整份載入的，欄位名佔的位元組不比值少。

// 生產職的 ClassJob row id → 繁中名。值取自 data/equip.json 的 names 表
// （CLAUDE.md 指定的職業名權威來源），這裡只是把它固定下來避免每次都載那份檔。
import { twOnly as twText } from "./tw-text.mjs";
import { loadDutyMap } from "./duty-map.mjs";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { decode } from "@msgpack/msgpack";
import { jobNameById } from "./official-terms.mjs";
import { clientNameMap, officialDots } from "./client-names.mjs";

/* NPC 名客戶端優先（2026-10-11，知識庫 §4.98）：om 裡的 NPC 名來自 Teamcraft tw-npcs（中點「·」、
   少數舊譯：船頭→船夫…），這裡依 NPC id 換成台服客戶端 ENpcResident；客戶端沒有的才用 om 自帶的名字
   （仍過守門）。快取不在又連不上就整個退回 om 的名字——建置不能因為少了這層就中止。 */
let CLIENT_NPC = new Map();
try { CLIENT_NPC = await clientNameMap("npc", { offline: false }); } catch { /* 退回 om 自帶的名字 */ }

/* data/obtainable-methods.json（前端篩選用的精簡版）的副本條目只剩 totalInstances、沒有副本 id；
   要點名副本得回完整版 out_data/obtainable-methods.msgpack 查。第一次用到才載。 */
let _inst = null;
function instanceIdsOf(itemId) {
  if (!_inst) {
    _inst = new Map();
    const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
    const om = decode(readFileSync(join(root, "out_data", "obtainable-methods.msgpack")));
    for (const [k, ms] of Object.entries(om)) {
      const m = (ms || []).find((x) => x && x.type === "instance");
      if (m && m.data) _inst.set(Number(k), m.data);
    }
  }
  return _inst.get(Number(itemId)) || null;
}

/* 任務獎勵也一樣：精簡版只剩「有這條管道」，是哪個任務要回完整版查（data 是任務 id 陣列）。
   只認任務查詢頁收得到的（data/quests/_index.json＝有台服名的任務），名稱也取那一份，連過去才一定找得到。2026-12-27 */
let _quest = null;
function questsOf(itemId) {
  if (!_quest) {
    const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
    const om = decode(readFileSync(join(root, "out_data", "obtainable-methods.msgpack")));
    const name = new Map(JSON.parse(readFileSync(join(root, "data", "quests", "_index.json"), "utf8")).data.map((r) => [r[0], r[1]]));
    _quest = new Map();
    for (const [k, ms] of Object.entries(om)) {
      const m = (ms || []).find((x) => x && x.type === "quest");
      if (!m || !Array.isArray(m.data)) continue;
      const seen = new Set(), out = [];
      for (const id of m.data) { const n = name.get(Number(id)); if (n && !seen.has(n)) { seen.add(n); out.push([Number(id), n]); } }   // 三國各一個的同名任務只列一次
      if (out.length) _quest.set(Number(k), out);
    }
  }
  return _quest.get(Number(itemId)) || null;
}
const MAX_QUESTS = 3;   // 貨幣、染劑可以有上百個任務在給，全列沒有用

// 副本 id 對照只在用到 instance 來源時才載（讀三份檔，約 1MB）
let _dm = null;
const dutyMap = () => _dm || (_dm = loadDutyMap());

// 製作職 jobId → 台服官方職業名（data/official-terms.json＝台服客戶端 ClassJob；站主 2026-10-10 拍板，舊名刻木匠…捕魚人只留作別名）
const JOB_TW = Object.fromEntries([8, 9, 10, 11, 12, 13, 14, 15].map((id) => [id, jobNameById(id)]));

/** 顯示優先序：能自己去拿的排前面，靠運氣或已淘汰的排後面。 */
export const ORDER = [
  '採集', '軍票兌換', '兌換', 'NPC商店', '無人島', '園藝', '副本', '幻卡對戰', '危命任務',
  '任務獎勵', '雇員探險', '遠航探索', '寶箱/容器', '怪物掉落', '精製獲得', '分解獲得', '成就獎勵',
  /* 這兩型排在後面是刻意的：都是**機率性或需要條件**的管道，不像「去買」「去採」那樣確定。
     理符報酬是一個池子裡隨機給一項、收藏品交納要先做得出收藏品，
     所以要讓確定的管道先出現在 `max` 的額度裡（見 `normalizeEntries`）。 */
  '理符報酬', '收藏品交納',
  '可製作', '商城購買',
];

// 兩個消費端要略過的東西不一樣，所以 SKIP 是參數不是常數：
//
//   SKIP_MARKET（市場頁「我要湊材料」）
//     craft      前端自己有 recipes.json，會畫成配方樹，這裡再講一次是雜訊
//     masterbook 秘籍是製作的前置，不是取得管道
//     mogstation 商城要花現金，湊材料時不是選項
//
//   SKIP_CATALOG（分片層「這東西哪來的」）
//     只略過語意含糊的兩種。**製作與商城在這裡是有效答案**——
//     房屋家具 1,486 件裡有 701 件只能製作、154 件只在商城，
//     把它們濾掉的話那些物品會顯示成「查無取得方式」，那是錯的。
//
// requirement／alarm 兩邊都略過：前者是「被什麼需要」（反向關係），後者沒有座標。
export const SKIP_MARKET = new Set(['craft', 'masterbook', 'mogstation', 'requirement', 'alarm']);
export const SKIP_CATALOG = new Set(['requirement', 'alarm']);
export const SKIP = SKIP_MARKET;   // 相容舊呼叫

// 鐵則：查不到台服名就不顯示，**絕不落英文**。
// `obtainable-methods.json` 的 shopName／questName／fateName／npc.name 有 2,444 處是英文
// （Immortal Flames、Gemstone Trader、Scrip Exchange…），那是上游 dump 的語系缺口，
// 不是台服真的這樣叫。這裡一律擋掉，能補的用 tw-locales 補、補不到就整段不印。
// 守門在 lib/tw-text.mjs（全站唯一一份）。**不要在這裡重寫成 `/[一-鿿]/`**——
// 那個版本只要字串裡任何一處有漢字就整串放行，混了假名的日文原文會直接上畫面
// （「コメンデーションクリスタルの取引」有「取引」就過了）。
const twOnly = twText;

export function npcNames(m) {
  if (!Array.isArray(m.npcs) || !m.npcs.length) return null;
  const uniq = [...new Set(m.npcs.map((n) => CLIENT_NPC.get(Number(n?.id)) || twOnly(n?.name)).filter(Boolean))];
  return uniq.length ? uniq.slice(0, 3).join('、') : null;
}

/** 單筆 obtainable method → 顯示條目；不該顯示的回 null。 */
/**
 * @param m       一筆 obtainable method
 * @param opts.skip    要略過的 type 集合（SKIP_MARKET／SKIP_CATALOG，兩者用途不同）
 * @param opts.twShop  shopId → 台服店名（補 om 自帶的英文店名）
 * @param opts.vendor  **這個物品**在 data/vendor-prices.json 的那一筆（補 vendor 型的販售者）
 * @param opts.shopWhere  shopId → 「NPC＠地名 (x, y)」（補兌換型的 NPC；見 lib/client-shop-sources.mjs 的 npcsForShop）
 */
export function convertOm(m, { skip = SKIP_MARKET, twShop = null, vendor = null, itemId = null, shopWhere = null } = {}) {
  if (skip.has(m.type)) return null;
  switch (m.type) {
    case 'craft': {
      const job = JOB_TW[m.jobId] || null;
      return { t: '可製作', d: job ? `${job} 製作${m.level ? ` Lv.${m.level}` : ''}` : '可自行製作' };
    }
    case 'masterbook':
      return { t: '可製作', d: '需秘籍' };
    case 'mogstation':
      return { t: '商城購買', d: '線上商城' };
    case 'specialshop': {
      // 店名：先問 tw-locales（台服官方店名），再退到 om 自帶的字串，兩者都要是繁中
      const shop = (twShop && m.shopId ? twOnly(twShop(m.shopId)) : null) || twOnly(m.shopName);
      const curName = twOnly(m.currency?.name);
      const amount = m.currency?.amount;
      // 商店名常常就是貨幣名（「白鋼刀幣」的商店也叫「白鋼刀幣」），別印兩次
      const parts = [];
      if (shop) parts.push(shop);
      // 代價不只一種時全部列出來（只寫第一種會以為少付一樣就換得到）；台服沒有名字的那種就不列這一筆
      const also = (m.also || []).map((c) => (twOnly(c.name) ? `${twOnly(c.name)} ×${c.amount}` : null));
      if (also.includes(null)) return null;
      const rest = (also.length ? ' ＋ ' + also.join(' ＋ ') : '') + (m.gets > 1 ? `（換 ${m.gets} 個）` : '');
      if (curName && curName !== shop) parts.push((amount ? `${curName} ×${amount}` : curName) + rest);
      else if (amount) parts.push(`×${amount}` + rest);
      /* 摘要沒有 NPC（台服新版的店，om 的 npcs 是 null）時，呼叫端可傳 shopWhere(shopId) 補
         「NPC＠地名 (x, y)」——來源是 lib/client-shop-sources.mjs（Teamcraft 商店結構＋台服客戶端 NPC 名）。 */
      return { t: '兌換', d: parts.join(' · ') || '特殊商店', w: npcNames(m) || (shopWhere && m.shopId ? shopWhere(m.shopId) : null) };
    }
    case 'vendor': {
      /* 上游 om 的 `npcs` 對 vendor 型幾乎都是空的或只有英文名（加了 twOnly 之後全被擋掉），
         實測 market-sources 的 4,023 筆 NPC商店**每一筆**都印「未記錄販售者」——
         那句話等於沒說。`data/vendor-prices.json` 有 4,641 種的賣家繁中名＋座標，
         呼叫端把對應的那筆傳進來（`vendor`），這裡就補得回 3,774 筆。 */
      const who = npcNames(m) || (vendor && twOnly(vendor.n)) || null;
      if (!who) return { t: 'NPC商店', d: 'NPC 販售（未記錄販售者）', w: null };
      const where = vendor && vendor.m
        ? `${vendor.m}${vendor.x != null ? ` (${vendor.x}, ${vendor.y})` : ''}`
        : null;
      return {
        t: 'NPC商店',
        d: vendor && vendor.p ? `NPC 販售 ${vendor.p} G` : 'NPC 販售',
        w: where ? `${who}＠${where}` : who,
        ...(vendor && vendor.mi != null ? { map: vendor.mi } : {}),
      };
    }
    case 'instance': {
      /* 2026-10-03：≤3 個副本時直接點名，並帶 du（data/dungeons.json 的 id）讓前端連到副本圖鑑。
         80% 的物品只出自 1 個副本、97.9% 不超過 3 個，原本只寫「N 個副本可產出」玩家沒法行動。
         對照走 duty-map（InstanceContent → CFC id，對不到才退回唯一名稱）；**任何一個對不到就維持舊寫法**，不列半份。
         同名的不同副本（一般／高難度）文字只寫一次、連到第一個。 */
      const raw = m.data || (itemId != null ? instanceIdsOf(itemId) : null) || [];
      const ids = raw.map((i) => dutyMap().byInstance.get(i));
      if (ids.length && ids.length <= 3 && ids.every((x) => x != null)) {
        const seen = new Set(), du = [], names = [];
        for (const id of ids) {
          const nm = dutyMap().dungeons.get(id).name;
          if (seen.has(nm)) continue;
          seen.add(nm); du.push(id); names.push(nm);
        }
        return { t: '副本', d: names.join('、'), du };
      }
      return { t: '副本', d: `${m.totalInstances || 1} 個副本可產出` };
    }
    case 'quest': {
      // 帶 qu（[[任務 id, 名稱]…]）讓前端連到任務；d 是同一份的純文字版
      const q = itemId != null ? questsOf(itemId) : null;
      if (!q) return { t: '任務獎勵', d: twOnly(m.questName) || '任務獎勵' };
      const more = q.length - MAX_QUESTS;
      return { t: '任務獎勵', d: q.slice(0, MAX_QUESTS).map((x) => x[1]).join('、') + (more > 0 ? ` 等 ${q.length} 個任務` : ''), qu: q.slice(0, MAX_QUESTS) };
    }
    case 'gathering':
      // 詳細座標另外由 gathering.json 補；這裡只當「確實是採集品」的佐證
      return { t: '採集', d: m.level ? `採集 Lv.${m.level}` : '採集獲得' };
    case 'venture':
      return { t: '雇員探險', d: '派遣雇員可帶回' };
    case 'voyage':
      return { t: '遠航探索', d: `${m.totalVoyages || 1} 條航線可產出` };
    case 'treasure':
      return { t: '寶箱/容器', d: `${m.count || 1} 種寶箱／容器開得到` };
    case 'drop':
      return { t: '怪物掉落', d: '怪物掉落' };
    case 'desynth':
      return { t: '精製獲得', d: `${m.count || 1} 種物品精製得到` };
    case 'reduction':
      return { t: '分解獲得', d: `${m.count || 1} 種靈砂分解得到` };
    case 'gardening':
      return { t: '園藝', d: twOnly(m.seedName) ? `種 ${m.seedName}（${m.duration || '?'} 小時）` : '園藝栽培' };
    case 'islandcrop':
      return { t: '無人島', d: twOnly(m.seedName) ? `無人島農作：${m.seedName}` : '無人島農作' };
    case 'islandpasture':
      return { t: '無人島', d: '無人島牧場產出' };
    case 'fate':
      return { t: '危命任務', d: twOnly(m.fateName) ? `${m.fateName}（Lv.${m.level || '?'}）` : `危命任務 Lv.${m.level || '?'}` };
    case 'achievement':
      return { t: '成就獎勵', d: '成就獎勵' };
    default: {
      const nm = twOnly(m.typeName);
      return nm ? { t: nm, d: nm } : null;   // 連類型名都不是繁中就不顯示
    }
  }
}

/** 一組條目：去重 → 依 ORDER 排序 → 砍到上限 → 去掉空欄位 */
export function normalizeEntries(list, { max = 8 } = {}) {
  const uniq = [];
  const seen = new Set();
  for (const raw of list) {
    if (!raw) continue;
    /* 名稱內部的「·」一律換成台服官方的「・」（店名、NPC 名、地名多半來自 Teamcraft；2026-10-11）。
       放在這裡是因為分片層與市場頁兩個消費端都只經過這一個出口。 */
    const e = { ...raw, d: officialDots(raw.d), w: raw.w ? officialDots(raw.w) : raw.w };
    const k = `${e.t}|${e.d}|${e.w || ''}`;
    if (seen.has(k)) continue;
    seen.add(k);
    uniq.push(e);
  }
  uniq.sort((a, b) => {
    const ia = ORDER.indexOf(a.t), ib = ORDER.indexOf(b.t);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  // 空的 w／map 不寫出去——前端本來就用 falsy 判斷，留著只是佔體積
  return uniq.slice(0, max).map((e) => {
    const o = { t: e.t, d: e.d };
    if (e.w) o.w = e.w;
    if (e.map != null) o.map = e.map;
    if (e.du && e.du.length) o.du = e.du;   // 副本 id（前端連副本圖鑑）
    if (e.qu && e.qu.length) o.qu = e.qu;   // [[任務 id, 名稱]…]（前端開任務小卡）
    if (e.mob) { o.mob = e.mob; o.x = e.x; o.y = e.y; }   // 掉落的怪與代表座標（製作清單的自採路線用）
    return o;
  });
}
