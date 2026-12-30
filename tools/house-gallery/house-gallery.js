// house-gallery.js — 房屋實景圖鑑（/tools/house-gallery/）
//
// 資料兩份：data/house-photos.json（哪些有照片、擺出來一模一樣的、樣式）＋ data/furniture.json（名稱、分類、官方說明，傢俱圖鑑共用）。
// 照片是 assets/housing/<物品 id>.avif；大圖在 assets/js/photo-viewer.js（武器圖鑑共用）。
//
// 網址：c=分類、k=細分類、t=樣式、sz=房屋大小（外牆與房頂）、dye=1、mk=1、q、id=物品 id（打開大圖）。
// 選分類、打開大圖會多一筆瀏覽紀錄：手機按上一頁是關掉大圖，不是離開這一頁。
(function () {
  'use strict';

  var PAGE = 60, SIB = 12, SIZES = ['小型', '中型', '大型'];
  // [名稱, 分區, 細分類, 封面]；分區與細分類是 furniture.json 的 areas、subs
  var GROUPS = [
    ['房子外面', [['外牆', 7, '外牆', '大型莫古外牆'], ['房頂', 7, '房頂', '木製東洋別墅房頂'], ['房門', 7, '房門', '東洋鑲金門'], ['窗戶', 7, '窗戶'], ['房頂裝飾', 7, '房頂裝飾', '風向陸行鳥'], ['外牆裝飾', 7, '外牆裝飾', '東洋朱漆遮篷'], ['門牌', 7, '門牌'], ['院牆', 7, '院牆', '東洋鑲金圍牆'], ['庭具', 5, '', '東方櫻花樹']]],
    ['房子裡面', [['內牆', 6, '內牆', '水晶畫內牆'], ['地板', 6, '地板'], ['屋頂照明', 6, '屋頂照明'], ['地毯', 4, '']]],
    ['傢俱', [['傢俱', 0, '', '故事書長椅'], ['桌台', 1, ''], ['桌上', 2, '', '生日蛋糕'], ['壁掛', 3, '', '甜美褶邊窗簾']]]
  ];
  var STYLE = { '海濱': '混合製海濱別墅外牆', '林間': '混合製林間別墅外牆', '綠洲': '石製綠洲別墅外牆', '東洋': '木製東洋別墅外牆', '雪峰': '混合製雪峰別墅外牆', '陸行鳥': '大型陸行鳥外牆', '莫古利': '中型莫古外牆', '卡邦庫爾': '大型卡邦庫爾外牆', '猴面雀': '大型猴面雀外牆', '星芒節': '星芒樹', '守護天節': '南瓜馬車', '尋蛋趣': '預言蛋巨塔', '戀人節': '戀心床' };
  var CATS = [], DB = null, ALL = [], byId = {}, themes = [];
  var S = { c: '', k: '', t: '', sz: '', q: '', dye: false, mk: false, id: 0 }, n = PAGE, shown = [], drawn = null;

  function $(id) { return document.getElementById(id); }
  function esc(s) { return window.SGT_esc(s); }
  function fold(s) { return window.SGT_fold(s); }
  function img(id) { return '../../assets/housing/' + id + '.avif'; }
  function undelta(a) { var at = 0; return a.map(function (d) { return (at += d); }); }
  function pic(id) { return '<img src="' + img(id) + '" alt="" width="640" height="640" loading="lazy" decoding="async">'; }
  function plain(e) { return !(e.ctrlKey || e.metaKey || e.shiftKey || e.button); }

  // ── 資料 ───────────────────────────────────────────
  function build(p, f) {
    DB = f; var row = {}, twin = {};
    f.data.forEach(function (r) { row[r[0]] = r; });
    p.twins.forEach(function (g) { twin[g[0]] = g; });
    GROUPS.forEach(function (g) { g[1].forEach(function (c) { CATS.push({ n: c[0], area: c[1], sub: c[2] ? f.subs.indexOf(c[2]) : -9, cover: c[3], group: g[0], list: [] }); }); });
    undelta(p.id).forEach(function (id) {
      var items = (twin[id] || [id]).map(function (i) { return row[i]; }), r = items[0];
      var cat = CATS.filter(function (c) { return c.area === r[2] && (c.sub === -9 || c.sub === r[3]); })[0], z = /[小中大]型/.exec(r[8]);
      var x = { id: id, r: r, n: r[1], items: items, cat: cat, sub: cat.sub === -9 && r[3] >= 0 ? f.subs[r[3]] : '', sz: (cat.n === '外牆' || cat.n === '房頂') && z ? z[0] : '', t: [], f: fold(items.map(function (y) { return y[1]; }).join('\n')) };
      items.forEach(function (y) { byId[y[0]] = x; }); cat.list.push(x);
    });
    themes = p.themes.map(function (t) { var l = undelta(t.id).map(function (i) { return byId[i]; }); l.forEach(function (x) { x.t.push(t.n); }); return { n: t.n, list: l }; });
    CATS.forEach(function (c) { c.list.sort(function (a, b) { return parseFloat(b.r[6]) - parseFloat(a.r[6]) || a.id - b.id; }); ALL = ALL.concat(c.list); });
  }
  function find(l, name) { return l.filter(function (x) { return x.n === name; })[0] || l[0]; }
  function catOf(name) { return CATS.filter(function (c) { return c.n === name; })[0]; }

  function match(x, skip) {
    return (skip === 'c' || !S.c || x.cat.n === S.c) && (skip === 'k' || !S.k || x.sub === S.k) && (skip === 't' || !S.t || x.t.indexOf(S.t) >= 0) && (skip === 'z' || !S.sz || !x.sz || x.sz === S.sz) &&
      (!S.dye || x.items.some(function (r) { return r[5] & 1; })) && (!S.mk || x.items.some(function (r) { return r[5] & 2; })) && (!S.q.trim() || window.SGT_match(x.f, fold(S.q.trim())));
  }
  function pool(skip) { return ALL.filter(function (x) { return match(x, skip); }); }

  // ── 網址 ───────────────────────────────────────────
  function read() {
    var p = new URLSearchParams(location.search), id = parseInt(p.get('id'), 10), x = byId[id];
    S.c = catOf(p.get('c')) ? p.get('c') : '';
    S.t = themes.some(function (t) { return t.n === p.get('t'); }) ? p.get('t') : '';
    S.q = p.get('q') || ''; S.dye = p.get('dye') === '1'; S.mk = p.get('mk') === '1';
    if (x && !S.c && !S.t && !S.q) S.c = x.cat.n;           // 只帶 id 進來：關掉之後看得到同一類的
    S.k = S.c && catOf(S.c).list.some(function (y) { return y.sub && y.sub === p.get('k'); }) ? p.get('k') : '';
    S.sz = SIZES.indexOf(p.get('sz')) >= 0 ? p.get('sz') : '';
    S.id = x ? id : 0;
  }
  function on() { return !!(S.c || S.t || S.q.trim() || S.dye || S.mk); }
  function url(push) {
    if (push) try { history.pushState(push, '', location.href); } catch (e) { /* file:// 或沙盒：沒有上一頁而已 */ }
    window.SGT_query(on() || S.id ? { c: S.c, k: S.k, t: S.t, sz: S.sz, dye: S.dye, mk: S.mk, q: S.q.trim(), id: S.id || '' } : {});
  }
  function key() { return JSON.stringify([S.c, S.k, S.t, S.sz, S.q.trim(), S.dye, S.mk]); }

  // ── 封面 ───────────────────────────────────────────
  function cover(attr, name, x, count) {
    return '<li><a href="?' + attr + '=' + encodeURIComponent(name) + '" data-' + attr + '="' + esc(name) + '"><div class="wp">' + pic(x.id) + '</div><div class="jb">' + esc(name) + '<small>' + count + ' 種</small></div></a></li>';
  }
  function pickHtml() {
    return GROUPS.map(function (g) {
      return '<section class="grp"><h2>' + g[0] + '</h2><ul class="covers">' + CATS.filter(function (c) { return c.group === g[0]; }).map(function (c) { return cover('c', c.n, find(c.list, c.cover), c.list.length); }).join('') + '</ul></section>';
    }).join('') + '<section class="grp"><h2>整套看：同一種樣式的外牆、內裝、傢俱放在一起</h2><ul class="covers">' + themes.map(function (t) { return cover('t', t.n, find(t.list, STYLE[t.n]), t.list.length); }).join('') + '</ul></section>';
  }

  // ── 照片牆 ─────────────────────────────────────────
  function sub(x) { return [x.sz && x.sz + '房屋', /外部裝潢套裝/.test(x.r[8]) && '整棟一次換', x.sub, x.r[5] & 1 && '可染色'].filter(Boolean).join('・'); }
  function card(x) {
    return '<li><a href="?id=' + x.id + '" data-id="' + x.id + '"><div class="wp">' + pic(x.id) + '</div><div class="cb"><b>' + esc(x.n) + '</b><span class="tg">' + esc(sub(x)) + '</span></div></a></li>';
  }
  function wallHtml(l) {
    var h = '', at = null;                                  // 沒選分類的時候照分類分段
    l.forEach(function (x) {
      if (!at || !S.c && at !== x.cat) { h += (at ? '</ul>' : '') + (S.c ? '' : '<h2 class="sec">' + x.cat.n + '<small>' + shown.filter(function (y) { return y.cat === x.cat; }).length + ' 種</small></h2>') + '<ul class="cards' + (x.cat.group === '房子外面' ? ' wide' : '') + '">'; at = x.cat; }
      h += card(x);
    });
    return h + '</ul>';
  }
  function options(first, list, cur) {
    return '<option value="">' + first + '</option>' + list.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (o[0] === cur ? ' selected' : '') + '>' + esc(o[0]) + '（' + o[1] + '）</option>'; }).join('');
  }
  function count(l, of) { var c = {}; l.forEach(function (x) { [].concat(of(x)).forEach(function (k) { if (k) c[k] = (c[k] || 0) + 1; }); }); return c; }
  function render() {
    drawn = key(); var go = on();
    $('pick').hidden = go; $('main').hidden = !go; $('note').hidden = false;
    document.title = (S.t || S.c ? (S.t ? S.t + '樣式' : '') + (S.t && S.c ? '的' : '') + S.c + '｜' : '') + '房屋實景圖鑑 | 水神的工具箱';
    if (document.activeElement !== $('q')) $('q').value = S.q;
    $('back').hidden = !go;
    if (!go) { if (!$('pick').firstChild) $('pick').innerHTML = pickHtml(); return; }
    shown = pool();
    var cc = count(pool('c'), function (x) { return x.cat.n; }), tc = count(pool('t'), function (x) { return x.t; }), kc = count(pool('k'), function (x) { return x.sub; }), cur = catOf(S.c);
    $('cat').innerHTML = '<option value="">全部分類</option>' + GROUPS.map(function (g) { return '<optgroup label="' + g[0] + '">' + g[1].filter(function (c) { return cc[c[0]] || c[0] === S.c; }).map(function (c) { return '<option value="' + c[0] + '"' + (c[0] === S.c ? ' selected' : '') + '>' + c[0] + '（' + (cc[c[0]] || 0) + '）</option>'; }).join('') + '</optgroup>'; }).join('');
    $('thm').innerHTML = options('全部樣式', themes.filter(function (t) { return tc[t.n] || t.n === S.t; }).map(function (t) { return [t.n, tc[t.n] || 0]; }), S.t);
    var ks = cur && cur.sub === -9 ? DB.subs.filter(function (s) { return kc[s] || s === S.k; }) : [];
    $('sub').hidden = !ks.length; $('sub').innerHTML = options('全部細分類', ks.map(function (s) { return [s, kc[s] || 0]; }), S.k);
    var sized = pool('z').some(function (x) { return x.sz; });
    $('size').hidden = !sized;
    $('size').innerHTML = [''].concat(SIZES).map(function (z) { return '<button type="button" class="chip" data-z="' + z + '" aria-pressed="' + (S.sz === z) + '">' + (z || '不限大小') + '</button>'; }).join('');
    $('dye').checked = S.dye; $('mk').checked = S.mk;
    $('cnt').textContent = shown.length + ' 種';
    $('out').innerHTML = shown.length ? wallHtml(shown.slice(0, n)) + (shown.length > n ? '<button type="button" class="chip more" id="more">再顯示 ' + Math.min(PAGE, shown.length - n) + ' 種（還有 ' + (shown.length - n) + ' 種）</button>' : '') :
      '<p class="empty">' + (S.q.trim() ? '有照片的裡面沒有符合「' + esc(S.q.trim()) + '」的。到<a href="../furniture/?q=' + encodeURIComponent(S.q.trim()) + '">傢俱圖鑑</a>找沒有照片的。' : '沒有符合這些條件的，放寬一個條件試試。') + '</p>';
  }
  function change() { n = PAGE; render(); url(); }

  // ── 大圖 ───────────────────────────────────────────
  function around(x) { var l = shown.indexOf(x) >= 0 ? shown : x.cat.list; return { list: l, i: l.indexOf(x) }; }
  /* 同樣式的其他：先挑別的分類（外牆配房頂、門），每一類輪流拿；有大小的只拿同一種大小 */
  function mates(x) {
    if (!x.t.length) return [];
    var by = {}, out = [], l = themes.filter(function (t) { return t.n === x.t[0]; })[0].list.filter(function (y) { return y !== x && !(x.sz && y.sz && x.sz !== y.sz); });
    l.forEach(function (y) { (by[y.cat.n] = by[y.cat.n] || []).push(y); });
    for (var i = 0; out.length < l.length && i < l.length; i++) CATS.forEach(function (c) { if ((by[c.n] || [])[i]) out.push(by[c.n][i]); });
    return out;
  }
  function itemHtml(r) {
    return '<li>' + window.SGT_item(r[0], r[1]) + '<span class="tg">　' + [r[5] & 1 ? '可染色' : '', r[5] & 2 ? '市場板買得到' : '', r[6] + ' 版'].filter(Boolean).join('・') + '</span><div class="src" data-src="' + r[0] + '"><span class="tg">載入中…</span></div></li>';
  }
  var V = window.PhotoViewer({
    unit: '件', none: '', around: around,
    get: function (id) { return byId[id]; },
    img: function (x) { return img(x.id); },
    title: function (x) { return x.n; },
    html: function (x) {
      var m = mates(x), t = x.t[0];
      return '<p class="tg">' + esc([x.cat.n, x.sub, x.sz && x.sz + '房屋用', x.t.join('、')].filter(Boolean).join('・')) + '</p>' + (x.r[8] ? '<p class="ds">' + esc(x.r[8]) + '</p>' : '') +
        '<h3>' + (x.items.length > 1 ? '擺出來一模一樣的 ' + x.items.length + ' 件' : '怎麼拿') + '</h3><ul class="same">' + x.items.map(itemHtml).join('') + '</ul>' +
        (m.length ? '<h3>' + esc(t) + '樣式的其他' + (m.length > SIB ? '　<a href="?t=' + encodeURIComponent(t) + '" data-t="' + esc(t) + '">看整套 ' + themes.filter(function (y) { return y.n === t; })[0].list.length + ' 種</a>' : '') + '</h3><div class="sib">' + m.slice(0, SIB).map(function (y) { return '<button type="button" class="wp" data-to="' + y.id + '" title="' + esc(y.n) + '" aria-label="' + esc(y.n) + '">' + pic(y.id) + '</button>'; }).join('') + '</div>' : '') +
        '<nav class="xl" data-xl="item" data-id="' + x.id + '" data-here="house" data-name="' + esc(x.n) + '"></nav>';
    },
    after: function (x, still) { window.PhotoViewer.sources(V.body(), x.items.map(function (r) { return r[0]; }), still); },
    change: function (id, push, quiet) { S.id = id; if (!quiet) url(push); },
    closed: function (x) {
      var i = shown.indexOf(x); if (i >= n) { n = Math.ceil((i + 1) / PAGE) * PAGE; render(); }
      var b = $('out').querySelector('[data-id="' + x.id + '"]'); if (b) b.focus();
    }
  });

  function enter(o) { ['c', 'k', 't', 'sz', 'q'].forEach(function (k) { S[k] = o[k] || ''; }); S.dye = S.mk = false; S.id = 0; n = PAGE; $('q').value = S.q; url({}); render(); window.scrollTo(0, 0); }
  $('pick').addEventListener('click', function (e) {
    var a = e.target.closest('a'); if (!a || !plain(e)) return;
    e.preventDefault(); enter(a.dataset.c ? { c: a.dataset.c } : { t: a.dataset.t }); $('cat').focus({ preventScroll: true });
  });
  $('back').addEventListener('click', function (e) {
    if (!plain(e)) return;
    e.preventDefault(); var c = S.c, t = S.t; enter({}); var b = $('pick').querySelector(c ? '[data-c="' + c + '"]' : '[data-t="' + t + '"]'); if (b) b.focus();
  });
  $('vw').addEventListener('click', function (e) {          // 大圖裡的「看整套」
    var a = e.target.closest('a[data-t]'); if (!a || !plain(e)) return;
    e.preventDefault(); V.sync(0); enter({ t: a.dataset.t }); $('thm').focus({ preventScroll: true });
  });
  $('cat').addEventListener('change', function () { S.c = this.value; S.k = ''; change(); });
  $('thm').addEventListener('change', function () { S.t = this.value; change(); });
  $('sub').addEventListener('change', function () { S.k = this.value; change(); });
  $('size').addEventListener('click', function (e) { var b = e.target.closest('[data-z]'); if (!b) return; S.sz = b.dataset.z; change(); var c = $('size').querySelector('[aria-pressed="true"]'); if (c) c.focus(); });
  $('q').addEventListener('input', function () { S.q = this.value; change(); });
  ['dye', 'mk'].forEach(function (k) { $(k).addEventListener('change', function () { S[k] = this.checked; change(); }); });
  $('out').addEventListener('click', function (e) {
    var a = e.target.closest('[data-id]');
    if (a) { if (!plain(e)) return; e.preventDefault(); V.open(+a.dataset.id, true); return; }
    if (e.target.id === 'more') { var at = n; n += PAGE; render(); $('out').querySelectorAll('[data-id]')[at].focus({ preventScroll: true }); }
  });
  window.addEventListener('popstate', function () { if (!DB) return; read(); if (key() !== drawn) { n = PAGE; $('q').value = S.q; render(); } V.sync(S.id); });     // 只是關掉大圖就不重畫，捲動位置才留得住

  Promise.all(['house-photos', 'furniture'].map(function (f) {
    return fetch('../../data/' + f + '.json').then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  })).then(function (r) {
    build(r[0], r[1]); read(); render(); url(); $('load').hidden = true; $('find').hidden = false;
    if (S.id) V.open(S.id);
  }).catch(function (e) { $('load').hidden = false; $('load').textContent = '載入失敗：' + e.message + '。重新整理再試一次。'; });
})();
