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
   頁面寫法 `function fold(s) { return window.SGT_fold(s); }`，不要在頁面裡再抄一份正規式（知識庫 §4.99-2）。
   打簡體字也要找得到：使用者點進輸入框之後，下面會載 zh-fold.js，讓這支多做一步「簡體字對回繁體」。
   所以**每次要比對時才呼叫**，不要在載入時把它存成別的變數（`var fold = window.SGT_fold` 會拿到舊的那支）。 */
(function () {
  // 官方名偶爾用的異體字（甲胄／甲冑），兩邊一律摺成後面那個。由 scripts/build-zh-fold.mjs 核對，不要手改
  var V = '万萬么麼乱亂会會体體僵殭党黨内內凛凜刹剎医醫却卻参參双雙号號呐吶国國堕墮壮壯声聲奥奧学學宝寶寿壽将將属屬当當怜憐悦悅惨慘愈癒担擔据據数數断斷旧舊来來楼樓横橫残殘没沒温溫潜潛灯燈炉爐点點状狀独獨猪豬猫貓画畫盗盜礼禮称稱税稅筑築胄冑胆膽脚腳脱脫虚虛虫蟲蛮蠻装裝触觸雇僱静靜麦麥黄黃', m = {}, one = '', i;
  for (i = 0; i < V.length; i += 2) { m[V[i]] = V[i + 1]; one += V[i]; }
  var re = new RegExp('[·・‧•' + one + ']', 'g');
  window.SGT_fold = function (s) { return String(s == null ? '' : s).toLowerCase().replace(re, function (c) { return m[c] || '・'; }); };
})();

/* 搜尋比對：兩個參數都要先過 SGT_fold。中間有空白就拆成幾個詞，每個詞都要有——打「女王 長劍」找得到「女王騎士長劍」。
   各頁的搜尋都用這支，不要自己寫 indexOf／includes（那樣中間打一個空白就 0 筆）。沒打字算符合。 */
window.SGT_match = function (hay, q) {
  if (!q || hay.indexOf(q) >= 0) return true;
  var w = q.split(/\s+/), i;
  if (w.length < 2) return false;
  for (i = 0; i < w.length; i++) if (hay.indexOf(w[i]) < 0) return false;
  return true;
};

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
/* 重新整理、從別頁回來，選過的條件還在：SGT_keep({ 網址參數: 元素 id })（2026-12-30）。
   選單的選項長好、事件也接好之後呼叫一次；之後換選項或打字就記進網址，其他參數不動，等於一開始的值就不寫。 */
window.SGT_keep = function (map) {
  var p = new URLSearchParams(location.search);
  Object.keys(map).forEach(function (k) {
    var el = document.getElementById(map[k]);
    if (!el) return;
    var first = el.value, v = p.get(k), save = function () {
      var q = new URLSearchParams(location.search);
      if (el.value === first) q.delete(k); else q.set(k, el.value);
      window.SGT_query(q);
    };
    if (v != null && v !== first) {
      el.value = v;
      if (el.value !== v) el.value = first;          // 這個選項已經不在了
      else ['input', 'change'].forEach(function (t) { el.dispatchEvent(new Event(t, { bubbles: true })); });
    }
    el.addEventListener('input', save); el.addEventListener('change', save);
  });
};
/* kit:end */

/* ── 載入失敗（2026-12-30）──────────────────────────────────────
   之前各頁自己處理：約 20 頁把「Unexpected token '<'…」這種程式錯誤印給使用者看，有幾頁整頁空白、什麼都不講。
   統一在這裡：站上的資料檔載不到先自己再試一次，還是不行就跳一則「重新載入」，丟給頁面的錯誤也換成看得懂的字。
   404 不算（分片查不到＝沒有這筆，各頁自己處理）；別的網站（查價）不管。 */
(function () {
  var raw = window.fetch, told = false;
  function tell() {
    if (told) return; told = true;
    function go() { if (window.Toast && window.Toast.action) window.Toast.action('有資料沒載到，畫面可能不完整。', { label: '↻ 重新載入', key: 'sgt-load-fail', onClick: function () { location.reload(); } }); }
    if (window.Toast) go(); else if (document.readyState !== 'complete') window.addEventListener('load', go); else setTimeout(go, 1500);
  }
  if (raw) window.fetch = function (u, o) {
    var url = typeof u === 'string' ? u : String((u && (u.url || u.href)) || '');
    if (!/(^|\/)data\/[^?#]*\.json([?#]|$)/.test(url)) return raw.apply(window, arguments);
    function once() { return raw.call(window, u, o).then(function (r) { if (r.status >= 500) throw new Error('HTTP ' + r.status); return r; }); }
    function mine(e) { return e && e.name === 'AbortError'; }          // 頁面自己取消的，不是失敗
    return once().catch(function (e) {
      if (mine(e)) throw e;
      return new Promise(function (r) { setTimeout(r, 800); }).then(once);
    }).catch(function (e) {
      if (mine(e)) throw e;
      tell();
      throw new Error('網路不穩，或網站正在更新');
    });
  };
  window.addEventListener('error', function (e) {
    var t = e.target;
    if (!t || !t.tagName) return;
    if (t.tagName === 'SCRIPT' && t.src && t.src.indexOf(location.origin) === 0) return tell();   // 用 <script> 載資料的頁（幻化圖鑑）
    /* 遊戲圖示：舊的圖庫（xivapi.com/i）已經停止更新，哪天關掉全站圖示會一起變成破圖。
       載不到就換新的那個網址再試一次；還是沒有就藏起來，不留破圖的框。 */
    if (t.tagName !== 'IMG') return;
    var m = /^https:\/\/xivapi\.com\/i\/(\d+\/\d+(?:_hr1)?)\.png/.exec(t.src);
    if (m) { e.stopImmediatePropagation(); t.src = 'https://v2.xivapi.com/api/asset?path=ui/icon/' + m[1] + '.tex&format=webp'; }
    else if (/^https:\/\/v2\.xivapi\.com\/api\/asset\?path=ui\/icon/.test(t.src)) t.style.visibility = 'hidden';
    /* 地圖底圖：站上那張載不到（或舊手機不認得 AVIF）就用遊戲資料站的原圖 */
    m = /\/assets\/maps\/(\w+)_(\d+)\.avif$/.exec(t.src);
    if (m) { e.stopImmediatePropagation(); t.src = 'https://v2.xivapi.com/api/asset/map/' + m[1] + '/' + m[2]; }
  }, true);
})();

/* 用 role="button" 做的可點文字（排序表頭、點了複製的名稱）：Enter、空白鍵也要能按 */
window.addEventListener('keydown', function (e) {      // 掛在 window：頁面自己有處理（而且 preventDefault）的先走，這裡就不重複按
  var t = e.target;
  if ((e.key === 'Enter' || e.key === ' ') && t.getAttribute && t.getAttribute('role') === 'button' && t.tagName !== 'BUTTON' && !e.defaultPrevented) { e.preventDefault(); t.click(); }
});

/* ── 輸入框（2026-12-30）────────────────────────────────────────
   ① iPhone 點進字小於 16px 的輸入框會自動把整頁放大，而且不會自己縮回來（全站 68 頁有這種輸入框）。
      加 maximum-scale=1 就不會；iOS 的雙指放大不受它影響。其他裝置會照字面擋掉雙指放大，所以只在 iOS 加。
   ② 點進輸入框才載簡體對照表，沒搜尋的人不必下載。 */
(function () {
  var ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios) {
    var vp = document.querySelector('meta[name="viewport"]');
    if (vp && vp.content.indexOf('maximum-scale') < 0) vp.content += ', maximum-scale=1';
  }
  document.addEventListener('focusin', function load(e) {
    var t = e.target;
    if (!t || !/^(INPUT|TEXTAREA)$/.test(t.tagName) || /^(checkbox|radio|range|number|file|date|time|datetime-local|color|button)$/.test(t.type)) return;
    document.removeEventListener('focusin', load);
    var s = document.createElement('script'), before = window.SGT_fold;
    s.src = (window.__SGT_ROOT__ || '') + 'assets/js/zh-fold.js';
    s.onload = function () {                     // 載好之前就打了簡體字：再比對一次
      var a = document.activeElement, v = a && a.tagName === 'INPUT' && a.value;
      if (v && window.SGT_fold(v) !== before(v)) a.dispatchEvent(new Event('input', { bubbles: true }));
    };
    document.head.appendChild(s);
  });
})();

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
