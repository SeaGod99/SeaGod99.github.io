/* peek.js — 物品小卡與任務小卡（2026-12-27）
 *
 * 在任何一頁點物品名或任務名，原地打開一張卡：多少錢、怎麼拿、能拿去做什麼、在哪接、給什麼。
 * 兩種卡可以互相點過去（物品 → 給它的任務 → 任務的其他報酬），左上角有「上一個」。
 *
 * **頁面不用載這支、也不用呼叫它**：連到市場頁單一物品（tools/market/?item=<id>、#item=<id>）、任務查詢單一任務
 * （tools/quest-finder/?id=<id>）或無人島單一道具（tools/island/?i=<id>）的連結，左鍵由 nav.js 攔下來開卡；Ctrl／中鍵、沒有 JS、這支載不到時照樣開整頁。
 *   · 字面就是「去那一頁」的連結（「市場頁」「材料與成本」）加 data-full，不攔。
 *   · 要自己開：Peek.item(id)、Peek.quest(id)。
 *
 * 資料點開才載，而且都是切片：item-brief（名稱、圖示）、item-sources（怎麼拿）、item-uses（用途）、quests（任務）。
 * 無人島的道具（item-brief 標了記號的）不看市價、取得方式與用途改讀無人島自己的資料，見 peek-island.js。
 * 每一段各自載入、各自失敗——查價掛了，怎麼拿還是看得到。「查不到」與「沒載到」分開講。
 */
(function () {
  'use strict';
  if (window.Peek) return;

  var me = document.currentScript, ROOT = me ? me.src.replace(/assets\/js\/peek\.js.*$/, '') : '/';
  var esc = function (s) { return window.SGT_esc(s); }, num = function (n) { return Number(n).toLocaleString('en-US'); };
  var LS_DRAFT = 'ffxiv_market_draft', MAX_DRAFT = 100;      // 與 tools/market/market.js 的 LS_DRAFT／MAX_CRAFT_ITEMS 相同（validate-peek 會比）
  var dlg = null, box = null, stack = [], token = 0, opener = null;

  // ── 載入 ─────────────────────────────────────────────────
  var jsons = {}, scripts = {};
  function json(path, none) {                                 // none：404 時的值（切片只寫有資料的，404＝沒有紀錄，不是錯誤）
    return jsons[path] || (jsons[path] = fetch(ROOT + 'data/' + path).then(function (r) {
      if (r.status === 404 && none !== undefined) return none;
      if (!r.ok) throw new Error(r.status);
      return r.json();
    }).catch(function (e) { delete jsons[path]; throw e; }));
  }
  function need(global, file) {                               // 頁面已經載了就直接用
    if (window[global]) return Promise.resolve(window[global]);
    return scripts[file] || (scripts[file] = new Promise(function (ok, no) {
      var s = document.createElement('script');
      s.src = ROOT + 'assets/js/' + file; s.onload = function () { ok(window[global]); };
      s.onerror = function () { delete scripts[file]; no(new Error(file)); };
      document.head.appendChild(s);
    }));
  }
  function brief(id) {
    return json('item-brief/' + (id >> 10) + '.json', { c: [], d: {} }).then(function (j) {
      var x = j.d[id];
      return x ? { id: id, name: id === 1 ? '金幣' : x[0], icon: x[1], cat: j.c[x[2]] || '', sell: !!x[3], isl: !!x[4], desc: x[5] } : null;
    });
  }
  function names(ids) {                                       // → {id: 名稱}；查不到的不在裡面
    var out = {};
    return Promise.all(ids.map(function (i) { return brief(i).then(function (b) { if (b) out[i] = b.name; }); })).then(function () { return out; });
  }

  // ── 畫面上的小零件 ─────────────────────────────────────────
  function itemA(id, name) { return '<a href="' + ROOT + 'tools/market/?item=' + id + '">' + esc(name) + '</a>'; }
  function questA(id, name) { return '<a href="' + ROOT + 'tools/quest-finder/?id=' + id + '">' + esc(name) + '</a>'; }
  function copyB(text, label) { return '<button type="button" class="pk-copy" data-pk-copy="' + esc(text) + '" aria-label="' + esc(label) + '">⧉</button>'; }
  function sec(title, inner, id) { return '<section class="pk-sec"' + (id ? ' id="' + id + '"' : '') + '><h3>' + title + '</h3>' + inner + '</section>'; }
  function more(rows, max, unit) {                            // 太長的收起來，摘要講清楚還有幾個
    if (rows.length <= max + 1) return '<ul>' + rows.join('') + '</ul>';
    return '<ul>' + rows.slice(0, max).join('') + '</ul><details><summary>還有 ' + (rows.length - max) + ' ' + unit + '</summary><ul>' + rows.slice(max).join('') + '</ul></details>';
  }
  var WAIT = '<p class="pk-dim">載入中…</p>', FAIL = '<p class="pk-dim">沒有載到，關掉再開一次試試。</p>';

  function ensure() {
    if (dlg) return;
    var st = document.createElement('style');
    st.textContent = [
      '.pk{margin:auto;border:1px solid var(--border);border-radius:var(--radius-lg,16px);background:var(--bg-card);color:var(--text-primary);padding:0;width:min(560px,calc(100vw - 32px));max-width:none;max-height:min(84vh,760px);box-shadow:0 20px 60px rgba(0,0,0,.45);font-family:var(--font-sans);font-size:15px;line-height:1.6;text-align:left}',
      '.pk[open]{display:flex;flex-direction:column;animation:pk-in .18s ease-out}.pk::backdrop{background:rgba(0,0,0,.55)}@keyframes pk-in{from{opacity:0}}',
      '.pk-top{display:flex;align-items:center;gap:12px;padding:14px 16px 12px;border-bottom:1px solid var(--border)}',
      '.pk-ic{width:44px;height:44px;border-radius:8px;flex:none;background:var(--bg-surface)}',
      '.pk-ti{flex:1;min-width:0}.pk-ti h2{margin:0;font-size:1.1rem;line-height:1.35;font-weight:700;overflow-wrap:anywhere;color:var(--text-primary)}.pk-sub{font-size:.8rem;color:var(--text-secondary)}',
      '.pk h2,.pk h3{display:block;letter-spacing:normal;border:0;padding:0}.pk :is(h2,h3)::before,.pk :is(h2,h3)::after{content:none}',   // 頁面自己的標題樣式（裝飾線、底線）不要漏進來
      '.pk button,.pk .pk-go{font:inherit;color:inherit;cursor:pointer}',
      '.pk-x,.pk-back{flex:none;min-width:44px;min-height:44px;border:0;border-radius:10px;background:none;color:var(--text-secondary)!important}.pk-x{font-size:1.05rem!important}.pk-back{font-size:.82rem!important;padding:0 10px;white-space:nowrap}',
      '.pk-x:hover,.pk-back:hover{background:var(--bg-hover);color:var(--text-primary)!important}',
      '.pk-body{overflow:auto;padding:4px 16px 8px;overscroll-behavior:contain}',
      '.pk-sec{padding:12px 0;border-bottom:1px solid var(--border)}.pk-sec:last-child{border-bottom:0}.pk-sec h3{margin:0 0 6px;font-size:.82rem;font-weight:600;color:var(--text-secondary)}.pk-sec p{margin:0}',
      '.pk ul{list-style:none;margin:0;padding:0}.pk li{padding:3px 0;overflow-wrap:anywhere}.pk li>.pk-k{display:inline-block;min-width:5.2em;margin-right:6px;color:var(--text-secondary);font-size:.84rem}',
      '.pk-dim{color:var(--text-secondary);font-size:.86rem}.pk-sec .pk-desc{margin-bottom:4px;white-space:pre-line}',
      '.pk a:not(.pk-go){color:var(--gold);text-decoration:underline;text-decoration-color:var(--border-hover);text-underline-offset:3px}.pk a:hover{text-decoration-color:currentColor}',
      '.pk-pr{display:flex;flex-wrap:wrap;gap:6px 28px}.pk-pr b{font-size:1.15rem;font-variant-numeric:tabular-nums}.pk-pr span{font-size:.82rem;color:var(--text-secondary)}',
      '.pk details{border:0;margin:0;padding:0}.pk details summary{cursor:pointer;color:var(--gold);font-size:.86rem;min-height:32px;display:flex;align-items:center}',
      '.pk-copy{border:0;background:none;color:var(--text-secondary)!important;min-width:32px;min-height:32px;border-radius:6px}.pk-copy:hover{color:var(--gold)!important}',
      '.pk-foot{display:flex;flex-wrap:wrap;gap:10px;align-items:center;padding:12px 16px;border-top:1px solid var(--border);background:var(--bg-surface)}',
      '.pk-go,.pk-btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 16px;border-radius:10px;border:1px solid var(--border-hover);background:none;text-decoration:none;font-size:.9rem!important;color:var(--text-primary)!important}',
      '.pk-btn.main{background:var(--gold-dim);border-color:var(--gold);font-weight:600}.pk-go:hover,.pk-btn:hover{border-color:var(--gold)}.pk-go{margin-left:auto}',
      '.pk :focus-visible{outline:2px solid var(--gold);outline-offset:2px}.pk .xl{margin:0}',
      '@media (max-width:600px){.pk{width:100%;margin:auto 0 0;border-radius:18px 18px 0 0;border-width:1px 0 0;max-height:86vh}.pk-foot{padding-bottom:max(12px,env(safe-area-inset-bottom))}.pk-foot>*{flex:1 1 auto}}',
      '@media (pointer:coarse){.pk-copy{min-width:44px;min-height:44px}.pk li{padding:6px 0}}',
      '@media (prefers-reduced-motion:reduce){.pk[open]{animation:none}}'
    ].join('');
    document.head.appendChild(st);
    dlg = document.createElement('dialog');
    dlg.className = 'pk'; dlg.setAttribute('aria-labelledby', 'pk-title');
    document.body.appendChild(dlg);
    dlg.addEventListener('click', onClick);
    dlg.addEventListener('close', function () {
      token++; stack = [];
      if (opener && opener.isConnected && opener.focus) opener.focus({ preventScroll: true });
      opener = null;
    });
  }
  function onClick(e) {
    if (e.target === dlg) { dlg.close(); return; }             // 點到卡片外面
    var b = e.target.closest('button'); if (!b) return;
    if (b.dataset.pk === 'close') dlg.close();
    else if (b.dataset.pk === 'back') { stack.pop(); draw(); }
    else if (b.dataset.pkCopy != null) window.SGT_copy(b.dataset.pkCopy).then(function (ok) {
      if (!ok) return; var t = b.textContent; if (t === '✓') return;
      b.textContent = '✓'; setTimeout(function () { b.textContent = t; }, 1400);
    });
    else if (b.dataset.pkMap) openMap(b);
    else if (b.dataset.pkAdd) addDraft(b);
  }
  function openMap(b) {
    var a = JSON.parse(b.dataset.pkMap);
    Promise.all([import(ROOT + 'assets/js/map-modal.js'), json('maps.json')]).then(function (r) {
      r[0].initMapModal({ mapsData: r[1].data, base: ROOT.replace(/\/$/, '') }); r[0].openMapModal(a);
    }).catch(function () { b.textContent = '地圖載入失敗'; });
  }

  /* 加進市場頁的製作清單（同一份存檔）。同一件就加數量；滿了、存不進去都要講，不可以打 ✓。 */
  function addDraft(b) {
    var id = +b.dataset.pkAdd, list, msg;
    try { list = JSON.parse(localStorage.getItem(LS_DRAFT) || '[]'); } catch (e) { list = null; }
    if (!Array.isArray(list)) msg = '清單的存檔讀不出來，請到市場頁處理';
    else {
      var x = list.find(function (y) { return y.itemId === id; });
      if (!x && list.length >= MAX_DRAFT) msg = '清單滿了（' + MAX_DRAFT + ' 件）';
      else {
        if (x) x.qty += 1; else list.push({ itemId: id, qty: 1 });
        try { localStorage.setItem(LS_DRAFT, JSON.stringify(list)); window.dispatchEvent(new CustomEvent('sgt-draft')); msg = '✓ 清單裡有 ' + (x ? x.qty : 1) + ' 個'; }
        catch (e) { msg = '存不進去，瀏覽器空間可能滿了'; }
      }
    }
    b.textContent = msg; b.setAttribute('aria-live', 'polite');
  }

  // ── 開、畫 ────────────────────────────────────────────────
  function open(kind, id) {
    id = +id; if (!id) return;
    ensure();
    if (!dlg.open) { opener = document.activeElement; stack = []; }
    var top = stack[stack.length - 1];
    if (!top || top.kind !== kind || top.id !== id) stack.push({ kind: kind, id: id });
    draw();
  }
  function shell(icon, title, sub, body, foot) {
    dlg.innerHTML = '<div class="pk-top">' + (stack.length > 1 ? '<button type="button" class="pk-back" data-pk="back">← 上一個</button>' : '') + icon +
      '<div class="pk-ti"><h2 id="pk-title">' + title + '</h2><div class="pk-sub">' + sub + '</div></div>' +
      '<button type="button" class="pk-x" data-pk="close" aria-label="關閉">✕</button></div><div class="pk-body">' + body + '</div>' + (foot ? '<div class="pk-foot">' + foot + '</div>' : '');
    box = dlg.querySelector('.pk-body');
    if (!dlg.open) dlg.showModal();
    dlg.querySelector('.pk-x').focus({ preventScroll: true });
  }
  function put(t, id, html) {                                  // 換了一張卡之後才回來的資料不可以寫進去
    if (t !== token) return;
    var el = box.querySelector('#' + id);
    if (!html) el.remove(); else el.innerHTML = '<h3>' + el.querySelector('h3').innerHTML + '</h3>' + html;
  }
  function draw() {
    var x = stack[stack.length - 1], t = ++token;
    (x.kind === 'quest' ? drawQuest : drawItem)(x.id, t).catch(function () {
      if (t === token) shell('', x.kind === 'quest' ? '任務' : '物品', '', '<section class="pk-sec">' + FAIL + '</section>', '');
    });
  }

  // ── 物品 ─────────────────────────────────────────────────
  async function drawItem(id, t) {
    var b = await brief(id);
    if (t !== token) return;
    if (!b) { shell('', '物品 #' + id, '', '<section class="pk-sec"><p class="pk-dim">站上沒有這件物品（台服可能還沒開放）。</p></section>', ''); return; }
    var url = window.SGT_icon(b.icon), noList = id === 1 || b.isl || b.cat === '九宮幻卡' || b.cat === '貨幣';   // 這些不能做也不能買，加進製作清單沒有意義
    shell(url ? '<img class="pk-ic" src="' + url + '" alt="">' : '', esc(b.name) + ' ' + copyB(b.name, '複製名稱：' + b.name), (b.isl ? '無人島道具' : esc(b.cat)) + '<span id="pk-own"></span>',
      (b.isl ? '' : b.sell ? sec('市價', WAIT, 'pk-price') : id === 1 ? '' : sec('市價', '<p class="pk-dim">不能在市場買賣。</p>')) + sec('怎麼拿', WAIT, 'pk-src') + sec('能拿去做什麼', WAIT, 'pk-use') +
      (b.isl ? '' : '<nav class="xl" data-xl="item" data-id="' + id + '" data-name="' + esc(b.name) + '"></nav>'),
      (noList ? '' : '<button type="button" class="pk-btn main" data-pk-add="' + id + '">＋ 加入製作清單</button>') +
      '<a class="pk-go" data-full href="' + ROOT + (b.isl ? 'tools/island/?i=' : 'tools/market/?item=') + id + '">' + (b.isl ? '在無人島頁看' : '看完整資料') + ' →</a>');
    if (b.isl) {
      need('PeekIsland', 'peek-island.js').then(function (f) { return f(id, { json: json, esc: esc, copyB: copyB, root: ROOT }); }).then(function (r) {
        put(t, 'pk-src', r.src || '<p class="pk-dim">站上的無人島資料沒有收錄取得方式。</p>');
        put(t, 'pk-use', r.use || '<p class="pk-dim">工坊、人工製作、建築都沒有用到。</p>');
      }).catch(function () { put(t, 'pk-src', FAIL); put(t, 'pk-use', FAIL); });
      return;
    }
    need('CrossLinks', 'cross-links.js').catch(function () {});
    if (b.sell) price(id).then(function (h) { put(t, 'pk-price', h); }, function () { put(t, 'pk-price', '<p class="pk-dim">連不上 Universalis，查不到市價。</p>'); });
    need('ItemSources', 'item-sources.js').then(function (S) { return S.get(id, true); }).then(function (l) { put(t, 'pk-src', sources(l, b)); }, function () { put(t, 'pk-src', FAIL); });
    uses(id).then(function (h) { put(t, 'pk-use', h); }, function () { put(t, 'pk-use', FAIL); });
    Promise.all([json('collection-items.json'), need('CollectionOwned', 'collection-owned.js')]).then(function (r) {
      var el = t === token && dlg.querySelector('#pk-own'); if (el) el.innerHTML = owned(r[0], r[1], id);
    }).catch(function () { /* 只是附註，載不到就不寫 */ });
  }
  async function price(id) {
    var U = await need('Universalis', 'universalis.js'), home = U.homeWorld();
    var r = await U.fetchAggregated(home || 'dc', [id]);
    if (!r) throw new Error('offline');
    var a = r.items[id] || {}, cell = function (k) {
      var o = U.lowest(a, k); return o ? '<div><b>' + num(o.g) + ' G</b><br><span>' + k.toUpperCase() + ' 最低' + (o.w ? '・' + esc(U.worldName(o.w)) : '') + '</span></div>' : '';
    };
    var out = cell('nq') + cell('hq');
    if (home) ['nq', 'hq'].forEach(function (k) { var o = a[k] && a[k].minListing && a[k].minListing.world; if (o) out += '<div><b>' + num(o.price) + ' G</b><br><span>' + k.toUpperCase() + ' 你的伺服器（' + esc(U.worldName(home)) + '）</span></div>'; });
    return out ? '<div class="pk-pr">' + out + '</div>' : '<p class="pk-dim">全 DC（陸行鳥）現在沒有人在賣。</p>';
  }
  function sources(l, b) {
    if (!l || !l.length) return (b.desc ? '<p class="pk-desc">' + esc(b.desc) + '</p>' : '') + '<p class="pk-dim">' + (b.desc ? '以上是遊戲內說明，' : '') + '本站資料沒有收錄取得方式。</p>';
    return more(l.map(function (r) {
      return '<li><span class="pk-k">' + esc(r.t) + '</span>' + (window.ItemSources.desc(r) || '') + (r.w ? ' <span class="pk-dim">' + esc(r.w) + '</span>' : '') + '</li>';
    }), 4, '種管道');
  }
  async function uses(id) {
    var u = (await json('item-uses/' + (id >> 10) + '.json', { data: {} })).data[id] || {}, li = [];
    var k = function (a, h) { li.push('<li><span class="pk-k">' + a + '</span>' + h + '</li>'); };
    if (u.cur) k('貨幣', '<a href="' + ROOT + (u.cur[0] === 'gs' ? 'tools/gold-saucer/' + (u.cur[1] === 'reputation' ? '?c=reputation' : '') : 'tools/gc-exchange/?c=' + u.cur[1]) + '">看能換哪些東西</a>');
    var x = u.x || [], nm = await names(x.slice(0, 6).map(function (r) { return r[0]; })), seen = {};
    x = x.filter(function (r) { return !seen[r[0]] && (seen[r[0]] = 1); });
    var shown = x.filter(function (r) { return nm[r[0]]; }).slice(0, 4);
    if (shown.length) k('兌換', shown.map(function (r) { return itemA(r[0], nm[r[0]]) + ' <span class="pk-dim">付 ' + num(r[2]) + ' 個</span>'; }).join('、') + (x.length > shown.length ? ' <span class="pk-dim">等 ' + x.length + ' 種</span>' : ''));
    if (u.q) k('交給任務', u.q.slice(0, 4).map(function (r) { return questA(r[0], r[1]); }).join('、') + (u.q.length > 4 ? ' <span class="pk-dim">等 ' + u.q.length + ' 個</span>' : ''));
    if (u.l) k('製作理符', '<a href="' + ROOT + 'tools/leves/?job=' + encodeURIComponent(u.l[0][2]) + '&amp;lv=' + u.l[0][3] + '">' + esc(u.l[0][1]) + '</a>' + (u.l.length > 1 ? ' <span class="pk-dim">等 ' + u.l.length + ' 張</span>' : ''));
    if (u.g) k('軍需品', u.g.map(function (r) { return '<a href="' + ROOT + 'tools/gc-exchange/?m=earn&amp;job=' + r[0] + '">' + esc(r[1]) + '</a> <span class="pk-dim">' + num(r[3]) + ' 軍票</span>'; }).join('、'));
    if (u.w) k('部隊工房', u.w.slice(0, 3).map(function (r) { return '<a href="' + ROOT + 'tools/fc-workshop/?id=' + r[0] + '">' + esc(r[1]) + '</a>'; }).join('、') + (u.w.length > 3 ? ' <span class="pk-dim">等 ' + u.w.length + ' 件</span>' : ''));
    if (u.c) k('收藏品', '可以當收藏品交納');
    if (u.s) k('賣給商店', num(u.s) + ' 金幣');
    // 配方用途要載整份配方才知道，這裡不載——不寫的話「查不到」會被讀成「沒用」
    return (li.length ? '<ul>' + li.join('') + '</ul>' : '') + '<p class="pk-dim">' + (li.length ? '' : '兌換、任務、理符、軍需品、部隊工房都沒有用到。') + '能做成什麼（配方）在完整資料裡看。</p>';
  }
  function owned(J, O, id) {
    return (function (r) {
      if (!r) return '';
      var c = J.cols[r[0]], has = O.snapshot().has(c.sk, r[1]);
      return '・<a href="' + ROOT + c.p + '?id=' + encodeURIComponent(O.firstKey(r[1])) + '">' + esc(c.lb) + '收藏：' + (has ? '已有 ✓' : '還沒有') + '</a>';
    })(J.items[id]);
  }

  // ── 任務 ─────────────────────────────────────────────────
  async function drawQuest(id, t) {
    var I = await json('quests/_index.json');
    if (!I.by) { I.by = new Map(I.data.map(function (r) { return [r[0], r]; })); }
    var r = I.by.get(id);
    if (t !== token) return;
    if (!r) { shell('', '任務 #' + id, '', '<section class="pk-sec"><p class="pk-dim">站上沒有這個任務（台服可能還沒開放）。</p></section>', ''); return; }
    var ex = I.exps[r[3]], sh = await json('quests/' + ex.id + '.json');
    if (t !== token) return;
    var d = sh.data[id] || {}, out = '', at = d.a && sh.maps[d.a[0]].split('|');
    var items = function (l) { return '<ul>' + l.map(function (x) { return '<li>' + itemA(x[0], x[1]) + (x[2] > 1 ? ' ×' + num(x[2]) : '') + '</li>'; }).join('') + '</ul>'; };
    if (d.n != null) {
      var flag = at && '/coord ' + d.a[1].toFixed(1) + ' ' + d.a[2].toFixed(1) + ' ' + at[1];
      out += sec('在哪裡接', '<p>' + esc(sh.npcs[d.n]) + (at ? '　' + esc(at[1]) + ' (' + d.a[1] + ', ' + d.a[2] + ') ' + copyB(flag, '複製座標指令') : '') + '</p>' +
        (at ? '<button type="button" class="pk-btn" data-pk-map="' + esc(JSON.stringify({ mapId: +at[0], x: d.a[1], y: d.a[2], title: r[1], sub: sh.npcs[d.n] + '・' + at[1], flagText: flag })) + '">看地圖</button>' : ''));
    }
    var prev = (d.p || []).map(function (p) { return I.by.get(p); }).filter(Boolean);
    if (prev.length) out += sec('要先做完', '<ul>' + prev.map(function (p) { return '<li>' + questA(p[0], p[1]) + (p[2] ? ' <span class="pk-dim">Lv' + p[2] + '</span>' : '') + '</li>'; }).join('') + '</ul>');
    if (d.t) out += sec('要交的東西', items(d.t.map(function (x) { return [x[0], x[1], 1]; })) + '<p class="pk-dim">數量以遊戲內任務說明為準。</p>');
    if (d.r || d.g) out += sec('報酬', (d.r ? items(d.r) : '') + (d.g ? '<p>' + num(d.g) + ' 金幣</p>' : ''));
    if (d.o) out += sec('報酬任選一件', items(d.o));
    shell('', esc(r[1]) + ' ' + copyB(r[1], '複製名稱：' + r[1]), [r[2] ? 'Lv' + r[2] : '', r[6] & 1 ? '主線' : '', ex.name, r[4] >= 0 ? I.genres[r[4]] : '', r[5] >= 0 ? I.places[r[5]] : ''].filter(function (x, i, l) { return x && l.indexOf(x) === i; }).map(esc).join('・'),
      (out || '<section class="pk-sec"><p class="pk-dim">資料裡沒有接取點、前置任務或物品報酬。</p></section>') + '<nav class="xl" data-xl="quest" data-id="' + id + '" data-name="' + esc(r[1]) + '"></nav>',
      (r[6] & 1 ? '<a class="pk-btn" href="' + ROOT + 'tools/msq/?id=' + id + '">在主線的哪裡</a>' : '') + '<a class="pk-go" data-full href="' + ROOT + 'tools/quest-finder/?id=' + id + '">看完整資料 →</a>');
    need('CrossLinks', 'cross-links.js').catch(function () {});
  }

  window.Peek = { item: function (id) { open('item', id); }, quest: function (id) { open('quest', id); }, close: function () { if (dlg && dlg.open) dlg.close(); } };
})();
