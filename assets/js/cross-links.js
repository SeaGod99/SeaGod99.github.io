/* cross-links.js — 「這張地圖／這件物品／這個任務，站上還有哪幾頁查得到」（2026-12-26）
 *
 * 用法：頁面載這支，然後在想放連結的地方輸出一個空的 <nav>，內容由這裡補：
 *     <nav class="xl" data-xl="map"   data-id="4"     data-here="zone"></nav>
 *     <nav class="xl" data-xl="item"  data-id="1675"  data-here="look" data-name="物品名"></nav>
 *     <nav class="xl" data-xl="quest" data-id="65713"></nav>
 *   data-here＝目前這一頁的代號（不連回自己），可以用空格隔開好幾個；data-name 只有料理和「用名稱查」的頁需要。
 * 頁面整段重畫、或只改 data-id 都會自動跟上（MutationObserver），不必呼叫任何東西。
 *
 * 一條連結都沒有的時候整個 <nav> 收起來；資料載不到也是收起來——這是額外的方便，不能擋住頁面本身。
 * 對照表由 scripts/build-cross-links.mjs 產生，只收「點過去真的查得到」的；位元順序兩邊要一致（validate-cross-links.mjs）。
 */
(function () {
  'use strict';
  var me = document.currentScript, ROOT = me ? me.src.replace(/assets\/js\/cross-links\.js.*$/, '') : '/';
  var e = encodeURIComponent;
  // [代號, 圖示, 說法, 網址]；順序就是 data/links-*.json 的位元順序
  var MAP = [
    ['zone', '🗺️', '地圖待辦', function (id) { return 'tools/zone/?m=' + id; }],
    ['places', '📍', '小地名與傳送點', function (id) { return 'tools/places/?m=' + id; }],
    ['hunts', '🎯', '狩獵目標', function (id) { return 'tools/hunts/?m=' + id; }],
    ['fates', '⚔️', 'FATE', function (id) { return 'tools/fates/?m=' + id; }],
    ['shops', '🏪', 'NPC 商店', function (id) { return 'tools/npc-shops/?m=' + id; }],
    ['weather', '🌦️', '天氣', function (id) { return 'tools/weather/?zone=' + id; }]
  ];
  var tome = function (t) { return function (id, n) { return 'tools/tome-plan/?t=' + t + '&j=&q=' + e(n); }; };
  var ITEM = [
    ['look', '👗', '同外觀的裝備', function (id) { return 'tools/look-alikes/?id=' + id; }],
    ['gear', '⚖️', '看數值、跟別件比', function (id) { return 'tools/gear-finder/?c=' + id + '&view=cmp'; }],
    ['worn', '🧍', '哪些 NPC 在穿', function (id) { return 'tools/npc-outfits/?item=' + id; }],
    ['furn', '🛋️', '傢俱圖鑑', function (id) { return 'tools/furniture/?id=' + id; }],
    ['box', '📦', '打開會拿到什麼', function (id) { return 'tools/containers/?id=' + id; }],
    ['from', '📦', '哪些箱子開得出來', function (id, n) { return 'tools/containers/?q=' + e(n); }],
    ['food', '🍲', '實際加多少', function (id, n) { return 'tools/food/?n=' + e(n); }],
    ['med', '🧪', '實際加多少', function (id, n) { return 'tools/food/?k=med&n=' + e(n); }],
    ['tome1', '🪙', '用詩學換', tome(1)],
    ['tome2', '🪙', '用天道換', tome(2)],
    ['tome3', '🪙', '用數理換', tome(3)],
    ['bonus', '⛏️', '採集點加成', function (id, n) { return 'tools/gathering-bonus/?lv=0&q=' + e(n); }]
  ];
  var KIND = {
    map: { file: 'links-map.json', label: '這張地圖', list: MAP },
    item: { file: 'links-item.json', label: '這件物品', list: ITEM },
    quest: { file: 'links-quest.json', label: '這個任務' }
  };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  // ── 對照表：畫面上真的有那一種 <nav> 才載 ──────────────────
  var load = {}, ready = {};
  function get(kind) {
    return load[kind] || (load[kind] = fetch(ROOT + 'data/' + KIND[kind].file).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (j) {
      if (kind === 'quest') return (ready[kind] = j.data);
      for (var m = {}, id = 0, i = 0; i < j.d.length; i += 2) m[id += j.d[i]] = j.d[i + 1];
      return (ready[kind] = m);
    }).catch(function () { return (ready[kind] = {}); }));
  }

  /** → [[圖示, 說法, 網址], …] */
  function linksOf(kind, id, name, here) {
    var v = ready[kind] && ready[kind][id], skip = (here || '').split(' ');
    if (!v) return [];
    if (kind === 'quest') {
      var out = [];
      if (v.b && skip.indexOf('blue') < 0) out.push(['📘', '藍色任務清單', 'tools/blue-quests/?st=all&q=' + e(name)]);
      if (v.j && skip.indexOf('job') < 0) out.push(['🛡️', '職業任務進度', 'tools/job-quests/?j=' + v.j]);
      if (v.u && skip.indexOf('unlock') < 0) out.push(['🗝️', '解鎖了什麼', 'tools/unlock-index/?id=' + e(v.u)]);
      return out;
    }
    return KIND[kind].list.filter(function (x, i) { return v & (1 << i) && skip.indexOf(x[0]) < 0; }).map(function (x) { return [x[1], x[2], x[3](id, name)]; });
  }

  function fill(nav) {
    var kind = nav.getAttribute('data-xl'), id = nav.getAttribute('data-id'), key = kind + id;
    if (!KIND[kind] || !id || nav.getAttribute('data-on') === key) return;
    if (!ready[kind]) { get(kind).then(function () { if (nav.isConnected) fill(nav); }); return; }
    var l = linksOf(kind, id, nav.getAttribute('data-name') || '', nav.getAttribute('data-here'));
    nav.setAttribute('data-on', key);
    nav.setAttribute('aria-label', KIND[kind].label + '在其他頁');
    nav.hidden = !l.length;
    nav.innerHTML = l.length ? '<span class="xl-t">' + KIND[kind].label + '：</span>' + l.map(function (x) {
      return '<a href="' + ROOT + x[2] + '"><span aria-hidden="true">' + x[0] + '</span> ' + esc(x[1]) + '</a>';
    }).join('') : '';
  }
  function scan() { var l = document.querySelectorAll('nav.xl'); for (var i = 0; i < l.length; i++) fill(l[i]); }

  function start() {
    var st = document.createElement('style');
    st.textContent = '.xl{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:10px 0;font-size:.82rem;min-height:32px}.xl[hidden]{display:none}' +
      '.xl .xl-t{color:var(--text-muted)}' +
      '.xl a{display:inline-flex;align-items:center;gap:5px;min-height:32px;padding:0 11px;border:1px solid var(--border);border-radius:16px;background:var(--bg-surface);color:var(--text-dim);text-decoration:none;white-space:nowrap}' +
      '.xl a:hover,.xl a:focus-visible{color:var(--gold);border-color:var(--gold)}.xl a:focus-visible{outline:2px solid var(--gold);outline-offset:2px}' +
      '@media (pointer:coarse){.xl a{min-height:44px;border-radius:22px;padding:0 14px}}';
    document.head.appendChild(st);
    scan();
    new MutationObserver(scan).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-id'] });
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);

  window.CrossLinks = { get: get, linksOf: linksOf, MAP: MAP, ITEM: ITEM };
})();
