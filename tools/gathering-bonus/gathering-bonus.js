// gathering-bonus.js — 採集點加成（/tools/gathering-bonus/）。資料是 data/gathering-bonus.json（scripts/build-gathering-bonus.mjs）。
//
// 存檔：ffxiv_gather_stats＝{g: 獲得力, p: 鑑別力, gp: GP}（製作採集配裝頁也會寫這一份，另帶 raw＝沒吃料理的；在這裡手改過就不知道沒吃的是多少，raw 會拿掉）。
// 網址：lv=等級段的上緣（60／70／80…；0＝全部）、j=0 採掘師／1 園藝師、t=常駐 n／限時 l、q=搜尋。
(function () {
  'use strict';

  var LS = 'ffxiv_gather_stats';
  var STAT = [['g', '獲得力'], ['gp', 'GP'], ['p', '鑑別力']], SNAME = { g: '獲得力', gp: 'GP', p: '鑑別力' };
  var TIERS = [[100, '91–100'], [90, '81–90'], [80, '71–80'], [70, '61–70'], [60, '51–60'], [50, '1–50'], [0, '全部']];
  var LIMIT = ['', '限時', '傳說', '短暫'];
  var DB = null, groups = [], mine = { g: 0, p: 0, gp: 0 };
  var S = { lv: 100, j: '', t: '', q: '' };
  var MJ = window.MyJobs, byLv = null;      // byLv＝這一段是照哪個職業的等級挑的 {name, lv}

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fold(s) { return window.SGT_fold ? window.SGT_fold(s) : String(s == null ? '' : s).toLowerCase(); }
  function num(n) { return n.toLocaleString('en-US'); }

  function readStats() {
    var o = null;
    try { o = JSON.parse(localStorage.getItem(LS)); } catch (e) { /* 壞掉就當沒填 */ }
    STAT.forEach(function (s) { var v = o && Math.floor(Number(o[s[0]])); mine[s[0]] = v > 0 && v < 100000 ? v : 0; });
  }
  function saveStats() {
    try { localStorage.setItem(LS, JSON.stringify(mine)); }
    catch (e) { if (window.Toast) window.Toast.show('瀏覽器存不進去，下次要重填。'); }
  }

  // ── 篩選 ───────────────────────────────────────────
  function hay(n) {
    if (!n.h) n.h = fold([DB.maps[n[4]], n[3]].concat(n[9].map(function (i) { return DB.items[i]; })).join(' '));
    return n.h;
  }
  function pool() {
    var words = fold(S.q.trim()).split(/\s+/).filter(Boolean);
    return DB.nodes.filter(function (n) {
      return (words.length || !S.lv || (n[2] <= S.lv && n[2] > (S.lv === 50 ? 0 : S.lv - 10))) &&      // 有打字就不看等級段：找東西時不必先猜它在哪一段
        (S.j === '' || n[1] === +S.j) && (!S.t || (S.t === 'n') === !n[7]) && words.every(function (w) { return hay(n).indexOf(w) >= 0; });
    });
  }
  function bonuses(n) { return n[8].map(function (id) { return DB.bonus[id]; }); }

  // ── 上面的總表：每項數值過了幾個、再加多少會多幾個 ──────
  function sumHtml(list) {
    return STAT.map(function (s) {
      var need = [];
      list.forEach(function (n) { bonuses(n).forEach(function (b) { if (b[0] === s[0]) need.push(b[1]); }); });
      if (!need.length) return '<div class="sm"><h2>' + s[1] + '</h2><p class="dim">這裡的採集點沒有' + s[1] + '的條件</p></div>';
      need.sort(function (a, b) { return a - b; });
      var v = mine[s[0]], got = need.filter(function (x) { return x <= v; }).length, next = need.find(function (x) { return x > v; }), max = need[need.length - 1];
      var line = !v ? '門檻 ' + (need[0] === max ? num(max) : num(need[0]) + '–' + num(max))
        : next == null ? '全部都過了'
          : '再加 <b>' + num(next - v) + '</b> 會多過 ' + need.filter(function (x) { return x === next; }).length + ' 個' + (next === max ? '，就全過了' : '；加 ' + num(max - v) + ' 全過');
      return '<div class="sm"><h2>' + s[1] + '</h2><p class="big">' + (v ? got + '<span>／' + need.length + ' 個採集點過門檻</span>' : '—<span> 上面還沒填</span>') + '</p><p' + (v && next == null ? ' class="ok"' : '') + '>' + line + '</p></div>';
    }).join('');
  }

  // ── 清單：門檻一樣的採集點放一起 ───────────────────────
  function effect(b) {
    if (b[2] === 'yield') return '多拿 ' + b[3] + ' 個';
    if (b[2] === 'times') return '多採 ' + b[3] + ' 次';
    if (b[2] === 'item') return '裝備時才採得到';
    return '額外獎勵 +' + b[3] + '%' + (b[4] ? '，到 ' + num(b[4]) + ' 是 +' + b[5] + '%' : '');
  }
  function condHtml(id) {
    var b = DB.bonus[id];
    if (b[0] === 'item') return '<li><span class="cv">' + esc(DB.items[b[1]]) + '</span><span class="ce">' + effect(b) + '</span></li>';
    var v = mine[b[0]], st = '';
    if (v >= b[1]) st = b[4] && v < b[4] ? '<span class="st ok">✓ 過了，離上限差 ' + num(b[4] - v) + '</span>' : '<span class="st ok">✓ 過了</span>';
    else if (v) st = '<span class="st no">差 ' + num(b[1] - v) + '</span>';
    return '<li><span class="cv">' + SNAME[b[0]] + ' <b>' + num(b[1]) + '</b></span><span class="ce">' + effect(b) + '</span>' + st + '</li>';
  }
  function nodeHtml(n) {
    return '<li class="n"><span class="np"><a href="../zone/?m=' + n[4] + '">' + esc(DB.maps[n[4]]) + '</a> <span class="xy">(' + n[5] + ', ' + n[6] + ')</span></span>' +
      '<span class="dim">Lv' + n[2] + ' ' + esc(n[3]) + (n[7] ? '・' + LIMIT[n[7]] : '') + '</span><span class="ni">' +
      n[9].map(function (i) { return '<a href="../market/?item=' + i + '">' + esc(DB.items[i]) + '</a>'; }).join('、') + '</span></li>';
  }
  function listHtml(list) {
    var g = new Map();
    list.forEach(function (n) { var k = n[8].join(); if (!g.has(k)) g.set(k, []); g.get(k).push(n); });
    groups = Array.from(g.entries()).sort(function (a, b) {
      if (!a[0] !== !b[0]) return a[0] ? -1 : 1;                               // 沒有加成的放最後
      var x = a[1][0], y = b[1][0];
      return y[2] - x[2] || (x[7] ? 1 : 0) - (y[7] ? 1 : 0) || DB.bonus[x[8][0]][1] - DB.bonus[y[8][0]][1];
    });
    return groups.map(function (e) {
      var ids = e[0] ? e[1][0][8] : [];
      if (!ids.length && !S.q.trim()) return '';
      return '<section class="g"><ul class="cs">' + (ids.length ? ids.map(condHtml).join('') : '<li class="dim">這些採集點沒有加成</li>') + '</ul><ul class="ns">' + e[1].map(nodeHtml).join('') + '</ul></section>';
    }).join('');
  }

  /** 沒指定等級段：照記錄的採掘師、園藝師等級挑，兩個都有就看高的 */
  function autoTier() {
    byLv = null; if (!MJ) return;
    var l = MJ.known(S.j === '' ? ['MIN', 'BTN'] : [['MIN', 'BTN'][S.j]]).sort(function (a, b) { return b.lv - a.lv; })[0]; if (!l) return;
    byLv = l; S.lv = Math.max(50, Math.ceil(l.lv / 10) * 10);
  }
  /** 數值還是空的、料理頁填過，就可以帶過來；不然說明這一段是怎麼挑的 */
  function bring() {
    if (!MJ) return;
    var el = $('bring'), f = mine.g || mine.p || mine.gp ? null : MJ.food([72, 73, 10]), t = '';
    MJ.style(); el.className = 'mj';
    if (f) t = '<span>你在料理頁填過' + [['獲得力', 72], ['鑑別力', 73], ['GP', 10]].filter(function (x) { return f[x[1]]; }).map(function (x) { return x[0] + ' ' + num(f[x[1]]); }).join('、') + '（沒吃料理的）</span><button type="button">帶過來</button>';
    else if (byLv && !S.q.trim()) t = '<span>照你記錄的' + esc(byLv.name) + ' Lv' + byLv.lv + '，先列這一段</span>';
    el.innerHTML = t; el.hidden = !t;
  }
  function chips(el, list, cur, key) {
    $(el).innerHTML = list.map(function (x) { return '<button type="button" class="chip" data-v="' + x[0] + '" aria-pressed="' + (String(cur) === String(x[0])) + '">' + x[1] + '</button>'; }).join('');
    $(el).dataset.key = key;
  }
  function render() {
    var list = pool(), withB = list.filter(function (n) { return n[8].length; }), none = list.length - withB.length;
    chips('tiers', TIERS, S.q.trim() ? 0 : S.lv, 'lv');
    chips('jobs', [['', '採掘＋園藝'], ['0', '採掘師'], ['1', '園藝師']], S.j, 'j');
    chips('kinds', [['', '全部'], ['n', '常駐'], ['l', '限時']], S.t, 't');
    bring();
    $('sum').innerHTML = sumHtml(withB);
    $('sum').hidden = !withB.length;
    $('out').innerHTML = (list.length ? listHtml(list) : '<p class="empty">' + (S.q ? '找不到這個物品或地圖的採集點。' : '沒有符合的採集點。') + '</p>') +
      (none && !S.q.trim() ? '<p class="dim last">另外有 ' + none + ' 個採集點沒有任何加成，沒列出來。</p>' : '');
    var p = new URLSearchParams();
    if (!byLv && (S.lv !== 100 || MJ && MJ.known(['MIN', 'BTN']).length)) p.set('lv', S.lv);        // 自動挑的不寫；自己挑的一定寫，不然重新整理又被換掉
    if (S.j !== '') p.set('j', S.j);
    if (S.t) p.set('t', S.t);
    if (S.q.trim()) p.set('q', S.q.trim());
    var qs = p.toString();
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : ''));
  }

  // ── 事件 ───────────────────────────────────────────
  ['tiers', 'jobs', 'kinds'].forEach(function (id) {
    $(id).addEventListener('click', function (e) {
      var b = e.target.closest('[data-v]');
      if (!b || !DB) return;
      var v = b.dataset.v;
      if (id === 'tiers') { S.lv = +v; S.q = ''; $('q').value = ''; byLv = null; } else S[$(id).dataset.key] = v;
      if (id === 'jobs') { if (byLv) autoTier(); if (MJ && v) MJ.use(['MIN', 'BTN'][v]); }
      render();
      $(id).querySelector('[data-v="' + v + '"]').focus({ preventScroll: true });
    });
  });
  $('stats').addEventListener('input', function (e) {
    var k = e.target.dataset.s;
    if (!k || !DB) return;
    var v = Math.floor(Number(e.target.value));
    mine[k] = v > 0 && v < 100000 ? v : 0;
    saveStats(); render();
  });
  $('bring').addEventListener('click', function (e) {
    if (!e.target.closest('button')) return;
    var f = MJ.food([72, 73, 10]); if (!f) return;
    mine = { g: f[72], p: f[73], gp: f[10] };
    try { localStorage.setItem(LS, JSON.stringify(Object.assign({ raw: mine }, mine))); } catch (x) { if (window.Toast) window.Toast.show('瀏覽器存不進去，下次要重填。'); }
    fill(); render(); $('in-g').focus({ preventScroll: true });
  });
  $('q').addEventListener('input', function () { S.q = this.value; if (DB) render(); });
  function fill() { STAT.forEach(function (s) { $('in-' + s[0]).value = mine[s[0]] || ''; }); }
  function again() { if (DB) { readStats(); fill(); render(); } }
  window.addEventListener('storage', function (e) { if (!e.key || e.key === LS) again(); });
  window.addEventListener('pageshow', function (e) { if (e.persisted) again(); });

  fetch('../../data/gathering-bonus.json').then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (db) {
    DB = db;
    var p = new URLSearchParams(location.search), lv = p.get('lv');
    if (TIERS.some(function (t) { return String(t[0]) === lv; })) S.lv = +lv;
    if (p.get('j') === '0' || p.get('j') === '1') S.j = p.get('j');
    if (!p.has('lv') && !p.get('q')) autoTier();
    if (p.get('t') === 'n' || p.get('t') === 'l') S.t = p.get('t');
    S.q = $('q').value = p.get('q') || '';
    readStats(); fill(); render();
  }).catch(function (e) { $('out').innerHTML = '<p class="empty">載入失敗：' + esc(e.message) + '。重新整理再試一次。</p>'; });

  var keys = [{ keys: 's', label: '聚焦搜尋框', run: function () { $('q').focus(); $('q').select(); } }];
  if (window.SGT_SHORTCUTS) window.SGT_SHORTCUTS.register(keys);
  else (window.SGT_SHORTCUTS_PENDING = window.SGT_SHORTCUTS_PENDING || []).push(keys);
})();
