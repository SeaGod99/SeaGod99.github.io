/* FATE 查詢（/tools/fates/）。資料：data/fates.json（scripts/build-fates.mjs）、data/maps.json
   網址：?m=地圖 id ?id=FATE id（攤開那張圖並標出來） ?lv=等級 ?q=名稱 ?k=種類（SNGDEX 的組合） */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function fold(s) { return window.SGT_fold ? window.SGT_fold(s) : String(s == null ? '' : s).toLowerCase(); }
  var KIND = { S: '討伐', N: '頭目', G: '收集', D: '防衛', E: '護送', X: '其他' }, ORDER = 'SNGDEX', LS = 'ffxiv_fates_lv';
  var DB = null, MAPS = new Map(), LIST = [], st = { m: 0, id: 0, lv: 0, q: '', k: '' };
  /* 客戶端的說明是照視窗寬度硬斷行的：標點後面直接接起來，沒有標點的地方留一個空格 */
  function para(s) { return esc(s).replace(/([，。、！？；：」])\s*\n\s*/g, '$1').replace(/\s*\n\s*/g, ' '); }

  function lvText(r) {
    if (!r[3]) return '';
    if (DB.elem.indexOf(r[5]) >= 0) return '元素Lv' + r[3];
    return 'Lv' + r[3] + (r[4] > r[3] ? '–' + r[4] : '');
  }
  /* 等級合不合：元素等級與沒有等級的不拿職業等級比 */
  function normal(r) { return r[3] && DB.elem.indexOf(r[5]) < 0; }
  function fits(r) { return normal(r) && st.lv >= r[3] && st.lv <= r[4]; }
  function kindOk(r) { return !st.k || st.k.indexOf(r[2]) >= 0; }
  function mapName(m) { return MAPS.get(m).name; }
  function group(m) {
    if (DB.special.indexOf(m) >= 0) return '特殊場景探索';
    var p = MAPS.get(m).patch; return (window.OfficialTerms && window.OfficialTerms.expansionLabel && window.OfficialTerms.expansionLabel(p)) || p + ' 版';
  }
  function range(l) {
    var a = l.filter(function (r) { return r[3]; }).map(function (r) { return r[3]; }); if (!a.length) return '';
    var lo = Math.min.apply(null, a), hi = Math.max.apply(null, a);
    return (DB.elem.indexOf(l[0][5]) >= 0 ? '元素Lv' : 'Lv') + lo + (hi > lo ? '–' + hi : '');
  }

  function item(i, snap) {
    var it = DB.items[i], s = ('000000' + it[1]).slice(-6), own = it[2];
    var tag = own ? (snap && snap.has(own[1], own[2]) ? '<span class="ow yes">✓ 已有</span>' : '<span class="ow">還沒有</span>') : '';
    var href = own ? '../../' + own[0] + '?id=' + encodeURIComponent(window.CollectionOwned ? window.CollectionOwned.firstKey(own[2]) : own[2]) : '../market/?item=' + i;
    return '<a class="it" href="' + esc(href) + '"><img src="https://xivapi.com/i/' + s.slice(0, 3) + '000/' + s + '.png" alt="" width="24" height="24" loading="lazy"><span>' + esc(it[0]) + '</span>' + tag + '</a>';
  }
  function row(r, no, snap, withMap) {
    var name = mapName(r[5]), p = r[6];
    var pos = p.map(function (c, i) {
      var f = '/coord ' + c[0].toFixed(1) + ' ' + c[1].toFixed(1) + ' ' + name;
      return '<button type="button" class="xy" data-flag="' + esc(f) + '" title="複製 ' + esc(f) + '">' + (p.length > 1 && !withMap ? '<i>' + (no + i) + '</i>' : '') + 'X ' + c[0].toFixed(1) + '　Y ' + c[1].toFixed(1) + '</button>';
    }).join('') || '<span class="dim">位置有兩種說法，不列</span>';
    return '<li class="ft' + (st.lv && normal(r) && !fits(r) ? ' unfit' : '') + '" data-id="' + r[0] + '"' + (withMap ? '' : ' data-no="' + no + '" data-n="' + p.length + '"') + '>' +
      (withMap ? '' : '<span class="no k' + r[2] + '">' + (p.length ? no + (p.length > 1 ? '–' + (no + p.length - 1) : '') : '–') + '</span>') +
      '<div class="bd"><p class="nm"><b>' + esc(r[1]) + '</b><span class="kd k' + r[2] + '">' + KIND[r[2]] + '</span><span class="lv">' + lvText(r) + '</span>' +
        (st.lv && normal(r) && st.lv > r[4] ? '<span class="dim">要等級同步</span>' : '') + (withMap ? '<a href="?m=' + r[5] + '&amp;id=' + r[0] + '" data-m="' + r[5] + '" data-f="' + r[0] + '">' + esc(name) + '</a>' : '') + '</p>' +
      '<p class="ds">' + para(r[7]) + '</p>' +
      (r[8].length || r[9] ? '<p class="gv">' + r[8].map(function (i) { return item(i, snap); }).join('') + (r[9] ? '<a class="it" href="../relic-note/?id=' + encodeURIComponent('book:' + DB.books[r[9]]) + '"><span>' + esc(DB.books[r[9]]) + '的目標</span></a>' : '') + '</p>' : '') +
      '</div><div class="ps">' + pos + '</div></li>';
  }

  /* ── 一張圖 ── */
  function drawMap() {
    var all = LIST.filter(function (r) { return r[5] === st.m; }), show = all.filter(kindOk), m = MAPS.get(st.m), snap = window.CollectionOwned ? window.CollectionOwned.snapshot() : null;
    var no = 1, pins = [], html = show.map(function (r) {
      var h = row(r, no, snap); r[6].forEach(function (c) { pins.push([no++, c, r]); }); return h;
    }).join('');
    var sf = (m.sizeFactor || 100) / 100, pct = function (v) { return Math.max(0, Math.min(100, (v - 1) * sf / 41 * 100)).toFixed(2); };
    var kinds = ORDER.split('').filter(function (k) { return all.some(function (r) { return r[2] === k; }); });
    var wide = DB.mapItems[st.m] || [];
    $('main').innerHTML = '<div class="hd"><a class="back" href="?" data-m="0">← 所有地圖</a><h2 tabindex="-1">' + esc(m.name) + '<span>' + [all.length + ' 個', range(all)].filter(Boolean).join('・') + '</span></h2>' +
        '<select id="mapSel" aria-label="換一張地圖">' + mapOptions() + '</select></div><nav class="xl" data-xl="map" data-id="' + st.m + '" data-here="fates"></nav>' +
      (wide.length ? '<p class="wide">這張圖大部分的 FATE 都會給：' + wide.map(function (i) { return item(i, snap); }).join('') + '</p>' : '') +
      '<div class="cols"><div class="mapcol"><div class="canvas"><img src="../..' + esc(m.image.local) + '" alt="' + esc(m.name) + '的地圖" width="1024" height="1024">' + pins.map(function (p) {
        return '<span class="pin k' + p[2][2] + '" data-id="' + p[2][0] + '" style="left:' + pct(p[1][0]) + '%;top:' + pct(p[1][1]) + '%" title="' + p[0] + '　' + esc(p[2][1]) + '">' + p[0] + '</span>';
      }).join('') + '</div></div><div><div class="kinds" role="group" aria-label="種類">' + kinds.map(function (k) {
        return '<button type="button" class="chip k' + k + '" data-k="' + k + '" aria-pressed="' + (st.k.indexOf(k) >= 0) + '">' + KIND[k] + ' ' + all.filter(function (r) { return r[2] === k; }).length + '</button>';
      }).join('') + '</div><ul class="fts">' + (html || '<li class="empty">這張圖沒有這一種。</li>') + '</ul></div></div>';
    /* 優雷卡、博茲雅的底圖沒有存在站上，抓不到就改用遠端的；兩邊都沒有才只畫圖釘 */
    var img = $('main').querySelector('.canvas img');
    img.addEventListener('error', function () {
      if (img.dataset.retry || !m.image.url) { img.parentNode.classList.add('noimg'); img.remove(); return; }
      img.dataset.retry = '1'; img.src = m.image.url;
    });
    if (st.id) flash(st.id, true);
  }
  function mapOptions() {
    var g = ''; var out = '';
    mapIds().forEach(function (m) { var n = group(m); if (n !== g) { out += (g ? '</optgroup>' : '') + '<optgroup label="' + esc(n) + '">'; g = n; } out += '<option value="' + m + '"' + (m === st.m ? ' selected' : '') + '>' + esc(mapName(m)) + '</option>'; });
    return out + '</optgroup>';
  }
  var ids = null;
  function mapIds() {
    if (ids) return ids;
    var s = Array.from(new Set(LIST.map(function (r) { return r[5]; })));
    return (ids = s.filter(function (m) { return DB.special.indexOf(m) < 0; }).concat(s.filter(function (m) { return DB.special.indexOf(m) >= 0; })));
  }
  function flash(id, scroll) {
    var li = $('main').querySelector('.ft[data-id="' + id + '"]'); if (!li) return;
    $('main').querySelectorAll('.hit').forEach(function (e) { e.classList.remove('hit'); });
    li.classList.add('hit'); hot(id);
    if (scroll && li.scrollIntoView) li.scrollIntoView({ block: 'center' });
  }
  function hot(id) { $('main').querySelectorAll('.pin').forEach(function (p) { p.classList.toggle('hot', p.dataset.id === String(id)); }); }

  /* ── 所有地圖／搜尋 ── */
  function drawList() {
    var q = fold(st.q).trim();
    if (q) {
      var snap = window.CollectionOwned ? window.CollectionOwned.snapshot() : null;
      var hit = LIST.filter(function (r) { return fold([r[1]].concat(r[8].map(function (i) { return DB.items[i][0]; })).join(' ')).indexOf(q) >= 0; });
      var mp = mapIds().filter(function (m) { return fold(mapName(m)).indexOf(q) >= 0 || (DB.mapItems[m] || []).some(function (i) { return fold(DB.items[i][0]).indexOf(q) >= 0; }); });
      $('main').innerHTML = (mp.length ? '<div class="tiles">' + mp.map(tile).join('') + '</div>' : '') +
        (hit.length ? '<h3>' + hit.length + ' 個 FATE</h3><ul class="fts all">' + hit.slice(0, 80).map(function (r) { return row(r, 0, snap, true); }).join('') + '</ul>' + (hit.length > 80 ? '<p class="empty">還有 ' + (hit.length - 80) + ' 個，請把名稱打完整一點。</p>' : '')
          : mp.length ? '' : '<p class="empty">沒有叫「' + esc(st.q) + '」的 FATE、獎勵或地圖。</p>');
      return;
    }
    var g = [], by = {};
    mapIds().forEach(function (m) {
      if (st.lv && !LIST.some(function (r) { return r[5] === m && fits(r); })) return;
      var n = group(m); if (!by[n]) { by[n] = []; g.push(n); } by[n].push(m);
    });
    $('main').innerHTML = g.map(function (n) { return '<h3>' + esc(n) + '</h3><div class="tiles">' + by[n].map(tile).join('') + '</div>'; }).join('') || '<p class="empty">沒有適合 Lv' + st.lv + ' 的 FATE。</p>';
  }
  function tile(m) {
    var l = LIST.filter(function (r) { return r[5] === m; }), f = l.filter(fits).length;
    return '<a class="tile" href="?m=' + m + (st.lv ? '&amp;lv=' + st.lv : '') + '" data-m="' + m + '"><b>' + esc(mapName(m)) + '</b><span>' + [range(l), l.length + ' 個'].filter(Boolean).join('・') + '</span>' +
      (st.lv && f ? '<span class="fit">適合 Lv' + st.lv + ' 的 ' + f + ' 個</span>' : '') + '</a>';
  }

  function draw() { document.body.classList.toggle('inmap', !!st.m); if (st.m) drawMap(); else drawList(); }
  function url() {
    var p = new URLSearchParams();
    if (st.m) p.set('m', st.m); if (st.id) p.set('id', st.id); if (st.lv) p.set('lv', st.lv); if (st.q && !st.m) p.set('q', st.q); if (st.k) p.set('k', st.k);
    var s = p.toString(); return location.pathname + (s ? '?' + s : '');
  }
  function sync() { history.replaceState(null, '', url()); }
  function go(m, id) {
    st.m = m; st.id = id || 0; st.k = ''; history.pushState(null, '', url()); draw();
    var h = $('main').querySelector('h2'); if (h && !st.id) { h.focus({ preventScroll: true }); window.scrollTo(0, 0); }
  }
  function read() {
    var p = new URLSearchParams(location.search), id = +p.get('id'), one = LIST.filter(function (r) { return r[0] === id; })[0], m = +p.get('m');
    st.id = one ? id : 0; st.m = one ? one[5] : mapIds().indexOf(m) >= 0 ? m : 0;
    st.q = (p.get('q') || '').trim(); st.k = ORDER.split('').filter(function (k) { return (p.get('k') || '').indexOf(k) >= 0; }).join('');
    var keep = 0; try { keep = +localStorage.getItem(LS); } catch (e) {}
    var lv = p.has('lv') ? +p.get('lv') : keep; st.lv = lv >= 1 && lv <= 100 ? Math.floor(lv) : 0;
    $('q').value = st.q; $('lvIn').value = st.lv || '';
  }

  $('main').addEventListener('click', function (e) {
    var b = e.target.closest('[data-flag]');
    if (b) {
      var bad = function () { if (window.Toast) window.Toast.show('複製失敗，請手動輸入：' + b.dataset.flag, 'err'); };
      if (!navigator.clipboard) bad(); else navigator.clipboard.writeText(b.dataset.flag).then(function () { if (window.Toast) window.Toast.show('已複製：' + b.dataset.flag); }, bad);
      return;
    }
    var k = e.target.closest('[data-k]');
    if (k) { var c = k.dataset.k; st.k = ORDER.split('').filter(function (x) { return x === c ? st.k.indexOf(x) < 0 : st.k.indexOf(x) >= 0; }).join(''); drawMap(); sync(); var n = $('main').querySelector('[data-k="' + c + '"]'); if (n) n.focus(); return; }
    var pin = e.target.closest('.pin'); if (pin) { st.id = +pin.dataset.id; flash(st.id, true); sync(); return; }
    var a = e.target.closest('a[data-m]');
    if (a && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.button) { e.preventDefault(); go(+a.dataset.m, +a.dataset.f || 0); }
  });
  $('main').addEventListener('change', function (e) { if (e.target.id === 'mapSel') go(+e.target.value); });
  var over = function (e) { var li = e.target.closest && e.target.closest('.ft'); if (st.m && li) hot(li.dataset.id); };
  $('main').addEventListener('mouseover', over); $('main').addEventListener('focusin', over);
  var t = 0;
  $('q').addEventListener('input', function () { clearTimeout(t); var el = this; t = setTimeout(function () { st.q = el.value.trim(); st.m = 0; st.id = 0; draw(); sync(); }, 150); });
  $('lvIn').addEventListener('input', function () {
    var v = Math.floor(+this.value); st.lv = v >= 1 && v <= 100 ? v : 0;
    try { if (st.lv) localStorage.setItem(LS, String(st.lv)); else localStorage.removeItem(LS); } catch (e) {}
    draw(); sync();
  });
  window.addEventListener('popstate', function () { read(); draw(); });
  window.addEventListener('storage', function (e) {
    if (DB && (!e.key || Object.keys(DB.items).some(function (i) { return DB.items[i][2] && DB.items[i][2][1] === e.key; }))) draw();
  });
  window.addEventListener('pageshow', function (e) { if (e.persisted && DB) draw(); });

  function get(f) { return fetch('../../data/' + f).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }); }
  Promise.all([get('fates.json'), get('maps.json')]).then(function (d) {
    DB = d[0]; LIST = DB.data; d[1].data.forEach(function (m) { MAPS.set(m.id, m); });
    read(); draw();
  }).catch(function () { $('main').innerHTML = '<p class="empty">資料讀不到，請重新整理。</p>'; });
})();
