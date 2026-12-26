// job-quests.js — 戰鬥職業任務（/tools/job-quests/）。資料 data/job-quests.json（scripts/build-job-quests.mjs）、data/msq.json（主線順序）。
//
// 存檔 ffxiv_job_quests＝{"lv":{"GLA":72…},"at":{"GLA":65801…}}。lv 的鍵是基礎職業（騎士和劍術士同一個等級），at＝那條線最後做完的任務 id。
// lv 是全站共用的職業等級（assets/js/my-jobs.js，製作採集職也記在裡面），rec＝最近用過的職業；這一頁用不到的欄位要原樣留著。
// 不寫進存檔、每次重算的：
//   有等級 → 開啟那個職業的任務做過了
//   做過後面的任務 → 前面的、以及它要求的別條線一定也做過
//   藍色任務清單（ffxiv_blue_quests）勾過的職能任務；主線做到哪（ffxiv_msq_at）
// 網址：j＝只看一個職能或職業（tank／heal／melee／range／caster／blue，或 PLD…）。
(function () {
  'use strict';
  var LS = 'ffxiv_job_quests', LS_MSQ = 'ffxiv_msq_at', LS_BLUE = 'ffxiv_blue_quests';
  var ROLES = [['tank', '防護'], ['heal', '治療'], ['melee', '近戰'], ['range', '遠程物理'], ['caster', '遠程魔法'], ['blue', '設限特職']];
  var DB = null, MSQ = {}, MNAME = {}, at = null, broken = false, save = { lv: {}, at: {} }, prog = {}, WHERE = {}, J = '';

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function warn(t) { if (window.Toast) window.Toast.show(t, 'err'); }
  function job(a) { return DB.jobs.find(function (j) { return j.a === a; }); }
  function cap(j) { return j.r === 'blue' ? 80 : 100; }

  // ── 存檔 ───────────────────────────────────────────
  function load() {
    broken = false; save = { lv: {}, at: {} };
    var raw = localStorage.getItem(LS);
    if (raw) try {
      var o = JSON.parse(raw); if (!o || typeof o !== 'object' || Array.isArray(o)) throw 0;
      save = Object.assign({}, o, { lv: o.lv && typeof o.lv === 'object' ? o.lv : {}, at: o.at && typeof o.at === 'object' ? o.at : {} });
    } catch (e) { broken = true; }
    var m = localStorage.getItem(LS_MSQ); at = MSQ[m] == null ? null : MSQ[m];
    compute();
  }
  /** 重讀 → 改 → 存；存檔壞掉就不覆蓋 */
  function change(fn) {
    load();
    if (broken) { warn('存檔讀不出來，沒有更動。請先到首頁匯出備份再清除「' + LS + '」。'); return false; }
    fn(save);
    try { localStorage.setItem(LS, JSON.stringify(save)); } catch (e) { warn('瀏覽器存不進去，這次的修改不會留下來。'); }
    compute(); return true;
  }
  /** prog[線]＝做完幾個 */
  function compute() {
    var todo = [], blue = [];
    try { blue = JSON.parse(localStorage.getItem(LS_BLUE)) || []; } catch (e) {}
    DB.lines.forEach(function (l) { prog[l.k] = 0; });
    function reach(id) { var w = WHERE[id]; if (w && prog[w[0].k] < w[1] + 1) { for (var i = prog[w[0].k]; i <= w[1]; i++) todo.push(w[0].q[i]); prog[w[0].k] = w[1] + 1; } }
    Object.keys(save.at).forEach(function (k) { reach(save.at[k]); });
    // 有等級就代表已經開了這個職業：加入行會、開啟職業的那幾個不用再做
    DB.lines.forEach(function (l) {
      if (l.t !== 'base' && l.t !== 'job' || !(+save.lv[l.k] > 0)) return;
      l.q.forEach(function (q) { if (q.any || /^如何加入/.test(q.n)) reach(q.id); });
    });
    if (Array.isArray(blue)) blue.forEach(reach);
    while (todo.length) (todo.pop().p || []).forEach(reach);
  }
  function lvOf(j) { return Math.min(cap(j), +save.lv[j.lv] || 0); }
  function levelFor(l, q) {
    return Math.max.apply(null, [0].concat(DB.jobs.filter(function (j) { return q.any ? j.r !== 'blue' : l.j.indexOf(j.a) >= 0; }).map(lvOf)));
  }
  /** 下一個任務現在能不能接：回傳 [狀態, 說明] */
  function state(l) {
    var q = l.q[prog[l.k]]; if (!q) return ['done'];
    if (levelFor(l, q) < q.lv) return ['level'];
    var miss = (q.p || []).filter(function (p) { var w = WHERE[p]; return w && prog[w[0].k] <= w[1]; }).map(function (p) { return WHERE[p]; });
    if (miss.length) return ['wait', '要先做完' + miss.map(function (w) { return '「' + esc(w[0].q[w[1]].n) + '」（' + esc(w[0].n) + '）'; }).join('、')];
    if (q.m && at != null && MSQ[q.m] > at) return ['wait', '主線要先做到「' + esc(MNAME[q.m]) + '」'];
    return ['now'];
  }
  function relevant(l) {
    if (!J) return true;
    return l.j.some(function (a) { return a === J || job(a).r === J; });
  }

  // ── 畫面 ───────────────────────────────────────────
  function icon(j, s) { return '<img src="https://xivapi.com/i/062000/' + ('000000' + (62100 + j.id)).slice(-6) + '.png" alt="" width="' + s + '" height="' + s + '" loading="lazy">'; }
  function levelsHtml() {
    return ROLES.map(function (r) {
      return '<fieldset><legend>' + r[1] + '</legend>' + DB.jobs.filter(function (j) { return j.r === r[0]; }).map(function (j) {
        return '<label>' + icon(j, 24) + '<span>' + esc(j.n) + '</span><input type="number" inputmode="numeric" min="1" max="' + cap(j) + '" data-lv="' + j.lv + '" value="' + (lvOf(j) || '') + '"></label>';
      }).join('') + '</fieldset>';
    }).join('');
  }
  function skills(l) {      // 等級夠了卻還沒學到的
    var out = []; l.q.slice(prog[l.k]).forEach(function (q) { if (q.s && q.lv <= levelFor(l, q)) out = out.concat(q.s); }); return out;
  }
  function place(q) {
    var who = q.np != null ? esc(DB.npcs[q.np]) : ''; if (!q.at) return who;
    var m = DB.places[q.at[0]].split('|'), f = '/coord ' + q.at[1].toFixed(1) + ' ' + q.at[2].toFixed(1) + ' ' + m[1];
    return who + '　<a href="../places/?m=' + m[0] + '&amp;p=' + q.at[1] + ',' + q.at[2] + '">' + esc(m[1]) + '</a><button type="button" class="xy" data-flag="' + esc(f) + '" title="複製 ' + esc(f) + '">X ' + q.at[1].toFixed(1) + '　Y ' + q.at[2].toFixed(1) + '</button>';
  }
  function gain(q) {
    var g = []; if (q.s) g.push('學到 <b>' + q.s.map(esc).join('、') + '</b>');
    if (q.r) g.push('拿到 ' + q.r.map(function (r) { return esc(r[1]) + (r[2] > 1 ? ' ×' + r[2] : ''); }).join('、'));
    return g.join('；');
  }
  function sel(l) {
    var i = prog[l.k];
    return '<label class="se">做到哪<select data-line="' + esc(l.k) + '"><option value="0"' + (i ? '' : ' selected') + '>還沒開始</option>' + l.q.map(function (q, n) {
      return '<option value="' + (n + 1) + '"' + (i === n + 1 ? ' selected' : '') + '>' + (n === l.q.length - 1 ? '全部做完（' + esc(q.n) + '）' : 'Lv' + q.lv + '　' + esc(q.n)) + '</option>';
    }).join('') + '</select></label>';
  }
  function lineIcons(l) { return l.t === 'story' ? '' : l.j.slice(0, 6).map(function (a) { return icon(job(a), 22); }).join(''); }
  function listHtml(l) {
    return '<details data-d="' + esc(l.k) + '"' + (opened[l.k] ? ' open' : '') + '><summary>看全部 ' + l.q.length + ' 個</summary><ol>' + l.q.map(function (q, i) {
      return '<li' + (i < prog[l.k] ? ' class="ok"' : '') + '><span class="lv">Lv' + q.lv + '</span><div><a href="../quest-finder/?id=' + q.id + '">' + esc(q.n) + '</a>' + (i < prog[l.k] ? ' <span class="sub">✓ 做過了</span>' : '') +
        (q.late ? '<span class="sub"> 之後才加入這個行會的人才有</span>' : '') + (gain(q) ? '<div class="sub">' + gain(q) + '</div>' : '') + '</div></li>';
    }).join('') + '</ol></details>';
  }
  var opened = {};
  /** 單看一個職業、又還沒填等級時：先把整條任務列出來，不要只剩一句「請填等級」（從任務查詢連過來的多半是這樣） */
  function bareHtml() {
    if (!job(J)) return '';
    var l = DB.lines.filter(relevant).filter(function (x) { return !prog[x.k] && !x.j.some(function (a) { return lvOf(job(a)); }); });
    l.forEach(function (x) { if (x.t !== 'story' && opened[x.k] === undefined) opened[x.k] = true; });
    return l.length ? '<h2>' + esc(job(J).n) + '的任務 <span>填上等級就會標出該接哪一個</span></h2><div class="lns">' + l.map(function (x) {
      return '<section class="ln"><header>' + lineIcons(x) + '<h3>' + esc(x.n) + '</h3><span class="sub">' + x.q.length + ' 個</span>' + sel(x) + '</header>' + listHtml(x) + '</section>';
    }).join('') + '</div>' : '';
  }
  function nowHtml(l) {
    var i = prog[l.k], q = l.q[i], more = 0, sk = skills(l), n = i + 1;
    while (n < l.q.length && l.q[n].lv <= levelFor(l, l.q[n]) && !l.q[n].p && !(l.q[n].m && at != null && MSQ[l.q[n].m] > at)) { more++; n++; }
    return '<section class="ln"><header>' + lineIcons(l) + '<h3>' + esc(l.n) + '</h3><span class="sub">' + i + '／' + l.q.length + '</span>' + sel(l) + '</header>' +
      '<div class="nx"><div><p class="qn"><span class="lv">Lv' + q.lv + '</span><a href="../quest-finder/?id=' + q.id + '">' + esc(q.n) + '</a></p>' +
      '<p class="pl">' + place(q) + '</p>' + (gain(q) ? '<p class="gn">' + gain(q) + '</p>' : '') +
      (q.m && at == null ? '<p class="sub">主線要先做到「' + esc(MNAME[q.m]) + '」</p>' : '') + (q.late ? '<p class="sub">一開始就選這個職業的人沒有這個任務，直接按「做過了」。</p>' : '') + '</div>' +
      '<button type="button" class="chip" data-next="' + esc(l.k) + '">做過了</button></div>' +
      (more ? '<p class="sub">做完可以接著做 ' + more + ' 個，到 Lv' + l.q[n - 1].lv + '。</p>' : '') +
      (sk.length > (q.s || []).length ? '<p class="sk">等級夠了還沒學到的技能：' + sk.map(esc).join('、') + '</p>' : '') + listHtml(l) + '</section>';
  }
  function rowHtml(l, why) { return '<li><span class="li">' + lineIcons(l) + '</span><span class="nn">' + esc(l.n) + ' <span class="sub">' + prog[l.k] + '／' + l.q.length + '</span></span><span class="why">' + why + '</span>' + sel(l) + '</li>'; }
  function render() {
    var any = DB.jobs.some(lvOf), g = { now: [], wait: [], level: [], done: [] };
    DB.lines.filter(relevant).forEach(function (l) {
      var s = state(l); if (!prog[l.k] && !l.j.some(function (a) { return lvOf(job(a)); })) return;
      g[s[0]].push([l, s[1]]);
    });
    var learn = 0; g.now.concat(g.wait).forEach(function (x) { learn += skills(x[0]).length; });
    $('roles').innerHTML = '<button type="button" class="chip" data-j="" aria-pressed="' + !J + '">全部</button>' + ROLES.map(function (r) { return '<button type="button" class="chip" data-j="' + r[0] + '" aria-pressed="' + (J === r[0]) + '">' + r[1] + '</button>'; }).join('') +
      (J && job(J) ? '<button type="button" class="chip" data-j="' + J + '" aria-pressed="true">' + esc(job(J).n) + '</button>' : '');
    var h = '';
    if (!any) h = '<p class="empty">填上職業等級，就會列出現在該接的任務。已經做完的，在「做到哪」選「全部做完」。</p>';
    else {
      h += '<h2 id="hn">現在可以接 <span>' + g.now.length + ' 個' + (learn ? '，還有 ' + learn + ' 招技能沒學到' : '') + '</span></h2>' + (g.now.length ? '<div class="lns">' + g.now.map(function (x) { return nowHtml(x[0]); }).join('') + '</div>' : '<p class="empty">這些職業現在沒有可以接的。</p>');
      if (g.wait.length) h += '<h2>還有條件沒達成 <span>' + g.wait.length + '</span></h2><ul class="rs">' + g.wait.map(function (x) { return rowHtml(x[0], x[1]); }).join('') + '</ul>';
      if (g.level.length) h += '<h2>等級還沒到 <span>' + g.level.length + '</span></h2><ul class="rs">' + g.level.sort(function (a, b) { return a[0].q[prog[a[0].k]].lv - b[0].q[prog[b[0].k]].lv; }).map(function (x) { var q = x[0].q[prog[x[0].k]]; return rowHtml(x[0], '下一個 Lv' + q.lv + '「' + esc(q.n) + '」' + (q.s ? '，學到 ' + q.s.map(esc).join('、') : '')); }).join('') + '</ul>';
      if (g.done.length) h += '<h2>做完的 <span>' + g.done.length + '</span></h2><ul class="rs">' + g.done.map(function (x) { return rowHtml(x[0], ''); }).join('') + '</ul>';
    }
    h += bareHtml();
    if (at == null && any) h += '<p class="sub">還沒設主線進度，所以主線條件只寫出來、不會幫你判斷。到<a href="../msq/">主線進度</a>選一下就會。</p>';
    $('out').innerHTML = h;
    var u = location.pathname + (J ? '?j=' + J : ''); if (u !== location.pathname + location.search) history.replaceState(null, '', u);
  }
  function setLine(k, n) {
    var l = DB.lines.find(function (x) { return x.k === k; });
    if (!change(function (s) { if (n) s.at[k] = l.q[n - 1].id; else delete s.at[k]; })) { render(); return; }
    if (prog[k] > n) warn('照你填的等級和其他紀錄，這條一定做到「' + l.q[prog[k] - 1].n + '」了。');
    render();
  }

  // ── 事件 ───────────────────────────────────────────
  $('lv').addEventListener('input', function (e) {
    var k = e.target.dataset.lv, v = Math.floor(+e.target.value); if (!k) return;
    change(function (s) { if (v >= 1) s.lv[k] = Math.min(v, +e.target.max); else delete s.lv[k]; });
    Array.prototype.forEach.call($('lv').querySelectorAll('[data-lv="' + k + '"]'), function (i) { if (i !== e.target) i.value = v >= 1 ? v : ''; });     // 召喚士和學者同一個等級
    render();
  });
  $('lv').addEventListener('change', function (e) { var k = e.target.dataset.lv; if (k) e.target.value = save.lv[k] || ''; });
  $('max').addEventListener('click', function () { change(function (s) { DB.jobs.forEach(function (j) { s.lv[j.lv] = cap(j); }); }); $('lv').innerHTML = levelsHtml(); render(); });
  $('roles').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; J = b.dataset.j; render(); var n = $('roles').querySelector('[data-j="' + J + '"]'); if (n) n.focus(); });
  $('out').addEventListener('change', function (e) {
    var k = e.target.dataset.line; if (!k) return; setLine(k, +e.target.value);
    var s = Array.prototype.find.call($('out').querySelectorAll('select'), function (x) { return x.dataset.line === k; }); if (s) s.focus({ preventScroll: true });
  });
  $('out').addEventListener('toggle', function (e) { if (e.target.dataset && e.target.dataset.d) opened[e.target.dataset.d] = e.target.open; }, true);
  $('out').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.dataset.next) {
      var k = b.dataset.next, before = save.at[k], l = DB.lines.find(function (x) { return x.k === k; }), q = l.q[prog[k]];
      setLine(k, prog[k] + 1);
      if (window.Toast && window.Toast.action) window.Toast.action('「' + q.n + '」記成做過了', { label: '復原', key: 'job-undo', onClick: function () { change(function (s) { if (before) s.at[k] = before; else delete s.at[k]; }); render(); } });
      var n = Array.prototype.find.call($('out').querySelectorAll('[data-next],select'), function (x) { return x.dataset.next === k || x.dataset.line === k; }); if (n) n.focus({ preventScroll: true });
    } else if (b.dataset.flag) {
      var bad = function () { warn('複製失敗，請手動輸入：' + b.dataset.flag); };
      if (!navigator.clipboard) bad(); else navigator.clipboard.writeText(b.dataset.flag).then(function () { if (window.Toast) window.Toast.show('已複製：' + b.dataset.flag); }, bad);
    }
  });
  function again() { if (DB) { load(); $('lv').innerHTML = levelsHtml(); render(); } }
  window.addEventListener('storage', function (e) { if (!e.key || [LS, LS_MSQ, LS_BLUE].indexOf(e.key) >= 0) again(); });
  window.addEventListener('pageshow', function (e) { if (e.persisted) again(); });

  function get(f) { return fetch('../../data/' + f).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }); }
  Promise.all([get('job-quests.json'), get('msq.json')]).then(function (r) {
    DB = r[0]; r[1].data.forEach(function (q, i) { MSQ[q.id] = i; MNAME[q.id] = q.name; });
    DB.lines.forEach(function (l) { l.q.forEach(function (q, i) { [q.id].concat(q.alt || []).forEach(function (id) { WHERE[id] = [l, i]; }); }); });
    var j = new URLSearchParams(location.search).get('j') || ''; J = job(j) || ROLES.some(function (r) { return r[0] === j; }) ? j : '';
    again(); $('load').hidden = true; $('main').hidden = false;
    if (broken) warn('存檔讀不出來，先當成沒有填過。');
  }).catch(function (e) { $('load').textContent = '載入失敗：' + e.message + '。重新整理再試一次。'; });
})();
