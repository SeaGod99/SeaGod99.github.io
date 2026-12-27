/* my-targets.js — 「我在各頁標記過的限時目標」的單一來源（2026-12-26）
 *
 * 從 tools/now/ 抽出來的：浮動小窗（tools/overlay/）要列同一批東西，再抄一份就會漂。
 * 這支只做一件事：讀各頁的標記、載需要的資料、把每一項轉成 window-calc 吃的 spec。
 * 不碰畫面、不算時間（那是 window-calc.js 的事）。
 *
 *   import { KEYS, loadTargets } from '../../assets/js/my-targets.js';
 *   const items = await loadTargets({ explog: true });
 *   // [{ key, kind, name, at, xy?, cond, spec, href, horizon?, prio? }]
 *
 *   { openFish: true }  連「沒標記、也還沒釣到」的限時魚一起給（上線行程表用；約 420 種，要載 800KB）。
 *   魚另外帶 mine（是不是自己標的）、bait（釣餌鏈，一段一個清單 [[id, 名稱]…]，清單裡有兩個＝兩種餌都行）、
 *   pre（魚識要先釣的 [[id, 名稱, 幾條]…]）。
 *
 * 前提：頁面在 <repo>/<一層>/<一層>/（資料走 ../../data/），而且先載了 patch-gate.js（window.PatchGate）。
 * 標記的存檔鍵只有下面這一份；別的分頁改了標記時，頁面自己聽 storage 事件重載。
 *
 * ── 刻意沒收的：園藝下次收成 ───────────────────────────────────
 * `ffxiv_gardening_plan` 存的是一份計畫的起算時刻，不是各畦的種植時間，
 * 要算出「下次該收成」得把 gardening.js 的配種鏈與時數邏輯搬過來——又多一份會漂的實作。
 */
import { fmtEtHour } from './window-calc.js';
/* 天氣窗要算得出來，必須先載地圖的天氣表；`weatherKeys()` 把 `fishes.json` 的
   `[{name:'Fog'}]` 轉成本站用的 key（那張對照表是共用的，不要在這裡再抄一份）。 */
import { initWeatherTables, weatherKeys, weatherKeyOfName, WEATHER_INFO, getMapsData } from './eorzea-weather.js';

export const KEYS = {
  fish: 'ffxiv_fishing_targets',
  caught: 'ffxiv_fishing_owned',
  node: 'ffxiv_gathering_tracked',
  explog: 'ffxiv_exploration_log_done',
  weather: 'ffxiv_weather_watch',
  island: 'ffxiv_island_animals_tracked',
};

function readSet(key) {
  try { return new Set(JSON.parse(localStorage.getItem(key) || '[]')); } catch (e) { return new Set(); }
}

const r1 = (n) => Math.round(n * 10) / 10;                       // 遊戲裡的座標只到小數一位，釣場資料是長小數
const xyOf = (c) => (c && c.x != null && c.y != null ? 'X:' + r1(c.x) + ' Y:' + r1(c.y) : '');

export async function loadTargets(opts) {
  const withLog = !opts || opts.explog !== false;
  const openFish = !!(opts && opts.openFish);
  const ITEMS = [];
  const wantFish = readSet(KEYS.fish);
  const caught = openFish ? readSet(KEYS.caught) : null;
  const needFish = openFish || wantFish.size > 0;
  const wantNode = readSet(KEYS.node);
  const wantIsland = new Set([...readSet(KEYS.island)].map(Number));
  /* 探索筆記頁存的是**鍵的陣列**（['id:12', …]，見該頁的 keyOf）。2026-12-26 前這裡當成物件用 id 取值：
     勾過的照樣列成未完成，而陣列有幾個元素，編號 1 起的那幾筆就被當成已完成。兩邊都不報錯。 */
  const doneLog = readSet(KEYS.explog);

  /* 沒標目標魚就不載魚與釣場（約 800KB）、沒追蹤節點就不載採集表（約 200KB）。
     探索筆記**一律要載**：那一類列的是「還沒完成」的，什麼都沒勾的人反而最多（浮動小窗可以關掉這一類，關了就不載）。 */
  const none = Promise.resolve({ data: [] });
  const [fishes, spots, nodes, explog, meta, animals, gItems] = await Promise.all([
    // ⚠ 天氣表沒先載的話，所有看天氣的魚都會落到「算不出時間窗」
    initWeatherTables('../../data/maps.json').then(() => null),
    needFish ? fetch('../../data/fishes.json').then((r) => r.json()) : none,
    needFish ? fetch('../../data/fishing-spots.json').then((r) => r.json()) : none,
    wantNode.size ? fetch('../../data/gathering.json').then((r) => r.json()) : none,
    withLog ? fetch('../../data/exploration-log.json').then((r) => r.json()) : none,
    fetch('../../data/_meta.json').then((r) => r.json()),
    wantIsland.size ? fetch('../../data/island-animals.json').then((r) => r.json()) : none,   // 沒追蹤動物就不載
    wantNode.size ? fetch('../../data/items-gathering.json').then((r) => r.json()) : none,
  ]).then((a) => a.slice(1));
  const gp = meta.gamePatch;
  const spotById = new Map((spots.data || []).map((s) => [s.id, s]));
  // 地圖名取自 initWeatherTables 已經載好的那份（getMapsData **直接回陣列**，不是信封），不要為了名字再抓一次 maps.json
  const mapName = new Map((getMapsData() || []).map((m) => [m.id, m.name]));

  // ── 目標魚 ──────────────────────────────────────────
  const fishName = new Map((fishes.data || []).map((f) => [f.itemId, f.name]));
  for (const f of fishes.data || []) {
    const mine = wantFish.has(f.itemId);
    if (!mine && !(openFish && f.name && !caught.has(f.itemId))) continue;
    if (!PatchGate.released(f.patch, gp)) continue;
    const timed = f.startHour > 0 || f.endHour < 24;
    const wk = weatherKeys(f.weatherSet);
    const pk = weatherKeys(f.previousWeatherSet);
    if (!timed && !wk.length && !pk.length) continue;        // 全天開放＝不必等，不列
    const spot = spotById.get(f.spotId);
    const mapId = spot && spot.coords ? spot.coords.mapId : null;
    const cond = [];
    if (timed) cond.push('ET ' + fmtEtHour(f.startHour) + '–' + fmtEtHour(f.endHour));
    const wxName = (k) => (WEATHER_INFO[k] ? WEATHER_INFO[k].name : k);
    if (wk.length) cond.push('天氣 ' + wk.map(wxName).join('／'));
    if (pk.length) cond.push('前一時段 ' + pk.map(wxName).join('／'));
    ITEMS.push({
      key: 'fish:' + f.itemId, kind: mine ? '🎣 目標魚' : '🎣 還沒釣到', mine, name: f.name, at: f.spotName || '', xy: xyOf(spot && spot.coords),
      cond: cond.join('　'),
      spec: { startHour: f.startHour, endHour: f.endHour,
        weather: { mapId, keys: wk, prevKeys: pk } },
      bait: (f.bait || []).map((b) => (b.alts || [b]).map((x) => [x.itemId, x.name])),
      // 上游把「哪條魚、幾條」塞在同一格 itemId: [5031, 3]
      pre: (f.predators || []).map((p) => [].concat(p.itemId)).filter((p) => fishName.get(p[0])).map((p) => [p[0], fishName.get(p[0]), p[1] || 1]),
      href: '../../tools/fishing/?id=' + encodeURIComponent(f.itemId),
    });
  }

  // ── 追蹤的限時採集節點 ──────────────────────────────
  const gName = new Map(gItems.data || []);
  for (const n of nodes.data || []) {
    if (!wantNode.has(n.id)) continue;
    if (!n.spawns || !n.spawns.length) continue;
    // 列採得到什麼，不是「良材 Lv50」——同一種採集點有上百個。查不到名字＝台服未開放（採集頁整個節點也不列）
    const got = (n.items || []).map((i) => gName.get(i)).filter(Boolean);
    if (!got.length) continue;
    ITEMS.push({
      key: 'node:' + n.id, kind: '⛏️ 追蹤節點',
      name: got.join('、'), xy: xyOf(n.coords),
      at: n.coords ? (mapName.get(n.coords.mapId) || '') : '',      // gathering.json 只有 mapId，沒有地名
      // ⚠ `duration` 的單位是 **ET 分鐘**（120／180／240），不是小時
      cond: (n.typeName || '節點') + ' Lv' + (n.level || '?') + '　ET ' + n.spawns.map((h) => h + ':00').join('／') + ' 開，持續 ' +
        ((n.duration || 0) / 60) + ' 小時',
      spec: { spawns: n.spawns, duration: n.duration },
      href: '../../tools/gathering/',
    });
  }

  // ── 追蹤的無人島動物（2026-12-13）──────────────────
  /* 無人島頁的 ⭐。spec 的組法要與 tools/island/index.html 的 specOf() 一致：
     時段的 endHour 0＝到午夜（要傳 24）、天氣名轉鍵（weatherKeyOfName，舊名新名都認得）、地圖固定無名島 772。
     天氣名有任何一個對不到鍵就不列——當成「只看時段」會算出錯的時間。 */
  for (const a of animals.data || []) {
    if (!wantIsland.has(a.id) || !a.name || a.obsMissing) continue;
    if (!a.spawn && !a.weather) continue;                    // 常駐：不必等
    const keys = (a.weather || []).map(weatherKeyOfName);
    if (keys.some((k) => !k)) continue;
    const wxName = (k) => (WEATHER_INFO[k] ? WEATHER_INFO[k].name : k);
    const pad = (h) => String(h).padStart(2, '0');
    const cond = [];
    if (a.spawn) cond.push('ET ' + pad(a.spawn.startHour) + ':00–' + pad(a.spawn.endHour) + ':00');
    if (keys.length) cond.push('天氣 ' + keys.map(wxName).join('／'));
    ITEMS.push({
      key: 'island:' + a.id, kind: '🐾 無人島動物', name: a.name,
      at: '無名島', xy: xyOf(a.coords),
      cond: cond.join('　'),
      spec: { startHour: a.spawn ? a.spawn.startHour : 0, endHour: a.spawn ? (a.spawn.endHour || 24) : 24,
        weather: { mapId: 772, keys, prevKeys: [] } },
      horizon: 1200,     // 最稀有的空窗 5.7 天（tools/island 的 AN_HORIZON 同值）
      href: '../../tools/island/?t=an&an=' + encodeURIComponent(a.name),
    });
  }

  // ── 未完成且限時的探索筆記 ──────────────────────────
  /* 這一類與前兩類的語意不同：探索筆記沒有「標記為目標」的概念，只有完成／未完成。
     所以列的是「還沒完成 ＋ 有時間窗」的，並在標籤上寫明，不要讓人以為是自己標的。 */
  /* ⚠ **同一個時窗的探索筆記要合併成一列。** 全新的瀏覽器有 82 條未完成且限時的，
     而且絕大多數共用 ET 8:00–11:00 這個窗——逐條列會變成 20 幾列長得一樣的東西，
     把使用者真正標記的魚與節點壓到畫面外（實測第一版就是這樣）。
     合併之後每個窗只有一列，而且更貼近實際玩法：時間到了一次去做好幾個。 */
  const logByWindow = new Map();
  for (const e of explog.data || []) {
    if (doneLog.has('id:' + e.id)) continue;
    if (e.timeStart == null || e.timeEnd == null) continue;
    if (!PatchGate.released(e.patch, gp)) continue;
    const k = e.timeStart + '-' + e.timeEnd;
    if (!logByWindow.has(k)) logByWindow.set(k, { s: e.timeStart, e: e.timeEnd, list: [] });
    logByWindow.get(k).list.push(e);
  }
  // ── 訂閱的天氣目標 ──────────────────────────────────
  /* 天氣頁的 ⭐ 訂閱。**存的是天氣鍵不是顯示字串**，所以這裡用 WEATHER_INFO 轉名字；
     地圖名靠 maps.json（天氣表已經載過了）。純天氣的 spec——不限時段，
     `window-calc` 本來就支援（`startHour/endHour` 給 0/24 等於不限時）。 */
  {
    let list = [];
    try {
      const raw = JSON.parse(localStorage.getItem(KEYS.weather) || '[]');
      if (Array.isArray(raw)) list = raw;
    } catch (e) {}
    for (const w of list) {
      const zone = Number(w && w.zone);
      const keys = (w && Array.isArray(w.w) ? w.w : []).filter(Boolean);
      if (!zone || !keys.length) continue;
      const prevKeys = w.prev ? [w.prev] : [];
      const wxName = (k) => (WEATHER_INFO[k] ? WEATHER_INFO[k].name : k);
      ITEMS.push({
        key: 'wx:' + zone + ':' + keys.join(',') + ':' + (w.prev || ''), kind: '🌦️ 天氣目標',
        name: keys.map(wxName).join('／'),
        at: mapName.get(zone) || ('地圖 ' + zone),
        cond: prevKeys.length ? '前一時段 ' + prevKeys.map(wxName).join('／') : '',
        spec: { startHour: 0, endHour: 24, weather: { mapId: zone, keys, prevKeys } },
        href: '../../tools/weather/?zone=' + zone + '&w=' + encodeURIComponent(keys.join(',')) +
          (w.prev ? '&prev=' + encodeURIComponent(w.prev) : ''),
      });
    }
  }

  for (const g of logByWindow.values()) {
    const zones = [...new Set(g.list.map((x) => x.zone).filter(Boolean))];
    ITEMS.push({
      key: 'log:' + g.s + '-' + g.e, kind: '🔭 未完成探索筆記', prio: 1,
      name: g.list.length + ' 處未完成',
      at: zones.slice(0, 3).join('、') + (zones.length > 3 ? ' 等 ' + zones.length + ' 區' : ''),
      cond: 'ET ' + g.s + ':00–' + (g.e % 24) + ':59',
      /* ⚠ **`timeEnd` 是「含該小時」**：探索筆記頁把 17–17 顯示成 `ET 17:00–17:59`
         （見 `collections/exploration-log/index.html` 的 `fmtTime()`）。
         window-calc 的 `endHour` 是開區間，所以要 +1——
         直接傳 `timeEnd` 的話：17–17 變成零長度視窗（算出來是「開著但剩 272 小時」這種鬼東西），
         8–11 則每次都少算一小時。兩種都不會報錯。 */
      spec: { startHour: g.s, endHour: g.e + 1, weather: { mapId: null, keys: [], prevKeys: [] } },
      href: '../../collections/exploration-log/',
    });
  }
  return ITEMS;
}
