/* 怪物查詢（/tools/bestiary/）。資料：data/bestiary/（scripts/build-bestiary.mjs；一種怪一列，每張圖的座標另外一檔）
   網址：?m=地圖 id ?n=怪物名稱（配 m＝在那張圖選中牠；單獨用＝自動帶到牠在的圖） ?i=會掉的物品 id ?q=搜尋字 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return window.SGT_esc(s); }
  function fold(s) { return window.SGT_fold ? window.SGT_fold(s) : String(s == null ? '' : s).toLowerCase(); }
  var FATE = 1, NOPOS = 2, ONCE = 4, HITS = 60, NEAR = 2.5;
  var DB = null, MAPS = new Map(), BY = new Map(), ON = new Map(), DROP = new Map(), PTS = {}, st = { m: 0, n: '', i: 0, q: '' };

  // ── 小零件 ─────────────────────────────────────────
  function lvText(a, b) { return a ? 'Lv' + a + (b > a ? '–' + b : '') : ''; }
  function at(r, m) { return r[2].filter(function (x) { return x[0] === m; })[0]; }
  function icon(i, px) { return '<img src="' + window.SGT_icon(DB.items[i][1]) + '" alt="" width="' + px + '" height="' + px + '" loading="lazy">'; }
  function item(i) { return '<span class="it">' + icon(i, 24) + window.SGT_item(i, DB.items[i][0]) + '</span>'; }
  function xy(m, p) { var f = '/coord ' + p[0].toFixed(1) + ' ' + p[1].toFixed(1) + ' ' + MAPS.get(m).name; return '<button type="button" class="xy" data-flag="' + esc(f) + '" title="複製 ' + esc(f) + '">X ' + p[0].toFixed(1) + '　Y ' + p[1].toFixed(1) + '</button>'; }
  function href(o) { return '?' + new URLSearchParams(o).toString(); }
  function group(m) { var p = MAPS.get(m).patch; return p ? (window.OfficialTerms && window.OfficialTerms.expansionLabel && window.OfficialTerms.expansionLabel(p)) || p + ' 版' : '特殊場景探索'; }
  function nearest(m, p) {
    var l = MAPS.get(m).tp.map(function (t) { return [t[0], Math.hypot(t[1] - p[0], t[2] - p[1])]; }).sort(function (a, b) { return a[1] - b[1]; });
    return l.length ? '離傳送點「' + esc(l[0][0]) + '」最近' : '';
  }
  /** 誰要找牠：[標籤, 說明, 網址]；有給地圖就只留那張圖上的算數的（同名的怪可能是好幾種） */
  function uses(r, m) {
    return r[4].filter(function (u) { var l = u[u.length - 1]; return !m || !Array.isArray(l) || l.indexOf(m) >= 0; }).map(function (u) {
      if (u[0] === 'log') return ['討伐筆記', u[1] + '第 ' + u[2] + ' 階 ' + u[3] + ' 隻', '../../collections/hunting-log/?id=' + u[4]];
      if (u[0] === 'note') return ['黃道文書', u[1], '../relic-note/?id=' + encodeURIComponent('book:' + u[1])];
      if (u[0] === 'bill') return ['通緝令', '狩獵的通緝令會指定牠', '../hunts/?t=bill'];
      return ['青魔法', '青魔法「' + u[2] + '」跟牠學', '../../collections/blue-magic/?id=' + u[1]];
    });
  }
  function tags(r, m) { var s = {}; return (r[1] ? '<span class="kd">' + r[1] + ' 級精英</span>' : '') + uses(r, m).filter(function (u) { return s[u[0]] ? 0 : (s[u[0]] = 1); }).map(function (u) { return '<span class="kd">' + u[0] + '</span>'; }).join(''); }

  /** 牠在這張圖會掉的（不給地圖＝全部） */
  function drops(r, m) { return r[3].filter(function (i) { var l = r[5] && r[5][i]; return !m || !l || l.indexOf(m) >= 0; }); }
  /** 要找這件東西時，牠在哪幾張圖才算數 */
  function where(r, i) { var l = i && r[5] && r[5][i]; return l ? r[2].filter(function (x) { return l.indexOf(x[0]) >= 0; }) : r[2]; }
  /** 一堆點 → 幾個聚集處：每次挑旁邊最多同伴的那一點，把附近的收走。回傳由多到少的 [x, y] */
  function herds(pts) {
    var left = pts.slice(), out = [];
    while (left.length && out.length < 5) {
      var best = null, n = -1;
      left.forEach(function (p) { var c = left.filter(function (q) { return Math.hypot(p[0] - q[0], p[1] - q[1]) <= NEAR; }).length; if (c > n) { n = c; best = p; } });
      out.push(best); left = left.filter(function (q) { return Math.hypot(best[0] - q[0], best[1] - q[1]) > NEAR; });
    }
    return { at: out, rest: left.length };
  }
  function pairs(a) { var o = []; for (var i = 0; i < (a || []).length; i += 2) o.push([a[i] / 10, a[i + 1] / 10]); return o; }

  // ── 一張圖 ─────────────────────────────────────────
  function shard(m) { return PTS[m] || (PTS[m] = fetch('../../data/bestiary/' + m + '.json').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (j) { return (PTS[m].v = j); }).catch(function () { delete PTS[m]; return null; })); }
  function detail(r) {
    var a = at(r, st.m), pts = PTS[st.m] && PTS[st.m].v && PTS[st.m].v[r[0]], out = [], other = r[2].filter(function (x) { return x[0] !== st.m; }), u = uses(r, st.m);
    if (a[3] & NOPOS) out.push(['在哪裡', a[6] ? '官方只寫「' + esc(a[6]) + '」一帶' + (a[4] ? xy(st.m, [a[4], a[5]]) : '') + '<span class="dim">沒有人回報過確切位置</span>' : '<span class="dim">沒有位置資料</span>']);
    else {
      var h = pts ? herds(pairs(pts[0].length ? pts[0] : pts[1])) : { at: [[a[4], a[5]]], rest: 0 };
      out.push(['在哪裡', h.at.map(function (p) { return xy(st.m, p); }).join('') + '<button type="button" class="tomap" data-tomap>回到地圖</button><span class="dim">' + nearest(st.m, h.at[0]) + (h.rest ? '；其他地方還有零星幾處，看地圖上的點' : '') + '</span>']);
    }
    var d = drops(r, st.m); if (d.length) out.push(['會掉', d.map(item).join('')]);
    var link = function (x) { return '<a href="' + esc(x[2]) + '">' + esc(x[1]) + '</a>'; }, log = u.filter(function (x) { return x[0] === '討伐筆記'; }), rest = u.filter(function (x) { return x[0] !== '討伐筆記'; });
    if (log.length) out.push(['討伐筆記', log.map(link).join('')]);
    if (rest.length) out.push([log.length ? '還有' : '誰要找牠', rest.map(link).join('')]);
    if (other.length) out.push(['也在', other.map(function (x) { return go1(r, x); }).join('')]);
    return '<dl class="more">' + out.map(function (x) { return '<dt>' + x[0] + '</dt><dd>' + x[1] + '</dd>'; }).join('') + '</dl>';
  }
  function row(r, no) {
    var a = at(r, st.m), on = st.n === r[0], d = drops(r, st.m);
    return '<li class="ft' + (on ? ' on' : '') + '" data-n="' + esc(r[0]) + '"><button type="button" class="rw" data-pick="' + esc(r[0]) + '" aria-expanded="' + on + '"><span class="no' + (no ? '' : ' none') + '">' + (no || '–') + '</span>' +
      '<span class="nm"><b>' + esc(r[0]) + '</b><span class="lv">' + lvText(a[1], a[2]) + '</span>' + tags(r, st.m) + '</span>' +
      (d.length ? '<span class="ic">' + d.slice(0, 4).map(function (i) { return icon(i, 22); }).join('') + (d.length > 4 ? '<span class="lv">+' + (d.length - 4) + '</span>' : '') + '</span>' : '') + '</button>' + (on ? detail(r) : '') + '</li>';
  }
  function mapParts(m) {
    var l = (ON.get(m) || []).slice().sort(function (a, b) { var x = at(a, m), y = at(b, m); return (x[1] || 999) - (y[1] || 999) || (a[0] < b[0] ? -1 : 1); }), f = function (r) { return at(r, m)[3]; };
    var rest = l.filter(function (r) { return !r[1]; });
    return { elite: l.filter(function (r) { return r[1]; }), usual: rest.filter(function (r) { return !(f(r) & (FATE | ONCE)); }), fate: rest.filter(function (r) { return f(r) & FATE; }), once: rest.filter(function (r) { return f(r) & ONCE; }) };
  }
  /** 這張圖的等級範圍；離其他怪一大截的（任務放進來的 Lv1 炸彈、Lv98 人偶）不算進去，不然「東拉諾西亞 Lv1–98」等於沒說 */
  function range(l, m) {
    var v = []; l.forEach(function (r) { var a = at(r, m); if (a[1]) v.push(a[1], a[2]); }); v.sort(function (a, b) { return a - b; });
    while (v.length > 2 && v[1] - v[0] > 12) v.shift(); while (v.length > 2 && v[v.length - 1] - v[v.length - 2] > 12) v.pop();
    while (v.length > 4 && v[0] === v[1] && v[2] - v[1] > 12) v.splice(0, 2); while (v.length > 4 && v[v.length - 1] === v[v.length - 2] && v[v.length - 2] - v[v.length - 3] > 12) v.splice(-2);
    return v.length ? lvText(v[0], v[v.length - 1]) : '';
  }
  function drawMap(keep) {
    var m = MAPS.get(st.m), g = mapParts(st.m), sf = m.scale / 100, no = 0, pins = [], sel = BY.get(st.n), a = sel && at(sel, st.m), open = {};
    var pct = function (v) { return Math.max(0, Math.min(100, (v - 1) * sf / 41 * 100)).toFixed(2); }, pos = function (p) { return 'left:' + pct(p[0]) + '%;top:' + pct(p[1]) + '%'; };
    $('main').querySelectorAll('details[data-k]').forEach(function (d) { open[d.dataset.k] = d.open; });
    var list = g.usual.map(function (r) { var x = at(r, st.m), n = x[4] ? ++no : 0; if (n) pins.push([n, [x[4], x[5]], r[0]]); return row(r, n); }).join('');
    var fold2 = function (k, l, t) { return l.length ? '<details data-k="' + k + '"' + (keep && open[k] || l.indexOf(sel) >= 0 ? ' open' : '') + '><summary>' + t + '（' + l.length + ' 種）</summary><ul>' + l.map(function (r) { return row(r, 0); }).join('') + '</ul></details>' : ''; };
    var pts = a && PTS[st.m] && PTS[st.m].v && PTS[st.m].v[st.n], usual = pairs(pts && pts[0]), fate = pairs(pts && pts[1]), rank = ['B', 'A', 'S', 'SS'];
    $('main').innerHTML = '<div class="hd"><a class="back" href="?" data-go>← 所有地圖</a><h2 tabindex="-1">' + esc(m.name) + '<span>' + [g.usual.length + ' 種', range(g.usual, st.m)].filter(Boolean).join('・') + '</span></h2><select id="mapSel" aria-label="換一張地圖">' + options() + '</select></div>' +
      '<nav class="xl" data-xl="map" data-id="' + st.m + '" data-here="mobs"></nav>' +
      (g.elite.length ? '<p class="elite">狩獵的精英：' + g.elite.sort(function (x, y) { return rank.indexOf(x[1]) - rank.indexOf(y[1]); }).map(function (r) { return r[1] + ' 級 <b>' + esc(r[0]) + '</b>'; }).join('、') + '<a href="../hunts/?m=' + st.m + '">看出現點</a></p>' : '') +
      '<div class="cols"><div class="mapcol"><div class="canvas' + (a ? ' picked' : '') + '"><img src="../../assets/maps/' + m.key + '.jpg" alt="' + esc(m.name) + '的地圖" width="1024" height="1024">' +
        usual.map(function (p) { return '<span class="dot" style="' + pos(p) + '"></span>'; }).join('') + fate.map(function (p) { return '<span class="dot f" style="' + pos(p) + '"></span>'; }).join('') +
        pins.map(function (p) { return '<span class="pin' + (p[2] === st.n ? ' hot' : '') + '" data-pick="' + esc(p[2]) + '" style="' + pos(p[1]) + '" title="' + p[0] + '　' + esc(p[2]) + '">' + p[0] + '</span>'; }).join('') + '</div>' +
        '<p class="key">' + (!a ? '點一種怪，看牠出現過的每個位置' : (usual.length ? '<i></i>' + esc(st.n) + '出現過的位置' : '') + (fate.length ? '<i class="f"></i>只在 FATE 期間' : '')) + '</p></div>' +
      '<div><ul class="mobs">' + (list || '<li class="empty">這張圖沒有平常就在的怪。</li>') + '</ul>' + fold2('fate', g.fate, '只在 FATE 期間出現') + fold2('once', g.once, '只有人看到過一次，多半是任務裡的') + '</div></div>';
    var img = $('main').querySelector('.canvas img'); img.addEventListener('error', function () { img.parentNode.classList.add('noimg'); img.remove(); });
    if (a && !pts && !(a[3] & NOPOS)) { var m0 = st.m, n0 = st.n; shard(st.m).then(function (v) { if (v && st.m === m0 && st.n === n0) drawMap(true); }); }
  }
  function options() {
    var g = '', out = '';
    DB.maps.forEach(function (x) { var n = group(x[0]); if (n !== g) { out += (g ? '</optgroup>' : '') + '<optgroup label="' + esc(n) + '">'; g = n; } out += '<option value="' + x[0] + '"' + (x[0] === st.m ? ' selected' : '') + '>' + esc(x[1]) + '</option>'; });
    return out + '</optgroup>';
  }

  // ── 搜尋、材料反查、所有地圖 ─────────────────────────
  /** 這隻怪在某張圖：精英連去狩獵目標（那裡有每一個出現點），其他的留在這頁 */
  function go1(r, x) {
    var t = esc(MAPS.get(x[0]).name) + (x[1] ? '<span class="lv">' + lvText(x[1], x[2]) + '</span>' : '') + (x[3] & FATE ? '<span class="lv">只在 FATE</span>' : '');
    return r[1] ? '<a href="../hunts/?m=' + x[0] + '&amp;r=' + r[1] + '">' + t + '</a>' : '<a href="' + esc(href({ m: x[0], n: r[0] })) + '" data-go>' + t + '</a>';
  }
  function hit(r) {
    return '<li class="hit"><p class="nm"><b>' + esc(r[0]) + '</b>' + tags(r) + '</p><span class="ic">' + r[3].filter(function (i) { return i !== st.i; }).slice(0, 6).map(function (i) { return icon(i, 22); }).join('') + '</span>' +
      '<p class="wh">' + (where(r, st.i).length ? where(r, st.i).map(function (x) { return go1(r, x); }).join('') : '<span class="dim">站上沒有牠的位置，只知道會掉：' + r[3].map(function (i) { return esc(DB.items[i][0]); }).join('、') + '</span>') + '</p></li>';
  }
  function hits(l) { return '<ul>' + l.slice(0, HITS).map(hit).join('') + '</ul>' + (l.length > HITS ? '<p class="empty">還有 ' + (l.length - HITS) + ' 種，請把名稱打完整一點。</p>' : ''); }
  function low(r) { return r[2].reduce(function (v, x) { return x[1] ? Math.min(v, x[1]) : v; }, 999); }
  function mat(i) { return '<a href="' + href({ i: i }) + '" data-go>' + icon(i, 28) + esc(DB.items[i][0]) + '<span>' + DROP.get(+i).length + ' 種怪</span></a>'; }
  function drawItem() {
    var l = DROP.get(st.i).slice().sort(function (a, b) { return low(a) - low(b); }), here = l.filter(function (r) { return where(r, st.i).length; }), lost = l.filter(function (r) { return !where(r, st.i).length; });
    $('main').innerHTML = '<div class="hd"><a class="back" href="?" data-go>← 所有地圖</a><h2 tabindex="-1">哪些怪會掉「' + esc(DB.items[st.i][0]) + '」<span>' + l.length + ' 種</span></h2></div><p>' + item(st.i) + '</p>' +
      (here.length ? hits(here) : '') + (lost.length ? '<p class="empty">' + (here.length ? '另外' : '') + '這些怪也會掉，但站上沒有牠們的位置：' + lost.map(function (r) { return esc(r[0]); }).join('、') + '。</p>' : '');
  }
  function drawList() {
    var q = fold(st.q).trim();
    if (q) {
      var mp = DB.maps.filter(function (x) { return fold(x[1]).indexOf(q) >= 0; }), it = Object.keys(DB.items).filter(function (i) { return fold(DB.items[i][0]).indexOf(q) >= 0; });
      var l = DB.data.filter(function (r) { return fold(r[0]).indexOf(q) >= 0; }).sort(function (a, b) { return (fold(b[0]) === q) - (fold(a[0]) === q) || !a[2].length - !b[2].length || low(a) - low(b); });
      $('main').innerHTML = (mp.length ? '<div class="tiles">' + mp.map(tile).join('') + '</div>' : '') + (it.length ? '<h3>會掉的材料</h3><div class="mats">' + it.slice(0, 24).map(mat).join('') + '</div>' : '') + (l.length ? '<h3>' + l.length + ' 種怪</h3>' + hits(l) : '') +
        (mp.length || it.length || l.length ? '' : '<p class="empty">沒有叫「' + esc(st.q) + '」的怪物、材料或地圖。副本裡的怪沒有收；材料只收已知會從怪身上掉的。</p>');
      return;
    }
    var g = '', out = '';
    DB.maps.forEach(function (x) { var n = group(x[0]); if (n !== g) { out += (g ? '</div>' : '') + '<h3>' + esc(n) + '</h3><div class="tiles">'; g = n; } out += tile(x); });
    $('main').innerHTML = out + '</div>';
  }
  function tile(x) { var l = mapParts(x[0]).usual; return '<a class="tile" href="?m=' + x[0] + '" data-go><b>' + esc(x[1]) + '</b><span>' + [range(l, x[0]), l.length + ' 種'].filter(Boolean).join('・') + '</span></a>'; }

  // ── 狀態與網址 ───────────────────────────────────────
  function draw() { if (st.m) drawMap(); else if (st.i) drawItem(); else drawList(); }
  function url() { var o = {}; if (st.m) { o.m = st.m; if (st.n) o.n = st.n; } else if (st.i) o.i = st.i; else if (st.q) o.q = st.q; return location.pathname + (Object.keys(o).length ? href(o) : ''); }
  function read(search) {
    var p = new URLSearchParams(search), n = (p.get('n') || '').trim(), r = BY.get(n), m = +p.get('m'), i = +p.get('i');
    st = { m: MAPS.has(m) ? m : 0, n: '', i: DROP.has(i) ? i : 0, q: (p.get('q') || '').trim() };
    if (r && !r[1]) { if (!st.m && r[2].length) st.m = r[2][0][0]; if (st.m && at(r, st.m)) st.n = n; }
    if (n && !st.n && !st.m) st.q = n;                          // 不認得的名稱、精英、沒有位置的：當成搜尋
    $('q').value = st.m || st.i ? '' : st.q;
  }
  function show(scroll) {
    draw();
    var on = $('main').querySelector('.ft.on'); if (on && scroll && on.scrollIntoView) { on.scrollIntoView({ block: 'nearest' }); return; }
    var h = $('main').querySelector('h2'); if (h && !on) { h.focus({ preventScroll: true }); if (scroll) window.scrollTo(0, 0); }
  }
  function pick(n) {
    var from = document.activeElement && document.activeElement.closest('.ft'); st.n = st.n === n ? '' : n; history.replaceState(null, '', url()); drawMap(true);
    var li = Array.from($('main').querySelectorAll('.ft')).filter(function (e) { return e.dataset.n === n; })[0]; if (!li) return;
    if (from) li.querySelector('.rw').focus({ preventScroll: true }); if (li.scrollIntoView) li.scrollIntoView({ block: 'nearest' });
  }

  $('main').addEventListener('click', function (e) {
    var b = e.target.closest('[data-flag]');
    if (b) { window.SGT_copy(b.dataset.flag).then(function (ok) { if (ok && window.Toast) window.Toast.show('已複製：' + b.dataset.flag); }); return; }
    if (e.target.closest('[data-tomap]')) { $('main').querySelector('.canvas').scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
    var p = e.target.closest('[data-pick]'); if (p) { pick(p.dataset.pick); return; }
    var a = e.target.closest('a[data-go]');
    if (a && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.button) { e.preventDefault(); read(new URL(a.href, location.href).search); history.pushState(null, '', url()); show(true); }
  });
  $('main').addEventListener('change', function (e) { if (e.target.id === 'mapSel') { read('?m=' + e.target.value); history.pushState(null, '', url()); show(true); } });
  var over = function (e) { var li = e.target.closest && e.target.closest('.ft'); if (!st.m || st.n) return; $('main').querySelectorAll('.pin').forEach(function (p) { p.classList.toggle('hot', !!li && p.dataset.pick === li.dataset.n); }); };
  $('main').addEventListener('mouseover', over); $('main').addEventListener('focusin', over);
  var t = 0;
  $('q').addEventListener('input', function () { clearTimeout(t); var el = this; t = setTimeout(function () { st = { m: 0, n: '', i: 0, q: el.value.trim() }; draw(); history.replaceState(null, '', url()); }, 150); });
  window.addEventListener('popstate', function () { read(location.search); show(false); });

  fetch('../../data/bestiary/_index.json').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) {
    DB = d;
    d.maps.forEach(function (x) { MAPS.set(x[0], { name: x[1], scale: x[2], key: x[3], patch: x[4], tp: x[5] }); ON.set(x[0], []); });
    d.data.forEach(function (r) { BY.set(r[0], r); r[2].forEach(function (x) { ON.get(x[0]).push(r); }); r[3].forEach(function (i) { (DROP.get(i) || DROP.set(i, []).get(i)).push(r); }); });
    read(location.search); history.replaceState(null, '', url()); draw(); if (st.n) show(true);
  }).catch(function () { $('main').innerHTML = '<p class="empty">資料讀不到，請重新整理。</p>'; });
})();
