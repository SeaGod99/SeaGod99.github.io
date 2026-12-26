// treasure-route.js — 挖寶排路線（/tools/treasure-route/）的畫面。算法在 route.js。
//
// 資料：treasure-maps.json（地點，順序不能改——存檔和連結都用「第幾個」）、places.json（傳送點與出入口）、maps.json（底圖）、treasure-fragments.json（解讀後的圖片）。
// 存檔：ffxiv_treasure_route＝{v:1, g:寶圖 id, stops:[[寶圖 id, 第幾個, 誰的, 挖完了 0/1]…]}。
// 網址：g=G17（寶圖種類）；#r=<寶圖 id>.<第幾個>~<名字>_…：打開先看，按「存成我的」才寫進存檔。
(function () {
  'use strict';
  var LS = 'ffxiv_treasure_route', MAX = 40, R = window.TreasureRoute;
  var G = [], BY = {}, MAPS = {}, P = null, FRAG = {};
  var S = { g: 0, z: 0, guest: false }, stops = [], past = [], bad = false;

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fold(s) { return window.SGT_fold ? window.SGT_fold(s) : String(s == null ? '' : s).toLowerCase(); }
  function toast(t, k) { if (window.Toast) window.Toast.show(t, k); }
  function label(g) { return g.grade + (g.aliases ? '／' + g.aliases.map(function (a) { return a.grade; }).join('／') : ''); }
  function xy(p) { return 'X ' + p.x.toFixed(1) + '　Y ' + p.y.toFixed(1); }
  function pc(v, z) { return (Math.max(0, Math.min(1, (v - 1) * (MAPS[z].sizeFactor / 100) / 41)) * 100).toFixed(2) + '%'; }
  function pos(p, z) { return 'left:' + pc(p[0], z) + ';top:' + pc(p[1], z); }
  function loc(s) { return BY[s[0]].locations[s[1]]; }

  // ── 傳送點 ─────────────────────────────────────────
  /** 這張地圖可以從哪裡開始飛。名稱帶「[深層迷宮]」的是入口的傳送網，不是傳送點；沒有傳送點的圖從隔壁城市走進來 */
  function starts(z) {
    var own = (P.maps[z] || []).filter(function (r) { return r[1] === 1 && r[0].indexOf('[') < 0; }).map(function (r) { return { name: r[0], at: [r[2], r[3]] }; });
    if (own.length) return own;
    return (P.maps[z] || []).filter(function (r) { return r[1] === 3 && P.info[r[4]] && P.info[r[4]][2] === 0; }).map(function (r) {
      var t = (P.maps[r[4]] || []).filter(function (x) { return x[1] === 1; })[0];
      return { name: t ? t[0] : r[0], at: [r[2], r[3]], extra: 2, via: r[0] };
    });
  }

  // ── 存檔 ───────────────────────────────────────────
  function clean(l) {
    return (Array.isArray(l) ? l : []).filter(function (s) { return Array.isArray(s) && BY[s[0]] && BY[s[0]].locations[s[1]]; }).slice(0, MAX).map(function (s) { return [+s[0], +s[1], String(s[2] || '').slice(0, 12), s[3] ? 1 : 0]; });
  }
  function read() {
    var o = null; bad = false;
    try { var t = localStorage.getItem(LS); if (t) { o = JSON.parse(t); if (!o || typeof o !== 'object' || !Array.isArray(o.stops)) bad = true; } } catch (e) { bad = true; }
    if (bad) { toast('存過的路線讀不出來。這次排的不會存起來，免得蓋掉原本的。', 'err'); o = null; }
    return o || {};
  }
  function save() {
    if (S.guest || bad) return;
    try { localStorage.setItem(LS, JSON.stringify({ v: 1, g: S.g, stops: stops })); } catch (e) { toast('存不進去，瀏覽器的空間可能滿了。', 'err'); }
  }
  function change(fn) { past.push(JSON.stringify(stops)); if (past.length > 50) past.shift(); fn(); save(); render(); }

  function add(g, i, who) {
    if (stops.length >= MAX) { toast('最多 ' + MAX + ' 張', 'err'); return false; }
    stops.push([g, i, who || '', 0]); return true;
  }

  // ── 路線 ───────────────────────────────────────────
  /** 同一個地方的圖併成一站。→ [{z, total, stops:[{at, n, own:[stops 的索引], leg}]}] */
  function route() {
    var zs = {}, no = 0;
    stops.forEach(function (s, i) { var l = loc(s), z = zs[l.mapId] = zs[l.mapId] || {}, k = l.x + ',' + l.y; (z[k] = z[k] || { x: l.x, y: l.y, own: [] }).own.push(i); });
    return Object.keys(zs).map(Number).sort(function (a, b) { return P.order.indexOf(a) - P.order.indexOf(b) || a - b; }).map(function (z) {
      var pts = Object.keys(zs[z]).sort().map(function (k) { return zs[z][k]; }), st = starts(z);     // 先排序再算：加入的先後不影響結果
      var r = R.plan(pts.map(function (p) { return [p.x, p.y]; }), st);
      return { z: z, stops: r.order.map(function (i, k) { var l = r.legs[k], p = pts[i]; return { x: p.x, y: p.y, own: p.own, n: ++no, fly: l.fly, tp: l.from < 0 ? null : st[l.from], prev: k ? pts[r.order[k - 1]] : null }; }) };
    });
  }
  function names(p) { return p.own.map(function (i) { return stops[i][2]; }).filter(Boolean).join('、'); }
  function goText(p) { return p.tp ? '傳送到 ' + p.tp.name + (p.tp.via ? '再走進來' : '') : '從上一站直接飛'; }
  function lineOf(z, p) { return p.n + '. ' + MAPS[z].name + ' (' + p.x.toFixed(1) + ', ' + p.y.toFixed(1) + ') ' + goText(p) + (p.own.length > 1 ? ' ' + p.own.length + '張' : '') + (names(p) ? ' ' + names(p) : ''); }
  function allLines() { var o = []; route().forEach(function (r) { r.stops.forEach(function (p) { o.push(lineOf(r.z, p)); }); }); return o; }

  // ── 畫面：挑位置 ───────────────────────────────────
  function zonesOf(g) { var o = []; g.locations.forEach(function (l) { if (o.indexOf(l.mapId) < 0) o.push(l.mapId); }); return o.sort(function (a, b) { return P.order.indexOf(a) - P.order.indexOf(b); }); }
  function countAt(g, i) { return stops.filter(function (s) { return s[0] === g && s[1] === i; }).length; }
  function mapImg(z) { return '<img src="../..' + MAPS[z].image.local + '" alt="" loading="lazy">'; }
  function crop(l) {
    var z = l.mapId, u = 41 / (MAPS[z].sizeFactor / 100) / 10, v = u * 207 / 174, f = function (c, s) { return (((c - 1) * (MAPS[z].sizeFactor / 100) / 41 * s - 0.5) / (s - 1) * 100).toFixed(1) + '%'; };
    return '<span class="pic" style="background-image:url(../..' + MAPS[z].image.local + ');background-size:' + (u * 100).toFixed(0) + '% ' + (v * 100).toFixed(0) + '%;background-position:' + f(l.x, u) + ' ' + f(l.y, v) + '"><i aria-hidden="true">✕</i></span>';
  }
  function pickHtml(g) {
    var z = S.z, fr = FRAG[g.id] || {}, n = 0, pins = '', cells = '';
    g.locations.forEach(function (l, i) {
      if (l.mapId !== z) return;
      var c = countAt(g.id, i), t = '第 ' + (++n) + ' 個點，' + xy(l) + (c ? '，已加 ' + c + ' 張' : '');
      pins += '<span class="pin' + (c ? ' has' : '') + '" data-add="' + i + '" style="' + pos([l.x, l.y], z) + '" title="' + xy(l) + '" aria-hidden="true">' + n + '</span>';     // 下面的圖片清單是同一件事，鍵盤和螢幕閱讀器用那邊
      cells += '<li><button type="button" class="f' + (c ? ' has' : '') + '" data-add="' + i + '" aria-label="加入' + t + '">' + (fr[i] ? '<img class="pic" src="../../assets/img/treasure-fragments/' + fr[i] + '" alt="" loading="lazy">' : crop(l)) +
        '<span class="cap">' + n + '　' + xy(l).replace('　', ' ') + '</span>' + (c ? '<b>' + c + ' 張</b>' : '') + '</button></li>';
    });
    return '<div class="map">' + mapImg(z) + pins + '</div><ul class="fr">' + cells + '</ul>';
  }

  // ── 畫面：路線 ─────────────────────────────────────
  function legHtml(r) {
    var line = '', z = r.z, tps = '', used = {};
    r.stops.forEach(function (p) {
      var a = p.tp ? p.tp.at : [p.prev.x, p.prev.y], q = function (v) { return ((v - 1) * (MAPS[z].sizeFactor / 100) / 41 * 100).toFixed(2); };
      line += '<line x1="' + q(a[0]) + '" y1="' + q(a[1]) + '" x2="' + q(p.x) + '" y2="' + q(p.y) + '"' + (p.tp ? ' stroke-dasharray="2.4 1.8"' : '') + '/>';
      if (p.tp && !used[p.tp.name + p.tp.at]) { used[p.tp.name + p.tp.at] = 1; tps += '<i class="tp" style="' + pos(p.tp.at, z) + '" title="' + esc(p.tp.name) + '"></i>'; }
    });
    var n = r.stops.reduce(function (s, p) { return s + p.own.length; }, 0);
    return '<div class="leg"><h3>' + esc(MAPS[z].name) + '<small>' + n + ' 張</small></h3>' +
      '<div class="map">' + mapImg(z) + '<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><g stroke="#fff" stroke-width="2.2" opacity="0.8">' + line + '</g><g stroke="#b91c1c" stroke-width="1.1">' + line + '</g></svg>' + tps +
      r.stops.map(function (p) { return '<span class="pin ' + (done(p) ? 'off' : 'has') + '" style="' + pos([p.x, p.y], z) + '">' + p.n + '</span>'; }).join('') + '</div><ol class="st">' +
      r.stops.map(function (p) {
        return '<li' + (done(p) ? ' class="done"' : '') + '><span class="n">' + p.n + '</span><div><div class="go">' + (p.tp ? '傳送到<b> ' + esc(p.tp.name) + '</b>' + (p.tp.via ? '，走進來' : '') + '，<span class="nb">再飛 ' : '<span class="nb">從上一站直接飛 ') + Math.max(1, Math.round(p.fly)) + ' 格</span></div><div class="xy">' + xy(p) + '</div><div class="own">' +
          p.own.map(function (i) { return '<span><input class="in" data-who="' + i + '" maxlength="12" value="' + esc(stops[i][2]) + '" placeholder="誰的圖" aria-label="' + label(BY[stops[i][0]]) + ' 是誰的圖" autocomplete="off"><button type="button" data-del="' + i + '" aria-label="拿掉這張' + (stops[i][2] ? '（' + esc(stops[i][2]) + '）' : '') + '" title="拿掉">✕</button></span>'; }).join('') +
          '</div></div><div class="ok"><button type="button" class="btn" data-done="' + p.own.join() + '" aria-pressed="' + done(p) + '">' + (done(p) ? '✓ 挖完了' : '挖完了') + '</button><button type="button" class="btn" data-say="' + p.n + '">複製</button></div></li>';
      }).join('') + '</ol></div>';
  }
  function done(p) { return p.own.every(function (i) { return stops[i][3]; }); }

  function render() {
    var f = document.activeElement, k = f && f.dataset && ['add', 'zone', 'done', 'who'].filter(function (x) { return f.dataset[x] != null; })[0], key = k && '[data-' + k + '="' + f.dataset[k] + '"]' + (k === 'add' ? '.f' : '');
    var g = BY[S.g], zs = zonesOf(g); if (zs.indexOf(S.z) < 0) S.z = zs[0];
    $('grade').value = S.g; $('guest').hidden = !S.guest;
    $('zones').innerHTML = zs.map(function (z) { var c = stops.filter(function (s) { return loc(s).mapId === z; }).length; return '<button type="button" class="z" data-zone="' + z + '" aria-pressed="' + (z === S.z) + '">' + esc(MAPS[z].name) + (c ? '<b>' + c + ' 張</b>' : '') + '</button>'; }).join('');
    $('hint').textContent = (FRAG[g.id] ? '跟遊戲裡解讀出來的圖片對照，點一下就加進路線。' : '點地圖上的位置加進路線。這種寶圖沒有收到解讀後的圖片，方格裡是大地圖切出來的。') + '同一個地方有兩張就點兩下。';
    $('pick').innerHTML = pickHtml(g);
    var r = route(), n = 0, hop = 0; r.forEach(function (x) { x.stops.forEach(function (p) { n++; if (p.tp) hop++; }); });
    var left = stops.filter(function (s) { return !s[3]; }).length;
    $('sum').textContent = stops.length ? stops.length + ' 張圖，' + r.length + ' 張地圖 ' + n + ' 個地方，傳送 ' + hop + ' 次' + (left < stops.length ? left ? '，還剩 ' + left + ' 張' : '，全部挖完了' : '') : '還沒有加任何寶圖。';
    $('tools').hidden = !stops.length && !past.length; ['mac', 'txt', 'link', 'clear'].forEach(function (x) { $(x).disabled = !stops.length; }); $('undo').disabled = !past.length;
    $('jump').hidden = !stops.length; $('jump').textContent = '看路線（' + stops.length + ' 張）';
    $('out').innerHTML = r.map(legHtml).join('');
    if (key) { var e = document.querySelector(key); if (e) e.focus({ preventScroll: true }); }
    history.replaceState(null, '', '?g=' + encodeURIComponent(g.grade) + (S.guest ? location.hash : ''));
  }

  // ── 操作 ───────────────────────────────────────────
  $('grade').addEventListener('change', function () { S.g = +$('grade').value; S.z = 0; save(); render(); });
  $('zones').addEventListener('click', function (e) { var b = e.target.closest('[data-zone]'); if (b) { S.z = +b.dataset.zone; render(); } });
  $('pick').addEventListener('click', function (e) {
    var b = e.target.closest('[data-add]'), map = e.target.closest('.map');
    // 有的點只差一格多，手機上釘子會疊在一起：點地圖一律認離手指最近的那一根
    if (map) {
      var far = function (p) { var r = p.getBoundingClientRect(); return Math.hypot(r.left + r.width / 2 - e.clientX, r.top + r.height / 2 - e.clientY); }, best = b ? far(b) : 32;
      map.querySelectorAll('.pin').forEach(function (p) { var d = far(p); if (d < best) { best = d; b = p; } });
    }
    if (b) change(function () { add(S.g, +b.dataset.add); });
  });
  function hot(i) { document.querySelectorAll('.pick .pin').forEach(function (p) { p.classList.toggle('hot', p.dataset.add === i); }); }
  $('pick').addEventListener('mouseover', function (e) { var b = e.target.closest('.f'); hot(b ? b.dataset.add : null); });
  $('addPaste').addEventListener('click', function () {
    var g = BY[S.g], nm = {}, got = [], miss = [];
    zonesOf(g).forEach(function (z) { nm[z] = MAPS[z].name; });
    $('paste').value.split(/\n/).forEach(function (l) {
      if (!l.trim()) return;
      var r = R.parse(l, nm, fold); if (!r) { miss.push('看不出位置：' + l.trim().slice(0, 40)); return; }
      var best = null; g.locations.forEach(function (p, i) { if (p.mapId === r.map) { var d = R.gap([p.x, p.y], r.at); if (!best || d < best.d) best = { i: i, d: d }; } });
      if (best.d > 3) { miss.push('附近沒有 ' + label(g) + ' 的挖寶點：' + l.trim().slice(0, 40)); return; }
      got.push([best.i, r.name]);
    });
    if (got.length) change(function () { got = got.filter(function (x) { return add(S.g, x[0], x[1]); }); });
    $('pmsg').textContent = [got.length ? '加了 ' + got.length + ' 張（當作 ' + label(g) + '，取最近的挖寶點）' : ''].concat(miss).filter(Boolean).join('\n') || '還沒貼東西';
    if (got.length && !miss.length) $('paste').value = '';
  });
  $('out').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.dataset.del) change(function () { stops.splice(+b.dataset.del, 1); });
    else if (b.dataset.done) change(function () { var l = b.dataset.done.split(','), v = l.every(function (i) { return stops[i][3]; }) ? 0 : 1; l.forEach(function (i) { stops[i][3] = v; }); });
    else if (b.dataset.say) SGT_copy('/p ' + allLines()[+b.dataset.say - 1]).then(function (ok) { b.textContent = ok ? '✓' : '複製不到'; setTimeout(function () { b.textContent = '複製'; }, 1500); });
  });
  $('out').addEventListener('input', function (e) { var i = e.target.dataset.who; if (i != null) { stops[i][2] = e.target.value.trim().slice(0, 12); save(); } });
  $('undo').addEventListener('click', function () { if (past.length) { stops = JSON.parse(past.pop()); save(); render(); } });
  $('clear').addEventListener('click', function () { change(function () { stops = []; }); toast('清掉了，按「復原」可以拿回來'); });
  // 不讓瀏覽器自己跳：那樣會把網址 # 後面的分享內容換掉，重新整理就看不到別人的路線
  $('jump').addEventListener('click', function (e) { e.preventDefault(); $('route').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); });
  function done2(ok, t) { toast(ok ? t : '複製不到，瀏覽器擋掉了', ok ? 'ok' : 'err'); }
  $('mac').addEventListener('click', function () {
    var l = allLines().map(function (x) { return '/p ' + x; });
    SGT_copy(l.slice(0, 15).join('\n')).then(function (ok) { done2(ok, l.length > 15 ? '複製了前 15 站。一個巨集最多 15 行，後面的用「複製成文字」' : '複製好了，貼進遊戲的用戶巨集指令'); });
  });
  $('txt').addEventListener('click', function () { SGT_copy(allLines().join('\n')).then(function (ok) { done2(ok, '複製好了'); }); });
  $('link').addEventListener('click', function () {
    SGT_copy(location.origin + location.pathname + '#r=' + stops.map(function (s) { return s[0] + '.' + s[1] + (s[2] ? '~' + encodeURIComponent(s[2].replace(/[_~]/g, ' ')) : ''); }).join('_')).then(function (ok) { done2(ok, '連結複製好了，貼給隊友就能看'); });
  });
  $('keep').addEventListener('click', function () {
    var had = clean(read().stops), go = function () { S.guest = false; past = []; save(); if (!bad) toast('存好了', 'ok'); render(); };
    if (!had.length) { go(); return; }
    Toast.confirm('你自己排的 ' + had.length + ' 張會被換掉，要換嗎？').then(function (ok) { if (ok) go(); });
  });
  $('back').addEventListener('click', function () { S.guest = false; mine(''); render(); });

  function mine(grade) {
    var o = read(), g = G.filter(function (x) { return grade && (x.grade.toUpperCase() === grade.toUpperCase() || (x.aliases || []).some(function (a) { return a.grade === grade.toUpperCase(); })); })[0];
    stops = clean(o.stops); past = [];
    S.g = g ? g.id : BY[o.g] ? +o.g : S.g; S.z = 0;
  }
  function boot() {
    var h = /^#r=(.+)$/.exec(location.hash), l = h && clean(h[1].split('_').map(function (x) { var p = x.split('~'), a = p[0].split('.'), n = ''; try { n = decodeURIComponent(p[1] || ''); } catch (e) { /* 名字讀不出來就空著 */ } return [+a[0], +a[1], n, 0]; }));
    if (h && !l.length) toast('這個連結讀不出來，可能沒有複製完整。', 'err');
    S.guest = !!(l && l.length);
    if (S.guest) { stops = l; past = []; S.g = l[0][0]; S.z = loc(l[0]).mapId; } else mine(new URLSearchParams(location.search).get('g') || '');
    render();
  }

  Promise.all(['treasure-maps', 'places', 'maps', 'treasure-fragments'].map(function (n) { return fetch('../../data/' + n + '.json').then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }); })).then(function (a) {
    G = a[0].data; P = a[1]; FRAG = a[3].data; G.forEach(function (g) { BY[g.id] = g; }); a[2].data.forEach(function (m) { MAPS[m.id] = m; });
    // 預設：最新一種、不只一張地圖的（只有一張地圖的不太需要排）
    S.g = G.filter(function (g) { return g.series === 'G' && zonesOf(g).length > 1; }).pop().id;
    var exps = []; G.forEach(function (g) { if (exps.indexOf(g.expansion) < 0) exps.push(g.expansion); });
    $('grade').innerHTML = exps.reverse().map(function (x) { return '<optgroup label="' + esc(x || '其他') + '">' + G.filter(function (g) { return g.expansion === x; }).reverse().map(function (g) { return '<option value="' + g.id + '">' + esc(g.series === 'G' ? label(g) : g.name) + (g.portal ? '（有寶物庫）' : '') + '</option>'; }).join('') + '</optgroup>'; }).join('');
    boot();
    window.addEventListener('hashchange', function () { if (/^#r=/.test(location.hash)) boot(); });
    window.addEventListener('storage', function (e) { if (S.guest || (e.key && e.key !== LS)) return; var g = S.g, z = S.z; mine(''); S.g = g; S.z = z; render(); });
  }).catch(function (e) { $('pick').innerHTML = '<p class="empty">載入失敗：' + esc(e.message) + '。重新整理再試一次。</p>'; });
})();
