/* peek-island.js — 物品小卡裡，無人島道具的「怎麼拿」與「能拿去做什麼」（2026-12-27）
 *
 * 由 peek.js 在需要時載入，頁面不用載。無人島的 209 件道具只在島上用得到，一般物品那一套對它們沒有意義：
 * 取得方式摘要只寫「採集 Lv.1」，兌換、任務、理符全部沒有，還會叫人加進市場的製作清單。
 * 內容取自無人島頁自己的資料（data/island-*.json），兩邊因此不會講得不一樣。
 *
 * PeekIsland(道具 id, 工具) → Promise<{ src, use }>（兩段 HTML；空字串＝沒有資料）
 *   工具：{ json, esc, copyB, root }，由 peek.js 給
 * 道具互相連到 tools/island/?i=<id>，左鍵一樣開小卡（nav.js 的 PEEK）。
 */
(function () {
  'use strict';
  var FILES = ['materials', 'craftworks', 'recipes', 'buildings', 'animals'], MAP = '無名島', db = null;

  function load(json) {
    return db || (db = Promise.all(FILES.map(function (n) { return json('island-' + n + '.json'); })).then(function (r) {
      return { mats: r[0].data, works: r[1].data, crafts: r[2].data, builds: r[3].data, animals: r[4].data };
    }).catch(function (e) { db = null; throw e; }));
  }

  window.PeekIsland = async function (id, h) {
    var D = await load(h.json), src = [], use = [], page = h.root + 'tools/island/';
    var row = function (to, k, html) { to.push('<li><span class="pk-k">' + k + '</span>' + html + '</li>'); };
    var link = function (x) {
      return (x.name ? '<a href="' + page + '?i=' + x.itemId + '">' + h.esc(x.name) + '</a>' : '（台服未開放）') + (x.qty ? ' ×' + x.qty : '');
    };
    var list = function (l, f, max, unit) {                    // 太長的只列前幾個，講清楚一共有幾個
      return l.slice(0, max).map(f).join('、') + (l.length > max ? ' <span class="pk-dim">等 ' + l.length + ' ' + unit + '</span>' : '');
    };
    var uses = function (key) { return function (x) { return x.name && x[key].some(function (g) { return g.itemId === id; }); }; };
    var mat = D.mats.find(function (x) { return x.itemId === id; }), g = mat && mat.gathering, map = '';

    // ── 怎麼拿 ──
    if (g) {
      var a = g.area, flag = '/coord ' + a.x + ' ' + a.y + ' ' + MAP;
      row(src, '採集', h.esc(g.layerName) + '（' + a.x + ', ' + a.y + '）附近 ' + h.copyB(flag, '複製座標指令') + (g.tool ? '・要有' + link(g.tool) : '・徒手就能採'));
      map = '<button type="button" class="pk-btn" data-pk-map="' + h.esc(JSON.stringify({ mapId: a.mapId, x: a.x, y: a.y, title: mat.name, sub: '採集範圍的中心・' + MAP, flagText: flag })) + '">看地圖</button>';
    }
    D.mats.filter(function (x) { return x.growsIntoItemId === id && x.name; }).forEach(function (x) { row(src, '農場', '種下' + link(x) + '收成'); });
    var from = D.animals.filter(function (x) { return x.name && x.rewards.some(function (r) { return r.itemId === id; }); });
    if (from.length) row(src, '牧場', list(from, function (x) { return '<a href="' + page + '?t=an&amp;an=' + encodeURIComponent(x.name) + '">' + h.esc(x.name) + '</a>'; }, 6, '種動物'));
    D.crafts.filter(function (x) { return x.itemId === id; }).forEach(function (x) { row(src, '人工製作', x.ingredients.map(link).join('、')); });
    D.works.filter(function (x) { return x.itemId === id; }).forEach(function (x) {
      row(src, '工坊生產', x.materials.map(link).join('、') + ' <span class="pk-dim">' + x.craftingTime + ' 小時・價值 ' + x.value + '・工房 Lv' + x.levelReq + '</span>');
    });

    // ── 能拿去做什麼 ──
    if (mat && mat.growsIntoItemId) { var crop = D.mats.find(function (x) { return x.itemId === mat.growsIntoItemId; }); if (crop) row(use, '農場', '種下可收成' + link(crop)); }
    var dig = D.mats.filter(function (x) { return x.name && x.gathering && x.gathering.tool && x.gathering.tool.itemId === id; });
    if (dig.length) row(use, '採集', '可以採到' + list(dig, link, 8, '種'));
    var sizes = D.animals.filter(function (x) { return x.capture && x.capture.itemId === id; }).map(function (x) { return x.sizeName; }).filter(function (x, i, l) { return l.indexOf(x) === i; });
    if (sizes.length) row(use, '捕捉', '抓' + h.esc(sizes.join('、')) + '型動物');
    if (mat && mat.categoryId === 6) row(use, '牧場', '餵動物的飼料');
    var w = D.works.filter(uses('materials')), c = D.crafts.filter(uses('ingredients')), b = D.builds.filter(uses('materials')), only = function (x) { return link({ itemId: x.itemId, name: x.name }); };
    if (w.length) row(use, '工坊生產', list(w, only, 8, '種'));
    if (c.length) row(use, '人工製作', list(c, only, 8, '種'));
    if (b.length) row(use, '建築', list(b, function (x) { return h.esc(x.name); }, 6, '座'));

    var ul = function (l) { return l.length ? '<ul>' + l.join('') + '</ul>' : ''; };
    return { src: ul(src) + map, use: ul(use) };
  };
})();
