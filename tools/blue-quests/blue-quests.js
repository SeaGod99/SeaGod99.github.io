// blue-quests.js — 藍色任務清單（/tools/blue-quests/）。資料是 data/blue-quests.json（scripts/build-blue-quests.mjs）。
//
// 存檔：ffxiv_blue_quests＝自己勾「做過了」的任務 id（數字陣列；中間的一般任務也存這裡）。
// 不寫進存檔、每次重算的：
//   主線做到哪（主線進度頁的 ffxiv_msq_at，含那個任務本身）
//   做過某個任務 → 它的前置一定也做過
//   隨機任務頁勾了已解鎖的副本、風脈泉頁勾了的任務型風脈泉 → 對應的任務做過了
// 網址：st=狀態（now／chain／msq／done／all）、k=種類、s=lv／place（照等級、照接取地點；預設照種類）、q=搜尋。
(function () {
  'use strict';

  var LS = 'ffxiv_blue_quests', LS_MSQ = 'ffxiv_msq_at', LS_DUTY = 'ffxiv_duty_unlocked', LS_WIND = 'ffxiv_aether_currents_unlocked';
  var PAGE = 80;
  var KINDS = [['', '全部'], ['duty', '開副本'], ['func', '功能'], ['wind', '風脈泉'], ['tribe', '友好部族'], ['role', '職能任務'], ['job', '職業'], ['other', '其他']];
  var STATES = [['now', '可以接'], ['chain', '前面還有任務'], ['msq', '主線還沒到'], ['done', '做過了'], ['all', '全部']];
  var DB = null, Q = {}, pos = {}, names = {}, at = -1, broken = false;
  var mine = new Set(), done = new Set(), st = {};
  var S = { st: 'now', k: '', s: '', q: '', n: PAGE };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fold(s) { return window.SGT_fold ? window.SGT_fold(s) : String(s == null ? '' : s).toLowerCase(); }
  function warn(t) { if (window.Toast) window.Toast.show(t); }
  function readList(key) { try { var a = JSON.parse(localStorage.getItem(key)); return Array.isArray(a) ? a : []; } catch (e) { return []; } }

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
  function mark(id, on) {
    readMine();
    if (broken) { warn('存檔讀不出來，沒有更動。請先到首頁匯出備份再清除「' + LS + '」。'); return; }
    if (on) mine.add(id); else mine.delete(id);
    try { localStorage.setItem(LS, JSON.stringify(Array.from(mine).sort(function (a, b) { return a - b; }))); }
    catch (e) { warn('瀏覽器存不進去，這次的勾選不會留下來。'); }
  }

  // ── 每個任務現在的狀況 ─────────────────────────────
  function isMsq(id) { return pos[id] != null; }
  function ok(id) { return isMsq(id) ? pos[id] <= at : done.has(id); }
  function open(o) {
    if (!o.p) return true;
    return o.any ? o.p.some(ok) : o.p.every(ok);
  }
  /** 前面還卡著的：回傳 {n: 還要先做幾個, q: 現在就能做的那一個} */
  function blocker(o) {
    var seen = new Set(), first = null;
    (function walk(x) {
      var left = (x.p || []).filter(function (p) { return !isMsq(p) && !done.has(p) && Q[p]; });
      if (x.any) left = left.slice(0, 1);
      left.forEach(function (p) {
        if (seen.has(p)) return;
        seen.add(p);
        if (!first && open(Q[p])) first = Q[p];
        walk(Q[p]);
      });
    })(o);
    return { n: seen.size, q: first };
  }
  function recompute() {
    done = new Set(mine);
    var duty = new Set(readList(LS_DUTY).map(Number)), wind = new Set(readList(LS_WIND).map(String));
    DB.data.forEach(function (o) {
      (o.u || []).forEach(function (u) { if ((u[0] === 'duty' && duty.has(u[2])) || (u[0] === 'wind' && u[2] && wind.has('ac:' + u[2]))) done.add(o.id); });
    });
    // 往前推：前置只有一個，或「全部都要」的，才確定做過
    var todo = Array.from(done);
    while (todo.length) {
      var x = Q[todo.pop()];
      if (!x || !x.p || (x.any && x.p.length > 1)) continue;
      x.p.forEach(function (p) { if (!isMsq(p) && !done.has(p)) { done.add(p); todo.push(p); } });
    }
    st = {};
    DB.data.forEach(function (o) {
      st[o.id] = done.has(o.id) ? 'done'
        : (o.x || []).some(function (x) { return done.has(x); }) ? 'gone'
          : o.m && !ok(o.m) ? 'msq' : open(o) ? 'now' : 'chain';
    });
  }

  // ── 畫面 ───────────────────────────────────────────
  function placeOf(o) { return o.at ? DB.places[o.at[0]].split('|')[1] : ''; }
  function genreOf(o) { return o.t ? DB.tribes[o.t].split('：')[0] : o.g != null ? DB.genres[o.g] : ''; }
  function questLink(id, name) { return '<a href="../quest-finder/?id=' + id + '">' + esc(name) + '</a>'; }

  function unlockHtml(o) {
    var out = (o.u || []).map(function (u) {
      var n = esc(u[1]);
      if (u[0] === 'duty') return '副本 <a href="../duty-codex/?id=duty:' + u[2] + '">' + n + '</a>';
      if (u[0] === 'sys') return '功能 ' + (u[2] ? '<a href="../..' + esc(u[2]) + '">' + n + '</a>' : n);
      if (u[0] === 'job') return '職業 ' + n;
      if (u[0] === 'wind') return u[1] ? '<a href="../aether-currents/">風脈泉</a>（' + n + '）' : '<a href="../aether-currents/">風脈泉</a>';
      if (u[0] === 'emote') return '表情 <a href="../../collections/emotes/?id=id:' + u[2] + '">' + n + '</a>';
      if (u[0] === 'tribe') return '友好部族 <a href="../beast-tribes/?tribe=' + u[2] + '">' + n + '</a>';
      if (u[0] === 'act') return '技能 ' + n;
      return n;
    });
    if (out.length) return '<span class="un">開啟' + out.join('、') + '</span>';
    if (o.to) return '<span class="un dim">做下去會開 ' + esc(o.to[0]) + '</span>';
    return '';
  }
  function condHtml(o) {
    var c = [];
    if (o.c != null) c.push(DB.cats[o.c]);
    if (o.t && o.tr) c.push('友好度「' + DB.ranks[o.tr] + '」');
    if (o.d) c.push('先通關 ' + DB.duties[o.d]);
    return c.length ? '<span class="cd">要 ' + esc(c.join('、')) + '</span>' : '';
  }
  function stateHtml(o) {
    var s = st[o.id];
    if (s === 'msq') return '<span class="why">主線做完 ' + questLink(o.m, names[o.m]) + ' 之後</span>';
    if (s === 'gone') return '<span class="why">已經接了另一個，這個不能接</span>';
    if (s !== 'chain') return '';
    var b = blocker(o);
    if (!b.q) return '<span class="why">前面還有 ' + b.n + ' 個任務</span>';
    return '<span class="why">' + (b.n > 1 ? '前面還有 ' + b.n + ' 個任務，' : '') + '先做 ' + questLink(b.q.id, b.q.n) + '<button type="button" class="did" data-did="' + b.q.id + '" aria-label="' + esc(b.q.n) + '做過了">做過了</button></span>';
  }
  function rowHtml(o) {
    var auto = done.has(o.id) && !mine.has(o.id), p = placeOf(o), g = genreOf(o);
    return '<li class="q' + (done.has(o.id) ? ' on' : '') + '" data-id="' + o.id + '">' +
      '<label><input type="checkbox"' + (done.has(o.id) ? ' checked' : '') + (auto ? ' disabled' : '') + '><span class="nm">' + esc(o.n) + '</span><span class="lv">Lv' + o.lv + '</span></label>' +
      '<div class="mid">' + unlockHtml(o) + condHtml(o) + stateHtml(o) + (auto ? '<span class="why">從其他紀錄推得做過了</span>' : '') + '</div>' +
      '<div class="pl">' + (p ? '<span>' + esc(p) + ' <span class="xy">(' + o.at[1] + ', ' + o.at[2] + ')</span></span>' : '') +
      '<span class="dim">' + esc([o.np != null ? DB.npcs[o.np] : '', g].filter(Boolean).join('・')) + '</span></div>' +
      '<a class="go" href="../quest-finder/?id=' + o.id + '" aria-label="' + esc(o.n) + '的任務詳情">詳情</a></li>';
  }

  function hay(o) {
    if (!o._h) o._h = fold([o.n, placeOf(o), genreOf(o), o.np != null ? DB.npcs[o.np] : '', o.to ? o.to[0] : ''].concat((o.u || []).map(function (u) { return u[1]; })).join(' '));
    return o._h;
  }
  function inState(o, s) { return s === 'all' || st[o.id] === s || (s === 'done' && st[o.id] === 'gone'); }
  function pool() {
    var words = fold(S.q.trim()).split(/\s+/).filter(Boolean);
    return DB.data.filter(function (o) { return (!S.k || o.k === S.k) && words.every(function (w) { return hay(o).indexOf(w) >= 0; }); });
  }
  function sorted(list) {
    var l = list.slice();
    var kind = function (o) { return KINDS.findIndex(function (k) { return k[0] === o.k; }); };
    if (S.s === 'place') l.sort(function (a, b) { return (a.at ? a.at[0] : 1e4) - (b.at ? b.at[0] : 1e4) || a.lv - b.lv || a.id - b.id; });
    else if (S.st === 'msq') l.sort(function (a, b) { return pos[a.m] - pos[b.m] || a.id - b.id; });
    else if (!S.s) l.sort(function (a, b) { return kind(a) - kind(b) || a.lv - b.lv || a.id - b.id; });
    return l;
  }
  /** 清單裡的小標題：照地點排＝地圖、照種類排＝種類；其他排法沒有 */
  function headOf(o) {
    if (S.s === 'place') return placeOf(o) || '沒有接取地點的資料';
    if (S.s || S.k || S.st === 'msq') return null;
    return KINDS.find(function (k) { return k[0] === o.k; })[1];
  }
  function emptyHtml(all) {
    if (S.q || S.k) {
      var n = all.length;
      return n ? '這個狀態裡沒有符合的，其他狀態有 ' + n + ' 個。<button type="button" class="chip" id="toAll">看全部狀態</button>' : '找不到符合的任務。';
    }
    return S.st === 'now' ? '現在沒有可以接的，先把主線往前推。' : S.st === 'done' ? '還沒有勾過任何任務。' : '沒有任務在這個狀態。';
  }

  function render() {
    var all = pool(), list = sorted(all.filter(function (o) { return inState(o, S.st); })), cur = null;
    $('msq').innerHTML = at >= 0 ? '主線做到「' + esc(names[$('msq').dataset.at] || '') + '」。<a href="../msq/">改進度</a>'
      : '<strong>先告訴這一頁主線做到哪</strong>：到<a href="../msq/">主線進度</a>選目前做到的任務，回來就會算出哪些可以接。';
    $('states').innerHTML = STATES.map(function (s) {
      var n = all.filter(function (o) { return inState(o, s[0]); }).length;
      return '<button type="button" class="tab" data-st="' + s[0] + '" aria-pressed="' + (S.st === s[0]) + '">' + s[1] + ' <b>' + n + '</b></button>';
    }).join('');
    $('kinds').innerHTML = KINDS.map(function (k) { return '<button type="button" class="chip" data-k="' + k[0] + '" aria-pressed="' + (S.k === k[0]) + '">' + k[1] + '</button>'; }).join('');
    $('out').innerHTML = list.length ? '<ul class="qs">' + list.slice(0, S.n).map(function (o) {
      var h = headOf(o), head = h && h !== cur ? '<li class="hd"><h2>' + esc(h) + '</h2></li>' : '';
      cur = h;
      return head + rowHtml(o);
    }).join('') + '</ul>' + (list.length > S.n ? '<button type="button" class="more" id="more">再顯示 ' + Math.min(PAGE, list.length - S.n) + ' 個（還有 ' + (list.length - S.n) + '）</button>' : '') : '<p class="empty">' + emptyHtml(all) + '</p>';
    sync();
  }
  function sync() {
    var p = new URLSearchParams();
    if (S.st !== 'now') p.set('st', S.st);
    if (S.k) p.set('k', S.k);
    if (S.s) p.set('s', S.s);
    if (S.q.trim()) p.set('q', S.q.trim());
    var qs = p.toString();
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : ''));
  }
  function readAll() {
    readMine();
    var a = +localStorage.getItem(LS_MSQ);
    at = pos[a] != null ? pos[a] : -1;
    $('msq').dataset.at = a;
    recompute();
  }

  // ── 事件 ───────────────────────────────────────────
  $('states').addEventListener('click', function (e) {
    var b = e.target.closest('[data-st]');
    if (!b) return;
    S.st = b.dataset.st; S.n = PAGE; render();
    $('states').querySelector('[data-st="' + S.st + '"]').focus({ preventScroll: true });
  });
  $('kinds').addEventListener('click', function (e) {
    var b = e.target.closest('[data-k]');
    if (!b) return;
    S.k = b.dataset.k; S.n = PAGE; render();
    $('kinds').querySelector('[data-k="' + S.k + '"]').focus({ preventScroll: true });
  });
  $('sort').addEventListener('change', function () { S.s = this.value; S.n = PAGE; render(); });
  $('q').addEventListener('input', function () { S.q = this.value; S.n = PAGE; render(); });

  /** 勾了之後那一列會離開目前的清單：先算好下一列，重畫後把焦點放過去 */
  function act(id, on, li) {
    var next = li && (li.nextElementSibling || li.previousElementSibling), nid = next && next.dataset.id, name = Q[id].n;
    mark(id, on); recompute(); render();
    if (on && !broken && window.Toast && window.Toast.action) {
      window.Toast.action('「' + name + '」記成做過了', { label: '復原', key: 'blue-undo', onClick: function () { mark(id, false); recompute(); render(); } });
    }
    var self = $('out').querySelector('[data-id="' + (li ? li.dataset.id : id) + '"] input'), el = self || (nid && $('out').querySelector('[data-id="' + nid + '"] input'));
    if (el) el.focus({ preventScroll: true });
  }
  $('out').addEventListener('change', function (e) {
    var li = e.target.closest('[data-id]');
    if (li) act(+li.dataset.id, e.target.checked, li);
  });
  $('out').addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.did) act(+b.dataset.did, true, b.closest('[data-id]'));
    if (b.id === 'more') {
      var from = S.n;
      S.n += PAGE; render();
      var el = $('out').querySelectorAll('.q')[from]; if (el) el.querySelector('input').focus({ preventScroll: true });
    }
    if (b.id === 'toAll') { S.st = 'all'; render(); $('states').querySelector('[data-st="all"]').focus({ preventScroll: true }); }
  });
  function again() { if (DB) { readAll(); render(); } }
  window.addEventListener('storage', function (e) { if (!e.key || [LS, LS_MSQ, LS_DUTY, LS_WIND].indexOf(e.key) >= 0) again(); });
  window.addEventListener('pageshow', function (e) { if (e.persisted) again(); });

  // ── 載入 ───────────────────────────────────────────
  function get(f) { return fetch('../../data/' + f).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }); }
  Promise.all([get('blue-quests.json'), get('msq.json')]).then(function (r) {
    DB = r[0];
    r[1].data.forEach(function (q, i) { pos[q.id] = i; names[q.id] = q.name; });
    DB.data.concat(DB.aux).forEach(function (o) { Q[o.id] = o; });
    var p = new URLSearchParams(location.search), has = function (l, v) { return l.some(function (x) { return x[0] === v; }); };
    readAll();
    // 還沒設主線進度的人預設看全部，不然第一眼只有零星幾個
    S.st = has(STATES, p.get('st')) ? p.get('st') : at < 0 && !p.get('st') ? 'all' : 'now';
    S.k = has(KINDS, p.get('k')) ? p.get('k') : '';
    S.s = ['lv', 'place'].indexOf(p.get('s')) >= 0 ? p.get('s') : '';
    S.q = p.get('q') || '';
    $('q').value = S.q; $('sort').value = S.s;
    render();
    if (broken) warn('做過的紀錄讀不出來，先當成沒有勾過。');
  }).catch(function (e) { $('out').innerHTML = '<p class="empty">載入失敗：' + esc(e.message) + '。重新整理再試一次。</p>'; });

  var keys = [{ keys: 's', label: '聚焦搜尋框', run: function () { $('q').focus(); $('q').select(); } }];
  if (window.SGT_SHORTCUTS) window.SGT_SHORTCUTS.register(keys);
  else (window.SGT_SHORTCUTS_PENDING = window.SGT_SHORTCUTS_PENDING || []).push(keys);
})();
