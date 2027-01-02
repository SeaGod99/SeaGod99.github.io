// crescent-treasure.js — 新月島與優雷卡找寶（/tools/crescent-treasure/）的畫面。提示的推算在 hunt.js，排路線用挖寶排路線那一份 route.js。
//
// 資料：crescent.json（scripts/build-crescent.mjs 產）。四張圖的 sizeFactor 都是 100，座標 1～42。
// 優雷卡的幸福兔和新月島的撒嬌甕說的是同樣四句話（建置時核對過），所以共用同一套推算；優雷卡沒有固定的寶箱，不排路線。
// 存檔 ffxiv_crescent_hunt＝{v, a:在哪裡（o 新月島｜優雷卡的 mapId）, m:模式, w:跟著哪一個（新月島 n/s/x；優雷卡 0/1＝第幾隻兔子）, h:[{at,dir,far}…最後一個是正在按的], log:[[第幾級,實際碼數,1＝優雷卡]…],
//   tp:從哪個傳送點, kind:[0銅 1銀 2胡蘿蔔], n:一次排幾個, pos:上一個看過的地方, seen:{}, off:{}, route:[…]}。
//   點一律用「x,y」當鍵，不用第幾個——資料重建後順序可能變。
// 路線排好就不動：看過一個就重排的話，正在看的清單會一直洗牌。要重排由使用者按。
(function () {
  'use strict';
  const LS = 'ffxiv_crescent_hunt', H = window.CrescentHunt, R = window.TreasureRoute, MANY = [15, 30, 0];
  const WHICH = [['n', '北甕'], ['s', '南甕'], ['x', '第二處財寶']], KIND = ['銅箱', '銀箱', '胡蘿蔔'];
  const AREA = { o: ['新月島南部', 'o6b1_01'], 467: ['優雷卡恆冰之地', 'z3fb_00'], 484: ['優雷卡湧火之地', 'z3fc_00'], 515: ['優雷卡豐水之地', 'z3fd_01'] };
  const known = (a) => Object.prototype.hasOwnProperty.call(AREA, a);
  const DEF = { a: 'o', m: 'pot', w: 'n', h: [], log: [], tp: 0, kind: [0, 1], n: 15, pos: null, seen: {}, off: {}, route: [] };
  const $ = (id) => document.getElementById(id), esc = (s) => window.SGT_esc(s), toast = (t, k) => window.Toast && window.Toast.show(t, k);
  const key = (p) => p[0] + ',' + p[1], xy = (p) => '(' + p[0].toFixed(1) + ', ' + p[1].toFixed(1) + ')';
  const css = (p) => 'left:' + ((p[0] - 1) / 41 * 100).toFixed(2) + '%;top:' + ((p[1] - 1) / 41 * 100).toFixed(2) + '%';
  const cells = (a, b) => R.gap(a, b), fmt = (d) => d < 9.95 ? d.toFixed(1) : String(Math.round(d));
  let D = null, S = null, ALL = {}, past = [], bad = false;

  // ── 存檔 ───────────────────────────────────────────
  const okPt = (p) => Array.isArray(p) && p.length === 2 && p.every((v) => v >= 1 && v <= 42);
  const only = (o) => { const r = {}; if (o && typeof o === 'object') Object.keys(o).forEach((k) => { if (ALL[k] && o[k]) r[k] = 1; }); return r; };
  function clean(o) {
    const s = JSON.parse(JSON.stringify(DEF));
    if (o.m === 'route') s.m = 'route';
    if (known(o.a) && D.bunny[o.a]) { s.a = String(o.a); s.w = D.bunny[s.a][o.w] ? String(o.w) : '0'; } else if (WHICH.some((w) => w[0] === o.w)) s.w = o.w;
    const lv = (v, n) => Number.isInteger(v) && v >= 0 && v < n ? v : null;
    s.h = (Array.isArray(o.h) ? o.h : []).filter((h) => h && okPt(h.at)).slice(-8).map((h) => ({ at: h.at, dir: lv(h.dir, 8), far: lv(h.far, 4) }));
    if (!s.h.length) s.h = [{ at: home(s), dir: null, far: null }];
    s.log = (Array.isArray(o.log) ? o.log : []).filter((l) => Array.isArray(l) && lv(l[0], 4) != null && l[1] >= 0).map((l) => l[2] ? [l[0], l[1], 1] : [l[0], l[1]]).slice(-200);
    if (D.tp[o.tp]) s.tp = o.tp;
    const k = (Array.isArray(o.kind) ? o.kind : []).filter((v) => v === 0 || v === 1 || v === 2); if (k.length) s.kind = k;
    if (MANY.includes(o.n)) s.n = o.n;
    if (okPt(o.pos)) s.pos = o.pos;
    s.seen = only(o.seen); s.off = only(o.off);
    s.route = (Array.isArray(o.route) ? o.route : []).filter((x) => ALL[x]);
    return s;
  }
  function read() {
    let o = null; bad = false;
    try { const t = localStorage.getItem(LS); if (t) { o = JSON.parse(t); if (!o || typeof o !== 'object' || Array.isArray(o)) bad = true; } } catch (e) { bad = true; }
    S = clean(bad || !o ? {} : o); $('bad').hidden = !bad;
  }
  function save() { if (bad) return; try { localStorage.setItem(LS, JSON.stringify(Object.assign({ v: 1 }, S))); } catch (e) { toast('存不進去，瀏覽器的空間可能滿了。', 'err'); } }
  function change(fn) { past.push(JSON.stringify(S)); if (past.length > 60) past.shift(); fn(); save(); render(); }

  // ── 跟著撒嬌甕或幸福兔 ─────────────────────────────
  const eu = (s) => (s || S).a !== 'o', isPot = () => eu() || S.m === 'pot';
  /** 從哪裡開始：甕或兔子出現的地方 */
  function home(s) { if (eu(s)) { const f = D.bunny[s.a][+s.w]; return [f[2], f[3]]; } const p = D.potAt[s.w] || D.potAt.n; return [p[1], p[2]]; }
  const places = () => eu() ? D.bunny[S.a][+S.w][4] : D.pots[S.w];
  const cur = () => S.h[S.h.length - 1], full = (h) => h.dir != null && h.far != null;
  const used = () => S.h.filter((h) => h.dir != null || h.far != null);
  /** 換位置：這句已經按完了就當作走到別處、要再聽一次；還沒按完只是把位置點準 */
  function moveTo(p) { if (full(cur())) S.h.push({ at: p, dir: null, far: null }); else cur().at = p; if (S.h.length > 8) S.h.shift(); }
  function restart(at) { S.h = [{ at: at, dir: null, far: null }]; }
  function found(p) {
    used().forEach((h) => { if (h.far != null) S.log.push([h.far, Math.round(H.gap(h.at, p))].concat(eu() ? 1 : [])); });
    restart(eu() ? home(S) : p);          // 兔子找到就走了，下一隻要回原本的地方；甕可能還要帶去第二處
  }
  function paintPot() {
    const me = cur().at, pts = places(), hs = used(), E = eu(), two = E && D.bunny[S.a].length > 1, north = two && S.w === '1'; let l = hs.length ? H.left(pts, hs, me) : [], loose = false;
    // 一個都不剩時只照方向再找一次：四級距離各幾碼是推的，方向不會錯
    if (hs.length && !l.length && hs.some((h) => h.dir != null)) { l = H.left(pts, hs.map((h) => ({ at: h.at, dir: h.dir, far: null })), me).map((x) => [x[0], 1]); loose = l.length > 0; }
    $('which').innerHTML = (E ? two ? [['0', '南邊的兔子'], ['1', '北邊的兔子']] : [] : WHICH).map((w) => '<button type="button" class="chip" data-w="' + w[0] + '" aria-pressed="' + (w[0] === S.w) + '">' + w[1] + '</button>').join('');
    if (E) { const f = D.bunny[S.a][+S.w]; $('who').innerHTML = 'F.A.T.E.「' + esc(f[0]) + '」，元素等級 ' + f[1] + '，在 ' + xy([f[2], f[3]]); }
    $('askh').textContent = '用了' + (E ? '幸運胡蘿蔔' : '聖靈藥') + '，聊天視窗說什麼';
    if (document.activeElement !== $('ax')) $('ax').value = me[0].toFixed(1); if (document.activeElement !== $('ay')) $('ay').value = me[1].toFixed(1);
    const c = cur(), b = (v, t) => v == null ? '<b class="no">' + t + '</b>' : '<b>' + t + '</b>';
    $('say').innerHTML = '「財寶好像是在' + b(c.dir, c.dir == null ? '＿＿' : H.DIRS[c.dir]) + '方向' + b(c.far, c.far == null ? '＿＿' : H.FAR[c.far]) + '的地方！」';
    document.querySelectorAll('#dir button').forEach((x) => x.setAttribute('aria-pressed', String(+x.dataset.dir === c.dir)));
    document.querySelectorAll('#far button').forEach((x) => x.setAttribute('aria-pressed', String(+x.dataset.far === c.far)));
    $('old').innerHTML = S.h.slice(0, -1).map((h, i) => '<li><span>在 ' + xy(h.at) + '：' + (h.dir == null ? '' : H.DIRS[h.dir] + '，') + (h.far == null ? '' : H.FAR[h.far]) + '</span><button type="button" class="x" data-h="' + i + '" aria-label="刪掉在 ' + xy(h.at) + ' 聽到的">✕</button></li>').join('');

    $('pins').innerHTML = pts.map((p) => '<i class="d" style="' + css(p) + '"></i>').join('') + l.map((r, i) => '<span class="pin' + (r[1] === 1 ? ' maybe' : '') + '" style="' + css(pts[r[0]]) + '">' + (i + 1) + '</span>').reverse().join('') + '<i class="me" style="' + css(me) + '"></i>';
    $('cap').innerHTML = '<span><i class="me"></i>你</span>' + (l.length ? '<span><i class="pin"></i>符合</span>' + (l.some((r) => r[1] === 1) ? '<span><i class="pin maybe"></i>差一點點，也可能是</span>' : '') : '') + '<span><i class="d"></i>會出現的地方</span>';
    $('sum').textContent = !hs.length ? pts.length + ' 個地方可能有' : loose ? '距離對不上，只照方向剩 ' + l.length + ' 個地方' : l.length ? l.length === 1 ? l[0][1] === 2 ? '就是這裡' : '只剩這裡，但差一點點' : '剩下 ' + l.length + ' 個地方' : '沒有符合的地方';
    $('tip').textContent = !hs.length ? (S.w === 'x' ? '第二處一定是金箱，都在怪很強的區域。' : north ? '北邊的藏寶地附近怪都很強，先看好路。' : '') + '照聊天視窗說的，按一個方向、一個距離。'
      : !l.length ? '可能有一句按錯了，或站的位置點偏了。按「復原」，或把前面那幾句刪掉一句看看。'
      : loose ? '方向比較準，先去這幾個看看。都不是的話，可能按錯了方向，或站的位置點偏了。'
      : E && l.length > 4 ? '先往那邊走一段，在地圖上點你現在的位置，再用一次幸運胡蘿蔔，照新的那句按。胡蘿蔔可以一直用。'
      : E ? (l.length === 1 ? '走到附近' : '走到其中一個地方') + '，再用一次幸運胡蘿蔔，對了寶箱就會出現。' + (l.length === 1 ? '' : '沒有的話按「我到這裡了」，照新的那句按。')
      : l.length === 1 ? '' : '走到其中一個地方，按「我到這裡了」，再用一次聖靈藥，照新的那句按。';
    $('acts').innerHTML = '<button type="button" class="btn" data-a="undo"' + (past.length ? '' : ' disabled') + '>復原</button>' + (hs.length ? '<button type="button" class="btn" data-a="again">重新開始</button>' : '');
    $('list').innerHTML = l.map((r, i) => {
      const p = pts[r[0]], d = cells(me, p);
      return '<li><span class="pin' + (r[1] === 1 ? ' maybe' : '') + '" aria-hidden="true">' + (i + 1) + '</span><div class="go">' + xy(p) + '<small>' + (d < 0.3 ? '你就在這裡' : '往' + H.DIRS[H.dirOf(me, p)] + ' ' + fmt(d) + ' 格') + (r[1] === 1 ? '，差一點點' : '') + '</small></div><div class="ac">' +
        '<button type="button" class="btn" data-go="' + key(p) + '" aria-label="我到 ' + xy(p) + ' 了">我到這裡了</button><button type="button" class="btn" data-got="' + key(p) + '" aria-label="在 ' + xy(p) + ' 找到了">找到了</button></div></li>';
    }).join('');
    paintLog();
  }
  const logs = () => S.log.filter((l) => !!l[2] === eu());
  function paintLog() {
    $('log').innerHTML = logs().length ? '<ul>' + H.FAR.map((n, i) => { const v = logs().filter((l) => l[0] === i).map((l) => l[1] / H.UNIT); return '<li>' + n + '：' + (v.length ? [...new Set([Math.min, Math.max].map((f) => fmt(f.apply(null, v))))].join('～') + ' 格（' + v.length + ' 次）' : '還沒有') + '</li>'; }).join('') +
      '</ul><button type="button" class="btn" data-a="copylog">複製</button>' : '<p class="sub">還沒有記到。</p>';
  }

  // ── 巡寶箱 ─────────────────────────────────────────
  const from = () => S.pos || [D.tp[S.tp][1], D.tp[S.tp][2]];
  const pool = () => Object.keys(ALL).filter((k) => S.kind.includes(ALL[k][2]) && !S.off[k]);
  function replan() {
    const at = from(), l = pool().filter((k) => !S.seen[k]).sort((a, b) => cells(at, ALL[a]) - cells(at, ALL[b]) || (a < b ? -1 : 1)), take = S.n ? l.slice(0, S.n) : l;
    S.route = R.plan(take.map((k) => [ALL[k][0], ALL[k][1]]), [], 0, at).order.map((i) => take[i]);
  }
  function see(k) { if (S.seen[k]) delete S.seen[k]; else { S.seen[k] = 1; S.pos = [ALL[k][0], ALL[k][1]]; } }
  function paintRoute() {
    const at = from(), seen = Object.keys(S.seen).length, off = Object.keys(S.off).length, left = S.route.filter((k) => !S.seen[k]), rest = pool().filter((k) => !S.seen[k]).length;
    $('tp').value = S.tp;
    $('kind').innerHTML = KIND.map((n, i) => '<button type="button" class="chip" data-kind="' + i + '" aria-pressed="' + S.kind.includes(i) + '">' + n + ' ' + Object.keys(ALL).filter((k) => ALL[k][2] === i).length + '</button>').join('');
    $('many').innerHTML = MANY.map((n) => '<button type="button" class="chip" data-many="' + n + '" aria-pressed="' + (n === S.n) + '">' + (n ? '最近的 ' + n + ' 個' : '全部') + '</button>').join('');
    let len = 0, prev = null, line = '', li = '', pins = '';
    S.route.forEach((k, i) => {
      const p = ALL[k], done = !!S.seen[k], a = prev || at, d = cells(a, p);
      if (!done) {
        len += d; prev = p;
        line += '<line x1="' + ((a[0] - 1) / 41 * 100).toFixed(2) + '" y1="' + ((a[1] - 1) / 41 * 100).toFixed(2) + '" x2="' + ((p[0] - 1) / 41 * 100).toFixed(2) + '" y2="' + ((p[1] - 1) / 41 * 100).toFixed(2) + '"/>';
      }
      pins += '<span class="pin k' + p[2] + (done ? ' off' : '') + '" data-pin="' + k + '" style="' + css(p) + '">' + (done ? '✓' : i + 1) + '</span>';
      li += '<li' + (done ? ' class="done"' : '') + '><span class="pin k' + p[2] + (done ? ' off' : '') + '" aria-hidden="true">' + (i + 1) + '</span><div class="go">' + xy(p) + '<small>' + KIND[p[2]] + (done ? '' : '，往' + H.DIRS[H.dirOf(a, p)] + ' ' + fmt(d) + ' 格') + '</small></div><div class="ac">' +
        '<button type="button" class="btn" data-see="' + k + '" aria-pressed="' + done + '" aria-label="' + xy(p) + ' 看過了">' + (done ? '✓ 看過了' : '看過了') + '</button>' + (done ? '' : '<button type="button" class="btn" data-off="' + k + '" aria-label="以後不去 ' + xy(p) + '">不去</button>') + '</div></li>';
    });
    const on = {}; S.route.forEach((k) => { on[k] = 1; });
    $('pins').innerHTML = pool().filter((k) => !on[k]).map((k) => '<i class="d" style="' + css(ALL[k]) + (S.seen[k] ? ';opacity:.3' : '') + '"></i>').join('') +
      '<svg viewBox="0 0 100 100" preserveAspectRatio="none"><g stroke="#fff" stroke-width="1.1" opacity="0.85">' + line + '</g><g stroke="#b91c1c" stroke-width="0.5">' + line + '</g></svg>' + pins + '<i class="me" style="' + css(at) + '"></i>';
    $('cap').innerHTML = '<span><i class="me"></i>' + (S.pos ? '上一個看過的' : '起點') + '</span>' + S.kind.map((k) => '<span><i class="pin k' + k + '"></i>' + KIND[k] + '</span>').join('');
    $('sum').textContent = left.length ? '還有 ' + left.length + ' 個地方，大約 ' + Math.round(len) + ' 格' : rest ? '這一段巡完了' : '全部看過了';
    $('tip').textContent = left.length ? '點地圖上的號碼也可以標成看過了。' : rest ? '還有 ' + rest + ' 個地方沒看。' : '寶箱會再長出來，清掉紀錄就能再巡一次。';
    $('acts').innerHTML = (rest && (!left.length || S.route.some((k) => S.seen[k])) ? '<button type="button" class="btn' + (left.length ? '' : ' pri') + '" data-a="replan">' + (left.length ? '從我現在的地方重排' : '排下一段') + '</button>' : '') + '<button type="button" class="btn" data-a="undo"' + (past.length ? '' : ' disabled') + '>復原</button>' +
      (seen ? '<button type="button" class="btn" data-a="unsee">清掉看過的 ' + seen + ' 個</button>' : '') + (off ? '<button type="button" class="btn" data-a="unoff">加回不去的 ' + off + ' 個</button>' : '');
    $('list').innerHTML = li;
  }

  // ── 畫面 ───────────────────────────────────────────
  const KEEP = ['p', 'w', 'see', 'off', 'kind', 'many', 'a', 'm'];
  function render() {
    const f = document.activeElement, k = f && f.dataset && KEEP.find((x) => f.dataset[x] != null), v = k && f.dataset[k], lost = f && f.closest && f.closest('#list, #old, #acts');
    const pot = isPot(); dress(S.a);
    document.querySelectorAll('#mode button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.m === S.m)));
    $('lay').dataset.m = pot ? 'pot' : 'route'; $('pot').hidden = !pot; $('route').hidden = pot; $('logbox').hidden = !pot;
    if (pot) paintPot(); else paintRoute();
    // 重畫後焦點回到同一顆鈕；那顆已經不在了就放到結果那一行，鍵盤和螢幕閱讀器才不會跳回頁首
    const to = k && document.querySelector('[data-' + k + '="' + v + '"]'); if (to) to.focus({ preventScroll: true }); else if (lost) $('sum').focus({ preventScroll: true });
  }

  /** 換場地時跟著換的：底圖、上面那排鈕、最下面的說明。資料還沒到也能先換 */
  function dress(a) {
    const img = $('base'), src = '../../assets/maps/' + AREA[a][1] + '.avif';
    if (img.getAttribute('src') !== src) { img.src = src; img.alt = AREA[a][0] + '的地圖'; }
    document.querySelectorAll('#place button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.p === a)));
    $('mode').hidden = a !== 'o'; $('who').hidden = a === 'o'; $('which').hidden = a === '515';          // 豐水只有一隻兔子，不用選
    document.querySelectorAll('[data-only]').forEach((x) => { x.hidden = (x.dataset.only === 'o') !== (a === 'o'); });
  }

  document.querySelector('.wrap').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || !S) return;
    const d = b.dataset;
    if (d.p) { if (d.p !== S.a) change(() => { S.a = d.p; S.w = eu() ? '0' : 'n'; restart(home(S)); if (!isPot() && !S.route.length) replan(); }); }
    else if (d.m) { if (d.m !== S.m) change(() => { S.m = d.m; if (S.m === 'route' && !S.route.length) replan(); }); }
    else if (d.w) change(() => { const at = cur().at; S.w = d.w; restart(d.w === 'x' ? at : home(S)); });
    else if (d.dir) change(() => { cur().dir = cur().dir === +d.dir ? null : +d.dir; });
    else if (d.far) change(() => { cur().far = cur().far === +d.far ? null : +d.far; });
    else if (d.h) change(() => { S.h.splice(+d.h, 1); });
    else if (d.go) change(() => { moveTo(d.go.split(',').map(Number)); });
    else if (d.got) { change(() => { found(d.got.split(',').map(Number)); }); toast(eu() ? '記下來了，從兔子出現的地方重新開始' : S.w === 'x' ? '記下來了' : '記下來了。撒嬌甕還要帶你去第二處的話，上面改選「第二處財寶」', 'ok'); }
    else if (d.see) change(() => { see(d.see); });
    else if (d.off) { change(() => { S.off[d.off] = 1; S.route = S.route.filter((k) => k !== d.off); }); toast('以後排路線會跳過這裡'); }
    else if (d.kind) { const k = +d.kind, on = S.kind.includes(k); if (on && S.kind.length === 1) { toast('至少要選一種'); return; } change(() => { S.kind = on ? S.kind.filter((x) => x !== k) : S.kind.concat(k).sort(); replan(); }); }
    else if (d.many) change(() => { S.n = +d.many; replan(); });
    else if (d.a === 'undo') { if (past.length) { S = JSON.parse(past.pop()); save(); render(); } }
    else if (d.a === 'again') change(() => { restart(S.w === 'x' ? cur().at : home(S)); });
    else if (d.a === 'replan') change(replan);
    else if (d.a === 'unsee') change(() => { S.seen = {}; replan(); });
    else if (d.a === 'unoff') change(() => { S.off = {}; replan(); });
    else if (d.a === 'copylog') window.SGT_copy((eu() ? '優雷卡幸福兔' : '新月島撒嬌甕') + '的距離（格）\n' + H.FAR.map((n, i) => n + '：' + logs().filter((l) => l[0] === i).map((l) => (l[1] / H.UNIT).toFixed(1)).sort((x, y) => x - y).join('、')).join('\n')).then((ok) => toast(ok ? '複製好了' : '複製不到，瀏覽器擋掉了', ok ? 'ok' : 'err'));
  });
  $('tp').addEventListener('change', () => change(() => { S.tp = +$('tp').value; S.pos = null; replan(); }));
  ['ax', 'ay'].forEach((id) => $(id).addEventListener('change', () => {
    const p = [+$('ax').value, +$('ay').value].map((v) => Math.round(v * 10) / 10);
    if (okPt(p)) change(() => moveTo(p)); else { toast('座標是 1 到 42', 'err'); render(); }
  }));
  $('map').addEventListener('click', (e) => {
    if (!S) return;
    const r = $('map').getBoundingClientRect(), p = [e.clientX - r.left, e.clientY - r.top].map((v) => Math.min(42, Math.max(1, Math.round((v / r.width * 41 + 1) * 10) / 10)));
    if (isPot()) { change(() => moveTo(p)); return; }
    // 有的點只差不到一格，手機上號碼會疊在一起：一律認離手指最近的那一個
    let best = null, min = 24 / r.width * 41; S.route.forEach((k) => { const d = cells(p, ALL[k]); if (d < min) { min = d; best = k; } });
    if (best) change(() => see(best));
  });

  const pad = [7, 0, 1, 6, null, 2, 5, 4, 3];          // 九宮格照地圖的上北下南排
  $('dir').innerHTML = pad.map((i) => i == null ? '<span aria-hidden="true"></span>' : '<button type="button" data-dir="' + i + '" aria-pressed="false">' + H.DIRS[i] + '</button>').join('');
  $('far').innerHTML = H.FAR.map((n, i) => '<button type="button" data-far="' + i + '" aria-pressed="false">' + n + '</button>').join('');

  // ?m= 可以是模式（pot／route）或地圖的 mapId（967 新月島、467／484／515 優雷卡）
  const want = () => { const m = new URLSearchParams(location.search).get('m'); return m === 'pot' || m === 'route' ? { a: 'o', m: m } : m === '967' ? { a: 'o' } : m !== 'o' && known(m) ? { a: m } : {}; };
  // 上次停在優雷卡或「巡寶箱路線」的話，資料還沒到就先換過去，版面才不會跳
  try { const o = Object.assign({}, JSON.parse(localStorage.getItem(LS) || '{}'), want()), a = known(o.a) ? String(o.a) : 'o'; dress(a); if (a === 'o' && o.m === 'route') { $('pot').hidden = true; $('route').hidden = false; $('lay').dataset.m = 'route'; $('logbox').hidden = true; } } catch (e) { /* 讀不出來的在 read() 講 */ }

  function start(first) {
    read();
    if (first) { const w = want(); if (w.a && w.a !== S.a) { S.a = w.a; S.w = eu() ? '0' : 'n'; restart(home(S)); } if (w.m) S.m = w.m; }
    if (!isPot() && !S.route.length) replan();
    render();
  }
  fetch('../../data/crescent.json').then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then((d) => {
    if (!d.bunny) throw new Error('拿到的是舊資料');
    D = d; d.chests.forEach((c) => { ALL[c[0] + ',' + c[1]] = [c[0], c[1], c[2] ? 1 : 0]; }); d.carrots.forEach((c) => { ALL[key(c)] = [c[0], c[1], 2]; });
    $('tp').innerHTML = d.tp.map((t, i) => '<option value="' + i + '">' + esc(t[0]) + '</option>').join('');
    start(true);
    window.addEventListener('storage', (e) => { if (e.key === LS || e.key === null) { past = []; start(); } });
    window.addEventListener('pageshow', (e) => { if (e.persisted) { past = []; start(); } });
  }).catch((e) => { $('sum').textContent = '載入失敗'; $('tip').textContent = e.message + '。重新整理再試一次。'; });
})();
