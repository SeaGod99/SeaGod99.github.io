// hunt.js — 撒嬌甕的提示 → 還剩哪些地方（/tools/crescent-treasure/）。純函式，不碰畫面；validate-crescent.mjs 拿真座標模擬核對。
//
// 遊戲的提示（台服客戶端 LogMessage 10986～10989）：「財寶好像是在{八個方向}方向{很近｜不遠｜稍遠｜很遠}的地方！」
// 方向以你站的位置為準，每個方向各管 45 度。四級距離各是幾碼，遊戲資料裡沒有，EDGE 是玩家慣用的說法，還沒在台服逐級量過。
// 所以**只刪掉「怎麼算都不可能」的**：你在地圖上點的位置會差一點（ME 碼），距離的界線也放寬（SLACK）。
// 寧可多留幾個，不可以把真的那一個刪掉——那樣使用者會白跑，而且看不出是這頁的錯。
(function () {
  'use strict';
  var DIRS = ['正北', '東北', '正東', '東南', '正南', '西南', '正西', '西北'], FAR = ['很近', '不遠', '稍遠', '很遠'];
  var UNIT = 50, EDGE = [25, 100, 200], SLACK = 2.1, ME = 25;       // UNIT＝地圖座標一格幾碼
  function gap(a, b) { return Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1])) * UNIT; }
  /** a 看 b 的角度：正北 0、順時針（地圖的 y 往下是南） */
  function angle(a, b) { return (Math.atan2(b[0] - a[0], a[1] - b[1]) * 180 / Math.PI + 360) % 360; }
  function dirOf(a, b) { return Math.round(angle(a, b) / 45) % 8; }
  function farOf(d) { for (var i = 0; i < EDGE.length; i++) if (d < EDGE[i]) return i; return EDGE.length; }
  /** 這句提示和這個點合不合：0＝不可能、1＝勉強（在誤差裡）、2＝吻合。提示＝{ at:[x,y], dir:0～7｜null, far:0～3｜null } */
  function fit(hint, p) {
    var d = gap(hint.at, p), ok = 2;
    if (hint.far != null) {
      var lo = hint.far ? EDGE[hint.far - 1] : 0, hi = hint.far < EDGE.length ? EDGE[hint.far] : Infinity;
      if (d < lo || d >= hi) { if (d < lo / SLACK - ME || d >= hi * SLACK + ME) return 0; ok = 1; }
    }
    if (hint.dir != null && d > ME) {
      var off = Math.abs(((angle(hint.at, p) - hint.dir * 45) % 360 + 540) % 360 - 180);
      if (off > 22.5) { if (off > 22.5 + Math.asin(ME / d) * 180 / Math.PI + 2) return 0; ok = 1; }
    }
    return ok;
  }
  /** 全部提示都合的點：[[點的索引, 1｜2]…]，吻合的在前、再照離你近的排 */
  function left(pts, hints, me) {
    var out = [];
    pts.forEach(function (p, i) { var k = hints.reduce(function (m, h) { return m && Math.min(m, fit(h, p)); }, 2); if (k) out.push([i, k]); });
    return out.sort(function (a, b) { return b[1] - a[1] || gap(me, pts[a[0]]) - gap(me, pts[b[0]]) || a[0] - b[0]; });
  }
  window.CrescentHunt = { DIRS: DIRS, FAR: FAR, UNIT: UNIT, EDGE: EDGE, gap: gap, dirOf: dirOf, farOf: farOf, fit: fit, left: left };
})();
