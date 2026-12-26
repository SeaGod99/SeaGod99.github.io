// tome-plan.js — 神典石兌換計畫（/tools/tome-plan/）。資料 data/tome-plan.json（scripts/build-tome-plan.mjs）。
//
// 存檔 ffxiv_tome_plan：{ v:1, have:{道具id:數量}, got:{w:這週開始的時刻, n:這週已經拿的}, want:[["店id-第一件道具id", 個數]…], rl:[隨機任務id…], j:職業 }
// 要換的東西照 want 的順序一件一件換；每種神典石各算各的。每週重置的時刻和 tools/now/reset-clock.js 同一個（回歸會核對）。
// 網址：t=神典石（1～3）、j=職業、q=搜尋。
(function () {
  'use strict';
  var LS = 'ffxiv_tome_plan', WEEK = 7 * 86400000, ANCHOR = Date.UTC(2026, 5, 30, 8, 0, 0);
  var JOBS = [['坦克', 'PLD,WAR,DRK,GNB'], ['治療', 'WHM,SCH,AST,SGE'], ['近戰', 'MNK,DRG,NIN,SAM,RPR,VPR'], ['遠程', 'BRD,MCH,DNC'], ['法系', 'BLM,SMN,RDM,PCT,BLU']];
  var DB = null, KEY = {}, GROUP = [], S = { t: 2, j: '', q: '' }, P = null, broken = false, opened = {};

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function fold(s) { return window.SGT_fold ? window.SGT_fold(s) : String(s == null ? '' : s).toLowerCase(); }
  function num(n) { return Number(n).toLocaleString('en-US'); }
  function img(n, s) { var t = ('000000' + n).slice(-6); return '<img src="https://xivapi.com/i/' + t.slice(0, 3) + '000/' + t + '.png" alt="" width="' + s + '" height="' + s + '" loading="lazy">'; }
  function warn(t) { if (window.Toast) window.Toast.show(t); }
  function weekStart(now) { return ANCHOR + Math.floor((now - ANCHOR) / WEEK) * WEEK; }
  /** 台北時間的「12/30（二）」 */
  function day(ms) { var d = new Date(ms + 8 * 3600000); return (d.getUTCMonth() + 1) + '/' + d.getUTCDate() + '（' + '日一二三四五六'[d.getUTCDay()] + '）'; }
  function short(t) { return DB.tomes[t][1].replace('亞拉戈', '').replace('神典石', ''); }

  // ── 計算 ───────────────────────────────────────────
  /** 照順序換：buys＝[價錢…]。有每週上限的回每一件在第幾週換得到（0＝這週），沒有上限的只回還差多少 */
  function plan(buys, have, week, got, max) {
    var total = buys.reduce(function (s, c) { return s + c; }, 0), at = [], bal = have, i = 0, w = 0, left;
    if (!week) return { total: total, lack: Math.max(0, total - have), at: buys.map(function (c) { return (bal -= c) >= 0 ? 0 : null; }), weeks: 0 };
    left = Math.max(0, week - got);
    function buy() { while (i < buys.length && bal >= buys[i]) { bal -= buys[i++]; at.push(w); } }
    for (; w < 520; w++, left = week) {
      buy();
      while (i < buys.length && left > 0 && bal < max) { var add = Math.min(left, max - bal, Math.max(1, buys[i] - bal)); bal += add; left -= add; buy(); }
      if (i >= buys.length) break;
      // 這週剩下的額度也先拿起來放著，但不超過持有上限
      var more = Math.min(left, max - bal); bal += more; buy(); if (i >= buys.length) break;
    }
    return { total: total, lack: Math.max(0, total - have), at: at, weeks: at.length ? at[at.length - 1] : 0 };
  }

  // ── 存檔 ───────────────────────────────────────────
  function blank() { return { v: 1, have: {}, got: { w: 0, n: 0 }, want: [], rl: [], j: '' }; }
  function int(v, a, b) { v = Math.floor(+v); return v >= a ? Math.min(v, b) : a; }
  function load() {
    broken = false; P = blank(); var raw = localStorage.getItem(LS); if (!raw) return;
    try {
      var d = JSON.parse(raw); if (!d || typeof d !== 'object' || Array.isArray(d)) throw 0;
      DB.tomes.forEach(function (t) { P.have[t[0]] = int((d.have || {})[t[0]], 0, t[4]); });
      if (d.got && d.got.w === weekStart(Date.now())) P.got = { w: d.got.w, n: int(d.got.n, 0, 9999) };   // 過了每週重置就從 0 算
      (Array.isArray(d.want) ? d.want : []).forEach(function (x) { if (Array.isArray(x) && typeof x[0] === 'string') P.want.push([x[0], int(x[1], 1, 99)]); });
      P.rl = (Array.isArray(d.rl) ? d.rl : []).map(Number); P.j = typeof d.j === 'string' ? d.j : '';
    } catch (e) { broken = true; P = blank(); }
  }
  /** 重讀 → 改 → 存；存檔壞掉就不覆蓋 */
  function change(f) {
    load(); if (broken) { warn('存檔讀不出來，沒有更動。請先到首頁匯出備份再清除「' + LS + '」。'); render(); return; }
    f(P); try { localStorage.setItem(LS, JSON.stringify(P)); } catch (e) { warn('瀏覽器存不進去，這次的計畫不會留下來。'); }
    render();
  }

  // ── 左邊：挑東西 ───────────────────────────────────
  function gear(g) { return DB.item[g[3][0][0]][4] >= 0; }
  function fits(g) { if (!S.j) return true; return g[3].some(function (x) { var k = DB.item[x[0]][4]; return k < 0 || DB.classes[k][1].split(',').indexOf(S.j) >= 0; }); }
  function has(key) { return P.want.some(function (x) { return x[0] === key; }); }
  function names(g) { return g[3].map(function (x) { return DB.item[x[0]][0] + (x[1] > 1 ? ' ×' + x[1] : ''); }).join(' ＋ '); }
  function extra(g) { return (g[4] || []).map(function (x) { return DB.item[x[0]][0] + ' ×' + x[1]; }).join('、'); }
  function good(g) {
    var x = DB.item[g[3][0][0]], on = has(g.key), more = extra(g), q = g[5];
    return '<li>' + img(x[1], 36) + '<div class="nm"><a href="../market/?item=' + g[3][0][0] + '">' + esc(names(g)) + '</a><div class="sub">' + (x[4] >= 0 ? '品級 ' + x[2] + '・Lv' + x[3] + '・' + esc(DB.classes[x[4]][0]) : esc(x[5])) + '</div>' +
      (more ? '<div class="sub">另外要 ' + esc(more) + '</div>' : '') + (q ? '<div class="sub">要先完成 <a href="../quest-finder/?id=' + q + '">' + esc(DB.quests[q]) + '</a></div>' : '') +
      '<div class="xl xl-s" data-xl="item" data-id="' + g[3][0][0] + '" data-here="tome1 tome2 tome3" data-name="' + esc(x[0]) + '"></div></div><b class="pr">' + num(g[2]) + '</b>' +
      '<button type="button" class="chip" data-add="' + g.key + '" aria-pressed="' + on + '" aria-label="' + (on ? '從計畫拿掉 ' : '加進計畫 ') + esc(names(g)) + '">' + (on ? '✓ 計畫中' : '加入') + '</button></li>';
  }
  function shopTitle(s) { return (s[1] || '沒有店名的店').replace(/^亞拉戈..神典石（(.*)）$/, '$1'); }
  function pick() {
    $('tomes').innerHTML = DB.tomes.map(function (t, i) { return '<button type="button" class="chip" data-t="' + i + '" aria-pressed="' + (S.t === i) + '">' + img(t[2], 22) + esc(short(i)) + '</button>'; }).reverse().join('');
    var t = DB.tomes[S.t]; $('info').textContent = t[1] + '：' + (t[3] ? '每週最多拿 ' + t[3] : '沒有每週上限') + '，身上最多放 ' + num(t[4]) + '。';
    var jl = $('jobLinks'); jl.setAttribute('data-name', S.j ? window.OfficialTerms.jobName(S.j) : ''); jl.setAttribute('data-id', S.j);
    $('job').value = S.j; if ($('q') !== document.activeElement) $('q').value = S.q;
    var w = fold(S.q).split(/\s+/).filter(Boolean), n = 0, blocks = [];
    GROUP[S.t].forEach(function (b) { var l = b.l.filter(function (g) { return fits(g) && w.every(function (y) { return g.fold.indexOf(y) >= 0; }); }); if (l.length) { n += l.length; blocks.push([b, l]); } });
    var kinds = ['直接換', '拿裝備去強化', '素材與其他'], all = n <= 45;
    $('goods').innerHTML = kinds.map(function (k, i) {
      var bs = blocks.filter(function (x) { return x[0].kind === i; }); if (!bs.length) return '';
      return '<h2>' + k + '</h2>' + bs.map(function (x) {
        var b = x[0], s = b.shop, open = opened[s[0]] === undefined ? all || (S.t && !i) : opened[s[0]], who = s[2][0];
        return '<details data-s="' + s[0] + '"' + (open ? ' open' : '') + '><summary>' + esc(shopTitle(s)) + ' <span>' + x[1].length + ' 種</span></summary>' + (open ? '<p class="sub">' + esc(who[0]) + '：<a href="../places/?m=' + who[1] + '&p=' + who[3] + ',' + who[4] + '">' + esc(who[2]) + '（' + who[3] + ', ' + who[4] + '）</a>' + (s[2].length > 1 ? '，別的地方也有' : '') + '</p><ul>' + x[1].map(good).join('') + '</ul>' : '') + '</details>';
      }).join('');
    }).join('') || '<p class="empty">沒有符合的東西。換一種神典石，或把職業改回全部。</p>';
  }

  // ── 右邊：計畫 ─────────────────────────────────────
  function weekText(w) { return w === null ? '還不夠' : w ? '第 ' + (w + 1) + ' 週' : '這週'; }
  function perDay(t) { return DB.roulettes.filter(function (r) { return P.rl.indexOf(r[0]) >= 0; }).reduce(function (s, r) { return s + r[4][t][0]; }, 0); }
  function planHtml() {
    var gone = 0, by = DB.tomes.map(function () { return []; });
    P.want.forEach(function (x, i) { var g = KEY[x[0]]; if (g) by[g[1]].push([g, x[1], i]); else gone++; });
    var h = broken ? '<p class="bad" role="alert">存檔讀不出來，這裡先當成空的，也不會蓋掉它。</p>' : '', used = [2, 1, 0].filter(function (t) { return by[t].length; }), now = Date.now(), ws = weekStart(now);
    if (!used.length) h += '<p class="empty">挑想換的東西，按「加入」，這裡會算要幾週。</p>';
    var more = {};
    used.forEach(function (t) {
      var T = DB.tomes[t], buys = [], first = []; by[t].forEach(function (y) { first.push(buys.length); for (var k = 0; k < y[1]; k++) buys.push(y[0][2]); (y[0][4] || []).forEach(function (e) { more[e[0]] = (more[e[0]] || 0) + e[1] * y[1]; }); });
      var got = T[3] ? Math.min(P.got.n, T[3]) : 0, r = plan(buys, P.have[T[0]] || 0, T[3], got, T[4]), d = perDay(t), say;
      if (!r.lack) say = '身上的就夠了。';
      else if (T[3]) say = '還差 ' + num(r.lack) + '，' + (r.weeks ? '每週都拿滿的話，' + day(ws + r.weeks * WEEK) + '開始的那週換完' : '這週就能換完') + '。';
      else say = '還差 ' + num(r.lack) + (d ? '，打你勾的隨機任務約 ' + Math.ceil(r.lack / d) + ' 天' : '') + '。';
      h += '<section class="tm" data-tome="' + t + '"><h3>' + img(T[2], 24) + esc(short(t)) + ' <span>共 ' + num(r.total) + '</span></h3><p class="say">' + say + '</p>' +
        '<div class="hv"><label>身上有<input class="in" inputmode="numeric" data-have="' + T[0] + '" value="' + (P.have[T[0]] || 0) + '"></label>' + (T[3] ? '<label>這週已拿<input class="in" inputmode="numeric" data-got value="' + got + '"><span class="sub">／' + T[3] + '</span></label>' : '') + '</div>' +
        '<ol>' + by[t].map(function (y, i) {
          var g = y[0], a = r.at[first[i]], b = r.at[first[i] + y[1] - 1], n = esc(names(g));
          return '<li>' + '<div class="wt"><span>' + n + (gear(g) && y[1] === 1 ? '' : ' <span class="sub">×' + y[1] + '</span>') + '</span><span class="wk' + (b === 0 ? ' ok' : '') + '">' + (a === b || a === null ? weekText(b) : weekText(a) + '～' + (b === null ? '還不夠' : weekText(b))) + '</span></div>' +
            '<div class="ac"><span class="sub">' + num(g[2] * y[1]) + '</span>' + '<button type="button" class="sq" data-up="' + g.key + '"' + (i ? '' : ' disabled') + ' aria-label="' + n + ' 先換">↑</button><button type="button" class="sq" data-down="' + g.key + '"' + (i < by[t].length - 1 ? '' : ' disabled') + ' aria-label="' + n + ' 晚點換">↓</button>' +
            '<button type="button" class="sq" data-less="' + g.key + '" aria-label="' + n + (y[1] > 1 ? ' 少一個' : ' 拿掉') + '">' + (y[1] > 1 ? '−' : '✕') + '</button><button type="button" class="sq" data-plus="' + g.key + '" aria-label="' + n + ' 多一個">＋</button></div></li>';
        }).join('') + '</ol></section>';
    });
    var ex = Object.keys(more); if (ex.length) h += '<section><h3>另外要準備</h3><ul class="pl">' + ex.map(function (id) { return '<li><a href="../market/?item=' + id + '">' + esc(DB.item[id][0]) + '</a> ×' + more[id] + '</li>'; }).join('') + '</ul></section>';
    if (gone) h += '<p class="sub">有 ' + gone + ' 件是以前存的，現在的店裡已經沒有了。<button type="button" class="ln" id="drop">從計畫拿掉</button></p>';
    if (used.length) h += earn(used);
    return h;
  }
  function earn(used) {
    var cols = used.slice().sort(function (a, b) { return b - a; });
    var rows = DB.roulettes.filter(function (r) { return cols.some(function (t) { return r[4][t][1]; }); }).sort(function (a, b) { return b[4][cols[0]][0] - a[4][cols[0]][0]; });
    var sum = cols.map(function (t) { var d = perDay(t), T = DB.tomes[t]; return d ? '<li>' + esc(short(t)) + ' 每天至少 ' + d + (T[3] ? '，拿滿 ' + T[3] + ' 要 ' + Math.ceil(T[3] / d) + ' 天' : '') + '</li>' : ''; }).join('');
    var best = Object.keys(DB.duty).map(function (id) { return [id].concat(DB.duty[id]); }).filter(function (d) { return d[4] === 'dungeon' && d[2][cols[0]]; }).sort(function (a, b) { return b[2][cols[0]] - a[2][cols[0]] || b[3] - a[3]; }).slice(0, 5);
    return '<section id="earn"><h3>每天打什麼</h3><p class="sub">勾你會打的隨機任務。數字是一天第一次的加成加上副本本身給的。</p><table><thead><tr><th scope="col">隨機任務</th>' + cols.map(function (t) { return '<th scope="col">' + esc(short(t)) + '</th>'; }).join('') + '</tr></thead><tbody>' + rows.map(function (r) {
      return '<tr><th scope="row"><label><input type="checkbox" data-rl="' + r[0] + '"' + (P.rl.indexOf(r[0]) >= 0 ? ' checked' : '') + '><span>' + esc(r[1]) + '<small>Lv' + r[2] + (r[3] ? '・品級 ' + r[3] : '') + '</small></span></label></th>' + cols.map(function (t) { var v = r[4][t]; return '<td>' + (v[1] ? v[0] + (v[1] > v[0] ? '～' + v[1] : '') : '—') + '</td>'; }).join('') + '</tr>';
    }).join('') + '</tbody></table>' + (sum ? '<ul class="pl sum" role="status">' + sum + '</ul>' : '') + (best.length ? '<p class="sub gap">不夠再打副本，' + esc(short(cols[0])) + '給得最多的迷宮：</p><ul class="pl">' + best.map(function (d) { return '<li><a href="../duty-codex/?id=duty:' + d[0] + '">' + esc(d[1]) + '</a> 一次 ' + d[2][cols[0]] + '</li>'; }).join('') + '</ul>' : '') + '</section>';
  }
  function render() { pick(); $('plan').innerHTML = planHtml(); url(); }

  // ── 網址與事件 ─────────────────────────────────────
  function url() { var p = new URLSearchParams(); if (S.t !== 2) p.set('t', S.t + 1); if (S.j) p.set('j', S.j); if (S.q) p.set('q', S.q); var s = p.toString(), u = location.pathname + (s ? '?' + s : ''); if (u !== location.pathname + location.search) history.replaceState(null, '', u); }
  function read() {
    var p = new URLSearchParams(location.search), okJob = function (j) { return JOBS.some(function (g) { return g[1].split(',').indexOf(j) >= 0; }); };
    S.t = /^[123]$/.test(p.get('t')) ? p.get('t') - 1 : 2; S.j = okJob(p.get('j')) ? p.get('j') : p.has('j') ? '' : okJob(P.j) ? P.j : ''; S.q = p.get('q') || '';
  }
  function focus(sel) { var b = document.querySelector(sel); if (b && b.disabled) b = b.closest('li').querySelector('button:not(:disabled)'); if (b) b.focus({ preventScroll: true }); }
  $('tomes').addEventListener('click', function (e) { var b = e.target.closest('[data-t]'); if (b) { S.t = +b.dataset.t; pick(); url(); focus('[data-t="' + S.t + '"]'); } });
  $('job').addEventListener('change', function () { S.j = this.value; if (window.MyJobs) window.MyJobs.use(S.j); change(function (p) { p.j = S.j; }); });
  var wait = 0; $('q').addEventListener('input', function () { S.q = this.value.trim(); clearTimeout(wait); wait = setTimeout(function () { pick(); url(); }, 160); });
  $('goods').addEventListener('click', function (e) {
    var b = e.target.closest('[data-add]'); if (!b) return; var k = b.dataset.add;
    change(function (p) { var n = p.want.length; p.want = p.want.filter(function (x) { return x[0] !== k; }); if (p.want.length === n) p.want.push([k, 1]); }); focus('[data-add="' + k + '"]');
  });
  // 只記使用者自己開關的；篩選後自動展開的不算（不然清掉搜尋會留下幾十間開著的店）
  $('goods').addEventListener('click', function (e) { var m = e.target.closest('summary'), d = m && m.parentNode; if (!d) return; e.preventDefault(); opened[d.dataset.s] = !d.open; pick(); focus('[data-s="' + d.dataset.s + '"] summary'); });
  $('plan').addEventListener('click', function (e) {
    var b = e.target.closest('button'), d = b && b.dataset, k; if (!b) return;
    if (b.id === 'drop') { change(function (p) { p.want = p.want.filter(function (x) { return KEY[x[0]]; }); }); return; }
    k = d.up || d.down || d.less || d.plus; if (!k) return;
    change(function (p) {
      var i = p.want.findIndex(function (x) { return x[0] === k; }), t = KEY[k][1], j; if (i < 0) return;
      if (d.plus) p.want[i][1] = Math.min(99, p.want[i][1] + 1);
      else if (d.less) { if (p.want[i][1] > 1) p.want[i][1]--; else p.want.splice(i, 1); }
      else { for (j = i + (d.up ? -1 : 1); p.want[j] && !(KEY[p.want[j][0]] && KEY[p.want[j][0]][1] === t); j += d.up ? -1 : 1); if (p.want[j]) { var x = p.want[i]; p.want[i] = p.want[j]; p.want[j] = x; } }
    });
    focus('[data-' + Object.keys(d)[0] + '="' + k + '"]');
  });
  $('plan').addEventListener('change', function (e) {
    var i = e.target, v = i.value;
    if (i.dataset.have) { change(function (p) { var T = DB.tomes.filter(function (t) { return t[0] === +i.dataset.have; })[0]; p.have[i.dataset.have] = int(v, 0, T[4]); }); }
    else if (i.dataset.got !== undefined) change(function (p) { p.got = { w: weekStart(Date.now()), n: int(v, 0, DB.tomes[2][3]) }; });
    else if (i.dataset.rl) { change(function (p) { var n = +i.dataset.rl; p.rl = p.rl.filter(function (x) { return x !== n; }); if (i.checked) p.rl.push(n); }); focus('[data-rl="' + i.dataset.rl + '"]'); }
  });
  function again() { if (DB) { load(); render(); } }
  window.addEventListener('storage', function (e) { if (!e.key || e.key === LS) again(); });
  window.addEventListener('pageshow', function (e) { if (e.persisted) again(); });

  window.TomePlan = { plan: plan, weekStart: weekStart };
  Promise.all([fetch('../../data/tome-plan.json').then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }), window.CrossLinks && window.CrossLinks.get('item')]).then(function (got) {
    var d = got[0];
    DB = d; GROUP = d.tomes.map(function () { return []; });
    var at = {};
    d.goods.forEach(function (g) {
      var s = d.shops[g[0]], k = g[1] + '-' + g[0], b = at[k]; g.key = s[0] + '-' + g[3][0][0]; KEY[g.key] = g; g.fold = fold(names(g));
      if (!b) { b = at[k] = { shop: s, l: [], kind: 0 }; GROUP[g[1]].push(b); } b.l.push(g);
    });
    GROUP.forEach(function (l) {
      l.forEach(function (b) { var up = b.l.filter(function (g) { return (g[4] || []).some(function (x) { return DB.item[x[0]][4] >= 0; }); }).length; b.kind = up * 2 > b.l.length ? 1 : b.l.filter(gear).length * 2 > b.l.length ? 0 : 2; b.il = Math.max.apply(null, b.l.map(function (g) { return DB.item[g[3][0][0]][2]; })); });
      l.sort(function (a, b) { return a.kind - b.kind || b.il - a.il; });
    });
    $('job').innerHTML = '<option value="">全部</option>' + JOBS.map(function (g) { return '<optgroup label="' + g[0] + '">' + g[1].split(',').map(function (c) { return '<option value="' + c + '">' + esc(window.OfficialTerms.jobName(c)) + '</option>'; }).join('') + '</optgroup>'; }).join('');
    load(); read(); $('load').hidden = true; $('main').hidden = false; render();
  }).catch(function (e) { $('load').textContent = '載入失敗：' + e.message + '。重新整理再試一次。'; });
})();
