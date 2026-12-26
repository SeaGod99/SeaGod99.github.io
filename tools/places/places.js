// places.js — 小地名與傳送點查詢（/tools/places/）。資料 data/places.json（scripts/build-places.mjs）。
//
// 網址：m=地圖 id、p=X,Y（標一個點）、q=搜尋字（地名，或直接貼座標）。
(function () {
  'use strict';
  var HITS = 60, TYPE = { city: '城市', field: '野外', housing: '住宅區', dungeon: '副本', instance: '特殊場景' }, ORDER = ['city', 'field', 'housing', 'dungeon', 'instance'];
  var DB = null, MAPS = {}, LIST = [], S = { m: 0, p: null, q: '', f: '' };

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function fold(s) { return window.SGT_fold ? window.SGT_fold(s) : String(s == null ? '' : s).toLowerCase(); }
  function xy(p) { return 'X ' + p[0].toFixed(1) + '　Y ' + p[1].toFixed(1); }
  function gap(a, b) { return Math.sqrt(Math.pow(a[0] - b[0], 2) + Math.pow(a[1] - b[1], 2)); }
  /** 這張圖的傳送點（城市連都市傳送網），由近到遠 */
  function near(m, p) {
    return LIST.filter(function (x) { return x.m === m && (x.k === 1 || x.k === 2); }).map(function (x) { return { x: x, d: gap(x.at, p) }; }).sort(function (a, b) { return a.d - b.d; });
  }
  function exits(m) { return LIST.filter(function (x) { return x.m === m && x.k === 3 && x.extra; }).filter(function (x, i, l) { return l.findIndex(function (y) { return y.extra === x.extra; }) === i; }); }

  // ── 貼座標 ─────────────────────────────────────────
  /** 從一段文字找出座標和地圖：「/coord 21.8 22.2 黑衣森林中央林區」「黑衣森林中央林區 ( 21.8 , 22.2 )」「X:21.8 Y:22.2」 */
  function parse(s) {
    var t = s.replace(/[０-９．]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); });
    var r = /(?:x\s*[:：=]?\s*)?(\d{1,2}(?:\.\d+)?)\s*(?:[,，、\s]\s*)+(?:y\s*[:：=]?\s*)?(\d{1,2}(?:\.\d+)?)/i.exec(t);
    if (!r) return null;
    var x = +r[1], y = +r[2]; if (x < 1 || y < 1 || x > 43 || y > 43) return null;
    var rest = fold((t.slice(0, r.index) + ' ' + t.slice(r.index + r[0].length)).replace(/\/coord|z\s*[:：]?\s*-?[\d.]+|[()（）\[\]「」]|\b[xy]\b/gi, ' ')).trim(), best = null;
    if (rest) Object.keys(MAPS).forEach(function (id) {
      var n = fold(MAPS[id].name);
      if (rest.indexOf(n) >= 0 && (!best || n.length > fold(MAPS[best].name).length || n === fold(MAPS[best].name) && MAPS[id].ord < MAPS[best].ord)) best = +id;
    });
    return { p: [x, y], m: best, rest: best ? '' : rest };
  }

  // ── 畫面 ───────────────────────────────────────────
  function coordBtn(m, p) { var f = '/coord ' + p[0].toFixed(1) + ' ' + p[1].toFixed(1) + ' ' + MAPS[m].name; return '<button type="button" class="xy" data-flag="' + esc(f) + '" title="複製 ' + esc(f) + '">' + xy(p) + '</button>'; }
  function nearText(m, p) {
    var l = near(m, p); if (l.length) return '離' + (l[0].x.k === 2 ? '都市傳送網' : '傳送點') + '「' + esc(l[0].x.n) + '」最近';
    return '這張圖沒有傳送點';
  }
  function kindText(x) { return x.k === 3 ? '出入口' : x.k === 0 && x.extra ? x.extra : x.k === 5 ? '' : x.k === 0 ? '' : DB.kinds[x.k]; }
  function hit(x) {
    var t = kindText(x);
    return '<li><button type="button" class="hit" data-i="' + x.i + '"><b>' + (x.k === 3 ? '往 ' : '') + esc(x.n) + '</b>' + (t ? '<span class="kd">' + esc(t) + '</span>' : '') +
      '<span class="sub">' + esc(MAPS[x.m].full) + '　' + xy(x.at) + (x.k === 1 || x.k === 2 || MAPS[x.m].type === 'dungeon' || MAPS[x.m].type === 'instance' ? '' : '　' + nearText(x.m, x.at)) + '</span></button></li>';
  }
  function searchHtml() {
    var c = parse(S.q);
    if (c && !c.m) {
      var want = c.rest ? Object.keys(MAPS).filter(function (id) { return fold(MAPS[id].name).indexOf(c.rest) >= 0; }) : [];
      return '<h2>' + xy(c.p) + ' 在哪張地圖？</h2>' + (c.rest && !want.length ? '<p class="sub">沒有叫「' + esc(c.rest) + '」的地圖。</p>' : '') + tilesHtml(want.length ? want : null, c.p);
    }
    var q = fold(S.q.trim()), maps = Object.keys(MAPS).filter(function (id) { return fold(MAPS[id].full).indexOf(q) >= 0; });
    var l = LIST.filter(function (x) { return x.f.indexOf(q) >= 0; }).sort(function (a, b) {
      return (b.f === q) - (a.f === q) || (a.k === 3) - (b.k === 3) || (a.k === 4) - (b.k === 4) || ORDER.indexOf(MAPS[a.m].type) - ORDER.indexOf(MAPS[b.m].type) || (b.f.indexOf(q) === 0) - (a.f.indexOf(q) === 0) || a.m - b.m;
    });
    if (!l.length && !maps.length) return '<p class="empty">地圖上沒有名稱含「' + esc(S.q.trim()) + '」的地方。劇情和任務提到的地名，不一定會標在地圖上。</p>';
    return (maps.length ? tilesHtml(maps) : '') + (l.length ? '<h2>地點 <span>' + l.length + ' 個</span></h2><ul class="hits">' + l.slice(0, HITS).map(hit).join('') + '</ul>' + (l.length > HITS ? '<p class="sub">只列前 ' + HITS + ' 個，名稱打完整一點。</p>' : '') : '');
  }
  function tilesHtml(only, p) {
    var out = '';
    ORDER.forEach(function (t) {
      if (!only && (t === 'dungeon' || t === 'instance')) return;
      var l = (only || Object.keys(DB.maps)).filter(function (id) { return MAPS[id].type === t; }).map(Number); if (!l.length) return;
      if (!only) l.sort(function (a, b) { return MAPS[a].ord - MAPS[b].ord; });
      out += '<h2>' + TYPE[t] + '</h2><div class="tiles">' + l.map(function (id) { return '<button type="button" data-m="' + id + '"' + (p ? ' data-p="' + p.join() + '"' : '') + '>' + esc(MAPS[id].name) + (MAPS[id].sub ? '<span class="kd">' + esc(MAPS[id].sub) + '</span>' : '') + '</button>'; }).join('') + '</div>';
    });
    return out;
  }
  function rowHtml(x) {
    return '<li data-i="' + x.i + '"' + (S.p && gap(x.at, S.p) < 0.06 ? ' class="on"' : '') + '><button type="button" class="pl" data-i="' + x.i + '">' + (x.k === 3 ? '往 ' : '') + esc(x.n) + (x.k === 0 && x.extra ? '<span class="kd">' + esc(x.extra) + '</span>' : '') + '</button>' +
      (x.k === 3 && MAPS[x.extra] && DB.maps[x.extra] ? '<button type="button" class="xy" data-m="' + x.extra + '">看地圖</button>' : '') + coordBtn(x.m, x.at) + '</li>';
  }
  function mapHtml() {
    var m = MAPS[S.m], l = LIST.filter(function (x) { return x.m === S.m; }), sf = m.scale / 100, fac = {}, near1 = S.p ? near(S.m, S.p) : [];
    function pct(v) { return Math.max(0, Math.min(100, (v - 1) * sf / 41 * 100)).toFixed(2); }
    function pos(p) { return 'left:' + pct(p[0]) + '%;top:' + pct(p[1]) + '%'; }
    l.forEach(function (x) { if (x.k === 4) (fac[x.n] = fac[x.n] || []).push(x); });
    var shown = l.filter(function (x) { return S.f ? x.k === 4 && x.n === S.f || x.k === 1 : x.k !== 4; });
    var here = S.p && l.filter(function (x) { return x.k !== 4 && gap(x.at, S.p) < 0.06; })[0];
    var close = S.p && !here && l.filter(function (x) { return x.k === 0 || x.k === 5; }).map(function (x) { return { x: x, d: gap(x.at, S.p) }; }).sort(function (a, b) { return a.d - b.d; })[0];
    var head = '<div class="hd"><h2 id="hd" tabindex="-1">' + esc(m.name) + ' <span>' + (m.sub ? esc(m.sub) + '・' : '') + TYPE[m.type] + '</span></h2><button type="button" class="chip" data-m="0">← 換一張地圖</button></div><nav class="xl" data-xl="map" data-id="' + S.m + '" data-here="places"></nav>';
    var spot = S.p ? '<div class="spot"><p><b>' + (here ? esc(here.n) : close && close.d < 4 ? '在「' + esc(close.x.n) + '」附近' : '標出的位置') + '</b> ' + coordBtn(S.m, S.p) + '</p>' +
      (near1.length ? '<p class="sub">最近的傳送點</p><ol>' + near1.slice(0, 4).map(function (r, i) { return '<li' + (i ? '' : ' class="first"') + '>' + esc(r.x.n) + (r.x.k === 2 ? '（都市傳送網）' : '') + '<span>' + (r.d < 0.06 ? '就是這裡' : '差 ' + r.d.toFixed(1)) + '</span></li>'; }).join('') + '</ol><p class="sub">數字是座標的直線距離，沒有算高低差和繞路。</p>' :
        m.type === 'dungeon' || m.type === 'instance' ? '' : '<p class="sub">這張圖沒有傳送點，要從' + (exits(S.m).map(function (x) { return '「' + esc((MAPS[x.extra] || { full: x.n }).full) + '」'; }).join('、') || '別張圖') + '走過去。</p>') + '</div>' : '';
    var canvas = '<div class="mapcol"><div class="canvas" id="cv"><img src="' + esc(m.local ? '../../assets/maps/' + m.key.replace('/', '_') + '.jpg' : m.url) + '" alt="' + esc(m.name) + '的地圖" width="1024" height="1024">' + shown.map(function (x) {
      return '<span aria-hidden="true" class="pin k' + x.k + (here === x ? ' hot' : '') + '" data-i="' + x.i + '" style="' + pos(x.at) + '" title="' + esc(x.n) + '"></span>';
    }).join('') + (S.p ? '<span class="mark" style="' + pos(S.p) + '"></span>' : '') + '</div><p class="sub">點地圖上任何地方，就會算離哪個傳送點最近。</p></div>';
    var order = [1, 2, 0, 5, 3], title = { 1: '傳送點', 2: '都市傳送網', 0: '地點', 5: '區域', 3: '出入口' }, side = '';
    order.forEach(function (k) { var r = l.filter(function (x) { return x.k === k; }); if (r.length) side += '<h3 class="k' + k + '">' + title[k] + ' <span>' + r.length + '</span></h3><ul class="rows">' + r.map(rowHtml).join('') + '</ul>'; });
    var fk = Object.keys(fac).sort(function (a, b) { return fac[b].length - fac[a].length; });
    if (fk.length) side = '<h3 class="k4">設施 <span>點一下標在地圖上</span></h3><div class="chips">' + fk.map(function (n) { return '<button type="button" class="chip" data-f="' + esc(n) + '" aria-pressed="' + (S.f === n) + '">' + esc(n) + ' ' + fac[n].length + '</button>'; }).join('') + '</div>' +
      (S.f && fac[S.f] ? '<ul class="rows">' + fac[S.f].map(rowHtml).join('') + '</ul>' : '') + side;
    return head + '<div class="cols">' + canvas + '<div>' + spot + side + '</div></div>';
  }
  function render() {
    if ($('q').value !== S.q) $('q').value = S.q;
    $('out').innerHTML = S.q.trim() ? searchHtml() : S.m ? mapHtml() : tilesHtml();
    document.title = (S.m && !S.q.trim() ? MAPS[S.m].name + ' | ' : '') + '小地名與傳送點查詢 | 水神的工具箱';
    var img = $('out').querySelector('.canvas img'), m = MAPS[S.m];
    if (img) img.addEventListener('error', function () {          // 有些副本圖沒有存在站上
      if (img.dataset.retry || !m.local) { img.parentNode.classList.add('noimg'); img.remove(); return; }
      img.dataset.retry = '1'; img.src = m.url;
    });
    var u = urlOf(); if (u !== location.pathname + location.search) history.replaceState(null, '', u);
  }

  // ── 網址與事件 ──────────────────────────────────────
  function urlOf() {
    var p = new URLSearchParams();
    if (S.q.trim()) p.set('q', S.q.trim()); else if (S.m) { p.set('m', S.m); if (S.p) p.set('p', S.p.map(function (v) { return v.toFixed(1); }).join()); }
    var s = p.toString(); return location.pathname + (s ? '?' + s : '');
  }
  function read() {
    var p = new URLSearchParams(location.search), c = (p.get('p') || '').split(',').map(Number);
    S.q = p.get('q') || ''; S.m = DB.maps[p.get('m')] ? +p.get('m') : 0; S.f = '';
    S.p = S.m && c.length === 2 && c.every(function (v) { return v >= 1 && v <= 43; }) ? c : null;
    auto();
  }
  /** 貼的座標連地圖名都有，就直接打開那張圖 */
  function auto() { var c = S.q && parse(S.q); if (c && c.m) { S.m = c.m; S.p = c.p; S.q = ''; S.f = ''; return true; } }
  function go(m, p) {
    S.q = ''; S.m = m; S.p = p || null; S.f = '';
    history.pushState(null, '', urlOf()); render(); window.scrollTo(0, 0);
    var h = $('hd'); if (h) h.focus({ preventScroll: true });
  }
  $('out').addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) {
      var cv = e.target.closest('#cv'); if (!cv) return;
      // 圖釘常常疊在一起，所以不各自當按鈕：點下去找最近的那個，太遠才當成地圖上的一個點。旁邊的清單有同樣的東西可以按
      var near = null; Array.prototype.forEach.call(cv.querySelectorAll('.pin'), function (n) { var c = n.getBoundingClientRect(), d = Math.hypot(c.left + c.width / 2 - e.clientX, c.top + c.height / 2 - e.clientY); if (!near || d < near.d) near = { d: d, x: LIST[n.dataset.i] }; });
      if (near && near.d <= (e.pointerType === 'touch' ? 18 : 10)) { S.p = near.x.at; render(); return; }
      var r = cv.getBoundingClientRect(), sf = MAPS[S.m].scale / 100;
      S.p = [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height].map(function (v) { return Math.round((v * 41 / sf + 1) * 10) / 10; }); render(); return;
    }
    if (b.dataset.flag) {
      var bad = function () { if (window.Toast) window.Toast.show('複製失敗，請手動輸入：' + b.dataset.flag, 'err'); };
      if (!navigator.clipboard) bad(); else navigator.clipboard.writeText(b.dataset.flag).then(function () { if (window.Toast) window.Toast.show('已複製：' + b.dataset.flag); }, bad);
    } else if (b.dataset.i) {
      var x = LIST[b.dataset.i];
      if (b.classList.contains('hit')) go(x.m, x.at);
      else { S.p = x.at; render(); var row = $('out').querySelector('.pl[data-i="' + x.i + '"]'); if (row && b.classList.contains('pl')) row.focus({ preventScroll: true }); }
    } else if (b.dataset.f) { S.f = S.f === b.dataset.f ? '' : b.dataset.f; render(); var c = $('out').querySelector('[data-f="' + b.dataset.f + '"]'); if (c) c.focus({ preventScroll: true }); }
    else if (b.dataset.m) go(+b.dataset.m, b.dataset.p ? b.dataset.p.split(',').map(Number) : null);
  });
  $('q').addEventListener('input', function () { S.q = this.value; if (auto()) this.blur(); render(); });
  window.addEventListener('popstate', function () { read(); render(); });

  function get(f) { return fetch('../../data/' + f).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }); }
  get('places.json').then(function (r) {
    DB = r;
    DB.order.forEach(function (id, i) {
      var a = DB.info[id];
      MAPS[id] = { name: a[0], sub: a[1], full: a[0] + (a[1] ? '（' + a[1] + '）' : ''), type: DB.types[a[2]], scale: a[3], key: a[4], local: a[5], url: 'https://v2.xivapi.com/api/asset/map/' + a[4], ord: i };
    });
    Object.keys(DB.maps).forEach(function (m) { DB.maps[m].forEach(function (x) { LIST.push({ i: LIST.length, m: +m, n: x[0], k: x[1], at: [x[2], x[3]], extra: x[4] || '', f: fold(x[0]) }); }); });
    read(); render(); $('load').hidden = true; $('main').hidden = false;
  }).catch(function (e) { $('load').textContent = '載入失敗：' + e.message + '。重新整理再試一次。'; });

  var keys = [{ keys: 's', label: '搜尋', run: function () { $('q').focus(); $('q').select(); } }];
  if (window.SGT_SHORTCUTS) window.SGT_SHORTCUTS.register(keys);
  else (window.SGT_SHORTCUTS_PENDING = window.SGT_SHORTCUTS_PENDING || []).push(keys);
})();
