// gear-finder.js — 裝備查詢與比較（/tools/gear-finder/）。
// 名稱、職業、品級用 data/look-alikes.json（../look-alikes/look-data.js 解開），數值用 data/gear-stats.json（scripts/build-gear-stats.mjs）。
//
// 網址：j=職業 s=部位 q=名稱 lv=起-迄 il=起-迄 st=要有的數值代號 src=取得方式 o=排序 nq=1（看 NQ）c=比較的裝備 id（第一件是基準）view=cmp
// 只列數值和差多少，不說哪件比較好。
(function () {
  'use strict';
  var JOBS = [['坦克', 'PLD,WAR,DRK,GNB'], ['治療', 'WHM,SCH,AST,SGE'], ['近戰', 'MNK,DRG,NIN,SAM,RPR,VPR'], ['遠程', 'BRD,MCH,DNC'], ['法系', 'BLM,SMN,RDM,PCT,BLU'], ['製作', 'CRP,BSM,ARM,GSM,LTW,WVR,ALC,CUL'], ['採集', 'MIN,BTN,FSH']];
  var SLOTS = ['主手', '副手', '頭部', '身體', '手部', '腿部', '腳部', '耳飾', '項鍊', '手鐲', '戒指'];
  // 數值的顯示順序：武器與防禦 → 主屬性 → 副屬性 → 製作採集；沒列到的接在後面
  var ORDER = [12, 13, 14, 17, 18, 21, 24, 1, 2, 4, 5, 3, 27, 44, 22, 45, 46, 19, 6, 70, 71, 11, 72, 73, 10], ASK = ORDER.slice(7), PAGE = 60, MAX = 6, DELAY = 14;
  var P = {}, ALL = [], BY = {}, TYPES = null, SRC = {}, S = { j: '', s: '', q: '', lv: ['', ''], il: ['', ''], st: [], src: '', o: '', nq: false, c: [], view: '' }, limit = PAGE, srcRows = {};

  var MJ = window.MyJobs;      // 別頁記錄的職業等級

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function fold(s) { return window.SGT_fold ? window.SGT_fold(s) : String(s == null ? '' : s).toLowerCase(); }
  function num(n) { return Number(n).toLocaleString('en-US'); }
  function img(x, s) { return '<img src="' + window.LookData.iconUrl(x.icon) + '" alt="" width="' + s + '" height="' + s + '" loading="lazy">'; }
  function links(x) { return '<div class="xl xl-s" data-xl="item" data-id="' + x.id + '" data-here="gear" data-name="' + esc(x.name) + '"></div>'; }
  function isHq(x) { return x.hq && !S.nq; }
  function val(x, p) { var v = x.st[p]; return v ? v[isHq(x) ? 1 : 0] : 0; }
  function show(p, v) { return p === DELAY ? (v / 1000).toFixed(2) + ' 秒' : num(v); }

  // ── 資料 ───────────────────────────────────────────
  function slotOf(cat) { return cat === '頭部防具' ? '頭部' : cat === '身體防具' ? '身體' : cat === '手部防具' ? '手部' : cat === '腿部防具' ? '腿部' : cat === '腳部防具' ? '腳部' : SLOTS.indexOf(cat) >= 7 ? cat : cat === '盾' || /副工具/.test(cat) ? '副手' : '主手'; }
  function setup(look, g) {
    P = g.params; Object.keys(P).map(Number).forEach(function (p) { if (ORDER.indexOf(p) < 0) ORDER.push(p); });
    var by = window.LookData.unpack(look).byId, pats = g.pats.map(function (s) { return s.split('|').map(function (l) { return l ? l.split(',').map(Number) : []; }); }), id = 0, k = 0;
    g.id.forEach(function (d, i) {
      id += d; var x = by[id], pt = pats[g.p[i]], st = {};
      pt[0].forEach(function (p) { var v = g.v[k++]; st[p] = [v, v]; });
      pt[1].forEach(function (p) { st[p] = st[p] || [0, 0]; st[p][1] += g.v[k++]; });
      if (!x) return;
      x.st = st; x.hq = !!(g.f[i] & 1); x.uniq = !!(g.f[i] & 2); x.adv = !!(g.f[i] & 4); x.holes = g.m[i]; x.bonus = g.bonus[id]; x.hides = g.hides[id]; x.cat = x.shape.cat; x.slot = slotOf(x.cat); x.key = fold(x.name);
      ALL.push(x); BY[id] = x;
    });
  }

  // ── 篩選 ───────────────────────────────────────────
  function inRange(v, r) { return (r[0] === '' || v >= +r[0]) && (r[1] === '' || v <= +r[1]); }
  function base(x) { return (!S.j || x.cls.jobs.indexOf(S.j) >= 0) && (!S.s || x.slot === S.s); }
  function hits() {
    var q = fold(S.q).split(/\s+/).filter(Boolean), bit = S.src && TYPES ? 1 << TYPES.indexOf(S.src) : 0;
    var l = ALL.filter(function (x) { return base(x) && inRange(x.lv, S.lv) && inRange(x.il, S.il) && S.st.every(function (p) { return val(x, p) > 0; }) && (!bit || (SRC[x.id] & bit)) && q.every(function (w) { return x.key.indexOf(w) >= 0; }); });
    var f = S.o === 'il' ? function (a, b) { return a.il - b.il; } : S.o === 'lv' ? function (a, b) { return b.lv - a.lv || b.il - a.il; } : S.o ? function (a, b) { return val(b, +S.o) - val(a, +S.o) || b.il - a.il; } : function (a, b) { return b.il - a.il; };
    return l.sort(function (a, b) { return f(a, b) || b.id - a.id; });
  }
  // 這個職業和部位真的會有的數值才列出來選
  function stats() {
    var n = {}, t = 0; ALL.forEach(function (x) { if (base(x)) { t++; ASK.forEach(function (p) { if (x.st[p]) n[p] = (n[p] || 0) + 1; }); } });
    return ASK.filter(function (p) { return n[p] > t / 100 || S.st.indexOf(p) >= 0 || S.o === String(p); });
  }

  // ── 畫面 ───────────────────────────────────────────
  function statText(x) { return ORDER.filter(function (p) { return x.st[p] && (p !== 13 || x.st[4] || x.st[5]) && (p !== 12 || !(x.st[4] || x.st[5])) && p !== DELAY; }).map(function (p) { return '<span' + (S.st.indexOf(p) >= 0 || S.o === String(p) ? ' class="hit"' : '') + '>' + esc(P[p]) + ' <b>' + show(p, val(x, p)) + '</b></span>'; }).join(''); }
  function row(x) {
    var on = S.c.indexOf(x.id) >= 0;
    return '<li data-id="' + x.id + '">' + img(x, 40) + '<div class="nm"><a href="../market/?item=' + x.id + '">' + esc(x.name) + '</a>' + (isHq(x) ? '<i>HQ</i>' : '') + '<div class="sub">品級 ' + x.il + '・Lv' + x.lv + '・' + esc(x.cls.label) + (x.limit ? '・' + esc(x.limit) : '') + '</div><div class="st">' + statText(x) + '</div>' + links(x) + '</div>' +
      '<button type="button" class="chip" data-add="' + x.id + '" aria-pressed="' + on + '" aria-label="' + (on ? '從比較拿掉 ' : '加入比較 ') + esc(x.name) + '">' + (on ? '✓ 比較中' : '加入比較') + '</button></li>';
  }
  function list() {
    var l = hits(), h = l.slice(0, limit).map(row).join('');
    $('count').textContent = l.length ? '共 ' + num(l.length) + ' 件' + (l.length > limit ? '，先列 ' + limit + ' 件' : '') : '';
    $('list').innerHTML = h || '<li class="empty">沒有符合的裝備。把品級範圍放寬，或拿掉一個條件試試。</li>';
    $('more').hidden = l.length <= limit;
  }
  function diff(p, x, b) {
    if (x === b) return ''; var d = val(x, p) - val(b, p); if (!d) return '<small>一樣</small>';
    return '<small class="' + (p === DELAY ? '' : d > 0 ? 'up' : 'dn') + '">' + (d > 0 ? '+' : '−') + show(p, Math.abs(d)) + '</small>';
  }
  function bonusText(b) { return b[0] + '：' + b[1].map(function (y) { return P[y[0]] + ' ' + (y[0] === 47 ? '' : '+') + Math.abs(y[1]); }).join('、') + (b[2] ? '（Lv' + b[2] + ' 以下）' : ''); }
  function table() {
    var l = S.c.map(function (id) { return BY[id]; }), b = l[0];
    if (!l.length) return '<p class="empty">還沒有挑裝備。在「找裝備」按「加入比較」，最多 ' + MAX + ' 件。</p>';
    var line = function (t, f, all) { var c = l.map(f); return !all && c.every(function (y) { return !y; }) ? '' : '<tr><th scope="row">' + esc(t) + '</th>' + c.map(function (y) { return '<td>' + (y || '<span class="sub">—</span>') + '</td>'; }).join('') + '</tr>'; };
    // 從別頁帶一件過來的人多半是想找別件來比，放在表格上面才看得到
    var h = (l.length === 1 ? '<p class="near"><button type="button" class="chip" id="near">挑同部位、品級相近的來比</button></p>' : '') + '<div class="tb" tabindex="0" role="region" aria-label="裝備比較表"><table><thead><tr><td></td>' + l.map(function (x, i) {
      return '<th scope="col">' + img(x, 40) + '<a href="../market/?item=' + x.id + '">' + esc(x.name) + '</a>' + (isHq(x) ? '<i>HQ</i>' : '') + '<div class="ac">' + (i ? '<button type="button" class="ln" data-base="' + x.id + '" aria-label="以 ' + esc(x.name) + ' 為準">以這件為準</button>' : '<span class="sub">比較基準</span>') + '<button type="button" class="ln" data-del="' + x.id + '" aria-label="拿掉 ' + esc(x.name) + '">拿掉</button></div></th>';
    }).join('') + '</tr></thead><tbody>';
    h += line('部位', function (x) { return x.slot + (x.hides ? '<small>穿了不能再穿' + esc(x.hides) + '</small>' : ''); }) + line('品級', function (x) { return String(x.il); }) + line('裝備等級', function (x) { return 'Lv' + x.lv; }) + line('職業', function (x) { return esc(x.cls.label) + (x.limit ? '<small>' + esc(x.limit) + '</small>' : ''); });
    ORDER.forEach(function (p) { if (P[p]) h += line(P[p], function (x) { var o = l.some(function (y) { return y.st[p]; }); return o && (val(x, p) || (x !== b && val(b, p))) ? '<b>' + show(p, val(x, p)) + '</b>' + diff(p, x, b) : ''; }); });
    h += line('特殊效果', function (x) { return x.bonus ? esc(bonusText(x.bonus)) : ''; }) + line('魔晶石', function (x) { return x.holes ? x.holes + ' 孔' + (x.adv ? '<small>可以禁忌鑲嵌</small>' : '') : ''; }, true) + line('染色', function (x) { return x.dye ? x.dye + ' 處' : ''; }) + line('市場板', function (x) { return x.mk ? '買得到' : '不能交易'; }) + line('持有', function (x) { return x.uniq ? '只能有一件' : ''; });
    h += '<tr><th scope="row">取得方式</th>' + l.map(function (x) { var r = srcRows[x.id]; return '<td class="src">' + (r === undefined ? '<span class="sub">讀取中…</span>' : r.length ? r.slice(0, 3).map(function (y) { return '<div>' + esc(y.t + (y.d ? '：' + y.d : '')) + (y.w ? '<small>' + esc(y.w) + '</small>' : '') + '</div>'; }).join('') + (r.length > 3 ? '<small>還有 ' + (r.length - 3) + ' 種</small>' : '') : '<span class="sub">本站資料未收錄</span>') + links(x) + '</td>'; }).join('') + '</tr></tbody></table></div>';
    var sl = {}; l.forEach(function (x) { sl[x.slot] = 1; });
    return h + (Object.keys(sl).length > 1 ? '<p class="note">部位不一樣，差多少只當參考。</p>' : '');
  }
  function filters() {
    $('slots').innerHTML = [''].concat(SLOTS).map(function (s) { return '<button type="button" class="chip" data-slot="' + s + '" aria-pressed="' + (S.s === s) + '">' + (s || '全部') + '</button>'; }).join('');
    var l = stats();
    $('stats').innerHTML = l.map(function (p) { return '<button type="button" class="chip" data-st="' + p + '" aria-pressed="' + (S.st.indexOf(p) >= 0) + '">' + esc(P[p]) + '</button>'; }).join('');
    $('sort').innerHTML = [['', '品級，高的在前'], ['il', '品級，低的在前'], ['lv', '裝備等級，高的在前']].concat(l.map(function (p) { return [String(p), P[p] + '，高的在前']; })).map(function (o) { return '<option value="' + o[0] + '"' + (S.o === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('');
    var jl = $('jobLinks'); jl.setAttribute('data-name', S.j ? window.OfficialTerms.jobName(S.j) : ''); jl.setAttribute('data-lv', S.lv[1]); jl.setAttribute('data-id', S.j);
    mine(); $('job').value = S.j; $('src').value = S.src; $('nq').checked = S.nq;
    [['q', S.q], ['lv0', S.lv[0]], ['lv1', S.lv[1]], ['il0', S.il[0]], ['il1', S.il[1]]].forEach(function (y) { if ($(y[0]) !== document.activeElement) $(y[0]).value = y[1]; });
  }
  /** 別頁記錄的等級：選了職業就能一鍵只看穿得上的；還沒選就給最近用的那個 */
  function mine() {
    var el = $('mine'), all = JOBS.map(function (x) { return x[1]; }).join().split(','), a = S.j || MJ && MJ.last(all), lv = a && MJ ? MJ.level(a) : 0, n = lv && esc(MJ.name(a));
    if (!MJ) return; MJ.style(); el.className = 'mj'; el.hidden = !lv; el.dataset.a = a; if (!lv) return;
    el.innerHTML = !S.j ? '<button type="button">看我的' + n + ' Lv' + lv + ' 穿得上的</button>' : S.lv[1] === String(lv) ? '<span>' + n + ' Lv' + lv + ' 是你記錄的等級</span>'
      : '<span>你記錄的' + n + '是 Lv' + lv + '</span><button type="button">只看穿得上的</button>';
  }
  function tabs() {
    var cmp = S.view === 'cmp'; $('tFind').setAttribute('aria-pressed', !cmp); $('tCmp').setAttribute('aria-pressed', cmp); $('tCmp').textContent = '比較' + (S.c.length ? ' ' + S.c.length + ' 件' : '');
    $('find').hidden = cmp; $('cmp').hidden = !cmp;
  }
  function render(keep) {
    if (!keep) limit = PAGE;
    tabs(); url();
    if (S.view === 'cmp') { $('cmp').innerHTML = table(); fetchSrc(); } else { filters(); list(); }
  }
  function fetchSrc() {
    var need = S.c.filter(function (id) { return srcRows[id] === undefined; }); if (!need.length) return;
    window.ItemSources.getMany(need).then(function (m) { need.forEach(function (id) { srcRows[id] = m.get(id) || []; }); if (S.view === 'cmp') $('cmp').innerHTML = table(); });
  }

  // ── 網址 ───────────────────────────────────────────
  function url() {
    var p = [], r = function (a) { return a[0] !== '' || a[1] !== '' ? a.join('-') : ''; };
    [['j', S.j], ['s', S.s], ['q', S.q], ['lv', r(S.lv)], ['il', r(S.il)], ['st', S.st.join()], ['src', S.src], ['o', S.o], ['nq', S.nq ? '1' : ''], ['c', S.c.join()], ['view', S.view]].forEach(function (y) { if (y[1]) p.push(y[0] + '=' + encodeURIComponent(y[1]).replace(/%2C/g, ',')); });
    var u = location.pathname + (p.length ? '?' + p.join('&') : ''); if (u !== location.pathname + location.search) history.replaceState(null, '', u);
  }
  function read() {
    var p = new URLSearchParams(location.search), g = function (k) { return p.get(k) || ''; }, r = function (k) { var m = /^(\d*)-(\d*)$/.exec(g(k)); return m ? [m[1], m[2]] : ['', '']; };
    S.j = JOBS.some(function (x) { return x[1].split(',').indexOf(g('j')) >= 0; }) ? g('j') : ''; S.s = SLOTS.indexOf(g('s')) >= 0 ? g('s') : ''; S.q = g('q'); S.lv = r('lv'); S.il = r('il');
    S.st = g('st').split(',').map(Number).filter(function (x, i, a) { return ASK.indexOf(x) >= 0 && a.indexOf(x) === i; }); S.src = TYPES && TYPES.indexOf(g('src')) >= 0 ? g('src') : ''; S.o = /^(il|lv)$/.test(g('o')) || ASK.indexOf(+g('o')) >= 0 ? g('o') : ''; S.nq = g('nq') === '1';
    S.c = g('c').split(',').map(Number).filter(function (x, i, a) { return BY[x] && a.indexOf(x) === i; }).slice(0, MAX); S.view = g('view') === 'cmp' ? 'cmp' : '';
  }

  // ── 事件 ───────────────────────────────────────────
  function press(sel) { var b = document.querySelector(sel); if (b) b.focus({ preventScroll: true }); }
  $('tFind').addEventListener('click', function () { S.view = ''; render(true); });
  $('tCmp').addEventListener('click', function () { S.view = 'cmp'; render(true); });
  $('slots').addEventListener('click', function (e) { var b = e.target.closest('[data-slot]'); if (b) { S.s = b.dataset.slot; render(); press('[data-slot="' + S.s + '"]'); } });
  $('stats').addEventListener('click', function (e) { var b = e.target.closest('[data-st]'), i; if (!b) return; i = S.st.indexOf(+b.dataset.st); if (i >= 0) S.st.splice(i, 1); else S.st.push(+b.dataset.st); render(); press('[data-st="' + b.dataset.st + '"]'); });
  $('job').addEventListener('change', function () {
    var was = MJ ? MJ.level(S.j) : 0; S.j = this.value;
    if (MJ) { MJ.use(S.j); if (was && S.lv[1] === String(was)) S.lv[1] = String(MJ.level(S.j) || ''); }        // 上限是照前一個職業的等級帶的，換職業就跟著換
    render();
  });
  $('mine').addEventListener('click', function (e) {
    if (!e.target.closest('button')) return;
    S.j = this.dataset.a; S.lv[1] = String(MJ.level(S.j)); if (+S.lv[0] > +S.lv[1]) S.lv[0] = '';
    MJ.use(S.j); render(); $('job').focus({ preventScroll: true });
  });
  $('src').addEventListener('change', function () { S.src = this.value; render(); });
  $('sort').addEventListener('change', function () { S.o = this.value; render(); });
  $('nq').addEventListener('change', function () { S.nq = this.checked; render(); });
  var wait = 0; function later() { clearTimeout(wait); wait = setTimeout(render, 160); }
  $('q').addEventListener('input', function () { S.q = this.value.trim(); later(); });
  [['lv', 0], ['lv', 1], ['il', 0], ['il', 1]].forEach(function (y) { $(y[0] + y[1]).addEventListener('input', function () { S[y[0]][y[1]] = /^\d+$/.test(this.value) ? this.value : ''; later(); }); });
  $('clear').addEventListener('click', function () { S.j = S.s = S.q = S.src = S.o = ''; S.lv = ['', '']; S.il = ['', '']; S.st = []; S.nq = false; render(); });
  $('more').addEventListener('click', function () { var n = limit; limit += PAGE; list(); var a = $('list').children[n]; if (a) a.querySelector('a').focus({ preventScroll: true }); });
  $('list').addEventListener('click', function (e) {
    var b = e.target.closest('[data-add]'); if (!b) return; var id = +b.dataset.add, i = S.c.indexOf(id);
    if (i >= 0) S.c.splice(i, 1); else if (S.c.length >= MAX) { $('msg').textContent = '最多比 ' + MAX + ' 件，先拿掉一件。'; return; } else S.c.push(id);
    $('msg').textContent = ''; b.closest('li').outerHTML = row(BY[id]); tabs(); url(); press('[data-add="' + id + '"]');
  });
  $('cmp').addEventListener('click', function (e) {
    var d = e.target.closest('[data-del]'), b = e.target.closest('[data-base]'), id;
    // 從別頁帶一件過來時：條件先設成跟它同一格、品級上下 20，不然要從兩萬多件裡面找
    if (e.target.closest('#near')) {
      var x = BY[S.c[0]], jobs = JOBS.map(function (g) { return g[1]; }).join().split(',');
      S.s = x.slot; S.il = [String(Math.max(1, x.il - 20)), String(x.il + 20)]; S.lv = ['', '']; S.q = S.src = S.o = ''; S.st = []; S.view = '';
      if (x.cls.jobs.indexOf(S.j) < 0) S.j = jobs.filter(function (j) { return x.cls.jobs.indexOf(j) >= 0; })[0] || '';
      render(); $('job').focus({ preventScroll: true }); window.scrollTo(0, 0); return;
    }
    if (d) { id = +d.dataset.del; S.c = S.c.filter(function (x) { return x !== id; }); render(true); $('tCmp').focus({ preventScroll: true }); }
    if (b) { id = +b.dataset.base; S.c = [id].concat(S.c.filter(function (x) { return x !== id; })); render(true); press('[data-del="' + id + '"]'); }
  });
  window.addEventListener('popstate', function () { if (ALL.length) { read(); render(); } });

  function get(f) { return fetch('../../data/' + f).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }); }
  Promise.all([get('look-alikes.json'), get('gear-stats.json'), get('item-source-types.json').catch(function () { return null; }), window.CrossLinks && window.CrossLinks.get('item')]).then(function (d) {
    setup(d[0], d[1]);
    $('job').innerHTML = '<option value="">全部</option>' + JOBS.map(function (g) { return '<optgroup label="' + g[0] + '">' + g[1].split(',').map(function (c) { return '<option value="' + c + '">' + esc(window.OfficialTerms.jobName(c)) + '</option>'; }).join('') + '</optgroup>'; }).join('');
    if (d[2]) {
      TYPES = d[2].types; for (var i = 0, id = 0; i < d[2].d.length; i += 2) { id += d[2].d[i]; SRC[id] = d[2].d[i + 1]; }
      var n = TYPES.map(function (t, k) { return ALL.filter(function (x) { return SRC[x.id] & (1 << k); }).length; });
      $('src').innerHTML = '<option value="">不限</option>' + TYPES.map(function (t, k) { return [t, n[k]]; }).filter(function (y) { return y[1]; }).sort(function (a, b) { return b[1] - a[1]; }).map(function (y) { return '<option value="' + esc(y[0]) + '">' + esc(y[0]) + '（' + num(y[1]) + '）</option>'; }).join('');
    } else $('src').closest('label').hidden = true;
    $('load').hidden = true; $('main').hidden = false; read(); render();
  }).catch(function (e) { $('load').textContent = '載入失敗：' + e.message + '。重新整理再試一次。'; });
})();
