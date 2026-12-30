// crafter-leveling.js — 製作職練級路線（/tools/crafter-leveling/）。算法在 plan.js；
// 資料：data/crafter-leveling.json（重建、收藏品、軍需品、配方材料）＋ craft-leves.json（理符、每級所需經驗）＋ vendor-prices.json（NPC 價）。
// 網址：job=職業縮寫、lv、xp、to、q=收藏價值（1 中、0 低）、by=item／gil、h=0／c=0 不交、l=any／no 理符、a=配額上限。
(function () {
  'use strict';
  var P = window.CrafterPlan, U = window.Universalis, MJ = window.MyJobs, T = window.OfficialTerms, CAP = 30, TAX = 1 + U.TAX_RATE;
  var DB = null, LEVES = null, VEND = {}, OPTS = {}, toTouched = false, res = null;
  var low = {}, lowBad = false, lst = {}, busy = false, bad = false, timer = 0;   // low＝各材料最低單價；lst＝掛單
  var KIND = { h: '重建', c: '收藏品', l: '理符' };

  function $(id) { return document.getElementById(id); }
  function esc(s) { return window.SGT_esc(s); }
  function num(n) { return Math.round(n).toLocaleString('en-US'); }
  function int(id, lo, hi, d) { var v = parseInt($(id).value, 10); return Math.min(hi, Math.max(lo, isNaN(v) ? d : v)); }
  function on(id) { return $(id).getAttribute('aria-pressed') === 'true'; }
  function item(id) { return window.SGT_item(id, DB.names[id]); }

  function goal(lv) { return lv < 80 ? 80 : lv < 90 ? 90 : 100; }
  function input() {
    var lv = int('lv', 1, 100, 1), need = LEVES.expToNext[lv] || 0;
    return { a: $('job').value, job: MJ.CRAFT.indexOf($('job').value), lv: lv, need: need, xp: need ? int('xp', 0, need - 1, 0) : 0, to: toTouched ? int('to', 1, 100, goal(lv)) : goal(lv),
      tier: +$('tier').value, by: $('by').value, use: { h: on('useH'), c: on('useC'), l: $('useL').value }, allow: int('allow', 0, 999, 100) };
  }
  function options(q) { var k = q.job + ':' + q.tier; return OPTS[k] || (OPTS[k] = P.optionsOf(DB, LEVES, q.job, q.tier)); }
  /** 一件材料多少錢（含稅）：市場最低價和 NPC 價取便宜的；都沒有是 null */
  function priceOf(id) {
    var m = low[id] ? low[id].g * TAX : null, v = VEND[id] ? VEND[id].p : null;
    return m == null ? v : v == null ? m : Math.min(m, v);
  }

  // ── 市價 ───────────────────────────────────────────
  function matsOf(list) { var s = new Set(); list.forEach(function (o) { P.materials(DB, o.items).forEach(function (m) { s.add(m[0]); }); }); return Array.from(s); }
  /** 現在這個畫面要用到哪些單價：下面的比較表；挑「材料錢最少」時還要整段等級裡交得了的全部 */
  function wantLow(q) {
    var opts = options(q), list = nowList(q);
    if (q.by === 'gil') list = list.concat(opts.filter(function (o) { return o.lv < q.to && o.to >= q.lv && (o.k === 'l' ? q.use.l !== 'no' : q.use[o.k]); }));
    return matsOf(list).filter(function (id) { return !(id in low); });
  }
  function wantList() { return res ? res.t.mats.map(function (m) { return m[0]; }).filter(function (id) { return !(id in lst); }) : []; }
  function soon() { clearTimeout(timer); timer = setTimeout(load, 300); }
  async function load() {
    if (busy || !DB) return;
    var q = input(), a = wantLow(q), b = a.length && q.by === 'gil' ? [] : wantList();      // 挑最省錢的要先有單價，路線定了才查掛單
    if (!a.length && !b.length) return;
    busy = true; bad = false; render();
    var r = await Promise.all([a.length ? U.fetchLowest(a, low) : true, b.length ? U.fetchListings('dc', b, { listings: CAP }) : true]);
    busy = false; bad = !r[0] || !r[1]; lowBad = !r[0];
    if (r[1] && r[1] !== true) b.forEach(function (id) { lst[id] = (r[1].items || {})[id] || null; });
    render();
    if (!bad) soon();                                   // 查的時候改了條件，或接著要查掛單
  }
  /** 一批材料多少錢：{g, npc, miss: 買不到的, est: 掛單不夠用估的, wait: 還沒查} */
  function costOf(mats) {
    var c = { g: 0, miss: [], est: 0, wait: false };
    mats.forEach(function (m) {
      var x = one(m); if (x.wait) c.wait = true; else if (x.none) c.miss.push(m[0]); else { c.g += x.g; if (x.est) c.est++; }
    });
    return c;
  }
  function one(m) {
    if (!(m[0] in lst)) return { wait: true };
    var v = VEND[m[0]], rec = lst[m[0]], taxed = rec && { listings: (rec.listings || []).map(function (l) { return { pricePerUnit: l.pricePerUnit * TAX, quantity: l.quantity }; }) };
    return P.buy(taxed, v && v.p, m[1]);
  }

  // ── 路線 ───────────────────────────────────────────
  function market(items, view) { return '../market/' + (view ? '?view=' + view : '') + '#craft=' + items.map(function (t) { return t[0] + ':' + t[1]; }).join(','); }
  function acts(items, recipe) {
    return '<div class="acts"><a href="' + market(items) + '">算成本</a><a href="' + market(items, 'route') + '">材料去哪採</a>' + (recipe ? '<a href="../crafting-sim/#r=' + recipe + '">試做</a>' : '') + '</div>';
  }
  function at(n, what) { return '<button type="button" class="at" data-at="' + esc(JSON.stringify([n[1], n[3], n[4], n[0], n[2], what])) + '">' + esc(n[0]) + '（' + esc(n[2]) + ' X' + n[3].toFixed(1) + ' Y' + n[4].toFixed(1) + '）</button>'; }
  function what(o, n) {
    if (o.k !== 'l') return '<p class="nm"><span class="tag">' + KIND[o.k] + '</span>' + item(o.id) + '<b class="x">×' + num(n) + '</b></p>' +
      '<p class="sub">收藏價值 ' + num(o.rate) + ' 以上，每件 ' + num(o.exp) + ' 經驗。交給' + (o.k === 'h' ? at(DB.npc.hwd, '重建用品') : '收藏品交易員') + '</p>';
    return '<p class="nm"><span class="tag">理符</span><b>' + esc(o.name) + '</b><b class="x">' + num(n) + ' 張</b></p><p class="sub">交 ' + o.items.map(function (t) { return item(t[0]) + ' ×' + num(t[1] * n); }).join('、') +
      '，每張 ' + num(o.exp) + ' 經驗、' + o.allow + ' 點配額。跟' + at(LEVES.npcs[o.at], '發放製作理符') + '接</p>';
  }
  function costHtml(c) {
    if (c.wait) return bad ? '<small>查不到市價</small>' : '<small>查價中…</small>';
    return num(c.g) + ' G' + (c.miss.length ? '<small>另有 ' + c.miss.length + ' 種沒人賣</small>' : c.est ? '<small>掛單不夠，用估的</small>' : '');
  }

  function renderRoute(q) {
    var el = $('route'), name = DB.jobs[q.job]; res = null;
    if (q.lv >= 100) { el.innerHTML = '<h2>已經滿級</h2>'; return; }
    if (q.to <= q.lv) { el.innerHTML = '<h2>目標等級要比 Lv' + q.lv + ' 高</h2>'; return; }
    if (q.by === 'gil' && wantLow(q).length && !lowBad) { el.innerHTML = '<h2>' + esc(name) + ' Lv' + q.lv + ' → Lv' + q.to + '</h2><p class="sum">查材料價錢中，查完才知道哪條路最省…</p>'; return; }
    var r = P.plan(DB, LEVES.expToNext, options(q), q, priceOf), t = P.totals(DB, r.segs), c = costOf(t.mats);
    res = { t: t };
    var stuck = r.stuck ? '<p class="sum"><b>Lv' + r.stuck + ' 沒有東西可以交。</b>' + (r.stuck < 20 ? '20 級以前只有製作理符' : r.stuck < 50 && !q.use.h ? '50 級以前要靠重建伊修加爾德或製作理符' : '上面「可以交的」至少留一種') + '。</p>' : '';
    if (!r.segs.length) { el.innerHTML = '<h2>' + esc(name) + ' Lv' + q.lv + ' → Lv' + q.to + '</h2>' + stuck; return; }
    var pay = t.pay.map(function (x) { return item(x[0]) + ' ' + num(x[1]) + ' 張'; }).join('、');
    el.innerHTML = '<h2>' + esc(name) + ' Lv' + q.lv + ' → Lv' + (r.stuck || q.to) + '</h2>' +
      '<p class="sum">做 <b>' + num(t.made) + '</b> 件、<b>' + r.segs.length + '</b> 種配方' + (t.allow ? '，接 <b>' + num(t.sheets) + '</b> 張理符用 <b>' + num(t.allow) + '</b> 點配額' : '') +
      '。材料約 <b>' + (c.wait ? (bad ? '查不到市價' : '查價中…') : num(c.g) + ' G') + '</b>' + (c.miss.length ? '（' + c.miss.map(item).join('、') + '沒人在賣，沒算進去）' : c.est ? '（有 ' + c.est + ' 種掛單不夠，用估的）' : '') + (t.gil ? '，理符另外給 ' + num(t.gil) + ' G' : '') + '。' + (pay ? '順便拿到' + pay + '。' : '') + '</p>' + stuck +
      (bad ? '<p class="sub">市價沒查到，路線照樣能看。<button type="button" class="btn" id="retry">再查一次</button></p>' : '') +
      '<ol id="segs">' + r.segs.map(function (s) {
        var items = s.o.items.map(function (x) { return [x[0], x[1] * s.n]; });
        return '<li><span class="lv">Lv' + s.from + ' → ' + s.to + '</span><div class="what">' + what(s.o, s.n) + '</div><span class="cost">' + costHtml(costOf(P.materials(DB, items))) + '</span>' + acts(items, s.o.recipe) + '</li>';
      }).join('') + '</ol>' +
      '<details id="matBox"' + (matOpen ? ' open' : '') + '><summary>全部材料<span>' + t.mats.length + ' 種</span></summary><ul id="mats">' + matRows(t.mats) + '</ul></details>' +
      (t.items.length <= 100 ? '<div class="acts"><a href="' + market(t.items) + '">整條路線帶去市場頁</a><a href="' + market(t.items, 'route') + '">全部材料排成採集路線</a></div>' : '');
  }
  var matOpen = false;
  function matRows(mats) {
    return mats.slice().sort(function (a, b) { return b[0] - a[0]; }).map(function (m) {
      var x = one(m), v = VEND[m[0]];
      return '<li>' + item(m[0]) + '<b>×' + num(m[1]) + '</b><span class="cost">' + (x.wait ? '—' : x.none ? '<small>沒人在賣</small>' : num(x.g) + ' G' + (x.npc ? '<small>' + (x.npc === m[1] ? '' : num(x.npc) + ' 個') + '跟 NPC 買，' + num(v.p) + ' G</small>' : x.est ? '<small>掛單不夠，用估的</small>' : '')) + '</span></li>';
    }).join('');
  }

  // ── 現在這一級 ─────────────────────────────────────
  /** 現在交得了的：重建、收藏品各最好的一種，理符每件經驗最多的三張 */
  function nowList(q) {
    if (q.lv >= 100) return [];
    var can = P.rank(DB, P.open(options(q), q.lv, { h: true, c: true, l: 'any' }), 'item'), pick = function (k, n) { return can.filter(function (o) { return o.k === k; }).slice(0, n); };
    return pick('h', 1).concat(pick('c', 1), pick('l', 3)).sort(function (a, b) { return b.exp / b.n - a.exp / a.n; });
  }
  function renderNow(q) {
    var el = $('now'), list = nowList(q); el.hidden = !list.length; if (!list.length) return;
    var s = DB.supply[q.lv], today = s[q.job + 1], things = []; for (var i = 0; i < today.length; i += 2) things.push(item(today[i]) + ' ×' + today[i + 1]);
    el.innerHTML = '<h2>Lv' + q.lv + ' 現在能交的</h2>' +
      '<p class="day">每天先交一次<b>軍需品調達</b>：' + num(s[0]) + ' 經驗，是這一級的 ' + Math.round(s[0] / q.need * 100) + '%' + (things.length ? '。今天要的是' + (things.length > 1 ? '其中一種：' : '') + things.join('、') : '') + '。</p>' +
      '<table class="rows-m"><thead><tr><th>交什麼</th><th>每件經驗</th><th>到 Lv' + (q.lv + 1) + '</th><th>每件材料錢</th><th>每萬經驗</th></tr></thead><tbody>' + list.map(function (o) {
        var g = P.unitCost(DB, o, priceOf), more = Math.ceil((q.need - q.xp) / o.exp);
        return '<tr><td class="rm-n"><span class="tag">' + KIND[o.k] + '</span>' + (o.k === 'l' ? o.items.map(function (t) { return item(t[0]); }).join('、') + ' <span class="sub">' + esc(o.name) + '，' + o.allow + ' 點配額</span>' : item(o.id)) + '</td>' +
          '<td class="rm-m">' + num(o.exp / o.n) + '</td><td data-l="到 Lv' + (q.lv + 1) + '">' + num(more * o.n) + ' 件' + (o.k === 'l' ? '（' + more + ' 張）' : '') + '</td>' +
          '<td data-l="每件材料錢">' + (g == null ? '—' : num((g + o.gil) / o.n) + ' G') + '</td><td data-l="每萬經驗">' + (g == null ? '—' : num(g / o.exp * 1e4) + ' G') + '</td></tr>';
      }).join('') + '</tbody></table>' + (list.some(function (o) { return o.k === 'l'; }) ? '<p class="sub" style="margin-top:0.4rem">理符的「每萬經驗」已經扣掉它給的金幣，負的就是倒賺。</p>' : '');
  }

  function renderWhere() {
    var h = DB.unlock.hwd, c = DB.unlock.col;
    $('where').innerHTML = '<h2>去哪裡交</h2><div class="where"><div><h3>重建伊修加爾德（20～79 級）</h3><p>交給' + at(DB.npc.hwd, '重建用品') + '。先做完 Lv' + h[2] + ' 任務 ' + window.SGT_quest(h[0], h[1]) + ' 才進得去蒼天街。<br>' +
      '名稱帶「（檢）」的材料是去雲冠群島採，再拿給' + at(DB.npc.check, '檢查雲冠群島採到的材料') + '檢查；也可以直接買別人檢查好的。</p></div>' +
      '<div><h3>收藏品交易（50 級起）</h3><p>先做完 Lv' + c[2] + ' 任務 ' + window.SGT_quest(c[0], c[1]) + '。交給收藏品交易員：<br>' + DB.npc.col.map(function (n) { return at(n, '收藏品交易').replace('收藏品交易員（', '').replace('）</button>', '</button>'); }).join('<br>') + '</p></div></div>';
  }

  function render() {
    if (!DB) return;
    var q = input();
    if (!toTouched) $('to').value = q.to;
    $('xp').max = Math.max(0, q.need - 1);
    $('allowBox').hidden = q.use.l !== 'any';
    renderRoute(q); renderNow(q); $('route').removeAttribute('data-fill');
    var jl = $('jobLinks'); jl.setAttribute('data-name', T.jobName(q.a)); jl.setAttribute('data-lv', q.lv); jl.setAttribute('data-id', q.a);
    MJ.note($('mine'), q.a, parseInt($('lv').value, 10) || 0, function (v) { setLv(v); go(); });
  }
  function setLv(v) { if (v && String(v) !== $('lv').value) { $('lv').value = v; $('xp').value = 0; } }
  function go() { render(); sync(); soon(); }
  function sync() {
    window.SGT_query({ job: $('job').value, lv: $('lv').value, xp: +$('xp').value > 0 && $('xp').value, to: toTouched && $('to').value, q: $('tier').value !== '2' && $('tier').value, by: $('by').value !== 'few' && $('by').value,
      h: on('useH') ? '' : '0', c: on('useC') ? '' : '0', l: $('useL').value !== 'need' && $('useL').value, a: $('useL').value === 'any' && $('allow').value !== '100' && $('allow').value });
  }

  // ── 事件 ───────────────────────────────────────────
  ['job', 'lv', 'xp', 'to', 'tier', 'by', 'useL', 'allow'].forEach(function (id) {
    $(id).addEventListener($(id).tagName === 'SELECT' ? 'change' : 'input', function () {
      if (id === 'to') toTouched = $('to').value !== '';
      if (id === 'job' || id === 'lv') $('xp').value = 0;                     // 換職業或等級，上一格的已有經驗就不算數了
      if (id === 'job') { MJ.use($('job').value); setLv(MJ.level($('job').value)); }
      go();
    });
  });
  ['useH', 'useC'].forEach(function (id) { $(id).addEventListener('click', function () { $(id).setAttribute('aria-pressed', String(!on(id))); go(); }); });
  $('route').addEventListener('toggle', function (e) { if (e.target.id === 'matBox') matOpen = e.target.open; }, true);

  var mapReady = null;
  document.addEventListener('click', function (e) {
    if (e.target.id === 'retry') { bad = lowBad = false; load(); return; }
    var b = e.target.closest('[data-at]'); if (!b) return;
    var n = JSON.parse(b.dataset.at);
    if (!mapReady) mapReady = Promise.all([import('../../assets/js/map-modal.js'), fetch('../../data/maps.json').then(function (r) { return r.json(); })])
      .then(function (x) { x[0].initMapModal({ mapsData: x[1].data, base: '../..' }); return x[0]; });
    mapReady.then(function (m) {
      m.openMapModal({ mapId: n[0], x: n[1], y: n[2], title: n[3], sub: n[4] + '　' + n[5], flagText: '/coord ' + n[1].toFixed(1) + ' ' + n[2].toFixed(1) + ' ' + n[4] });
    }).catch(function () { mapReady = null; window.Toast.show('地圖載入失敗，再按一次試試。'); });
  });

  var keys = [{ keys: 'j', label: '切到下一個職業', run: function () { var s = $('job'); s.selectedIndex = (s.selectedIndex + 1) % s.options.length; s.dispatchEvent(new Event('change')); } }];
  if (window.SGT_SHORTCUTS) window.SGT_SHORTCUTS.register(keys); else (window.SGT_SHORTCUTS_PENDING = window.SGT_SHORTCUTS_PENDING || []).push(keys);

  // ── 進站：網址 > 記錄的職業和等級 ───────────────────
  (function () {
    var p = new URLSearchParams(location.search), pick = function (id, v) { if (v != null && [].some.call($(id).options, function (o) { return o.value === v; })) $(id).value = v; };
    $('job').innerHTML = MJ.CRAFT.map(function (a) { return '<option value="' + a + '">' + T.jobName(a) + '</option>'; }).join('');
    pick('job', p.get('job') || MJ.last(MJ.CRAFT));
    if (+p.get('lv')) $('lv').value = p.get('lv'); else setLv(MJ.level($('job').value));
    if (+p.get('xp')) $('xp').value = p.get('xp');
    if (+p.get('to')) { $('to').value = p.get('to'); toTouched = true; }
    pick('tier', p.get('q')); pick('by', p.get('by')); pick('useL', p.get('l')); if (p.get('a')) $('allow').value = p.get('a');
    if (p.get('h') === '0') $('useH').setAttribute('aria-pressed', 'false');
    if (p.get('c') === '0') $('useC').setAttribute('aria-pressed', 'false');
    $('allowBox').hidden = $('useL').value !== 'any';
  })();
  var get = function (f) { return fetch('../../data/' + f + '.json').then(function (r) { return r.json(); }); };
  Promise.all([get('crafter-leveling'), get('craft-leves'), get('vendor-prices')]).then(function (x) {
    DB = x[0]; LEVES = x[1]; VEND = x[2].data; renderWhere(); render(); soon();
  }).catch(function (e) { $('route').innerHTML = '<p class="sum">載入失敗：' + esc(e.message) + '</p>'; });
})();
