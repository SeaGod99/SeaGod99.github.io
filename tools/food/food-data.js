// food-data.js — 料理／藥品加成的純計算（不碰 DOM）。資料是 data/foods.json。
//
// 一筆加成 b＝[屬性 id, 是否百分比, NQ 值, NQ 上限, HQ 值, HQ 上限]。
// 百分比的算法與製作模擬器相同（crafting-sim.js 的 bonusValue）：floor(沒吃的數值 × %)，超過上限取上限。
// 固定值（低階料理的「耐力 +1」）沒有上限，資料裡的上限是 0——**不可以拿 0 去封頂**，那樣會變成 +0。
(function () {
  'use strict';

  /** 這一筆在 HQ／NQ 下的 [是否百分比, 值, 上限] */
  function side(b, hq) { return hq ? [b[1], b[4], b[5]] : [b[1], b[2], b[3]]; }

  /** 實際加多少。base 沒填（null）時回「最多能加多少」。 */
  function actual(b, hq, base) {
    var s = side(b, hq);
    if (!s[0]) return s[1];
    if (base == null) return s[2];
    return Math.min(Math.floor(base * s[1] / 100), s[2]);
  }

  /** 沒吃的數值要到多少才加得滿；固定值回 0（本來就是滿的） */
  function fullAt(b, hq) {
    var s = side(b, hq);
    return s[0] ? Math.ceil(s[2] * 100 / s[1]) : 0;
  }

  /** 沒有 HQ 的東西永遠看 NQ 那一組 */
  function useHq(x, hq) { return !!(hq && x.hq); }

  function duration(sec) {
    if (sec < 60) return sec + ' 秒';
    return sec % 3600 === 0 ? sec / 3600 + ' 小時' : sec / 60 + ' 分鐘';
  }

  window.FoodData = { side: side, actual: actual, fullAt: fullAt, useHq: useHq, duration: duration };
})();
