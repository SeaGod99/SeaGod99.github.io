/* collection-owned.js — 讀各收藏圖鑑的進度（只讀不寫）
 *
 * 用途：別頁要標「這件收藏品你有沒有」時，讀收藏頁自己存在 localStorage 的進度。
 *   CollectionOwned.read(sk)          → Set<string>（那本圖鑑已勾的鍵；每次都重讀）
 *   var snap = CollectionOwned.snapshot();
 *   snap.has(sk, k)                   → boolean（同一個 snapshot 內每本圖鑑只 parse 一次）
 *   snap.set(sk)                      → Set<string>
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

  function snapshot() {
    var cache = {};
    var api = {
      set: function (sk) { return cache[sk] || (cache[sk] = read(sk)); },
      has: function (sk, k) { return api.set(sk).has(String(k)); }
    };
    return api;
  }

  window.CollectionOwned = { read: read, snapshot: snapshot };
})();
