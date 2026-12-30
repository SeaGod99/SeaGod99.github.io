// plan.js — 製作職練級路線的算法（/tools/crafter-leveling/ 與它的回歸共用，不碰畫面）
//
// 一次交納（turn）＝一個可以交的東西交一次：重建與收藏品是一件，理符是一張交到滿。
// 走法：從目前等級開始一次一次交，升級多出來的經驗留到下一級，每次都挑當下最划算的那一種。
// 做東西本身也會給經驗，但是查不到數字，所以沒算——算出來的件數只會多、不會少。
window.CrafterPlan = (function () {
  'use strict';
  var COL = null;      // 欄名 → 位置

  /** 某個職業的所有交法 */
  function optionsOf(db, leves, job, tier) {
    COL = {}; db.columns.forEach(function (k, i) { COL[k] = i; });
    var out = db.turnIn.filter(function (t) { return t[COL.job] === job; }).map(function (t) {
      return { k: t[COL.kind] ? 'c' : 'h', id: t[COL.itemId], recipe: t[COL.recipeId], lv: t[COL.lv], to: t[COL.to], rate: t[COL.rateLow + tier],
        exp: t[COL.expLow + tier], items: [[t[COL.itemId], 1]], n: 1, allow: 0, gil: 0, money: t[COL.money], pay: t[COL.low + tier] };
    });
    var name = db.jobs[job], last = leves.expToNext.length - 10;
    leves.data.forEach(function (l) {
      if (l.job !== name) return;
      var turns = l.repeats + 1, items = l.turnIn.map(function (t) { return [t.itemId, t.count * turns]; });
      // 進了最後十級之後，交更早的理符只給 1,000（同理符頁的 stale()）
      out.push({ k: 'l', id: l.id, name: l.name, at: l.at, recipe: l.turnIn[0].recipeId, lv: l.level, to: l.level < last ? last - 1 : 99,
        exp: l.exp * turns, items: items, n: items.reduce(function (n, t) { return n + t[1]; }, 0), allow: l.allowance, gil: l.gil * turns, money: 0, pay: 0 });
    });
    return out;
  }

  /** 做這些成品要買的材料：[[id, 數量], …]。一次做出好幾個的進位 */
  function materials(db, items) {
    var need = new Map();
    items.forEach(function (t) {
      var m = db.mats[t[0]]; if (!m) return;
      var times = Math.ceil(t[1] / m[0]);
      for (var i = 1; i < m.length; i += 2) need.set(m[i], (need.get(m[i]) || 0) + m[i + 1] * times);
    });
    return Array.from(need);
  }
  /** 交一次的材料錢（用單價估，挑哪一種時用）：有材料查不到價錢就是 null */
  function unitCost(db, o, priceOf) {
    var sum = 0, ok = true;
    o.items.forEach(function (t) {
      var m = db.mats[t[0]]; if (!m) { ok = false; return; }
      for (var i = 1; i < m.length; i += 2) { var p = priceOf(m[i]); if (p == null) ok = false; else sum += p * m[i + 1] * t[1] / m[0]; }
    });
    return ok ? sum - o.gil : null;
  }

  /** 這個等級能交的。q.use＝{h, c, l}，l 是 'need'（沒別的可交才接）／'any'／'no' */
  function open(opts, lv, use) {
    var can = opts.filter(function (o) { return o.lv <= lv && lv <= o.to; });
    var rest = can.filter(function (o) { return o.k === 'l' ? use.l === 'any' : use[o.k]; });
    return rest.length || use.l !== 'need' ? rest : can.filter(function (o) { return o.k === 'l'; });
  }
  /** 照挑法排：'item' 每件經驗高的在前；'gil' 每點經驗的材料錢少的在前（查不到價錢的排最後） */
  function rank(db, list, by, priceOf) {
    var each = function (o) { return o.exp / o.n; };
    if (by !== 'gil') return list.slice().sort(function (a, b) { return each(b) - each(a) || a.allow - b.allow || b.lv - a.lv || a.id - b.id; });
    var c = new Map(list.map(function (o) { var g = unitCost(db, o, priceOf); return [o, g == null ? Infinity : g / o.exp]; }));
    return list.slice().sort(function (a, b) { var x = c.get(a), y = c.get(b); return x === y ? each(b) - each(a) || a.id - b.id : x - y; });
  }

  /** 路線：{ segs: [{o, from, to, n}], stuck: 卡在幾級（沒有東西可以交） }
      q.by：item／gil 見 rank()；few＝少換配方，手上這一種每件還有最高的 STAY 成就繼續做。q.allow＝「能用就用」時最多花幾點理符配額 */
  var STAY = 0.7;
  function plan(db, need, opts, q, priceOf) {
    var lv = q.lv, xp = q.xp || 0, segs = [], at = {}, left = q.use.l === 'any' && q.allow >= 0 ? q.allow : Infinity;
    while (lv < q.to) {
      var list = at[lv] || (at[lv] = rank(db, open(opts, lv, q.use), q.by, priceOf)), s = segs[segs.length - 1];
      var o = list.find(function (x) { return x.allow <= left; }) || list[0];      // 配額用完了、又沒別的可交，還是只能接理符
      if (!o) return { segs: segs, stuck: lv };
      if (q.by === 'few' && s && s.o.allow <= left && list.indexOf(s.o) >= 0 && s.o.exp / s.o.n >= o.exp / o.n * STAY) o = s.o;
      if (!s || s.o !== o) segs.push(s = { o: o, from: lv, to: lv, n: 0 });
      s.n++; xp += o.exp; left -= o.allow;
      while (lv < 100 && xp >= need[lv]) { xp -= need[lv]; lv++; }
      s.to = lv;
    }
    return { segs: segs, stuck: 0 };
  }

  /** 整條路線要做的成品、材料、配額、票據 */
  function totals(db, segs) {
    var items = new Map(), pay = new Map(), t = { made: 0, allow: 0, sheets: 0, gil: 0 };
    segs.forEach(function (s) {
      t.made += s.o.n * s.n; t.allow += s.o.allow * s.n; t.gil += s.o.gil * s.n; if (s.o.k === 'l') t.sheets += s.n;
      if (s.o.money) pay.set(s.o.money, (pay.get(s.o.money) || 0) + s.o.pay * s.n);
      s.o.items.forEach(function (x) { items.set(x[0], (items.get(x[0]) || 0) + x[1] * s.n); });
    });
    t.items = Array.from(items); t.pay = Array.from(pay); t.mats = materials(db, t.items);
    return t;
  }

  /** 買 n 個要多少：市場掛單從便宜的買起，貴過 NPC 的部分改跟 NPC 買。{g, npc: 幾個跟 NPC 買, est: 掛單不夠用估的, none: 買不到} */
  function buy(rec, vendor, n) {
    var L = ((rec && rec.listings) || []).filter(function (l) { return !vendor || l.pricePerUnit < vendor; }).sort(function (a, b) { return a.pricePerUnit - b.pricePerUnit; });
    var left = n, g = 0;
    for (var i = 0; i < L.length && left > 0; i++) { var q = Math.min(left, L[i].quantity); g += q * L[i].pricePerUnit; left -= q; }
    if (!left) return { g: g, npc: 0, est: 0, none: false };
    if (vendor) return { g: g + left * vendor, npc: left, est: 0, none: false };
    if (!L.length) return { g: 0, npc: 0, est: 0, none: true };
    return { g: g + left * L[L.length - 1].pricePerUnit, npc: 0, est: left, none: false };
  }

  return { optionsOf: optionsOf, open: open, rank: rank, plan: plan, totals: totals, materials: materials, unitCost: unitCost, buy: buy };
})();
