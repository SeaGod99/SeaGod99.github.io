// hotbar.js — 快速鍵規劃（/tools/hotbar/）。資料是 data/hotbar.json（scripts/build-hotbar.mjs）；情感動作和坐騎用到才載。
//
// 格子裡存的是「種類字母＋id」：a 技能（一律存基本款的 id，顯示哪一款看等級）、g 共通技能、e 情感動作、m 坐騎。
// 存檔：ffxiv_hotbars＝{v,job,mode,jobs:{PLD:{k:{"1":{"3":"a9"}},x:{…}}}}；k＝鍵盤 10 列×12 格、x＝手把 8 組×16 格。
// 網址：job=職業縮寫、m=x（手把）；#h=<分享內容>：打開先看，按「存成我的」才寫進存檔。
(function () {
  'use strict';
  var LS = 'ffxiv_hotbars', LINES = 15;                                    // 一個巨集 15 行
  var POS = 'LDL LDU LDR LDD LAL LAU LAR LAD RDL RDU RDR RDD RAL RAU RAR RAD'.split(' ');
  var KEYS = '← ↑ → ↓ □ △ ○ ×'.split(' ');
  var MODE = {
    k: { cmd: '/快速鍵', name: '快速鍵', bars: 10, slots: 12 },
    x: { cmd: '/十字快速鍵', name: '十字快速鍵', bars: 8, slots: 16 }
  };
  var GROUPS = [['坦克', 0, 4], ['治療', 4, 8], ['近戰', 8, 14], ['遠程', 14, 17], ['法系', 17, 22], ['製作', 22, 30], ['採集', 30, 33]];

  var D = null, EXTRA = null, extraP = null, JOBS = [];
  var S = { job: '', mode: 'k', lv: 100, bar: 1, slot: 1, move: null, rows: 3, guest: false };
  var mine = {};                                                         // 存檔裡每個職業的排法
  var lay = { k: {}, x: {} };                                            // 畫面上這個職業的
  var past = [], bad = false;

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fold(s) { return window.SGT_fold ? window.SGT_fold(s) : String(s == null ? '' : s).toLowerCase(); }
  function toast(t, k) { if (window.Toast) window.Toast.show(t, k); }
  function jobName(j) { return window.OfficialTerms.jobName(j); }
  function copyOf(o) { return JSON.parse(JSON.stringify(o)); }
  function img(n) { return '<img src="' + CanvasKit.iconUrl(n) + '" alt="" loading="lazy" decoding="async" draggable="false">'; }

  // ── 一格是什麼 ─────────────────────────────────────
  function groupOf(id) { return (D.jobs[S.job] || []).filter(function (g) { return g[0] === id; })[0]; }
  /** 照等級該顯示哪一款；還沒學會就給第一款並標 early */
  function stage(g) {
    var at = null; g.forEach(function (i) { if (D.acts[i][2] <= S.lv) at = i; });
    var a = D.acts[at || g[0]];
    var blue = D.cats[a[3]] === '青魔法';                                  // 青魔法不是照等級學的，不寫等級
    return { name: a[0], icon: a[1], lv: blue ? 0 : a[2], early: !at, word: blue ? '青魔法技能' : '設置' };
  }
  function info(tok) {
    var id = +tok.slice(1), r;
    if (tok[0] === 'a') { var g = groupOf(id); return g ? stage(g) : null; }
    if (tok[0] === 'g') { r = D.general.filter(function (x) { return x[0] === id; })[0]; return r && { name: r[1], icon: r[2], word: '共通技能' }; }
    if (!EXTRA) return { name: '', icon: 0, word: '', wait: true };
    r = EXTRA[tok[0]][id];
    return r && { name: r[0], icon: r[1], word: tok[0] === 'e' ? '情感動作' : '坐騎' };
  }
  function loadExtra() {
    return extraP || (extraP = Promise.all(['emotes', 'mounts'].map(function (n) { return fetch('../../data/' + n + '.json').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }); }).concat(window.PatchGate.loadGamePatch('../../data/_meta.json')))
      .then(function (a) {
        var open = function (x) { return x.name && window.PatchGate.released(x.patch, a[2]); }, map = function (l) {
          var o = {}; l.filter(open).forEach(function (x) { o[x.id] = [x.name, +(/(\d{6})(?:_hr1)?\.png/.exec(x.icon || '') || [])[1] || 0]; }); return o;
        };
        EXTRA = { e: map(a[0].data), m: map(a[1].data) };
      }).catch(function () { extraP = null; toast('情感動作和坐騎沒載到，等一下再試。', 'err'); }));
  }
  function needExtra() { return ['k', 'x'].some(function (m) { return each(m).some(function (c) { return c.tok[0] === 'e' || c.tok[0] === 'm'; }); }); }
  /** 某個模式排好的格子，照列、格的順序 */
  function each(m) {
    var out = [];
    Object.keys(lay[m]).map(Number).sort(function (a, b) { return a - b; }).forEach(function (b) {
      Object.keys(lay[m][b]).map(Number).sort(function (p, q) { return p - q; }).forEach(function (s) { out.push({ bar: b, slot: s, tok: lay[m][b][s] }); });
    });
    return out;
  }
  function get(b, s) { return lay[S.mode][b] && lay[S.mode][b][s]; }
  function set(b, s, tok) {
    var L = lay[S.mode];
    if (tok) (L[b] = L[b] || {})[s] = tok;
    else if (L[b]) { delete L[b][s]; if (!Object.keys(L[b]).length) delete L[b]; }
  }
  /** 收進來的內容：不認得的丟掉（別的職業的技能、已經沒有的 id、超出範圍的格子） */
  function clean(o, job) {
    var out = { k: {}, x: {} }, ok = {};
    (D.jobs[job] || []).forEach(function (g) { g.forEach(function (i) { ok[i] = g[0]; }); });
    ['k', 'x'].forEach(function (m) {
      var L = o && typeof o === 'object' && o[m]; if (!L || typeof L !== 'object') return;
      Object.keys(L).forEach(function (b) {
        if (!(b >= 1 && b <= MODE[m].bars) || !L[b] || typeof L[b] !== 'object') return;
        Object.keys(L[b]).forEach(function (s) {
          var t = String(L[b][s]), id = +t.slice(1);
          if (!(s >= 1 && s <= MODE[m].slots) || !/^[agem]\d+$/.test(t)) return;
          if (t[0] === 'a') { if (!ok[id]) return; t = 'a' + ok[id]; }
          if (t[0] === 'g' && !D.general.some(function (x) { return x[0] === id; })) return;
          (out[m][+b] = out[m][+b] || {})[+s] = t;
        });
      });
    });
    return out;
  }

  // ── 存檔 ───────────────────────────────────────────
  function read() {
    var o = null; bad = false;
    try { var raw = localStorage.getItem(LS); if (raw) { o = JSON.parse(raw); if (!o || typeof o !== 'object' || !o.jobs || typeof o.jobs !== 'object') bad = true; } } catch (e) { bad = true; }
    if (bad) { toast('存過的快速鍵讀不出來。這次排的不會存起來，免得蓋掉原本的。', 'err'); o = null; }
    mine = o ? o.jobs : {};
    return o || {};
  }
  function save() {
    if (S.guest || bad) return;
    if (Object.keys(lay.k).length || Object.keys(lay.x).length) mine[S.job] = copyOf(lay); else delete mine[S.job];
    try { localStorage.setItem(LS, JSON.stringify({ v: 1, job: S.job, mode: S.mode, jobs: mine })); } catch (e) { toast('存不進去，瀏覽器的空間可能滿了。', 'err'); }
  }
  function change(fn) {
    past.push(JSON.stringify(lay)); if (past.length > 50) past.shift();
    fn(); save(); render();
  }

  // ── 分享內容：PLD.k.100.<列><格><種類><id 的 36 進位>_… ─────────────────
  function code() {
    return [S.job, S.mode, S.lv, each(S.mode).map(function (c) { return (c.bar - 1).toString(36) + (c.slot - 1).toString(36) + c.tok[0] + (+c.tok.slice(1)).toString(36); }).join('_')].join('.');
  }
  function decode(t) {
    var p = String(t).split('.'), m = p[1], o = { k: {}, x: {} };
    if (JOBS.indexOf(p[0]) < 0 || !MODE[m]) return null;
    (p[3] || '').split('_').forEach(function (c) {
      var r = /^([0-9a-z])([0-9a-z])([agem])([0-9a-z]+)$/.exec(c); if (!r) return;
      var b = parseInt(r[1], 36) + 1; (o[m][b] = o[m][b] || {})[parseInt(r[2], 36) + 1] = r[3] + parseInt(r[4], 36);
    });
    return { job: p[0], mode: m, lv: Math.min(100, Math.max(1, parseInt(p[2], 10) || 100)), lay: clean(o, p[0]) };
  }

  // ── 畫面：格子 ─────────────────────────────────────
  function where(b, s) { return S.mode === 'k' ? '快速鍵 ' + b + ' 的第 ' + s + ' 格' : '十字快速鍵 ' + b + ' 的 ' + (s <= 8 ? 'L2' : 'R2') + '＋' + KEYS[(s - 1) % 8]; }
  function short(b, s) { return S.mode === 'k' ? b + '-' + s : b + ' ' + (s <= 8 ? 'L2' : 'R2') + KEYS[(s - 1) % 8]; }
  function slotHtml(b, s) {
    var tok = get(b, s), x = tok && info(tok), on = S.bar === b && S.slot === s, n = S.mode === 'k' ? s : KEYS[(s - 1) % 8];
    return '<button type="button" class="sl' + (on ? ' on' : '') + (x && x.early ? ' early' : '') + '" data-b="' + b + '" data-s="' + s + '"' + (tok ? ' draggable="true"' : '') + ' aria-pressed="' + on + '" aria-label="' + where(b, s) + '：' + (x ? esc(x.name) + (x.early ? '（還沒學會）' : '') : '空的') + '"' + (x && x.name ? ' title="' + esc(x.name) + '"' : '') + '>' +
      (x ? x.icon ? img(x.icon) : '<span class="tx">' + esc(x.name || '…') + '</span>' : '') + '<span class="no">' + n + '</span></button>';
  }
  function shown() {
    var top = Math.max.apply(null, [0].concat(Object.keys(lay[S.mode]).map(Number)));
    return Math.min(MODE[S.mode].bars, Math.max(S.mode === 'k' ? S.rows : Math.min(S.rows, 2), top, S.bar));
  }
  function range(a, b) { var r = []; for (; a <= b; a++) r.push(a); return r; }
  function barsHtml() {
    return range(1, shown()).map(function (b) {
      var cell = function (s) { return slotHtml(b, s); };
      return '<div class="hb"><div class="hbh"><h2>' + MODE[S.mode].name + ' ' + b + '</h2>' + (lay[S.mode][b] ? '<button type="button" data-clear="' + b + '">清空這一' + (S.mode === 'k' ? '列' : '組') + '</button>' : '') + '</div>' +
        (S.mode === 'k' ? '<div class="row12">' + range(1, 12).map(cell).join('') + '</div>'
          : '<div class="xb">' + ['L2', 'R2'].map(function (n, i) { return '<div class="side"><b>按住 ' + n + '</b><div class="dia">' + range(i * 8 + 1, i * 8 + 4).map(cell).join('') + '</div><div class="dia">' + range(i * 8 + 5, i * 8 + 8).map(cell).join('') + '</div></div>'; }).join('') + '</div>') + '</div>';
    }).join('');
  }
  function tipHtml() {
    var tok = get(S.bar, S.slot), x = tok && info(tok);
    if (S.move) return '<span>要把<b>' + esc(info(get(S.move[0], S.move[1])).name) + '</b>換到哪一格？點那一格</span><button type="button" class="btn" data-do="cancel">不換了</button>';
    if (x) return '<span>' + where(S.bar, S.slot) + '：<b>' + esc(x.name) + '</b>' + (x.early ? '，Lv' + x.lv + ' 才學會' : '') + '</span><button type="button" class="btn" data-do="move">換位置</button><button type="button" class="btn" data-do="drop">拿掉</button>';
    return '<span>點下面的技能，放到<b>' + where(S.bar, S.slot) + '</b></span>';
  }

  // ── 畫面：技能 ─────────────────────────────────────
  function palHtml() {
    var q = fold($('q').value.trim()), only = $('left').checked, at = {};
    each(S.mode).forEach(function (c) { (at[c.tok] = at[c.tok] || []).push(short(c.bar, c.slot)); });
    var hit = function (names) { return !q || names.some(function (n) { return fold(n).indexOf(q) >= 0; }); };
    var item = function (tok, x) {
      var u = at[tok]; if (only && u) return '';
      return '<li><button type="button" class="ac' + (u ? ' used' : '') + '" data-tok="' + tok + '" draggable="true">' + (x.icon ? img(x.icon) : '') + '<span>' + esc(x.name) + '<small>' + (u ? '已放 ' + u.join('、') : x.lv ? 'Lv' + x.lv : '') + '</small></span></button></li>';
    };
    var html = '', later = 0, n = 0, sect = function (t, items) { items = items.filter(Boolean); n += items.length; if (items.length) html += '<h3>' + esc(t) + '</h3><ul>' + items.join('') + '</ul>'; };
    D.cats.forEach(function (c, ci) {
      sect(c, D.jobs[S.job].filter(function (g) { return D.acts[g[0]][3] === ci; }).map(function (g) {
        var x = stage(g); if (x.early) { later++; return ''; }
        return hit(g.map(function (i) { return D.acts[i][0]; })) ? item('a' + g[0], x) : '';
      }));
    });
    sect('共通技能', D.general.filter(function (g) { return hit([g[1]]); }).map(function (g) { return item('g' + g[0], { name: g[1], icon: g[2] }); }));
    if (q && EXTRA) [['e', '情感動作'], ['m', '坐騎']].forEach(function (t) {
      var l = Object.keys(EXTRA[t[0]]).filter(function (i) { return hit([EXTRA[t[0]][i][0]]); });
      sect(t[1], l.slice(0, 40).map(function (i) { return item(t[0] + i, { name: EXTRA[t[0]][i][0], icon: EXTRA[t[0]][i][1] }); }));
      if (l.length > 40) html += '<p class="more">' + t[1] + '還有 ' + (l.length - 40) + ' 個，多打幾個字</p>';
    });
    if (!n) html = '<p class="empty">' + (q ? '沒有名稱含「' + esc($('q').value.trim()) + '」的技能' : '全部都放好了') + '</p>';
    if (!q && later) html += '<p class="more">還有 ' + later + ' 個技能超過 Lv' + S.lv + '，先不列</p>';
    if (!q) html += '<p class="more">情感動作和坐騎用上面的搜尋找</p>';
    return html;
  }

  // ── 巨集 ───────────────────────────────────────────
  function lines() {
    var M = MODE[S.mode], out = [], skip = [], seen = {};
    each(S.mode).forEach(function (c) {
      var x = info(c.tok); if (!x || x.wait) return;
      if (x.early) { skip.push(x.name + '（Lv' + x.lv + '）'); return; }
      if ($('wipe').checked && !seen[c.bar]) { seen[c.bar] = 1; out.push(M.cmd + ' 清除 ' + c.bar + ' 全部'); }
      out.push([M.cmd, x.word, /\s/.test(x.name) ? '"' + x.name + '"' : x.name, c.bar, S.mode === 'k' ? c.slot : POS[c.slot - 1]].join(' '));
    });
    return { out: out, skip: skip };
  }
  function macros() { var l = lines().out, r = []; for (var i = 0; i < l.length; i += LINES) r.push(l.slice(i, i + LINES)); return r; }
  function macroHtml() {
    var m = macros();
    if (!m.length) return '<p class="empty">排了技能之後，這裡會有巨集。</p>';
    return m.map(function (l, i) { return '<div><div class="mh"><span>巨集 ' + (i + 1) + ' <small>' + l.length + ' 行</small></span><button type="button" class="btn pri" data-mac="' + i + '">複製</button></div><pre>' + esc(l.join('\n')) + '</pre></div>'; }).join('');
  }

  // ── 整頁 ───────────────────────────────────────────
  function render() {
    var f = document.activeElement, key = f && f.dataset && (f.dataset.s ? '.sl[data-b="' + f.dataset.b + '"][data-s="' + f.dataset.s + '"]' : f.dataset.tok ? '.ac[data-tok="' + f.dataset.tok + '"]' : '');
    $('job').value = S.job; if (f !== $('lv')) $('lv').value = S.lv;
    $('lv').max = S.job === 'BLU' ? 80 : 100;
    $('mK').setAttribute('aria-pressed', S.mode === 'k'); $('mX').setAttribute('aria-pressed', S.mode === 'x');
    $('guest').hidden = !S.guest;
    MyJobs.note($('lvNote'), S.job, S.lv, function (lv) { S.lv = lv; render(); });
    $('bars').innerHTML = barsHtml(); $('tip').innerHTML = tipHtml(); $('pal').innerHTML = palHtml();
    $('addBar').hidden = shown() >= MODE[S.mode].bars; $('addBar').textContent = S.mode === 'k' ? '再加一列' : '再加一組'; $('undo').disabled = !past.length;
    var w = lines(); $('warn').textContent = w.skip.length ? '這幾個還沒學會，巨集裡沒有放：' + w.skip.join('、') : '';
    $('macros').innerHTML = macroHtml();
    $('link').disabled = $('png').disabled = !each(S.mode).length;
    var jl = $('jobLinks'); jl.setAttribute('data-name', jobName(S.job)); jl.setAttribute('data-lv', S.lv); jl.setAttribute('data-id', S.job);
    if (key) { var e = document.querySelector(key); if (e) e.focus({ preventScroll: true }); }
    var p = new URLSearchParams(); p.set('job', S.job); if (S.mode === 'x') p.set('m', 'x');
    history.replaceState(null, '', '?' + p + (S.guest ? location.hash : ''));
  }
  /** 換職業：換成那個職業存過的排法和記錄的等級 */
  function pick(job, lv) {
    S.job = job; S.lv = Math.min(lv || MyJobs.level(job) || 100, job === 'BLU' ? 80 : 100); S.bar = S.slot = 1; S.move = null; S.rows = 3; past = [];
    lay = clean(mine[job], job); toEmpty();
    if (needExtra()) loadExtra().then(render);
  }
  /** 選到下一個空格（先找後面的，再從頭找）；都滿了就留在原地 */
  function toEmpty() {
    var M = MODE[S.mode], n = M.slots, from = (S.bar - 1) * n + S.slot - 1, all = shown() * n;
    for (var i = 0; i < all; i++) { var k = (from + i) % all, b = Math.floor(k / n) + 1, s = k % n + 1; if (!get(b, s)) { S.bar = b; S.slot = s; return true; } }
    return false;
  }
  function place(tok, b, s) { change(function () { set(b, s, tok); S.bar = b; S.slot = s; S.move = null; toEmpty(); }); }
  function swap(a, b) { change(function () { var x = get(a[0], a[1]), y = get(b[0], b[1]); set(a[0], a[1], y); set(b[0], b[1], x); S.bar = b[0]; S.slot = b[1]; S.move = null; }); }

  $('bars').addEventListener('click', function (e) {
    var c = e.target.closest('[data-clear]');
    if (c) { change(function () { delete lay[S.mode][c.dataset.clear]; S.bar = +c.dataset.clear; S.slot = 1; S.move = null; }); toast('清空了，按「復原」可以拿回來'); return; }
    var x = e.target.closest('.sl'); if (!x) return;
    var to = [+x.dataset.b, +x.dataset.s];
    if (S.move) { if (S.move[0] === to[0] && S.move[1] === to[1]) { S.move = null; render(); } else swap(S.move, to); return; }
    S.bar = to[0]; S.slot = to[1]; render();
  });
  $('bars').addEventListener('keydown', function (e) {
    var x = e.target.closest('.sl'); if (!x) return;
    var b = +x.dataset.b, s = +x.dataset.s, n = MODE[S.mode].slots;
    if ((e.key === 'Delete' || e.key === 'Backspace') && get(b, s)) { e.preventDefault(); change(function () { set(b, s, null); S.bar = b; S.slot = s; }); return; }
    var d = { ArrowRight: 1, ArrowLeft: -1 }[e.key], v = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!d && !v) return;
    if (d) { s += d; if (s < 1) { s = n; b--; } if (s > n) { s = 1; b++; } } else b += v;
    var t = document.querySelector('.sl[data-b="' + b + '"][data-s="' + s + '"]'); if (t) { e.preventDefault(); t.focus(); }
  });
  $('tip').addEventListener('click', function (e) {
    var b = e.target.closest('[data-do]'); if (!b) return;
    if (b.dataset.do === 'drop') change(function () { set(S.bar, S.slot, null); });
    else { S.move = b.dataset.do === 'move' ? [S.bar, S.slot] : null; render(); }
  });
  $('pal').addEventListener('click', function (e) { var b = e.target.closest('.ac'); if (b) place(b.dataset.tok, S.bar, S.slot); });

  // 滑鼠拖曳：技能→格子、格子→格子
  var drag = null;
  document.addEventListener('dragstart', function (e) {
    var a = e.target.closest && e.target.closest('.ac'), s = e.target.closest && e.target.closest('.sl');
    drag = a ? { tok: a.dataset.tok } : s && get(+s.dataset.b, +s.dataset.s) ? { from: [+s.dataset.b, +s.dataset.s] } : null;
    if (drag) { e.dataTransfer.setData('text/plain', ''); e.dataTransfer.effectAllowed = 'move'; }
  });
  function over(el) { document.querySelectorAll('.sl.over').forEach(function (x) { x.classList.remove('over'); }); if (el) el.classList.add('over'); }
  $('bars').addEventListener('dragover', function (e) { var s = e.target.closest('.sl'); if (drag && s) { e.preventDefault(); over(s); } });
  $('bars').addEventListener('drop', function (e) {
    var s = e.target.closest('.sl'); over(null); if (!drag || !s) return; e.preventDefault();
    var to = [+s.dataset.b, +s.dataset.s], d = drag; drag = null;
    if (d.tok) place(d.tok, to[0], to[1]); else if (d.from[0] !== to[0] || d.from[1] !== to[1]) swap(d.from, to);
  });
  document.addEventListener('dragend', function () { drag = null; over(null); });

  $('addBar').addEventListener('click', function () { S.rows = shown() + 1; S.bar = S.rows; S.slot = 1; render(); });
  $('undo').addEventListener('click', function () { if (!past.length) return; lay = JSON.parse(past.pop()); S.move = null; save(); render(); });
  $('fill').addEventListener('click', function () {
    var used = {}; each(S.mode).forEach(function (c) { used[c.tok] = 1; });
    var todo = D.jobs[S.job].filter(function (g) { return !stage(g).early && !used['a' + g[0]]; }), n = 0;
    if (!todo.length) { toast('這個職業的技能都放好了'); return; }
    change(function () {
      S.bar = S.slot = 1; S.move = null;
      todo.some(function (g) {
        if (!toEmpty()) { if (shown() >= MODE[S.mode].bars) return true; S.rows = shown() + 1; S.bar = S.rows; S.slot = 1; }
        set(S.bar, S.slot, 'a' + g[0]); n++;
      });
      toEmpty();
    });
    toast('排進去 ' + n + ' 個' + (n < todo.length ? '，格子滿了，還有 ' + (todo.length - n) + ' 個放不下' : ''));
  });
  $('job').addEventListener('change', function () { S.guest = false; if (location.hash) history.replaceState(null, '', location.pathname); MyJobs.use($('job').value); pick($('job').value); save(); render(); });
  $('lv').addEventListener('input', function () { var v = Math.floor(+$('lv').value); if (v >= 1) { S.lv = Math.min(v, S.job === 'BLU' ? 80 : 100); render(); } });
  $('lv').addEventListener('change', function () { $('lv').value = S.lv; });
  [['mK', 'k'], ['mX', 'x']].forEach(function (p) { $(p[0]).addEventListener('click', function () { S.mode = p[1]; S.bar = S.slot = 1; S.move = null; S.rows = 3; toEmpty(); save(); render(); }); });
  $('q').addEventListener('input', function () { render(); if ($('q').value.trim() && !EXTRA) loadExtra().then(render); });
  $('left').addEventListener('change', render);
  $('wipe').addEventListener('change', render);
  $('macros').addEventListener('click', function (e) {
    var b = e.target.closest('[data-mac]'); if (!b) return;
    SGT_copy(macros()[+b.dataset.mac].join('\n')).then(function (ok) { b.textContent = ok ? '✓ 複製了' : '複製不到'; setTimeout(function () { b.textContent = '複製'; }, 1600); });
  });
  $('link').addEventListener('click', function () {
    SGT_copy(location.origin + location.pathname + '#h=' + code()).then(function (ok) { toast(ok ? '連結複製好了。對方打開會先看到，不會動到自己存的' : '複製不到，瀏覽器擋掉了', ok ? 'ok' : 'err'); });
  });
  $('keep').addEventListener('click', function () {
    var had = clean(mine[S.job], S.job), go = function () { S.guest = false; past = []; save(); if (!bad) toast('存好了', 'ok'); render(); };
    if (!Object.keys(had.k).length && !Object.keys(had.x).length) { go(); return; }
    // 另一種操作方式（分享來的只有一種）留著原本的
    Toast.confirm('你存過' + jobName(S.job) + '的' + MODE[S.mode].name + '排法，要換成這份嗎？').then(function (ok) { if (!ok) return; var o = S.mode === 'k' ? 'x' : 'k'; lay[o] = had[o]; go(); });
  });
  $('back').addEventListener('click', function () { S.guest = false; pick(S.job); render(); });

  // ── 圖片 ───────────────────────────────────────────
  $('png').addEventListener('click', function () {
    var b = $('png'), W = 1200, P = 40, K = CanvasKit, bars = Object.keys(lay[S.mode]).map(Number).sort(function (x, y) { return x - y; });
    var kb = S.mode === 'k', cell = kb ? 82 : 78, gap = kb ? 12 : 6, rowH = kb ? 150 : 336, H = 130 + bars.length * rowH + 50;
    b.disabled = true; b.textContent = '畫圖中…';
    var cells = each(S.mode), miss = 0;
    Promise.all(cells.map(function (c) { var x = info(c.tok); return K.icon(x && x.icon, true).then(function (i) { return i || K.icon(x && x.icon); }).then(function (i) { if (!i) miss++; return i; }); })).then(function (icons) {
      var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      var g = cv.getContext('2d'), text = K.color('--text', '#e8eaf0'), dim = K.color('--text-muted', '#78829a');
      g.fillStyle = K.color('--bg-base', '#0a0c10'); g.fillRect(0, 0, W, H);
      g.fillStyle = K.color('--gold-light', '#e2c98a'); g.font = '700 38px ' + K.FONT; g.fillText(jobName(S.job) + ' Lv' + S.lv, P, 72);
      var xy = function (row, s) {
        if (kb) return [P + (s - 1) * (cell + gap), 130 + row * rowH + 26];
        var d = Math.floor((s - 1) / 4), k = (s - 1) % 4, o = [[0, 1], [1, 0], [2, 1], [1, 2]][k];
        return [P + d * (cell * 3 + gap * 2 + 28) + (d > 1 ? 60 : 0) + o[0] * (cell + gap), 130 + row * rowH + 40 + o[1] * (cell + gap)];
      };
      bars.forEach(function (bar, row) {
        g.fillStyle = dim; g.font = '600 20px ' + K.FONT; g.textAlign = 'left'; g.fillText(MODE[S.mode].name + ' ' + bar, P, 130 + row * rowH + 14);
        range(1, MODE[S.mode].slots).forEach(function (s) {
          var p = xy(row, s), i = cells.findIndex(function (c) { return c.bar === bar && c.slot === s; }), x = i >= 0 && info(cells[i].tok);
          K.box(g, p[0], p[1], cell, cell, 10); g.fillStyle = K.color('--bg-card', '#14181f'); g.fill(); g.strokeStyle = 'rgba(128,128,128,0.45)'; g.lineWidth = 1; g.stroke();
          if (i >= 0 && icons[i]) g.drawImage(icons[i], p[0], p[1], cell, cell);
          g.textAlign = 'center';
          if (kb) { g.fillStyle = x ? text : dim; g.font = '500 15px ' + K.FONT; g.fillText(x ? K.fit(g, x.name, cell + gap - 2) : String(s), p[0] + cell / 2, p[1] + cell + 20); }
          else if (!x) { g.fillStyle = dim; g.font = '500 20px ' + K.FONT; g.fillText(KEYS[(s - 1) % 8], p[0] + cell / 2, p[1] + cell / 2 + 7); }
        });
        if (!kb) { g.fillStyle = dim; g.font = '600 18px ' + K.FONT; g.textAlign = 'right'; g.fillText('左半邊按住 L2，右半邊按住 R2', W - P, 130 + row * rowH + 14); }
      });
      g.textAlign = 'left'; g.fillStyle = dim; g.font = '400 17px ' + K.FONT; g.fillText('水神的工具箱 · 快速鍵規劃　FINAL FANTASY XIV © SQUARE ENIX', P, H - 24);
      return K.save(cv, '快速鍵-' + jobName(S.job));
    }).then(function (ok) { toast(ok ? miss ? '存好了，有 ' + miss + ' 個圖示沒載到，再存一次通常就有' : '圖片存好了' : '圖片做不出來，重新整理再試一次', ok ? 'ok' : 'err'); })
      .finally(function () { b.disabled = false; b.textContent = '存成圖片'; });
  });

  // ── 進站 ───────────────────────────────────────────
  function boot() {
    var q = new URLSearchParams(location.search), h = /^#h=(.+)$/.exec(location.hash), o = read(), g = h && decode(decodeURIComponent(h[1]));
    if (h && !g) toast('這個分享連結讀不出來，可能沒有複製完整。', 'err');
    S.guest = !!g;
    if (g) { S.mode = g.mode; pick(g.job, g.lv); lay = g.lay; S.bar = S.slot = 1; toEmpty(); if (needExtra()) loadExtra().then(render); }
    else {
      var j = (q.get('job') || '').toUpperCase(); if (JOBS.indexOf(j) < 0) j = '';
      S.mode = q.get('m') === 'x' ? 'x' : q.get('job') || o.mode !== 'x' ? 'k' : 'x';
      pick(j || (JOBS.indexOf(o.job) >= 0 ? o.job : '') || MyJobs.last(JOBS) || 'PLD');
    }
    render();
  }
  fetch('../../data/hotbar.json').then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (d) {
    D = d; JOBS = Object.keys(d.jobs);
    $('job').innerHTML = GROUPS.map(function (g) { return '<optgroup label="' + g[0] + '">' + JOBS.slice(g[1], g[2]).map(function (j) { return '<option value="' + j + '">' + esc(jobName(j)) + '</option>'; }).join('') + '</optgroup>'; }).join('');
    boot();
    window.addEventListener('hashchange', function () { if (/^#h=/.test(location.hash)) boot(); });
    window.addEventListener('storage', function (e) { if (S.guest || (e.key && e.key !== LS)) return; read(); lay = clean(mine[S.job], S.job); render(); });
  }).catch(function (e) { $('pal').innerHTML = '<p class="empty">載入失敗：' + esc(e.message) + '。重新整理再試一次。</p>'; });

  var keys = [{ keys: 's', label: '搜尋技能', run: function () { $('q').focus(); $('q').select(); } }];
  if (window.SGT_SHORTCUTS) window.SGT_SHORTCUTS.register(keys);
  else (window.SGT_SHORTCUTS_PENDING = window.SGT_SHORTCUTS_PENDING || []).push(keys);
})();
