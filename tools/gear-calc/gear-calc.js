// gear-calc.js — 製作採集配裝計算的畫面（/tools/gear-calc/）。算式在 engine.js，資料是 data/gear-calc.json（scripts/build-gear-calc.mjs）。
//
// 存檔：ffxiv_gearcalc＝{v:1, job, sets:{職業序: 一行字}}，一行字的格式見 engine.js 的 encode()。
// 網址：j=職業序（0 木工師…10 漁師）、s=分享的一套、add=裝備 id（別頁「放進配裝計算」，放進我存的那一套）。開連結時不寫進存檔，動了才存。
// 會寫別頁的存檔（按了鈕才寫）：製作模擬器 ffxiv_craftsim_stats、採集點加成 ffxiv_gather_stats。
(function () {
  'use strict';

  var LS = 'ffxiv_gearcalc', LS_SIM = 'ffxiv_craftsim_stats', LS_GATHER = 'ffxiv_gather_stats';
  var JOBS = ['木工師', '鍛造師', '甲冑師', '金工師', '皮革師', '裁縫師', '鍊金術師', '烹調師', '採掘師', '園藝師', '漁師'];
  var ABBR = ['CRP', 'BSM', 'ARM', 'GSM', 'LTW', 'WVR', 'ALC', 'CUL', 'MIN', 'BTN', 'FSH'];
  var SHORT = ['作業', '加工', 'CP', '獲得', '鑑別', 'GP'];
  var MJ = window.MyJobs;      // 別頁記錄的職業等級
  var DB = null, E = null, store = null, broken = false, shared = false;
  var S = { job: 0, set: null };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function num(n) { return n.toLocaleString('en-US'); }
  function toast(t) { if (window.Toast) window.Toast.show(t); }

  // ── 存檔 ───────────────────────────────────────────
  function readStore() {
    var raw = localStorage.getItem(LS);
    store = { v: 1, job: 0, sets: {} }; broken = false;
    if (!raw) return;
    try {
      var o = JSON.parse(raw);
      if (!o || typeof o.sets !== 'object' || !o.sets) throw 0;
      store = { v: 1, job: JOBS[o.job] ? +o.job : 0, sets: o.sets };
    } catch (e) { broken = true; }
  }
  function save() {
    shared = false;
    if (/[?&]add=/.test(location.search)) history.replaceState(null, '', location.pathname + '?j=' + S.job);      // 不然重新整理又會把那一件放回來
    if (broken) { toast('存檔讀不出來，這次的配裝沒有存。請先到首頁匯出備份再清除「' + LS + '」。'); return; }
    store.job = S.job; store.sets[S.job] = E.encode(S.set);
    try { localStorage.setItem(LS, JSON.stringify(store)); } catch (e) { toast('瀏覽器存不進去，關掉分頁就會不見。'); }
  }

  // ── 畫面 ───────────────────────────────────────────
  function gearText(g) {
    return g[4] + '　' + g[1] + '　' + g[8].filter(function (b) { return E.statsOf(S.job).indexOf(b[0]) >= 0; }).map(function (b) { return SHORT[b[0]] + (g[6] & 1 && b.length > 2 ? b[2] : b[1]); }).join(' ');
  }
  function gradeText(m) { return (m[1].match(/魔晶石(.+)型/) || [0, ''])[1]; }
  function matSelect(key, p, g, i) {
    var cur = p.m[i], res = E.piece({ id: p.id, hq: p.hq, m: p.m.map(function (c, j) { return j === i ? -1 : c; }) }, S.job), over = i >= g[7];
    var opts = E.statsOf(S.job).map(function (s, k) {
      var room = res[k].cap - res[k].base - res[k].add, o = '';
      for (var t = 11; t >= 0; t--) {
        var code = s * 12 + t, r = E.rate(g, p.hq, i, code);
        if (!r) continue;
        var m = E.materia(code), gain = Math.max(0, Math.min(m[2], room));
        o += '<option value="' + code + '"' + (cur === code ? ' selected' : '') + '>' + SHORT[s] + ' ' + gradeText(m) + ' +' + gain + (gain < m[2] ? '（原本 ' + m[2] + '）' : '') + (over ? ' ' + r + '%' : '') + '</option>';
      }
      return o ? '<optgroup label="' + DB.stats[s] + '">' + o + '</optgroup>' : '';
    }).join('');
    var slot = E.SLOTS.find(function (k) { return k[0] === key; })[1];
    return '<select class="in mt' + (over ? ' ov' : '') + '" data-m="' + i + '" aria-label="' + slot + (over ? '第 ' + (i - g[7] + 1) + ' 個禁忌鑲嵌孔' : '第 ' + (i + 1) + ' 個鑲嵌孔') + '"><option value="-1">' + (over ? '禁忌' : '空孔') + '</option>' + opts + '</select>';
  }
  function slotHtml(k) {
    var p = S.set.sl[k[0]], g = p && E.byId.get(p.id), list = E.gearFor(k[0], S.job, S.set.lv);
    if (g && list.indexOf(g) < 0) list = [g].concat(list);
    var h = '<section class="sl" data-k="' + k[0] + '"><h3>' + k[1] + '</h3><div class="sb"><div class="gr"><select class="in ge" aria-label="' + k[1] + '的裝備"><option value="">沒有裝備</option>' +
      list.map(function (x) { return '<option value="' + x[0] + '"' + (p && x[0] === p.id ? ' selected' : '') + '>' + esc(gearText(x)) + '</option>'; }).join('') + '</select>' +
      (g && g[6] & 1 ? '<label class="hq"><input type="checkbox"' + (p.hq ? ' checked' : '') + '> HQ</label>' : '') + '</div>';
    if (g) {
      h += '<div class="xl xl-s" data-xl="item" data-id="' + g[0] + '" data-here="calc" data-name="' + esc(g[1]) + '"></div>';
      var n = E.holes(g), mats = '', res = E.piece(p, S.job);
      for (var i = 0; i < n; i++) mats += matSelect(k[0], p, g, i);
      h += (mats ? '<div class="ms">' + mats + '</div>' : '') + '<p class="rs">' + res.filter(function (r) { return r.v; }).map(function (r) {
        return '<span>' + SHORT[r.s] + ' <b>' + num(r.v) + '</b>' + (r.waste ? '<span class="no">（滿了，浪費 ' + r.waste + '）</span>' : r.add && r.v === r.cap ? '<span class="dim">（滿了）</span>' : '') + '</span>';
      }).join('') + '</p>';
      if (k[0] === '12b' && g[6] & 4 && S.set.sl['12a'] && S.set.sl['12a'].id === g[0]) h += '<p class="no">這個戒指是獨佔的，不能戴兩個。</p>';
    }
    return h + '</div></section>';
  }
  function foodSelect(id, kind, cur) {
    var st = E.statsOf(S.job), list = DB.foods.filter(function (f) { return f[2] === kind && f[5].some(function (e) { return st.indexOf(e[0]) >= 0; }); }), o = '';
    var name = function (f, hq) { return f[1] + (hq ? ' HQ' : f[4] ? ' NQ' : '') + '　' + f[5].filter(function (e) { return st.indexOf(e[0]) >= 0; }).map(function (e) { return SHORT[e[0]] + '+' + (hq ? e[4] : e[2]) + (e[1] ? '%（最多 ' + (hq ? e[5] : e[3]) + '）' : ''); }).join(' '); };
    list.forEach(function (f) {
      (f[4] ? [1, 0] : [0]).forEach(function (hq) { o += '<option value="' + f[0] + '-' + hq + '"' + (cur && cur[0] === f[0] && +cur[1] === hq ? ' selected' : '') + '>' + esc(name(f, hq)) + '</option>'; });
    });
    $(id).innerHTML = '<option value="">' + (kind ? '不喝藥' : '不吃料理') + '</option>' + o;
  }
  function sumHtml() {
    var t = E.total(S.set, S.job), any = Object.keys(S.set.sl).length;
    var rows = t.map(function (o, i) {
      var want = S.set.tgt[i], d = want - o.v;
      return '<div class="tr"><div class="tn">' + DB.stats[o.s] + '</div><div class="tv">' + num(o.v) + (o.food ? '<span>沒吃 ' + num(o.raw) + '</span>' : '') + '</div>' +
        '<label class="tg">想要 <input class="in" type="number" inputmode="numeric" min="0" max="99999" data-t="' + i + '" value="' + (want || '') + '" aria-label="想要的' + DB.stats[o.s] + '"></label>' +
        '<div class="td" data-d="' + i + '">' + (want ? d > 0 ? '<span class="no">差 ' + num(d) + '</span>' : '<span class="ok">✓ 夠了</span>' : '') + '</div></div>';
    }).join('');
    return '<h2>' + JOBS[S.job] + ' Lv' + S.set.lv + '</h2>' + rows + (any ? '' : '<p class="dim">還沒選裝備。可以先按「填最高品級」。</p>');
  }
  function shopHtml() {
    var l = E.shopping(S.set);
    if (!l.length) return '';
    return '<h2>魔晶石</h2><ul class="sh">' + l.map(function (x) {
      var m = E.materia(x.code), avg = Math.ceil(x.avg - 1e-9);
      return '<li><a href="../market/?item=' + m[0] + '">' + esc(m[1]) + '</a><span>' + x.n + ' 顆' + (avg > x.n ? '，平均要準備 ' + avg : '') + '</span></li>';
    }).join('') + '</ul>';
  }
  function craftHref() {
    var n = {};
    E.SLOTS.forEach(function (k) { var p = S.set.sl[k[0]], g = p && E.byId.get(p.id); if (g && g[6] & 8) n[g[0]] = (n[g[0]] || 0) + 1; });
    var ids = Object.keys(n);
    return ids.length ? '../market/#craft=' + ids.map(function (i) { return i + ':' + n[i]; }).join(',') : '';
  }
  function side() {
    $('sum').innerHTML = sumHtml();
    $('shop').innerHTML = shopHtml();
    var c = craftHref();
    $('toMarket').hidden = !c; if (c) $('toMarket').href = c;
    $('send').textContent = S.job < 8 ? '把數值存到製作模擬器' : '把數值存到採集點加成';
    $('send').hidden = S.job === 10;                                  // 漁師兩頁都用不到
  }
  function render() {
    $('jobs').innerHTML = JOBS.map(function (n, i) { return '<button type="button" class="chip" data-j="' + i + '" aria-pressed="' + (i === S.job) + '">' + n + '</button>'; }).join('');
    var jl = $('jobLinks'); jl.setAttribute('data-name', JOBS[S.job]); jl.setAttribute('data-lv', S.set.lv); jl.setAttribute('data-id', ABBR[S.job]);
    if (MJ) MJ.note($('myLv'), ABBR[S.job], S.set.lv, function (v) { S.set.lv = v; changed(); });
    $('lv').value = S.set.lv; $('spec').checked = S.set.spec; $('specBox').hidden = S.job > 7;
    foodSelect('food', 0, S.set.food); foodSelect('med', 1, S.set.med);
    $('slots').innerHTML = E.SLOTS.map(slotHtml).join('');
    $('from').hidden = !shared;
    side();
  }
  function slotOnly(key) {
    var el = $('slots').querySelector('[data-k="' + key + '"]'), f = document.activeElement, idx = el.contains(f) ? Array.from(el.querySelectorAll('select, input')).indexOf(f) : -1;
    el.outerHTML = slotHtml(E.SLOTS.find(function (k) { return k[0] === key; }));
    if (idx >= 0) { var again = $('slots').querySelectorAll('[data-k="' + key + '"] select, [data-k="' + key + '"] input')[idx]; if (again) again.focus({ preventScroll: true }); }
  }
  function changed(key) { save(); $('from').hidden = true; if (key) { slotOnly(key); if (key.indexOf('12') === 0) slotOnly(key === '12a' ? '12b' : '12a'); side(); } else render(); }

  // ── 動作 ───────────────────────────────────────────
  function openJob(j) {
    S.job = j; S.set = E.decode(store.sets[j] || '', j); shared = false;
    if (MJ && !store.sets[j]) S.set.lv = MJ.level(ABBR[j]) || S.set.lv;                 // 還沒配過的職業從記錄的等級開始
  }
  /** 換上一件，鑲得上的魔晶石留著 */
  function wear(key, g) {
    var p = S.set.sl[key], np = E.put(g, true);
    if (p) p.m.forEach(function (c, i) { if (c >= 0 && E.rate(g, np.hq, i, c)) np.m[i] = c; });
    S.set.sl[key] = np;
  }
  /** ?add=：放進我存的那一套。目前的職業穿不了就換成穿得了的第一個；戒指先放空的那一格 */
  function addFrom(id, want) {
    var g = E.byId.get(id); if (!g) return;
    var can = function (j) { return g[5] & (1 << j); }, j = want != null && can(want) ? want : can(store.job) ? store.job : JOBS.findIndex(function (n, i) { return can(i); });
    openJob(j);
    var key = String(g[2]), sl = S.set.sl;
    if (g[2] === 12) key = sl['12a'] && !sl['12b'] && !(g[6] & 4 && sl['12a'].id === g[0]) ? '12b' : '12a';
    var slot = E.SLOTS.find(function (k) { return k[0] === key; })[1], old = sl[key] && E.byId.get(sl[key].id);
    if (old && old[0] === g[0]) { toast('「' + g[1] + '」本來就在你的' + JOBS[j] + '配裝裡'); return; }
    wear(key, g); shared = true;
    $('fromText').textContent = '「' + g[1] + '」放進了' + JOBS[j] + '的' + slot + (old ? '，換掉「' + old[1] + '」' : '') + (g[3] > S.set.lv ? '。它要 Lv' + g[3] + ' 才能裝備' : '') + '。還沒存。';
    $('keep').hidden = false;
  }
  function fillGear(craftOnly) {
    E.SLOTS.forEach(function (k) {
      var g = E.gearFor(k[0], S.job, S.set.lv).find(function (x) { return (!craftOnly || x[6] & 8) && !(k[0] === '12b' && x[6] & 4 && S.set.sl['12a'] && S.set.sl['12a'].id === x[0]); });
      if (g && !(S.set.sl[k[0]] && S.set.sl[k[0]].id === g[0])) S.set.sl[k[0]] = E.put(g, true);
    });
    changed();
  }
  function send() {
    var t = E.total(S.set, S.job), key = S.job < 8 ? LS_SIM : LS_GATHER, raw = localStorage.getItem(key), o = null;
    try { o = raw ? JSON.parse(raw) : {}; if (!o || typeof o !== 'object') throw 0; } catch (e) { toast('那一頁的存檔讀不出來，沒有更動。'); return; }
    if (S.job < 8) {
      // 模擬器存的是沒吃補的數值，料理藥品另外一組（八個職業共用）
      var id = S.job + 8;
      if (!o.jobs) { var flat = o.level != null ? o : null; o = { jobs: {} }; if (flat) for (var i = 8; i < 16; i++) o.jobs[i] = Object.assign({}, flat); }
      o.v = 3; o.lastJob = id;
      o.jobs[id] = Object.assign({}, o.jobs[id], { level: S.set.lv, craftsmanship: t[0].raw, control: t[1].raw, cp: t[2].raw, specialist: S.set.spec });
      o.food = S.set.food ? S.set.food[0] : null; o.foodHq = !!(S.set.food && S.set.food[1]);
      o.medicine = S.set.med ? S.set.med[0] : null; o.medHq = !!(S.set.med && S.set.med[1]);
    } else o = { g: t[0].v, p: t[1].v, gp: t[2].v, raw: { g: t[0].raw, p: t[1].raw, gp: t[2].raw } };      // raw＝沒吃料理的，料理查詢要用這個
    try { localStorage.setItem(key, JSON.stringify(o)); } catch (e) { toast('瀏覽器存不進去。'); return; }
    if (MJ) { MJ.setLevel(ABBR[S.job], S.set.lv); MJ.note($('myLv'), ABBR[S.job], S.set.lv, function (v) { S.set.lv = v; changed(); }); }
    var url = S.job < 8 ? '../crafting-sim/' : '../gathering-bonus/', msg = JOBS[S.job] + '的數值存好了';
    if (window.Toast && window.Toast.action) window.Toast.action(msg, { label: '開那一頁', key: 'gear-send', onClick: function () { location.href = url; } });
    else toast(msg);
  }
  function share() {
    var u = location.origin + location.pathname + '?j=' + S.job + '&s=' + encodeURIComponent(E.encode(S.set));
    var done = function () { toast('連結複製好了'); }, fail = function () { window.prompt('複製這個連結', u); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(u).then(done, fail); else fail();
  }

  $('jobs').addEventListener('click', function (e) {
    var b = e.target.closest('[data-j]');
    if (!b || !E) return;
    openJob(+b.dataset.j);
    if (MJ) MJ.use(ABBR[S.job]);
    if (!broken) { store.job = S.job; try { localStorage.setItem(LS, JSON.stringify(store)); } catch (x) { /* 只是下次不記得 */ } }
    history.replaceState(null, '', location.pathname + (S.job ? '?j=' + S.job : ''));
    render();
    $('jobs').querySelector('[data-j="' + S.job + '"]').focus({ preventScroll: true });
  });
  $('slots').addEventListener('change', function (e) {
    var key = e.target.closest('.sl').dataset.k, p = S.set.sl[key];
    if (e.target.classList.contains('ge')) {
      var g = E.byId.get(+e.target.value);
      if (!g) delete S.set.sl[key];
      else wear(key, g);
    } else if (e.target.dataset.m != null) p.m[+e.target.dataset.m] = +e.target.value;
    else { p.hq = e.target.checked; p.m = p.m.map(function (c, i) { return c >= 0 && E.rate(E.byId.get(p.id), p.hq, i, c) ? c : -1; }); }
    changed(key);
  });
  $('sum').addEventListener('input', function (e) {
    if (e.target.dataset.t == null) return;
    var i = +e.target.dataset.t, v = Math.floor(Number(e.target.value));
    S.set.tgt[i] = v > 0 && v < 100000 ? v : 0;
    save();
    var d = S.set.tgt[i] - E.total(S.set, S.job)[i].v;                // 只換那一格，不然打到一半游標會跑掉
    $('sum').querySelector('[data-d="' + i + '"]').innerHTML = S.set.tgt[i] ? d > 0 ? '<span class="no">差 ' + num(d) + '</span>' : '<span class="ok">✓ 夠了</span>' : '';
  });
  $('lv').addEventListener('change', function () { var v = Math.floor(Number(this.value)); S.set.lv = v >= 1 && v <= 100 ? v : 100; changed(); });
  $('spec').addEventListener('change', function () { S.set.spec = this.checked; save(); side(); });
  ['food', 'med'].forEach(function (id) {
    $(id).addEventListener('change', function () { var a = this.value.split('-'); S.set[id] = a[0] ? [+a[0], a[1] === '1'] : null; save(); side(); });
  });
  $('acts').addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b || !E) return;
    if (b.id === 'best') fillGear(false);
    if (b.id === 'bestCraft') fillGear(true);
    if (b.id === 'autoMat') {
      var had = Object.keys(S.set.sl).some(function (k) { return S.set.sl[k].m.some(function (c) { return c >= 0; }); }), n = E.fill(S.set, S.job); changed();
      var t = E.total(S.set, S.job), aim = S.set.tgt.some(Boolean), short = aim && t.some(function (o, i) { return S.set.tgt[i] > o.v; });
      toast(n ? '鑲了 ' + n + ' 顆' + (short ? '，還是到不了想要的數值' + (had ? '。拿掉全部魔晶石再鑲一次，可能會夠' : '') : aim ? '，都到了' : '') : aim && !short ? '已經到想要的數值了，沒有再鑲' : aim ? '沒有空孔可以鑲了' : '一定成功的孔都鑲了。填想要的數值才會用禁忌鑲嵌的孔。');
    }
    if (b.id === 'clearMat') { Object.keys(S.set.sl).forEach(function (k) { S.set.sl[k].m = [-1, -1, -1, -1, -1]; }); changed(); }
  });
  $('send').addEventListener('click', send);
  $('share').addEventListener('click', share);
  $('keep').addEventListener('click', function () { changed(); if (!broken) toast('存好了'); $('jobs').querySelector('[aria-pressed="true"]').focus({ preventScroll: true }); });
  $('mine').addEventListener('click', function () { openJob(S.job); history.replaceState(null, '', location.pathname + '?j=' + S.job); render(); });

  fetch('../../data/gear-calc.json').then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (db) {
    DB = db; E = window.GearCalc.create(db);
    readStore();
    var p = new URLSearchParams(location.search), j = p.get('j');
    // 第一次來就開最近用的那個製作採集職
    if (MJ && !broken && !localStorage.getItem(LS)) store.job = Math.max(0, ABBR.indexOf(MJ.last(ABBR)));
    openJob(j != null && JOBS[+j] ? +j : store.job);
    if (p.get('add')) addFrom(+p.get('add'), j != null && JOBS[+j] ? +j : null);
    else if (p.get('s')) { S.set = E.decode(p.get('s'), S.job); shared = true; }
    $('main').hidden = false; $('load').hidden = true;
    render();
    if (broken) toast('存檔讀不出來，先從空的開始。');
  }).catch(function (e) { $('load').textContent = '載入失敗：' + e.message + '。重新整理再試一次。'; });
})();
