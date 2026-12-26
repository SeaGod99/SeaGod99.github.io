// solo-duties.js — 一個人能打的副本（/tools/solo-duties/）。資料是 data/solo-duties.json（scripts/build-solo-duties.mjs）。
//
// 兩個範圍：主線會遇到的（照劇情順序，主線進度頁的 ffxiv_msq_at 之前的先收起來）、所有迷宮和討伐戰（照等級，職業等級走 my-jobs.js）。
// 存檔：只有手填的等級 ffxiv_solo_lv。主線進度只讀不寫。
// 網址：s=all（所有副本）、f=npc／real（只列能自己打的／要找真人的）、old=1（主線做過的也列）。
(function () {
  'use strict';
  var EXP = ['新生艾奧傑亞', '蒼天伊修加爾德', '紅蓮解放者', '漆黑反叛者', '曉月之終途', '黃金遺產'];
  var KIND = ['迷宮挑戰', '討伐殲滅戰', '大型任務'], LS_MSQ = 'ffxiv_msq_at', LS_LV = 'ffxiv_solo_lv';
  var DB = null, pos = null, QN = {}, at = -1, atName = '';               // pos＝主線任務 id → 第幾個、QN＝id → 任務名
  var S = { all: false, f: '', old: false, lv: 0 };
  var open = {};                                                        // 展開了隊友的副本

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var LV = window.MyJobs.follow({ input: $('lvIn'), box: $('jobBox'), own: LS_LV, change: function (lv) { S.lv = lv; if (DB) render(); } });
  function npc(r) { return r[7] & 1; }
  /** 主線的位置：接任務前就要打過的排在它前面，之後才要打完的排在它後面 */
  function step(r) { return pos[r[9][0]] + [0, -0.5, 0.5][r[9][1]]; }

  /** 主線順序和進度。順序一定要有（清單照劇情排），進度沒有就從頭列 */
  function readMsq() {
    at = -1; atName = '';
    var id = 0; try { id = +localStorage.getItem(LS_MSQ); } catch (e) { /* 當成沒記 */ }
    return (pos ? Promise.resolve() : fetch('../../data/msq.json').then(function (r) { return r.json(); }).then(function (m) {
      pos = {}; QN = {};
      m.data.forEach(function (q, i) { pos[q.id] = i; QN[q.id] = q.name; });
    })).then(function () { if (id && pos[id] != null) { at = pos[id]; atName = QN[id]; } });
  }

  function whoHtml(r) {
    var by = [], seen = {};
    r[10].forEach(function (w) { var n = DB.names[w[0]], j = DB.jobs[w[1]]; if (!seen[n]) by.push(seen[n] = { n: n, j: [] }); if (seen[n].j.indexOf(j) < 0) seen[n].j.push(j); });
    return '<details data-id="' + r[0] + '"' + (open[r[0]] ? ' open' : '') + '><summary>隊友 ' + by.length + ' 人</summary><p>' +
      by.map(function (x) { return x.n.indexOf(x.j[0]) >= 0 ? esc(x.n) : esc(x.n) + '<small>（' + esc(x.j.join('／')) + '）</small>'; }).join('、') + '</p></details>';
  }
  function tagsHtml(r) {
    var t = [];
    if (r[7] & 1) t.push('<span class="tg ok">劇情輔助器</span>');
    if (r[7] & 2) t.push('<span class="tg ok">親信戰友</span>');
    if (r[7] & 4) t.push('<span class="tg ok">冒險者分隊</span>');
    if (!(r[7] & 5)) t.push('<span class="tg no">要找真人</span>');
    return t.join('');
  }
  function questHtml(r) {
    var q = r[8], m = r[9];
    if (m && m[1] === 1) return '主線接「<a href="../quest-finder/?id=' + m[0] + '">' + esc(QN[m[0]]) + '</a>」之前要先打過';
    if (m && m[1] === 2) return '主線做完「<a href="../quest-finder/?id=' + m[0] + '">' + esc(QN[m[0]]) + '</a>」之後，要先打完這個系列才能繼續';
    return q ? '開放任務：<a href="../quest-finder/?' + (q[0] ? 'id=' + q[0] : 'q=' + encodeURIComponent(q[1])) + '">' + esc(q[1]) + '</a>' : '';
  }
  function rowHtml(r) {
    return '<li class="du"><div class="nm"><a href="../duty-codex/?id=duty:' + r[0] + '">' + esc(r[1]) + '</a><span class="lv">Lv' + r[3] + '　' + KIND[r[2]] + '　' + r[6] + ' 人' + (r[4] ? '　品級 ' + r[4] : '') + '</span></div>' +
      '<div class="tgs">' + tagsHtml(r) + '</div><div class="qu">' + questHtml(r) + (r[7] & 8 ? '<span class="soon">遊戲裡寫：和 NPC 一起打「將在今後開放」</span>' : '') + (npc(r) ? whoHtml(r) : '') + '</div></li>';
  }

  function render() {
    [['sMsq', !S.all], ['sAll', S.all], ['f0', !S.f], ['fNpc', S.f === 'npc'], ['fReal', S.f === 'real']].forEach(function (x) { $(x[0]).setAttribute('aria-pressed', String(x[1])); });
    $('lvBox').hidden = !S.all;
    var base, head;
    if (S.all) {
      base = DB.data.filter(function (r) { return r[2] < 2 && (!S.lv || r[3] <= S.lv); }).sort(function (a, b) { return b[3] - a[3] || b[4] - a[4] || a[0] - b[0]; });
      head = (S.lv ? 'Lv' + S.lv + ' 進得去的' : '迷宮和討伐戰一共') + ' ' + base.length + ' 個，其中 <b>' + base.filter(function (r) { return r[7] & 5; }).length + ' 個可以自己打</b>。';
    } else {
      var story = DB.data.filter(function (r) { return r[9]; }).sort(function (a, b) { return step(a) - step(b); }), left = story.filter(function (r) { return step(r) >= at; });
      var real = left.filter(function (r) { return !npc(r); }), gone = story.length - left.length;
      base = S.old ? story : left;
      head = (at < 0 ? '整條主線會遇到 ' + story.length + ' 個副本' : left.length ? '你的主線做到「' + esc(atName) + '」，後面還有 ' + left.length + ' 個副本' : '你的主線做到「' + esc(atName) + '」，後面沒有副本了') +
        (left.length ? '，<b>' + (real.length ? real.length + ' 個要找真人' : '全部都可以和 NPC 打') + '</b>' + (real.length ? '，其他的都可以和 NPC 打' : '') : '') + '。' +
        (at < 0 ? '在<a href="../msq/">主線進度</a>頁記下做到哪，這裡就只列後面的。' : '') +
        (gone ? ' <button type="button" class="lk" id="oldBtn" aria-pressed="' + S.old + '">' + (S.old ? '收起做過的' : '也列做過的 ' + gone + ' 個') + '</button>' : '');
    }
    $('sum').innerHTML = head;
    var list = base.filter(function (r) { var can = S.all ? r[7] & 5 : npc(r); return !S.f || (S.f === 'npc' ? can : !can); });
    var html = '', cur = -1;
    list.forEach(function (r) {
      if (r[5] !== cur) {
        if (cur >= 0) html += '</ul>';
        cur = r[5];
        html += '<h2>' + EXP[cur] + ' <span>' + list.filter(function (x) { return x[5] === cur; }).length + ' 個</span></h2><ul class="dus">';
      }
      html += rowHtml(r);
    });
    $('out').innerHTML = html ? html + '</ul>' : '<p class="empty">' + (S.all && S.lv && S.lv < 15 ? '第一個迷宮要 Lv15。' : S.f === 'real' ? '沒有要找真人的。' : '沒有符合的副本。') + '</p>';
    var p = new URLSearchParams();
    if (S.all) p.set('s', 'all');
    if (S.f) p.set('f', S.f);
    if (S.old && !S.all) p.set('old', '1');
    var qs = p.toString();
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : ''));
  }

  document.querySelector('.bar').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b || !DB) return;
    if (b.id === 'sMsq' || b.id === 'sAll') S.all = b.id === 'sAll';
    if (b.dataset.f != null) S.f = b.dataset.f;
    render();
  });
  $('sum').addEventListener('click', function (e) { if (e.target.id !== 'oldBtn') return; S.old = !S.old; render(); if ($('oldBtn')) $('oldBtn').focus(); });
  $('out').addEventListener('toggle', function (e) { if (e.target.dataset.id) open[e.target.dataset.id] = e.target.open; }, true);
  $('lvIn').addEventListener('input', function () { S.lv = LV.typed(); if (DB) render(); });
  window.addEventListener('storage', function (e) { if (DB && (!e.key || e.key === LS_MSQ)) readMsq().then(render); });
  window.addEventListener('pageshow', function (e) { if (DB && e.persisted) readMsq().then(render); });

  fetch('../../data/solo-duties.json').then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (db) {
    return readMsq().then(function () {
      DB = db;
      var p = new URLSearchParams(location.search);
      S.all = p.get('s') === 'all'; S.f = p.get('f') === 'npc' || p.get('f') === 'real' ? p.get('f') : ''; S.old = p.get('old') === '1';
      S.lv = LV.read(null);
      render();
    });
  }).catch(function (e) { $('out').innerHTML = '<p class="empty">載入失敗：' + esc(e.message) + '。重新整理再試一次。</p>'; });
})();
