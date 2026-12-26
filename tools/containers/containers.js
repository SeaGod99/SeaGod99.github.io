// containers.js — 箱子內容查詢（/tools/containers/）。資料是 data/containers.json（scripts/build-containers.mjs）。
//
// 清單沒有機率，所以只列內容與市價，不算「開一個平均賺多少」。
// 網址：k=種類、q=搜尋字、m=1 只看還缺的、id=展開哪一個箱子。
(function () {
  'use strict';

  var DB = null, byId = null, MK = null, own = null;
  var S = { k: 'map', q: '', m: false, id: 0 };
  var prices = {}, busy = 0, failed = 0, dc = true;

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fold(s) { return window.SGT_fold ? window.SGT_fold(s) : String(s == null ? '' : s).toLowerCase(); }
  function num(n) { return n.toLocaleString('en-US'); }

  // ── 收藏 ───────────────────────────────────────────
  function refreshOwn() { own = window.CollectionOwned ? window.CollectionOwned.snapshot() : null; }
  function has(id) { var o = DB.own[id]; return !!(o && own && own.has(DB.cols[o[0]][2], o[1])); }
  function lacks(b) { return b[2].filter(function (i) { return DB.own[i] && !has(i); }); }

  // ── 篩選 ───────────────────────────────────────────
  function shown() {
    var q = fold(S.q).trim();
    var l = DB.boxes.filter(function (b) {
      if (S.m && !lacks(b).length) return false;
      if (!q) return DB.kinds[b[1]][0] === S.k;
      return fold(DB.names[b[0]]).indexOf(q) >= 0 || b[2].some(function (i) { return fold(DB.names[i]).indexOf(q) >= 0; });
    });
    if (!q) return l;
    // 箱子本身就叫這個名字的排前面
    var hit = function (b) { var n = fold(DB.names[b[0]]); return n === q ? 0 : n.indexOf(q) >= 0 ? 1 : 2; };
    return l.map(function (b, i) { return [hit(b), i, b]; }).sort(function (x, y) { return x[0] - y[0] || x[1] - y[1]; }).map(function (x) { return x[2]; });
  }

  // ── 市價（按了才查） ─────────────────────────────────
  function low(a) {
    var best = null;
    ['nq', 'hq'].forEach(function (q) { var m = a && a[q] && a[q].minListing, o = m && (dc ? m.dc : m.world); if (o && (!best || o.price < best)) best = o.price; });
    return best;
  }
  async function loadPrices(b) {
    var ids = [b[0]].concat(b[2]).filter(function (i) { return MK.has(i) && !(i in prices); });
    busy = b[0]; failed = 0; redraw(b[0]);
    var agg = ids.length ? await window.Universalis.fetchAggregated('dc', ids) : { items: {} };
    busy = 0;
    if (agg) ids.forEach(function (i) { prices[i] = low((agg.items || {})[i]); }); else failed = b[0];
    redraw(b[0]);
  }
  function priced(b) { return [b[0]].concat(b[2]).every(function (i) { return !MK.has(i) || i in prices; }); }
  function priceText(i) { return !MK.has(i) ? '<span class="dim">不能賣</span>' : prices[i] ? num(prices[i]) + ' G' : '<span class="dim">沒人賣</span>'; }

  // ── 畫面 ───────────────────────────────────────────
  function mark(i) {
    var o = DB.own[i];
    if (!o) return '';
    var c = DB.cols[o[0]], got = has(i);
    return '<a class="own ' + (got ? 'got' : 'miss') + '" href="../../' + c[1] + '?id=' + encodeURIComponent(window.CollectionOwned ? window.CollectionOwned.firstKey(o[1]) : o[1]) + '">' + esc(c[0]) + (got ? ' ✓ 有了' : '　還沒有') + '</a>';
  }
  function bodyHtml(b) {
    var q = fold(S.q).trim(), sellable = b[2].filter(function (i) { return MK.has(i); }).length, done = priced(b), l = b[2].slice();
    if (done && sellable) l.sort(function (x, y) { return (prices[y] || 0) - (prices[x] || 0); });
    if (q) l.sort(function (x, y) { return (fold(DB.names[y]).indexOf(q) >= 0) - (fold(DB.names[x]).indexOf(q) >= 0); });
    var h = '<div class="src" data-src="' + b[0] + '"></div>';
    if (sellable || MK.has(b[0])) {
      h += '<p class="pr">' + (busy === b[0] ? '查價中…' : failed === b[0] ? '查不到價格，市場資料暫時連不上。<button type="button" class="link" data-price="' + b[0] + '">再試一次</button>' :
        done ? '全 DC（陸行鳥）在架最低價，貴的在前。' + (MK.has(b[0]) ? '箱子本身 <b>' + priceText(b[0]) + '</b>。' : '') + '開到哪一個沒有機率資料。' :
          '<button type="button" class="chip" data-price="' + b[0] + '">查這些東西的市價</button>') + '</p>';
    }
    return h + '<ul class="in-l">' + l.map(function (i) {
      return '<li' + (q && fold(DB.names[i]).indexOf(q) >= 0 ? ' class="hit"' : '') + '><a href="../market/?item=' + i + '">' + esc(DB.names[i]) + '</a>' + mark(i) + (done && sellable ? '<span class="g">' + priceText(i) + '</span>' : '') + '</li>';
    }).join('') + '</ul>';
  }
  function boxHtml(b) {
    var open = S.id === b[0], q = fold(S.q).trim(), miss = lacks(b).length, all = b[2].filter(function (i) { return DB.own[i]; }).length;
    var found = q && fold(DB.names[b[0]]).indexOf(q) < 0 ? b[2].filter(function (i) { return fold(DB.names[i]).indexOf(q) >= 0; }) : [];
    return '<section class="bx" data-id="' + b[0] + '"><h3><button type="button" class="hd" aria-expanded="' + open + '" aria-controls="b' + b[0] + '"><span class="nm">' + esc(DB.names[b[0]]) + '</span>' +
      '<span class="ct">' + b[2].length + ' 種' + (all ? '・收藏品' + (miss ? '<b class="miss">還缺 ' + miss + '</b>／' + all : ' ' + all + ' 件都有了') : '') + '</span></button></h3>' +
      (found.length && !open ? '<p class="fd">有 ' + found.slice(0, 4).map(function (i) { return esc(DB.names[i]); }).join('、') + (found.length > 4 ? ' 等 ' + found.length + ' 種' : '') + '</p>' : '') +
      '<div id="b' + b[0] + '" class="bd"' + (open ? '' : ' hidden') + '>' + (open ? bodyHtml(b) : '') + '</div></section>';
  }
  function source() {
    var el = document.querySelector('[data-src]');
    if (!el || !window.ItemSources) return;
    var id = +el.dataset.src;
    window.ItemSources.get(id).then(function (rows) {
      var now = document.querySelector('[data-src="' + id + '"]');
      if (now) now.innerHTML = '<span class="dim">箱子哪裡來</span>' + (window.ItemSources.render(rows) || '<div class="dim">本站資料沒有收</div>');
    });
  }
  function redraw(id) {
    var el = document.querySelector('.bx[data-id="' + id + '"]'), f = el && el.contains(document.activeElement);
    if (!el) return;
    el.outerHTML = boxHtml(byId.get(id));
    if (f) document.querySelector('.bx[data-id="' + id + '"] .hd').focus({ preventScroll: true });
    if (S.id === id) source();
  }
  function url() {
    var p = new URLSearchParams();
    if (S.k !== 'map') p.set('k', S.k);
    if (S.q.trim()) p.set('q', S.q.trim());
    if (S.m) p.set('m', '1');
    if (S.id) p.set('id', S.id);
    var s = p.toString();
    history.replaceState(null, '', location.pathname + (s ? '?' + s : ''));
  }
  function render() {
    var l = shown(), q = S.q.trim();
    var far = S.id ? l.findIndex(function (b) { return b[0] === S.id; }) : -1;
    if (far >= 200) l.unshift(l.splice(far, 1)[0]);      // 連結指定的箱子排在 200 種以後時移到最前面，不然點進來什麼都看不到
    $('kinds').innerHTML = DB.kinds.map(function (k, i) {
      return '<button type="button" class="chip" data-k="' + k[0] + '" aria-pressed="' + (!q && S.k === k[0]) + '">' + esc(k[1]) + '</button>';
    }).join('');
    $('miss').checked = S.m;
    $('cnt').textContent = q ? '找到 ' + l.length + ' 種箱子' : l.length + ' 種';
    $('out').innerHTML = l.slice(0, 200).map(boxHtml).join('') + (l.length > 200 ? '<p class="empty">還有 ' + (l.length - 200) + ' 種，打名字找比較快。</p>' : '') ||
      '<p class="empty">' + (q ? '沒有箱子開得出「' + esc(q) + '」。試試少打幾個字；也可能是本站的資料沒有收到。' : S.m ? '這一類箱子裡的收藏品你都有了。' : '沒有資料。') + '</p>';
    if (S.id) source();
    url();
  }

  $('kinds').addEventListener('click', function (e) {
    var b = e.target.closest('[data-k]');
    if (!b || !DB) return;
    S.k = b.dataset.k; S.q = ''; $('q').value = ''; S.id = 0; render();
    $('kinds').querySelector('[data-k="' + S.k + '"]').focus({ preventScroll: true });
  });
  $('q').addEventListener('input', function () { S.q = this.value; S.id = 0; if (DB) render(); });
  $('miss').addEventListener('change', function () { S.m = this.checked; if (DB) render(); });
  $('out').addEventListener('click', function (e) {
    var p = e.target.closest('[data-price]'), h = e.target.closest('.hd');
    if (p) { loadPrices(byId.get(+p.dataset.price)); return; }
    if (!h) return;
    var id = +h.closest('.bx').dataset.id, was = S.id;
    S.id = was === id ? 0 : id;
    if (was && was !== id) redraw(was);
    redraw(id); url();
  });
  function again() { if (!DB) return; refreshOwn(); render(); }
  window.addEventListener('storage', again);
  window.addEventListener('pageshow', function (e) { if (e.persisted) again(); });

  fetch('../../data/containers.json').then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (db) {
    DB = db; MK = new Set(db.mk); byId = new Map(db.boxes.map(function (b) { return [b[0], b]; }));
    var p = new URLSearchParams(location.search), id = parseInt(p.get('id'), 10);
    if (db.kinds.some(function (k) { return k[0] === p.get('k'); })) S.k = p.get('k');
    S.q = p.get('q') || ''; S.m = p.get('m') === '1'; $('q').value = S.q;
    if (byId.has(id)) { S.id = id; if (!S.q) { S.k = db.kinds[byId.get(id)[1]][0]; S.m = false; } }
    refreshOwn(); $('load').hidden = true; $('main').hidden = false; render();
    if (S.id) { var el = document.querySelector('.bx[data-id="' + S.id + '"]'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' }); }
  }).catch(function (e) { $('load').textContent = '載入失敗：' + e.message + '。重新整理再試一次。'; });
})();
