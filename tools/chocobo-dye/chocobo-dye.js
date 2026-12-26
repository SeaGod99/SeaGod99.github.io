// chocobo-dye.js — 陸行鳥染色計算（/tools/chocobo-dye/）。資料是 data/chocobo-dye.json（scripts/build-chocobo-dye.mjs）。
//
// 算法：六種果實兩兩相反，所以只要決定三個數（紅、綠、藍各加深或變淡幾次）。先用方程式算出理想值，再在附近找
//   「最接近的顏色就是目標」而且離目標最近的整數解；順序用最少換幾次果實、過程中三色都不超出 0–255 的走法。
// 存檔：ffxiv_chocobo_dye＝{from, to, done:[餵完的步驟]}。網址：from、to＝顏色 id。
(function () {
  'use strict';

  var LS = 'ffxiv_chocobo_dye';
  var DB = null, byId = null, S = { from: 0, to: 0, done: [] }, plan = null, prices = null, priceState = '';

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function num(n) { return n.toLocaleString('en-US'); }
  function rgb(c) { return 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')'; }
  function col(c) { return [c[2], c[3], c[4]]; }

  // ── 算 ─────────────────────────────────────────────
  function dist(a, b) { return Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]) + (a[2] - b[2]) * (a[2] - b[2])); }
  /** 離這個 RGB 最近的兩個顏色 */
  function nearest(v) {
    var a = null, b = null;
    DB.colors.forEach(function (c) { var d = dist(v, col(c)); if (!a || d < a.d) { b = a; a = { c: c, d: d }; } else if (!b || d < b.d) b = { c: c, d: d }; });
    return [a, b];
  }
  /** 三個數：正＝加深（果實 0／2／4）、負＝變淡（果實 1／3／5） */
  function mix(from, n) {
    var k = DB.step;
    return [from[0] + k * (n[0] - n[1] - n[2]), from[1] + k * (n[1] - n[0] - n[2]), from[2] + k * (n[2] - n[0] - n[1])];
  }
  function inside(v) { return v.every(function (x) { return x >= 0 && x <= 255; }); }
  function order(from, use) {
    // use: [[果實索引, 顆數]…]。狀態＝各餵了幾顆＋上一種（編成一個整數），一層＝多換一次果實
    var m = use.length, n = use.map(function (u) { return u[1]; }), d = use.map(function (u) { return DB.fruits[u[0]].slice(2, 5).map(function (x) { return x * DB.step; }); });
    var w = [1, n[0] + 1, (n[0] + 1) * ((n[1] || 0) + 1)], size = w[2] * ((n[2] || 0) + 1), end = 0, prev = new Int32Array(size * m).fill(-2), level = [], next, i, j, q;
    for (i = 0; i < m; i++) end += w[i] * n[i];
    function got(s, k) { return Math.floor(s / w[k]) % (n[k] + 1); }
    function run(s, last, from0) {
      var v = from.slice();
      for (i = 0; i < m; i++) for (q = 0; q < 3; q++) v[q] += d[i][q] * got(s, i);
      for (j = 0; j < m; j++) {
        if (j === last) continue;
        for (var c = got(s, j) + 1, r = v[0], g = v[1], b = v[2], t = s; c <= n[j]; c++) {        // 一路餵同一種，每一個可以停的地方都記
          r += d[j][0]; g += d[j][1]; b += d[j][2]; t += w[j];
          if (r < 0 || r > 255 || g < 0 || g > 255 || b < 0 || b > 255) break;
          if (prev[t * m + j] !== -2) continue;
          prev[t * m + j] = from0; next.push(t * m + j);
        }
      }
    }
    next = level; run(0, -1, -1);
    while (level.length) {
      for (i = 0; i < level.length; i++) if (Math.floor(level[i] / m) === end) {
        var steps = [];
        for (var x = level[i]; x >= 0; x = prev[x]) { var k = x % m, p = prev[x]; steps.unshift([use[k][0], got(Math.floor(x / m), k) - (p < 0 ? 0 : got(Math.floor(p / m), k))]); }
        return steps;
      }
      next = [];
      for (var y = 0; y < level.length; y++) run(Math.floor(level[y] / m), level[y] % m, level[y]);
      level = next;
    }
    return null;
  }
  function solve(fromId, toId) {
    var from = col(byId.get(fromId)), want = byId.get(toId), to = col(want), k = 2 * DB.step;
    var d = [0, 1, 2].map(function (i) { return to[i] - from[i]; }), mid = [-(d[1] + d[2]) / k, -(d[0] + d[2]) / k, -(d[0] + d[1]) / k].map(Math.round), best = null;
    for (var a = -4; a <= 4; a++) for (var b = -4; b <= 4; b++) for (var c = -4; c <= 4; c++) {
      var n = [mid[0] + a, mid[1] + b, mid[2] + c], v = mix(from, n);
      if (!inside(v)) continue;
      var e = dist(v, to), t = Math.abs(n[0]) + Math.abs(n[1]) + Math.abs(n[2]);
      if (best && (e > best.e + 1e-9 || (Math.abs(e - best.e) < 1e-9 && t >= best.t))) continue;
      if (nearest(v)[0].c !== want) continue;
      best = { n: n, v: v, e: e, t: t };
    }
    if (!best) return null;
    var use = best.n.map(function (x, i) { return [i * 2 + (x < 0 ? 1 : 0), Math.abs(x)]; }).filter(function (u) { return u[1]; });
    var second = nearest(best.v)[1], steps = use.length ? order(from, use) : [];
    return steps && { total: best.t, use: use, steps: steps, end: best.v, second: second, gap: second.d - best.e };
  }
  window.ChocoboDye = { solve: function (f, t) { return solve(f, t); }, nearest: function (v) { return nearest(v); } };       // 給回歸用

  // ── 存檔 ───────────────────────────────────────────
  function save() {
    try { localStorage.setItem(LS, JSON.stringify({ from: S.from, to: S.to, done: S.done })); } catch (e) { /* 只是下次不記得 */ }
    history.replaceState(null, '', location.pathname + (S.to ? '?' + (S.from !== DB.start ? 'from=' + S.from + '&' : '') + 'to=' + S.to : ''));
  }

  // ── 畫面 ───────────────────────────────────────────
  function sw(v, cls) { return '<span class="sw ' + (cls || '') + '" style="background:' + rgb(v) + '"></span>'; }
  function palette() {
    $('pal').innerHTML = Object.keys(DB.shades).map(function (s) {
      return '<section><h3>' + esc(DB.shades[s]) + '</h3><div class="pg">' + DB.colors.filter(function (c) { return c[5] === +s; }).map(function (c) {
        return '<button type="button" class="pc" data-to="' + c[0] + '" aria-pressed="' + (S.to === c[0]) + '">' + sw(col(c)) + '<span>' + esc(c[1]) + '</span></button>';
      }).join('') + '</div></section>';
    }).join('');
  }
  function priceHtml() {
    var ask = plan.use.filter(function (u) { return DB.fruits[u[0]][5]; });
    if (!ask.length) return '';
    if (priceState === 'busy') return '<p class="sm">查價中…</p>';
    if (priceState === 'err') return '<p class="sm">市場資料暫時連不上。<button type="button" class="link" id="price">再試一次</button></p>';
    if (!prices) return '<button type="button" class="chip" id="price">查這些果實要多少錢</button>';
    var none = [], sum = 0;
    ask.forEach(function (u) { var p = prices[DB.fruits[u[0]][0]]; if (p) sum += p * u[1]; else none.push(DB.fruits[u[0]][1]); });
    return '<p class="sm">照全 DC（陸行鳥）最低價約 <b>' + num(sum) + ' G</b>，買越多會比這個貴' + (none.length ? '；' + none.map(esc).join('、') + '現在沒人賣' : '') + '。</p>';
  }
  function result() {
    var from = byId.get(S.from), to = byId.get(S.to);
    if (!to) { $('res').innerHTML = '<p class="empty">選一個想要的顏色，這裡會列出要餵什麼、照什麼順序。</p>'; return; }
    var head = '<div class="ft">' + sw(col(from), 'big') + '<span aria-hidden="true">→</span>' + sw(col(to), 'big') + '<div><h2>' + esc(to[1]) + '</h2><p class="sm">從' + esc(from[1]) + '開始</p></div></div>';
    if (from === to) { $('res').innerHTML = head + '<p class="sm">現在就是這個顏色。</p>'; return; }
    if (!plan) { $('res').innerHTML = head + '<p class="sm">從這個顏色出發算不出剛好的組合。先餵一顆' + esc(DB.lemon[1]) + '變回' + esc(byId.get(DB.start)[1]) + '，再從頭算。</p>'; return; }
    var all = plan.steps.length && S.done.length === plan.steps.length;
    $('res').innerHTML = head + '<ul class="us">' + plan.use.map(function (u) { var f = DB.fruits[u[0]]; return '<li><a href="../market/?item=' + f[0] + '">' + esc(f[1]) + '</a><b>' + u[1] + ' 顆</b></li>'; }).join('') + '</ul><p class="sm">一共 ' + plan.total + ' 顆。</p>' + priceHtml() +
      '<h3>照這個順序餵</h3><ol class="st">' + plan.steps.map(function (s, i) {
        var on = S.done.indexOf(i) >= 0;
        return '<li><label><input type="checkbox" data-i="' + i + '"' + (on ? ' checked' : '') + '><span>' + esc(DB.fruits[s[0]][1]) + ' <b>×' + s[1] + '</b></span></label></li>';
      }).join('') + '</ol>' + (all ? '<p class="ok">餵完了。大約 6 小時後到鳥棚看結果，這段時間不要把牠帶出來。</p>' : '') +
      (plan.gap < 6 ? '<p class="wr">這個顏色跟「' + esc(plan.second.c[1]) + '」很接近，有機會變成那一個。</p>' : '');
  }
  function calc() { plan = S.to && S.to !== S.from ? solve(S.from, S.to) : null; S.done = S.done.filter(function (i) { return plan && i < plan.steps.length; }); }
  function pick(from, to) { S.from = from; S.to = to; S.done = []; prices = null; priceState = ''; calc(); save(); mark(); result(); }
  function mark() {
    $('from').value = S.from; $('fromSw').innerHTML = sw(col(byId.get(S.from)));
    Array.prototype.forEach.call(document.querySelectorAll('.pc'), function (b) { b.setAttribute('aria-pressed', String(+b.dataset.to === S.to)); });
  }
  async function loadPrices() {
    var ids = plan.use.map(function (u) { return DB.fruits[u[0]]; }).filter(function (f) { return f[5]; }).map(function (f) { return f[0]; }), mine = plan;
    priceState = 'busy'; result();
    var agg = await window.Universalis.fetchAggregated('dc', ids);
    if (plan !== mine) return;                                       // 查的時候換了顏色
    priceState = agg ? '' : 'err';
    if (agg) { prices = {}; ids.forEach(function (i) { var a = (agg.items || {})[i], o = a && a.nq && a.nq.minListing && a.nq.minListing.dc; prices[i] = o ? o.price : 0; }); }
    result();
  }

  $('pal').addEventListener('click', function (e) {
    var b = e.target.closest('[data-to]');
    if (!b) return;
    pick(S.from, +b.dataset.to);
    var r = $('res');
    if (window.matchMedia && window.matchMedia('(max-width: 900px)').matches && r.scrollIntoView) r.scrollIntoView({ block: 'start' });
  });
  $('from').addEventListener('change', function () { pick(+this.value, S.to); });
  $('res').addEventListener('change', function (e) {
    if (e.target.dataset.i == null) return;
    var i = +e.target.dataset.i;
    S.done = S.done.filter(function (x) { return x !== i; }); if (e.target.checked) S.done.push(i);
    save(); result(); $('res').querySelector('[data-i="' + i + '"]').focus({ preventScroll: true });
  });
  $('res').addEventListener('click', function (e) { if (e.target.id === 'price') loadPrices(); });

  fetch('../../data/chocobo-dye.json').then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (db) {
    DB = db; byId = new Map(db.colors.map(function (c) { return [c[0], c]; }));
    var o = null, p = new URLSearchParams(location.search), to = +p.get('to'), from = +p.get('from');
    try { o = JSON.parse(localStorage.getItem(LS) || 'null'); } catch (e) { o = null; }
    S.from = db.start;
    if (o && byId.has(o.from)) { S.from = o.from; if (byId.has(o.to)) S.to = o.to; if (Array.isArray(o.done)) S.done = o.done.filter(Number.isInteger); }
    if (byId.has(to)) { var f = byId.has(from) ? from : db.start; if (f !== S.from || to !== S.to) S.done = []; S.from = f; S.to = to; }
    $('from').innerHTML = db.colors.slice().sort(function (a, b) { return (b[0] === db.start) - (a[0] === db.start) || a[0] - b[0]; }).map(function (c) { return '<option value="' + c[0] + '">' + esc(c[1]) + (c[0] === db.start ? '（沒染過）' : '') + '</option>'; }).join('');
    $('load').hidden = true; $('main').hidden = false;
    calc(); palette(); mark(); result();
  }).catch(function (e) { $('load').textContent = '載入失敗：' + e.message + '。重新整理再試一次。'; });
})();
