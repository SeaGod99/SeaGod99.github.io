// hunts.js — 狩獵目標頁的畫面。查詢與分組在 hunts-data.js（純函式），這裡只管 DOM。
//
// 兩個分頁：精英出現點（?m=<mapId>&r=<階級>）、通緝令（?t=bill）。
// 「看過了」是找精英時邊飛邊劃掉用的，關掉分頁就沒有意義 → 放 sessionStorage，不進備份。
// 已加入的通緝令與打完的目標放 localStorage（ffxiv_hunts_bills）。

import { RANKS, BIT, pointsOf, searchBills, billOf, addPick, groupPicks } from './hunts-data.js';
import { coordPct } from '../zone/zone-data.js';

export const BILL_KEY = 'ffxiv_hunts_bills';
export const SEEN_KEY = 'ffxiv_hunts_seen';
const MAX_HITS = 12;

const esc = function (s) { return window.SGT_esc(s); };

/** @param o { db: hunts.json, maps: maps.json 的 data, win, base = '../../', openMap({mapId,x,y,title}) } */
export function mountHunts(host, o) {
  const win = o.win || window, doc = host.ownerDocument, base = o.base || '../../', db = o.db;
  const fold = (s) => win.SGT_fold(s);
  const maps = new Map(o.maps.map((m) => [m.id, m]));
  const zones = db.data.filter((z) => maps.has(z.m)).sort((a, b) => a.m - b.m);
  const byMap = new Map(zones.map((z) => [z.m, z]));
  const mapName = (id) => (maps.get(id) || {}).name || '';
  const flagOf = (m, x, y) => '/coord ' + x.toFixed(1) + ' ' + y.toFixed(1) + ' ' + mapName(m);

  // ── 存檔 ──────────────────────────────────────────────
  const toast = (s, kind) => win.Toast && win.Toast.show(s, kind);
  let picks = [], done = new Set();
  function load() {
    picks = []; done = new Set();
    try {
      const v = JSON.parse(win.localStorage.getItem(BILL_KEY) || '{}') || {};
      if (Array.isArray(v.p)) picks = v.p.filter((k) => billOf(db, k)).map(String);
      if (Array.isArray(v.d)) done = new Set(v.d.filter((k) => picks.some((p) => String(k).indexOf(p + '-') === 0)));
    } catch (e) {}
  }
  function save() {
    done = new Set([...done].filter((k) => picks.some((p) => k.indexOf(p + '-') === 0)));
    try { win.localStorage.setItem(BILL_KEY, JSON.stringify({ p: picks, d: [...done] })); }
    catch (e) { toast('存不進去：瀏覽器的儲存空間滿了，或不允許這個網站存資料', 'err'); }
  }
  load();
  let seen = {};
  try { const v = JSON.parse(win.sessionStorage.getItem(SEEN_KEY) || '{}'); if (v && typeof v === 'object' && !Array.isArray(v)) seen = v; } catch (e) {}
  const seenOf = (m) => new Set(Array.isArray(seen[m]) ? seen[m] : []);
  function setSeen(m, set) {
    if (set.size) seen[m] = [...set]; else delete seen[m];
    try { win.sessionStorage.setItem(SEEN_KEY, JSON.stringify(seen)); } catch (e) {}
  }

  // ── 骨架 ──────────────────────────────────────────────
  let tab = 'mark', cur = null, rank = '', qMark = '', qBill = '', type = null;
  host.innerHTML =
    '<div class="h-tabs" role="tablist" aria-label="狩獵目標">' +
      '<button type="button" role="tab" id="h-tab-mark" aria-controls="h-main" data-tab="mark">精英出現點</button>' +
      '<button type="button" role="tab" id="h-tab-bill" aria-controls="h-main" data-tab="bill">通緝令 <b data-npick></b></button></div>' +
    '<div class="h-main" id="h-main" role="tabpanel"></div>';
  const $ = (s) => host.querySelector(s);
  const main = $('.h-main');
  function drawTabs() {
    host.querySelectorAll('[data-tab]').forEach((b) => {
      const on = b.dataset.tab === tab;
      b.setAttribute('aria-selected', on ? 'true' : 'false'); b.tabIndex = on ? 0 : -1;
    });
    main.setAttribute('aria-labelledby', 'h-tab-' + tab);
    $('[data-npick]').textContent = picks.length || '';
  }

  // ── 精英：地圖清單 ─────────────────────────────────────
  const OT = win.OfficialTerms;
  const expOf = (m) => (OT && OT.expansionLabel(m.patch)) || String(m.patch || '');
  const marksText = (z, r) => z.marks.filter((k) => k[1] === r).map((k) => k[0]);

  function drawList() {
    const q = fold(qMark.trim());
    const groups = new Map();
    for (const z of zones) {
      const m = maps.get(z.m);
      const hits = q ? z.marks.filter((k) => window.SGT_match(fold(k[0]), q)) : [];
      const ssHit = q && z.ss && window.SGT_match(fold(z.ss), q);
      if (q && !hits.length && !ssHit && ![m.name, m.region].some((s) => s && window.SGT_match(fold(s), q))) continue;
      const r = hits.length && hits.every((k) => k[1] === hits[0][1]) ? hits[0][1] : '';
      const g = expOf(m);
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push('<a class="h-tile" href="?m=' + z.m + (r ? '&amp;r=' + r : '') + '" data-m="' + z.m + '" data-r="' + r + '"><span class="h-tname">' + esc(m.name) + '</span>' +
        RANKS.map((k) => '<span class="h-tm"><b class="h-rk ' + k + '">' + k + '</b> ' + marksText(z, k).map((n) => (q && window.SGT_match(fold(n), q) ? '<mark>' + esc(n) + '</mark>' : esc(n))).join('、') + '</span>').join('') +
        (ssHit ? '<span class="h-tm"><b class="h-rk SS">SS</b> <mark>' + esc(z.ss) + '</mark></span>' : '') + '</a>');
    }
    let box = main.querySelector('.h-list');
    if (!box) {
      main.innerHTML = '<div class="h-search"><input type="search" autocomplete="off" data-q="mark" aria-label="搜尋精英目標或地圖" placeholder="搜尋精英目標或地圖…"></div><div class="h-list"></div>';
      box = main.querySelector('.h-list');
      main.querySelector('input').value = qMark;
    }
    box.innerHTML = [...groups].map(([g, t]) => '<section><h2 class="h-gname">' + esc(g) + ' <span>' + t.length + ' 張</span></h2><div class="h-tiles">' + t.join('') + '</div></section>').join('') ||
      '<p class="h-empty">沒有叫「' + esc(qMark.trim()) + '」的精英目標或地圖。一般通緝令的怪請到「通緝令」分頁找。</p>';
  }

  // ── 精英：一張圖 ───────────────────────────────────────
  function drawMap() {
    const m = maps.get(cur.m), i = zones.indexOf(cur);
    main.innerHTML =
      '<div class="h-head"><a class="h-back" href="./" data-back>← 全部地圖</a><h2 class="h-title" tabindex="-1">' + esc(m.name) + '</h2>' +
        '<span class="h-step"><button type="button" data-step="-1"' + (i ? '' : ' disabled') + ' aria-label="上一張地圖">‹</button>' +
        '<button type="button" data-step="1"' + (i < zones.length - 1 ? '' : ' disabled') + ' aria-label="下一張地圖">›</button></span></div>' +
      '<nav class="xl" data-xl="map" data-id="' + cur.m + '" data-here="hunts"></nav>' +
      '<div class="h-ranks" role="group" aria-label="只看哪個階級的出現點"><button type="button" class="h-chip" data-rank="">全部</button>' +
        RANKS.map((r) => '<button type="button" class="h-chip" data-rank="' + r + '"><b class="h-rk ' + r + '">' + r + '</b> ' + esc(marksText(cur, r).join('、')) + '</button>').join('') +
        (cur.ss ? '<span class="h-ss"><b class="h-rk SS">SS</b> ' + esc(cur.ss) + '（沒有出現點資料）</span>' : '') + '</div>' +
      '<div class="h-cols"><div class="h-mapcol"><div class="h-canvas"><div class="h-pins" aria-hidden="true"></div></div></div>' +
      '<div><div class="h-phead"><h3>出現點</h3><span data-cnt aria-live="polite"></span><button type="button" class="h-btn" data-clear>全部改回沒看過</button></div><div class="h-pts"></div></div></div>';
    const img = doc.createElement('img');
    img.alt = m.name + '的地圖'; img.width = 1024; img.height = 1024;
    img.src = base + String((m.image && m.image.local) || '').replace(/^\//, '');
    img.addEventListener('error', () => {
      if (img.dataset.retry || !(m.image && m.image.url)) { img.remove(); $('.h-canvas').classList.add('noimg'); return; }
      img.dataset.retry = '1'; img.src = m.image.url;
    });
    $('.h-canvas').insertBefore(img, $('.h-pins'));
    drawPoints();
  }
  // 圖釘是右邊清單的另一個入口（點了等於勾那一列），所以是 span：做成 button 的話觸控裝置的最小高度會把它撐成長條
  function drawPoints() {
    const sf = maps.get(cur.m).sizeFactor, pts = pointsOf(cur, rank);
    host.querySelectorAll('[data-rank]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.rank === rank ? 'true' : 'false'));
    const only = (p) => (!rank && p.f !== 7 ? '<span class="h-only">只有 ' + RANKS.filter((r) => p.f & BIT[r]).join('、') + ' 級</span>' : '');
    $('.h-pins').innerHTML = pts.map((p) => '<span class="h-pin" data-pt="' + p.key + '" title="' + p.no + '　X ' + p.x.toFixed(1) + ' Y ' + p.y.toFixed(1) + '" style="left:' +
      coordPct(p.x, sf).toFixed(2) + '%;top:' + coordPct(p.y, sf).toFixed(2) + '%">' + p.no + '</span>').join('');
    $('.h-pts').innerHTML = pts.map((p) => {
      const f = flagOf(cur.m, p.x, p.y);
      return '<div class="h-pt" data-row="' + p.key + '"><label><input type="checkbox" data-pt="' + p.key + '" aria-label="' + p.no + ' 號出現點看過了"><span class="h-no">' + p.no + '</span>' +
        '<span class="h-xy">X ' + p.x.toFixed(1) + '　Y ' + p.y.toFixed(1) + '</span>' + only(p) + '</label>' +
        '<button type="button" class="h-btn" data-flag="' + esc(f) + '" aria-label="複製 ' + p.no + ' 號的座標" title="複製 ' + esc(f) + '">複製</button></div>';
    }).join('');
    paintPoints();
  }
  function paintPoints() {
    const s = seenOf(cur.m), pts = pointsOf(cur, rank);
    host.querySelectorAll('.h-pin').forEach((e) => { const on = s.has(e.dataset.pt); e.classList.toggle('seen', on); });
    host.querySelectorAll('.h-pt').forEach((e) => { const on = s.has(e.dataset.row); e.classList.toggle('seen', on); e.querySelector('input').checked = on; });
    const n = pts.filter((p) => s.has(p.key)).length;
    $('[data-cnt]').textContent = '看過 ' + n + '／' + pts.length;
    $('[data-clear]').disabled = !n;
  }
  function toggleSeen(key) {
    const s = seenOf(cur.m);
    if (!s.delete(key)) s.add(key);
    setSeen(cur.m, s);
    paintPoints();
  }

  // ── 通緝令 ────────────────────────────────────────────
  function drawBills() {
    main.innerHTML =
      '<div class="h-search"><input type="search" autocomplete="off" data-q="bill" aria-label="輸入通緝令上任一個目標的名字" placeholder="輸入通緝令上任一個目標的名字…">' +
        '<select data-type aria-label="哪一種通緝令"><option value="">全部種類</option>' + db.bills.map((b) => '<option value="' + b.id + '">' + esc(b.n) + '</option>').join('') + '</select></div>' +
      '<div class="h-hits" aria-live="polite"></div><div class="h-picks"></div>';
    main.querySelector('input').value = qBill;
    main.querySelector('select').value = type == null ? '' : String(type);
    drawHits(); drawPicks();
  }
  function drawHits() {
    const hits = searchBills(db, qBill, type, fold), box = $('.h-hits');
    const cap = qBill.trim() ? MAX_HITS : hits.length;
    box.innerHTML = hits.slice(0, cap).map((h) => {
      const on = picks.indexOf(h.key) >= 0;
      return '<div class="h-hit"><div><span class="h-bname">' + esc(h.bill.n) + '</span><span class="h-names">' + h.bill.o[h.i].map(([t], k) => {
        const x = db.targets[t], s = esc(x.n);
        return h.hit[k] ? '<mark>' + s + '</mark>' : s;
      }).join('、') + '</span></div><button type="button" class="h-btn" data-add="' + h.key + '"' + (on ? ' disabled' : '') + '>' + (on ? '✓ 已加入' : '加入') + '</button></div>';
    }).join('') +
      (hits.length > cap ? '<p class="h-more">還有 ' + (hits.length - cap) + ' 張。空一格再打第二個目標的名字，或選通緝令種類。</p>' : '') +
      (!hits.length && qBill.trim() ? '<p class="h-empty">沒有通緝令同時有「' + esc(qBill.trim()) + '」。</p>' : '');
  }
  function drawPicks() {
    const box = $('.h-picks');
    drawTabs();
    if (!picks.length) { box.innerHTML = '<p class="h-empty">還沒加入通緝令。加入後會把每張的目標依地圖排在一起。</p>'; return; }
    const g = groupPicks(db, picks), all = g.reduce((n, x) => n + x.rows.length, 0);
    box.innerHTML = '<div class="h-phead"><h3>我的通緝令</h3><span data-left aria-live="polite"></span><button type="button" class="h-btn" data-drop="*">全部移除</button></div>' +
      '<div class="h-mine">' + picks.map((k) => billOf(db, k)).sort((a, b) => a.bill.id - b.bill.id).map((b) =>
        '<button type="button" class="h-chip" data-drop="' + b.key + '" aria-label="移除' + esc(b.bill.n) + '">' + esc(b.bill.n) + ' <span aria-hidden="true">✕</span></button>').join('') + '</div>' +
      g.map((x) => '<section class="h-sec"><h4>' + esc(mapName(x.m)) + '</h4>' + x.rows.map(rowHtml).join('') + '</section>').join('');
    box.dataset.all = all;
    paintPicks();
  }
  function rowHtml(r) {
    const t = r.target, at = t.x != null;
    const f = at ? flagOf(t.m, t.x, t.y) : '';
    const meta = [t.p, t.f ? 'FATE「' + t.f + '」' : '', r.bill.n].filter(Boolean).map(esc).join('・');
    return '<div class="h-tg" data-tg="' + r.key + '"><label><input type="checkbox" data-done="' + r.key + '"><span><span class="h-tn">' + esc(t.n) + '</span> <span class="h-x">×' + r.count + '</span><span class="h-meta">' + meta + '</span></span></label>' +
      (t.r ? '<a class="h-btn" href="?m=' + t.m + '&amp;r=' + t.r + '" data-m="' + t.m + '" data-r="' + t.r + '">出現點</a>'
        : at ? '<span class="h-acts"><button type="button" class="h-btn" data-map="' + r.key + '">地圖</button><button type="button" class="h-btn h-co" data-flag="' + esc(f) + '" title="複製 ' + esc(f) + '">X ' + t.x.toFixed(1) + ' Y ' + t.y.toFixed(1) + '</button></span>'
        : '<span class="h-no-at">沒有座標資料</span>') + '</div>';
  }
  function paintPicks() {
    host.querySelectorAll('.h-tg').forEach((e) => { const on = done.has(e.dataset.tg); e.classList.toggle('seen', on); e.querySelector('input').checked = on; });
    const all = +$('.h-picks').dataset.all;
    $('[data-left]').textContent = done.size < all ? '還剩 ' + (all - done.size) + '／' + all + ' 個目標' : '✓ ' + all + ' 個目標都打完了';
  }

  // ── 切換與網址 ─────────────────────────────────────────
  const titleTail = doc.title;
  function draw() {
    main.innerHTML = '';
    doc.title = (tab === 'bill' ? '通緝令・' : cur ? mapName(cur.m) + '・' : '') + titleTail;
    drawTabs();
    if (tab === 'bill') drawBills(); else if (cur) drawMap(); else drawList();
  }
  function fromUrl() {
    const p = new URLSearchParams(win.location.search);
    cur = byMap.get(+p.get('m')) || null;
    rank = cur && RANKS.indexOf(p.get('r')) >= 0 ? p.get('r') : '';
    tab = !cur && p.get('t') === 'bill' ? 'bill' : 'mark';
    if (!cur) { if (tab === 'bill') { qBill = p.get('q') || ''; type = p.get('k') ? +p.get('k') : null; } else qMark = p.get('q') || ''; }
  }
  const qs = (k, v) => (v ? '&' + k + '=' + encodeURIComponent(v) : '');
  const url = () => (tab === 'bill' ? '?t=bill' + qs('q', qBill.trim()) + (type == null ? '' : '&k=' + type) : cur ? '?m=' + cur.m + (rank ? '&r=' + rank : '') : win.location.pathname + qs('q', qMark.trim()).replace('&', '?'));
  const keep = () => { try { win.history.replaceState(null, '', url()); } catch (e) {} };   // 打的字、選的種類，重新整理還在
  function go(next, how) {
    const last = cur && cur.m;
    ({ tab = 'mark', cur = null, rank = '' } = next);
    try { win.history[how || 'pushState'](null, '', url()); } catch (e) {}
    draw();
    try { win.scrollTo(0, 0); } catch (e) {}
    const f = cur ? $('.h-title') : tab === 'mark' && last ? main.querySelector('[data-m="' + last + '"]') : null;
    if (f) f.focus({ preventScroll: !!cur });
  }
  const step = (d) => { const z = cur && zones[zones.indexOf(cur) + d]; if (z) go({ cur: z, rank }); };

  host.addEventListener('click', (e) => {
    const el = (s) => e.target.closest(s);
    let x;
    if ((x = el('[data-tab]'))) { if (x.dataset.tab !== tab || cur) { go({ tab: x.dataset.tab }); $('[data-tab="' + tab + '"]').focus(); } }
    else if ((x = el('[data-rank]'))) { rank = x.dataset.rank; try { win.history.replaceState(null, '', url()); } catch (err) {} drawPoints(); }
    else if ((x = el('.h-pin'))) toggleSeen(x.dataset.pt);
    else if (el('[data-clear]')) { setSeen(cur.m, new Set()); paintPoints(); }
    else if ((x = el('[data-step]'))) step(+x.dataset.step);
    else if ((x = el('[data-flag]'))) {
      const f = x.dataset.flag; win.SGT_copy(f).then((ok) => { if (ok) toast('已複製：' + f); });
    } else if ((x = el('[data-add]'))) {
      const b = billOf(db, x.dataset.add), old = picks.find((k) => k.split('-')[0] === String(b.bill.id));
      picks = addPick(picks, b.key); save(); drawHits(); drawPicks();
      toast(old ? '已換掉原本那張' + b.bill.n : '已加入' + b.bill.n);
    } else if ((x = el('[data-drop]'))) {
      picks = x.dataset.drop === '*' ? [] : picks.filter((k) => k !== x.dataset.drop);
      save(); drawHits(); drawPicks();
      const f = $('.h-mine button') || $('[data-q]'); if (f) f.focus();
    } else if ((x = el('[data-map]'))) {
      const r = groupPicks(db, picks).flatMap((g) => g.rows).find((k) => k.key === x.dataset.map);
      if (r && o.openMap) o.openMap({ mapId: r.target.m, x: r.target.x, y: r.target.y, title: r.target.n });
    } else if ((x = el('a[data-m],[data-back]')) && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.button) {
      e.preventDefault();
      go(x.dataset.m ? { cur: byMap.get(+x.dataset.m), rank: x.dataset.r || '' } : {});
    }
  });
  host.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('.h-pt input')) toggleSeen(t.dataset.pt);
    else if (t.matches('[data-done]')) { if (t.checked) done.add(t.dataset.done); else done.delete(t.dataset.done); save(); paintPicks(); }
    else if (t.matches('[data-type]')) { type = t.value === '' ? null : +t.value; keep(); drawHits(); }
  });
  host.addEventListener('input', (e) => {
    if (e.target.dataset.q === 'mark') { qMark = e.target.value; keep(); drawList(); }
    else if (e.target.dataset.q === 'bill') { qBill = e.target.value; keep(); drawHits(); }
  });
  host.addEventListener('keydown', (e) => {
    if (!e.target.closest('[role="tab"]') || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault(); go({ tab: tab === 'mark' ? 'bill' : 'mark' }); $('[data-tab="' + tab + '"]').focus();
  });
  const hover = (e) => {
    const r = e.target.closest && e.target.closest('.h-pt');
    host.querySelectorAll('.h-pin.hot').forEach((p) => p.classList.remove('hot'));
    const p = r && main.querySelector('.h-pin[data-pt="' + r.dataset.row + '"]');
    if (p) p.classList.add('hot');
  };
  host.addEventListener('mouseover', hover);
  host.addEventListener('focusin', hover);

  win.addEventListener('popstate', () => { fromUrl(); draw(); });
  const reload = () => { load(); drawTabs(); if (tab === 'bill') { drawHits(); drawPicks(); } };
  win.addEventListener('storage', (e) => { if (!e.key || e.key === BILL_KEY) reload(); });
  win.addEventListener('pageshow', (e) => { if (e.persisted) reload(); });

  fromUrl(); draw();
  return { step, search: () => { const i = $('[data-q]'); if (i) { i.focus(); i.select(); } } };
}
