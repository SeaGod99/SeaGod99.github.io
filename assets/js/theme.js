/* 水神的工具箱 — 全站主題切換（亮 / 暗 / 自動）
 *
 * 用法：每頁 <head> 內加兩行（theme.js 要早於頁面 <style>、且「不要」加 defer，
 * 才能在首次繪製前就設好 data-theme，避免閃一下暗色）：
 *   <link rel="stylesheet" href="REL/assets/css/theme.css">
 *   <script src="REL/assets/js/theme.js"></script>
 * REL 依頁面深度：根 = "."、minions/ = ".."、tools|collections/X/ = "../.."
 *
 * 偏好存於 localStorage('sgt-theme') = auto|light|dark（預設 auto，跟系統）。
 * auto 會即時跟隨系統淺/深色變化。切換鈕於 DOM ready 後注入 body，不需各頁改版面。
 */
/* ── 全站小工具（kit:start … kit:end 之間）─────────────────────
   這支每頁都在 <head> 同步載入，所以放這裡的東西頁面一定拿得到，不必多一行 <script>。
   jsdom 回歸經由 scripts/lib/jsdom.mjs 自動載入這一段，頁面**不需要**寫「拿不到時」的後備。 */
/* kit:start */
/* 搜尋比對用的正規化：轉小寫＋把中點「·・‧•」摺成一種（2026-10-11）。
   台服客戶端的名稱一律用「・」，使用者手打的卻常是「·」或注音的「‧」——不摺的話打「雅·修朵拉」搜不到「雅・修朵拉」。
   **全站只有這一份**：theme.js 在每頁 <head> 同步載入，各頁的搜尋框取 `window.SGT_fold`。
   頁面寫法 `var fold = window.SGT_fold || function (s) { return String(s == null ? '' : s).toLowerCase(); };`
   ——jsdom 回歸多半不載 theme.js，後備只轉小寫，不要在頁面裡再抄一份正規式（知識庫 §4.99-2）。
   收藏頁引擎、命令面板、市場頁各有自己的 foldDots（先於這支存在），規則相同。 */
window.SGT_fold = function (s) { return String(s == null ? '' : s).toLowerCase().replace(/[·・‧•]/g, '・'); };

/* 複製文字（2026-12-26）。回傳 Promise<有沒有成功>；瀏覽器不給寫剪貼簿時先退回 execCommand，
   還是不行就開一個可以自己按 Ctrl+C 的視窗——之前有 10 處複製鈕失敗時什麼反應都沒有，按的人只會以為壞了。
   頁面寫法：`SGT_copy(文字).then(function (ok) { if (!ok) return; 按鈕變成 ✓ })`，不要再各寫一份。 */
window.SGT_copy = function (text) {
  function old() {
    var ta = document.createElement('textarea'), ok = false, back = document.activeElement;
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;opacity:0';
    document.body.appendChild(ta); ta.select();
    try { ok = document.execCommand('copy'); } catch (e) { /* 下面會開視窗 */ }
    ta.remove(); if (back && back.focus) back.focus({ preventScroll: true });
    if (!ok) window.prompt('瀏覽器不讓網頁自動複製，請自己按 Ctrl+C：', text);
    return ok;
  }
  if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(function () { return true; }, old);
  return Promise.resolve(old());
};

/* 放進 HTML 之前的跳脫（2026-12-27 收成一份；之前 74 個檔案各寫一次、24 種寫法）。null／undefined → 空字串。
   頁面寫法：`function esc(s) { return window.SGT_esc(s); }`（保留函式宣告，才能在宣告之前就用）。 */
window.SGT_esc = function (s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
};

/* 遊戲圖示編號 → 網址。沒有圖示（null、-1）回空字串；**0 是合法編號**，不能當成沒有。
   要畫進 canvas 的不能用這個（沒有 CORS），走 canvas-kit.js。 */
window.SGT_icon = function (n) {
  if (n == null || n === '' || n < 0) return '';
  var s = ('000000' + n).slice(-6);
  return 'https://xivapi.com/i/' + s.slice(0, 3) + '000/' + s + '.png';
};

/* 物品名、任務名 → 連結（2026-12-27）。點了原地開小卡：怎麼拿、能做什麼、市價（nav.js 攔，頁面不用載任何東西）。
   沒有 id 就只回名稱。名稱在這裡跳脫，**不要先 esc 再傳進來**；<label>、<button> 裡面不要放連結。 */
window.SGT_item = function (id, name) { return window.SGT_ref('tools/market/?item=', id, name); };
window.SGT_quest = function (id, name) { return window.SGT_ref('tools/quest-finder/?id=', id, name); };
window.SGT_ref = function (path, id, name) {
  var n = window.SGT_esc(name);
  return id ? '<a class="sgt-ref" href="' + (window.__SGT_ROOT__ || '../../') + path + window.SGT_esc(id) + '">' + n + '</a>' : n;
};

/* 把篩選條件寫進網址（不留瀏覽紀錄）。空字串、null、false 的不寫，true 寫成 1；hash 原樣留著。 */
window.SGT_query = function (o) {
  var p = o instanceof URLSearchParams ? o : new URLSearchParams();
  if (p !== o) Object.keys(o).forEach(function (k) { var v = o[k]; if (v != null && v !== '' && v !== false) p.set(k, v === true ? '1' : v); });
  var s = p.toString();
  try { history.replaceState(history.state, '', location.pathname + (s ? '?' + s : '') + location.hash); } catch (e) { /* file:// 或沙盒：網址不更新而已 */ }
};
/* kit:end */

(function () {
  'use strict';
  var KEY = 'sgt-theme';
  var root = document.documentElement;
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;

  function getPref() {
    try { return localStorage.getItem(KEY) || 'auto'; } catch (e) { return 'auto'; }
  }
  function setPref(v) {
    try { localStorage.setItem(KEY, v); } catch (e) { /* 私密視窗等：僅本次有效 */ }
  }
  function resolve(pref) {
    if (pref === 'light' || pref === 'dark') return pref;
    return (mq && mq.matches) ? 'light' : 'dark';
  }
  function apply(pref) {
    var v = resolve(pref);
    root.setAttribute('data-theme', v);
    // Bootstrap 5 的配色開關。只有幻化配裝圖鑑（tools/glamour）用 Bootstrap，
    // 其他頁沒有任何規則讀這個屬性，設了也沒有副作用——放這裡是為了讓
    // 「切主題」對全站一視同仁，不必在該頁另外掛 MutationObserver。
    root.setAttribute('data-bs-theme', v);
  }

  // 1) 盡早套用（在 <head> 同步執行，首次繪製前），避免閃白/閃黑
  apply(getPref());

  // 2) auto 模式下跟隨系統主題變化
  function onSystemChange() { if (getPref() === 'auto') apply('auto'); }
  if (mq) {
    if (mq.addEventListener) mq.addEventListener('change', onSystemChange);
    else if (mq.addListener) mq.addListener(onSystemChange); // 舊版 Safari
  }

  // 3) DOM ready 後注入浮動切換鈕
  var MODES = [
    { v: 'auto',  icon: '🖥', label: '自動（跟隨系統）' },
    { v: 'light', icon: '☀', label: '亮色' },
    { v: 'dark',  icon: '🌙', label: '暗色' }
  ];

  function syncButtons() {
    var pref = getPref();
    var btns = document.querySelectorAll('#theme-toggle button');
    for (var i = 0; i < btns.length; i++) {
      var on = btns[i].getAttribute('data-mode') === pref;
      btns[i].classList.toggle('active', on);
      btns[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  function choose(v) {
    setPref(v);
    apply(v);
    syncButtons();
  }

  function buildToggle() {
    if (document.getElementById('theme-toggle')) return;
    var narrow = window.matchMedia ? window.matchMedia('(max-width: 600px)') : null;
    function fold(open) { wrap.classList.toggle('open', open); }
    var wrap = document.createElement('div');
    wrap.id = 'theme-toggle';
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-label', '主題切換');
    MODES.forEach(function (m) {
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-mode', m.v);
      b.textContent = m.icon;
      b.title = m.label;
      b.setAttribute('aria-label', m.label);
      b.addEventListener('click', function () {
        // 手機上只露出目前那一顆（theme.css），先按開再選——三顆攤開會一直蓋住右下角的內容
        if (narrow && narrow.matches && !wrap.classList.contains('open')) { fold(true); return; }
        choose(m.v);
        fold(false);
      });
      wrap.appendChild(b);
    });
    document.body.appendChild(wrap);
    document.addEventListener('pointerdown', function (e) { if (!wrap.contains(e.target)) fold(false); });
    wrap.addEventListener('keydown', function (e) { if (e.key === 'Escape') fold(false); });
    syncButtons();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', buildToggle);
  } else {
    buildToggle();
  }

  // 4) PWA：注入 manifest／圖示／theme-color，並在 https 下註冊 service worker。
  //    路徑用絕對 "/"（本站為根網域託管的 GitHub Pages 使用者頁）；
  //    file:// 本機開檔時這些 404 無害，SW 也不會註冊。
  (function pwa() {
    try {
      var head = document.head || document.getElementsByTagName('head')[0];
      if (head && !document.querySelector('link[rel="manifest"]')) {
        function addLink(rel, href, type) {
          var l = document.createElement('link');
          l.rel = rel; l.href = href; if (type) l.type = type;
          head.appendChild(l);
        }
        addLink('manifest', '/manifest.json');
        addLink('icon', '/assets/icons/icon.svg', 'image/svg+xml');
        /* ⚠ **iOS 的 apple-touch-icon 不吃 SVG**——原本指向 icon.svg，Safari 會直接忽略，
           「加入主畫面」拿到的是網頁截圖而不是圖示。必須是 PNG（180×180）。 */
        addLink('apple-touch-icon', '/assets/icons/apple-touch-icon.png');
        if (!document.querySelector('meta[name="theme-color"]')) {
          var tc = document.createElement('meta');
          tc.name = 'theme-color'; tc.content = '#0a0c10';
          head.appendChild(tc);
        }
      }
    } catch (e) { /* 忽略：注入失敗不影響頁面 */ }

    if ('serviceWorker' in navigator &&
        (location.protocol === 'https:' || location.hostname === 'localhost')) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('/sw.js').catch(function () { /* 忽略 */ });
      });

      /* 「資料已更新 ↻」。`data/*.json` 是 network-first，但網路太慢（sw.js 的 DATA_WAIT_MS）時
         **這一次的畫面會先用快取裡的舊資料**，而且使用者完全看不出來。
         SW 在背景下載完、內容真的不同時才會 postMessage 過來（平常不會看到這則提示）。
         做成一則常駐提示而不是自動重整：正在填表／正在看清單的人被重整會很惱人。 */
      var notified = false;
      navigator.serviceWorker.addEventListener('message', function (e) {
        var d = e && e.data;
        if (!d || d.type !== 'sgt-data-updated') return;
        if (notified) return;                 // 一次進站只講一次，不要一份檔案喊一次
        notified = true;
        var msg = '資料已更新，這一頁顯示的是上次的版本。';
        if (window.Toast && window.Toast.action) {
          window.Toast.action(msg, {
            label: '↻ 重新整理', key: 'sgt-data-updated',
            onClick: function () { location.reload(); },
          });
        }
        /* Toast 還沒載好就**什麼都不做**。這則提示不是必要資訊——
           退回 alert() 會把整個分頁凍住（ET 時鐘、鬧鐘倒數全停），代價比不提示高。 */
      });
    }
  })();

  // 5) 全站跨工具快速切換器：載入 nav.js。
  //    以本檔 <script src> 推回站根相對路徑（如 "../../"），相容 file:// 與線上。
  (function loadNav() {
    try {
      var selfSrc = '';
      var ss = document.getElementsByTagName('script');
      for (var i = 0; i < ss.length; i++) {
        var s = ss[i].getAttribute('src') || '';
        if (/assets\/js\/theme\.js(\?|$)/.test(s)) { selfSrc = s; break; }
      }
      var root = selfSrc.replace(/assets\/js\/theme\.js.*$/, ''); // "" | "./" | "../" | "../../"
      window.__SGT_ROOT__ = root || './';
      var el = document.createElement('script');
      el.src = (root || '') + 'assets/js/nav.js';
      el.defer = true;
      // 頂列還沒插入前先空出它的高度（tokens.css），nav.js 插好就拿掉；載入失敗也要拿掉，不然頁頂會空一條
      var html = document.documentElement;
      html.setAttribute('data-nav', 'wait');
      el.onerror = function () { html.removeAttribute('data-nav'); };
      // 這一頁的「要先解鎖」提示按過 ✕ 的，不要替它留位置（unlock-banner.js 寫的 path:）
      try { if ((localStorage.getItem('ffxiv_unlock_banner_dismissed') || '').indexOf('path:' + location.pathname.replace(/^.*?(\/(?:tools|collections)\/[^/]*\/).*$/, '$1') + '"') >= 0) html.setAttribute('data-nobanner', ''); } catch (e) { /* 讀不到就照樣留 */ }
      (document.head || document.documentElement).appendChild(el);

      // 6) 共用提示元件 toast.js（取代原生 alert／confirm）。
      //    從這裡載而不是每頁加一行 <script>：用到它的是 collection-tracker.js（12 頁）
      //    與首頁、市場頁，散在各處，漏加一頁就會退回原生對話框而沒人發現。
      //    **呼叫端一律要能在 Toast 還沒載好時退回原生**（見各處的 fallback）。
      var t = document.createElement('script');
      t.src = (root || '') + 'assets/js/toast.js';
      t.defer = true;
      (document.head || document.documentElement).appendChild(t);

      // 7) 多角色設定檔（只有建過第二個設定檔的人才會看到晶片，見該檔說明）
      var pf = document.createElement('script');
      pf.src = (root || '') + 'assets/js/profiles.js';
      pf.defer = true;
      (document.head || document.documentElement).appendChild(pf);

    } catch (e) { /* 忽略：切換器載入失敗不影響頁面 */ }
  })();
})();
