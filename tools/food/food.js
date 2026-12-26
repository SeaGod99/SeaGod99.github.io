// food.js — 料理・藥品查詢（/tools/food/）。資料是 data/foods.json，計算在 food-data.js。
//
// 網址：k=med（藥品）、u=craft|gather|other|exp（用途）、s=屬性 id（逗號分隔，順序＝排序的先後）、
//       q=nq、o=price、scope=伺服器 id、n=名稱。
// 使用者的數值存 ffxiv_food_stats（{屬性 id: 沒吃的數值}），不寫進網址。
// 製作三項、採集三項可以直接用別頁的（assets/js/my-jobs.js）：同一份存檔的 craft＝職業縮寫、gather＝'page'；'own'＝自己填；沒有這個鍵＝沒手填過就自動帶。
(function () {
  'use strict';

  var FD = window.FoodData;
  var LS = 'ffxiv_food_stats';
  var PAGE = 60;
  var ICON_CDN = 'https://xivapi.com';
  var KINDS = [['food', '料理'], ['med', '藥品']];
  var USES = [['battle', '戰鬥'], ['craft', '製作'], ['gather', '採集'], ['other', '其他'], ['exp', '只要經驗加成']];

  var DB = null, ITEMS = [], STAT = {};
  var S = { k: 'food', u: 'battle', s: [], hq: true, o: 'bonus', scope: 'dc', n: '' };
  var vals = readVals();
  var limit = PAGE;
  var prices = {};          // scope → { 物品 id: {nq, nqW, hq, hqW} }；查過沒掛單的也記，才不會一直重查
  var priceAt = {}, priceErr = false, priceBusy = false, priceTimer = 0;

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fold(s) { return window.SGT_fold ? window.SGT_fold(s) : String(s == null ? '' : s).toLowerCase(); }
  function num(n) { return Number(n).toLocaleString('en-US'); }

  function readVals() {
    var out = {};
    try {
      var o = JSON.parse(localStorage.getItem(LS) || '{}');
      Object.keys(o || {}).forEach(function (k) { if (Number.isFinite(o[k]) && o[k] > 0) out[k] = o[k]; });
    } catch (e) { /* 存檔壞掉就當沒填 */ }
    return out;
  }
  var MJ = window.MyJobs, SETS = { craft: [70, 71, 11], gather: [72, 73, 10] }, from = readFrom();
  function readFrom() {
    var o = null; try { o = JSON.parse(localStorage.getItem(LS)); } catch (e) { /* 當作沒選過 */ }
    return { craft: o && typeof o.craft === 'string' ? o.craft : '', gather: o && typeof o.gather === 'string' ? o.gather : '' };
  }
  function saveVals() {
    var o = Object.assign({}, vals); ['craft', 'gather'].forEach(function (k) { if (from[k]) o[k] = from[k]; });
    try { localStorage.setItem(LS, JSON.stringify(o)); } catch (e) { /* 存不進去：這次照算，只是下次不記得 */ }
  }
  /** 這一組可以從哪裡帶：[[代號, 說法, [三項數值]]] */
  function sources(k) {
    if (!MJ) return [];
    if (k === 'gather') { var g = MJ.gather(), r = g && (g.raw || g); return r ? [['page', g.raw ? '配裝計算存的' : '採集點加成', [r.g, r.p, r.gp]]] : []; }
    return MJ.CRAFT.map(function (a) { var c = MJ.craft(a); return c && [a, MJ.name(a), [c.craftsmanship, c.control, c.cp]]; }).filter(Boolean);
  }
  /** 現在用哪一個來源；自己填是 null。沒選過、也沒手填過，就用最近用的那個製作職 */
  function source(k) {
    if (from[k] === 'own' || !from[k] && SETS[k].some(function (p) { return vals[p]; })) return null;
    var l = sources(k), want = from[k] || (k === 'craft' && MJ ? MJ.last(l.map(function (x) { return x[0]; })) : '');
    return l.find(function (x) { return x[0] === want; }) || l[0] || null;
  }
  function setOf(p) { return SETS.craft.indexOf(p) >= 0 ? 'craft' : SETS.gather.indexOf(p) >= 0 ? 'gather' : ''; }
  function baseOf(p) {
    var k = setOf(p), s = k && source(k);
    return s ? s[2][SETS[k].indexOf(p)] || null : vals[p] == null ? null : vals[p];
  }

  // ── 篩選與排序 ─────────────────────────────────────
  function statsHere() {
    var used = {};
    ITEMS.forEach(function (x) { if (x.k === S.k) x.b.forEach(function (b) { used[b[0]] = 1; }); });
    return DB.stats.filter(function (s) { return s[2] === S.u && used[s[0]]; });
  }
  function usesHere() {
    return USES.filter(function (u) {
      if (u[0] === 'exp') return ITEMS.some(function (x) { return x.k === S.k && x.x; });
      return ITEMS.some(function (x) { return x.k === S.k && x.b.some(function (b) { return STAT[b[0]].u === u[0]; }); });
    });
  }
  /** 這個名字在哪幾種用途找得到 → [[用途, 說法, 幾樣]]，名稱完全相同的優先 */
  function usesOf(name) {
    var q = fold(name.trim()), l = ITEMS.filter(function (x) { return x.k === S.k && fold(x.name).indexOf(q) >= 0; }), same = l.filter(function (x) { return fold(x.name) === q; });
    if (same.length) l = same;
    return USES.map(function (u) {
      return [u[0], u[1], l.filter(function (x) { return u[0] === 'exp' ? x.x && !x.b.length : x.b.some(function (b) { return STAT[b[0]].u === u[0]; }); }).length];
    }).filter(function (u) { return u[2]; });
  }
  function bonusOf(x, p) { for (var i = 0; i < x.b.length; i++) if (x.b[i][0] === p) return x.b[i]; return null; }
  function gain(x, p) { var b = bonusOf(x, p); return b ? FD.actual(b, FD.useHq(x, S.hq), baseOf(p)) : 0; }

  function filtered() {
    var q = fold(S.n.trim());
    var out = ITEMS.filter(function (x) {
      if (x.k !== S.k) return false;
      if (S.u === 'exp' ? !x.x : !x.b.some(function (b) { return STAT[b[0]].u === S.u; })) return false;
      if (S.u !== 'exp' && !S.s.every(function (p) { return bonusOf(x, p); })) return false;
      return !q || fold(x.name).indexOf(q) >= 0;
    });
    var byBonus = function (a, b) {
      for (var i = 0; i < S.s.length; i++) { var d = gain(b, S.s[i]) - gain(a, S.s[i]); if (d) return d; }
      return b.il - a.il || a.id - b.id;
    };
    if (S.u !== 'exp' && S.o === 'bonus') return out.sort(byBonus);
    return out.sort(function (a, b) {
      var pa = priceOf(a), pb = priceOf(b);
      if (!pa || !pb) return pa ? -1 : pb ? 1 : byBonus(a, b);
      return pa.g - pb.g || byBonus(a, b);
    });
  }

  /** 加得跟第一名一樣多的那些（照點選的屬性逐一比） */
  function topGroup(list) {
    if (!S.s.length || !list.length) return [];
    // 第一個屬性取最大；第二個以後只在前面都並列的那些裡面比
    return S.s.reduce(function (rest, p) {
      var m = Math.max.apply(null, rest.map(function (x) { return gain(x, p); }));
      return rest.filter(function (x) { return gain(x, p) === m; });
    }, list);
  }

  // ── 市價 ───────────────────────────────────────────
  function lowest(agg, q) {
    var o = agg && agg[q] && agg[q].minListing;
    if (!o) return null;
    if (S.scope === 'dc') return o.dc ? { g: o.dc.price, w: o.dc.worldId } : null;
    return o.world ? { g: o.world.price, w: null } : null;
  }
  /** 這件現在最便宜多少：{g 金幣, w 伺服器 id, npc}。看 NQ（或沒有 HQ、只要經驗）時，NPC 賣的也算。 */
  function priceOf(x) {
    var hq = FD.useHq(x, S.hq), exp = S.u === 'exp';
    var m = (prices[S.scope] || {})[x.id], c = [];
    if (m) {
      if (exp || hq) c.push(m.hq);
      if (exp || !hq) c.push(m.nq);
    }
    if (x.v && (exp || !hq)) c.push({ g: x.v[0], npc: x.v });
    c = c.filter(Boolean).sort(function (a, b) { return a.g - b.g; });
    return c[0] || null;
  }
  function wantPrices() {
    clearTimeout(priceTimer);
    priceTimer = setTimeout(loadPrices, 300);
  }
  async function loadPrices() {
    if (priceBusy) return;
    var scope = S.scope, have = prices[scope] || (prices[scope] = {});
    var ids = filtered().filter(function (x) { return x.mk && !(x.id in have); }).map(function (x) { return x.id; });
    if (!ids.length) { renderStatus(); return; }
    priceBusy = true; priceErr = false; renderStatus();
    var agg = await Universalis.fetchAggregated(scope === 'dc' ? 'dc' : Number(scope), ids);
    priceBusy = false;
    if (!agg) { priceErr = true; renderStatus(); return; }
    var keep = S.scope; S.scope = scope;       // lowest() 看 S.scope；查的時候使用者可能已經換了伺服器
    ids.forEach(function (id) { var a = (agg.items || {})[id]; have[id] = { nq: lowest(a, 'nq'), hq: lowest(a, 'hq') }; });
    S.scope = keep;
    priceAt[scope] = agg.fetched || Date.now();
    renderResult();
    wantPrices();                              // 查價期間條件變了的話，補查缺的；沒缺就只更新狀態列
  }

  // ── 畫面 ───────────────────────────────────────────
  function chips(el, opts, cur, attr) {
    el.innerHTML = opts.map(function (o) {
      return '<button type="button" class="chip" data-' + attr + '="' + o[0] + '" aria-pressed="' + (o[0] === cur) + '">' + o[1] + '</button>';
    }).join('');
  }
  function renderControls() {
    chips($('kindRow'), KINDS, S.k, 'kind');
    chips($('useRow'), usesHere(), S.u, 'use');
    var exp = S.u === 'exp';
    $('statRow').hidden = $('hqBox').hidden = $('sortBox').hidden = exp;
    $('statRow').innerHTML = exp ? '' : statsHere().map(function (s) {
      var i = S.s.indexOf(s[0]);
      return '<button type="button" class="chip" data-stat="' + s[0] + '" aria-pressed="' + (i >= 0) + '">' +
        (i >= 0 && S.s.length > 1 ? '<span class="no">' + (i + 1) + '</span>' : '') + esc(s[1]) + '</button>';
    }).join('');
    // 只有「照百分比加」的屬性才需要填自己的數值
    var ask = exp ? [] : S.s.filter(function (p) { return ITEMS.some(function (x) { var b = x.k === S.k && bonusOf(x, p); return b && b[1]; }); });
    $('valRow').hidden = !ask.length;
    $('valRow').innerHTML = ask.map(function (p) {
      return '<div class="f"><label for="v' + p + '">你的' + esc(STAT[p].n) + '（沒吃的數值）</label>' +
        '<input class="num" id="v' + p + '" data-val="' + p + '" type="number" inputmode="numeric" min="0" step="1" value="' + (baseOf(p) || '') + '"></div>';
    }).join('');
    fromHtml(ask);
    $('hqSel').value = S.hq ? 'hq' : 'nq';
    $('sortSel').value = S.o;
    $('scopeSel').value = S.scope;
    if ($('qIn').value !== S.n) $('qIn').value = S.n;
  }

  /** 數值從哪一頁帶：接在輸入框後面 */
  function fromHtml(ask) {
    var k = ask.map(setOf).filter(Boolean)[0], l = k ? sources(k) : [], s = l.length ? source(k) : null;
    if (l.length) $('valRow').insertAdjacentHTML('beforeend', '<div class="f"><label for="fromSel">' + (k === 'craft' ? '用製作模擬器的' : '數值從哪裡來') + '</label><select id="fromSel" data-k="' + k + '"><option value="own">自己填</option>' +
      l.map(function (x) { return '<option value="' + x[0] + '"' + (s && s[0] === x[0] ? ' selected' : '') + '>' + esc(x[1]) + '</option>'; }).join('') + '</select></div>');
    var warn = k === 'gather' && s && !MJ.gather().raw;
    if (warn) $('valRow').insertAdjacentHTML('beforeend', '<p class="sub" id="valHint" style="flex-basis:100%;grid-column:1/-1">採集點加成那一頁填的如果是吃過料理的，這裡會多算一點。</p>');
  }

  function priceHtml(x) {
    var p = priceOf(x);
    if (p) {
      if (p.npc) {
        var v = p.npc, who = esc(v[1]) + '・' + esc(v[2]);
        return '<b>' + num(p.g) + ' G</b> <span class="sub">NPC ' +
          (v[3] ? '<a href="../npc-shops/?m=' + v[3] + '&amp;q=' + encodeURIComponent(v[1]) + '">' + who + '</a>' : who) + '</span>';
      }
      return '<b>' + num(p.g) + ' G</b>' + (p.w ? ' <span class="sub">' + esc(Universalis.worldName(p.w)) + '</span>' : '');
    }
    if (!x.mk) return '<span class="sub">不能上市場</span>';
    return '<span class="sub">' + (x.id in (prices[S.scope] || {}) ? '沒有人在賣' : priceErr ? '查不到市價' : '…') + '</span>';
  }

  function bonusHtml(x) {
    var hq = FD.useHq(x, S.hq);
    var rows = x.b.slice().sort(function (a, b) {
      var i = S.s.indexOf(a[0]), j = S.s.indexOf(b[0]);
      return (i < 0 ? 9 : i) - (j < 0 ? 9 : j);
    }).map(function (b) {
      var on = S.s.indexOf(b[0]) >= 0, s = FD.side(b, hq), base = on ? baseOf(b[0]) : null, tail = '';
      if (s[0]) {
        var full = FD.fullAt(b, hq);
        tail = base != null && base < full ? s[1] + '%・上限 ' + s[2] + '，再 ' + num(full - base) + ' 才加滿' : s[1] + '%・上限 ' + s[2] + '，' + num(full) + ' 加滿';
      }
      return '<li' + (on ? ' class="on"' : '') + '><span class="v">' + esc(STAT[b[0]].n) + ' +' + num(FD.actual(b, hq, base)) + '</span>' + (tail ? '<span>' + tail + '</span>' : '') + '</li>';
    });
    if (S.u === 'exp') rows.unshift('<li class="on"><span class="v">經驗 +' + x.x + '%</span></li>');
    return '<ul class="bs">' + rows.join('') + '</ul>';
  }

  function itemHtml(x, top) {
    var sub = ['道具等級 ' + x.il];
    if (x.k === 'med') sub.push(FD.duration(x.sec));
    if (x.r) sub.push(esc(x.r[1]) + ' Lv' + x.r[2]);
    if (S.hq && !x.hq && S.u !== 'exp') sub.push('沒有 HQ');
    return '<li class="it" data-id="' + x.id + '">' +
      '<img src="' + ICON_CDN + esc(x.ic) + '" alt="" loading="lazy" width="40" height="40">' +
      '<div><span class="nm">' + esc(x.name) + '</span>' + (top.has(x.id) ? '<span class="tag">加最多</span>' : '') +
        '<div class="sub">' + sub.join('・') + '</div></div>' +
      bonusHtml(x) + '<div class="pr">' + priceHtml(x) + '</div>' +
      '<div class="acts"><a href="../market/?item=' + x.id + '">市場頁</a>' +
        (x.r ? '<a href="../crafting-sim/#r=' + x.r[0] + '">試做</a>' : '') + '</div></li>';
  }

  function cheapest(list) {
    var best = null;
    list.forEach(function (x) { var p = priceOf(x); if (p && (!best || p.g < best.p.g)) best = { x: x, p: p }; });
    return best;
  }
  function priceText(p) {
    return p ? ' <b>' + num(p.g) + ' G</b>' +
      (p.npc ? '（NPC ' + esc(p.npc[1]) + '・' + esc(p.npc[2]) + '）' : p.w ? '（' + esc(Universalis.worldName(p.w)) + '）' : '') : '';
  }
  function cheapText(c) {
    return c ? '，最便宜的是 <a href="../market/?item=' + c.x.id + '">' + esc(c.x.name) + '</a>' + priceText(c.p) : '';
  }

  function summary(list, top) {
    var kind = S.k === 'food' ? '料理' : '藥品', unit = S.k === 'food' ? ' 道' : ' 種';
    if (!list.length && S.n.trim() && !S.s.length) {
      var other = usesOf(S.n).filter(function (u) { return u[0] !== S.u; });
      if (other.length) return '這個用途裡沒有。' + other.map(function (u) { return '<button type="button" class="link-btn" data-go="' + u[0] + '">「' + u[1] + '」有 ' + u[2] + ' 種</button>'; }).join('　');
    }
    if (!list.length) return '沒有' + (S.s.length > 1 ? '同時加' + S.s.map(function (p) { return esc(STAT[p].n); }).join('、') + '的' : '符合的') + kind;
    if (S.u === 'exp') {
      var by = {};
      list.forEach(function (x) { (by[x.x] = by[x.x] || []).push(x); });
      return Object.keys(by).sort(function (a, b) { return a - b; }).map(function (e) {
        var c = cheapest(by[e]);
        return '<div>經驗 <b>+' + e + '%</b>：' + by[e].length + unit + (c ? cheapText(c) : by[e].length <= 6 ? '（' + by[e].map(function (x) { return esc(x.name); }).join('、') + '）' : '') + '</div>';
      }).join('');
    }
    if (!S.s.length) return '<b>' + list.length + '</b>' + unit + kind;
    var first = top[0];
    return '最多 ' + S.s.map(function (p) {
      return esc(STAT[p].n) + ' <b>+' + num(gain(first, p)) + '</b>';
    }).join('、') + '：' + (top.length === 1
      ? '<a href="../market/?item=' + first.id + '">' + esc(first.name) + '</a>' + priceText(priceOf(first))
      : '<b>' + top.length + '</b>' + unit + '加得一樣多' + cheapText(cheapest(top)));
  }

  function renderStatus() {
    var el = $('status'), where = S.scope === 'dc' ? '全 DC（陸行鳥）' : Universalis.worldName(Number(S.scope));
    el.className = 'status' + (priceErr ? ' err' : '');
    el.innerHTML = priceBusy ? '查詢市價中…'
      : priceErr ? '連不上 Universalis，價格沒有更新 <button type="button" class="link-btn" id="retryBtn">重新查價</button>'
      : priceAt[S.scope] ? '<span>' + esc(where) + '・在架最低價，' + Universalis.fmtAge(priceAt[S.scope]) + '查詢</span><button type="button" class="link-btn" id="retryBtn">重新查價</button>' : '';
  }

  function renderResult() {
    var list = filtered(), top = topGroup(list), topIds = new Set(top.map(function (x) { return x.id; }));
    $('sum').innerHTML = summary(list, top);
    $('list').innerHTML = list.slice(0, limit).map(function (x) { return itemHtml(x, topIds); }).join('');
    $('moreBtn').hidden = list.length <= limit;
    $('moreBtn').textContent = '再列 ' + Math.min(PAGE, list.length - limit) + '（共 ' + list.length + '）';
    renderStatus();
  }

  function update(controls) {
    limit = PAGE;
    if (controls) renderControls();
    syncUrl();
    renderResult();
    wantPrices();
  }

  function syncUrl() {
    var p = new URLSearchParams();
    if (S.k !== 'food') p.set('k', S.k);
    if (S.u !== 'battle') p.set('u', S.u);
    if (S.s.length) p.set('s', S.s.join(','));
    if (!S.hq) p.set('q', 'nq');
    if (S.o !== 'bonus') p.set('o', S.o);
    if (S.scope !== 'dc') p.set('scope', S.scope);
    if (S.n.trim()) p.set('n', S.n.trim());
    var qs = p.toString().replace(/%2C/g, ',');
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : ''));
  }
  function readUrl() {
    var p = new URLSearchParams(location.search);
    if (p.get('k') === 'med') S.k = 'med';
    if (USES.some(function (u) { return u[0] === p.get('u'); })) S.u = p.get('u');
    if (p.get('q') === 'nq') S.hq = false;
    if (p.get('o') === 'price') S.o = 'price';
    if (Universalis.WORLDS[p.get('scope')]) S.scope = p.get('scope');
    S.n = p.get('n') || '';
    var want = (p.get('s') || '').split(',').map(Number).filter(function (id) { return STAT[id]; });
    // 只給 s 沒給 u 時，用途跟著屬性走
    if (want.length && !p.get('u')) S.u = STAT[want[0]].u;
    // 只給名稱（從市場頁連過來）：換到那一樣所在的用途，不然採集用的料理在「戰鬥」底下會是「沒有」
    else if (S.n && !p.get('u')) S.u = (usesOf(S.n)[0] || [S.u])[0];
    S.s = want.filter(function (id, i) { return want.indexOf(id) === i; });
    fixState();
  }
  /** 換種類／用途之後，留不住的選擇就放掉（不留看不見的條件在作用） */
  function fixState() {
    var uses = usesHere();
    if (!uses.some(function (u) { return u[0] === S.u; })) S.u = uses[0][0];
    var here = statsHere().map(function (s) { return s[0]; });
    S.s = S.u === 'exp' ? [] : S.s.filter(function (id) { return here.indexOf(id) >= 0; });
  }

  // ── 事件 ───────────────────────────────────────────
  document.querySelector('.panel').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-kind],button[data-use],button[data-stat]');
    if (!b) return;
    var sel;
    if (b.dataset.kind) { S.k = b.dataset.kind; sel = '[data-kind="' + S.k + '"]'; }
    else if (b.dataset.use) { S.u = b.dataset.use; sel = '[data-use="' + S.u + '"]'; }
    else {
      var id = +b.dataset.stat, i = S.s.indexOf(id);
      if (i >= 0) S.s.splice(i, 1); else S.s.push(id);
      sel = '[data-stat="' + id + '"]';
    }
    fixState();
    update(true);
    var el = document.querySelector(sel);       // 整列重畫過，焦點要還給同一顆
    if (el) el.focus({ preventScroll: true });
  });
  $('valRow').addEventListener('input', function (e) {
    var p = e.target.dataset.val;
    if (!p) return;
    var v = Math.floor(Number(e.target.value)), k = setOf(+p), s = k && source(k);
    if (s) { SETS[k].forEach(function (q, i) { if (s[2][i]) vals[q] = s[2][i]; }); from[k] = 'own'; $('fromSel').value = 'own'; if ($('valHint')) $('valHint').hidden = true; }       // 改了一格，另外兩格留著帶來的
    if (v > 0) vals[p] = Math.min(v, 99999); else delete vals[p];
    saveVals();
    limit = PAGE;
    renderResult();
  });
  $('valRow').addEventListener('change', function (e) {
    if (e.target.id !== 'fromSel') return;
    var k = e.target.dataset.k, s = source(k), v = e.target.value;
    if (v === 'own') { if (s) SETS[k].forEach(function (q, i) { if (s[2][i]) vals[q] = s[2][i]; }); } else { SETS[k].forEach(function (q) { delete vals[q]; }); if (k === 'craft') MJ.use(v); }
    from[k] = v; saveVals(); update(true);
    $('fromSel').focus({ preventScroll: true });
  });
  function again() { if (DB) { vals = readVals(); from = readFrom(); update(true); } }
  window.addEventListener('storage', function (e) { if (!e.key || MJ && MJ.KEYS.indexOf(e.key) >= 0) again(); });
  window.addEventListener('pageshow', function (e) { if (e.persisted) again(); });
  $('hqSel').addEventListener('change', function () { S.hq = this.value === 'hq'; update(); });
  $('sortSel').addEventListener('change', function () { S.o = this.value; update(); });
  $('scopeSel').addEventListener('change', function () { S.scope = this.value; priceErr = false; update(); });
  $('qIn').addEventListener('input', function () { S.n = this.value; update(); });
  $('moreBtn').addEventListener('click', function () { limit += PAGE; renderResult(); });
  $('sum').addEventListener('click', function (e) {
    var go = e.target.closest('[data-go]');
    if (go) { S.u = go.dataset.go; fixState(); update(true); $('qIn').focus({ preventScroll: true }); }
  });
  $('status').addEventListener('click', function (e) {
    if (!e.target.closest('#retryBtn')) return;
    Universalis.clearCache(); prices = {}; priceErr = false; loadPrices();
  });

  // ── 載入 ───────────────────────────────────────────
  $('scopeSel').innerHTML = '<option value="dc">全 DC（陸行鳥）</option>' + Object.keys(Universalis.WORLDS).map(function (id) {
    return '<option value="' + id + '">' + Universalis.WORLDS[id] + '</option>';
  }).join('');
  Promise.all([
    fetch('../../data/foods.json').then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }),
    window.PatchGate ? PatchGate.loadGamePatch('../../data/_meta.json') : null,
  ]).then(function (res) {
    DB = res[0];
    ITEMS = DB.data.filter(function (x) { return !window.PatchGate || PatchGate.released(x.pt, res[1]); });
    DB.stats.forEach(function (s) { STAT[s[0]] = { n: s[1], u: s[2] }; });
    readUrl();
    $('note').textContent = '百分比加成＝沒吃的數值 × %，去掉小數，超過上限就取上限。料理一律 ' + FD.duration(1800) + '，再吃一份可以疊到兩倍；料理與藥品可以同時生效。';
    update(true);
  }).catch(function (e) {
    $('sum').textContent = '資料載入失敗（' + e.message + '），重新整理再試一次。';
  });

  var keys = [{ keys: 's', label: '搜尋名稱', run: function () { $('qIn').focus(); } }];
  if (window.SGT_SHORTCUTS) window.SGT_SHORTCUTS.register(keys);
  else (window.SGT_SHORTCUTS_PENDING = window.SGT_SHORTCUTS_PENDING || []).push(keys);
})();
