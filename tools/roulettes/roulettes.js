// roulettes.js — 隨機任務查詢（/tools/roulettes/）。資料是 data/roulettes.json（scripts/build-roulettes.mjs）。
//
// 存檔：ffxiv_duty_unlocked＝自己勾的副本 id（數字陣列）、ffxiv_roulette_lv＝等級。
// 主線開的副本另外從主線進度頁的 ffxiv_msq_at 推（「做到這裡」含那個任務本身），推出來的不寫進存檔。
// 網址：r=隨機任務 id、left=1（只看還沒解鎖的）。
(function () {
  'use strict';

  var LS = 'ffxiv_duty_unlocked', LS_LV = 'ffxiv_roulette_lv', LS_MSQ = 'ffxiv_msq_at';
  var DB = null, broken = false;
  var mine = new Set(), story = new Set();      // 自己勾的、主線進度推出來的
  var S = { r: 0, left: false, lv: 0 };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function short(r) { return r.name.replace(/^隨機任務：/, ''); }
  function has(id) { return mine.has(id) || story.has(id); }

  function readMine() {
    broken = false;
    var raw = localStorage.getItem(LS);
    if (!raw) { mine = new Set(); return; }
    try {
      var a = JSON.parse(raw);
      if (!Array.isArray(a)) throw 0;
      mine = new Set(a.map(Number));
    } catch (e) { broken = true; mine = new Set(); }
  }
  /** 重讀 → 改 → 存；存檔壞掉就不覆蓋 */
  function mark(ids, on) {
    readMine();
    if (broken) { warn('存檔讀不出來，沒有更動。請先到首頁匯出備份再清除「' + LS + '」。'); return; }
    ids.forEach(function (id) { if (on) mine.add(id); else mine.delete(id); });
    try { localStorage.setItem(LS, JSON.stringify(Array.from(mine).sort(function (a, b) { return a - b; }))); }
    catch (e) { warn('瀏覽器存不進去，這次的勾選不會留下來。'); }
  }
  function warn(t) { if (window.Toast) window.Toast.show(t); }

  // ── 一種隨機任務現在的狀況 ─────────────────────────
  function stat(r) {
    var open = r.pool.filter(has);
    return { open: open.length, draw: open.filter(function (id) { return !S.lv || DB.duties[id][1] <= S.lv; }).length, left: r.pool.length - open.length };
  }
  function stateText(r) {
    var n = r.pool.length, s = stat(r);
    if (S.lv && S.lv < r.lv) return ['Lv' + r.lv + ' 才能排', ''];
    if (!mine.size && !story.size) {
      var here = S.lv ? r.pool.filter(function (id) { return DB.duties[id][1] <= S.lv; }).length : n;
      return [here === n ? n + ' 個副本' : 'Lv' + S.lv + ' 打得到 ' + here + '／' + n + ' 個', ''];
    }
    if (r.need === 'all' && s.left) return ['還差 ' + s.left + ' 個沒解鎖，不能排', 'warn'];
    if (r.need === 2 && s.open < 2) return ['再解鎖 ' + (2 - s.open) + ' 個才能排', 'warn'];
    if (!s.open) return ['一個都還沒解鎖', 'warn'];
    return ['會抽到 ' + s.draw + ' 個' + (s.left ? '，' + s.left + ' 個沒解鎖' : ''), 'ok'];
  }
  function tomeText(r) {
    return r.tome.map(function (n, i) { return n ? '<span>' + esc(DB.tomes[i].replace(/^亞拉戈|神典石$/g, '')) + ' ' + n + '</span>' : ''; }).filter(Boolean).join('・') || '沒有神典石';
  }
  function needText(r) {
    return ['Lv' + r.lv, r.il && '品級 ' + r.il, r.need === 'all' && '要全部解鎖', r.need === 2 && '解鎖 2 個以上'].filter(Boolean).join('・');
  }

  function cardsHtml() {
    return DB.roulettes.map(function (r) {
      var t = stateText(r);
      return '<button type="button" class="card" data-r="' + r.id + '" aria-pressed="' + (r.id === S.r) + '"><span class="cn">' + esc(short(r)) + '</span>' +
        '<span class="ct">' + tomeText(r) + '</span><span class="cs">' + needText(r) + '</span><span class="st ' + t[1] + '">' + t[0] + '</span></button>';
    }).join('');
  }

  function questHtml(d) {
    if (d.length < 5) return '<span class="dim">資料裡沒有解鎖任務</span>';
    var q = d[3] ? 'id=' + d[3] : 'q=' + encodeURIComponent(d[4]);
    return '<a href="../quest-finder/?' + q + '">' + esc(d[4]) + '</a> <span class="dim">Lv' + d[5] + '</span>';
  }
  function rowHtml(id) {
    var d = DB.duties[id], on = has(id), auto = story.has(id);
    return '<li class="du' + (on ? ' on' : '') + (S.lv && d[1] > S.lv ? ' high' : '') + '" data-id="' + id + '">' +
      '<label><input type="checkbox"' + (on ? ' checked' : '') + (auto ? ' disabled' : '') + '><span>' + esc(d[0]) + (auto ? ' <span class="dim">主線已過</span>' : '') + '</span></label>' +
      '<span class="lv">Lv' + d[1] + (d[2] ? '・品級 ' + d[2] : '') + '</span><span class="qu">' + questHtml(d) + '</span>' +
      '<a class="go" href="../duty-codex/?id=duty:' + id + '" aria-label="' + esc(d[0]) + '的副本圖鑑">副本圖鑑</a></li>';
  }
  function detailHtml() {
    var r = DB.roulettes.find(function (x) { return x.id === S.r; });
    if (!r) return '';
    var list = S.left ? r.pool.filter(function (id) { return !has(id); }) : r.pool, s = stat(r);
    return '<div class="dh"><h2>' + esc(r.name) + ' <span>' + s.open + '／' + r.pool.length + ' 已解鎖</span></h2>' +
      '<div class="acts"><button type="button" class="chip" id="leftBtn" aria-pressed="' + S.left + '">只看沒解鎖的</button>' +
      (s.left ? '<button type="button" class="chip" id="allBtn">全部勾成已解鎖</button>' : r.pool.some(function (id) { return mine.has(id); }) ? '<button type="button" class="chip" id="noneBtn">清掉這一種的勾選</button>' : '') + '</div></div>' +
      (list.length ? '<ul class="dus">' + list.map(rowHtml).join('') + '</ul>' : '<p class="empty">全部都解鎖了</p>');
  }

  function render() {
    $('cards').innerHTML = cardsHtml();
    $('out').innerHTML = detailHtml();
    var n = story.size;
    $('msq').innerHTML = n ? '主線進度頁記到的位置已經開了其中 ' + n + ' 個副本，直接算已解鎖。' : '主線開的副本可以從<a href="../msq/">主線進度</a>自動帶入：在那頁選目前做到的任務就好。';
    sync();
  }
  function sync() {
    var p = new URLSearchParams();
    if (S.r !== DB.roulettes[0].id) p.set('r', S.r);
    if (S.left) p.set('left', '1');
    var qs = p.toString();
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : ''));
  }

  /** 主線進度 → 已經開了的副本。沒用過那一頁就不載主線資料 */
  function readStory() {
    var at = +localStorage.getItem(LS_MSQ);
    story = new Set();
    if (!at) return Promise.resolve();
    return fetch('../../data/msq.json').then(function (r) { return r.ok ? r.json() : null; }).then(function (m) {
      if (!m) return;
      var pos = {};
      m.data.forEach(function (q, i) { pos[q.id] = i; });
      if (pos[at] == null) return;
      Object.keys(DB.duties).forEach(function (id) { var q = DB.duties[id][3]; if (q && pos[q] <= pos[at]) story.add(+id); });
    }).catch(function () { /* 主線資料載不到：只用自己勾的 */ });
  }

  // ── 事件 ───────────────────────────────────────────
  $('cards').addEventListener('click', function (e) {
    var b = e.target.closest('[data-r]');
    if (!b) return;
    S.r = +b.dataset.r;
    render();
    $('cards').querySelector('[data-r="' + S.r + '"]').focus({ preventScroll: true });
    if (window.matchMedia && window.matchMedia('(max-width: 700px)').matches) $('out').scrollIntoView({ block: 'start' });
  });
  $('out').addEventListener('change', function (e) {
    var li = e.target.closest('[data-id]');
    if (!li) return;
    var id = +li.dataset.id;
    mark([id], e.target.checked);
    render();
    var el = $('out').querySelector('[data-id="' + id + '"] input');       // 重畫過，焦點還給同一列
    if (el) el.focus({ preventScroll: true });
  });
  $('out').addEventListener('click', function (e) {
    var b = e.target.closest('button'), r = DB.roulettes.find(function (x) { return x.id === S.r; });
    if (!b) return;
    if (b.id === 'leftBtn') S.left = !S.left;
    if (b.id === 'allBtn') mark(r.pool.filter(function (id) { return !story.has(id); }), true);
    if (b.id === 'noneBtn') mark(r.pool, false);
    render();
    var el = $(b.id) || $('leftBtn'); if (el) el.focus({ preventScroll: true });
  });
  $('lvIn').addEventListener('input', function () {
    var v = Math.floor(Number(this.value));
    S.lv = v >= 1 && v <= 100 ? v : 0;
    try { if (S.lv) localStorage.setItem(LS_LV, S.lv); else localStorage.removeItem(LS_LV); } catch (e) { /* 只是下次不記得 */ }
    render();
  });
  window.addEventListener('storage', function (e) { if (DB && (!e.key || e.key === LS || e.key === LS_MSQ)) { readMine(); readStory().then(render); } });
  window.addEventListener('pageshow', function (e) { if (DB && e.persisted) { readMine(); readStory().then(render); } });

  // ── 載入 ───────────────────────────────────────────
  fetch('../../data/roulettes.json').then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (db) {
    DB = db;
    var p = new URLSearchParams(location.search), want = +p.get('r');
    S.r = DB.roulettes.some(function (r) { return r.id === want; }) ? want : DB.roulettes[0].id;
    S.left = p.get('left') === '1';
    var lv = +localStorage.getItem(LS_LV);
    S.lv = lv >= 1 && lv <= 100 ? lv : 0;
    $('lvIn').value = S.lv || '';
    readMine();
    render();
    if (broken) warn('解鎖紀錄讀不出來，先當成沒有勾過。');
    return readStory().then(function () { if (story.size) render(); });
  }).catch(function (e) { $('out').innerHTML = '<p class="empty">載入失敗：' + esc(e.message) + '。重新整理再試一次。</p>'; });
})();
