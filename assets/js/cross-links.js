/* cross-links.js — 「這張地圖／這件物品／這個任務／這個職業，站上還有哪幾頁查得到」（2026-12-26）
 *
 * 用法：頁面載這支，然後在想放連結的地方輸出一個空的 <nav>，內容由這裡補：
 *     <nav class="xl" data-xl="map"   data-id="4"     data-here="zone"></nav>
 *     <nav class="xl" data-xl="item"  data-id="1675"  data-here="look" data-name="物品名"></nav>
 *     <nav class="xl" data-xl="quest" data-id="65713"></nav>
 *     <nav class="xl" data-xl="job"   data-id="PLD" data-name="騎士" data-lv="70" data-here="level"></nav>
 *     <div class="xl xl-s" data-xl="item" …></div>      清單每一列用的精簡版：只有字、沒有外框；用 div 不用 nav，免得一頁幾十個導覽區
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
  // [代號, 圖示, 說法, 網址, 精簡版的說法]；順序就是 data/links-*.json 的位元順序
  var MAP = [
    ['zone', '🗺️', '地圖待辦', function (id) { return 'tools/zone/?m=' + id; }],
    ['places', '📍', '小地名與傳送點', function (id) { return 'tools/places/?m=' + id; }],
    ['hunts', '🎯', '狩獵目標', function (id) { return 'tools/hunts/?m=' + id; }],
    ['fates', '⚔️', 'FATE', function (id) { return 'tools/fates/?m=' + id; }],
    ['shops', '🏪', 'NPC 商店', function (id) { return 'tools/npc-shops/?m=' + id; }],
    ['weather', '🌦️', '天氣', function (id) { return 'tools/weather/?zone=' + id; }],
    ['mobs', '🐺', '怪物', function (id) { return 'tools/bestiary/?m=' + id; }],
    ['moon', '🏺', '找寶', function (id) { return 'tools/crescent-treasure/?m=' + (+id === 967 ? 'pot' : id); }]
  ];
  var tome = function (t) { return function (id, n) { return 'tools/tome-plan/?t=' + t + '&j=&q=' + e(n); }; };
  var ITEM = [
    ['look', '👗', '同外觀的裝備', function (id) { return 'tools/look-alikes/?id=' + id; }, '同外觀'],
    ['gear', '⚖️', '看數值、跟別件比', function (id) { return 'tools/gear-finder/?c=' + id + '&view=cmp'; }, '比數值'],
    ['worn', '🧍', '哪些 NPC 在穿', function (id) { return 'tools/npc-outfits/?item=' + id; }, '誰在穿'],
    ['furn', '🛋️', '傢俱圖鑑', function (id) { return 'tools/furniture/?id=' + id; }],
    ['box', '📦', '打開會拿到什麼', function (id) { return 'tools/containers/?id=' + id; }],
    ['from', '📦', '哪些箱子開得出來', function (id, n) { return 'tools/containers/?q=' + e(n); }, '哪些箱子有'],
    ['food', '🍲', '實際加多少', function (id, n) { return 'tools/food/?n=' + e(n); }],
    ['med', '🧪', '實際加多少', function (id, n) { return 'tools/food/?k=med&n=' + e(n); }],
    ['tome1', '🪙', '用詩學換', tome(1)],
    ['tome2', '🪙', '用天道換', tome(2)],
    ['tome3', '🪙', '用數理換', tome(3)],
    ['bonus', '⛏️', '採集點加成', function (id, n) { return 'tools/gathering-bonus/?lv=0&q=' + e(n); }],
    ['calc', '🛠️', '放進配裝計算', function (id) { return 'tools/gear-calc/?add=' + id; }, '放進配裝'],
    ['glam', '📸', '看玩家怎麼搭', function (id) { return 'tools/glamour/?item=' + id; }, '怎麼搭'],
    ['photo', '🗡️', '看拿在手上的照片', function (id) { return 'tools/weapon-gallery/?id=' + id; }, '看照片'],
    ['house', '🏡', '看擺出來的照片', function (id) { return 'tools/house-gallery/?id=' + id; }, '看照片'],
    ['mobs', '🐺', '哪些怪會掉', function (id) { return 'tools/bestiary/?i=' + id; }, '哪些怪會掉'],
    ['moon', '🌙', '新月島打幾場換得到', function (id) { return 'tools/crescent-plan/?id=' + id; }, '打幾場換得到'],
    ['space', '🛰️', '升下一階還要幾個任務', function (id) { return 'tools/cosmic-tools/?id=' + id; }, '還要幾個任務']
  ];
  // 職業不用對照表：哪一頁收哪些職業是固定的。網址拿到 (縮寫, 名稱, 等級)，等級可能是空的
  var FIGHT = 'PLD WAR DRK GNB WHM SCH AST SGE MNK DRG NIN SAM RPR VPR BRD MCH DNC BLM SMN RDM PCT BLU'.split(' ');
  var HAND = 'CRP BSM ARM GSM LTW WVR ALC CUL MIN BTN FSH'.split(' ');                             // 前八個是製作職；順序＝配裝計算的職業序
  var BASE = { GLA: 'PLD', MRD: 'WAR', CNJ: 'WHM', PGL: 'MNK', LNC: 'DRG', ROG: 'NIN', ARC: 'BRD', THM: 'BLM', ACN: 'SMN' };
  var fight = function (f) { return function (a, n, lv) { a = BASE[a] || a; return FIGHT.indexOf(a) >= 0 ? f(a, n, lv) : ''; }; };
  var hand = function (from, to, f) { return function (a, n, lv) { var i = HAND.indexOf(a); return i >= from && i < to ? f(i, n, lv) : ''; }; };
  var JOB = [
    ['level', '🛡️', '練級裝備', function (a, n, lv) { return 'tools/leveling-gear/?job=' + a + (lv ? '&lv=' + lv : ''); }],
    ['gear', '🔎', '找裝備', function (a, n, lv) { a = BASE[a] || a; return FIGHT.concat(HAND).indexOf(a) >= 0 ? 'tools/gear-finder/?j=' + a + (lv ? '&lv=-' + lv : '') : ''; }],
    ['tome', '🪨', '神典石能換什麼', fight(function (a, n, lv) { return lv && lv < 50 ? '' : 'tools/tome-plan/?j=' + a; })],
    ['calc', '🛠️', '配裝計算', hand(0, 11, function (i) { return 'tools/gear-calc/?j=' + i; })],
    ['quests', '⚔️', '職業任務', fight(function (a) { return 'tools/job-quests/?j=' + a; })],
    ['clog', '📓', '製作筆記', hand(0, 8, function (i) { return 'tools/crafting-log/?job=' + (i + 8); })],
    ['climb', '🧵', '練級路線', hand(0, 8, function (i, n, lv) { return lv && lv >= 100 ? '' : 'tools/crafter-leveling/?job=' + HAND[i] + (lv ? '&lv=' + lv : ''); })],
    ['leves', '📜', '製作理符', hand(0, 8, function (i, n, lv) { return 'tools/leves/?job=' + e(n) + (lv ? '&lv=' + lv : ''); })],
    ['cosmic', '🛰️', '宇宙工具', hand(0, 11, function (i) { return 'tools/cosmic-tools/?job=' + HAND[i]; })],
    ['bonus', '⛏️', '採集點加成', hand(8, 10, function (i, n, lv) { return 'tools/gathering-bonus/?j=' + (i - 8) + (lv ? '&lv=' + Math.max(50, Math.ceil(lv / 10) * 10) : ''); })],     // 那一頁每 10 級一段
    ['codex', '📘', '技能', function (a, n) { return a !== 'ADV' && n ? 'tools/action-codex/?job=' + e(n) : ''; }],
    ['bar', '⌨️', '排快速鍵', function (a) { a = BASE[a] || a; return FIGHT.concat(HAND).indexOf(a) >= 0 ? 'tools/hotbar/?job=' + a : ''; }]
  ];
  var KIND = {
    map: { file: 'links-map.json', label: '這張地圖', list: MAP },
    item: { file: 'links-item.json', label: '這件物品', list: ITEM },
    quest: { file: 'links-quest.json', label: '這個任務' },
    job: { label: '這個職業' }
  };

  function esc(s) { return window.SGT_esc(s); }

  // ── 對照表：畫面上真的有那一種 <nav> 才載 ──────────────────
  var load = {}, ready = { job: {} };
  function get(kind) {
    return load[kind] || (load[kind] = fetch(ROOT + 'data/' + KIND[kind].file).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (j) {
      if (kind === 'quest') return (ready[kind] = j.data);
      for (var m = {}, id = 0, i = 0; i < j.d.length; i += 2) m[id += j.d[i]] = j.d[i + 1];
      return (ready[kind] = m);
    }).catch(function () { return (ready[kind] = {}); }));
  }

  /** → [[圖示, 說法, 網址, 精簡版的說法?], …] */
  function linksOf(kind, id, name, here, lv) {
    var v = ready[kind] && ready[kind][id], skip = (here || '').split(' ');
    if (kind === 'job') return JOB.map(function (x) { return [x[1], x[2], skip.indexOf(x[0]) < 0 && x[3](id, name, lv)]; }).filter(function (x) { return x[2]; });
    if (!v) return [];
    if (kind === 'quest') {
      var out = [];
      if (v.b && skip.indexOf('blue') < 0) out.push(['📘', '藍色任務清單', 'tools/blue-quests/?st=all&q=' + e(name)]);
      if (v.s && skip.indexOf('story') < 0) out.push(['📖', '在哪條支線故事裡', 'tools/side-stories/?id=' + id]);
      if (v.j && skip.indexOf('job') < 0) out.push(['🛡️', '職業任務進度', 'tools/job-quests/?j=' + v.j]);
      if (v.u && skip.indexOf('unlock') < 0) out.push(['🗝️', '解鎖了什麼', 'tools/unlock-index/?id=' + e(v.u)]);
      return out;
    }
    return KIND[kind].list.filter(function (x, i) { return v & (1 << i) && skip.indexOf(x[0]) < 0; }).map(function (x) { return [x[1], x[2], x[3](id, name), x[4]]; });
  }

  function fill(nav) {
    var kind = nav.getAttribute('data-xl'), id = nav.getAttribute('data-id'), lv = nav.getAttribute('data-lv') || '', key = kind + id + '@' + lv, small = nav.classList.contains('xl-s');
    if (!KIND[kind] || nav.getAttribute('data-on') === key) return;
    if (!id) { nav.hidden = true; nav.innerHTML = ''; nav.setAttribute('data-on', key); return; }     // 還沒選職業
    if (!ready[kind]) { get(kind).then(function () { if (nav.isConnected) fill(nav); }); return; }
    var name = nav.getAttribute('data-name') || '', l = linksOf(kind, id, name, nav.getAttribute('data-here'), lv);
    nav.setAttribute('data-on', key);
    if (nav.tagName !== 'NAV') nav.setAttribute('role', 'group');
    nav.setAttribute('aria-label', (small && name || KIND[kind].label) + '在其他頁');
    nav.hidden = !l.length;
    nav.innerHTML = l.length ? (small ? '' : '<span class="xl-t">' + KIND[kind].label + '：</span>') + l.map(function (x) {
      return '<a href="' + ROOT + x[2] + '">' + (small ? '' : '<span aria-hidden="true">' + x[0] + '</span> ') + esc(small && x[3] || x[1]) + '</a>';
    }).join('') : '';
  }
  function scan() { var l = document.querySelectorAll('.xl[data-xl]'); for (var i = 0; i < l.length; i++) fill(l[i]); }

  function start() {
    var st = document.createElement('style');
    st.textContent = '.xl{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:10px 0;font-size:.82rem;min-height:32px}.xl[hidden]{display:none}' +
      '.xl .xl-t{color:var(--text-muted)}' +
      '.xl a{display:inline-flex;align-items:center;gap:5px;min-height:32px;padding:0 11px;border:1px solid var(--border);border-radius:16px;background:var(--bg-surface);color:var(--text-dim);text-decoration:none;white-space:nowrap}' +
      '.xl a:hover,.xl a:focus-visible{color:var(--gold);border-color:var(--gold)}.xl a:focus-visible{outline:2px solid var(--gold);outline-offset:2px}' +
      '.xl-s{gap:0 14px;margin:0;min-height:0;font-size:.74rem}.xl-s a{min-height:26px;padding:0;border:0;border-radius:4px;background:none;font-size:inherit;text-decoration:underline;text-decoration-color:var(--border-hover);text-underline-offset:3px}' +
      '@media (pointer:coarse){.xl a{min-height:44px;border-radius:22px;padding:0 14px}.xl-s{gap:0 18px}.xl-s a{padding:0;border-radius:4px}}';
    document.head.appendChild(st);
    scan();
    new MutationObserver(scan).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-id', 'data-lv'] });
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);

  window.CrossLinks = { get: get, linksOf: linksOf, MAP: MAP, ITEM: ITEM, JOB: JOB };
})();
