/* collection-owned.js — 別頁讀（與寫）各收藏圖鑑的進度
 *
 * 用途：別頁要標「這件收藏品你有沒有」時，讀收藏頁自己存在 localStorage 的進度。
 *   CollectionOwned.read(sk)          → Set<string>（那本圖鑑已勾的鍵；每次都重讀）
 *   var snap = CollectionOwned.snapshot();
 *   snap.has(sk, k)                   → boolean（同一個 snapshot 內每本圖鑑只 parse 一次）
 *   snap.set(sk)                      → Set<string>
 *   CollectionOwned.has(set, k)       → boolean（手上已經有 read() 出來的 Set 時用）
 *   CollectionOwned.firstKey(k)       → 連到收藏頁那一格用的鍵（?id=）
 *   CollectionOwned.mark(sk, key, on) → boolean（勾／取消一格並存檔；存不進去回 false）
 *
 * mark() 的兩個前提（2026-12-26，地圖待辦頁開始「在別頁打勾」）：
 *   · key 要用**那一頁 keyOf 的原型別**（釣魚頁是數字 4905，不是 "4905"）。追蹤頁用 Set.has() 比，
 *     型別錯了那頁就認不得，而且這邊讀的時候一律轉字串，看起來一切正常。
 *   · 每次都重讀再寫，只動那一格。追蹤頁那端由 collection-tracker.js 的 reloadOwned() 跟上
 *     （storage／pageshow），否則那頁記憶體裡的舊名單下次存檔會把這裡勾的蓋掉。
 *
 * k 可能是**陣列**（2026-12-14）：一件道具解鎖好幾格（「演技教材・看書」＝看書＋認真看書、
 * 「演技教材・雀躍」＝雀躍 1～5…，只有表情）。has() 遇到陣列＝**任何一格標了就算有**——用了道具
 * 就全部解鎖，使用者只是沒逐格標；兌換清單問的是「還要不要換」。連結一律走 firstKey()，
 * 直接 encodeURIComponent(陣列) 會得到 "id%3A207%2Cid%3A296"，收藏頁找不到那一格而且不報錯。
 *
 * sk（storageKey）與 k（該格的鍵）一律照資料給的用，**不要在頁面裡自己拼**：各收藏頁的 keyOf
 * 格式不同（多數 'id:<id>'、寵物是純數字、臉部配件是 'glasses:<款式 id>'），拼錯不會報錯，
 * 只會安靜地把已有的算成「還缺」。資料的來源是 scripts/lib/collection-owners.mjs。
 *
 * 鍵一律轉字串比：寵物頁存的是數字（[12, 34]），資料給的 k 是 "12"。
 *
 * 2026-12-13 抽出來之前，這段在貨幣頁、金碟頁各一份、市場頁兩份，再加副本圖鑑與 NPC 商店目錄會是 6 份。
 */
(function () {
  'use strict';

  function read(sk) {
    var s = new Set();
    if (!sk) return s;
    try {
      var arr = JSON.parse(localStorage.getItem(sk) || '[]');
      if (Array.isArray(arr)) arr.forEach(function (k) { s.add(String(k)); });
    } catch (e) { /* 壞掉的存檔當成沒有進度，不要讓整頁掛掉 */ }
    return s;
  }

  function hasIn(set, k) {
    if (Array.isArray(k)) return k.some(function (x) { return set.has(String(x)); });
    return set.has(String(k));
  }

  function firstKey(k) { return Array.isArray(k) ? k[0] : k; }

  function mark(sk, key, on) {
    try {
      var arr = JSON.parse(localStorage.getItem(sk) || '[]');
      if (!Array.isArray(arr)) arr = [];
      var rest = arr.filter(function (x) { return String(x) !== String(key); });
      if (on) rest.push(key);
      localStorage.setItem(sk, JSON.stringify(rest));
      return true;
    } catch (e) { return false; }   // 存檔壞掉或容量滿：不要拿空名單蓋過去，讓呼叫端講出來
  }

  function snapshot() {
    var cache = {};
    var api = {
      set: function (sk) { return cache[sk] || (cache[sk] = read(sk)); },
      has: function (sk, k) { return hasIn(api.set(sk), k); }
    };
    return api;
  }

  window.CollectionOwned = { read: read, snapshot: snapshot, has: hasIn, firstKey: firstKey, mark: mark };
})();
