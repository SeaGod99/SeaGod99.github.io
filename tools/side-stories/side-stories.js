// side-stories.js — 支線故事清單（/tools/side-stories/）。資料是 data/side-stories.json（scripts/build-side-stories.mjs）。
//
// 存檔：ffxiv_blue_quests＝做過的任務 id，和藍色任務清單同一份（那邊勾了這裡就算，反過來也是）。
//   勾一集只存那一集；前面的、要先看的別條故事是每次推算的，不寫進去。
//   取消一集＝退回到那一集之前：那一集和接在它後面的都拿掉，換成存它的前一集。
//   從別條故事、隨機任務頁的副本、風脈泉頁推得的不能在這裡取消。
// 主線做到哪讀主線進度頁的 ffxiv_msq_at；收藏有沒有走 CollectionOwned。
// 網址：st=狀態（now／ing／later／done／all）、k=種類、s=lv／long／short、miss=1、q=搜尋、
//   id=故事（或故事裡任何一個任務）的任務 id，會展開並捲過去。
(function () {
  'use strict';

  var LS = 'ffxiv_blue_quests', LS_MSQ = 'ffxiv_msq_at', LS_DUTY = 'ffxiv_duty_unlocked', LS_WIND = 'ffxiv_aether_currents_unlocked';
  var PAGE = 40;
  var KINDS = [['', '全部'], ['chron', '編年史'], ['series', '系列故事'], ['zone', '各地支線'], ['tribe', '友好部族'], ['relic', '武器強化'], ['content', '特殊內容'], ['craft', '製作採集']];
  var STATES = [['now', '可以開始'], ['ing', '看到一半'], ['later', '還不能看'], ['done', '看完了'], ['all', '全部']];
  var SORTS = ['lv', 'long', 'short'];
  var DB = null, ST = {}, node = {}, pos = {}, names = {}, at = -1, broken = false;
  var mine = new Set(), done = {}, fixed = {}, info = {}, own = null, last = 0, seenSign = '';
  var S = { st: 'now', k: '', s: '', q: '', miss: false, n: PAGE, id: 0, pin: 0 };      // pin＝剛打開的那條：勾了之後狀態變了，也先留在原來的清單裡

  function $(id) { return document.getElementById(id); }
  function esc(s) { return window.SGT_esc(s); }
  function warn(t) { if (window.Toast) window.Toast.show(t); }
  function readList(key) { try { var a = JSON.parse(localStorage.getItem(key)); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function ids(e) { return Array.isArray(e.i) ? e.i : [e.i]; }

  function readMine() {
    broken = false; mine = new Set();
    var raw = localStorage.getItem(LS);
    if (!raw) return;
    try {
      var a = JSON.parse(raw);
      if (!Array.isArray(a)) throw 0;
      mine = new Set(a.map(Number));
    } catch (e) { broken = true; }
  }
  /** 重讀 → 改 → 存；存檔壞掉就不覆蓋。回傳有沒有存成 */
  function change(add, del) {
    readMine();
    if (broken) { warn('存檔讀不出來，沒有更動。請先到首頁匯出備份再清除「' + LS + '」。'); return false; }
    del.forEach(function (i) { mine.delete(i); });
    add.forEach(function (i) { mine.add(i); });
    return save();
  }
  function save() {
    try { localStorage.setItem(LS, JSON.stringify(Array.from(mine).sort(function (a, b) { return a - b; }))); return true; }
    catch (e) { warn('瀏覽器存不進去，這次的勾選不會留下來。'); return false; }
  }

  // ── 每一集看過了沒 ─────────────────────────────────
  // 每一集一個節點，鍵是「故事 id.第幾集」；k＝同一條故事裡的前置，far＝別條故事的前置
  function key(s, i) { return s.id + '.' + i; }
  function build() {
    DB.data.forEach(function (s) {
      ST[s.id] = s;
      s.e.forEach(function (e, i) {
        var pre = e.p || (i ? [i - 1] : []);
        node[key(s, i)] = { s: s, i: i, e: e, pre: pre.map(function (p) { return key(s, p); }), any: !!e.any && pre.length > 1, far: (e.a || []).map(function (a) { return a[0] + '.' + (a[1] - 1); }), kids: [] };
      });
    });
    Object.keys(node).forEach(function (k) { node[k].pre.forEach(function (p) { node[p].kids.push(k); }); });
  }
  /** 從這幾集往前推：前置只有一個，或「全部都要」的，才確定看過 */
  function back(list, far) {
    var out = {}, todo = list.slice();
    while (todo.length) {
      var k = todo.pop();
      if (out[k]) continue;
      out[k] = 1;
      var n = node[k];
      if (!n.any) todo = todo.concat(n.pre);
      if (far) todo = todo.concat(n.far);
    }
    return out;
  }
  function recompute() {
    seenSign = sign();
    var duty = new Set(readList(LS_DUTY).map(Number)), wind = new Set(readList(LS_WIND).map(String));
    var self = [], other = [];
    Object.keys(node).forEach(function (k) {
      var n = node[k];
      if (ids(n.e).some(function (i) { return mine.has(i); })) self.push(k);
      if ((n.e.u || []).some(function (u) { return (u[0] === 'duty' && duty.has(u[2])) || (u[0] === 'wind' && u[2] && wind.has('ac:' + u[2])); })) other.push(k);
    });
    done = back(self.concat(other), true);
    // 不能在這裡取消的：別頁勾的，或後面的故事看過了、這裡一定也看過
    var from = other.slice();
    Object.keys(done).forEach(function (k) { from = from.concat(node[k].far); });
    fixed = back(from, true);
    own = window.CollectionOwned.snapshot();
    info = {};
    DB.data.forEach(function (s) {
      var n = s.e.filter(function (e, i) { return done[key(s, i)]; }).length, e0 = s.e[0], next = -1;
      for (var i = 0; i < s.e.length && next < 0; i++) if (!done[key(s, i)] && ready(node[key(s, i)])) next = i;
      var st = n === s.e.length ? 'done' : n ? 'ing' : locked(e0) || farLeft(node[key(s, 0)]).length ? 'later' : 'now';
      info[s.id] = { n: n, next: next, st: st, miss: (s.w || []).some(function (w) { return !own.has(DB.cols[w[0]].sk, w[1]); }) };
    });
  }
  function ready(n) { return n.any ? n.pre.some(function (p) { return done[p]; }) : n.pre.every(function (p) { return done[p]; }); }
  function locked(e) { return !!e.m && !(pos[e.m] <= at); }
  function farLeft(n) { return (n.e.a || []).filter(function (a) { return !done[a[0] + '.' + (a[1] - 1)]; }); }

  // ── 畫面 ───────────────────────────────────────────
  function place(e) { return e.at ? DB.places[e.at[0]].split('|') : null; }
  function storyLink(id, n) {
    var s = ST[id];
    return '「<a href="?id=' + id + '" data-go="' + id + '">' + esc(s.n) + '</a>」' + (n < s.e.length ? '到第 ' + n + ' 集' : '');
  }
  /** 這一集之前還要做什麼 */
  function condHtml(s, i) {
    var e = s.e[i], out = [], far = farLeft(node[key(s, i)]);
    if (locked(e)) out.push('主線做完 ' + window.SGT_quest(e.m, names[e.m]) + ' 之後');
    if (far.length) out.push('先看' + far.map(function (a) { return storyLink(a[0], a[1]); }).join('、'));
    if (e.r) out.push('先做 ' + e.r.map(function (r) { return window.SGT_quest(r[0], r[1]); }).join('、'));
    if (e.tr) out.push('友好度「' + esc(DB.ranks[e.tr]) + '」');
    if (e.d) out.push('先通關 ' + esc(DB.duties[e.d]));
    return out;
  }
  function wonHtml(s, all) {
    if (!s.w) return '';
    var l = all ? s.w : s.w.slice(0, 4);
    return '<p class="won">會拿到 ' + l.map(function (w) {
      var c = DB.cols[w[0]], has = own.has(c.sk, w[1]);
      return '<a class="' + (has ? 'has' : '') + '" href="../../' + c.p + '?id=' + encodeURIComponent(window.CollectionOwned.firstKey(w[1])) + '">' + c.lb + ' ' + esc(w[2]) + (has ? ' ✓ 已有' : '') + '</a>';
    }).join('') + (l.length < s.w.length ? '還有 ' + (s.w.length - l.length) + ' 個' : '') + '</p>';
  }
  function epHtml(s, e, i) {
    var k = key(s, i), on = !!done[k], fix = !!fixed[k], p = place(e), nx = info[s.id].next === i, prev = i ? s.e[i - 1].lv : s.lv;
    var u = (e.u || []).filter(function (x) { return x[0] === 'duty' || x[0] === 'sys' || x[0] === 'emote' && !s.w; }).map(function (x) {
      return x[0] === 'duty' ? '開副本 <a href="../duty-codex/?id=duty:' + x[2] + '">' + esc(x[1]) + '</a>' : x[0] === 'sys' ? '開啟' + (x[2] ? '<a href="../..' + esc(x[2]) + '">' + esc(x[1]) + '</a>' : esc(x[1])) : '';
    }).filter(Boolean), c = on ? [] : condHtml(s, i);
    var mid = u.concat(c.length ? ['<span class="cd">' + c.join('、') + '</span>'] : [], ids(e).length > 1 ? ['三個軍隊各一個，做自己的那個'] : [], fix ? ['從別的紀錄推得看過了'] : []);
    return '<li class="e' + (on ? ' on' : '') + (nx ? ' next' : '') + '" data-i="' + i + '"><label><input type="checkbox"' + (on ? ' checked' : '') + (fix ? ' disabled' : '') + ' aria-label="第 ' + (i + 1) + ' 集 ' + esc(e.n) + ' 看過了"><span class="no">' + (i + 1) + '</span><span class="nm">' + esc(e.n) + '</span></label>' +
      '<div class="mid">' + mid.join('<br>') + '</div>' +
      '<div class="pl">' + (p ? '<b>' + esc(p[1]) + '</b> <span class="xy">(' + e.at[1] + ', ' + e.at[2] + ')</span>' : '') + (e.np != null ? (p ? '・' : '') + esc(DB.npcs[e.np]) : '') + (e.lv > 1 && e.lv > prev ? '・Lv' + e.lv : '') + '</div>' +
      '<a class="go" href="../quest-finder/?id=' + ids(e)[0] + '" aria-label="' + esc(e.n) + '的任務詳情">詳情</a></li>';
  }
  function storyHtml(s) {
    var o = info[s.id], e0 = s.e[0], p = place(e0), open = S.id === s.id, N = s.e.length;
    var meta = ['<b>' + N + ' 集</b>', 'Lv' + s.lv];
    if (s.c != null) meta.push(esc(DB.cats[s.c]));
    if (p) meta.push('從 ' + esc(p[1]) + ' <span class="xy">(' + e0.at[1] + ', ' + e0.at[2] + ')</span>' + (e0.np != null ? ' 的' + esc(DB.npcs[e0.np]) : '') + '開始');
    else if (e0.np != null) meta.push('從 ' + esc(DB.npcs[e0.np]) + ' 開始');
    var c = o.st === 'now' || o.st === 'later' ? condHtml(s, 0) : o.st === 'ing' && o.next >= 0 ? condHtml(s, o.next) : [];
    return '<article class="s" id="s' + s.id + '" data-id="' + s.id + '"><div><h3>' + esc(s.n) + '</h3>' +
      '<p class="meta">' + meta.join('・') + '</p><p class="it">' + esc(s.it) + '</p>' + wonHtml(s, open) +
      (c.length ? '<p class="cond' + (o.st === 'now' ? ' dim' : '') + '">' + (o.st === 'ing' ? '下一集要' : '要') + c.join('、') + '</p>' : '') + '</div>' +
      '<div class="side">' + (o.st === 'done' ? '<span class="n ok">✓ 看完了</span>' : o.st === 'ing' ? '<span class="n">看到第 ' + (o.next > 0 ? o.next : o.n) + ' 集，共 ' + N + ' 集</span><div class="meter" aria-hidden="true"><i style="width:' + Math.round(o.n / N * 100) + '%"></i></div>' : '') +
      '<button type="button" class="btn" data-open aria-expanded="' + open + '" aria-label="' + esc(s.n) + '的 ' + N + ' 集">' + (open ? '收起來' : '看 ' + N + ' 集') + '</button></div>' +
      (open ? '<ol class="eps">' + s.e.map(function (e, i) { return epHtml(s, e, i); }).join('') + '</ol><div class="foot">' +
        (o.st === 'done' ? '' : '<button type="button" class="btn" data-all>整條都看過了</button>') + '</div>' : '') + '</article>';
  }

  function hay(s) {
    if (!s._h) s._h = window.SGT_fold([s.n, s.it, (s.z || []).join(' '), s.c != null ? DB.cats[s.c] : ''].concat(s.e.map(function (e) { var p = place(e); return e.n + ' ' + (e.np != null ? DB.npcs[e.np] : '') + ' ' + (p ? p[1] : '') + ' ' + (e.u || []).map(function (u) { return u[1]; }).join(' '); }), (s.w || []).map(function (w) { return DB.cols[w[0]].lb + ' ' + w[2]; })).join(' '));
    return s._h;
  }
  function pool() {
    var q = window.SGT_fold(S.q.trim());
    return DB.data.filter(function (s) { return (!S.k || s.k === S.k) && (!S.miss || info[s.id].miss) && (!q || window.SGT_match(hay(s), q)); });
  }
  function sorted(l) {
    l = l.slice();
    if (S.s === 'lv') l.sort(function (a, b) { return a.lv - b.lv || a.id - b.id; });
    if (S.s === 'long') l.sort(function (a, b) { return b.e.length - a.e.length || a.lv - b.lv; });
    if (S.s === 'short') l.sort(function (a, b) { return a.e.length - b.e.length || a.lv - b.lv; });
    return l;
  }
  function inState(s, st) { return st === 'all' || info[s.id].st === st; }
  function emptyHtml(all) {
    if (S.q || S.k || S.miss) return all.length ? '這個狀態裡沒有符合的，其他狀態有 ' + all.length + ' 條。<button type="button" class="chip" id="toAll">看全部狀態</button>' : '找不到符合的故事。';
    return { now: '現在沒有可以開始的，先把主線往前推。', ing: '沒有看到一半的故事。', later: '全部都可以看了。', done: '還沒有看完的故事。' }[S.st] || '';
  }
  function render() {
    var all = pool(), list = sorted(all.filter(function (s) { return inState(s, S.st) || s.id === S.pin; })), cur = null;
    $('msq').innerHTML = at >= 0 ? '主線做到「' + esc(names[$('msq').dataset.at] || '') + '」。<a href="../msq/">改進度</a>'
      : '<strong>先告訴這一頁主線做到哪</strong>：到<a href="../msq/">主線進度</a>選目前做到的任務，回來就會算出哪些可以開始。';
    $('states').innerHTML = STATES.map(function (s) {
      return '<button type="button" class="tab" data-st="' + s[0] + '" aria-pressed="' + (S.st === s[0]) + '">' + s[1] + ' <b>' + all.filter(function (x) { return inState(x, s[0]); }).length + '</b></button>';
    }).join('');
    $('kinds').innerHTML = KINDS.map(function (k) { return '<button type="button" class="chip" data-k="' + k[0] + '" aria-pressed="' + (S.k === k[0]) + '">' + k[1] + '</button>'; }).join('');
    $('miss').setAttribute('aria-pressed', S.miss);
    $('out').innerHTML = list.length ? list.slice(0, S.n).map(function (s) {
      var h = S.s || S.k ? null : KINDS.find(function (k) { return k[0] === s.k; })[1], head = h && h !== cur ? '<h2 class="hd">' + h + '</h2>' : '';
      cur = h;
      return head + storyHtml(s);
    }).join('') + (list.length > S.n ? '<button type="button" class="more" id="more">再顯示 ' + Math.min(PAGE, list.length - S.n) + ' 條（還有 ' + (list.length - S.n) + '）</button>' : '') : '<p class="empty">' + emptyHtml(all) + '</p>';
    sync();
    return list;
  }
  /** 只重畫一條（展開、勾選時，其他的不動） */
  function redraw(id) {
    var el = document.getElementById('s' + id);
    if (!el) return;
    var t = document.createElement('div'); t.innerHTML = storyHtml(ST[id]);
    el.replaceWith(t.firstChild);
  }
  function counts() {
    var all = pool();
    STATES.forEach(function (s) { $('states').querySelector('[data-st="' + s[0] + '"] b').textContent = all.filter(function (x) { return inState(x, s[0]); }).length; });
  }
  function sync() {
    var p = new URLSearchParams();
    if (S.st !== 'now') p.set('st', S.st);
    if (S.k) p.set('k', S.k);
    if (S.s) p.set('s', S.s);
    if (S.miss) p.set('miss', 1);
    if (S.q.trim()) p.set('q', S.q.trim());
    if (S.id) p.set('id', S.id);
    window.SGT_query(p);
  }
  function readAll() {
    readMine();
    var a = +localStorage.getItem(LS_MSQ);
    at = pos[a] != null ? pos[a] : -1;
    $('msq').dataset.at = a;
    recompute();
  }

  // ── 事件 ───────────────────────────────────────────
  function press(box, attr, v) { $(box).querySelector('[data-' + attr + '="' + v + '"]').focus({ preventScroll: true }); }
  $('states').addEventListener('click', function (e) { var b = e.target.closest('[data-st]'); if (b) { S.st = b.dataset.st; S.n = PAGE; S.pin = 0; render(); press('states', 'st', S.st); } });
  $('kinds').addEventListener('click', function (e) { var b = e.target.closest('[data-k]'); if (b) { S.k = b.dataset.k; S.n = PAGE; S.pin = 0; render(); press('kinds', 'k', S.k); } });
  $('sort').addEventListener('change', function () { S.s = this.value; S.n = PAGE; render(); });
  $('q').addEventListener('input', function () { S.q = this.value; S.n = PAGE; render(); });
  $('miss').addEventListener('click', function () { S.miss = !S.miss; S.n = PAGE; render(); });

  /** 展開某一條並捲過去；現在的篩選看不到它就清掉篩選 */
  function goTo(id) {
    S.id = S.pin = id;
    var seen = function () { return sorted(pool().filter(function (s) { return inState(s, S.st); })).indexOf(ST[id]); }, i = seen();
    if (i < 0) { S.st = 'all'; S.k = ''; S.q = ''; S.miss = false; $('q').value = ''; i = seen(); }
    S.n = Math.max(S.n, i + 1);
    render();
    var el = document.getElementById('s' + id), top = document.getElementById('sgt-topbar');
    if (!el) return;
    el.style.scrollMarginTop = (top ? top.offsetHeight : 0) + 12 + 'px';
    el.querySelector('[data-open]').focus({ preventScroll: true });
    // 上面的列在畫面外時高度是估的，捲過去才量準，所以對到不動為止
    var want = (top ? top.offsetHeight : 0) + 12, left = 10;
    (function fit() {
      el.scrollIntoView({ block: 'start', behavior: 'instant' });
      if (--left > 0 && window.requestAnimationFrame) window.requestAnimationFrame(function () {
        var room = document.documentElement.scrollHeight - window.innerHeight - window.scrollY;
        if (el.isConnected && Math.abs(el.getBoundingClientRect().top - want) > 2 && room > 2) fit();
      });
    })();
  }
  $('pick').addEventListener('click', function () {
    var l = pool(), can = l.filter(function (s) { return info[s.id].st === 'now' || info[s.id].st === 'ing'; });
    if (!can.length) can = l.filter(function (s) { return info[s.id].st !== 'done'; });
    if (can.length > 1) can = can.filter(function (s) { return s.id !== last; });
    if (!can.length) { warn(l.length ? '這些故事都看完了。' : '找不到符合的故事。'); return; }
    var s = can[Math.floor(Math.random() * can.length)];
    last = s.id;
    if (!inState(s, S.st)) S.st = info[s.id].st;
    goTo(s.id);
  });

  function after(id) { recompute(); redraw(id); counts(); }
  function undo(before) { return function () { readMine(); if (broken) return; mine = new Set(before); save(); recompute(); render(); }; }
  $('out').addEventListener('change', function (ev) {
    var li = ev.target.closest('.e'), art = ev.target.closest('.s');
    if (!li) return;
    var s = ST[+art.dataset.id], i = +li.dataset.i, n = node[key(s, i)];
    if (ev.target.checked) change([ids(n.e)[0]], []);
    else {
      // 這一集和接在後面的拿掉，換成存它的前一集
      var gone = [], todo = [key(s, i)], seen = {};
      while (todo.length) { var k = todo.pop(); if (seen[k]) continue; seen[k] = 1; gone = gone.concat(ids(node[k].e)); todo = todo.concat(node[k].kids); }
      // 後面拿掉之後，原本靠它們推得的分支也要留著
      var keep = Object.keys(seen).reduce(function (l, x) { return l.concat(node[x].pre); }, []).filter(function (p) { return !seen[p] && done[p]; }).map(function (p) { return ids(node[p].e)[0]; });
      change(keep, gone);
    }
    after(s.id);
    var el = document.querySelector('#s' + s.id + ' .e[data-i="' + i + '"] input');
    if (el) el.focus({ preventScroll: true });
  });
  $('out').addEventListener('click', function (ev) {
    var go = ev.target.closest('[data-go]');
    if (go && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey) { ev.preventDefault(); goTo(+go.dataset.go); return; }
    var b = ev.target.closest('button');
    if (!b) return;
    var art = b.closest('.s'), id = art && +art.dataset.id;
    if ('open' in b.dataset) {
      var was = S.id;
      S.id = was === id ? 0 : id;
      if (S.id) S.pin = S.id;
      if (was && was !== id) {      // 上面那條收起來時，按到的這條不要跟著跳
        var y = art.getBoundingClientRect().top;
        redraw(was); redraw(id);
        window.scrollBy({ top: document.getElementById('s' + id).getBoundingClientRect().top - y, behavior: 'instant' });
      } else redraw(id);
      sync();
      document.querySelector('#s' + id + ' [data-open]').focus({ preventScroll: true });
    }
    if ('all' in b.dataset) {
      var before = Array.from(mine), s = ST[id];
      if (!change(s.e.map(function (e) { return ids(e)[0]; }), [])) { after(id); return; }
      after(id);
      document.querySelector('#s' + id + ' [data-open]').focus({ preventScroll: true });
      if (window.Toast && window.Toast.action) window.Toast.action('「' + s.n + '」整條記成看過了', { label: '復原', key: 'story-undo', onClick: undo(before) });
    }
    if (b.id === 'more') {
      var from = S.n;
      S.n += PAGE; render();
      var el = $('out').querySelectorAll('.s')[from]; if (el) el.querySelector('[data-open]').focus({ preventScroll: true });
    }
    if (b.id === 'toAll') { S.st = 'all'; render(); press('states', 'st', 'all'); }
  });
  /** 別頁改過才重畫：從任務詳情按上一頁回來，什麼都沒變就留在原來的位置 */
  function sign() { return [LS, LS_MSQ, LS_DUTY, LS_WIND].concat(DB.cols.map(function (c) { return c.sk; })).map(function (k) { return localStorage.getItem(k); }).join('|'); }
  function again() { if (DB && sign() !== seenSign) { readAll(); render(); } }
  window.addEventListener('storage', function (e) { if (!e.key || [LS, LS_MSQ, LS_DUTY, LS_WIND].indexOf(e.key) >= 0 || DB && DB.cols.some(function (c) { return c.sk === e.key; })) again(); });
  window.addEventListener('pageshow', function (e) { if (e.persisted) again(); });

  // ── 載入 ───────────────────────────────────────────
  function get(f) { return fetch('../../data/' + f).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }); }
  Promise.all([get('side-stories.json'), get('msq.json')]).then(function (r) {
    DB = r[0];
    r[1].data.forEach(function (q, i) { pos[q.id] = i; names[q.id] = q.name; });
    build();
    var p = new URLSearchParams(location.search), has = function (l, v) { return l.some(function (x) { return x[0] === v; }); };
    readAll();
    // 還沒設主線進度的人預設看全部，不然第一眼只有零星幾條
    S.st = has(STATES, p.get('st')) ? p.get('st') : at < 0 ? 'all' : 'now';
    S.k = has(KINDS, p.get('k')) ? p.get('k') : '';
    S.s = SORTS.indexOf(p.get('s')) >= 0 ? p.get('s') : '';
    S.miss = p.get('miss') === '1';
    S.q = p.get('q') || '';
    $('q').value = S.q; $('sort').value = S.s;
    var id = +p.get('id'), hit = ST[id] || DB.data.find(function (s) { return s.e.some(function (e) { return ids(e).indexOf(id) >= 0; }); });
    if (hit) goTo(hit.id); else render();
    if (broken) warn('做過的紀錄讀不出來，先當成沒有勾過。');
  }).catch(function (e) { $('out').innerHTML = '<p class="empty">載入失敗：' + esc(e.message) + '。重新整理再試一次。</p>'; });

  var keys = [
    { keys: 's', label: '聚焦搜尋框', run: function () { $('q').focus(); $('q').select(); } },
    { keys: 'r', label: '隨便挑一條', run: function () { $('pick').click(); } }
  ];
  if (window.SGT_SHORTCUTS) window.SGT_SHORTCUTS.register(keys);
  else (window.SGT_SHORTCUTS_PENDING = window.SGT_SHORTCUTS_PENDING || []).push(keys);
})();
