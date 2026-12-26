// outfit-card.js — 穿搭卡產生器（/tools/outfit-card/）
//
// 資料：look-alikes.json（裝備，解開在 ../look-alikes/look-data.js）、dyes.json（染劑與色值）、facewear.json、ornaments.json。
// 截圖只在記憶體裡：不上傳、不進 localStorage。
// 存檔：ffxiv_outfit_card＝{v:1, items:{部位:[id,染劑1,染劑2]}, title, by, lay, tone}。
// 網址：#o=<部位><id 的 36 進位>.<染劑1>.<染劑2>_…&t=標題：打開先看，按「存成我的」才寫進存檔。順序＝SLOTS，不能改。
//   　　#g=<id>.<染劑名>.<染劑名>_…&t=標題：從別頁帶一套過來（幻化配裝圖鑑），部位由裝備自己決定。
(function () {
  'use strict';
  var LS = 'ffxiv_outfit_card', K = window.CanvasKit;
  var SLOTS = [['main', '武器'], ['off', '副手'], ['head', '頭部'], ['body', '身體'], ['hands', '手部'], ['legs', '腿部'], ['feet', '腳部'], ['ears', '耳飾'], ['neck', '項鍊'], ['wrists', '手鐲'], ['ring', '戒指'], ['ring2', '戒指'], ['glasses', '臉部配件'], ['fashion', '時尚配飾']];
  var CAT = { 頭部防具: 'head', 身體防具: 'body', 手部防具: 'hands', 腿部防具: 'legs', 腳部防具: 'feet', 耳飾: 'ears', 項鍊: 'neck', 手鐲: 'wrists', 戒指: 'ring', 盾: 'off' };
  var NAME = {}; SLOTS.forEach(function (s) { NAME[s[0]] = s[1]; });
  var START = 0.36;                                                      // 直式截圖先對到偏上的地方，不然會切到頭
  var SIZE = { top: [1080, 1350], side: [1600, 900], over: [1080, 1350] };

  var ALL = [], GEAR = {}, OTHER = { glasses: {}, fashion: {} }, DYE = {}, dyeOpt = '';
  var S = { items: {}, title: '', by: '', lay: 'top', tone: 'dark' }, guest = false, bad = false, want = '';
  var photo = null, view = { x: 0.5, y: 0.5, z: 1 }, hue = null, frame = [0, 0, 1080, 760], icons = {}, raf = 0;

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fold(s) { return window.SGT_fold ? window.SGT_fold(s) : String(s == null ? '' : s).toLowerCase(); }
  function toast(t, k) { if (window.Toast) window.Toast.show(t, k); }

  // ── 裝備 ───────────────────────────────────────────
  function slotOf(cat) { return CAT[cat] || (/副工具/.test(cat) ? 'off' : 'main'); }
  function get(slot, id) { return slot === 'glasses' || slot === 'fashion' ? OTHER[slot][id] : GEAR[id] && GEAR[id].slot === (slot === 'ring2' ? 'ring' : slot) ? GEAR[id] : null; }
  /** 選好的裝備，照部位順序 */
  function picked() {
    return SLOTS.filter(function (s) { return S.items[s[0]]; }).map(function (s) { var v = S.items[s[0]], x = get(s[0], v[0]); return { slot: s[0], x: x, dyes: [v[1], v[2]].slice(0, x.dye).map(function (d) { return DYE[d]; }).filter(Boolean) }; });
  }
  function clean(o) {
    var out = {};
    SLOTS.forEach(function (s) {
      var v = o && o[s[0]], x = Array.isArray(v) && get(s[0], +v[0]); if (!x) return;
      out[s[0]] = [+v[0], x.dye > 0 && DYE[v[1]] ? +v[1] : 0, x.dye > 1 && DYE[v[2]] ? +v[2] : 0];
    });
    return out;
  }
  function wear(x) {
    var s = x.slot;
    if (want === 'ring2' && s === 'ring') s = 'ring2';
    else if (s === 'ring' && S.items.ring && !S.items.ring2 && !want) s = 'ring2';
    var old = S.items[s]; S.items[s] = [x.id, old && x.dye > 0 ? old[1] : 0, old && x.dye > 1 ? old[2] : 0];
    want = ''; $('q').value = ''; done();
  }

  // ── 存檔與連結 ─────────────────────────────────────
  function read() {
    var o = null; bad = false;
    try { var t = localStorage.getItem(LS); if (t) { o = JSON.parse(t); if (!o || typeof o !== 'object' || Array.isArray(o)) bad = true; } } catch (e) { bad = true; }
    if (bad) { toast('存過的穿搭讀不出來。這次選的不會存起來，免得蓋掉原本的。', 'err'); o = null; }
    return o || {};
  }
  function save() {
    if (guest || bad) return;
    try { localStorage.setItem(LS, JSON.stringify({ v: 1, items: S.items, title: S.title, by: S.by, lay: S.lay, tone: S.tone })); } catch (e) { toast('存不進去，瀏覽器的空間可能滿了。', 'err'); }
  }
  function take(o) {
    S.items = clean(o.items); S.title = String(o.title || '').slice(0, 24); S.by = String(o.by || '').slice(0, 30);
    S.lay = SIZE[o.lay] ? o.lay : 'top'; S.tone = o.tone === 'light' ? 'light' : 'dark';
  }
  function code() {
    return SLOTS.map(function (s, i) { var v = S.items[s[0]]; return v ? i.toString(36) + v.map(function (n) { return n.toString(36); }).join('.').replace(/(\.0)+$/, '') : ''; }).filter(Boolean).join('_') + (S.title ? '&t=' + encodeURIComponent(S.title) : '');
  }
  function decode(t) {
    var p = t.split('&t='), o = {}, ttl = '';
    p[0].split('_').forEach(function (c) { var s = SLOTS[parseInt(c[0], 36)]; if (s) o[s[0]] = c.slice(1).split('.').map(function (n) { return parseInt(n, 36) || 0; }); });
    try { ttl = decodeURIComponent(p[1] || ''); } catch (e) { /* 標題讀不出來就不寫 */ }
    o = clean(o); return Object.keys(o).length ? { items: o, title: ttl } : null;
  }
  /** 別頁帶來的一套：只給道具 id 和染劑名 */
  function bring(t) {
    var p = t.split('&t='), o = {}, ttl = '', lost = 0, un = function (s) { try { return decodeURIComponent(s || ''); } catch (e) { return ''; } };
    p[0].split('_').forEach(function (c) {
      var v = c.split('.'), x = GEAR[+v[0]]; if (!x) { lost++; return; }
      var s = x.slot === 'ring' && o.ring ? 'ring2' : x.slot;
      if (!o[s]) o[s] = [x.id].concat([1, 2].map(function (i) { var n = un(v[i]), d = n && Object.keys(DYE).filter(function (k) { return DYE[k].short === n; })[0]; if (n && !d) lost++; return +d || 0; }));
    });
    ttl = un(p[1]); o = clean(o); if (!Object.keys(o).length) return null;
    if (lost) toast('有 ' + lost + ' 個裝備或染色對不到，請自己補上');
    return { items: o, title: ttl };
  }
  function boot() {
    var h = /^#([og])=(.+)$/.exec(location.hash), g = h && (h[1] === 'o' ? decode : bring)(h[2]), mine = read();
    if (h && !g) toast('這個連結讀不出來，可能沒有複製完整。', 'err');
    guest = !!g; take(g ? { items: g.items, title: g.title, by: mine.by, lay: mine.lay, tone: mine.tone } : mine); render();
  }

  // ── 畫面 ───────────────────────────────────────────
  function img(n) { return '<img src="' + K.iconUrl(n) + '" alt="" loading="lazy" decoding="async" width="40" height="40">'; }
  function hitsHtml() {
    var q = fold($('q').value.trim()), l;
    if (!q && !want) return '';
    if (!q) return '<p>打' + NAME[want] + '的名稱</p>';
    var s = want === 'ring2' ? 'ring' : want;
    l = ALL.filter(function (x) { return (!s || x.slot === s) && (x.f || (x.f = fold(x.name))).indexOf(q) >= 0; }).sort(function (a, b) {
      return (b.f === q) - (a.f === q) || (/^過期/.test(a.name) - /^過期/.test(b.name)) || (b.f.indexOf(q) === 0) - (a.f.indexOf(q) === 0) || b.lv - a.lv || a.id - b.id;
    });
    if (!l.length) return '<p>' + (want ? NAME[want] : '') + '沒有名稱含「' + esc($('q').value.trim()) + '」的</p>';
    return '<ul style="list-style:none">' + l.slice(0, 40).map(function (x) {
      return '<li><button type="button" class="hit" data-slot="' + x.slot + '" data-id="' + x.id + '">' + img(x.icon) + '<span>' + esc(x.name) + '<small>' + [NAME[x.slot], x.lv ? 'Lv' + x.lv : '', x.dye ? '可染 ' + x.dye + ' 色' : '', x.limit].filter(Boolean).join('・') + '</small></span></button></li>';
    }).join('') + '</ul>' + (l.length > 40 ? '<p>還有 ' + (l.length - 40) + ' 件，名稱打完整一點</p>' : '');
  }
  function itemsHtml() {
    return picked().map(function (p) {
      var x = p.x, dy = ''; for (var i = 1; i <= x.dye; i++) { var d = DYE[S.items[p.slot][i]]; dy += '<label><i style="background:' + (d ? d.color : 'transparent') + '" aria-hidden="true"></i><select class="in" data-dye="' + p.slot + '.' + i + '" aria-label="' + esc(x.name) + '的染色' + (x.dye > 1 ? i : '') + '">' + dyeOpt + '</select></label>'; }
      return '<li class="it">' + img(x.icon) + '<span class="nm"><small>' + NAME[p.slot] + '</small>' + esc(x.name) + '</span><button type="button" class="x" data-del="' + p.slot + '" aria-label="拿掉' + esc(x.name) + '" title="拿掉">✕</button>' + (dy ? '<div class="dy">' + dy + '</div>' : '') + '</li>';
    }).join('');
  }
  function render() {
    var f = document.activeElement, k = f && f.dataset && f.dataset.dye;
    $('guest').hidden = !guest;
    var h = hitsHtml(); $('hits').innerHTML = h; $('hits').hidden = !h;
    $('its').innerHTML = itemsHtml();
    document.querySelectorAll('[data-dye]').forEach(function (e) { var p = e.dataset.dye.split('.'); e.value = String(S.items[p[0]][p[1]] || 0); });
    $('slots').innerHTML = SLOTS.filter(function (s) { return !S.items[s[0]] && !(s[0] === 'ring2' && !S.items.ring); }).map(function (s) { return '<button type="button" data-want="' + s[0] + '" aria-pressed="' + (want === s[0]) + '">＋ ' + s[1] + '</button>'; }).join('');
    if (f !== $('title')) $('title').value = S.title; if (f !== $('by')) $('by').value = S.by;
    ['lay', 'tone'].forEach(function (n) { $(n).querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.v === S[n]); }); });
    var none = !picked().length;
    $('png').disabled = $('copy').disabled = $('share').disabled = !photo; $('txt').disabled = $('link').disabled = none;
    $('png').title = photo ? '' : '先放一張截圖';
    $('zoomBox').hidden = !photo; $('cv').classList.toggle('has', !!photo); $('choose').textContent = photo ? '換一張圖片' : '選一張圖片';
    $('cv').setAttribute('aria-label', photo ? '穿搭卡預覽，可以用方向鍵移動截圖' : '穿搭卡預覽，還沒有截圖');
    if (k) { var e = document.querySelector('[data-dye="' + k + '"]'); if (e) e.focus({ preventScroll: true }); }
    draw();
  }
  function done() { save(); render(); }

  // ── 畫圖 ───────────────────────────────────────────
  function palette() {
    var h = hue == null ? 38 : hue, sat = hue == null ? 6 : 24;
    return S.tone === 'dark' ? { bg: 'hsl(' + h + ',' + sat + '%,10%)', a0: 'hsla(' + h + ',' + sat + '%,10%,0)', a1: 'hsla(' + h + ',' + sat + '%,10%,0.93)', text: '#f3f1ec', dim: 'rgba(243,241,236,0.66)', acc: 'hsl(' + h + ',58%,74%)', line: 'rgba(255,255,255,0.16)' }
      : { bg: 'hsl(' + h + ',' + (sat + 8) + '%,96%)', a0: 'hsla(' + h + ',' + (sat + 8) + '%,96%,0)', a1: 'hsla(' + h + ',' + (sat + 8) + '%,96%,0.94)', text: '#1f1d1a', dim: 'rgba(31,29,26,0.66)', acc: 'hsl(' + h + ',62%,31%)', line: 'rgba(0,0,0,0.16)' };
  }
  function draw() { if (!raf) raf = requestAnimationFrame(function () { raf = 0; paint(); }); }
  function paint() {
    var cv = $('cv'), W = SIZE[S.lay][0], H = SIZE[S.lay][1], g = cv.getContext('2d'), C = palette(), l = picked(), pad = 48;
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    g.textBaseline = 'alphabetic'; g.fillStyle = C.bg; g.fillRect(0, 0, W, H);
    var side = S.lay === 'side', cols = side || l.length < 4 ? 1 : 2, rows = Math.ceil(l.length / cols), foot = 46;
    var head = (S.title ? 58 : 0) + (S.by ? 34 : 0), rh = side ? Math.min(82, (H - pad * 2 - foot - head) / Math.max(rows, 1)) : l.length > 12 ? 70 : 78;
    var x0 = side ? 1000 : pad, w = side ? W - x0 - pad : W - pad * 2, listH = rows * rh, y0 = side ? Math.max(pad, (H - foot - head - listH) / 2) : H - foot - listH - head - 26;
    frame = side ? [0, 0, 950, H] : S.lay === 'top' ? [0, 0, W, y0 - 30] : [0, 0, W, H];
    // 截圖
    if (photo) {
      var r = fitRect(); g.save(); g.beginPath(); g.rect(frame[0], frame[1], frame[2], frame[3]); g.clip(); g.drawImage(photo, r[0], r[1], r[2], r[3]); g.restore();
    } else {
      var fh = S.lay === 'over' ? y0 - 30 : frame[3];
      g.fillStyle = C.line; g.fillRect(frame[0], frame[1], frame[2], fh); g.textAlign = 'center';
      g.fillStyle = C.text; g.font = '600 40px ' + K.FONT; g.fillText('點這裡放一張截圖', frame[0] + frame[2] / 2, fh / 2); g.textAlign = 'left';
    }
    if (S.lay === 'over') {
      var t = Math.max(0, y0 - 190), gr = g.createLinearGradient(0, t, 0, y0 + 10); gr.addColorStop(0, C.a0); gr.addColorStop(1, C.a1);
      g.fillStyle = gr; g.fillRect(0, t, W, y0 + 10 - t); g.fillStyle = C.a1; g.fillRect(0, y0 + 10, W, H - y0 - 10);
    }
    // 標題與署名
    var y = y0;
    if (S.title) { g.fillStyle = C.acc; g.font = '700 44px ' + K.FONT; g.fillText(K.fit(g, S.title, w), x0, y + 38); y += 58; }
    if (S.by) { g.fillStyle = C.dim; g.font = '500 24px ' + K.FONT; g.fillText(K.fit(g, S.by, w), x0, y + 22); y += 34; }
    y += side ? 0 : 6;
    // 裝備
    var ic = Math.min(58, rh - 14), cw = (w - (cols - 1) * 30) / cols;
    l.forEach(function (p, i) {
      var cx = x0 + (i % cols) * (cw + 30), cy = y + Math.floor(i / cols) * rh, tx = cx + ic + 16, tw = cw - ic - 16, im = icon(p.x.icon);
      if (im) { g.save(); K.box(g, cx, cy + (rh - ic) / 2, ic, ic, 9); g.clip(); g.drawImage(im, cx, cy + (rh - ic) / 2, ic, ic); g.restore(); }
      else { K.box(g, cx, cy + (rh - ic) / 2, ic, ic, 9); g.fillStyle = C.line; g.fill(); }
      var two = p.dyes.length > 0, mid = cy + rh / 2; g.fillStyle = C.text;
      g.font = '600 26px ' + K.FONT; var size = Math.max(19, Math.min(26, Math.floor(26 * tw / g.measureText(p.x.name).width))); g.font = '600 ' + size + 'px ' + K.FONT;
      g.fillText(K.fit(g, p.x.name, tw), tx, two ? mid - 4 : mid + 9);
      if (two) {
        var dx = tx; g.font = '500 20px ' + K.FONT;
        p.dyes.forEach(function (d) {
          g.beginPath(); g.arc(dx + 9, mid + 18, 9, 0, 7); g.fillStyle = d.color; g.fill(); g.strokeStyle = C.dim; g.lineWidth = 1.5; g.stroke();
          g.fillStyle = C.dim; g.fillText(d.short, dx + 25, mid + 25); dx += 25 + g.measureText(d.short).width + 18;
        });
      }
    });
    if (!l.length) { g.fillStyle = C.dim; g.font = '500 26px ' + K.FONT; if (side) g.fillText('選了裝備會列在這裡', x0, y + 30); else { g.textAlign = 'center'; g.fillText('選了裝備會列在這裡', W / 2, H - foot - 14); g.textAlign = 'left'; } }
    // 頁尾
    g.font = '400 17px ' + K.FONT; g.fillStyle = C.dim; g.fillText('FINAL FANTASY XIV © SQUARE ENIX', x0, H - 20);
    g.textAlign = 'right'; g.fillText('水神的工具箱', x0 + w, H - 20); g.textAlign = 'left';
  }
  function icon(n) {
    if (icons[n] === undefined) { icons[n] = null; K.icon(n, true).then(function (im) { return im || K.icon(n); }).then(function (im) { if (im) { icons[n] = im; draw(); } else delete icons[n]; }); }
    return icons[n];
  }

  // ── 截圖 ───────────────────────────────────────────
  /** 截圖放進框裡的位置：填滿，view.x／y 是「截圖的哪一點對到框的正中間」 */
  function fitRect() {
    var s = Math.max(frame[2] / photo.width, frame[3] / photo.height) * view.z, w = photo.width * s, h = photo.height * s;
    var hx = frame[2] / 2 / w, hy = frame[3] / 2 / h; view.x = Math.min(1 - hx, Math.max(hx, view.x)); view.y = Math.min(1 - hy, Math.max(hy, view.y));
    return [frame[0] + frame[2] / 2 - view.x * w, frame[1] + frame[3] / 2 - view.y * h, w, h];
  }
  function tint(im) {
    var c = document.createElement('canvas'); c.width = c.height = 32; var g = c.getContext('2d', { willReadFrequently: true }), x = 0, y = 0, t = 0, d;
    try { g.drawImage(im, 0, 0, 32, 32); d = g.getImageData(0, 0, 32, 32).data; } catch (e) { return null; }
    for (var i = 0; i < d.length; i += 4) {
      var r = d[i] / 255, gg = d[i + 1] / 255, b = d[i + 2] / 255, mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), k = mx - mn; if (k < 0.06) continue;
      var h = (mx === r ? (gg - b) / k + 6 : mx === gg ? (b - r) / k + 2 : (r - gg) / k + 4) * Math.PI / 3; x += Math.cos(h) * k; y += Math.sin(h) * k; t += k;
    }
    return t < 12 ? null : Math.round((Math.atan2(y, x) * 180 / Math.PI + 360) % 360);      // 幾乎沒有顏色的截圖就用中性底色
  }
  function use(file) {
    if (!file || !/^image\//.test(file.type)) { toast('這不是圖片檔', 'err'); return; }
    var u = URL.createObjectURL(file), im = new Image();
    im.onload = function () { URL.revokeObjectURL(u); photo = im; view = { x: 0.5, y: START, z: 1 }; $('zoom').value = 1; hue = tint(im); render(); };
    im.onerror = function () { URL.revokeObjectURL(u); toast('這張圖片打不開，換 JPG 或 PNG 試試', 'err'); };
    im.src = u;
  }
  $('choose').addEventListener('click', function () { $('file').click(); });
  $('file').addEventListener('change', function () { if ($('file').files[0]) use($('file').files[0]); $('file').value = ''; });
  document.addEventListener('paste', function (e) {
    var f = Array.prototype.filter.call(e.clipboardData && e.clipboardData.files || [], function (x) { return /^image\//.test(x.type); })[0];
    if (f) { e.preventDefault(); use(f); }
  });
  var st = $('stage');
  document.addEventListener('dragover', function (e) { if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types, 'Files') >= 0) { e.preventDefault(); st.classList.add('over'); } });
  document.addEventListener('dragleave', function (e) { if (!e.relatedTarget) st.classList.remove('over'); });
  document.addEventListener('drop', function (e) { st.classList.remove('over'); if (e.dataTransfer && e.dataTransfer.files[0]) { e.preventDefault(); use(e.dataTransfer.files[0]); } });

  var cv = $('cv'), ptr = {}, grab = null;
  function scale() { return cv.width / cv.getBoundingClientRect().width; }
  function pan(dx, dy) { var r = fitRect(); view.x -= dx / r[2]; view.y -= dy / r[3]; draw(); }
  function zoomTo(z) { view.z = Math.min(4, Math.max(1, z)); $('zoom').value = view.z; draw(); }
  cv.addEventListener('click', function () { if (!photo) $('file').click(); });
  cv.addEventListener('pointerdown', function (e) { if (!photo) return; ptr[e.pointerId] = [e.clientX, e.clientY]; try { cv.setPointerCapture(e.pointerId); } catch (x) { /* 沒抓到也能拖 */ } grab = null; });
  cv.addEventListener('pointermove', function (e) {
    var o = ptr[e.pointerId]; if (!photo || !o) return;
    var ids = Object.keys(ptr);
    if (ids.length === 1) pan((e.clientX - o[0]) * scale(), (e.clientY - o[1]) * scale());
    ptr[e.pointerId] = [e.clientX, e.clientY];
    if (ids.length === 2) { var a = ptr[ids[0]], b = ptr[ids[1]], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (grab) zoomTo(grab[1] * d / grab[0]); else grab = [d, view.z]; }
  });
  ['pointerup', 'pointercancel'].forEach(function (n) { cv.addEventListener(n, function (e) { delete ptr[e.pointerId]; grab = null; }); });
  cv.addEventListener('wheel', function (e) { if (!photo || !e.ctrlKey && document.activeElement !== cv) return; e.preventDefault(); zoomTo(view.z * (e.deltaY < 0 ? 1.08 : 1 / 1.08)); }, { passive: false });
  cv.addEventListener('keydown', function (e) {
    if (!photo) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('file').click(); } return; }
    var d = { ArrowLeft: [30, 0], ArrowRight: [-30, 0], ArrowUp: [0, 30], ArrowDown: [0, -30] }[e.key];
    if (d) { e.preventDefault(); pan(d[0], d[1]); } else if (e.key === '+' || e.key === '=') zoomTo(view.z * 1.1); else if (e.key === '-') zoomTo(view.z / 1.1);
  });
  $('zoom').addEventListener('input', function () { zoomTo(+$('zoom').value); });

  // ── 選裝備 ─────────────────────────────────────────
  $('q').addEventListener('input', function () { var h = hitsHtml(); $('hits').innerHTML = h; $('hits').hidden = !h; });
  $('q').addEventListener('keydown', function (e) { if (e.key === 'Escape') { $('q').value = ''; want = ''; render(); } if (e.key === 'Enter') { var b = $('hits').querySelector('.hit'); if (b) b.click(); } });
  $('hits').addEventListener('click', function (e) { var b = e.target.closest('.hit'); if (!b) return; var x = get(b.dataset.slot, +b.dataset.id); wear(x); $('q').focus({ preventScroll: true }); });
  $('slots').addEventListener('click', function (e) { var b = e.target.closest('[data-want]'); if (!b) return; want = want === b.dataset.want ? '' : b.dataset.want; $('q').value = ''; render(); if (want) $('q').focus(); });
  $('its').addEventListener('click', function (e) {
    var b = e.target.closest('[data-del]'); if (!b) return;
    delete S.items[b.dataset.del]; if (b.dataset.del === 'ring' && S.items.ring2) { S.items.ring = S.items.ring2; delete S.items.ring2; } done();
  });
  $('its').addEventListener('change', function (e) { var p = e.target.dataset.dye; if (!p) return; p = p.split('.'); S.items[p[0]][p[1]] = +e.target.value; done(); });
  $('title').addEventListener('input', function () { S.title = $('title').value.trim(); save(); draw(); });
  $('by').addEventListener('input', function () { S.by = $('by').value.trim(); save(); draw(); });
  ['lay', 'tone'].forEach(function (n) { $(n).addEventListener('click', function (e) { var b = e.target.closest('[data-v]'); if (b) { S[n] = b.dataset.v; done(); } }); });

  // ── 帶走 ───────────────────────────────────────────
  /** 存之前先等圖示都到齊；拿不到的留一格底色，講出來 */
  function ready() {
    return Promise.all(picked().map(function (p) { return K.icon(p.x.icon, true).then(function (im) { return im || K.icon(p.x.icon); }).then(function (im) { if (im) icons[p.x.icon] = im; return !!im; }); })).then(function (a) { paint(); return a.filter(function (x) { return !x; }).length; });
  }
  function fileName() { return '穿搭-' + (S.title || new Date().toLocaleDateString('sv')); }
  function lost(n) { return n ? '，有 ' + n + ' 個圖示沒載到，再試一次通常就有' : ''; }
  $('png').addEventListener('click', function () { ready().then(function (n) { return K.save(cv, fileName()).then(function (ok) { toast(ok ? '圖片存好了' + lost(n) : '圖片做不出來，重新整理再試一次', ok ? 'ok' : 'err'); }); }); });
  $('copy').addEventListener('click', function () { K.copy(cv).then(function (ok) { toast(ok ? '圖片複製好了，可以直接貼上' : '這個瀏覽器不能複製圖片，請用「存成圖片」', ok ? 'ok' : 'err'); }); });
  if (K.canShare()) { $('share').hidden = false; $('share').addEventListener('click', function () { K.share(cv, fileName()).then(function (ok) { if (!ok) toast('分享不出去，請用「存成圖片」', 'err'); }); }); }
  $('txt').addEventListener('click', function () {
    var t = (S.title ? [S.title] : []).concat(picked().map(function (p) { return NAME[p.slot] + '：' + p.x.name + (p.dyes.length ? '（' + p.dyes.map(function (d) { return d.short; }).join('／') + '）' : ''); })).join('\n');
    SGT_copy(t).then(function (ok) { toast(ok ? '複製好了' : '複製不到，瀏覽器擋掉了', ok ? 'ok' : 'err'); });
  });
  $('link').addEventListener('click', function () { SGT_copy(location.origin + location.pathname + '#o=' + code()).then(function (ok) { toast(ok ? '連結複製好了，裡面只有裝備、染色和標題，沒有截圖' : '複製不到，瀏覽器擋掉了', ok ? 'ok' : 'err'); }); });
  $('keep').addEventListener('click', function () {
    var had = Object.keys(clean(read().items)).length, go = function () { guest = false; save(); if (!bad) toast('存好了', 'ok'); history.replaceState(null, '', location.pathname); render(); };
    if (!had) { go(); return; }
    Toast.confirm('你自己存的 ' + had + ' 件會被換掉，要換嗎？').then(function (ok) { if (ok) go(); });
  });
  $('back').addEventListener('click', function () { history.replaceState(null, '', location.pathname); boot(); });

  // ── 進站 ───────────────────────────────────────────
  function J(n) { return fetch('../../data/' + n + '.json').then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }); }
  paint();
  Promise.all([J('look-alikes'), J('dyes'), J('facewear'), J('ornaments'), window.PatchGate.loadGamePatch('../../data/_meta.json')]).then(function (a) {
    var by = window.LookData.unpack(a[0]).byId;
    Object.keys(by).forEach(function (i) { var x = by[i]; GEAR[i] = x; x.slot = slotOf(x.shape.cat); ALL.push(x); });
    [['glasses', a[2]], ['fashion', a[3]]].forEach(function (t) {
      t[1].data.forEach(function (x) { if (!x.name || !window.PatchGate.released(x.patch, a[4])) return; var o = { id: x.id, name: x.name, icon: +(/(\d{6})(?:_hr1)?\.png/.exec(x.icon || '') || [])[1] || 0, lv: 0, dye: 0, slot: t[0] }; OTHER[t[0]][x.id] = o; ALL.push(o); });
    });
    var shades = []; a[1].data.forEach(function (d) { DYE[d.id] = d; if (shades.indexOf(d.shadeName) < 0) shades.push(d.shadeName); });
    dyeOpt = '<option value="0">沒染</option>' + shades.map(function (s) { return '<optgroup label="' + esc(s) + '">' + a[1].data.filter(function (d) { return d.shadeName === s; }).map(function (d) { return '<option value="' + d.id + '">' + esc(d.short) + '</option>'; }).join('') + '</optgroup>'; }).join('');
    boot();
    window.addEventListener('hashchange', function () { if (/^#[og]=/.test(location.hash)) boot(); });
    window.addEventListener('storage', function (e) { if (guest || (e.key && e.key !== LS)) return; take(read()); render(); });
  }).catch(function (e) { $('hits').hidden = false; $('hits').innerHTML = '<p>裝備資料載入失敗：' + esc(e.message) + '。重新整理再試一次。</p>'; });

  var keys = [{ keys: 's', label: '搜尋裝備', run: function () { $('q').focus(); $('q').select(); } }];
  if (window.SGT_SHORTCUTS) window.SGT_SHORTCUTS.register(keys);
  else (window.SGT_SHORTCUTS_PENDING = window.SGT_SHORTCUTS_PENDING || []).push(keys);
})();
