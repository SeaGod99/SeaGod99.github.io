// photo-viewer.js — 照片牆的大圖：左右翻、手機滑動、上一頁關閉（武器圖鑑、房屋實景圖鑑）
//
// 用法：var V = PhotoViewer({ get, around, img, title, html, after, none, unit, change, closed })
//   get(id)      目前這張的資料（查不到回 undefined）
//   around(x)    { list, i }：照哪一串翻、現在是第幾個（i＝-1：這張不在裡面，不能翻）
//   img(x)       照片網址；沒有照片回 ''（畫面寫 none 那句）
//   html(x)      右邊的內容；after(x, stillHere)：畫好之後要補的東西，stillHere() 說還是不是同一張
//   change(id, push)  開了哪一張（0＝關掉）→ 頁面記住並寫網址；push 有值就先多一筆瀏覽紀錄
//   closed(x)    關掉之後（把焦點放回那一張）
// 頁面從網址或 popstate 決定要開關時叫 V.sync(id)；使用者點照片叫 V.open(id, true)。
// 右邊內容裡帶 data-to="<id>" 的鈕會換到那一張。樣式在 assets/css/photo-wall.css。
(function () {
  'use strict';
  window.PhotoViewer = function (o) {
    var id = 0, d = document.createElement('dialog');
    d.id = 'vw'; d.setAttribute('aria-labelledby', 'vT');
    d.innerHTML = '<div class="vw"><div class="wp" id="vP"><img id="vImg" alt="" width="600" height="600" decoding="async">' +
      '<button type="button" class="nv" id="vL" aria-label="上一' + o.unit + '">‹</button><button type="button" class="nv" id="vR" aria-label="下一' + o.unit + '">›</button><span id="vN"></span></div>' +
      '<div id="vI"><div class="vh"><h2 id="vT"></h2><button type="button" class="x" id="vX" aria-label="關閉">✕</button></div><div id="vB"></div></div></div>';
    document.body.appendChild(d);
    function $(i) { return d.querySelector('#' + i); }

    function draw() {
      var x = o.get(id), a = o.around(x), at = id, src = o.img(x);
      $('vImg').hidden = !src; $('vImg').src = src; $('vImg').alt = src ? o.title(x) + '的照片' : '';
      $('vT').textContent = o.title(x); $('vN').textContent = a.i < 0 ? o.none : (a.i + 1) + ' / ' + a.list.length;
      $('vL').setAttribute('aria-disabled', !a.list[a.i - 1]); $('vR').setAttribute('aria-disabled', !a.list[a.i + 1]);
      $('vB').innerHTML = o.html(x); $('vI').scrollTop = 0; d.firstElementChild.scrollTop = 0;
      [-1, 1].forEach(function (s) { var y = a.i >= 0 && a.list[a.i + s]; if (y) new Image().src = o.img(y); });     // 先載隔壁兩張，翻的時候不用等
      if (o.after) o.after(x, function () { return id === at; });
    }
    function open(i, push) { id = i; draw(); if (!d.open) d.showModal(); o.change(i, push ? { pv: 1 } : null); }
    function go(s) { var a = o.around(o.get(id)), y = a.i >= 0 && a.list[a.i + s]; if (y) open(y.id); }

    $('vL').addEventListener('click', function () { go(-1); });
    $('vR').addEventListener('click', function () { go(1); });
    $('vX').addEventListener('click', function () { d.close(); });
    d.addEventListener('click', function (e) { if (e.target === d) { d.close(); return; } var b = e.target.closest('[data-to]'); if (b) { open(+b.dataset.to); $('vX').focus(); } });
    d.addEventListener('keydown', function (e) { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); go(e.key === 'ArrowLeft' ? -1 : 1); } });
    d.addEventListener('close', function () {
      var x = id && o.get(id); if (!x) return;              // 按上一頁關掉的，sync() 已經處理過
      id = 0;
      if (history.state && history.state.pv) { o.change(0, null, true); history.back(); } else o.change(0);
      o.closed(x);
    });
    // 手機左右滑
    var x0 = null, y0 = 0;
    $('vP').addEventListener('pointerdown', function (e) { x0 = e.pointerType === 'mouse' ? null : e.clientX; y0 = e.clientY; });
    $('vP').addEventListener('pointerup', function (e) { if (x0 == null) return; var dx = e.clientX - x0; x0 = null; if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(e.clientY - y0) * 1.5) go(dx < 0 ? 1 : -1); });

    return { open: open, body: function () { return $('vB'); }, sync: function (i) { id = i; if (i) { draw(); if (!d.open) d.showModal(); } else if (d.open) d.close(); } };
  };
})();
// 把「怎麼拿」填進 [data-src="<物品 id>"]：每件最多列 3 種，其餘點名稱看小卡
window.PhotoViewer.sources = function (box, ids, still) {
  return window.ItemSources.getMany(ids).then(function (m) {
    if (!still()) return;
    ids.forEach(function (i) {
      var r = m.get(i) || [], el = box.querySelector('[data-src="' + i + '"]');
      if (el) el.innerHTML = r.length ? window.ItemSources.render(r.slice(0, 3)) + (r.length > 3 ? '<span class="tg">還有 ' + (r.length - 3) + ' 種，點名稱看全部</span>' : '') : '<span class="tg">本站資料沒有收怎麼拿</span>';
    });
  });
};
