// zone-data.js — 地圖待辦：把六個追蹤頁的資料改用「地圖」重新分組（純函式，node 可直接測）
//
// 每一類的三件事都要與它自己的追蹤頁一字不差，錯了都不報錯、只會數字不對或勾了沒反應：
//   ① 收錄規則（哪些條目算數）——少一條過濾，「還缺」就永遠清不完
//   ② 存檔鍵的 storageKey
//   ③ 鍵的**型別**：討伐／採集／釣魚存的是數字，風脈泉／探索筆記／幻卡存的是字串。
//      追蹤頁用 Set.has(鍵) 比，寫進 "4905" 的話釣魚頁認不得 4905。
// 三件事都由 scripts/validate-zone.mjs 拿各頁的原始碼逐項對。
//
// 這裡不另外產生衍生檔：六份資料本來就在前端，改版重建後這頁自動跟上，不必多跑一支。

import { weatherKeys } from '../../assets/js/eorzea-weather.js';
import { fmtEtHour } from '../../assets/js/window-calc.js';

/** 六類。color 是 tokens.css 的變數；unit＝數量單位；done＝勾起來之後叫什麼 */
export const CATS = [
  { id: 'ac', icon: '🌬️', name: '風脈泉',   unit: '個', done: '已解鎖', sk: 'ffxiv_aether_currents_unlocked', color: 'var(--green)',  page: 'tools/aether-currents/' },
  { id: 'ex', icon: '🔭', name: '探索筆記', unit: '處', done: '已完成', sk: 'ffxiv_exploration_log_done',      color: 'var(--purple)', page: 'collections/exploration-log/' },
  { id: 'hl', icon: '🗡️', name: '討伐筆記', unit: '種', done: '已討伐', sk: 'ffxiv_hunting_log_done',          color: 'var(--red)',    page: 'collections/hunting-log/' },
  { id: 'tt', icon: '🃏', name: '幻卡對戰', unit: '張', done: '已取得', sk: 'ffxiv_triadcards_owned',          color: 'var(--gold)',   page: 'collections/triple-triad/' },
  { id: 'ga', icon: '⛏️', name: '採集',     unit: '件', done: '已採集', sk: 'ffxiv_gathering_items_owned',     color: 'var(--orange)', page: 'tools/gathering-log/' },
  { id: 'fi', icon: '🎣', name: '釣魚',     unit: '種', done: '已釣',   sk: 'ffxiv_fishing_owned',             color: 'var(--blue)',   page: 'tools/fishing/' },
];

/** 碎晶／水晶／晶簇：採集紀錄頁不列（tools/gathering-log 的 CRYSTAL_IDS） */
const isCrystal = (id) => id >= 2 && id <= 19;

const pad = (h) => String(h).padStart(2, '0');
const hm = (h) => fmtEtHour(h).padStart(5, '0');      // 魚的時段有 23.5、1.0833 這種，不能直接接 ':00'

/**
 * @param d { maps, aether, explog, hunting, triad, nodes, gatherItems, fishes, spots, released(patch) }
 *          除 released 外都是資料檔的陣列（aether 是 zones[]、gatherItems 是 [[id, 名稱]]）
 * @returns { zones: [{ map, rows }]（依地圖編號）, unplaced: { 類別: 件數 } }
 *   row  = { id, cat, name, meta, x, y, href?, spec?, units: [{ k, n, cond?, spec?, href? }] }
 *   spec = window-calc 的時間窗（沒有＝隨時可做）
 */
export function buildZones(d) {
  const mapById = new Map(d.maps.map((m) => [m.id, m]));
  const zones = new Map();
  const placed = {}, all = {};
  for (const c of CATS) { placed[c.id] = new Set(); all[c.id] = new Set(); }

  const add = (mapId, row) => {
    row.units.forEach((u) => all[row.cat].add(u.k));
    const map = mapById.get(mapId);
    if (!map || !map.name || !row.units.length) return;
    row.units.forEach((u) => placed[row.cat].add(u.k));
    if (!zones.has(mapId)) zones.set(mapId, { map, rows: [] });
    zones.get(mapId).rows.push(row);
  };

  // ── 風脈泉 ── 任務型的接取點可能在別張圖（9 個），放在「人要去的那張圖」，並註明是哪一區的
  for (const z of d.aether) {
    for (const c of z.currents || []) {
      const quest = c.type === 'quest';
      const at = c.coords || {};
      const qn = quest ? String(c.questName || '').replace(/[\uE000-\uF8FF]/g, '').trim() : '';
      add(at.mapId, {
        id: 'ac:' + c.id, cat: 'ac', x: at.x, y: at.y,
        name: quest ? (qn || '任務') : '野外風脈泉',
        meta: [quest ? '任務接取點' : '', at.mapId !== z.mapId ? '算在' + z.zone : ''].filter(Boolean),
        href: quest && c.questId ? 'tools/quest-finder/?id=' + c.questId : null,
        units: [{ k: 'ac:' + c.id }],
      });
    }
  }

  // ── 探索筆記 ── timeEnd 是**含該小時**（17–17＝17:00–17:59），window-calc 的 endHour 是開區間，所以 +1
  for (const e of d.explog) {
    if (!d.released(e.patch)) continue;
    const timed = e.timeStart != null && e.timeEnd != null;
    add(e.coords && e.coords.mapId, {
      id: 'ex:' + e.id, cat: 'ex', x: e.coords && e.coords.x, y: e.coords && e.coords.y,
      name: e.name,
      meta: [e.trigger, timed ? 'ET ' + pad(e.timeStart) + ':00–' + pad(e.timeEnd % 24) + ':59' : ''].filter(Boolean),
      spec: timed ? { startHour: e.timeStart, endHour: e.timeEnd + 1 } : null,
      units: [{ k: 'id:' + e.id }],
    });
  }

  // ── 討伐筆記 ── 一隻怪可能有三個出沒地，三張圖都列；同一隻被幾個職業引用就併成一列
  {
    const mobs = new Map();
    for (const g of d.hunting) for (const e of g.entries) for (const t of e.targets) {
      if (!mobs.has(t.baseId)) mobs.set(t.baseId, { t, want: new Map(), lv: t.at && t.at.level });
      const w = mobs.get(t.baseId).want;
      w.set(g.key, { key: g.key, name: g.name, count: Math.max(t.count, w.has(g.key) ? w.get(g.key).count : 0) });
    }
    for (const { t, want, lv } of mobs.values()) {
      const byMap = new Map();
      for (const z of t.zones) {
        const o = byMap.get(z.mapId) || { spots: [], x: null, y: null };
        if (z.spot) o.spots.push(z.spot);
        if (o.x == null && z.x != null) { o.x = z.x; o.y = z.y; }
        byMap.set(z.mapId, o);
      }
      for (const [mapId, o] of byMap) {
        add(mapId, {
          id: 'hl:' + t.baseId, cat: 'hl', x: o.x, y: o.y, name: t.name,
          meta: [[...want.values()].map((w) => w.name + ' ×' + w.count).join('、'), [...new Set(o.spots)].join('、'), lv ? 'Lv' + lv : ''].filter(Boolean),
          groups: [...want.keys()],
          units: [{ k: t.baseId }],
        });
      }
    }
  }

  // ── 幻卡 ── 只認「NPC對戰」（打贏拿得到）；「NPC牌組」只是對手手上有這張卡，不是取得管道
  {
    const npcs = new Map();
    for (const c of d.triad) {
      if (!c.name || !d.released(c.patch)) continue;
      for (const s of c.sources || []) {
        if (s.type !== 'NPC對戰') continue;
        const at = s.location || {};
        const key = s.npcId + '@' + at.mapId;
        if (!npcs.has(key)) npcs.set(key, { s, at, units: new Map() });
        npcs.get(key).units.set(c.id, { k: 'id:' + c.id, n: c.name });
      }
    }
    for (const { s, at, units } of npcs.values()) {
      add(at.mapId, {
        id: 'tt:' + s.npcId, cat: 'tt', x: at.x, y: at.y, name: s.npcName || '對戰 NPC',
        meta: [s.fee ? '挑戰費 ' + s.fee + ' 金碟幣' : '', (s.rules || []).join('、')].filter(Boolean),
        units: [...units.values()].sort((a, b) => +a.k.slice(3) - +b.k.slice(3)),
      });
    }
  }

  // ── 採集 ── duration 的單位是 **ET 分鐘**
  {
    const nameOf = new Map(d.gatherItems.map((r) => [r[0], r[1]]));
    const keep = (id) => nameOf.has(id) && !isCrystal(id);
    for (const n of d.nodes) {
      const ids = [...new Set([...(n.items || []), ...(n.hiddenItems || [])])].filter(keep);
      const timed = n.spawns && n.spawns.length && n.duration;
      const at = n.coords || {};
      add(at.mapId, {
        id: 'ga:' + n.id, cat: 'ga', x: at.x, y: at.y,
        name: (n.typeName || '採集點') + ' Lv' + (n.level || '?'),
        meta: [n.job, timed ? 'ET ' + n.spawns.map((h) => pad(h) + ':00').join('／') + ' 起 ' + n.duration / 60 + ' 小時' : ''].filter(Boolean),
        spec: timed ? { spawns: n.spawns, duration: n.duration } : null,
        units: ids.map((id) => ({ k: id, n: nameOf.get(id) })),
      });
    }
  }

  // ── 釣魚 ── 一個釣場一列；看時段或天氣的魚各自帶時間窗
  {
    const fishById = new Map();
    for (const f of d.fishes) if (f.name && f.name !== f.nameEn && d.released(f.patch)) fishById.set(f.itemId, f);
    fishById.forEach((f) => all.fi.add(f.itemId));
    for (const s of d.spots) {
      const at = s.coords || {};
      const units = [...new Set(s.fishes || [])].map((id) => fishById.get(id)).filter(Boolean).map((f) => {
        const timed = f.startHour > 0 || f.endHour < 24;
        const keys = weatherKeys(f.weatherSet), prevKeys = weatherKeys(f.previousWeatherSet);
        const u = { k: f.itemId, n: f.name };
        if (timed || keys.length || prevKeys.length) {
          u.spec = { startHour: f.startHour, endHour: f.endHour, weather: { mapId: at.mapId, keys, prevKeys } };
          u.time = timed ? 'ET ' + hm(f.startHour) + '–' + hm(f.endHour) : '';
          u.href = 'tools/fishing/?id=' + f.itemId;
        }
        return u;
      });
      add(at.mapId, { id: 'fi:' + s.id, cat: 'fi', x: at.x, y: at.y, name: s.name, meta: [], units });
    }
  }

  const order = new Map(CATS.map((c, i) => [c.id, i]));
  const list = [...zones.values()].sort((a, b) => a.map.id - b.map.id);
  for (const z of list) {
    /* 順序固定（類別 → 原本的編號）：這是一邊跑圖一邊看的清單，排序鍵不可以是會變的值（知識庫 §3.19）。
       圖上的編號 no 也因此固定，勾掉一項不會讓其他的號碼跳掉。 */
    z.rows = z.rows.map((r, i) => [r, i]).sort((a, b) => order.get(a[0].cat) - order.get(b[0].cat) || a[1] - b[1]).map((r) => r[0]);
    let no = 0;
    for (const r of z.rows) r.no = r.x != null && r.y != null ? ++no : null;
  }
  const unplaced = {};
  for (const c of CATS) unplaced[c.id] = [...all[c.id]].filter((k) => !placed[c.id].has(k)).length;
  return { zones: list, unplaced };
}

/**
 * 一張圖各類別的「共幾個、還缺幾個」。同一件採集品在三個採集點都有，只算一件。
 * @param has (sk, key) → boolean
 */
export function countZone(zone, has, rowOk = () => true) {
  const out = {};
  for (const c of CATS) {
    const keys = new Set();
    for (const r of zone.rows) if (r.cat === c.id && rowOk(r)) r.units.forEach((u) => keys.add(u.k));
    let need = 0;
    keys.forEach((k) => { if (!has(c.sk, k)) need++; });
    out[c.id] = { all: keys.size, need };
  }
  return out;
}

/** 遊戲座標 → 底圖上的百分比（與 map-modal／map-explorer 同一條式子） */
export const coordPct = (c, sizeFactor) =>
  Math.max(0, Math.min(100, ((c - 1) * ((sizeFactor || 100) / 100)) / 41 * 100));
