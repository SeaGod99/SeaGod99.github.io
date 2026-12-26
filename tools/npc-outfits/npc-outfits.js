// npc-outfits.js — NPC 服裝查詢（/tools/npc-outfits/）。資料 data/npc-outfits.json；同外觀的其他件從 data/look-alikes.json 展開。
//
// 網址：n=NPC 名稱、item=物品 id（誰在穿這件）、q=搜尋字、m=地圖 id、full=1（只看整套拿得到的）。
(function () {
  'use strict';
  var PAGE = 60, FITS = 12, HITS = 40;
  var DB = null, LD = null, NPCS = [], byName = {}, wearing = null;
  var S = { n: '', item: 0, q: '', m: 0, full: false }, limit = PAGE, fitLimit = FITS;
  var prices = {}, priceState = '';           // '' 沒查、load、ok、err

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function fold(s) { return window.SGT_fold ? window.SGT_fold(s) : String(s == null ? '' : s).toLowerCase(); }
  function num(n) { return Number(n).toLocaleString('en-US'); }
  function pv(p) { var m = /^(\d+)\.(\d+)/.exec(p || ''); return m ? +(m[1] + '.' + (m[2] + '0').slice(0, 2)) : 0; }

  // ── 資料 ───────────────────────────────────────────
  function unpack() {
    NPCS = DB.npcs.map(function (r) {
      var o = { name: r[0], title: r[1], maps: {}, full: 0, best: 0 };
      o.fits = r[2].map(function (f) {
        var p = [], at = [], i;
        for (i = 0; i < f[3].length; i += 3) p.push({ slot: DB.models[f[3][i]][0], kind: DB.models[f[3][i]][1], rep: DB.models[f[3][i]][2], dye: [f[3][i + 1], f[3][i + 2]].filter(Boolean) });
        for (i = 0; i < f[2].length; i += 3) { at.push([f[2][i], f[2][i + 1], f[2][i + 2]]); o.maps[f[2][i]] = 1; }
        var got = p.filter(function (x) { return x.kind === 0; }).length, full = got === p.length && p.length >= 3;
        if (full) o.full++;
        o.best = Math.max(o.best, got);
        return { patch: DB.patches[f[0]], who: f[1], at: at, p: p, got: got, full: full };
      });
      byName[o.name] = o;
      return o;
    });
  }
  /** 這個部位拿得到的裝備裡先列哪一件：染得了 NPC 的顏色 → 市場買得到 → 等級低 */
  function best(p) {
    var x = LD.byId[p.rep];
    if (!x) return null;
    return x.look.slice().sort(function (a, b) {
      return (b.dye >= p.dye.length) - (a.dye >= p.dye.length) || b.mk - a.mk || a.lv - b.lv || a.id - b.id;
    })[0];
  }
  function index() {
    if (wearing) return wearing;
    wearing = new Map();
    NPCS.forEach(function (n) {
      n.fits.forEach(function (f) {
        f.p.forEach(function (p) {
          var x = p.kind === 0 && LD.byId[p.rep];
          if (!x) return;
          if (!wearing.has(x.look)) wearing.set(x.look, []);
          var l = wearing.get(x.look);
          if (!l.length || l[l.length - 1].n !== n) l.push({ n: n, f: f });
        });
      });
    });
    return wearing;
  }

  // ── 零件 ───────────────────────────────────────────
  function img(x) { return '<img src="' + LookData.iconUrl(x.icon) + '" alt="" loading="lazy" width="36" height="36">'; }
  function place(f) {
    if (!f.at.length) return '沒有固定位置（多半是劇情場景）';
    return f.at.slice(0, 2).map(function (a) { return esc(DB.maps[a[0]]) + ' (' + a[1].toFixed(1) + ', ' + a[2].toFixed(1) + ')'; }).join('、') + (f.at.length > 2 ? '等 ' + f.at.length + ' 處' : '');
  }
  function who(f) { return DB.races[f.who >> 1] + (f.who & 1 ? '女性' : '男性'); }
  function swatch(id) { var s = DB.stains[id]; return '<span class="dy"><i style="background:#' + s[1] + '"></i>' + esc(s[0]) + '</span>'; }
  function priceOf(p) {
    var x = p.kind === 0 && LD.byId[p.rep], r = null;
    if (x) x.look.forEach(function (y) { var g = prices[y.id]; if (g && (!r || g < r.g)) r = { g: g, x: y }; });
    return r;
  }
  function pieceHtml(p) {
    var x = p.kind < 2 && best(p), label = '<span class="sl">' + DB.slots[p.slot] + '</span>';
    if (!x) return '<li>' + label + '<span class="no">NPC 專用，玩家拿不到</span></li>';
    var others = (p.kind ? x.shape.n : x.look.length) - 1, d = p.dye.map(swatch).join(''), pr = priceState === 'ok' ? priceOf(p) : null;
    var notes = [p.kind && '造型一樣、配色不同', p.kind === 0 && p.dye.length > x.dye && '這件染不了', x.limit].filter(Boolean);
    return '<li>' + label + img(x) + '<div class="pc"><a href="../look-alikes/?id=' + x.id + '">' + esc(x.name) + '</a>' +
      (others > 0 ? '<span class="sub"> ' + (p.kind ? '同造型' : '同款') + '還有 ' + others + ' 件</span>' : '') +
      (d || notes.length ? '<div class="sub">' + d + (notes.length ? '<span class="nt">' + notes.join('・') + '</span>' : '') + '</div>' : '') +
      '<div class="xl xl-s" data-xl="item" data-id="' + x.id + '" data-here="look" data-name="' + esc(x.name) + '"></div></div>' +
      (priceState === 'ok' ? '<span class="pr">' + (pr ? num(pr.g) + ' G' + (pr.x !== x ? '<small>' + esc(pr.x.name) + '</small>' : '') : '<small>' + (p.kind ? '' : x.look.some(function (y) { return y.mk; }) ? '沒人在賣' : '不能買賣') + '</small>') + '</span>' : '') + '</li>';
  }
  function fitHtml(f) {
    var can = f.p.map(priceOf).filter(Boolean), sum = can.reduce(function (a, b) { return a + b.g; }, 0);
    return '<section class="fit"><header><b>' + (f.patch ? esc(f.patch) + ' 版' : '版本不明') + '</b><span class="tag' + (f.full ? ' ok' : '') + '">' + (f.full ? '整套拿得到' : f.got ? f.got + '／' + f.p.length + ' 件拿得到' : '沒有一模一樣的') + '</span>' +
      '<div class="sub">' + place(f) + '・' + who(f) + '</div></header><ul>' + f.p.map(pieceHtml).join('') + '</ul>' +
      (priceState === 'ok' && can.length ? '<p class="sum">市場買得到 ' + can.length + ' 件，合計 <b>' + num(sum) + ' G</b></p>' : '') + '</section>';
  }

  // ── 畫面 ───────────────────────────────────────────
  function rowHtml(n) {
    var f = n.fits.find(function (x) { return x.full; }) || n.fits.reduce(function (a, b) { return b.got > a.got ? b : a; });
    var maps = Object.keys(n.maps), pics = f.p.filter(function (p) { return p.kind === 0 && p.slot < 5; }).map(function (p) { var x = best(p); return x ? img(x) : ''; }).join('');
    return '<li><button type="button" data-n="' + esc(n.name) + '"><span class="nn">' + esc(n.name) + (n.title ? ' <small>' + esc(n.title) + '</small>' : '') + '</span>' +
      '<span class="ic">' + (pics || '<span class="sub">衣服都是 NPC 專用的</span>') + '</span>' +
      '<span class="sub">' + (maps.length ? esc(DB.maps[S.m && n.maps[S.m] ? S.m : maps[0]]) + (maps.length > 1 ? '等 ' + maps.length + ' 處' : '') : '劇情場景') + (n.fits.length > 1 ? '・' + n.fits.length + ' 套' + (n.full ? '，' + n.full + ' 套全拿得到' : '') : n.full ? '・整套拿得到' : '') + '</span></button></li>';
  }
  function listHtml(list, none) {
    if (!list.length) return '<p class="empty">' + none + '</p>';
    return '<ul class="ls">' + list.slice(0, limit).map(rowHtml).join('') + '</ul>' + (list.length > limit ? '<button type="button" class="chip" id="more">再列 ' + Math.min(PAGE, list.length - limit) + ' 個（共 ' + num(list.length) + '）</button>' : '');
  }
  function fits(n) { return (!S.m || n.maps[S.m]) && (!S.full || n.full); }
  function searchHtml() {
    var q = fold(S.q.trim());
    var list = NPCS.filter(function (n) { return fits(n) && (n.f || (n.f = fold(n.name + ' ' + n.title))).indexOf(q) >= 0; }).sort(function (a, b) {
      return (fold(b.name) === q) - (fold(a.name) === q) || (b.f.indexOf(q) === 0) - (a.f.indexOf(q) === 0) || b.fits.length - a.fits.length;
    });
    var gear = [];
    index().forEach(function (l, look) { look.forEach(function (x) { if ((x.f || (x.f = fold(x.name))).indexOf(q) >= 0) gear.push([x, l]); }); });
    gear.sort(function (a, b) { return (b[0].f === q) - (a[0].f === q) || b[1].length - a[1].length || a[0].id - b[0].id; });
    var out = '';
    if (list.length || !gear.length) out += '<h2>NPC <span>' + num(list.length) + ' 個</span></h2>' + listHtml(list, '沒有名稱含「' + esc(S.q.trim()) + '」的 NPC' + (S.m || S.full ? '，拿掉上面的條件再試試' : '，也沒有 NPC 穿這個名稱的裝備'));
    if (gear.length) out += '<h2>裝備 <span>' + num(gear.length) + ' 件有 NPC 在穿</span></h2><ul class="gs">' + gear.slice(0, HITS).map(function (g) {
      return '<li><button type="button" data-item="' + g[0].id + '">' + img(g[0]) + '<span class="nn">' + esc(g[0].name) + '</span><span class="sub">' + g[1].length + ' 個 NPC</span></button></li>';
    }).join('') + '</ul>';
    return out;
  }
  function itemHtml(x) {
    var l = (index().get(x.look) || []).filter(function (r) { return fits(r.n); });
    return '<div class="hd">' + img(x) + '<div><h2 id="hd" tabindex="-1">誰在穿 ' + esc(x.name) + '</h2><p class="sub">' + (l.length ? l.length + ' 個 NPC' : '') + (x.look.length > 1 ? '（和它一模一樣的 ' + (x.look.length - 1) + ' 件也算）' : '') + '</p></div></div><nav class="xl" data-xl="item" data-id="' + x.id + '" data-here="worn" data-name="' + esc(x.name) + '"></nav>' +
      listHtml(l.map(function (r) { return r.n; }), S.m || S.full ? '符合條件的 NPC 裡沒有人穿這件' : '沒有 NPC 穿這件');
  }
  function personHtml(n) {
    var list = n.fits.filter(function (f) { return (!S.full || f.full) && (!S.m || f.at.some(function (a) { return a[0] === S.m; })); }), cut = n.fits.length - list.length;
    return '<div class="hd"><div><h2 id="hd" tabindex="-1">' + esc(n.name) + ' <span>' + n.fits.length + ' 套</span></h2>' + (n.title ? '<p class="sub">' + esc(n.title) + '</p>' : '') + '</div>' +
      '<button type="button" class="chip" id="price"' + (priceState === 'load' ? ' disabled' : '') + '>' + (priceState === 'load' ? '查詢中…' : '查市價') + '</button></div>' +
      (priceState === 'err' ? '<p class="empty" role="alert">連不上 Universalis，查不到市價，等一下再試。</p>' : '') +
      (cut ? '<p class="sub">有 ' + cut + ' 套不符合上面的條件，沒有列出。</p>' : '') +
      '<div class="fits">' + list.slice(0, fitLimit).map(fitHtml).join('') + '</div>' + (list.length > fitLimit ? '<button type="button" class="chip" id="moreFit">全部列出（共 ' + list.length + ' 套）</button>' : '');
  }
  function homeHtml() {
    if (S.m || S.full) {
      var l = NPCS.filter(fits).sort(function (a, b) { return !!b.full - !!a.full || b.best - a.best; });
      return '<h2>' + (S.m ? esc(DB.maps[S.m]) : '整套拿得到的 NPC') + ' <span>' + num(l.length) + ' 個</span></h2>' + listHtml(l, '這張地圖沒有整套都拿得到的 NPC');
    }
    return '<h2>主要角色</h2>' + '<ul class="ls">' + DB.main.map(function (n) { return rowHtml(byName[n]); }).join('') + '</ul>';
  }
  function render() {
    var n = byName[S.n], x = LD.byId[S.item];
    if ($('q').value !== S.q) $('q').value = S.q;
    $('map').value = S.m || ''; $('full').checked = S.full;
    $('out').innerHTML = S.q.trim() ? searchHtml() : n ? personHtml(n) : x ? itemHtml(x) : homeHtml();
    $('back').hidden = !(n || x) || !!S.q.trim();
    document.title = (S.q.trim() ? '' : n ? n.name + '穿什麼 | ' : x ? '誰在穿' + x.name + ' | ' : '') + 'NPC 服裝查詢 | 水神的工具箱';
    var u = urlOf(); if (u !== location.pathname + location.search) history.replaceState(null, '', u);
  }

  // ── 網址與事件 ──────────────────────────────────────
  function urlOf() {
    var p = new URLSearchParams();
    if (S.q.trim()) p.set('q', S.q.trim()); else if (S.n) p.set('n', S.n); else if (S.item) p.set('item', S.item);
    if (S.m) p.set('m', S.m); if (S.full) p.set('full', '1');
    var s = p.toString(); return location.pathname + (s ? '?' + s : '');
  }
  function read() {
    var p = new URLSearchParams(location.search);
    S.q = p.get('q') || ''; S.n = byName[p.get('n')] ? p.get('n') : ''; S.item = LD.byId[p.get('item')] ? +p.get('item') : 0;
    S.m = DB.maps[p.get('m')] ? +p.get('m') : 0; S.full = p.get('full') === '1';
    limit = PAGE; fitLimit = FITS; priceState = '';
  }
  function go(n, item) {
    S.q = ''; S.n = n; S.item = item; limit = PAGE; fitLimit = FITS; priceState = '';
    if (n) { S.m = 0; S.full = false; }          // 看一個人時列出他全部的裝扮
    history.pushState(null, '', urlOf()); render(); window.scrollTo(0, 0);
    var h = $('hd'); if (h) h.focus({ preventScroll: true });
  }
  function findPrices() {
    var n = byName[S.n], ids = {}; if (!n) return;
    n.fits.forEach(function (f) { f.p.forEach(function (p) { var x = p.kind === 0 && LD.byId[p.rep]; if (x) x.look.forEach(function (y) { if (y.mk && !(y.id in prices)) ids[y.id] = 1; }); }); });
    ids = Object.keys(ids).map(Number);
    priceState = 'load'; render();
    (ids.length ? Universalis.fetchAggregated('dc', ids) : Promise.resolve({ items: {} })).then(function (r) {
      if (byName[S.n] !== n) return;
      if (r) ids.forEach(function (id) {
        var a = (r.items || {})[id] || {};
        prices[id] = ['nq', 'hq'].reduce(function (m, k) { var o = a[k] && a[k].minListing && a[k].minListing.dc; return o && (!m || o.price < m) ? o.price : m; }, 0);
      });
      priceState = r ? 'ok' : 'err'; render();
    });
  }
  $('out').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.dataset.n) go(b.dataset.n, 0);
    else if (b.dataset.item) go('', +b.dataset.item);
    else if (b.id === 'more') { limit += PAGE; render(); }
    else if (b.id === 'moreFit') { fitLimit = Infinity; render(); }
    else if (b.id === 'price') findPrices();
  });
  $('back').addEventListener('click', function () { go('', 0); });
  $('q').addEventListener('input', function () { S.q = this.value; limit = PAGE; render(); });
  $('map').addEventListener('change', function () { S.m = +this.value; if (!S.item) S.n = ''; limit = PAGE; render(); });
  $('full').addEventListener('change', function () { S.full = this.checked; limit = PAGE; render(); });
  window.addEventListener('popstate', function () { read(); render(); });

  function get(u) { return fetch(u).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }); }
  Promise.all([get('../../data/npc-outfits.json'), get('../../data/look-alikes.json')]).then(function (r) {
    DB = r[0]; LD = LookData.unpack(r[1]); unpack();
    var cnt = {}; NPCS.forEach(function (n) { Object.keys(n.maps).forEach(function (m) { cnt[m] = (cnt[m] || 0) + 1; }); });
    $('map').innerHTML = '<option value="">不限</option>' + Object.keys(DB.maps).map(function (m) { return '<option value="' + m + '">' + esc(DB.maps[m]) + '（' + cnt[m] + '）</option>'; }).join('');
    read(); render(); $('load').hidden = true; $('main').hidden = false;
  }).catch(function (e) { $('load').textContent = '載入失敗：' + e.message + '。重新整理再試一次。'; });

  var keys = [{ keys: 's', label: '搜尋', run: function () { $('q').focus(); $('q').select(); } }];
  if (window.SGT_SHORTCUTS) window.SGT_SHORTCUTS.register(keys);
  else (window.SGT_SHORTCUTS_PENDING = window.SGT_SHORTCUTS_PENDING || []).push(keys);
})();
