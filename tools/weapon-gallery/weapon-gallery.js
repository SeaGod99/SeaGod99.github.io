// weapon-gallery.js — 武器圖鑑（/tools/weapon-gallery/）
//
// 資料兩份：data/weapon-photos.json（哪些外觀有照片、系列、出處）＋ data/look-alikes.json（裝備與外觀分組，同外觀頁共用）。
// 一張照片＝一種外觀；同外觀的其他件在大圖右邊列出來。照片是 assets/weapons/<物品 id>.avif。
//
// 網址：job=職業縮寫、k=武器種類、s=系列、lv=等級段的上限、q、dye=1、mk=1、one=1（同造型合併成一張）、id=物品 id（打開大圖，同外觀的任何一件都可以）。
// 選職業、打開大圖會多一筆瀏覽紀錄：手機按上一頁是關掉大圖，不是離開這一頁。
(function () {
  'use strict';

  var OT = window.OfficialTerms, PAGE = 60, ITEMS = 6, SRC = 3, WIKI = 'https://ffxiv.consolegameswiki.com/wiki/';
  var DB = null, LOOKS = [], byId = {}, byJob = {};         // byId：物品 id → 外觀；byJob：職業 → 外觀（已排序）
  var S = { job: '', k: '', s: '', lv: '', q: '', dye: false, mk: false, one: false, id: 0 }, n = PAGE;
  var shown = [], drawn = null;                             // 目前篩出來的；上次畫的是哪一組條件

  function $(id) { return document.getElementById(id); }
  function esc(s) { return window.SGT_esc(s); }
  function fold(s) { return window.SGT_fold(s); }
  function img(id) { return '../../assets/weapons/' + id + '.avif'; }
  function undelta(a) { var at = 0; return a.map(function (d) { return (at += d); }); }
  function pic(id) { return '<img src="' + img(id) + '" alt="" width="600" height="600" loading="lazy" decoding="async">'; }
  function jobIcon(a) { return '<img src="' + window.SGT_icon(62100 + OT.jobs[a].id) + '" alt="" width="28" height="28" loading="lazy">'; }

  // ── 資料 ───────────────────────────────────────────
  function build(photos, look) {
    var has = {}, ser = {}, kinds = Object.keys(photos.pages);
    undelta(photos.id).forEach(function (i) { has[i] = 1; });
    photos.series.forEach(function (s) { undelta(s.id).forEach(function (i) { (ser[i] = ser[i] || []).push(s.n); }); });
    window.LookData.unpack(look).shapes.forEach(function (shape) {
      if (!photos.pages[shape.cat]) return;
      var sibs = [];
      shape.looks.forEach(function (items) {
        var id = (items.filter(function (x) { return has[x.id]; })[0] || {}).id || 0, jobs = {};
        var name = items.filter(function (x) { return x.name.indexOf('過期') !== 0; }).sort(function (a, b) { return a.id - b.id; })[0] || items[0];   // 用原版當代表，不用後來的複製品
        items.forEach(function (x) { x.cls.jobs.forEach(function (j) { jobs[j] = 1; }); });
        var l = { id: id, x: name, items: items.slice().sort(function (a, b) { return (b === name) - (a === name) || a.lv - b.lv || a.id - b.id; }), cat: shape.cat, ser: ser[id] || [], sibs: sibs, jobs: jobs, f: fold(items.map(function (x) { return x.name; }).join('\n')) };
        items.forEach(function (x) { byId[x.id] = l; });
        if (id) { sibs.push(l); LOOKS.push(l); }
      });
    });
    LOOKS.sort(function (a, b) { return b.x.lv - a.x.lv || b.x.il - a.x.il || kinds.indexOf(a.cat) - kinds.indexOf(b.cat) || b.x.id - a.x.id; });
    LOOKS.forEach(function (l) { for (var j in l.jobs) (byJob[j] = byJob[j] || []).push(l); });
  }
  function band(l) { return l.x.lv <= 50 ? 50 : Math.ceil(l.x.lv / 10) * 10; }
  function kindsOf(job) { return Object.keys(DB.pages).filter(function (k) { return byJob[job].some(function (l) { return l.cat === k; }); }); }

  function filtered() {
    var q = fold(S.q.trim()), seen = [];
    return byJob[S.job].filter(function (l) {
      if (S.k && l.cat !== S.k || S.s && l.ser.indexOf(S.s) < 0 || S.lv && band(l) !== +S.lv || q && l.f.indexOf(q) < 0) return false;
      if (S.dye && !l.items.some(function (x) { return x.dye; }) || S.mk && !l.items.some(function (x) { return x.mk; })) return false;
      if (S.one) { if (seen.indexOf(l.sibs) >= 0) return false; seen.push(l.sibs); }
      return true;
    });
  }

  // ── 網址 ───────────────────────────────────────────
  function read() {
    var p = new URLSearchParams(location.search), id = parseInt(p.get('id'), 10), l = byId[id];
    S.job = byJob[p.get('job')] ? p.get('job') : '';
    if (l && !(S.job && l.jobs[S.job])) S.job = OT.jobGroups.reduce(function (a, g) { return a.concat(g[1]); }, []).filter(function (j) { return l.jobs[j]; })[0] || '';
    S.k = S.job && kindsOf(S.job).indexOf(p.get('k')) >= 0 ? p.get('k') : '';
    S.s = DB.series.some(function (s) { return s.n === p.get('s'); }) ? p.get('s') : '';
    S.lv = /^(50|60|70|80|90|100)$/.test(p.get('lv') || '') ? p.get('lv') : '';
    S.q = p.get('q') || ''; S.dye = p.get('dye') === '1'; S.mk = p.get('mk') === '1'; S.one = p.get('one') === '1';
    S.id = l && S.job ? id : 0;
  }
  function url(push) {                                      // push：{} 換頁、{wg:1} 打開大圖
    if (push) try { history.pushState(push, '', location.href); } catch (e) { /* file:// 或沙盒：沒有上一頁而已 */ }
    window.SGT_query(S.job ? { job: S.job, k: S.k, s: S.s, lv: S.lv, q: S.q.trim(), dye: S.dye, mk: S.mk, one: S.one, id: S.id || '' } : {});
  }

  // ── 選職業 ─────────────────────────────────────────
  function pickHtml() {
    return OT.jobGroups.map(function (g) {
      return '<section class="grp"><h2>' + g[0] + '</h2><ul class="jobs">' + g[1].filter(function (j) { return byJob[j]; }).map(function (j) {
        var main = kindsOf(j)[0], cover = byJob[j].filter(function (l) { return l.cat === main; })[0];
        return '<li><a href="?job=' + j + '" data-job="' + j + '"><div class="wp">' + pic(cover.id) + '</div><div class="jb">' + jobIcon(j) + OT.jobName(j) + '<small>' + byJob[j].length + ' 種</small></div></a></li>';
      }).join('') + '</ul></section>';
    }).join('');
  }
  function credit(cats) {
    var pages = []; cats.forEach(function (c) { DB.pages[c].forEach(function (t) { if (pages.indexOf(t) < 0) pages.push(t); }); });
    return pages.map(function (t) { return '<a href="' + WIKI + encodeURIComponent(t.replace(/ /g, '_')) + '" target="_blank" rel="noopener" lang="en">' + esc(t) + '</a>'; }).join('、');
  }

  // ── 照片牆 ─────────────────────────────────────────
  function sub(x) { return 'Lv' + x.lv + '・品級 ' + x.il; }
  function card(l) {
    return '<li><a href="?job=' + S.job + '&amp;id=' + l.id + '" data-id="' + l.id + '"><div class="wp">' + pic(l.id) + '</div><div class="cb"><b>' + esc(l.x.name) + '</b><span class="tg">' + sub(l.x) + (l.ser.length ? '・' + esc(l.ser[0]) : '') + '</span></div></a></li>';
  }
  function options(first, list, cur) {
    return '<option value="">' + first + '</option>' + list.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === cur ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('');
  }
  function render() {
    drawn = JSON.stringify([S.job, S.k, S.s, S.lv, S.q.trim(), S.dye, S.mk, S.one]);
    $('pick').hidden = !!S.job; $('main').hidden = !S.job; $('note').hidden = false;
    document.title = (S.job ? OT.jobName(S.job) + '的武器｜' : '') + '武器圖鑑 | 水神的工具箱';
    if (!S.job) {
      if (!$('pick').firstChild) $('pick').innerHTML = pickHtml();
      $('from').innerHTML = '<a href="' + WIKI + 'Category:Gear_Galleries" target="_blank" rel="noopener" lang="en">Final Fantasy XIV Online Wiki</a>';
      return;
    }
    var all = byJob[S.job], ks = kindsOf(S.job), inKind = all.filter(function (l) { return !S.k || l.cat === S.k; });
    shown = filtered();
    $('job').value = S.job;
    $('kinds').innerHTML = ks.length < 2 ? '' : [''].concat(ks).map(function (k) { return '<button type="button" class="chip" data-k="' + esc(k) + '" aria-pressed="' + (S.k === k) + '">' + esc(k || '全部') + '</button>'; }).join('');
    $('ser').innerHTML = options('全部系列', DB.series.map(function (s) { return [s.n, inKind.filter(function (l) { return l.ser.indexOf(s.n) >= 0; }).length]; }).filter(function (s) { return s[1] || s[0] === S.s; }).map(function (s) { return [s[0], s[0] + '（' + s[1] + '）']; }), S.s);
    $('lv').innerHTML = options('全部等級', [100, 90, 80, 70, 60, 50].filter(function (b) { return String(b) === S.lv || inKind.some(function (l) { return band(l) === b; }); }).map(function (b) { return [b, b === 50 ? 'Lv 1～50' : 'Lv ' + (b - 9) + '～' + b]; }), S.lv);
    if (document.activeElement !== $('q')) $('q').value = S.q;
    $('dye').checked = S.dye; $('mk').checked = S.mk; $('one').checked = S.one;
    $('cnt').textContent = shown.length + ' 種' + (shown.length < all.length ? '（' + OT.jobName(S.job) + '共 ' + all.length + ' 種）' : '');
    $('out').innerHTML = shown.length ? '<ul class="cards">' + shown.slice(0, n).map(card).join('') + '</ul>' + (shown.length > n ? '<button type="button" class="chip more" id="more">再顯示 ' + Math.min(PAGE, shown.length - n) + ' 種（還有 ' + (shown.length - n) + ' 種）</button>' : '') :
      '<p class="empty">' + (S.q.trim() && !all.some(function (l) { return l.f.indexOf(fold(S.q.trim())) >= 0; }) ? OT.jobName(S.job) + '沒有名稱含「' + esc(S.q.trim()) + '」的武器。' : '沒有符合這些條件的，放寬一個條件試試。') + '</p>';
    $('from').innerHTML = 'Final Fantasy XIV Online Wiki 的 ' + credit(S.k ? [S.k] : ks);
  }
  function change() { n = PAGE; render(); url(); }

  // ── 大圖 ───────────────────────────────────────────
  function around(l) {                                      // 不在目前的篩選結果裡（從網址或別的配色點過來）就在整個職業裡翻
    var list = shown.indexOf(l) >= 0 ? shown : byJob[S.job]; return { list: list, i: list.indexOf(l) };
  }
  function itemHtml(x) {
    return '<li>' + window.SGT_item(x.id, x.name) + '<span class="tg">　' + [sub(x), x.dye ? '可染 ' + x.dye + ' 色' : '', x.mk ? '市場板買得到' : ''].filter(Boolean).join('・') + '</span><div class="src" data-src="' + x.id + '"><span class="tg">載入中…</span></div></li>';
  }
  function view() {
    var l = byId[S.id], a = around(l), end = function (b, off) { b.setAttribute('aria-disabled', !a.list[a.i + off]); }, id = S.id, more = l.items.slice(ITEMS);
    $('vP').hidden = false; $('vImg').hidden = !l.id; $('vImg').src = l.id ? img(l.id) : ''; $('vImg').alt = l.id ? l.x.name + '的照片' : '';
    $('vT').textContent = l.x.name; $('vN').textContent = a.i < 0 ? '這把還沒有照片' : (a.i + 1) + ' / ' + a.list.length;
    end($('vL'), -1); end($('vR'), 1);
    var sibs = l.sibs.filter(function (s) { return s !== l && s.jobs[S.job]; });
    $('vB').innerHTML = '<p class="tg">' + esc(l.cat) + (l.ser.length ? '・' + esc(l.ser.join('・')) : '') + '</p>' +
      '<h3>' + (l.items.length > 1 ? '長得一模一樣的 ' + l.items.length + ' 件' : '怎麼拿') + '</h3><ul class="same">' + l.items.slice(0, ITEMS).map(itemHtml).join('') + '</ul>' +
      (more.length ? '<details><summary>還有 ' + more.length + ' 件</summary><ul class="same">' + more.map(itemHtml).join('') + '</ul></details>' : '') +
      (sibs.length ? '<h3>同造型，配色或光效不同</h3><div class="sib">' + sibs.map(function (s) { return '<button type="button" class="wp" data-to="' + s.id + '" title="' + esc(s.x.name) + '" aria-label="' + esc(s.x.name) + '">' + pic(s.id) + '</button>'; }).join('') + '</div>' : '') +
      '<nav class="xl" data-xl="item" data-id="' + l.x.id + '" data-here="photo" data-name="' + esc(l.x.name) + '"></nav>';
    $('vI').scrollTop = 0; $('vw').firstElementChild.scrollTop = 0;
    [-1, 1].forEach(function (d) { var y = a.i >= 0 && a.list[a.i + d]; if (y) new Image().src = img(y.id); });     // 先載隔壁兩張，翻的時候不用等
    window.ItemSources.getMany(l.items.map(function (x) { return x.id; })).then(function (m) {
      if (S.id !== id) return;
      l.items.forEach(function (x) {
        var r = m.get(x.id) || [], el = $('vB').querySelector('[data-src="' + x.id + '"]');
        if (el) el.innerHTML = r.length ? window.ItemSources.render(r.slice(0, SRC)) + (r.length > SRC ? '<span class="tg">還有 ' + (r.length - SRC) + ' 種，點名稱看全部</span>' : '') : '<span class="tg">本站資料沒有收怎麼拿</span>';
      });
    });
  }
  function open(id, push) { S.id = id; view(); if (!$('vw').open) $('vw').showModal(); url(push); }
  function go(d) { var a = around(byId[S.id]), y = a.i >= 0 && a.list[a.i + d]; if (y) open(y.id); }

  $('pick').addEventListener('click', function (e) {
    var a = e.target.closest('[data-job]');
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
    e.preventDefault(); S.job = a.dataset.job; n = PAGE; url({}); render(); window.scrollTo(0, 0); $('job').focus({ preventScroll: true });
  });
  $('back').addEventListener('click', function (e) {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
    e.preventDefault(); var j = S.job; S = { job: '', k: '', s: '', lv: '', q: '', dye: false, mk: false, one: false, id: 0 }; url({}); render();
    var b = $('pick').querySelector('[data-job="' + j + '"]'); if (b) b.focus();
  });
  $('job').addEventListener('change', function () { S.job = this.value; S.k = ''; if (S.s && !byJob[S.job].some(function (l) { return l.ser.indexOf(S.s) >= 0; })) S.s = ''; change(); });     // 系列留著：換職業看同一套
  $('kinds').addEventListener('click', function (e) { var b = e.target.closest('[data-k]'); if (!b) return; S.k = b.dataset.k; change(); $('kinds').querySelector('[aria-pressed="true"]').focus(); });
  $('ser').addEventListener('change', function () { S.s = this.value; change(); });
  $('lv').addEventListener('change', function () { S.lv = this.value; change(); });
  $('q').addEventListener('input', function () { S.q = this.value; change(); });
  ['dye', 'mk', 'one'].forEach(function (k) { $(k).addEventListener('change', function () { S[k] = this.checked; change(); }); });
  $('out').addEventListener('click', function (e) {
    var a = e.target.closest('[data-id]');
    if (a) { if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; e.preventDefault(); open(+a.dataset.id, { wg: 1 }); return; }
    if (e.target.id === 'more') { var at = n; n += PAGE; render(); $('out').querySelectorAll('[data-id]')[at].focus({ preventScroll: true }); }
  });
  $('vL').addEventListener('click', function () { go(-1); });
  $('vR').addEventListener('click', function () { go(1); });
  $('vX').addEventListener('click', function () { $('vw').close(); });
  $('vw').addEventListener('click', function (e) { if (e.target === this) { this.close(); return; } var b = e.target.closest('[data-to]'); if (b) { open(+b.dataset.to); $('vX').focus(); } });
  $('vw').addEventListener('keydown', function (e) { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); go(e.key === 'ArrowLeft' ? -1 : 1); } });
  $('vw').addEventListener('close', function () {
    var l = byId[S.id]; if (!l) return;                     // 上一頁關掉的，popstate 已經處理過
    S.id = 0;
    var i = shown.indexOf(l); if (i >= n) { n = Math.ceil((i + 1) / PAGE) * PAGE; render(); }
    var b = $('out').querySelector('[data-id="' + l.id + '"]'); if (b) b.focus();
    if (history.state && history.state.wg) history.back(); else url();
  });
  // 手機左右滑
  var x0 = null, y0 = 0;
  $('vP').addEventListener('pointerdown', function (e) { x0 = e.pointerType === 'mouse' ? null : e.clientX; y0 = e.clientY; });
  $('vP').addEventListener('pointerup', function (e) { if (x0 == null) return; var dx = e.clientX - x0; x0 = null; if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(e.clientY - y0) * 1.5) go(dx < 0 ? 1 : -1); });
  window.addEventListener('popstate', function () {
    if (!DB) return;
    read();
    if (JSON.stringify([S.job, S.k, S.s, S.lv, S.q.trim(), S.dye, S.mk, S.one]) !== drawn) { n = PAGE; render(); }     // 只是關掉大圖就不重畫，捲動位置才留得住
    if (S.id) { view(); if (!$('vw').open) $('vw').showModal(); } else if ($('vw').open) $('vw').close();
  });

  Promise.all(['weapon-photos', 'look-alikes'].map(function (f) {
    return fetch('../../data/' + f + '.json').then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  })).then(function (r) {
    DB = r[0]; build(r[0], r[1]);
    $('job').innerHTML = OT.jobOptions('');
    read(); render(); url(); $('load').hidden = true;
    if (S.id) open(S.id);
  }).catch(function (e) { $('load').hidden = false; $('load').textContent = '載入失敗：' + e.message + '。重新整理再試一次。'; });
})();
