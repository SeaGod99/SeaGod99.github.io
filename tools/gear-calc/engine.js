// engine.js — 製作採集配裝的算式（/tools/gear-calc/）。不碰畫面，回歸直接測這一支。
//
// 單件：每項數值＝min(上限, 裝備自帶 ＋ 魔晶石)，上限＝四捨五入(il[品級][stat] × pct[部位][stat] ÷ 1000)。
//   自帶就超過上限的（魚叉的 GP）照自帶的算。
// 整套：底（CP 180／GP 400）＋各件＋專家之證，再各自加料理、藥品（都從沒吃之前的總數算，去小數、不超過上限）。
// 一套的樣子：{lv, spec, food:[id,hq], med:[id,hq], tgt:[a,b,c], sl:{部位鍵:{id, hq, m:[魔晶石代碼…5]}}}
//   魔晶石代碼＝stat × 12 ＋（階 − 1），沒鑲是 -1。
(function (root) {
  'use strict';
  var SLOTS = [['1', '主手'], ['2', '副手'], ['3', '頭部'], ['4', '身體'], ['5', '手臂'], ['7', '腿部'], ['8', '腳部'], ['9', '耳飾'], ['10', '項鍊'], ['11', '手鐲'], ['12a', '戒指 1'], ['12b', '戒指 2']];

  function create(DB) {
    var byId = new Map(DB.gear.map(function (g) { return [g[0], g]; })), foods = new Map(DB.foods.map(function (f) { return [f[0], f]; }));
    function statsOf(job) { return job < 8 ? [0, 1, 2] : [3, 4, 5]; }
    function slotOf(key) { return parseInt(key, 10); }
    function cap(g, s) { return Math.round(DB.il[g[4]][s] * DB.pct[g[2]][s] / 1000); }
    function baseOf(g, hq, s) {
      var b = g[8].find(function (x) { return x[0] === s; });
      return b ? (hq && b.length > 2 ? b[2] : b[1]) : 0;
    }
    function materia(code) { return code >= 0 ? DB.materia[Math.floor(code / 12)][code % 12] : null; }
    /** 幾個孔：保證的 ＋ 可禁忌鑲嵌時補到 5 */
    function holes(g) { return g[6] & 2 ? 5 : g[7]; }
    /** 第 i 個孔鑲這顆的成功率（%）；0＝不能鑲 */
    function rate(g, hq, i, code) {
      var m = materia(code);
      if (!m || i >= holes(g) || g[4] < m[3]) return 0;
      return i < g[7] ? 100 : DB.tiers[code % 12][hq && (g[6] & 1) ? 0 : 1][i - g[7]] || 0;
    }
    /** 一件的結果：[{s, base, add, v, cap, waste}] */
    function piece(p, job) {
      var g = byId.get(p.id);
      return statsOf(job).map(function (s) {
        var base = baseOf(g, p.hq, s), add = 0, c = Math.max(cap(g, s), base);
        (p.m || []).forEach(function (code) { if (code >= 0 && Math.floor(code / 12) === s) add += materia(code)[2]; });
        return { s: s, base: base, add: add, v: Math.min(c, base + add), cap: c, waste: Math.max(0, base + add - c) };
      });
    }
    function foodAdd(pick, s, v) {
      var f = pick && foods.get(pick[0]);
      var e = f && f[5].find(function (x) { return x[0] === s; });
      if (!e) return 0;
      var hq = pick[1] && f[4], val = hq ? e[4] : e[2], max = hq ? e[5] : e[3];
      return e[1] ? Math.min(Math.floor(v * val / 100), max || Infinity) : val;
    }
    /** 整套：[{s, raw 沒吃補, food, v}] */
    function total(set, job) {
      var out = statsOf(job).map(function (s, i) { return { s: s, raw: DB.base[s] + (set.spec && job < 8 ? DB.crystal[i] : 0), food: 0, v: 0 }; });
      SLOTS.forEach(function (k) { var p = set.sl[k[0]]; if (p) piece(p, job).forEach(function (r, i) { out[i].raw += r.v; }); });
      out.forEach(function (o) { o.food = foodAdd(set.food, o.s, o.raw) + foodAdd(set.med, o.s, o.raw); o.v = o.raw + o.food; });
      return out;
    }
    function gearFor(key, job, lv) {
      var sl = slotOf(key);
      return DB.gear.filter(function (g) { return g[2] === sl && (g[5] & (1 << job)) && g[3] <= lv; });
    }
    /** 把空的孔補起來，回傳鑲了幾顆。有目標：找平均準備最少顆的鑲法（禁忌鑲嵌的孔也用）；沒目標：只鑲一定成功的孔，三項平均補 */
    function fill(set, job) {
      var st = statsOf(job), tgt = st.map(function (s, i) { return (set.tgt || [])[i] || 0; }), aim = tgt.some(Boolean);
      return aim ? fillTo(set, job, st, tgt) : fillSure(set, job, st);
    }
    function fillSure(set, job, st) {
      var placed = 0;
      for (var guard = 0; guard < 60; guard++) {
        var now = total(set, job), best = null;
        SLOTS.forEach(function (k) {
          var p = set.sl[k[0]], g = p && byId.get(p.id);
          if (!p) return;
          var h = p.m.findIndex(function (c, i) { return c < 0 && i < g[7]; }), res = piece(p, job);
          if (h < 0) return;
          st.forEach(function (s, i) {
            for (var t = 11; t >= 0; t--) {
              var code = s * 12 + t;
              if (!rate(g, p.hq, h, code)) continue;
              var gain = Math.min(materia(code)[2], res[i].cap - res[i].base - res[i].add);
              if (gain <= 0) break;                                  // 這一項滿了，換小顆的也沒用
              var score = gain / DB.materia[s][11][2] * (1 + 10 / (now[i].v + 1)) - materia(code)[2] / 1e6;
              if (!best || score > best.score) best = { score: score, p: p, h: h, code: code };
            }
          });
        });
        if (!best) break;
        best.p.m[best.h] = best.code; placed++;
      }
      return placed;
    }
    /** 一件裝備所有不吃虧的鑲法：[{a:[三項各加多少], c: 平均要準備幾顆, m:[…]}]；別的鑲法加得一樣多又更省的都丟掉 */
    function ways(p, job, st) {
      var g = byId.get(p.id), res = piece(p, job), room = res.map(function (r) { return r.cap - r.base - r.add; }), n = holes(g);
      var front = [{ a: [0, 0, 0], c: 0, m: [] }], all = front.slice();
      for (var h = 0; h < n; h++) {
        if (p.m[h] >= 0) { front.forEach(function (w) { w.m[h] = p.m[h]; }); continue; }
        var opts = [];
        st.forEach(function (s, i) {
          var top = 0;
          for (var t = 11; t >= 0; t--) {
            var r = rate(g, p.hq, h, s * 12 + t);
            if (!r || r <= top || (top && t !== 3)) continue;        // 最大顆的，加上成功率高很多的肆型
            top = r; opts.push([i, s * 12 + t, 100 / r]);
          }
        });
        var seen = new Map();
        front.forEach(function (w) {
          opts.forEach(function (o) {
            if (w.a[o[0]] >= room[o[0]]) return;
            var a = w.a.slice(); a[o[0]] = Math.min(room[o[0]], a[o[0]] + materia(o[1])[2]);
            var key = a.join(), c = w.c + o[2], old = seen.get(key);
            if (old && old.c <= c) return;
            var m = w.m.slice(); m[h] = o[1]; seen.set(key, { a: a, c: c, m: m });
          });
        });
        front = Array.from(seen.values());
        all = all.concat(front);
      }
      all.sort(function (x, y) { return x.c - y.c || y.a[0] + y.a[1] + y.a[2] - x.a[0] - x.a[1] - x.a[2]; });
      var keep = [];
      all.forEach(function (w) { if (!keep.some(function (k) { return k.a[0] >= w.a[0] && k.a[1] >= w.a[1] && k.a[2] >= w.a[2]; })) keep.push(w); });
      return keep;
    }
    function fillTo(set, job, st, tgt) {
      var now = total(set, job), slots = SLOTS.filter(function (k) { return set.sl[k[0]]; }).map(function (k) { return set.sl[k[0]]; }), cache = {};
      if (tgt.every(function (t, i) { return now[i].v >= t; })) return 0;
      // 料理是用總數的百分比算的，先換算成「沒吃補要多少」
      var need = st.map(function (s, i) {
        if (!tgt[i]) return 0;
        var raw = now[i].raw;
        while (raw < tgt[i] && raw + foodAdd(set.food, s, raw) + foodAdd(set.med, s, raw) < tgt[i]) raw++;
        return Math.max(0, raw - now[i].raw);
      });
      var L = slots.map(function (p) { var k = [p.id, p.hq, p.m].join(); return cache[k] || (cache[k] = ways(p, job, st)); });
      var unit = st.map(function (s) { return DB.materia[s][11][2]; });
      // 分數＝平均要準備幾顆 ＋ 沒到的部分（以最大顆為單位）重罰
      function cost(a, c) { var x = c; for (var i = 0; i < 3; i++) if (need[i] > a[i]) x += 1000 * (need[i] - a[i]) / unit[i]; return x; }
      function sum(pick) { var a = [0, 0, 0], c = 0; pick.forEach(function (w, i) { var o = L[i][w]; a[0] += o.a[0]; a[1] += o.a[1]; a[2] += o.a[2]; c += o.c; }); return { a: a, c: c }; }
      var lam = need.map(function (n) { return n ? 3 : 0; }), best = null;
      for (var it = 0; it < 240; it++) {
        // 每一項給一個「值幾顆」的價錢，各件自己挑最划算的；缺的漲價、多的降價
        var pick = L.map(function (l) {
          var bi = 0, bv = Infinity;
          for (var j = 0; j < l.length; j++) { var o = l[j], v = o.c - lam[0] * o.a[0] / unit[0] - lam[1] * o.a[1] / unit[1] - lam[2] * o.a[2] / unit[2]; if (v < bv) { bv = v; bi = j; } }
          return bi;
        });
        var s = sum(pick), v = cost(s.a, s.c);
        if (!best || v < best.v) best = { v: v, pick: pick, s: s };
        var step = 6 / (1 + it / 12);
        for (var i = 0; i < 3; i++) if (need[i]) lam[i] = Math.max(0, lam[i] + step * (need[i] - s.a[i]) / (unit[i] * 4));
      }
      // 再兩件兩件換換看，換到不能更好為止
      for (var round = 0, moved = true; moved && round < 12; round++) {
        moved = false;
        for (var x = 0; x < L.length; x++) for (var y = x; y < L.length; y++) {
          var ox = L[x][best.pick[x]], oy = L[y][best.pick[y]], two = y > x, ba = best.s.a, bc = best.s.c, hit = null;
          for (var jx = 0; jx < L[x].length; jx++) {
            var wx = L[x][jx], a0 = ba[0] - ox.a[0] + wx.a[0], a1 = ba[1] - ox.a[1] + wx.a[1], a2 = ba[2] - ox.a[2] + wx.a[2], c0 = bc - ox.c + wx.c;
            if (!two) { v = cost([a0, a1, a2], c0); if (v < best.v - 1e-9) { best.v = v; hit = [jx, jx]; } continue; }
            a0 -= oy.a[0]; a1 -= oy.a[1]; a2 -= oy.a[2]; c0 -= oy.c;
            for (var jy = 0; jy < L[y].length; jy++) {
              var wy = L[y][jy], c = c0 + wy.c;
              if (c >= best.v) break;                                // 照顆數排的，後面只會更貴
              var d0 = need[0] - a0 - wy.a[0], d1 = need[1] - a1 - wy.a[1], d2 = need[2] - a2 - wy.a[2];
              v = c + 1000 * ((d0 > 0 ? d0 / unit[0] : 0) + (d1 > 0 ? d1 / unit[1] : 0) + (d2 > 0 ? d2 / unit[2] : 0));
              if (v < best.v - 1e-9) { best.v = v; hit = [jx, jy]; }
            }
          }
          if (hit) { best.pick[x] = hit[0]; best.pick[y] = hit[1]; best.s = sum(best.pick); moved = true; }
        }
      }
      var placed = 0;
      slots.forEach(function (p, i) {
        var g = byId.get(p.id);
        L[i][best.pick[i]].m.forEach(function (code, h) { if (code >= 0 && p.m[h] < 0) { p.m[h] = code; placed++; } });
        // 會撞到上限的換成剛好夠的小顆（成功率不可以變低）
        var v0 = piece(p, job).map(function (r) { return r.v; }).join();
        p.m.forEach(function (code, h) {
          if (code < 0) return;
          for (var t = 0; t < code % 12; t++) {
            var c = Math.floor(code / 12) * 12 + t;
            if (rate(g, p.hq, h, c) < rate(g, p.hq, h, code)) continue;
            p.m[h] = c;
            if (piece(p, job).map(function (r) { return r.v; }).join() === v0) return;
            p.m[h] = code;
          }
        });
      });
      return placed;
    }
    /** 要準備的魔晶石：[{code, n 顆數, avg 平均要幾顆}] */
    function shopping(set) {
      var m = new Map();
      SLOTS.forEach(function (k) {
        var p = set.sl[k[0]];
        if (!p) return;
        p.m.forEach(function (code, h) {
          var r = code >= 0 ? rate(byId.get(p.id), p.hq, h, code) : 0;
          if (!r) return;
          var o = m.get(code) || { code: code, n: 0, avg: 0 };
          o.n++; o.avg += 100 / r;
          m.set(code, o);
        });
      });
      return Array.from(m.values()).sort(function (a, b) { return a.code % 12 === b.code % 12 ? a.code - b.code : b.code % 12 - a.code % 12; });
    }

    // ── 存檔與分享連結共用的一行字 ───────────────────────
    function pick(p) { return p && p[0] ? p[0].toString(36) + (p[1] ? '-' : '_') : ''; }
    function unpick(s, kind) {
      var m = /^([0-9a-z]+)([-_])$/.exec(s || ''), f = m && foods.get(parseInt(m[1], 36));
      return f && f[2] === kind ? [f[0], m[2] === '-' && !!f[4]] : null;
    }
    function encode(set) {
      return [[set.lv, set.spec ? 1 : 0, pick(set.food), pick(set.med)].concat((set.tgt || [0, 0, 0]).map(function (t) { return t || ''; })).join('.'),
        SLOTS.map(function (k) {
          var p = set.sl[k[0]];
          return p ? pick([p.id, p.hq]) + p.m.map(function (c) { return c < 0 ? 'zz' : (c < 10 ? '0' : '') + c; }).join('').replace(/(zz)+$/, '') : '';
        }).join('.')].join('~');
    }
    function empty(lv) { return { lv: lv || 100, spec: false, food: null, med: null, tgt: [0, 0, 0], sl: {} }; }
    /** 讀回來：查不到的裝備、鑲不上去的魔晶石直接拿掉 */
    function decode(str, job) {
      var a = String(str || '').split('~'), h = (a[0] || '').split('.'), set = empty(), lv = parseInt(h[0], 10);
      if (lv >= 1 && lv <= 100) set.lv = lv;
      set.spec = h[1] === '1'; set.food = unpick(h[2], 0); set.med = unpick(h[3], 1);
      set.tgt = [4, 5, 6].map(function (i) { var t = parseInt(h[i], 10); return t > 0 && t < 100000 ? t : 0; });
      (a[1] || '').split('.').forEach(function (s, i) {
        var m = SLOTS[i] && /^([0-9a-z]+)([-_])((?:\d\d|zz)*)$/.exec(s), g = m && byId.get(parseInt(m[1], 36));
        if (!g || g[2] !== slotOf(SLOTS[i][0]) || !(g[5] & (1 << job))) return;
        var p = put(g, m[2] === '-');
        (m[3].match(/../g) || []).slice(0, 5).forEach(function (c, j) { var code = c === 'zz' ? -1 : +c; if (code >= 0 && code < 72 && statsOf(job).indexOf(Math.floor(code / 12)) >= 0 && rate(g, p.hq, j, code)) p.m[j] = code; });
        set.sl[SLOTS[i][0]] = p;
      });
      return set;
    }
    function put(g, hq) { return { id: g[0], hq: !!(hq && g[6] & 1), m: [-1, -1, -1, -1, -1] }; }

    return { SLOTS: SLOTS, byId: byId, foods: foods, statsOf: statsOf, cap: cap, holes: holes, rate: rate, materia: materia, piece: piece, total: total, gearFor: gearFor, fill: fill, shopping: shopping, encode: encode, decode: decode, empty: empty, put: put };
  }
  root.GearCalc = { create: create, SLOTS: SLOTS };
})(typeof window !== 'undefined' ? window : globalThis);
