// route.js — 挖寶路線的算法（/tools/treasure-route/）。純函式，不碰畫面；validate-treasure-route.mjs 拿暴力解核對。
//
// 一張地圖裡：先傳送到某個傳送點，之後每一站可以從上一站直接飛過去，也可以再傳送一次。
// 傳送一次算 HOP 格：唱傳送加讀取大約十幾秒，飛行坐騎一秒大約 0.4 格，所以當成飛 5 格。這是估的，不是遊戲數據。
// 距離是兩個座標的直線，不管地形高低。跨地圖一定要傳送，所以先去哪一張都一樣，順序固定照遊戲的地圖順序。
(function () {
  'use strict';
  var HOP = 5, EXACT = 13;                                               // 13 個點以內把所有順序都算過
  function gap(a, b) { return Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1])); }

  /**
   * pts＝[[x,y]…]、starts＝[{name, at:[x,y], extra?}…]（extra＝從別張圖走進來多花的格數）
   * from＝[x,y] 現在站的地方（選填）：第一站就可以直接走過去，不一定要先傳送（新月島找寶用）。
   * → { order:[pts 的索引…], legs:[{from: starts 的索引｜-1＝從上一站直接飛, fly}…], cost }
   */
  function plan(pts, starts, hop, from) {
    hop = hop == null ? HOP : hop;
    var n = pts.length; if (!n) return { order: [], legs: [], cost: 0 };
    // 到每一站最近的傳送點
    var tp = pts.map(function (p) {
      var best = { cost: Infinity, i: -1, fly: 0 };
      starts.forEach(function (s, i) { var d = gap(s.at, p), c = d + hop + (s.extra || 0); if (c < best.cost - 1e-9) best = { cost: c, i: i, fly: d }; });
      return best;
    });
    if (!starts.length) tp = pts.map(function () { return { cost: from ? Infinity : 0, i: -1, fly: 0 }; });
    var walk = function (a, b) { return a < 0 ? from ? gap(from, pts[b]) : Infinity : gap(pts[a], pts[b]); };
    var step = function (a, b) { return Math.min(walk(a, b), tp[b].cost); };
    var order = n <= EXACT ? exact(n, step) : rough(n, step), cost = 0;
    var legs = order.map(function (b, k) {
      var a = k ? order[k - 1] : -1, d = walk(a, b);
      cost += step(a, b);
      return d <= tp[b].cost ? { from: -1, fly: d } : { from: tp[b].i, fly: tp[b].fly };
    });
    return { order: order, legs: legs, cost: cost };
  }
  function exact(n, step) {
    var full = 1 << n, best = new Float64Array(full * n).fill(Infinity), prev = new Int8Array(full * n).fill(-1), i, j, m;
    for (i = 0; i < n; i++) best[(1 << i) * n + i] = step(-1, i);
    for (m = 1; m < full; m++) for (i = 0; i < n; i++) {
      var c = best[m * n + i]; if (!(m >> i & 1) || c === Infinity) continue;
      for (j = 0; j < n; j++) { if (m >> j & 1) continue; var k = (m | 1 << j) * n + j, v = c + step(i, j); if (v < best[k] - 1e-9) { best[k] = v; prev[k] = i; } }
    }
    var end = 0; for (i = 1; i < n; i++) if (best[(full - 1) * n + i] < best[(full - 1) * n + end] - 1e-9) end = i;
    var out = [], mask = full - 1; while (end >= 0) { out.unshift(end); var p = prev[mask * n + end]; mask ^= 1 << end; end = p; }
    return out;
  }
  /** 點太多時：每次挑最近的，再反覆把一段倒過來，直到沒有更短的 */
  function rough(n, step) {
    var left = [], out = [], at = -1, i, j; for (i = 0; i < n; i++) left.push(i);
    while (left.length) { left.sort(function (a, b) { return step(at, a) - step(at, b) || a - b; }); at = left.shift(); out.push(at); }
    var sum = function (o) { return o.reduce(function (s, b, k) { return s + step(k ? o[k - 1] : -1, b); }, 0); }, cur = sum(out), better = true;
    while (better) {
      better = false;
      for (i = 0; i < n - 1; i++) for (j = i + 1; j < n; j++) {
        var t = out.slice(0, i).concat(out.slice(i, j + 1).reverse(), out.slice(j + 1)), v = sum(t);
        if (v < cur - 1e-9) { out = t; cur = v; better = true; }
      }
    }
    return out;
  }

  /** 從一段聊天文字找出地圖和座標：「(阿水) 奧闊帕恰山 ( 12.3 , 14.5 )」→ {name:'阿水', map, at}；names＝{地圖 id: 名稱} */
  function parse(line, names, fold) {
    var t = String(line).replace(/[０-９．，]/g, function (c) { return c === '，' ? ',' : String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }).replace(/[\uE000-\uF8FF]/g, ' ');
    var f = fold(t), hit = null;
    Object.keys(names).forEach(function (id) { var n = fold(names[id]), i = f.indexOf(n); if (i >= 0 && (!hit || n.length > hit.len)) hit = { id: +id, at: i, len: n.length }; });
    if (!hit) return null;
    var r = /(\d{1,2}(?:\.\d+)?)\s*[,、\s]\s*(?:y\s*[:：]?\s*)?(\d{1,2}(?:\.\d+)?)/i.exec(t.slice(hit.at + hit.len));
    if (!r || +r[1] < 1 || +r[2] < 1 || +r[1] > 43 || +r[2] > 43) return null;
    var who = t.slice(0, hit.at).replace(/\[?\d{1,2}:\d{2}(?::\d{2})?\]?/g, ' ').replace(/^\s*\/\S+/, ' ').replace(/[()（）<>＜＞\[\]:：]/g, ' ').trim().split(/\s{2,}|　/).pop() || '';
    return { map: hit.id, at: [+r[1], +r[2]], name: who.slice(0, 12) };
  }

  window.TreasureRoute = { HOP: HOP, EXACT: EXACT, plan: plan, parse: parse, gap: gap };
})();
