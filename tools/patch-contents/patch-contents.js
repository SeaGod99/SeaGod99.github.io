// patch-contents.js — 改版內容一覽（/tools/patch-contents/）。資料 data/patch-contents/（scripts/build-patch-contents.mjs）。
//
// 網址：v=版本（預設最新）、miss=1（收藏品只列還沒有的）。
(function () {
  'use strict';
  var DB = null, CUR = null, S = { v: '', miss: false }, cache = {}, token = 0, BIG = 60;

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function num(n) { return Number(n).toLocaleString('en-US'); }
  function img(n, s) { if (!n) return '<span class="noimg"></span>'; var t = ('000000' + n).slice(-6); return '<img src="https://xivapi.com/i/' + t.slice(0, 3) + '000/' + t + '.png" alt="" width="' + s + '" height="' + s + '" loading="lazy">'; }
  function expansion(v) { return window.OfficialTerms && window.OfficialTerms.expansionLabel ? window.OfficialTerms.expansionLabel(v) : v.split('.')[0] + '.x'; }

  // ── 畫面 ───────────────────────────────────────────
  function pickHtml() {
    var top = DB.versions.slice(0, 6).map(function (x) { return '<button type="button" class="chip" data-v="' + x[0] + '" aria-pressed="' + (S.v === x[0]) + '">' + x[0] + '</button>'; }).join(''), g = '', out = '';
    DB.versions.forEach(function (x) { var e = expansion(x[0]); if (e !== g) { out += (g ? '</optgroup>' : '') + '<optgroup label="' + esc(e) + '">'; g = e; } out += '<option value="' + x[0] + '"' + (S.v === x[0] ? ' selected' : '') + '>' + x[0] + '</option>'; });
    return '<div class="chips" role="group" aria-label="最近的版本">' + top + '</div><label>所有版本<select class="in" id="ver">' + out + '</optgroup></select></label>';
  }
  function dutyHtml(l) {
    var g = {}; l.forEach(function (d) { (g[d[2]] = g[d[2]] || []).push(d); });
    return '<section id="s-duty"><h2>副本 <span>' + l.length + '</span></h2><ul class="du">' + Object.keys(g).map(function (t) {
      return g[t].map(function (d) { return '<li><a href="../duty-codex/?id=duty:' + d[1] + '">' + esc(d[0]) + '</a><span class="sub">' + esc(t) + (d[3] ? '・Lv' + d[3] : '') + '</span></li>'; }).join('');
    }).join('') + '</ul></section>';
  }
  function shelfHtml(k, l, snap) {
    var s = DB.shelves[k], have = l.filter(function (e) { return snap.has(s[2], e[2]); }).length;
    var show = S.miss ? l.filter(function (e) { return !snap.has(s[2], e[2]); }) : l;
    if (!show.length) return '<section id="s-' + k + '"><h2>' + esc(s[0]) + ' <span>' + l.length + '</span></h2><p class="sub ok">這一版的都有了 ✓</p></section>';
    var open = all[k] || show.length <= BIG, part = open ? show : show.slice(0, BIG);
    return '<section id="s-' + k + '"><h2>' + esc(s[0]) + ' <span>' + l.length + (have ? '，你有 ' + have : '') + '</span></h2><ul class="gr">' + part.map(function (e) {
      var on = snap.has(s[2], e[2]);
      return '<li><a' + (on ? ' class="on"' : '') + ' href="../../' + s[1] + '?id=' + encodeURIComponent(e[2]) + '">' + img(e[1], 36) + '<span>' + esc(e[0]) + (on ? '<small>✓ 已有</small>' : '') + '</span></a></li>';
    }).join('') + '</ul>' + (open ? '' : '<button type="button" class="chip" data-all="' + k + '">全部列出（' + show.length + '）</button>') + '</section>';
  }
  function itemRow(x, gear) { return '<li><a href="../market/?item=' + x[0] + '">' + img(x[2], 28) + '<span>' + esc(x[1]) + '</span></a>' + (gear ? '' : x[3] > 1 ? '<span class="sub">品級 ' + x[3] + '</span>' : '') + (x[4] ? '<span class="mk">可製作</span>' : '') + '</li>'; }
  function groupHtml(g, cats) {
    var gear = g === '武器' || g === '防具' || g === '飾品' || g === '製作採集工具', by = {}, n = 0;
    Object.keys(cats).forEach(function (c) { cats[c].forEach(function (x) { var k = gear ? x[3] : c; (by[k] = by[k] || []).push(x); n++; }); });
    var keys = Object.keys(by); if (gear) keys.sort(function (a, b) { return b - a; }); else keys.sort(function (a, b) { return by[b].length - by[a].length; });
    return '<section id="s-' + esc(g) + '"><h2>' + esc(g) + ' <span>' + num(n) + '</span></h2>' + keys.map(function (k) {
      var id = g + '|' + k;
      return '<details data-d="' + esc(id) + '"' + (opened[id] ? ' open' : '') + '><summary>' + (gear ? '品級 ' + k : esc(k)) + ' <span>' + by[k].length + ' 件</span></summary><div class="bd">' + (opened[id] ? '<ul class="it">' + by[k].map(function (x) { return itemRow(x, gear); }).join('') + '</ul>' : '') + '</div></details>';
    }).join('') + '</section>';
  }
  var opened = {}, all = {};
  function body() {
    var snap = window.CollectionOwned.snapshot(), nav = [], h = '';
    if (CUR.duty.length) { nav.push(['duty', '副本', CUR.duty.length]); h += dutyHtml(CUR.duty); }
    Object.keys(DB.shelves).forEach(function (k) { var l = CUR.shelf[k]; if (l) { nav.push([k, DB.shelves[k][0], l.length]); h += shelfHtml(k, l, snap); } });
    DB.groups.forEach(function (g) { if (CUR.item[g]) { var n = 0; Object.keys(CUR.item[g]).forEach(function (c) { n += CUR.item[g][c].length; }); nav.push([g, g, n]); h += groupHtml(g, CUR.item[g]); } });
    $('jump').innerHTML = nav.map(function (x) { return '<a href="#s-' + esc(x[0]) + '">' + esc(x[1]) + ' <b>' + num(x[2]) + '</b></a>'; }).join('');
    $('out').innerHTML = h;
  }
  function render() {
    $('pick').innerHTML = pickHtml(); $('miss').checked = S.miss;
    document.title = S.v + ' 版新增了什麼 | 改版內容一覽 | 水神的工具箱';
    var p = new URLSearchParams(); if (S.v !== DB.versions[0][0]) p.set('v', S.v); if (S.miss) p.set('miss', '1');
    var s = p.toString(), u = location.pathname + (s ? '?' + s : '') + location.hash; if (u !== location.pathname + location.search + location.hash) history.replaceState(null, '', u);
    body();
  }
  function go(v, push) {
    var mine = ++token; opened = {}; all = {};
    return (cache[v] ? Promise.resolve(cache[v]) : get(v + '.json')).then(function (d) {
      if (mine !== token) return;
      cache[v] = d; CUR = d; S.v = v; if (push) history.pushState(null, '', location.pathname + '?v=' + v + (S.miss ? '&miss=1' : '')); render();
    }).catch(function (e) { if (mine === token) { $('jump').innerHTML = ''; $('out').innerHTML = '<p class="empty" role="alert">' + esc(v) + ' 版的資料讀不到（' + esc(e.message) + '），再選一次試試。</p>'; } });
  }

  // ── 事件 ───────────────────────────────────────────
  $('pick').addEventListener('click', function (e) { var b = e.target.closest('[data-v]'); if (b) go(b.dataset.v, true).then(function () { var n = $('pick').querySelector('[data-v="' + S.v + '"]'); if (n) n.focus({ preventScroll: true }); }); });
  $('pick').addEventListener('change', function (e) { if (e.target.id === 'ver') go(e.target.value, true).then(function () { $('ver').focus({ preventScroll: true }); }); });
  $('miss').addEventListener('change', function () { S.miss = this.checked; render(); });
  $('out').addEventListener('click', function (e) { var b = e.target.closest('[data-all]'); if (b) { all[b.dataset.all] = 1; body(); } });
  // 新的圖示舊站沒有（例：幻夢），改向 v2 要；error 不會冒泡，用 capture
  $('out').addEventListener('error', function (e) {
    var i = e.target, m = i.tagName === 'IMG' && !i.dataset.retry && /\/i\/(\d{6}\/\d{6})\.png$/.exec(i.src); if (!m) return;
    i.dataset.retry = '1'; i.src = 'https://v2.xivapi.com/api/asset?path=ui/icon/' + m[1] + '.tex&format=png';
  }, true);
  // 展開才畫裡面的清單：2.0 有上萬件
  $('out').addEventListener('toggle', function (e) {
    var k = e.target.dataset && e.target.dataset.d; if (!k) return;
    if (!e.target.open) { delete opened[k]; return; }
    if (opened[k]) return; opened[k] = 1;
    var i = k.indexOf('|'), g = k.slice(0, i), v = k.slice(i + 1), gear = g === '武器' || g === '防具' || g === '飾品' || g === '製作採集工具', l = [];
    Object.keys(CUR.item[g]).forEach(function (c) { if (gear) l = l.concat(CUR.item[g][c].filter(function (x) { return String(x[3]) === v; })); else if (c === v) l = CUR.item[g][c]; });
    e.target.querySelector('.bd').innerHTML = '<ul class="it">' + l.map(function (x) { return itemRow(x, gear); }).join('') + '</ul>';
  }, true);
  function read() { var p = new URLSearchParams(location.search), v = p.get('v'); S.miss = p.get('miss') === '1'; return DB.versions.some(function (x) { return x[0] === v; }) ? v : DB.versions[0][0]; }
  window.addEventListener('popstate', function () { if (DB) { var v = read(); if (v !== S.v) go(v); else render(); } });
  function again() { if (CUR) body(); }
  window.addEventListener('storage', function (e) { if (!e.key || Object.keys(DB ? DB.shelves : {}).some(function (k) { return DB.shelves[k][2] === e.key; })) again(); });
  window.addEventListener('pageshow', function (e) { if (e.persisted) again(); });

  function get(f) { return fetch('../../data/patch-contents/' + f).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }); }
  get('_index.json').then(function (d) {
    DB = d; $('load').hidden = true; $('main').hidden = false; return go(read());
  }).catch(function (e) { $('load').textContent = '載入失敗：' + e.message + '。重新整理再試一次。'; });
})();
