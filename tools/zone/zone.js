// zone.js — 地圖待辦的畫面。資料分組在 zone-data.js（純函式），這裡只管 DOM。
//
// 勾選寫回的是**各追蹤頁自己的進度**（CollectionOwned.mark），這頁沒有另外一份存檔：
// 在這裡勾 = 在那頁勾。自己的 localStorage 只有一個偏好 key（看哪幾類、只列還缺的、哪個職業的討伐筆記）。
//
// 勾掉一項時**不重排、不把那一列抽走**（只變淡）：這是一邊跑圖一邊看的清單，列跑掉會找不到剛剛看到哪。
// 「只列還缺的」因此是進到這張圖的當下決定一次，換圖或重按篩選才重新算。

import { CATS, buildZones, countZone, coordPct } from './zone-data.js';
import { nextWindows, statusOf, etMinuteOf, fmtEtHour } from '../../assets/js/window-calc.js';
import { getWeatherAt, getWeatherTable, WEATHER_INFO, WEATHER_PERIOD, periodStart } from '../../assets/js/eorzea-weather.js';

export const PREF_KEY = 'ffxiv_zone_prefs';
const CAT = Object.fromEntries(CATS.map((c) => [c.id, c]));

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const wxName = (k) => (WEATHER_INFO[k] ? WEATHER_INFO[k].name : k);

export function fmtWait(secs) {
  if (!isFinite(secs)) return '—';
  if (secs < 60) return secs + ' 秒';
  const m = Math.floor(secs / 60), h = Math.floor(m / 60), day = Math.floor(h / 24);
  if (day > 0) return day + ' 天 ' + (h % 24) + ' 小時';
  if (h > 0) return h + ' 小時 ' + (m % 60) + ' 分';
  return m + ' 分';
}

/**
 * @param host 掛載點
 * @param o    { data, win, base = '../../', now = Date.now, loadShop(mapId) → Promise<分片|null>, shopMaps: Set<mapId> }
 *             data 直接傳給 buildZones()；天氣表要先載好（initWeatherTables）
 */
export function mountZone(host, o) {
  const win = o.win || window, doc = host.ownerDocument;
  const base = o.base || '../../';
  const now = o.now || Date.now;
  const Owned = win.CollectionOwned;
  const fold = (s) => (win.SGT_fold ? win.SGT_fold(s) : String(s == null ? '' : s).toLowerCase());

  const { zones, unplaced } = buildZones(o.data);
  const byId = new Map(zones.map((z) => [z.map.id, z]));
  const hlGroups = o.data.hunting.map((g) => ({ key: g.key, name: g.name }));

  // ── 偏好 ──────────────────────────────────────────────
  const pref = { off: [], need: true, hl: '' };
  try {
    const p = JSON.parse(win.localStorage.getItem(PREF_KEY) || '{}') || {};
    if (Array.isArray(p.off)) pref.off = p.off.filter((x) => CAT[x]);
    if (p.need === false) pref.need = false;
    if (hlGroups.some((g) => g.key === p.hl)) pref.hl = p.hl;
  } catch (e) {}
  const savePref = () => { try { win.localStorage.setItem(PREF_KEY, JSON.stringify(pref)); } catch (e) {} };
  const catOn = (id) => pref.off.indexOf(id) < 0;
  const rowOk = (r) => r.cat !== 'hl' || !pref.hl || r.groups.indexOf(pref.hl) >= 0;

  let cur = null;              // 目前這張圖（zones 的一筆），null＝地圖清單
  let query = '';
  let snap = Owned.snapshot();
  let hidden = new Set();      // 進到這張圖時就已經有的（'類別|鍵'）；只列還缺的時不列
  const winCache = new Map();  // 時間窗：算一次用到那一窗結束，不要每秒重掃 700 個天氣週期
  let live = [];               // [{ el, id, spec }] 目前畫面上會跳動的格子
  const has = (sk, k) => snap.has(sk, k);

  host.innerHTML =
    '<div class="z-ctl">' +
      '<div class="z-cats" role="group" aria-label="要看哪幾類"></div>' +
      '<div class="z-opts">' +
        '<button type="button" class="z-tog" data-need aria-pressed="false">只列還缺的</button>' +
        '<label class="z-hl">討伐筆記 <select data-hl><option value="">全部職業</option>' +
          hlGroups.map((g) => '<option value="' + esc(g.key) + '">' + esc(g.name) + '</option>').join('') + '</select></label>' +
      '</div>' +
    '</div>' +
    '<div class="z-main"></div>';
  const $ = (s) => host.querySelector(s);
  const main = $('.z-main');
  $('[data-hl]').value = pref.hl;

  // ── 控制列 ────────────────────────────────────────────
  function drawCats() {
    const sum = Object.fromEntries(CATS.map((c) => [c.id, 0]));
    if (cur) { const c = countZone(cur, has, rowOk); CATS.forEach((x) => { sum[x.id] = c[x.id].all ? c[x.id].need : null; }); }   // null＝這張圖沒有這一類
    else {
      // 全部地圖：同一件採集品在五張圖都有也只算一件
      const seen = new Set();
      for (const z of zones) for (const r of z.rows) if (rowOk(r)) for (const u of r.units) {
        const id = r.cat + '|' + u.k;
        if (!seen.has(id)) { seen.add(id); if (!has(CAT[r.cat].sk, u.k)) sum[r.cat]++; }
      }
    }
    const box = $('.z-cats');
    if (!box.children.length) {
      box.innerHTML = CATS.map((c) => '<button type="button" class="z-cat" data-cat="' + c.id + '" style="--c:' + c.color + '">' +
        '<span aria-hidden="true">' + c.icon + '</span> ' + c.name + ' <b></b></button>').join('');
    }
    CATS.forEach((c, i) => {
      const b = box.children[i];
      b.setAttribute('aria-pressed', catOn(c.id) ? 'true' : 'false');
      b.querySelector('b').textContent = sum[c.id] == null ? '—' : sum[c.id];
      b.title = sum[c.id] == null ? '這張圖沒有' + c.name : (cur ? '這張圖' : '全部地圖') + '還缺 ' + sum[c.id] + ' ' + c.unit;
    });
    $('[data-need]').setAttribute('aria-pressed', pref.need ? 'true' : 'false');
    $('.z-hl').hidden = !catOn('hl');
  }

  // ── 地圖清單 ──────────────────────────────────────────
  const OT = win.OfficialTerms;
  function groupOf(m) {
    if (m.type === 'instance' || m.type === 'dungeon' || !m.patch) return '副本與特殊區域';
    return (OT && OT.expansionLabel(m.patch)) || String(m.patch);
  }

  function tileHtml(z) {
    const c = countZone(z, has, rowOk);
    const on = CATS.filter((x) => catOn(x.id) && c[x.id].all);
    if (!on.length) return '';
    const need = on.reduce((n, x) => n + c[x.id].need, 0);
    if (pref.need && !need) return '';
    return '<a class="z-tile' + (need ? '' : ' full') + '" href="?m=' + z.map.id + '" data-m="' + z.map.id + '">' +
      '<span class="z-tname">' + esc(z.map.name) + '</span>' +
      '<span class="z-treg">' + esc(z.map.region || '') + '</span>' +
      '<span class="z-tneed">' + (need ? '還缺 <b>' + need + '</b>' : '✓ 都有了') + '</span>' +
      '<span class="z-tcats">' + on.filter((x) => c[x.id].need).map((x) =>
        '<span title="' + x.name + '還缺 ' + c[x.id].need + ' ' + x.unit + '"><i aria-hidden="true">' + x.icon + '</i><span class="sr">' + x.name + '</span> ' + c[x.id].need + '</span>').join('') + '</span></a>';
  }

  function drawList() {
    live = [];
    const q = fold(query.trim());
    const groups = new Map();
    for (const z of zones) {
      if (q && ![z.map.name, z.map.region, z.map.nameEn].some((s) => s && fold(s).indexOf(q) >= 0)) continue;
      const h = tileHtml(z);
      if (!h) continue;
      const g = groupOf(z.map);
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(h);
    }
    const tail = '副本與特殊區域';
    const names = [...groups.keys()].filter((g) => g !== tail).concat(groups.has(tail) ? [tail] : []);
    const body = names.map((g) => '<section class="z-sec"><h2 class="z-gname">' + esc(g) + ' <span>' + groups.get(g).length + ' 張</span></h2>' +
      '<div class="z-tiles">' + groups.get(g).join('') + '</div></section>').join('');
    const empty = q ? '沒有叫「' + esc(query.trim()) + '」的地圖，或那張圖沒有選取的類別。'
      : CATS.every((c) => !catOn(c.id)) ? '六類都關掉了，在上面點開想看的類別。'
      : '選取的類別都完成了 ✓　想看已完成的地圖，把「只列還缺的」關掉。';
    let box = main.querySelector('.z-list');
    if (!box) {
      main.innerHTML = '<div class="z-searchrow"><input class="z-search" type="search" autocomplete="off" aria-label="搜尋地圖或地區" placeholder="搜尋地圖或地區…"></div><div class="z-list"></div>';
      box = main.querySelector('.z-list');
      main.querySelector('.z-search').value = query;
    }
    box.innerHTML = body || '<p class="z-empty">' + empty + '</p>';
  }

  // ── 一張圖 ────────────────────────────────────────────
  const uid = (cat, k) => cat + '|' + k;
  const shown = (r) => catOn(r.cat) && rowOk(r) && (!pref.need || r.units.some((u) => !hidden.has(uid(r.cat, u.k))));

  function condText(u) {
    const w = u.spec.weather || {};
    return [u.time, (w.keys || []).length ? '天氣 ' + w.keys.map(wxName).join('／') : '',
      (w.prevKeys || []).length ? '前一時段 ' + w.prevKeys.map(wxName).join('／') : ''].filter(Boolean).join('・');
  }

  function rowHtml(r) {
    const c = CAT[r.cat];
    const no = '<span class="z-no" style="--c:' + c.color + '"' + (r.no ? ' title="地圖上的 ' + r.no + ' 號"' : ' title="沒有座標"') + '>' + (r.no || '–') + '</span>';
    const flag = r.no ? '/coord ' + r.x.toFixed(1) + ' ' + r.y.toFixed(1) + ' ' + cur.map.name : '';
    const coord = r.no ? '<button type="button" class="z-coord" data-flag="' + esc(flag) + '" title="複製 ' + esc(flag) + '，貼進遊戲聊天欄會標在地圖上"><span>X ' +
      r.x.toFixed(1) + '</span> <span>Y ' + r.y.toFixed(1) + '</span></button>' : '';
    const meta = r.meta.map(esc).join('・');
    const lv = r.spec ? '<span class="z-live" data-live="' + esc(r.id) + '"></span>' : '';
    if (!r.units[0].n) {        // 一列就是一項：整列是核取方塊
      const link = r.href ? '<a class="z-link" href="' + base + esc(r.href) + '">任務</a>' : '';
      return '<div class="z-row" data-row="' + esc(r.id) + '">' + '<label class="z-pick"><input type="checkbox" data-cat="' + r.cat + '" data-k="' + esc(r.units[0].k) + '">' + no +
        '<span class="z-txt"><span class="z-name">' + esc(r.name) + '</span>' + (meta ? '<span class="z-meta">' + meta + '</span>' : '') + lv + '</span></label>' + link + coord + '</div>';
    }
    const units = r.units.filter((u) => !pref.need || !hidden.has(uid(r.cat, u.k)));
    const timed = units.filter((u) => u.spec);
    return '<div class="z-row multi" data-row="' + esc(r.id) + '">' + no + '<div class="z-txt"><span class="z-name">' + esc(r.name) + '</span>' +
      '<span class="z-meta">' + (meta ? meta + '・' : '') + '<span data-cnt></span></span>' + lv +
      '<div class="z-chips">' + units.map((u) => '<button type="button" class="z-chip" aria-pressed="false" data-cat="' + r.cat + '" data-k="' + esc(u.k) + '">' + esc(u.n) + '</button>').join('') + '</div>' +
      (timed.length ? '<ul class="z-timed">' + timed.map((u) => '<li data-cat="' + r.cat + '" data-of="' + esc(u.k) + '"><a href="' + base + esc(u.href) + '">' + esc(u.n) + '</a> ' +
        esc(condText(u)) + ' <span class="z-live" data-live="' + esc(r.id + '/' + u.k) + '"></span></li>').join('') + '</ul>' : '') +
      '</div>' + coord + '</div>';
  }

  function secHtml(c) {
    const rows = cur.rows.filter((r) => r.cat === c.id && rowOk(r));
    if (!rows.length || !catOn(c.id)) return '';
    const vis = rows.filter(shown);
    return '<section class="z-sec" data-sec="' + c.id + '" style="--c:' + c.color + '"><div class="z-shead"><h3><span aria-hidden="true">' + c.icon + '</span> ' + c.name + '</h3>' +
      '<span class="z-scnt"></span><a href="' + base + c.page + '">開啟追蹤頁</a></div>' +
      (vis.length ? vis.map(rowHtml).join('') : '<p class="z-done">✓ 這張圖的' + c.name + '都完成了</p>') + '</section>';
  }

  function drawMap() {
    const m = cur.map;
    const col = m.type === 'housing' ? '' : m.region && m.region !== m.name ? m.region : '';
    const i = zones.indexOf(cur);
    main.innerHTML =
      '<div class="z-head"><a class="z-back" href="./" data-back>← 全部地圖</a><h2 class="z-title" tabindex="-1">' + esc(m.name) + '</h2>' +
        (col ? '<span class="z-treg">' + esc(col) + '</span>' : '') +
        '<span class="z-step"><button type="button" data-step="-1"' + (i ? '' : ' disabled') + ' aria-label="上一張地圖">‹</button>' +
        '<button type="button" data-step="1"' + (i < zones.length - 1 ? '' : ' disabled') + ' aria-label="下一張地圖">›</button></span></div>' +
      '<div class="z-info"><span class="z-wx" data-wx></span><span data-shop></span></div>' +
      '<nav class="xl" data-xl="map" data-id="' + m.id + '" data-here="zone shops"></nav>' +   // 同一張圖的狩獵、FATE、小地名、天氣（cross-links.js 補內容）；商店上面那行已經有，還帶收藏缺口
      '<div class="z-cols"><div class="z-mapcol"><div class="z-canvas"><div class="z-pins"></div></div></div><div class="z-rows"></div></div>';
    const img = doc.createElement('img');
    img.alt = m.name + '的地圖'; img.width = 1024; img.height = 1024;
    img.src = base + String((m.image && m.image.local) || '').replace(/^\//, '');
    img.addEventListener('error', () => {
      if (img.dataset.retry || !(m.image && m.image.url)) { $('.z-canvas').classList.add('noimg'); img.remove(); return; }
      img.dataset.retry = '1'; img.src = m.image.url;
    });
    $('.z-canvas').insertBefore(img, $('.z-pins'));
    drawRows();
    drawShop();
  }

  function drawRows() {
    const box = $('.z-rows');
    const html = CATS.map(secHtml).join('');
    box.innerHTML = html || '<p class="z-empty">' + (CATS.every((c) => !catOn(c.id)) ? '六類都關掉了，在上面點開想看的類別。' : '這張圖沒有選取的類別。') + '</p>';
    const sf = cur.map.sizeFactor;
    $('.z-pins').innerHTML = cur.rows.filter((r) => r.no && shown(r)).map((r) =>
      '<span class="z-pin ' + r.cat + '" data-pin="' + esc(r.id) + '" title="' + r.no + '　' + esc(r.name) + '" style="left:' + coordPct(r.x, sf).toFixed(2) + '%;top:' + coordPct(r.y, sf).toFixed(2) + '%">' + r.no + '</span>').join('');
    const spec = new Map();
    for (const r of cur.rows) { if (r.spec) spec.set(r.id, r.spec); for (const u of r.units) if (u.spec) spec.set(r.id + '/' + u.k, u.spec); }
    live = [...box.querySelectorAll('[data-live]')].map((el) => ({ el, id: el.dataset.live, spec: spec.get(el.dataset.live) }));
    paint();
    tick();
  }

  /* 勾選狀態與數字：就地改，不重建（焦點、捲動位置、正在看的那一列都不動） */
  function paint() {
    if (!cur) return;
    const on = (el) => has(CAT[el.dataset.cat].sk, el.dataset.k);
    host.querySelectorAll('.z-rows input[data-k]').forEach((el) => { el.checked = on(el); });
    host.querySelectorAll('.z-chip').forEach((el) => { el.setAttribute('aria-pressed', on(el) ? 'true' : 'false'); });
    host.querySelectorAll('.z-timed li').forEach((el) => { el.hidden = has(CAT[el.dataset.cat].sk, el.dataset.of); });
    const n = countZone(cur, has, rowOk);
    host.querySelectorAll('[data-sec]').forEach((el) => {
      const c = CAT[el.dataset.sec], x = n[c.id];
      el.querySelector('.z-scnt').textContent = x.need ? '還缺 ' + x.need + '／' + x.all + ' ' + c.unit : '✓ ' + x.all + ' ' + c.unit + '全部' + c.done;
    });
    for (const r of cur.rows) {
      const got = r.units.filter((u) => has(CAT[r.cat].sk, u.k)).length, done = got === r.units.length;
      const row = main.querySelector('[data-row="' + r.id + '"]'), pin = main.querySelector('[data-pin="' + r.id + '"]');
      if (row) {
        row.classList.toggle('done', done);
        const cnt = row.querySelector('[data-cnt]');
        if (cnt) cnt.textContent = CAT[r.cat].done + ' ' + got + '／' + r.units.length;
      }
      if (pin) pin.classList.toggle('done', done);
    }
    drawCats();
  }

  // ── 每秒：時間窗與天氣 ─────────────────────────────────
  function winOf(id, spec, t) {
    const c = winCache.get(id);
    if (c && c.length && t < c[0].we) return c;
    const w = nextWindows(spec, t, { max: 1 });
    winCache.set(id, w);
    return w;
  }
  const setText = (el, s) => { if (el.textContent !== s) el.textContent = s; };
  function tick() {
    if (!cur) return;
    const t = now();
    for (const l of live) {
      const st = statusOf(winOf(l.id, l.spec, t), t);
      l.el.className = 'z-live ' + st.state;
      setText(l.el, st.state === 'open' ? '現在可以，剩 ' + fmtWait(st.secsLeft)
        : st.state === 'none' ? '算不出下次時間'
        : fmtWait(st.secsLeft) + '後（ET ' + fmtEtHour(etMinuteOf(st.window.ws + 500) / 60).padStart(5, '0') + '）');
    }
    const wx = $('[data-wx]');
    if (wx) {
      const tb = getWeatherTable(cur.map.id);
      if (!tb || tb.length < 2) { setText(wx, ''); return; }
      const p = periodStart(t), a = getWeatherAt(cur.map.id, p), b = getWeatherAt(cur.map.id, p + WEATHER_PERIOD);
      const left = fmtWait(Math.round((p + WEATHER_PERIOD - t) / 1000));
      setText(wx, '天氣 ' + wxName(a) + '，' + left + '後' + (a === b ? '仍是' : '轉為') + wxName(b));
    }
  }

  // ── 這張圖的商店賣哪些收藏品 ───────────────────────────
  function drawShop() {
    const id = cur.map.id;
    if (!o.shopMaps || !o.shopMaps.has(id)) return;
    Promise.resolve(o.loadShop(id)).then((s) => {
      const box = cur && cur.map.id === id && $('[data-shop]');
      if (!box || !s) return;
      const own = Object.values(s.own || {}).filter((x) => s.sk && s.sk[x[0]]);
      const need = own.filter((x) => !has(s.sk[x[0]], x[1])).length;
      box.innerHTML = '<a href="' + base + 'tools/npc-shops/?m=' + id + (need ? '&c=need' : '') + '">' +
        (own.length ? '商店賣的收藏品' + (need ? '還缺 ' + need + '／' + own.length + ' 件' : ' ' + own.length + ' 件都有了') : s.npcs.length + ' 個店家 NPC') + '</a>';
    }).catch(() => {});
  }

  // ── 切換 ──────────────────────────────────────────────
  function freeze() {
    hidden = new Set();
    if (cur) for (const r of cur.rows) for (const u of r.units) if (has(CAT[r.cat].sk, u.k)) hidden.add(uid(r.cat, u.k));
  }
  const titleTail = doc.title;
  function open(id, from) {
    cur = id != null ? byId.get(id) || null : null;
    snap = Owned.snapshot();
    freeze();
    doc.title = cur ? cur.map.name + '・' + titleTail : titleTail;
    main.innerHTML = '';
    if (cur) drawMap(); else drawList();
    drawCats();
    if (from === 'url') return;
    try { win.scrollTo(0, 0); } catch (e) {}
    const f = cur ? $('.z-title') : main.querySelector('[data-m="' + from + '"]') || main.querySelector('.z-search');
    if (f) f.focus({ preventScroll: !!cur });
  }
  const fromUrl = () => { const m = new URLSearchParams(win.location.search).get('m'); return m && byId.has(+m) ? +m : null; };
  function go(id) {
    const last = cur && cur.map.id;
    try { win.history.pushState(null, '', id != null ? '?m=' + id : win.location.pathname); } catch (e) {}
    open(id, last);
  }
  function step(d) { const z = cur && zones[zones.indexOf(cur) + d]; if (z) go(z.map.id); }
  /** 進度在別處改了：重讀、就地更新 */
  function refresh() { snap = Owned.snapshot(); if (cur) paint(); else { drawList(); drawCats(); } }
  function refilter() { savePref(); freeze(); if (cur) drawRows(); else { drawList(); drawCats(); } }
  function toggleNeed() { pref.need = !pref.need; refilter(); }

  function mark(cat, key, on) {
    // data-k 是字串，存檔要用原型別 → 從資料拿那一筆的鍵
    let k = null;
    for (const r of cur.rows) if (r.cat === cat) for (const u of r.units) if (String(u.k) === key) k = u.k;
    if (k == null) return;
    const ok = Owned.mark(CAT[cat].sk, k, on);
    snap = Owned.snapshot();
    paint();
    if (!ok && win.Toast) win.Toast.show('存不進去：瀏覽器的儲存空間滿了，或不允許這個網站存資料', 'err');
  }

  function flash(id) {
    const row = main.querySelector('[data-row="' + id + '"]');
    if (!row) return;
    row.scrollIntoView({ block: 'center', behavior: 'smooth' });
    row.classList.remove('hit'); void row.offsetWidth; row.classList.add('hit');
  }
  function hot(id) {
    main.querySelectorAll('.z-pin.hot').forEach((p) => p.classList.remove('hot'));
    const p = id && main.querySelector('[data-pin="' + id + '"]');
    if (p) p.classList.add('hot');
  }

  host.addEventListener('click', (e) => {
    const t = e.target;
    const el = (s) => t.closest(s);
    let x;
    if ((x = el('.z-cat'))) {
      const id = x.dataset.cat, i = pref.off.indexOf(id);
      if (i < 0) pref.off.push(id); else pref.off.splice(i, 1);
      refilter();
    } else if (el('[data-need]')) toggleNeed();
    else if ((x = el('.z-chip'))) mark(x.dataset.cat, x.dataset.k, x.getAttribute('aria-pressed') !== 'true');
    else if ((x = el('.z-pin'))) flash(x.dataset.pin);
    else if ((x = el('[data-step]'))) step(+x.dataset.step);
    else if ((x = el('.z-coord'))) {
      const f = x.dataset.flag, T = win.Toast;
      const bad = () => T && T.show('複製失敗，請手動輸入：' + f, 'err');
      if (!win.navigator.clipboard) bad();
      else win.navigator.clipboard.writeText(f).then(() => T && T.show('已複製：' + f), bad);
    } else if ((x = el('[data-m],[data-back]')) && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.button) {
      e.preventDefault();
      go(x.dataset.m ? +x.dataset.m : null);
    }
  });
  host.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('[data-hl]')) { pref.hl = t.value; refilter(); }
    else if (t.matches('input[data-k]')) mark(t.dataset.cat, t.dataset.k, t.checked);
  });
  host.addEventListener('input', (e) => { if (e.target.matches('.z-search')) { query = e.target.value; drawList(); } });
  const hover = (e) => { const r = e.target.closest && e.target.closest('.z-row'); hot(r && r.dataset.row); };
  host.addEventListener('mouseover', hover);
  host.addEventListener('focusin', hover);

  win.addEventListener('popstate', () => open(fromUrl(), cur && cur.map.id));
  win.addEventListener('storage', (e) => { if (!e.key || CATS.some((c) => c.sk === e.key)) refresh(); });
  win.addEventListener('pageshow', (e) => { if (e.persisted) refresh(); });

  open(fromUrl(), 'url');
  return { tick, step, toggleNeed, search: () => { const s = main.querySelector('.z-search'); if (s) { s.focus(); s.select(); } }, unplaced, zones };
}
