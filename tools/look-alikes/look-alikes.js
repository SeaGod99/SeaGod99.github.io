// look-alikes.js — 同外觀查詢（/tools/look-alikes/）。資料是 data/look-alikes.json，解開在 look-data.js。
//
// 網址：id=物品 id、q=搜尋字、job=職業縮寫、mk=1（只看市場板有的）、dye=1（只看能染的）、cat=部位（沒選裝備時的清單）。
(function () {
  'use strict';

  var LD = window.LookData;
  var PAGE = 40, HITS = 40, SRC_MAX = 3;
  var JOBS = [
    ['坦克', 'PLD,WAR,DRK,GNB'], ['治療', 'WHM,SCH,AST,SGE'], ['近戰', 'MNK,DRG,NIN,SAM,RPR,VPR'], ['遠程', 'BRD,MCH,DNC'],
    ['法系', 'BLM,SMN,RDM,PCT,BLU'], ['製作', 'CRP,BSM,ARM,GSM,LTW,WVR,ALC,CUL'], ['採集', 'MIN,BTN,FSH']
  ];

  var DB = null, ALL = [], SWAPS = [];
  var S = { id: 0, q: '', job: '', mk: false, dye: false, cat: '' };
  var limit = PAGE;
  var prices = {}, asked = {}, priceErr = false;      // id → {g, w}｜null（沒人賣）
  var sources = new Map();

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fold(s) { return window.SGT_fold ? window.SGT_fold(s) : String(s == null ? '' : s).toLowerCase(); }
  function num(n) { return Number(n).toLocaleString('en-US'); }

  // ── 篩選 ───────────────────────────────────────────
  function fits(x) {
    return (!S.job || x.cls.jobs.indexOf(S.job) >= 0) && (!S.mk || x.mk) && (!S.dye || x.dye > 0);
  }
  function filterText() {
    return [S.job && window.OfficialTerms.jobName(S.job) + '能裝備', S.mk && '市場板有的', S.dye && '能染的'].filter(Boolean).join('、');
  }
  function order(a, b) { return b.mk - a.mk || a.lv - b.lv || a.id - b.id; }     // 固定順序：價格查到之後不會洗牌

  function search() {
    var q = fold(S.q.trim());
    return ALL.filter(function (x) { return (x.f || (x.f = fold(x.name))).indexOf(q) >= 0; }).sort(function (a, b) {
      return (b.f === q) - (a.f === q) || (b.f.indexOf(q) === 0) - (a.f.indexOf(q) === 0) || b.lv - a.lv || a.id - b.id;
    });
  }

  // ── 零件 ───────────────────────────────────────────
  function tags(x) {
    return (x.dye ? '<span class="tag dye">可染 ' + x.dye + ' 色</span>' : '') + (x.limit ? '<span class="tag">' + x.limit + '</span>' : '');
  }
  function sub(x) { return 'Lv' + x.lv + '・' + esc(x.cls.label) + '・品級 ' + x.il; }
  function img(x) { return '<img src="' + LD.iconUrl(x.icon) + '" alt="" loading="lazy" width="40" height="40">'; }
  function countText(x) {
    var same = x.look.length - 1, near = x.shape.n - x.look.length;
    return [same && '一模一樣 ' + same + ' 件', near && '別的配色 ' + near + ' 件'].filter(Boolean).join('・') || '沒有同外觀的';
  }
  function priceHtml(x) {
    if (!x.mk) return '<span class="sub">不能上市場</span>';
    var p = prices[x.id];
    if (p) return '<b>' + num(p.g) + ' G</b>' + (p.w ? ' <span class="sub">' + esc(Universalis.worldName(p.w)) + '</span>' : '');
    return '<span class="sub">' + (p === null ? '沒有人在賣' : priceErr ? '查不到市價' : '…') + '</span>';
  }
  function sourceHtml(x) {
    if (!sources.has(x.id)) return '<span class="sub">…</span>';
    var rows = sources.get(x.id);
    if (!rows.length) return '<span class="sub">本站沒收錄怎麼拿</span>';
    return window.ItemSources.render(rows.slice(0, SRC_MAX)) + (rows.length > SRC_MAX ? '<span class="sub">還有 ' + (rows.length - SRC_MAX) + ' 種取得方式</span>' : '');
  }
  function rowHtml(x) {
    return '<li class="it" data-id="' + x.id + '">' + img(x) +
      '<div><button type="button" class="nm" data-pick="' + x.id + '">' + esc(x.name) + '</button>' + tags(x) + '<div class="sub">' + sub(x) + '</div></div>' +
      '<div class="src">' + sourceHtml(x) + '</div>' +
      '<div class="pr">' + priceHtml(x) + (x.mk ? '<a href="../market/?item=' + x.id + '">市場頁</a>' : '') + '</div></li>';
  }

  // ── 三種畫面 ───────────────────────────────────────
  function hitHtml(x) {
    return '<li><button type="button" class="hit" data-pick="' + x.id + '">' + img(x) + '<span><span class="hn">' + esc(x.name) + '</span><span class="sub">' + esc(x.shape.cat) + '・' + sub(x) + '</span></span><span class="hc">' + countText(x) + '</span></button></li>';
  }
  function hitsHtml() {
    var list = search();
    if (!list.length) return '<p class="empty" id="noHit">沒有名稱含「' + esc(S.q.trim()) + '」的武器或防具</p>';
    return '<p class="cap">' + list.length + ' 件' + (list.length > HITS ? '，列前 ' + HITS + ' 件' : '') + '</p><ul class="hits">' + list.slice(0, HITS).map(hitHtml).join('') + '</ul>';
  }

  function section(title, all, ok, take, none) {
    if (!all.length) return none ? '<section class="sec"><h2>' + title + '</h2><p class="empty">' + none + '</p></section>' : '';
    return '<section class="sec"><h2>' + title + ' <span>' + (ok.length === all.length ? all.length : ok.length + '／' + all.length) + ' 件</span></h2>' +
      (ok.length ? '<ul class="list">' + ok.slice(0, take).map(rowHtml).join('') + '</ul>' : '<p class="empty">' + all.length + ' 件裡沒有' + filterText() + '</p>') + '</section>';
  }
  function detail(x) {
    var same = x.look.filter(function (y) { return y !== x; }).sort(order);
    var near = [];
    x.shape.looks.forEach(function (l) { if (l !== x.look) near = near.concat(l); });
    near.sort(order);
    var okS = same.filter(fits), okN = near.filter(fits), left = Math.max(limit - okS.length, 0);
    shown = [x].concat(okS.slice(0, limit), okN.slice(0, left));
    priced = [x].concat(okS, okN);              // 「最便宜」要全部比過，不能只比畫面上列出來的
    return '<div class="me">' + img(x) + '<div><h2 id="meName" tabindex="-1">' + esc(x.name) + '</h2>' + tags(x) + '<div class="sub">' + esc(x.shape.cat) + '・' + sub(x) + '</div>' +
      '<div class="src">' + sourceHtml(x) + '</div></div><div class="pr">' + priceHtml(x) + (x.mk ? '<a href="../market/?item=' + x.id + '">市場頁</a>' : '') + '</div></div><nav class="xl" data-xl="item" data-id="' + x.id + '" data-here="look" data-name="' + esc(x.name) + '"></nav>' +
      (okS.concat(okN).some(function (y) { return y.mk; }) ? '<p class="sum" id="sum" aria-live="polite">' + summary(x, okS, okN) + '</p>' : '') +
      section('一模一樣', same, okS, limit, '沒有別件跟它一模一樣') +
      section('造型一樣、配色不同', near, okN, left) +
      (okS.length + okN.length > limit ? '<button type="button" class="chip more" id="moreBtn">全部列出（共 ' + (okS.length + okN.length) + ' 件）</button>' : '');
  }
  function cheapest(list) {
    return list.reduce(function (best, y) { var p = prices[y.id]; return p && (!best || p.g < prices[best.id].g) ? y : best; }, null);
  }
  function summary(x, same, near) {
    var own = prices[x.id], a = cheapest(same), b = cheapest(near), out = [];
    function say(from, y) {
      var p = prices[y.id];
      out.push(from + '最便宜的是 <b>' + esc(y.name) + '</b> <b>' + num(p.g) + ' G</b>' + (p.w ? '（' + esc(Universalis.worldName(p.w)) + '）' : '') +
        (own && own.g > p.g ? '，比它本身便宜 ' + num(own.g - p.g) + ' G' : ''));
    }
    if (a) say('一模一樣的', a);
    if (b && (!a || prices[b.id].g < prices[a.id].g)) say(a ? '別的配色更便宜，' : '別的配色', b);
    return out.join('<br>');
  }

  /** 沒選裝備時：買不到的裝備裡，有哪些在市場板上有一模一樣的 */
  function swaps() {
    return SWAPS.filter(function (l) {
      return (!S.cat || l[0].shape.cat === S.cat) && l.some(function (x) { return !x.mk && (!S.job || x.cls.jobs.indexOf(S.job) >= 0); }) && l.some(function (x) { return x.mk && fits(x); });
    });
  }
  function browseHtml() {
    var list = swaps(), pair = function (x) {
      return '<button type="button" class="pk" data-pick="' + x.id + '">' + esc(x.name) + '</button>';
    };
    priced = [];
    return '<div class="bh"><h2>不能交易，但市場板有一模一樣的 <span>' + list.length + ' 種外觀</span></h2>' +
      '<div class="f"><label for="catSel">種類</label><select id="catSel"><option value="">全部</option>' + cats().map(function (c) {
        return '<option' + (c === S.cat ? ' selected' : '') + '>' + esc(c) + '</option>';
      }).join('') + '</select></div></div>' +
      (list.length ? '<ul class="swaps">' + list.slice(0, limit).map(function (l) {
        var no = l.filter(function (x) { return !x.mk && (!S.job || x.cls.jobs.indexOf(S.job) >= 0); }), yes = l.filter(function (x) { return x.mk && fits(x); });
        priced = priced.concat(yes.slice(0, 3));
        return '<li>' + img(no[0]) + '<div class="no">' + no.slice(0, 3).map(pair).join('') + (no.length > 3 ? '<span class="sub">等 ' + no.length + ' 件</span>' : '') + '<div class="sub">' + esc(l[0].shape.cat) + '・Lv' + no[0].lv + '</div></div>' +
          '<div class="yes">' + yes.slice(0, 3).map(function (x) { return '<div>' + pair(x) + (x.dye ? '<span class="tag dye">可染 ' + x.dye + ' 色</span>' : '') + '<span class="pr">' + priceHtml(x) + '</span></div>'; }).join('') + (yes.length > 3 ? '<span class="sub">等 ' + yes.length + ' 件</span>' : '') + '</div></li>';
      }).join('') + '</ul>' + (list.length > limit ? '<button type="button" class="chip more" id="moreBtn">再列 ' + Math.min(PAGE, list.length - limit) + ' 種（共 ' + list.length + '）</button>' : '')
        : '<p class="empty">沒有符合條件的</p>');
  }
  var catList = null;
  function cats() {
    if (!catList) { catList = []; SWAPS.forEach(function (l) { if (catList.indexOf(l[0].shape.cat) < 0) catList.push(l[0].shape.cat); }); }
    return catList;
  }

  // ── 畫 ─────────────────────────────────────────────
  var shown = [], priced = [];                  // 畫面上的（要取得方式）、要查價的
  function render() {
    var x = DB.byId[S.id];
    $('jobSel').value = S.job;
    $('mkBtn').setAttribute('aria-pressed', S.mk);
    $('dyeBtn').setAttribute('aria-pressed', S.dye);
    if ($('qIn').value !== S.q) $('qIn').value = S.q;
    shown = []; priced = [];
    $('out').innerHTML = S.q.trim() ? hitsHtml() : x ? detail(x) : browseHtml();
    if (S.q.trim() && $('noHit')) foreign(S.q.trim());
    sync();
    load();
  }
  /** 只換價格與取得方式，不重排、不搶焦點 */
  function refresh() {
    if (S.q.trim()) return;
    var had = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.pick : null, y = window.scrollY;
    var x = DB.byId[S.id];
    $('out').innerHTML = x ? detail(x) : browseHtml();
    if (had) { var el = $('out').querySelector('[data-pick="' + had + '"]'); if (el) el.focus({ preventScroll: true }); }
    if (window.scrollY !== y) window.scrollTo(0, y);
  }
  /** 中文查不到時，當成英日文原名查一次（配裝圖常只寫原名） */
  function foreign(q) {
    if (!window.ItemNames) return;
    window.ItemNames.lookup(q).then(function (r) {
      if (!r || S.q.trim() !== q || !$('noHit')) return;
      var list = ALL.filter(function (x) { return x.name === r.tw; });
      if (list.length) $('noHit').outerHTML = '<ul class="hits">' + list.map(hitHtml).join('') + '</ul>';
    });
  }

  function load() {
    var now = shown.slice();
    var ids = priced.filter(function (x) { return x.mk && !asked[x.id]; }).map(function (x) { return x.id; });
    if (ids.length) {
      ids.forEach(function (id) { asked[id] = 1; });
      Universalis.fetchAggregated('dc', ids).then(function (agg) {
        priceErr = !agg;
        ids.forEach(function (id) {
          if (!agg) { delete asked[id]; return; }
          var a = (agg.items || {})[id] || {};
          prices[id] = ['nq', 'hq'].map(function (k) { return a[k] && a[k].minListing && a[k].minListing.dc; }).filter(Boolean).reduce(function (m, o) {
            return !m || o.price < m.g ? { g: o.price, w: o.worldId } : m;
          }, null);
        });
        refresh();
      });
    }
    if (!DB.byId[S.id] || S.q.trim()) return;
    var need = now.filter(function (x) { return !sources.has(x.id); }).map(function (x) { return x.id; });
    if (need.length) window.ItemSources.getMany(need).then(function (m) { need.forEach(function (id) { sources.set(id, m.get(id) || []); }); refresh(); });
  }

  // ── 網址 ───────────────────────────────────────────
  function urlOf() {
    var p = new URLSearchParams();
    if (S.q.trim()) p.set('q', S.q.trim());
    else if (S.id) p.set('id', S.id);
    if (S.job) p.set('job', S.job);
    if (S.mk) p.set('mk', '1');
    if (S.dye) p.set('dye', '1');
    if (S.cat && !S.id) p.set('cat', S.cat);
    var qs = p.toString();
    return location.pathname + (qs ? '?' + qs : '');
  }
  function sync() {
    var u = urlOf();
    if (u !== location.pathname + location.search) history.replaceState(null, '', u);
    var x = DB.byId[S.id];
    document.title = (x && !S.q.trim() ? x.name + '的同外觀' : '同外觀查詢') + ' | 水神的工具箱';
  }
  function readUrl() {
    var p = new URLSearchParams(location.search);
    S.id = DB.byId[p.get('id')] ? +p.get('id') : 0;
    S.q = p.get('q') || '';
    S.job = JOBS.some(function (g) { return g[1].split(',').indexOf(p.get('job')) >= 0; }) ? p.get('job') : '';
    S.mk = p.get('mk') === '1'; S.dye = p.get('dye') === '1';
    S.cat = cats().indexOf(p.get('cat')) >= 0 ? p.get('cat') : '';
    limit = PAGE;
  }
  function pick(id) {
    S.id = id; S.q = ''; limit = PAGE;
    history.pushState(null, '', urlOf());         // 換一件要能按上一頁回來
    render();
    window.scrollTo(0, 0);
    var h = $('meName'); if (h) h.focus({ preventScroll: true });
  }

  // ── 事件 ───────────────────────────────────────────
  $('out').addEventListener('click', function (e) {
    var b = e.target.closest('[data-pick]');
    if (b) { pick(+b.dataset.pick); return; }
    if (!e.target.closest('#moreBtn')) return;
    limit = S.id ? Infinity : limit + PAGE;
    render();
  });
  $('out').addEventListener('change', function (e) {
    if (e.target.id !== 'catSel') return;
    S.cat = e.target.value; limit = PAGE; render(); $('catSel').focus({ preventScroll: true });
  });
  $('qIn').addEventListener('input', function () { S.q = this.value; render(); });
  $('jobSel').addEventListener('change', function () { S.job = this.value; limit = PAGE; render(); });
  $('mkBtn').addEventListener('click', function () { S.mk = !S.mk; limit = PAGE; render(); });
  $('dyeBtn').addEventListener('click', function () { S.dye = !S.dye; limit = PAGE; render(); });
  window.addEventListener('popstate', function () { readUrl(); render(); });

  // ── 載入 ───────────────────────────────────────────
  $('jobSel').innerHTML = '<option value="">不限</option>' + JOBS.map(function (g) {
    return '<optgroup label="' + g[0] + '">' + g[1].split(',').map(function (c) { return '<option value="' + c + '">' + window.OfficialTerms.jobName(c) + '</option>'; }).join('') + '</optgroup>';
  }).join('');
  fetch('../../data/look-alikes.json').then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (db) {
    DB = LD.unpack(db);
    DB.shapes.forEach(function (s) {
      s.looks.forEach(function (l) {
        Array.prototype.push.apply(ALL, l);
        if (l.some(function (x) { return x.mk; }) && l.some(function (x) { return !x.mk; })) SWAPS.push(l);
      });
    });
    var top = function (l) { return Math.max.apply(null, l.map(function (x) { return x.mk ? 0 : x.lv; })); };
    var tiny = function (l) { return /^(耳飾|項鍊|手鐲|戒指)$/.test(l[0].shape.cat) ? 1 : 0; };      // 飾品看不太出來，排後面
    SWAPS.sort(function (a, b) { return tiny(a) - tiny(b) || top(b) - top(a) || b[0].id - a[0].id; });
    readUrl();
    render();
  }).catch(function (e) {
    $('out').innerHTML = '<p class="empty">載入失敗：' + esc(e.message) + '。重新整理再試一次。</p>';
  });

  var keys = [{ keys: 's', label: '搜尋', run: function () { $('qIn').focus(); $('qIn').select(); } }];
  if (window.SGT_SHORTCUTS) window.SGT_SHORTCUTS.register(keys);
  else (window.SGT_SHORTCUTS_PENDING = window.SGT_SHORTCUTS_PENDING || []).push(keys);
})();
