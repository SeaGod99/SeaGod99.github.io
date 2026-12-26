// furniture.js — 傢俱圖鑑（/tools/furniture/）。資料是 data/furniture.json（scripts/build-furniture.mjs）。
//
// 存檔：ffxiv_furniture_list＝{物品 id: 數量}（我要擺的清單）。
// 網址：a=分區（0–7、fish 水族箱的魚、list 我的清單）、s=細分類、g=取得方式、d=1 可染色、m=1 可上市、q=搜尋、id=打開哪一件。
(function () {
  'use strict';

  var LS = 'ffxiv_furniture_list', PAGE = 120, CDN = 'https://xivapi.com/i/';
  var DB = null, byId = null, fishIds = null, list = {}, broken = false;
  var S = { a: '0', s: '', g: '', d: false, m: false, q: '', n: PAGE, id: 0 };
  var prices = {}, priceState = '';

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fold(s) { return window.SGT_fold ? window.SGT_fold(s) : String(s == null ? '' : s).toLowerCase(); }
  function num(n) { return n.toLocaleString('en-US'); }
  function toast(t) { if (window.Toast) window.Toast.show(t); }
  function icon(n) { var s = String(n).padStart(6, '0'); return CDN + s.slice(0, 3) + '000/' + s + '_hr1.png'; }
  function isFish(x) { return fishIds.has(x[0]); }
  function flag(x) { return isFish(x) ? x[5] : x[5]; }

  // ── 清單 ───────────────────────────────────────────
  function readList() {
    broken = false; list = {};
    try {
      var o = JSON.parse(localStorage.getItem(LS) || '{}');
      if (!o || typeof o !== 'object' || Array.isArray(o)) throw 0;
      Object.keys(o).forEach(function (k) { var n = Math.floor(+o[k]); if (n > 0) list[k] = Math.min(n, 999); });
    } catch (e) { broken = true; }
  }
  function setQty(id, n) {
    if (broken) { toast('清單的存檔讀不出來，沒有更動。請先到首頁匯出備份再清除「' + LS + '」。'); return false; }
    n = Math.max(0, Math.min(999, Math.floor(n) || 0));
    if (n) list[id] = n; else delete list[id];
    try { localStorage.setItem(LS, JSON.stringify(list)); } catch (e) { toast('瀏覽器存不進去，關掉分頁就會不見。'); }
    return true;
  }
  function listed() { return Object.keys(list).map(Number).filter(function (i) { return byId.has(i); }).sort(function (a, b) { return a - b; }); }

  // ── 篩選 ───────────────────────────────────────────
  function pool() {
    var q = fold(S.q).trim();
    if (S.a === 'list' && !q) return listed().map(function (i) { return byId.get(i); });
    var l = S.a === 'fish' ? DB.fish : q ? DB.data : DB.data.filter(function (x) { return x[2] === +S.a; });
    return l.filter(function (x) { return !q || fold(x[1]).indexOf(q) >= 0; });
  }
  function match(x, skip) {
    if (S.d && skip !== 'd' && !(x[5] & 1) && !isFish(x)) return false;
    if (S.m && !(x[5] & 2)) return false;
    if (isFish(x)) return !S.s || S.s === x[2] + '-' + x[3];
    if (S.s && skip !== 's' && String(x[3]) !== S.s) return false;
    if (S.g && skip !== 'g') return S.g === 'x' ? !x[7] : !!(x[7] & (1 << DB.types.indexOf(S.g)));
    return true;
  }
  function subName(x) { return x[3] < 0 ? '圖錄沒有' : DB.subs[x[3]]; }

  // ── 市價 ───────────────────────────────────────────
  function low(a) {
    var best = null;
    ['nq', 'hq'].forEach(function (q) { var o = a && a[q] && a[q].minListing && a[q].minListing.dc; if (o && (!best || o.price < best)) best = o.price; });
    return best;
  }
  async function loadPrices(ids, done) {
    var ask = ids.filter(function (i) { return byId.get(i)[5] & 2 && !(i in prices); });
    priceState = 'busy'; done();
    var agg = ask.length ? await window.Universalis.fetchAggregated('dc', ask) : { items: {} };
    if (agg) ask.forEach(function (i) { prices[i] = low((agg.items || {})[i]); });
    priceState = agg ? '' : 'err'; done();
  }

  // ── 畫面 ───────────────────────────────────────────
  function tags(x) {
    if (isFish(x)) return DB.waters[x[2]] + '・' + x[3] + ' 級以上水族箱';
    return (S.q.trim() || S.a === 'list' ? DB.areas[x[2]] + '・' : '') + subName(x) + (x[5] & 1 ? '・可染色' : '');
  }
  function cardHtml(x) {
    var n = list[x[0]];
    return '<li class="cd"><button type="button" class="op" data-id="' + x[0] + '"><img src="' + icon(x[4]) + '" alt="" loading="lazy" width="56" height="56"><span><b>' + esc(x[1]) + '</b><span class="tg">' + esc(tags(x)) + '</span></span></button>' +
      '<button type="button" class="ad" data-add="' + x[0] + '" aria-pressed="' + !!n + '" aria-label="' + esc(x[1]) + (n ? '：從清單拿掉' : '：加到清單') + '">' + (n ? n > 1 ? '×' + n : '✓' : '＋') + '</button></li>';
  }
  function filtersHtml(base) {
    var c = {}, fish = S.a === 'fish' && !S.q.trim() || base.length && isFish(base[0]);
    base.filter(function (x) { return match(x, 's'); }).forEach(function (x) { var k = fish ? x[2] + '-' + x[3] : String(x[3]); c[k] = (c[k] || 0) + 1; });
    var name = function (k) { return fish ? DB.waters[k[0]] + ' ' + k[2] + ' 級以上' : k === '-1' ? '圖錄沒有' : DB.subs[+k]; };
    var keys = Object.keys(c).sort(function (a, b) { return fish ? a.localeCompare(b) : (a === '-1') - (b === '-1') || a - b; });
    if (S.s && !c[S.s]) keys.push(S.s);
    $('sub').innerHTML = '<option value="">全部' + (fish ? '水質' : '細分類') + '</option>' + keys.map(function (k) { return '<option value="' + k + '"' + (S.s === k ? ' selected' : '') + '>' + esc(name(k)) + '（' + (c[k] || 0) + '）</option>'; }).join('');
    var g = {}, none = 0;
    if (!fish) base.filter(function (x) { return match(x, 'g'); }).forEach(function (x) { if (!x[7]) none++; DB.types.forEach(function (t, i) { if (x[7] & (1 << i)) g[t] = (g[t] || 0) + 1; }); });
    $('get').innerHTML = '<option value="">不限取得方式</option>' + DB.types.filter(function (t) { return g[t] || S.g === t; }).sort(function (a, b) { return (g[b] || 0) - (g[a] || 0); }).map(function (t) { return '<option' + (S.g === t ? ' selected' : '') + ' value="' + esc(t) + '">' + esc(t) + '（' + (g[t] || 0) + '）</option>'; }).join('') +
      (none || S.g === 'x' ? '<option value="x"' + (S.g === 'x' ? ' selected' : '') + '>本站沒收到（' + none + '）</option>' : '');
    $('get').hidden = $('dyeBox').hidden = fish;
  }
  function listHtml(l) {
    var ids = l.map(function (x) { return x[0]; }), sum = 0, miss = 0, sell = 0, craft = [];
    l.forEach(function (x) {
      if (x[5] & 4 && !isFish(x)) craft.push(x[0] + ':' + list[x[0]]);
      if (!(x[5] & 2)) return;
      sell++; if (x[0] in prices) { if (prices[x[0]]) sum += prices[x[0]] * list[x[0]]; else miss++; }
    });
    var ready = ids.every(function (i) { return !(byId.get(i)[5] & 2) || i in prices; });
    return '<div class="lb"><p>' + l.length + ' 種，共 ' + l.reduce(function (s, x) { return s + list[x[0]]; }, 0) + ' 件。' +
      (priceState === 'busy' ? '查價中…' : priceState === 'err' ? '查不到價格，市場資料暫時連不上。' : ready && sell ? '能買的 ' + sell + ' 種，照全 DC 最低價乘數量約 <b>' + num(sum) + ' G</b>' + (miss ? '（' + miss + ' 種沒人賣）' : '') + '；買越多實際會比這個貴。' : '') + '</p><div class="chips">' +
      (sell && !ready && priceState !== 'busy' ? '<button type="button" class="chip" id="priceList">查市價</button>' : '') +
      (craft.length ? '<a class="chip" id="toCraft" href="../market/#craft=' + craft.join(',') + '">能做的 ' + craft.length + ' 種拿去市場頁算材料</a>' : '') + '<button type="button" class="chip" id="clearList">清空清單</button></div></div>' +
      '<ul class="ls">' + l.map(function (x) {
        var p = prices[x[0]];
        return '<li><button type="button" class="op" data-id="' + x[0] + '"><img src="' + icon(x[4]) + '" alt="" loading="lazy" width="40" height="40"><span><b>' + esc(x[1]) + '</b><span class="tg">' + esc(tags(x)) + '</span></span></button><span class="pp">' +
          (!(x[5] & 2) ? '<span class="dim">不能買賣</span>' : x[0] in prices ? p ? num(p) + ' G' : '<span class="dim">沒人賣</span>' : '') + '</span><input class="in qt" type="number" inputmode="numeric" min="0" max="999" value="' + list[x[0]] + '" data-qty="' + x[0] + '" aria-label="' + esc(x[1]) + '要幾件"></li>';
      }).join('') + '</ul>';
  }
  function url() {
    var p = new URLSearchParams();
    if (S.a !== '0') p.set('a', S.a);
    if (S.s) p.set('s', S.s);
    if (S.g) p.set('g', S.g);
    if (S.d) p.set('d', '1');
    if (S.m) p.set('m', '1');
    if (S.q.trim()) p.set('q', S.q.trim());
    if (S.id) p.set('id', S.id);
    var s = p.toString();
    history.replaceState(null, '', location.pathname + (s ? '?' + s : ''));
  }
  function render() {
    var q = S.q.trim(), base = pool(), mine = S.a === 'list' && !q, l = mine ? base : base.filter(function (x) { return match(x); }), n = listed().length;
    $('areas').innerHTML = DB.areas.map(function (a, i) { return [String(i), a]; }).concat([['fish', '水族箱的魚'], ['list', '我的清單' + (n ? '（' + n + '）' : '')]]).map(function (a) {
      return '<button type="button" class="chip" data-a="' + a[0] + '" aria-pressed="' + (S.a === a[0] && (!q || S.a === 'fish')) + '">' + esc(a[1]) + '</button>';
    }).join('');
    $('fil').hidden = mine;
    if (!mine) { filtersHtml(base); $('dye').checked = S.d; $('mk').checked = S.m; }
    $('cnt').textContent = mine ? '' : (q ? '找到 ' : '') + num(l.length) + (S.a === 'fish' ? ' 種魚' : ' 件');
    $('out').innerHTML = mine ? l.length ? listHtml(l) : '<p class="empty">還沒有東西。在傢俱右邊按 ＋ 就會加進來，可以一次算整間房子要多少錢。</p>' :
      l.length ? '<ul class="gd">' + l.slice(0, S.n).map(cardHtml).join('') + '</ul>' + (l.length > S.n ? '<button type="button" class="chip more" id="more">再顯示 ' + Math.min(PAGE, l.length - S.n) + ' 件（還有 ' + num(l.length - S.n) + ' 件）</button>' : '') :
        '<p class="empty">' + (q && !base.length ? '沒有名字裡有「' + esc(q) + '」的' + (S.a === 'fish' ? '魚' : '傢俱') + '。' : '沒有符合這些條件的，放寬一個條件試試。') + '</p>';
    url();
  }

  // ── 單件 ───────────────────────────────────────────
  function detail() {
    var x = byId.get(S.id), fish = isFish(x), n = list[x[0]] || 0, desc = fish ? x[7] : x[8], can = x[5] & 2, done = x[0] in prices;
    $('dt').innerHTML = '<div class="dh"><img src="' + icon(x[4]) + '" alt="" width="72" height="72"><div><h2 id="dtT">' + esc(x[1]) + '</h2><p class="tg">' + esc((fish ? '' : DB.areas[x[2]] + '・') + (fish ? tags(x) : subName(x) + (x[5] & 1 ? '・可染色' : '・不能染色'))) + (x[6] ? '・' + esc(x[6]) + ' 版' : '') + '</p></div><button type="button" class="x" id="dtX" aria-label="關閉">✕</button></div>' +
      (desc ? '<p class="ds">' + esc(desc).replace(/\n/g, '<br>') + '</p>' : '') +
      '<h3>怎麼拿</h3><div id="dtS">' + (fish ? '<a href="../fishing/?id=' + x[0] + '">在釣魚頁看釣場與條件</a>' : '<span class="dim">載入中…</span>') + '</div>' +
      '<h3>市價</h3><p class="ds">' + (!can ? '不能買賣' : done ? prices[x[0]] ? '全 DC（陸行鳥）最低 <b>' + num(prices[x[0]]) + ' G</b>' : '全 DC 現在沒人賣' : priceState === 'busy' ? '查價中…' : priceState === 'err' ? '市場資料暫時連不上。<button type="button" class="link" id="dtP">再試一次</button>' : '<button type="button" class="chip" id="dtP">查市價</button>') + '</p>' +
      '<div class="chips df"><button type="button" class="chip" id="dtA" aria-pressed="' + !!n + '">' + (n ? '✓ 在清單裡（' + n + '）' : '＋ 加到清單') + '</button><a class="chip" href="../market/?item=' + x[0] + '">市場頁' + (x[5] & 4 && !fish ? '（配方與材料）' : '') + '</a></div><nav class="xl" data-xl="item" data-id="' + x[0] + '" data-here="furn" data-name="' + esc(x[1]) + '"></nav>';
    if (!fish) window.ItemSources.get(x[0]).then(function (rows) { if (S.id === x[0] && $('dtS')) $('dtS').innerHTML = window.ItemSources.render(rows) || '<span class="dim">本站資料沒有收。多半是過去的季節活動或特殊獎勵。</span>'; });
  }
  function open(id) { S.id = id; priceState = ''; detail(); if (!$('dt').open) $('dt').showModal(); url(); }
  function toggle(id) { return setQty(id, list[id] ? 0 : 1); }

  $('areas').addEventListener('click', function (e) {
    var b = e.target.closest('[data-a]');
    if (!b || !DB) return;
    S.a = b.dataset.a; S.s = S.g = S.q = ''; $('q').value = ''; S.n = PAGE; priceState = ''; render();
    $('areas').querySelector('[data-a="' + S.a + '"]').focus({ preventScroll: true });
  });
  $('q').addEventListener('input', function () { S.q = this.value; S.s = ''; S.n = PAGE; if (DB) render(); });
  $('sub').addEventListener('change', function () { S.s = this.value; S.n = PAGE; render(); });
  $('get').addEventListener('change', function () { S.g = this.value; S.n = PAGE; render(); });
  $('dye').addEventListener('change', function () { S.d = this.checked; S.n = PAGE; render(); });
  $('mk').addEventListener('change', function () { S.m = this.checked; S.n = PAGE; render(); });
  $('out').addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.id) open(+b.dataset.id);
    else if (b.dataset.add) {
      var id = +b.dataset.add;
      if (!toggle(id)) return;
      b.closest('li').outerHTML = cardHtml(byId.get(id));                    // 只換這一格，清單不要重排
      $('out').querySelector('[data-add="' + id + '"]').focus({ preventScroll: true });
      var n = listed().length; $('areas').querySelector('[data-a="list"]').textContent = '我的清單' + (n ? '（' + n + '）' : '');
    } else if (b.id === 'more') { S.n += PAGE; render(); }
    else if (b.id === 'priceList') loadPrices(listed(), render);
    else if (b.id === 'clearList' && window.confirm('要清空清單嗎？裡面有 ' + listed().length + ' 種。')) { listed().forEach(function (i) { setQty(i, 0); }); render(); }
  });
  $('out').addEventListener('change', function (e) { if (e.target.dataset.qty) { setQty(+e.target.dataset.qty, +e.target.value); render(); } });
  $('dt').addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (e.target === this || b && b.id === 'dtX') { this.close(); return; }
    if (!b) return;
    if (b.id === 'dtP') loadPrices([S.id], function () { if (S.id) detail(); });
    if (b.id === 'dtA' && toggle(S.id)) { detail(); $('dtA').focus(); }
  });
  $('dt').addEventListener('close', function () {
    var id = S.id; S.id = 0; render();
    var b = $('out').querySelector('[data-id="' + id + '"]'); if (b) b.focus({ preventScroll: true });
  });
  window.addEventListener('storage', function (e) { if (DB && (!e.key || e.key === LS)) { readList(); render(); } });

  fetch('../../data/furniture.json').then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (db) {
    DB = db; byId = new Map(db.data.concat(db.fish).map(function (x) { return [x[0], x]; })); fishIds = new Set(db.fish.map(function (x) { return x[0]; }));
    var p = new URLSearchParams(location.search), a = p.get('a'), id = parseInt(p.get('id'), 10);
    if (a === 'fish' || a === 'list' || db.areas[a]) S.a = a;
    S.q = p.get('q') || ''; $('q').value = S.q; S.d = p.get('d') === '1'; S.m = p.get('m') === '1';
    if (/^-?\d+(-\d)?$/.test(p.get('s') || '')) S.s = p.get('s');
    if (db.types.indexOf(p.get('g')) >= 0 || p.get('g') === 'x') S.g = p.get('g');
    if (S.s && !(S.a === 'fish' ? /^[12]-[1-4]$/.test(S.s) : S.s === '-1' || db.subs[S.s])) S.s = '';
    readList(); $('load').hidden = true; $('main').hidden = false; render();
    if (byId.has(id)) open(id);
    if (broken) toast('清單的存檔讀不出來，先當作空的。');
  }).catch(function (e) { $('load').textContent = '載入失敗：' + e.message + '。重新整理再試一次。'; });
})();
