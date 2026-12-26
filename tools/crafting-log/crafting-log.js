/* 製作筆記追蹤（/tools/crafting-log/）。資料：data/crafting-log/（scripts/build-crafting-log.mjs）
   存檔：ffxiv_crafting_log = { 職業 id: [做過的配方 id, …] }
   網址：?job=8 ?page=頁 id ?left=1（只看沒做過的） ?q=關鍵字 */
(function () {
  'use strict';
  var LS = 'ffxiv_crafting_log', LS_JOB = 'ffxiv_crafting_log_job', MJ = window.MyJobs;
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function fold(s) { return window.SGT_fold ? window.SGT_fold(s) : String(s == null ? '' : s).toLowerCase(); }
  function icon(n) { var s = ('000000' + n).slice(-6); return 'https://xivapi.com/i/' + s.slice(0, 3) + '000/' + s + '.png'; }
  function toast(m, k) { if (window.Toast) window.Toast.show(m, k); }

  var IX = null, FILES = {}, done = {}, broken = false;
  var st = { job: 8, page: 0, left: false, q: '' };

  /* ── 存檔：每次都重讀再改一格，別的分頁剛勾的才不會被蓋掉；讀不出來就不寫 ── */
  function load() {
    var raw = null; broken = false;
    try { raw = localStorage.getItem(LS); } catch (e) { broken = true; }
    var o = {};
    if (raw) try { o = JSON.parse(raw); if (!o || typeof o !== 'object' || Array.isArray(o)) throw 0; } catch (e) { broken = true; o = {}; }
    done = {};
    Object.keys(o).forEach(function (j) { if (Array.isArray(o[j])) done[j] = new Set(o[j].map(Number)); });
  }
  function save(job, ids, on) {
    load();
    if (broken) { toast('存檔讀不出來，這次沒有記下來。可以到首頁用備份檔還原。', 'err'); return false; }
    var s = done[job] = done[job] || new Set();
    ids.forEach(function (i) { if (on) s.add(i); else s.delete(i); });
    var o = {}; Object.keys(done).forEach(function (j) { if (done[j].size) o[j] = Array.from(done[j]).sort(function (a, b) { return a - b; }); });
    try { localStorage.setItem(LS, JSON.stringify(o)); } catch (e) { toast('瀏覽器存不下了，這次沒有記下來。', 'err'); load(); return false; }
    return true;
  }
  function has(id) { return !!done[st.job] && done[st.job].has(id); }

  function file(job) {
    if (FILES[job]) return Promise.resolve(FILES[job]);
    return fetch('../../data/crafting-log/' + job + '.json').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) {
      var at = 0; d.of = {};
      d.pages.forEach(function (p) { d.of[p[0]] = d.rec.slice(at, at + p[1]); at += p[1]; });
      return (FILES[job] = d);
    });
  }
  function count(list) { return list.reduce(function (n, r) { return n + (has(r[0]) ? 1 : 0); }, 0); }
  function jobOf(id) { return IX.jobs.filter(function (j) { return j[0] === id; })[0]; }
  function jobDone(j) { return done[j] ? done[j].size : 0; }
  function pageName(p) { var d = IX.divs[p]; return d[1] === 0 ? 'Lv' + d[0].replace('-', '–') : d[0]; }

  /* ── 職業 ── */
  function drawJobs() {
    $('jobs').innerHTML = IX.jobs.map(function (j) {
      var n = Math.min(jobDone(j[0]), j[2]), pc = n / j[2] * 100;
      return '<button type="button" class="job" data-job="' + j[0] + '" aria-pressed="' + (j[0] === st.job) + '"><span class="jn">' + esc(j[1]) + '</span>' +
        '<span class="jc">' + n + '／' + j[2] + '</span><span class="bar"><i style="width:' + pc.toFixed(1) + '%"></i></span></button>';
    }).join('');
    var j = jobOf(st.job), n = jobDone(st.job), next = j[3].filter(function (a) { return a[0] > n; })[0];
    $('ach').innerHTML = next ? '下一個成就 <a href="../../collections/achievements/?id=' + next[1] + '">' + esc(next[2]) + '</a>：還差 <b>' + (next[0] - n) + '</b> 種（共 ' + next[0] + ' 種）' + (next[3] ? '，獎勵 ' + esc(next[3]) : '')
      : '製作筆記的 ' + j[3].length + ' 個成就都到了。';
  }

  /* ── 頁的清單：桌機在左邊一欄，窄螢幕改用選單 ── */
  function drawPages(d) {
    var g = IX.cats.map(function (c, i) { return [c, d.pages.filter(function (p) { return IX.divs[p[0]][1] === i; })]; }).filter(function (x) { return x[1].length; });
    $('pages').innerHTML = g.map(function (x) {
      return '<h3>' + esc(x[0]) + '</h3>' + x[1].map(function (p) {
        var n = count(d.of[p[0]]), all = n === p[1];
        return '<button type="button" class="pg' + (all ? ' all' : '') + '" data-page="' + p[0] + '"' + (p[0] === st.page && !st.q ? ' aria-current="true"' : '') + '><span>' + esc(pageName(p[0])) + '</span><span class="pc">' + (all ? '✓ ' : '') + n + '／' + p[1] + '</span></button>';
      }).join('');
    }).join('');
    /* 選到的那一頁不在看得到的範圍時捲過去（只捲這一欄，不動整頁） */
    var box = $('pages'), cur = box.querySelector('[aria-current]');
    if (cur && (cur.offsetTop < box.scrollTop || cur.offsetTop + cur.offsetHeight > box.scrollTop + box.clientHeight)) box.scrollTop = cur.offsetTop - box.clientHeight / 2;
    $('pageSel').innerHTML = g.map(function (x) {
      return '<optgroup label="' + esc(x[0]) + '">' + x[1].map(function (p) {
        return '<option value="' + p[0] + '"' + (p[0] === st.page ? ' selected' : '') + '>' + esc(pageName(p[0])) + '　' + count(d.of[p[0]]) + '／' + p[1] + '</option>';
      }).join('') + '</optgroup>';
    }).join('');
  }

  function row(d, r, from) {
    var it = d.item[r[1]], on = has(r[0]), ing = [];
    for (var i = 0; i < r[5].length; i += 2) ing.push(esc(d.item[r[5][i]][0]) + ' ×' + r[5][i + 1]);
    return '<li class="rc' + (on ? ' on' : '') + '" data-id="' + r[0] + '"><label><input type="checkbox"' + (on ? ' checked' : '') + '><img src="' + icon(it[1]) + '" alt="" width="36" height="36" loading="lazy">' +
      '<span class="nm">' + esc(it[0]) + (r[4] > 1 ? ' <small>一次 ' + r[4] + ' 個</small>' : '') + '<small class="ig">' + ing.join('、') + '</small></span></label>' +
      '<span class="lv">Lv' + r[2] + (r[3] ? ' ' + '★'.repeat(r[3]) : '') + (from ? '<br>' + esc(from) : '') + '</span>' +
      '<span class="go">' + (r[6] & 1 ? '<a href="../market/#item=' + r[1] + '" aria-label="到市場頁看' + esc(it[0]) + '的材料與成本">市場</a>' : '') +
      (r[6] & 2 ? '<a href="../crafting-sim/#r=' + r[0] + '" aria-label="到製作模擬器試做' + esc(it[0]) + '">試做</a>' : '') + '</span></li>';
  }

  function current(d) {
    if (!st.q) return (d.of[st.page] || []).map(function (r) { return [r, '']; });
    var q = fold(st.q), out = [];
    d.pages.forEach(function (p) { d.of[p[0]].forEach(function (r) { if (fold(d.item[r[1]][0]).indexOf(q) >= 0) out.push([r, pageName(p[0])]); }); });
    return out;
  }

  /* 沒做過的各做一次要的素材。碎晶、水晶、晶簇（id 2–19）排最後 */
  function mats(d, list) {
    var need = new Map(), make = new Set(list.map(function (r) { return r[1]; }));
    list.forEach(function (r) { for (var i = 0; i < r[5].length; i += 2) need.set(r[5][i], (need.get(r[5][i]) || 0) + r[5][i + 1]); });
    var ids = Array.from(need.keys()).sort(function (a, b) { return (a < 20) - (b < 20) || a - b; });
    return '<details class="mt"' + (st.mt ? ' open' : '') + '><summary>沒做過的 ' + list.length + ' 個各做一次，要 ' + ids.length + ' 種素材</summary><ul class="ms">' + ids.map(function (id) {
      var it = d.item[id];
      return '<li><img src="' + icon(it[1]) + '" alt="" width="28" height="28" loading="lazy"><span>' + esc(it[0]) + (make.has(id) ? ' <small>這裡也有它的配方</small>' : '') + '</span><b>' + need.get(id).toLocaleString() + '</b></li>';
    }).join('') + '</ul></details>';
  }

  function drawList(d) {
    var all = current(d), n = count(all.map(function (x) { return x[0]; })), show = st.left ? all.filter(function (x) { return !has(x[0][0]); }) : all, dv = IX.divs[st.page];
    var left = all.filter(function (x) { return !has(x[0][0]); }).map(function (x) { return x[0]; }), LIM = 300;
    var cart = left.filter(function (r) { return r[6] & 1; }).slice(0, 100);   // 市場頁製作清單的上限（MAX_CRAFT_ITEMS）
    $('list').innerHTML = '<div class="dh"><h2>' + (st.q ? '「' + esc(st.q) + '」' : esc(pageName(st.page))) + '<span>' + n + '／' + all.length + ' 做過</span></h2><div class="acts">' +
      '<button type="button" class="chip" id="leftBtn" aria-pressed="' + st.left + '">只看沒做過的</button>' +
      (!st.q && all.length ? '<button type="button" class="chip" id="allBtn">' + (left.length ? '這一頁全部勾起來' : '這一頁全部取消') + '</button>' : '') + '</div></div>' +
      (!st.q && dv[2] ? '<p class="qu">完成任務 <a href="../quest-finder/?id=' + dv[2] + '">' + esc(dv[3]) + '</a> 後才會出現</p>' : '') +
      (show.length ? '<ul class="rcs">' + show.slice(0, LIM).map(function (x) { return row(d, x[0], x[1]); }).join('') + '</ul>' + (show.length > LIM ? '<p class="empty">還有 ' + (show.length - LIM) + ' 個，請把名稱打完整一點。</p>' : '')
        : '<p class="empty">' + (all.length ? '全部都做過了。' : '這個職業沒有符合的配方。') + '</p>') +
      (left.length && (!st.q || left.length <= LIM) ? mats(d, left) + (cart.length ? '<p class="cart"><a href="../market/#craft=' + cart.map(function (r) { return r[1] + ':1'; }).join(',') + '">到市場頁算' + (left.length > cart.length ? '前 ' : '這 ') + cart.length + ' 個的成本與採集路線</a></p>' : '') : '');
  }

  function draw(what) {
    drawJobs();
    return file(st.job).then(function (d) {
      if (!d.of[st.page]) st.page = d.pages[0][0];
      drawPages(d); drawList(d);
      if (what === 'page') { var h = $('list'); if (h.getBoundingClientRect && h.getBoundingClientRect().top < 0) h.scrollIntoView(); }
      sync();
    }).catch(function () { $('list').innerHTML = '<p class="empty">這個職業的資料讀不到，請重新整理。</p>'; });
  }
  function sync() {
    var p = new URLSearchParams(); p.set('job', st.job); p.set('page', st.page);
    if (st.left) p.set('left', '1'); if (st.q) p.set('q', st.q);
    history.replaceState(null, '', location.pathname + '?' + p.toString());
  }

  $('jobs').addEventListener('click', function (e) {
    var b = e.target.closest('[data-job]'); if (!b) return;
    st.job = +b.dataset.job; try { localStorage.setItem(LS_JOB, String(st.job)); } catch (x) {}
    if (MJ) MJ.use(MJ.CRAFT[st.job - 8]);
    draw().then(function () { var n = $('jobs').querySelector('[data-job="' + st.job + '"]'); if (n) n.focus(); });
  });
  function goto(p) { st.page = +p; st.q = ''; $('q').value = ''; draw('page'); }
  $('pages').addEventListener('click', function (e) { var b = e.target.closest('[data-page]'); if (b) goto(b.dataset.page); });
  $('pageSel').addEventListener('change', function () { goto(this.value); });
  $('list').addEventListener('toggle', function (e) { if (e.target.classList.contains('mt')) st.mt = e.target.open; }, true);
  $('list').addEventListener('change', function (e) {
    var li = e.target.closest('.rc'); if (!li) return;
    var id = +li.dataset.id, on = e.target.checked;
    if (!save(st.job, [id], on)) { e.target.checked = !on; return; }
    /* 只改那一列、不重排：開著「只看沒做過的」時，剛勾的先留在原地，換頁才收掉 */
    li.classList.toggle('on', on); drawJobs();
    var d = FILES[st.job], all = current(d).map(function (x) { return x[0]; });
    drawPages(d); $('list').querySelector('h2 span').textContent = count(all) + '／' + all.length + ' 做過';
  });
  $('list').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.id === 'leftBtn') { st.left = !st.left; draw().then(function () { $('leftBtn').focus(); }); return; }
    if (b.id !== 'allBtn') return;
    var ids = (FILES[st.job].of[st.page] || []).map(function (r) { return r[0]; }), miss = ids.filter(function (i) { return !has(i); });
    var on = miss.length > 0, change = on ? miss : ids, job = st.job;
    if (!save(job, change, on)) return;
    draw().then(function () { var n = $('allBtn'); if (n) n.focus(); });
    if (window.Toast && window.Toast.action) window.Toast.action((on ? '勾了 ' : '取消了 ') + change.length + ' 個。', { label: '復原', key: 'crafting-log-undo', onClick: function () { if (save(job, change, !on)) draw(); } });
  });
  var t = 0;
  $('q').addEventListener('input', function () { clearTimeout(t); var el = this; t = setTimeout(function () { st.q = el.value.trim(); draw(); }, 150); });
  $('q').addEventListener('keydown', function (e) { if (e.key === 'Escape' && this.value) { this.value = ''; st.q = ''; draw(); } });
  function refresh() { load(); if (IX) draw(); }
  window.addEventListener('storage', function (e) { if (!e.key || e.key === LS) refresh(); });
  window.addEventListener('pageshow', function (e) { if (e.persisted) refresh(); });

  load();
  if (broken) toast('製作筆記的存檔讀不出來，先當成都沒做過。', 'err');
  fetch('../../data/crafting-log/_index.json').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) {
    IX = d;
    var p = new URLSearchParams(location.search), keep = 0; try { keep = +localStorage.getItem(LS_JOB); } catch (e) {}
    st.job = jobOf(+p.get('job')) ? +p.get('job') : jobOf(keep) ? keep : MJ ? Math.max(8, MJ.CRAFT.indexOf(MJ.last(MJ.CRAFT)) + 8) : 8;
    st.page = +p.get('page') || 0; st.left = p.get('left') === '1'; st.q = (p.get('q') || '').trim(); $('q').value = st.q;
    return draw();
  }).catch(function () { $('list').innerHTML = '<p class="empty">資料讀不到，請重新整理。</p>'; });
})();
