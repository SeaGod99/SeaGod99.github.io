/* canvas-kit.js — 把畫面做成圖片（穿搭卡、快速鍵規劃共用，2026-12-26）
 *
 * window.CanvasKit：
 *   icon(編號, 大圖?)   → Promise<Image|null>；遊戲圖示，拿不到回 null，不會讓整張圖失敗
 *   color(token, 後備)  → tokens.css 現在的色值（跟著亮暗色）
 *   fit(ctx, 字, 寬)    → 放不下就截短加「…」
 *   save(canvas, 檔名) / copy(canvas) / share(canvas, 檔名)  → Promise<是否成功>
 *
 * ⚠ 圖示一定要走 v2.xivapi.com/api/asset：站上其他地方用的 xivapi.com/i/ 沒有 CORS 標頭，畫進 canvas 之後就存不出來。
 */
(function () {
  'use strict';
  var FONT = getComputedStyle(document.documentElement).getPropertyValue('--font-sans').trim() || 'sans-serif';
  var cache = {};

  function iconUrl(n, hr) {
    var s = ('000000' + n).slice(-6);
    return 'https://v2.xivapi.com/api/asset?path=ui/icon/' + s.slice(0, 3) + '000/' + s + (hr ? '_hr1' : '') + '.tex&format=png';
  }
  function load(url) {
    return new Promise(function (ok) {
      var im = new Image(); im.crossOrigin = 'anonymous';
      im.onload = function () { ok(im); }; im.onerror = function () { ok(null); };
      im.src = url;
    });
  }
  function icon(n, hr) {
    if (!n) return Promise.resolve(null);
    var k = n + (hr ? 'h' : '');
    return cache[k] || (cache[k] = load(iconUrl(n, hr)).then(function (im) { if (!im) delete cache[k]; return im; }));   // 失敗的下次再試
  }
  function color(name, fallback) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback; }
  function fit(ctx, text, w) {
    if (ctx.measureText(text).width <= w) return text;
    while (text && ctx.measureText(text + '…').width > w) text = text.slice(0, -1);
    return text + '…';
  }
  function box(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  function blob(cv) { return new Promise(function (ok, bad) { try { cv.toBlob(function (b) { if (b) ok(b); else bad(new Error('做不出圖片')); }, 'image/png'); } catch (e) { bad(e); } }); }
  function save(cv, name) {
    return blob(cv).then(function (b) {
      var u = URL.createObjectURL(b), a = document.createElement('a');
      a.href = u; a.download = name.replace(/[\\/:*?"<>|]/g, '') + '.png';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(u); }, 4000);
      return true;
    }).catch(function () { return false; });
  }
  /** Safari 要在點擊當下就建 ClipboardItem，所以把 Promise 交給它，不先等圖做好 */
  function copy(cv) {
    if (!navigator.clipboard || !navigator.clipboard.write || !window.ClipboardItem) return Promise.resolve(false);
    try { return navigator.clipboard.write([new ClipboardItem({ 'image/png': blob(cv) })]).then(function () { return true; }, function () { return false; }); } catch (e) { return Promise.resolve(false); }
  }
  /** 手機的分享選單。使用者自己取消也算成功（不用再跳錯誤） */
  function canShare() { try { return !!(navigator.canShare && navigator.canShare({ files: [new File([''], 'a.png', { type: 'image/png' })] })); } catch (e) { return false; } }
  function share(cv, name) {
    return blob(cv).then(function (b) { return navigator.share({ files: [new File([b], name + '.png', { type: 'image/png' })] }); }).then(function () { return true; }, function (e) { return !!e && e.name === 'AbortError'; });
  }

  window.CanvasKit = { FONT: FONT, icon: icon, iconUrl: iconUrl, color: color, fit: fit, box: box, save: save, copy: copy, canShare: canShare, share: share };
})();
