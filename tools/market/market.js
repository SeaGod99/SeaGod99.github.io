/* 水神的工具箱 — 市場查價 / 比價（tools/market/index.html 的頁面邏輯）
 *
 * 原本內嵌在 index.html 裡（近 2900 行），與 600 行 <style> 擠在同一個檔案，
 * 搜尋、跳行、diff 都很痛苦。抽成獨立檔後 index.html 只剩結構與樣式。
 *
 * 依賴（載入順序不可調換，見 index.html 底部）：
 *   assets/js/theme.js        亮/暗色主題
 *   assets/js/patch-gate.js   版本閘門
 *   assets/js/universalis.js  Universalis 用戶端（fillQuote / fetchHistory / TAX_RATE）
 *
 * SW 對同源 .js 走 network-first，改完立刻生效，不必 bump CACHE_VERSION
 * （那支腳本只雜湊 assets/ 下的共用資產）。
 */
(function () {
  'use strict';

  // 提示與確認走共用的 toast.js（由 theme.js 全站載入）。原生 alert 會凍住整個分頁——
  // 這頁背景有查價與倒數在跑，卡住特別有感。Toast 沒載好就退回原生。
  // ⚠ askConfirm 回傳 Promise，改寫呼叫端時整條流程都要進 .then（見 assets/js/toast.js 檔頭）。
  function notify(msg, kind) { if (window.Toast) Toast.show(msg, kind); else window.alert(msg); }
  function askConfirm(msg, danger) {
    if (window.Toast) return Toast.confirm(msg, { danger: !!danger });
    return Promise.resolve(window.confirm(msg));
  }

  var ICON_CDN = 'https://xivapi.com';
  // localStorage key 一律 `ffxiv_` 開頭，否則首頁的「匯出全站進度」掃不到
  // （它只收 ffxiv_* 前綴）。本頁原本用 sgt-market-*，使用者的清單與草稿
  // 因此從來沒被全站備份帶走過；改名並在 loadState 一次性搬移舊 key。
  var LS_LISTS = 'ffxiv_market_lists';
  var LS_SCOPE = 'ffxiv_market_scope';   // 已停用（保留常數，loadState 會拿它推主伺服器）
  var LS_HOME = 'ffxiv_market_home';
  var LS_FOLD = 'ffxiv_market_panelopen';
  var LS_DRAFT = 'ffxiv_market_draft';
  var LS_OPTS = 'ffxiv_market_opts';
  var LS_CVIEW = 'ffxiv_market_craftview';
  var LS_GOT = 'ffxiv_market_got';
  var LS_PVIEW = 'ffxiv_market_planview';
  var LS_HQO = 'ffxiv_market_hqoverride';
  var LS_POVR = 'ffxiv_market_priceoverride';
  var LS_BOUGHT = 'ffxiv_market_bought';
  var LS_RECENT = 'ffxiv_market_recent';
  var LS_MIGRATED = 'ffxiv_market_migrated';
  // 舊 key → 新 key（2026-08-10 改名；保留對照表供一次性搬移，勿刪）
  var LS_LEGACY = {
    'sgt-market-lists': LS_LISTS, 'sgt-market-scope': LS_SCOPE, 'sgt-market-draft': LS_DRAFT,
    'sgt-market-opts': LS_OPTS, 'sgt-market-craftview': LS_CVIEW, 'sgt-market-got': LS_GOT,
    'sgt-market-planview': LS_PVIEW
  };
  var PAGE_SIZE = 60;                // 每頁筆數（結果總數不設上限）
  var MAX_DEPTH = 12;
  var MAX_CRAFT_ITEMS = 100;         // 製作清單至多幾件（2026-12-26 由 10 放寬；實測見知識庫 §4.132）
  // 向 Universalis 要幾筆在架明細。成本要「逐筆吃單」算（見 fillQuote），
  // 8 筆對動輒上百個的材料需求根本不夠——最便宜那幾筆常常各只有 1～3 個。
  var LISTINGS_CAP = 30;
  // 市場板交易稅：**買賣兩邊都被抽，各 5%**。
  //   買方：在成交價之上「額外」付 5% 手續費（購買確認畫面會一併列出）
  //   賣方：成交價「之中」被扣 5% 交易稅（交易完成時從貨款扣除）
  // 所以一買一賣的價差要跨過約 10% 才有利潤——方向或邊數弄錯，
  // 利潤試算會整整偏掉一成。
  //
  // （已知但刻意不做進 UI：雇員登記數少的市場會有 2%／5% 的限時減稅活動，
  //   幅度與期限只在遊戲內該市場的出售列表下方看得到，外部 API 拿不到，
  //   做成介面只會變成一個永遠不準的欄位。）
  var taxBuy = Universalis.TAX_RATE;        // 0.05，買方額外付
  var taxSell = Universalis.TAX_RATE;       // 0.05，賣方被扣
  var STALE_MS = 3 * 86400000;       // 超過 3 天沒人上傳＝資料可能不可信
  var BAIT_RATIO = 1.25;             // 加權均價高於最低價這個倍數＝最低價是誘餌單

  // ---- 狀態 ----
  var items = [];
  var itemById = new Map();
  var recipesByItem = null;          // itemId -> 配方（延後載入）
  var usedInByItem = null;           // ingredientId -> Set<成品 itemId>（反查「向上」用途）
  var recipeJobsByItem = null;       // itemId -> Map<職業名, {job, level, stars}>（同職業取最低等級配方）
  // 開頁時由 PatchGate.loadGamePatch() 讀 _meta.json 蓋掉；這裡只是載入前的後備（版本號只寫在 patch-gate.js 一處）
  var gamePatch = (window.PatchGate && PatchGate.FALLBACK_PATCH) || null;
  // 買與賣的範圍**不是同一個**：採購可以跨伺服器（世界訪問），所以 scope 預設全 DC；
  // 但掛售只能在自己角色所在的伺服器，所以售價與利潤一律以 homeWorld 為準。
  // 兩者混用會讓賺錢排行拿「別的伺服器的最低價」當你的售價，那個價你根本掛不上去。
  // 採購一律全 DC——買東西本來就能跨伺服器，讓使用者選「查價範圍」只是逼他做
  // 一個沒有意義的決定（選單服只會看到比較貴或根本沒貨的結果）。保留這個常數是
  // 因為底下十幾處 fetch 都吃它，寫死成 'dc' 比逐處刪乾淨。
  var scope = 'dc';
  var homeWorld = null;              // world id（數字）；null＝尚未設定，賣價無從算起
  var craft = [];                    // [{itemId, qty}]
  var lists = [];                    // 具名清單
  // itemId -> { listings:[原始在架], upload:該物品最後上傳時間, nq/hq/nqWorld/hqWorld:最低價 }
  // 存整份 listings（不只最低價）是為了讓 quote() 能逐筆吃單算真實採購成本。
  var priceMap = new Map();
  // 已查過的價格快取：scope -> Map<id, 上面那個物件>。勾「我有了」只是改計算前提，
  // 不該把整棵樹的價格重查一遍——命中這裡就完全不碰網路，也不重新 parse。
  var priceStore = new Map();
  var lastUpload = 0;
  var routeNpc = true;               // 自採路線：NPC 有賣的材料就用買的
  var excludeCrystals = true;        // 省略水晶（不列入樹與成本），預設開
  var hqProduct = true;              // 可製作成品以 HQ 市價比較，預設開
  var craftView = 'simple';          // 製作清單的看法：simple 採買與製作／plan 材料明細／tree 樹狀圖／route 自採路線（見 CVIEWS）
  var gotMap = {};                   // 「手上已有」的數量：itemId -> 已有數。**會參與計畫計算**：
                                     // 標記已有的節點整個子樹會從計畫消失（清空清單時一併重設）
  var bought = {};                   // 跨伺服器的採買勾到一半：見 buyLine()
  var recent = [];                   // 最近看過的物品 id，新的在前
  var planIndex = new Map();         // 目前計畫每個物品的合計 {qty, need}，供「✓ 我有了」一次補滿
  var planOpen = new Map();          // 計畫清單展開狀態的個別覆寫：path -> 是否展開（不持久化）
  var planAll = null;                // 全部展開／收合：true／false／null＝各自照預設
  var planView = 'tree';             // 製作計畫檢視：tree 階層／direct 直接材料／all 全部素材／base 基礎素材／mid 中間物
  var craftToken = 0;                // 製作清單渲染競態守門（切換檢視時放棄舊的非同步渲染）
  var hqOverride = {};               // 逐物品的 HQ/NQ 覆寫：itemId -> 'hq'｜'nq'（沒設＝跟隨 hqProduct 全域開關）
  var priceOverride = {};            // 「我實際買到的價」：itemId -> 單價。設了就完全取代市價參與計算
  var worldCompare = null;           // 8 服一站購足比較結果（按鈕觸發後才有；換 scope／清單即失效）
  var worldCompareBusy = false;

  // ---- 工具 ----
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var fmt = function (n) { return Universalis.fmtGil(n); };
  var pctTxt = function (r) { return (Math.round(r * 1000) / 10) + '%'; };
  function iconUrl(it) { return it && it.icon ? ICON_CDN + it.icon : ''; }

  /* 把 items-market.json 的陣列列展開回本頁其餘程式吃的物件形狀。
     列格式：[id, name, categoryIndex, iconNo, marketable(0/1), patch]
     icon 路徑由編號組回——格式固定是 /i/<編號/1000*1000>/<編號>.png，
     build 腳本已對 43748 筆驗證過資料夾都推得回來（不符就會中止不產檔）。 */
  function expandMarketItems(db) {
    var cats = db.categories || [];
    return db.data.map(function (r) {
      var no = r[3];                       // -1 ＝沒有 icon；0 是合法編號，不能當假值判斷
      var icon = no < 0 ? null
        : '/i/' + String(Math.floor(no / 1000) * 1000).padStart(6, '0') + '/' + String(no).padStart(6, '0') + '.png';
      return {
        id: r[0], name: r[1],
        category: cats[r[2]] || null,      // 空字串還原成 null，與 items.json 一致
        icon: icon, marketable: !!r[4], patch: r[5] || null
      };
    });
  }
  function esc(s) { return window.SGT_esc(s); }
  /* 中點摺疊：台服 7.25 把物品名的「·」改成「・」，使用者打字常是「·」或注音的「‧」；比對前換成同一個字 */
  function relTime(ms) {
    if (!ms) return '';
    var d = Date.now() - ms, m = Math.round(d / 60000);
    if (m < 1) return '剛剛';
    if (m < 60) return m + ' 分鐘前';
    var h = Math.round(m / 60); if (h < 24) return h + ' 小時前';
    return Math.round(h / 24) + ' 天前';
  }
  function scopeLabel() { return scope === 'dc' ? '全DC（陸行鳥）' : Universalis.worldName(Number(scope)); }
  function isDcMode() { return scope === 'dc'; }

  // ---- localStorage ----
  // 舊 sgt-market-* → 新 ffxiv_market_*。只搬一次（記在 LS_MIGRATED），
  // 且**不刪舊 key**：使用者可能在別的分頁開著舊版頁面，刪掉會讓那邊當場失去資料。
  function migrateLegacyKeys() {
    try {
      if (localStorage.getItem(LS_MIGRATED)) return;
      Object.keys(LS_LEGACY).forEach(function (old) {
        var v = localStorage.getItem(old);
        if (v != null && localStorage.getItem(LS_LEGACY[old]) == null) localStorage.setItem(LS_LEGACY[old], v);
      });
      localStorage.setItem(LS_MIGRATED, '1');
    } catch (e) {}
  }
  function loadState() {
    migrateLegacyKeys();
    // 舊版的「查價範圍」若存的是單一伺服器，順勢當成他的主伺服器——
    // 會去選單服的人，多半就是在看自己那一服。
    try {
      var h = localStorage.getItem(LS_HOME);
      if (h == null) { var old = localStorage.getItem(LS_SCOPE); if (old && old !== 'dc') h = old; }
      var hn = Number(h);
      if (Number.isFinite(hn) && Universalis.WORLDS[hn]) homeWorld = hn;
    } catch (e) {}
    try { lists = JSON.parse(localStorage.getItem(LS_LISTS) || '[]'); } catch (e) { lists = []; }
    try { craft = JSON.parse(localStorage.getItem(LS_DRAFT) || '[]'); } catch (e) { craft = []; }
    try { var o = JSON.parse(localStorage.getItem(LS_OPTS) || '{}'); if (o && typeof o === 'object') { if (o.excludeCrystals != null) excludeCrystals = !!o.excludeCrystals; if (o.hqProduct != null) hqProduct = !!o.hqProduct; if (o.routeNpc != null) routeNpc = !!o.routeNpc; } } catch (e) {}
    try { var cv = localStorage.getItem(LS_CVIEW); if (isCview(cv)) craftView = cv; } catch (e) {}
    try { gotMap = JSON.parse(localStorage.getItem(LS_GOT) || '{}'); } catch (e) { gotMap = {}; }
    try { var pv = localStorage.getItem(LS_PVIEW); if (pv && ['tree', 'direct', 'all', 'base', 'mid'].indexOf(pv) >= 0) planView = pv; } catch (e) {}
    try { hqOverride = JSON.parse(localStorage.getItem(LS_HQO) || '{}'); } catch (e) { hqOverride = {}; }
    try { priceOverride = JSON.parse(localStorage.getItem(LS_POVR) || '{}'); } catch (e) { priceOverride = {}; }
    try {
      var fo = JSON.parse(localStorage.getItem(LS_FOLD) || '{}');
      if (fo && typeof fo === 'object') Object.keys(panelOpen).forEach(function (k) { if (fo[k] != null) panelOpen[k] = !!fo[k]; });
    } catch (e) {}
    try { bought = JSON.parse(localStorage.getItem(LS_BOUGHT) || '{}'); } catch (e) { bought = {}; }
    if (!bought || typeof bought !== 'object' || Array.isArray(bought)) bought = {};
    Object.keys(bought).forEach(function (k) { if (!bought[k] || !Array.isArray(bought[k].w)) delete bought[k]; });
    try { recent = JSON.parse(localStorage.getItem(LS_RECENT) || '[]'); } catch (e) { recent = []; }
    if (!Array.isArray(recent)) recent = [];
    if (!gotMap || typeof gotMap !== 'object' || Array.isArray(gotMap)) gotMap = {};
    if (!hqOverride || typeof hqOverride !== 'object' || Array.isArray(hqOverride)) hqOverride = {};
    if (!priceOverride || typeof priceOverride !== 'object' || Array.isArray(priceOverride)) priceOverride = {};
    if (!Array.isArray(lists)) lists = [];
    if (!Array.isArray(craft)) craft = [];
  }
  function saveLists() { try { localStorage.setItem(LS_LISTS, JSON.stringify(lists)); } catch (e) {} }
  function saveDraft() { try { localStorage.setItem(LS_DRAFT, JSON.stringify(craft)); } catch (e) {} }
  function saveHome() { try { localStorage.setItem(LS_HOME, homeWorld == null ? '' : String(homeWorld)); } catch (e) {} }
  function saveOpts() { try { localStorage.setItem(LS_OPTS, JSON.stringify({ excludeCrystals: excludeCrystals, hqProduct: hqProduct, routeNpc: routeNpc })); } catch (e) {} }
  function saveCview() { try { localStorage.setItem(LS_CVIEW, craftView); } catch (e) {} }
  function saveGot() { try { localStorage.setItem(LS_GOT, JSON.stringify(gotMap)); } catch (e) {} }
  function saveBought() { try { localStorage.setItem(LS_BOUGHT, JSON.stringify(bought)); } catch (e) {} }
  function savePview() { try { localStorage.setItem(LS_PVIEW, planView); } catch (e) {} }
  function saveHqo() { try { localStorage.setItem(LS_HQO, JSON.stringify(hqOverride)); } catch (e) {} }
  function savePovr() { try { localStorage.setItem(LS_POVR, JSON.stringify(priceOverride)); } catch (e) {} }
  function gotOf(id) { var v = Number(gotMap[id]); return isFinite(v) && v > 0 ? Math.floor(v) : 0; }
  function ovrOf(id) { var v = Number(priceOverride[id]); return isFinite(v) && v > 0 ? v : null; }

  function isCrystal(id) { var it = itemById.get(id); return !!(it && it.category === '水晶'); }
  function getQty(id) { var c = craft.find(function (x) { return x.itemId === id; }); return c ? c.qty : 1; }
  function copyName(name) { return window.SGT_copy(name); }      // 回 Promise<是否真的複製到>：沒複製到不可以打 ✓

  // 複製物品名稱的 ⧉ 鈕。列出物品名的地方都用這一顆（自採路線的在 route.js，class 相同）；
  // 只複製名稱本身，不含數量與 HQ——貼進遊戲的市場板搜尋才找得到。
  function copyBtn(name) {
    return '<button type="button" class="copy-name" data-copy="' + esc(name) + '" title="複製名稱" aria-label="複製名稱：' + esc(name) + '">⧉</button>';
  }
  // 掛在 document 的捕獲階段：這顆鈕常放在「整塊可點」的卡片裡（搜尋結果、簡易清單、樹狀圖），
  // 要趕在卡片自己的點擊之前攔下來，不然複製的同時會跳去看那件物品。
  function wireCopyButtons() {
    document.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-copy]');
      if (!b) return;
      e.preventDefault(); e.stopPropagation();
      var name = b.getAttribute('data-copy');
      copyName(name).then(function (ok) {
        var live = document.getElementById('copyLive');
        b.textContent = ok ? '✓' : '✕';
        b.title = ok ? '已複製' : '複製失敗，請手動選取名稱';
        b.classList.toggle('done', ok); b.classList.toggle('fail', !ok);
        if (live) live.textContent = ok ? '已複製：' + name : '複製失敗，請手動選取名稱';
        clearTimeout(b._t);
        // 退回的字寫死 ⧉：連點時不會把 ✓ 當成原本的字留在上面
        b._t = setTimeout(function () {
          b.textContent = '⧉'; b.title = '複製名稱'; b.classList.remove('done', 'fail');
          if (live) live.textContent = '';
        }, 1400);
      });
    }, true);
  }

  // 採買清單轉純文字。玩家實際是對著第二螢幕邊看邊買的，逐筆點「複製名稱」太慢；
  // 依伺服器分組的版本則對應「跑一趟買一批」的實際動線。
  function planText(mode) {
    var head = '【FF14 採買清單】採購範圍：' + scopeLabel() + '　' + new Date().toLocaleString('zh-TW');
    var P = lastPlan, left = function (p) { return !p.done; };
    if (!P) return head;
    if (mode === 'world') {
      return head + '\n' + P.worlds.map(function (g) { return { w: g.w, sub: g.sub, items: g.items.filter(function (r) { return left(r.part); }) }; })
        .filter(function (g) { return g.items.length; }).map(function (g) {
          return '\n── ' + g.w + '（' + fmt(g.sub) + ' G）──\n' +
            g.items.map(function (r) { return r.name + ' ×' + r.part.qty + (r.part.v ? '　' + vendorText(r.part.v) : ''); }).join('\n');
        }).join('\n');
    }
    return head + '\n' + P.buy.map(function (r) {
      var ps = r.parts.filter(left), n = ps.reduce(function (a, p) { return a + p.qty; }, 0), c = ps.reduce(function (a, p) { return a + (p.cost || 0); }, 0);
      return n ? r.name + ' ×' + n + '　' + (c ? fmt(c) + ' G' : '（無市價）') + (ps[0].v ? '　' + vendorText(ps[0].v) : '') : '';
    }).filter(Boolean).join('\n') + '\n合計 ' + fmt(P.remain) + ' G';
  }

  function vendorText(v) {
    return 'NPC 直購 ' + fmt(v.p) + ' G/個' + (v.n ? '（' + v.n + (v.m ? ' ＠' + v.m + (v.x != null ? ' ' + Number(v.x).toFixed(1) + ', ' + Number(v.y).toFixed(1) : '') : '') + '）' : '');
  }

  // ---- 延遲載入工具：promise 記憶化（背景預載與使用時同呼叫不重複抓取；失敗清空可重試）----
  function lazyJson(url) {
    var p = null;
    return function () {
      if (!p) p = fetch(url).then(function (r) {
        if (!r.ok) throw new Error(url + ' HTTP ' + r.status);
        return r.json();
      }).catch(function (e) { p = null; throw e; });
      return p;
    };
  }

  // ---- 取得管道（market-sources.json：{ id: [{t,d,w,map}] }）----
  // 由 scripts/build-market-sources.mjs 從 obtainable-methods／gathering／gc-shop
  // 壓縮而來（7.7MB → 52KB gzip），只收配方會用到的物品。延遲載入：開了某個物品的
  // 詳情才抓，不影響首屏。
  var sourcesDb = null;
  var loadSourcesRaw = lazyJson('../../data/market-sources.json');

  /* ---- NPC 金幣直購價（vendor-prices.json：{ id: {p:價, n:NPC, m:地圖, x, y} }）----
     4,641 種可交易物品是 NPC 就直接賣金幣的。市場板上那些東西常常比 NPC 貴
     （有人掛高價等新手），本頁原本只看市場板，於是成本被系統性高估，
     「買 vs 做」的結論跟著錯。這份拿來對材料成本**封頂**。

     ⚠ 只收「賣家沒有已知門檻」的，但門檻表只涵蓋 5 個部族 NPC，
     其他形式（軍階、主線進度、城市解鎖）沒有建模。所以封頂之後**一定要把
     價錢與賣家顯示出來**讓使用者自己判斷，不能偷偷把數字換掉。*/
  /* ---- 取得方式索引（item-source-types.json：itemId → 類型位元遮罩）----
     分片層回答「這一件哪來的」，但答不了「哪些家具是 NPC 直接買得到的」——
     那要把 36,335 件掃一遍，而分片是按需載入的。這份是專門給**篩選**用的輕量索引
     （差分陣列，gzip 15KB），與分片層由同一支腳本產生，保證同步。 */
  var srcTypes = null;          // { types:[…], mask: Map<id, bits> }
  var loadSrcTypesRaw = lazyJson('../../data/item-source-types.json');
  function ensureSrcTypes() {
    if (srcTypes) return Promise.resolve(srcTypes);
    return loadSrcTypesRaw().then(function (d) {
      var mask = new Map();
      var id = 0;
      for (var i = 0; i < d.d.length; i += 2) { id += d.d[i]; mask.set(id, d.d[i + 1]); }
      srcTypes = { types: d.types, mask: mask };
      return srcTypes;
    });
  }
  function hasSrcType(itemId, typeName) {
    if (!srcTypes) return true;                       // 還沒載完就不篩（別把東西藏起來）
    var idx = srcTypes.types.indexOf(typeName);
    if (idx < 0) return false;
    return ((srcTypes.mask.get(itemId) || 0) & (1 << idx)) !== 0;
  }

  var vendorDb = null;
  var vendorReady = lazyJson('../../data/vendor-prices.json')().then(function (d) {
    vendorDb = d.data || {};
    // 載入完成前算過的成本不含 NPC 價；載到之後把畫面重畫一次才會一致
    if (typeof renderCraft === 'function' && craft.length) { quoteCache.clear(); renderCraft(); }
  }).catch(function () { vendorDb = {}; });

  function vendorOf(id) { return (vendorDb && vendorDb[id]) || null; }
  function ensureSources() {
    return loadSourcesRaw().then(function (d) { sourcesDb = d.data || {}; return sourcesDb; });
  }

  var SRC_TAG_CLASS = {
    '採集': 'src-gather', '軍票兌換': 'src-seal', '兌換': 'src-shop', 'NPC商店': 'src-shop',
    '無人島': 'src-island', '園藝': 'src-gather', '副本': 'src-duty', '危命任務': 'src-duty',
    '任務獎勵': 'src-duty',
    // 分片層才有的兩種（market-sources 刻意不收，見 scripts/lib/obtainable.mjs 的兩組 SKIP）
    '可製作': 'src-craft', '商城購買': 'src-shop'
  };
  // 「照著做得出來」的管道：有座標、有貨幣價、有 NPC，看完就知道下一步。
  // 其餘（遠航探索／寶箱／精製／分解／雇員／副本…）上游資料只有一個數量，
  // 說「1 種寶箱開得到」等於沒說——不佔一整列，收成一行類型清單就好。
  var SRC_ACTIONABLE = { '採集': 1, '軍票兌換': 1, '兌換': 1, 'NPC商店': 1, '園藝': 1, '無人島': 1 };

  async function renderSources(el, id, open) {
    var it = itemById.get(id);
    var untradable = !!(it && !it.marketable);
    try { await ensureSources(); }
    catch (e) {
      el.innerHTML = untradable ? '<div class="note">此物品無法在市場交易。（取得管道資料載入失敗）</div>' : '';
      return;
    }
    var list = sourcesDb[id];
    /* market-sources.json 只收「配方會用到的物品」（7,558 件），但本頁搜得到 45,548 件——
       家具、練級裝、季節裝備查進來都是一片空白。查無時退到取得管道分片層
       （data/item-sources/，36,335 件，依 itemId >> 10 分片，只抓需要的那一片）。
       那層沒有採集座標與軍票價（那是 market-sources 額外接的），所以**不能反過來用它當主來源**。*/
    if ((!list || !list.length) && window.ItemSources) {
      try { list = await ItemSources.get(id); } catch (e) { list = null; }
    }
    if (!list || !list.length) {
      el.innerHTML = untradable
        ? '<div class="note">不可交易，站內也查不到取得管道。</div>'
        : '';
      return;
    }

    // 怪物掉落有寫是哪隻、在哪（w）的才算；只有四個字的歸到「另可由」
    var doable = function (s) { return SRC_ACTIONABLE[s.t] || (s.t === '怪物掉落' && s.w) || s.qu || s.du; };
    var main = list.filter(doable);
    var vague = list.filter(function (s) { return !doable(s); });
    var vagueTypes = [];
    vague.forEach(function (s) { if (vagueTypes.indexOf(s.t) < 0) vagueTypes.push(s.t); });

    // 摘要要在收合狀態下就有用：講第一個可行管道 ＋ 還有幾條
    var head = main.length
      ? main[0].t + (main[0].w ? '（' + main[0].w + '）' : main[0].qu ? '（' + main[0].qu[0][1] + '）' : '') +
        (list.length > 1 ? ' 等 ' + list.length + ' 種管道' : '')
      : vagueTypes.join('、');

    // 走跟其他區塊同一套 foldHtml——先前自己刻一份 .src-box，底色與內距都不同，
    // 夾在一串 .fold 中間看起來像誤植的另一種元件。
    // 不可交易的物品，這一區就是答案，預設展開；可交易的只是補充，跟隨使用者偏好。
    var body =
      (main.length ? '<div class="src-list">' + main.map(function (s) {
        /* 「園藝」標籤做成連結：站內就有一頁會算出完整配種路徑與工期，本來卻是死路。
           帶物品名而不是 id——273 個標園藝的物品裡只有 88 個是園藝頁的「作物」，
           其餘是花色與種子（在那頁的搜尋涵蓋範圍內，實測名稱命中率 100%）。 */
        var tag = (s.t === '園藝' && it && it.name)
          ? '<a class="src-tag src-gather" href="../gardening/#/all?q=' + encodeURIComponent(it.name) +
            '" title="到園藝配種計算看種植方式">' + esc(s.t) + ' →</a>'
          : '<span class="src-tag ' + (SRC_TAG_CLASS[s.t] || 'src-other') + '">' + esc(s.t) + '</span>';
        return '<div class="src-row">' + tag +
          '<span class="src-d">' + (window.ItemSources && ItemSources.desc ? ItemSources.desc(s) : esc(s.d)) + '</span>' +
          (s.w ? '<span class="src-where">' + esc(s.w) + '</span>' : '') +
          '</div>';
      }).join('') + '</div>' : '') +
      // 這些管道上游只記了「有」、沒有地點或對象；不必向使用者解釋為什麼沒有細節
      (vagueTypes.length
        ? '<div class="src-vague"><span>另可由</span><span class="flag-run">' + vagueTypes.map(function (t) {
            return '<span class="src-tag ' + (SRC_TAG_CLASS[t] || 'src-other') + '">' + esc(t) + '</span>';
          }).join('') + '</span><span>取得</span></div>'
        : '');

    el.innerHTML = foldHtml('src',
      untradable ? '🔒 不可交易 · 要自己去弄' : '🧭 也可以自己取得',
      esc(head), body, untradable || open);
    bindFolds(el);
  }

  // ---- 裝備限制資料（equip.json：{ jobs, names, items: {id:[裝等,[職業索引]]} }）----
  var equipData = null;
  var loadEquipRaw = lazyJson('../../data/equip.json');
  function ensureEquip() {
    return loadEquipRaw().then(function (d) { equipData = d; return d; });
  }

  // 職能分類（名稱依繁中版官方網站：防護職業/治療職業；進攻依官方敘述拆近戰/遠程物理/遠程魔法）。
  // 集合含基礎職——低等裝備的職業清單常只標基礎職；「全職業可裝」＝含 ADV 標記的無職業限制裝備。
  var EQUIP_ROLES = [
    { key: 'all',      name: '全職業可裝',   abbrs: ['ADV'] },
    { key: 'tank',     name: '防護職業',     abbrs: ['GLA', 'PLD', 'MRD', 'WAR', 'DRK', 'GNB'] },
    { key: 'healer',   name: '治療職業',     abbrs: ['CNJ', 'WHM', 'SCH', 'AST', 'SGE'] },
    { key: 'melee',    name: '近戰職業',     abbrs: ['PGL', 'MNK', 'LNC', 'DRG', 'ROG', 'NIN', 'SAM', 'RPR', 'VPR'] },
    { key: 'pranged',  name: '遠程物理職業', abbrs: ['ARC', 'BRD', 'MCH', 'DNC'] },
    { key: 'caster',   name: '遠程魔法職業', abbrs: ['THM', 'BLM', 'ACN', 'SMN', 'RDM', 'BLU', 'PCT'] },
    { key: 'crafter',  name: '製作職業',     abbrs: ['CRP', 'BSM', 'ARM', 'GSM', 'LTW', 'WVR', 'ALC', 'CUL'] },
    { key: 'gatherer', name: '採集職業',     abbrs: ['MIN', 'BTN', 'FSH'] }
  ];
  // 個別職業選單不列出基礎職與冒險者（僅在職能集合內參與比對）
  var HIDDEN_JOBS = { ADV: 1, GLA: 1, PGL: 1, MRD: 1, LNC: 1, ARC: 1, CNJ: 1, THM: 1, ACN: 1, ROG: 1 };

  // 選單值 → 職業索引集合：'g:tank'＝職能、'j:PLD'＝單一職業；需 equipData 已載入
  function equipJobIdxSet(ej) {
    var abbrs;
    if (ej.indexOf('g:') === 0) {
      var role = null;
      for (var i = 0; i < EQUIP_ROLES.length; i++) if (EQUIP_ROLES[i].key === ej.slice(2)) role = EQUIP_ROLES[i];
      abbrs = role ? role.abbrs : [];
    } else {
      abbrs = [ej.slice(2)];
    }
    var s = new Set();
    abbrs.forEach(function (a) { var idx = equipData.jobs.indexOf(a); if (idx >= 0) s.add(idx); });
    return s;
  }
  function equipJobLabel(ej) {
    if (ej.indexOf('g:') === 0) {
      for (var i = 0; i < EQUIP_ROLES.length; i++) if (EQUIP_ROLES[i].key === ej.slice(2)) return EQUIP_ROLES[i].name;
      return ej;
    }
    return equipData ? equipData.names[ej.slice(2)] : ej.slice(2);
  }

  // ---- 配方索引（延後載入）----
  var loadRecipesRaw = lazyJson('../../data/recipes.json');
  var recipesPromise = null;
  function ensureRecipes() {
    if (!recipesPromise) recipesPromise = loadRecipes().catch(function (e) { recipesPromise = null; throw e; });
    return recipesPromise;
  }
  async function loadRecipes() {
    var db = await loadRecipesRaw();
    recipesByItem = new Map();
    usedInByItem = new Map();
    recipeJobsByItem = new Map();
    var score = function (r) { return (r.expert ? 1e6 : 0) + (r.rlvl || 0); };
    for (var i = 0; i < db.data.length; i++) {
      var r = db.data[i];
      var cur = recipesByItem.get(r.itemId);
      if (!cur || score(r) < score(cur)) recipesByItem.set(r.itemId, r);
      if (r.job) {
        var jm = recipeJobsByItem.get(r.itemId);
        if (!jm) { jm = new Map(); recipeJobsByItem.set(r.itemId, jm); }
        var ej = jm.get(r.job);
        if (!ej || r.level < ej.level) jm.set(r.job, { job: r.job, level: r.level, stars: r.stars || 0 });
      }
      for (var j = 0; j < r.ingredients.length; j++) {
        var gid = r.ingredients[j].itemId;
        var s = usedInByItem.get(gid);
        if (!s) { s = new Set(); usedInByItem.set(gid, s); }
        s.add(r.itemId);
      }
    }
    return recipesByItem;
  }

  // 可製作物品的職業＋等級需求文字（需先 ensureRecipes），如「鍛造師 Lv.62★★／甲冑師 Lv.61」
  function craftJobsText(id) {
    var jm = recipeJobsByItem && recipeJobsByItem.get(id);
    if (!jm || !jm.size) return '';
    return Array.from(jm.values()).map(function (j) {
      return j.job + ' Lv.' + j.level + (j.stars ? Array(j.stars + 1).join('★') : '');
    }).join('／');
  }
  // 詳情視窗副標用
  function craftJobsHtml(id) {
    var txt = craftJobsText(id);
    return txt ? ' · 🔨 製作：' + esc(txt) : '';
  }

  /* 「用製作模擬器試做」按鈕。
     模擬器只收八大製作職（jobId 8–15）——工會工坊（jobId 0）與無人島（-10）不是用製作技能做的，
     那邊沒有 rlvl 與除數，開過去只會是空畫面，所以這兩類不給按鈕。
     配方 id 與 data/craft-recipes.json 同一個 id 空間（兩者都源自 data/recipes.json）。 */
  function simUrl(id) {
    if (!recipesByItem) return null;
    var r = recipesByItem.get(id);
    if (!r || !(r.jobId >= 8 && r.jobId <= 15)) return null;
    if (window.PatchGate && !PatchGate.released(r.patch, gamePatch)) return null;
    return '../crafting-sim/#r=' + r.id;
  }

  function simBtnHtml(id) {
    var u = simUrl(id);
    if (!u) return '';
    return '<div class="detail-actions"><a class="btn" href="' + u + '" target="_blank" rel="noopener"' +
      ' title="用製作模擬器試做這個配方（另開分頁）"' +
      ' aria-label="用製作模擬器試做這個配方，另開分頁">🔨 試做 ↗</a></div>';
  }
  // 搜尋卡用（配方載入完成前回空字串，載入後由 init 補渲染）
  function craftJobsLine(id) {
    var txt = craftJobsText(id);
    return txt ? '<span class="result-craft">🔨 ' + esc(txt) + '</span>' : '';
  }

  // ===================== 搜尋 =====================
  /* 物品名都在本機，不用等伺服器：打字、改篩選都馬上重算（2026-12-27 前要按「搜尋」才會動，
     改了條件又忘了按，看到的是上一次的結果）。價格要連線，等手停下來才查一次。 */
  var jobFilter = new Set();         // 製作職業篩選（複選；空＝不篩）
  var searchOut = [];                // 目前搜尋結果（換頁重繪用）
  var searchPage = 1;                // 目前頁碼
  var searchToken = 0;               // 連續搜尋競態守門
  var listPrice = new Map();         // 結果列的價格：id → fetchAggregated 的一件；查過沒有資料的記 null

  function matchesJobFilter(it) {
    if (!jobFilter.size) return true;
    var jm = recipeJobsByItem && recipeJobsByItem.get(it.id);
    if (!jm) return false;
    var ks = Array.from(jm.keys());
    for (var i = 0; i < ks.length; i++) if (jobFilter.has(ks[i])) return true;
    return false;
  }

  // 範圍輸入：留空＝不限；填反了就當成對調（不回寫輸入框，使用者可能正打到一半）
  function parseRange(minEl, maxEl) {
    var min = minEl.value === '' ? null : Math.max(1, parseInt(minEl.value, 10) || 1);
    var max = maxEl.value === '' ? null : Math.max(1, parseInt(maxEl.value, 10) || 1);
    if (min != null && max != null && min > max) { var t = min; min = max; max = t; }
    return { min: min, max: max, active: min != null || max != null };
  }

  // 製作等級：任一配方職業等級落在範圍內（若有選職業，只看被選職業的配方）
  function matchesCraftLv(it, cr) {
    if (!cr.active) return true;
    var jm = recipeJobsByItem && recipeJobsByItem.get(it.id);
    if (!jm) return false;
    var ok = false;
    jm.forEach(function (j) {
      if (ok) return;
      if (jobFilter.size && !jobFilter.has(j.job)) return;
      if ((cr.min == null || j.level >= cr.min) && (cr.max == null || j.level <= cr.max)) ok = true;
    });
    return ok;
  }

  // 裝備限制：非裝備物品在任一裝備條件下一律排除；ejSet＝允許職業索引集合（null＝不篩）
  function matchesEquip(it, er, ejSet) {
    if (!er.active && !ejSet) return true;
    var e = equipData && equipData.items[it.id];
    if (!e) return false;
    if (er.min != null && e[0] < er.min) return false;
    if (er.max != null && e[0] > er.max) return false;
    if (ejSet) {
      var hit = false;
      for (var i = 0; i < e[1].length; i++) if (ejSet.has(e[1][i])) { hit = true; break; }
      if (!hit) return false;
    }
    return true;
  }

  // 排序鍵：製作＝各職業配方最高等級需求（★ 當小數細分）；裝備＝裝備等級。無資料回 -1（固定排最後）
  function craftLevelKey(id) {
    var jm = recipeJobsByItem && recipeJobsByItem.get(id);
    if (!jm || !jm.size) return -1;
    var mx = 0;
    jm.forEach(function (j) { var k = j.level + (j.stars || 0) / 10; if (k > mx) mx = k; });
    return mx;
  }
  function equipLevelKey(id) {
    var e = equipData && equipData.items[id];
    return e ? e[0] : -1;
  }

  /* 用名稱找物品：完全相同 → 開頭相同 → 中間含有；同一級裡能買賣的先、名稱短的先（越短越接近打的字）。
     物品查詢與製作清單的加入框共用。q 空的＝不比名稱，只套 test。 */
  function findItems(q, test) {
    var f = window.SGT_fold(q), out = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it.name || !PatchGate.released(it.patch, gamePatch)) continue;
      var rank = 0;
      if (f) {
        // 摺疊後的名字快取在物件上，4.5 萬件不必每次搜尋都重算
        var nm = it._fold || (it._fold = window.SGT_fold(it.name)), at = nm.indexOf(f);
        if (at < 0 && !window.SGT_match(nm, f)) continue;
        rank = nm === f ? 0 : at === 0 ? 1 : 2;
      }
      if (test && !test(it)) continue;
      out.push([rank, it.marketable ? 0 : 1, f ? it.name.length : 0, i, it]);
    }
    out.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3]; });
    return out.map(function (x) { return x[4]; });
  }
  // 中文找不到時，用英／日／簡中名再試一次（同「貼清單」那份四語對照）
  function findForeign(q) {
    if (!window.ItemNames || !q) return Promise.resolve(null);
    return ItemNames.lookup(q).then(function (hit) {
      if (!hit || !hit.tw) return null;
      var n = ItemNames.normalizeName(hit.tw);
      return items.find(function (it) { return it.name && ItemNames.normalizeName(it.name) === n && PatchGate.released(it.patch, gamePatch); }) || null;
    }).catch(function () { return null; });
  }

  // ── 篩選條件 ────────────────────────────────────────────────────────
  function readConds() {
    return {
      cr: parseRange($('#craftMin'), $('#craftMax')), er: parseRange($('#equipMin'), $('#equipMax')),
      ej: $('#equipJob').value, cat: $('#catSel').value, src: $('#srcSel') ? $('#srcSel').value : '', mk: $('#onlyMarket').checked
    };
  }
  // 目前套用了哪些條件：畫成一排可以個別拿掉的標籤，篩選收起來時也看得到
  function condList(C) {
    var L = [], rg = function (r) { return (r.min == null ? '1' : r.min) + '–' + (r.max == null ? '不限' : r.max); };
    jobFilter.forEach(function (j) { L.push(['job:' + j, j]); });
    if (C.cr.active) L.push(['cr', '製作等級 ' + rg(C.cr)]);
    if (C.er.active) L.push(['er', '裝備等級 ' + rg(C.er)]);
    if (C.ej) L.push(['ej', '可裝備：' + equipJobLabel(C.ej)]);
    if (C.cat) L.push(['cat', C.cat]);
    if (C.src) L.push(['src', '取得方式：' + C.src]);
    if (C.mk) L.push(['mk', '能買賣的']);
    return L;
  }
  function renderConds(L) {
    $('#filterN').textContent = L.length ? '已套用 ' + L.length + ' 項' : '職業、等級、分類、取得方式';
    $('#condBar').innerHTML = L.map(function (c) {
      return '<button type="button" class="cond" data-cond="' + esc(c[0]) + '" aria-label="拿掉條件：' + esc(c[1]) + '">' + esc(c[1]) + ' <span aria-hidden="true">✕</span></button>';
    }).join('') + (L.length > 1 ? '<button type="button" class="cond all" data-cond="*">全部清除</button>' : '');
  }
  function clearCond(k) {
    var all = k === '*', blank = function (ids) { ids.forEach(function (i) { $('#' + i).value = ''; }); };
    if (all || k.indexOf('job:') === 0) {
      if (all) jobFilter.clear(); else jobFilter.delete(k.slice(4));
      document.querySelectorAll('#craftRow .job-chip').forEach(function (c) { markChip(c, jobFilter.has(c.getAttribute('data-job'))); });
    }
    if (all || k === 'cr') blank(['craftMin', 'craftMax']);
    if (all || k === 'er') blank(['equipMin', 'equipMax']);
    if (all || k === 'ej') blank(['equipJob']);
    if (all || k === 'cat') blank(['catSel']);
    if (all || k === 'src') blank(['srcSel']);
    if (all || k === 'mk') $('#onlyMarket').checked = false;
    executeSearch();
  }
  function markChip(c, on) { c.classList.toggle('active', on); c.setAttribute('aria-pressed', String(on)); }

  var searchTimer = 0;
  function searchSoon() { clearTimeout(searchTimer); searchTimer = setTimeout(executeSearch, 160); }

  /* 條件記進網址：重新整理、把網址傳給別人，條件都還在（2026-12-30）。?q= 本來就是站內搜尋面板連過來的參數 */
  var RANGES = { cl: ['craftMin', 'craftMax'], el: ['equipMin', 'equipMax'] }, PICKS = { ej: 'equipJob', cat: 'catSel', src: 'srcSel', s: 'sortSel' };
  function syncConds() {
    var p = new URLSearchParams(location.search), put = function (k, v) { if (v) p.set(k, v); else p.delete(k); };
    put('q', $('#searchInput').value.trim());
    put('job', Array.from(jobFilter).join(','));
    put('mk', $('#onlyMarket').checked ? '1' : '');
    Object.keys(RANGES).forEach(function (k) { var v = RANGES[k].map(function (i) { return $('#' + i).value; }); put(k, v[0] || v[1] ? v.join('-') : ''); });
    Object.keys(PICKS).forEach(function (k) { var v = $('#' + PICKS[k]).value; put(k, k === 's' && v === 'auto' ? '' : v); });
    window.SGT_query(p);
  }
  function restoreConds(p) {
    if (p.get('q')) $('#searchInput').value = p.get('q');
    (p.get('job') || '').split(',').forEach(function (j) {
      document.querySelectorAll('#craftRow .job-chip').forEach(function (c) { if (c.getAttribute('data-job') === j) { jobFilter.add(j); markChip(c, true); } });
    });
    $('#onlyMarket').checked = p.get('mk') === '1';
    Object.keys(RANGES).forEach(function (k) { var v = (p.get(k) || '').split('-'); RANGES[k].forEach(function (i, n) { if (/^\d+$/.test(v[n] || '')) $('#' + i).value = v[n]; }); });
    Object.keys(PICKS).forEach(function (k) {
      var sel = $('#' + PICKS[k]), v = p.get(k);
      if (!v) return;
      // 可裝備職業、取得方式的選項晚一點才載到：先放一個同值的，到時候整份換掉（fillPick）
      if (k === 'src' || (k === 'ej' && /^[gj]:\w+$/.test(v))) sel.add(new Option(v, v));
      sel.value = v;
      if (sel.value !== v) sel.selectedIndex = 0;
    });
  }
  function fillPick(sel, html) {
    var v = sel.value; sel.innerHTML = html; sel.value = v;
    if (sel.value !== v) { sel.selectedIndex = 0; executeSearch(); }
  }

  async function executeSearch() {
    clearTimeout(searchTimer);
    var box = $('#searchResults'), head = $('#resHead');
    var q = $('#searchInput').value.trim(), C = readConds(), L = condList(C);
    var sort = $('#sortSel').value;
    syncConds();
    searchOut = []; searchPage = 1;
    renderConds(L);
    var t = ++searchToken;
    if (!q && !L.length) { renderRecent(); return; }

    // 需要的資料平行載入；失敗明確報錯，絕不靜默顯示查無
    var needs = [];
    if (jobFilter.size || C.cr.active || sort.indexOf('craft') === 0 || !q) needs.push(ensureRecipes());
    if (C.src) needs.push(ensureSrcTypes());
    if (C.er.active || C.ej || sort.indexOf('equip') === 0) needs.push(ensureEquip());
    if (needs.length) {
      try { await Promise.all(needs); }
      catch (e) {
        if (t !== searchToken) return;
        head.hidden = true;
        box.innerHTML = '<div class="search-note error">資料載入失敗。<button type="button" class="btn" data-retry>↻ 重試</button></div>';
        return;
      }
      if (t !== searchToken) return;   // 期間又改了條件
      renderConds(L = condList(C));    // 職業名在裝備資料裡，剛載到
    }

    var ejSet = C.ej ? equipJobIdxSet(C.ej) : null;
    searchOut = findItems(q, L.length ? function (it) {
      return (!C.mk || it.marketable) && (!C.cat || it.category === C.cat) && (!C.src || hasSrcType(it.id, C.src)) &&
        matchesJobFilter(it) && matchesCraftLv(it, C.cr) && matchesEquip(it, C.er, ejSet);
    } : null);

    // 「自動」：有關鍵字照名稱接近的程度，只有條件時照製作等級由高到低
    if (sort === 'auto' && !q) sort = 'craftDesc';
    if (sort !== 'auto') {
      var keyFn = sort.indexOf('equip') === 0 ? equipLevelKey : craftLevelKey;
      var dir = /Asc$/.test(sort) ? 1 : -1;
      searchOut.sort(function (a, b) {        // 沒有等級的一律排最後
        var la = keyFn(a.id), lb = keyFn(b.id);
        return la < 0 || lb < 0 ? (la < 0 ? 1 : 0) - (lb < 0 ? 1 : 0) : (la - lb) * dir;
      });
    }
    if (searchOut.length) { renderResultsPage(false); return; }

    head.hidden = true;
    box.innerHTML = '<div class="search-note">找不到' + (q ? '「' + esc(q) + '」' : '') + (L.length ? (q ? '，' : '') + '目前有 ' + L.length + ' 項篩選條件，拿掉幾項再試試' : '') + '。</div>';
    var alt = await findForeign(q);
    if (t !== searchToken || !alt) return;
    searchOut = [alt];
    renderResultsPage(false, '「' + q + '」在台服叫做');
  }

  // 還沒打字時：最近看過的幾件，價格一起列出來
  function renderRecent() {
    var L = recent.map(function (id) { return itemById.get(id); }).filter(Boolean);
    $('#resHead').hidden = true;
    $('#searchResults').innerHTML = L.length
      ? '<div class="rr-title"><h2>最近看過</h2><button type="button" class="btn" data-recentclear>清除</button></div>' + rowsHtml(L)
      : '<div class="search-note">輸入名稱就會列出來，英文、日文、簡中名也找得到。也可以只開「篩選」，例如找 90 級鍛造師做得出來的東西。</div>';
    pricesSoon(L);
  }
  function remember(id) {
    recent = [id].concat(recent.filter(function (x) { return x !== id; })).slice(0, 12);
    try { localStorage.setItem(LS_RECENT, JSON.stringify(recent)); } catch (e) {}
  }

  // ── 結果列 ──────────────────────────────────────────────────────────
  function rowsHtml(list) {
    return '<div class="rr-cols" aria-hidden="true"><span></span><span>物品</span><span>NQ 最低</span><span>HQ 最低</span><span>每日銷量</span><span></span></div>' + list.map(resultCardHtml).join('');
  }
  function resultCardHtml(it) {
    return '<div class="rr" data-id="' + it.id + '">' +
      '<img class="item-icon" src="' + iconUrl(it) + '" alt="" loading="lazy" onerror="this.style.visibility=\'hidden\'">' +
      '<div class="rr-main"><div class="rr-nm"><a href="?item=' + it.id + '" data-open="' + it.id + '">' + esc(it.name) + '</a>' + copyBtn(it.name) + '</div>' +
      '<div class="rr-sub"><span>' + esc(it.category || '') + '</span>' + craftJobsLine(it.id) + '</div></div>' +
      '<div class="rr-ps" data-rp="' + it.id + '">' + priceCells(it) + '</div>' +
      '<button type="button" class="btn rr-add" data-radd="' + it.id + '" aria-label="把 ' + esc(it.name) + ' 加進製作清單">＋ 清單</button></div>';
  }
  // 「不可交易」「沒人在賣」「查不到」「還沒查到」四種不一樣，分開寫
  function priceCells(it) {
    if (!it.marketable) return '<span class="rr-none">不可交易</span>';
    if (!listPrice.has(it.id)) return '<span class="rr-none">' + (listFail ? '查不到價格' : '查價中…') + '</span>';
    var a = listPrice.get(it.id) || {};
    var cell = function (q, l) {
      var m = a[q] && a[q].minListing, p = m && (m.dc || m.world);
      return '<span class="rr-p' + (p ? '' : ' no') + '"><i>' + l + '</i>' + (p ? '<b>' + fmt(p.price) + '</b><small>' + esc(p.worldId ? Universalis.worldName(p.worldId) : '') + '</small>' : '<b>—</b>') + '</span>';
    };
    var v = ['nq', 'hq'].reduce(function (s, q) { var d = a[q] && a[q].dailySaleVelocity, p = d && (d.dc || d.world); return s + (p ? p.quantity : 0); }, 0);
    var nq = cell('nq', 'NQ'), hq = cell('hq', 'HQ');
    if (/ no"/.test(nq) && / no"/.test(hq)) return '<span class="rr-none">目前沒人在賣' + (v ? '　每天約賣 ' + round1(v) + ' 件' : '') + '</span>';
    return nq + hq + '<span class="rr-p v"><i>每日</i><b>' + (v ? round1(v) : '—') + '</b></span>';
  }
  function round1(v) { return v >= 10 ? fmt(Math.round(v)) : String(Math.round(v * 10) / 10); }

  function shownItems() {
    return searchOut.length ? searchOut.slice((searchPage - 1) * PAGE_SIZE, searchPage * PAGE_SIZE) : recent.map(function (id) { return itemById.get(id); }).filter(Boolean);
  }
  var priceTimer = 0, listFail = false;
  function pricesSoon(list) {
    clearTimeout(priceTimer);
    var ids = list.filter(function (it) { return it.marketable && !listPrice.has(it.id); }).map(function (it) { return it.id; });
    if (ids.length) priceTimer = setTimeout(function () { loadPrices(ids); }, 350);
  }
  async function loadPrices(ids) {
    var r = await Universalis.fetchAggregated(scope, ids);
    listFail = !(r && r.items);
    if (!listFail) ids.forEach(function (id) { listPrice.set(id, r.items[id] || null); });
    document.querySelectorAll('#searchResults [data-rp]').forEach(function (el) {
      var id = Number(el.getAttribute('data-rp'));
      if (ids.indexOf(id) >= 0) el.innerHTML = priceCells(itemById.get(id));
    });
    var f = $('#priceFail'); if (f) f.hidden = !listFail;
  }

  // 分頁渲染：每頁 PAGE_SIZE 筆，換頁時捲回結果頂端
  function renderResultsPage(scrollTop, lead) {
    var box = $('#searchResults'), head = $('#resHead');
    var total = searchOut.length;
    var pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    searchPage = Math.min(pages, Math.max(1, searchPage));
    var slice = searchOut.slice((searchPage - 1) * PAGE_SIZE, searchPage * PAGE_SIZE);
    head.hidden = false;
    $('#resCount').innerHTML = lead ? esc(lead) : '找到 <b>' + fmt(total) + '</b> 件' + (pages > 1 ? '，第 ' + searchPage + ' / ' + pages + ' 頁' : '');
    var pager = '';
    if (pages > 1) {
      var btn = function (p, t, off) { return '<button type="button" class="page-btn' + (p === searchPage && !off && /^\d/.test(t) ? ' active" aria-current="page' : '') + '" data-page="' + p + '"' + (off ? ' disabled' : '') + '>' + t + '</button>'; };
      pager = '<nav class="search-pager" aria-label="搜尋結果分頁">' + btn(searchPage - 1, '‹ 上一頁', searchPage <= 1);
      // 頁碼：第 1 頁 … 當前±2 … 最後一頁
      var last = 0;
      for (var p = 1; p <= pages; p++) {
        if (p !== 1 && p !== pages && Math.abs(p - searchPage) > 2) continue;
        if (p - last > 1) pager += '<span class="page-gap">…</span>';
        pager += btn(p, String(p));
        last = p;
      }
      pager += btn(searchPage + 1, '下一頁 ›', searchPage >= pages) + '</nav>';
    }
    box.innerHTML = rowsHtml(slice) + pager;
    pricesSoon(slice);
    if (scrollTop) head.scrollIntoView({ block: 'start' });
  }

  // ===================== 製作清單：邊打邊找、按了就加 =====================
  // 加完字清掉、焦點留在框裡，一連加好幾件不用重新點
  function wireAddBox() {
    var input = $('#ckInput'), list = $('#ckSug'), live = $('#ckLive');
    var hits = [], cur = -1, seq = 0, timer = 0;
    var close = function () { hits = []; cur = -1; list.hidden = true; list.innerHTML = ''; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
    var mark = function (i) {
      cur = i;
      Array.from(list.children).forEach(function (el, n) { el.setAttribute('aria-selected', String(n === i)); if (n === i) el.scrollIntoView({ block: 'nearest' }); });
      if (i >= 0) input.setAttribute('aria-activedescendant', 'ckOpt' + i); else input.removeAttribute('aria-activedescendant');
    };
    var show = function (L, note) {
      hits = L;
      list.innerHTML = L.length ? L.map(function (it, i) {
        var had = craft.find(function (c) { return c.itemId === it.id; });
        return '<div role="option" id="ckOpt' + i + '" class="sug-o" data-i="' + i + '"><img src="' + iconUrl(it) + '" alt="" onerror="this.style.visibility=\'hidden\'">' +
          '<span class="sug-n">' + esc(it.name) + '<small>' + (craftJobsText(it.id) ? '🔨 ' + esc(craftJobsText(it.id)) : esc(it.category || '')) + '</small></span>' +
          '<span class="sug-a">' + (had ? '清單裡有 ' + had.qty + '，再加 1' : '＋ 加入') + '</span></div>';
      }).join('') : '<div class="sug-none">' + note + '</div>';
      list.hidden = false; input.setAttribute('aria-expanded', 'true');
      mark(L.length ? 0 : -1);
    };
    var find = async function () {
      var q = input.value.trim(), t = ++seq;
      if (!q) { close(); return; }
      if (!items.length) { show([], '物品資料載入中…'); return; }
      // 做得出來的排前面：這裡是製作清單
      var L = findItems(q).map(function (it, i) { return [recipesByItem && recipesByItem.has(it.id) ? 0 : 1, i, it]; })
        .sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }).slice(0, 8).map(function (x) { return x[2]; });
      if (L.length) { show(L); return; }
      show([], '找不到「' + esc(q) + '」');
      var alt = await findForeign(q);
      if (t === seq && alt) show([alt]);
    };
    var pick = function (i) {
      var it = hits[i];
      if (!it) return;
      var r = putCraft(it.id, 1);
      if (!r) { notify('製作清單最多 ' + MAX_CRAFT_ITEMS + ' 件物品。\n請先移除部分項目，或另存後清空再加入。', 'err'); return; }
      saveDraft(); updateCraftCount(); renderCraft();
      live.textContent = r === 'merged' ? '「' + it.name + '」改成 ' + getQty(it.id) + ' 個' : '已加入「' + it.name + '」';
      input.value = ''; close(); input.focus();
    };
    input.addEventListener('input', function (e) {
      if (e.isComposing) return;               // 注音還沒選字，先不找
      clearTimeout(timer); timer = setTimeout(find, 120);
    });
    input.addEventListener('compositionend', function () { clearTimeout(timer); timer = setTimeout(find, 0); });
    input.addEventListener('focus', function () { if (input.value.trim() && list.hidden) find(); });
    input.addEventListener('keydown', function (e) {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!hits.length) return;
        e.preventDefault(); mark((cur + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length);
      } else if (e.key === 'Enter') { e.preventDefault(); if (hits.length) pick(Math.max(0, cur)); else find(); }
      else if (e.key === 'Escape' && !list.hidden) { e.preventDefault(); e.stopPropagation(); close(); }
    });
    // 按選項時不讓輸入框失去焦點，否則 blur 會先把清單收掉、那一下就按空了
    list.addEventListener('mousedown', function (e) { e.preventDefault(); });
    list.addEventListener('click', function (e) { var o = e.target.closest('[data-i]'); if (o) pick(Number(o.getAttribute('data-i'))); });
    input.addEventListener('blur', function () { setTimeout(close, 120); });
  }

  // ===================== 單品明細 =====================
  var detailHq = false; // 明細表 HQ/NQ 篩選
  var currentDetailId = null;
  var bulkQty = {};     // 單品面板「買 N 個」試算的輸入值：itemId -> 數量
  // 單品面板各折疊區塊的展開狀態（跨物品、跨開關頁共用並持久化）。
  // 預設全部收合：一次攤開走勢＋試算＋利潤＋取得管道＋在架明細＋配方，資訊量過大。
  var panelOpen = { hist: false, calc: false, profit: false, src: false, listings: false, recipe: false };
  function savePanelOpen() { try { localStorage.setItem(LS_FOLD, JSON.stringify(panelOpen)); } catch (e) {} }

  // ── 市場面板（單品詳情與節點視窗共用）────────────────────────────────
  // 兩邊本來各寫一份、內容也各缺一半；抽成同一組函式，之後只有一個地方要改。

  var DETAIL_CAP = 200;
  async function fetchItemMarket(id) {
    var r = await Promise.all([
      Universalis.fetchAggregated(scope, [id]),
      Universalis.fetchListings(scope, [id], { listings: DETAIL_CAP }),
      Universalis.fetchHistory(scope, [id], { entries: 100, days: 30 })
    ]);
    var lstItem = r[1] && r[1].items ? r[1].items[id] : null;
    return {
      ok: !!(r[0] || r[1]),
      agg: r[0] && r[0].items ? r[0].items[id] : null,
      lst: lstItem,
      hist: r[2] && r[2].items ? r[2].items[id] : null,
      // quoteFrom 吃的價格紀錄（這份資料沒有進 priceMap，面板自己持有）
      rec: lstItem ? { listings: lstItem.listings || [], upload: lstItem.lastUploadTime || 0, cap: DETAIL_CAP } : null
    };
  }

  // 近 30 日成交價的分佈。回傳 null＝樣本太少（<5 筆）不足以下結論——
  // 寧可不講，也不要拿 3 筆成交去告訴人家「現在偏貴」。
  function priceStats(histItem, hq) {
    var es = (histItem && histItem.entries) || [];
    var ps = es.filter(function (e) { return hq == null ? true : (!!e.hq === hq); })
               .map(function (e) { return e.pricePerUnit; })
               .filter(function (p) { return isFinite(p) && p > 0; });
    if (ps.length < 5) return null;
    var sorted = ps.slice().sort(function (a, b) { return a - b; });
    return {
      n: sorted.length, min: sorted[0], max: sorted[sorted.length - 1],
      median: sorted[Math.floor(sorted.length / 2)],
      pctOf: function (v) {
        var below = 0;
        for (var i = 0; i < sorted.length; i++) if (sorted[i] < v) below++;
        return Math.round(100 * below / sorted.length);
      }
    };
  }

  // 迷你走勢圖。依 ui-ux-pro-max：折線圖屬 AA，但**圖只是輔助**——
  // 主要結論一定要有文字版（下面的百分位句子），且 role="img" 要有完整 aria-label。
  // 不做進場動畫（prefers-reduced-motion 下本來就該讀得到資料）。
  function sparklineSvg(histItem, hq, label) {
    var es = ((histItem && histItem.entries) || [])
      .filter(function (e) { return hq == null ? true : (!!e.hq === hq); })
      .filter(function (e) { return isFinite(e.pricePerUnit) && e.timestamp; })
      .slice().sort(function (a, b) { return a.timestamp - b.timestamp; });
    if (es.length < 5) return '';
    var W = 240, H = 44, PAD = 3;
    var ps = es.map(function (e) { return e.pricePerUnit; });
    var lo = Math.min.apply(null, ps), hi = Math.max.apply(null, ps);
    var span = (hi - lo) || 1;
    var t0 = es[0].timestamp, t1 = es[es.length - 1].timestamp;
    var tspan = (t1 - t0) || 1;
    var pts = es.map(function (e) {
      var x = PAD + (W - 2 * PAD) * (e.timestamp - t0) / tspan;
      var y = PAD + (H - 2 * PAD) * (1 - (e.pricePerUnit - lo) / span);
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');
    var last = es[es.length - 1];
    var lx = PAD + (W - 2 * PAD), ly = PAD + (H - 2 * PAD) * (1 - (last.pricePerUnit - lo) / span);
    return '<svg class="spark" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" ' +
      'aria-label="' + esc(label + '：近 ' + es.length + ' 筆成交價走勢，最低 ' + fmt(lo) + ' G、最高 ' + fmt(hi) + ' G，最新 ' + fmt(last.pricePerUnit) + ' G') + '">' +
      '<polyline class="spark-line" points="' + pts + '" />' +
      '<circle class="spark-dot" cx="' + lx.toFixed(1) + '" cy="' + ly.toFixed(1) + '" r="2.5" />' +
      '</svg>';
  }

  // 走勢區塊：文字結論在前、圖在後（圖是輔助，不是主要載體）
  function historyHtml(histItem, curUnit, hq, label) {
    var st = priceStats(histItem, hq);
    if (!st) return '<div class="note">近 30 日成交樣本不足，無法判斷價位高低。</div>';
    var line = '';
    if (curUnit != null) {
      var p = st.pctOf(curUnit);
      var verdict = p >= 75 ? { t: '偏高', c: 'bad' } : p <= 25 ? { t: '偏低', c: 'good' } : { t: '中間帶', c: '' };
      line = '<div class="hist-verdict">目前最低價 <b>' + fmt(curUnit) + ' G</b>　位於近 30 日 ' + st.n + ' 筆成交的第 ' +
        '<b class="' + verdict.c + '">' + p + '</b> 百分位（' + verdict.t + '）</div>';
    }
    // ⚠ 這一排是「近 30 日**成交**價」的分佈，跟上面那句的「目前**掛單**最低價」
    //   不是同一種數字。不標清楚會出現「目前最低 60，最低卻寫 100」的誤讀。
    return line +
      '<div class="hist-range"><span>成交最低 ' + fmt(st.min) + '</span><span>中位 ' + fmt(st.median) + '</span><span>成交最高 ' + fmt(st.max) + '</span></div>' +
      sparklineSvg(histItem, hq, label);
  }

  // 「買 N 個要多少」——本頁最核心的修正（不是最低價 × N）就在這裡看得最清楚
  function bulkCalcHtml(id, rec) {
    var n = bulkQty[id] || 1;
    var q = rec ? quoteBuy(rec, id, n, detailHq) : null;
    var body;
    if (!q) body = '<span class="note">此品質目前沒有在架商品。</span>';
    else body = '<span class="bulk-out">實付 <b>' + fmt(q.total) + '</b> G' +
      '<span class="plan-of">（市價 ' + fmt(q.subtotal) + ' ＋ ' + pctTxt(taxBuy) + ' 稅 ' + fmt(q.tax) + '）</span>' +
      '　·　未稅均價 <b>' + fmt(q.unit) + '</b> G/個' +
      (q.minUnit !== q.unit ? '　<span class="plan-of">（最低價那筆是 ' + fmt(q.minUnit) + ' G，只有 ' + q.minQty + ' 個）</span>' : '') +
      '</span>' + flagsHtml(q, id, false);
    return '<div class="bulk-row"><label for="bulkQty' + id + '">買</label>' +
      '<input type="number" id="bulkQty' + id + '" class="bulk-input" min="1" max="9999" value="' + n + '" data-bulk="' + id + '">' +
      '<span>個 ' + (detailHq ? 'HQ' : 'NQ') + '：</span>' + body + '</div>';
  }

  // ── 製作利潤試算 ────────────────────────────────────────────────────
  //
  // 這一頁本來只回答「多少錢」，不回答「值不值得做」。缺的是賣方視角：
  //   淨利 = 售價 × (1 − 5% 交易稅) − 材料成本
  // 稅是**賣方**負擔（買方付標價、雇員收到的是扣稅後的錢），所以只作用在售價側。
  //
  // ⚠ 流動性必須跟利潤一起看：賺 50 萬但一週賣一件，跟賺 5 萬但一天賣 20 件，
  //   是完全不同的兩件事。只報利潤會讓人去做賣不掉的東西。
  //
  // 成本這裡取「第一層直接材料的市價」——這是製作利潤的通用基準，而且一次請求就夠。
  // 完整逐層最省成本（會自動判斷中間物該買還是該做）請用製作清單，兩者會不一樣。
  async function directCraftCost(id, qty) {
    var r = recipesByItem.get(id);
    if (!r) return null;
    var batches = Math.ceil(qty / (r.yield || 1));
    var ings = r.ingredients.filter(function (g) { return !(excludeCrystals && isCrystal(g.itemId)); });
    if (!ings.length) return { cost: 0, rows: [], na: [], batches: batches, made: batches * (r.yield || 1) };
    var lst = await Universalis.fetchListings(scope, ings.map(function (g) { return g.itemId; }), { listings: LISTINGS_CAP });
    var cost = 0, rows = [], na = [];
    ings.forEach(function (g) {
      var it = itemById.get(g.itemId);
      var need = batches * g.qty;
      var d = lst && lst.items ? lst.items[g.itemId] : null;
      var rec = d ? { listings: d.listings || [], upload: d.lastUploadTime || 0, cap: LISTINGS_CAP } : null;
      var q = rec ? quoteBuy(rec, g.itemId, need, false) : null;   // 材料是買的 → 含買方稅
      if (q) cost += q.total; else na.push(it ? it.name : '#' + g.itemId);
      rows.push({ id: g.itemId, name: it ? it.name : '#' + g.itemId, need: need, q: q, marketable: !!(it && it.marketable) });
    });
    return { cost: cost, rows: rows, na: na, batches: batches, made: batches * (r.yield || 1) };
  }

  // cost 進來時**已含買方稅**（quoteBuy）；這裡只處理賣方那一側。
  function profitHtml(sellUnit, qty, cost, na, velocity, hqLabel, made, sellWhere) {
    var gross = sellUnit * qty;
    var tax = gross * taxSell;
    var net = gross - tax - cost;
    var rate = cost > 0 ? (net / cost) : null;
    var days = velocity > 0 ? (qty / velocity) : null;
    // 正負值除了顏色一定要帶符號與文字，不可只靠紅綠（color-not-only）
    var sign = net > 0 ? '＋' : net < 0 ? '−' : '';
    var cls = net > 0 ? 'good' : net < 0 ? 'bad' : '';
    var arrow = net > 0 ? '▲' : net < 0 ? '▼' : '＝';
    return '<div class="profit-grid">' +
      '<div class="pf"><span class="pf-l">售出 ' + qty + ' 個（' + hqLabel + '）' +
        (sellWhere ? ' <span class="tag world">' + esc(sellWhere) + '</span>' : '') + '</span><span class="pf-v">' + fmt(gross) + ' G</span></div>' +
      (taxSell > 0 ? '<div class="pf"><span class="pf-l">賣方交易稅 ' + pctTxt(taxSell) + '</span><span class="pf-v bad">−' + fmt(tax) + ' G</span></div>' : '') +
      '<div class="pf"><span class="pf-l">材料成本' + (taxBuy > 0 ? '（已含買方稅 ' + pctTxt(taxBuy) + '）' : '') +
        (na.length ? '（缺 ' + na.length + ' 項報價）' : '') + '</span><span class="pf-v bad">−' + fmt(cost) + ' G</span></div>' +
      '<div class="pf pf-net"><span class="pf-l">淨利</span><span class="pf-v ' + cls + '">' + arrow + ' ' + sign + fmt(Math.abs(net)) + ' G' +
        (rate != null ? ' <small>（利潤率 ' + (rate >= 0 ? '＋' : '−') + Math.abs(Math.round(rate * 100)) + '%）</small>' : '') + '</span></div>' +
      '</div>' +
      '<div class="pf-liq">' +
      (velocity > 0
        ? '每日成交 <b>' + (Math.round(velocity * 10) / 10) + '</b> 件　·　賣完約需 <b>' +
          (days < 1 ? '不到 1' : Math.ceil(days)) + '</b> 天' +
          (days > 14 ? ' <span class="flag warn">△ 流動性低</span>' : '')
        : '<span class="flag warn">△ 近期無成交紀錄，可能賣不掉</span>') +
      '</div>' +
      // 只留會改變判斷的那一句（成本被低估），其餘方法論說明拿掉——
      // 「成本以第一層直接材料計」這種前提放在程式註解與文件裡就好
      (na.length ? '<div class="note"><span class="flag warn">△ 缺 ' + na.length + ' 項材料報價</span>成本被低估：' +
        esc(na.slice(0, 3).join('、')) + (na.length > 3 ? ' 等' : '') + '</div>' : '');
  }

  /* ===================== 收藏標示（2026-12-14，第八輪 ①）=====================
     這件是收藏品時（坐騎笛、樂譜、寵物道具、幻卡…），物品詳情的標題下多一行「你有沒有」，連到那一格。
     對照表 data/collection-items.json 由 scripts/build-collection-items.mjs 走共用的
     collection-owners.mjs 產生（只收台服已開放的格）；進度一律經 CollectionOwned 讀，不自己拼 localStorage。
     第一次打開詳情才載（gzip 12KB），之後共用同一個 Promise。載不到就不顯示這一行——
     這行是附加資訊，不顯示不等於宣稱「不是收藏品」。
     一件道具解鎖好幾格（只有表情，9 件）時鍵是陣列：全標了＝已有、標了一部分照實講幾個，連到第一格。 */
  var collItemsP = null;
  function loadCollItems() {
    if (!collItemsP) {
      collItemsP = fetch('../../data/collection-items.json')
        .then(function (r) { return r.ok ? r.json() : null; })
        .catch(function () { return null; });
    }
    return collItemsP;
  }
  async function renderColl(id) {
    var J = await loadCollItems();
    if (currentDetailId !== id) return;
    var el = document.getElementById('dColl');
    if (!el) return;
    var r = J && J.items && J.items[id];
    var c = r && J.cols[r[0]];
    if (!c) { el.hidden = true; el.innerHTML = ''; return; }
    var keys = Array.isArray(r[1]) ? r[1] : [r[1]];
    var owned = window.CollectionOwned ? window.CollectionOwned.read(c.sk) : new Set();
    var n = keys.filter(function (k) { return owned.has(String(k)); }).length;
    var have = n === keys.length;
    var many = keys.length > 1 ? '（這件解鎖 ' + keys.length + ' 個' + esc(c.lb) + '）' : '';
    var link = '<a href="../../' + esc(c.p) + '?id=' + encodeURIComponent(keys[0]) + '" title="到' + esc(c.lb) + '頁看這一格">' +
      (have ? '看那一格 →' : '到' + esc(c.lb) + '頁標記 →') + '</a>';
    el.className = 'detail-coll' + (have ? ' have' : '');
    el.innerHTML = have
      ? '<span><span class="ck">✓</span> ' + esc(c.lb) + '收藏品・已有' + many + '</span>' + link
      : n > 0
        ? '<span>🧩 ' + esc(c.lb) + '收藏品・這件解鎖 ' + keys.length + ' 個' + esc(c.lb) + '，你標了 <b>' + n + '</b> 個</span>' + link
        : '<span>🧩 ' + esc(c.lb) + '收藏品・<b>你還沒有</b>' + many + '</span>' + link;
    el.hidden = false;
  }
  // 從收藏頁標完按上一頁回來（bfcache 不會重跑程式）、或另一個分頁改了進度，只重畫這一行
  window.addEventListener('pageshow', function (e) { if (e.persisted && currentDetailId) renderColl(currentDetailId); });
  window.addEventListener('storage', function (e) {
    if (currentDetailId && (!e.key || /^ffxiv_.*_owned$/.test(e.key))) renderColl(currentDetailId);
  });

  // ── 物品頁 ──────────────────────────────────────────────────────────
  // 重點直接攤開（節點視窗窄，才用摺疊）：NQ／HQ 並排、每個伺服器各自的最低價、在架、買 N 個多少、走勢、做了賺不賺
  var detailDraw = null;             // 目前這件的行情區怎麼重畫
  var listAll = false;               // 在架明細：先列幾筆，按了才全部
  var LIST_SHOW = 8;

  function sideOf(M, hq) {
    var s = (M.agg && M.agg[hq ? 'hq' : 'nq']) || {}, at = function (k) { var p = s[k]; return p && (p.dc || p.world) || null; };
    var rows = ((M.lst && M.lst.listings) || []).filter(function (l) { return !!l.hq === hq; });
    var low = at('minListing');
    return { low: low, avg: at('averageSalePrice'), vel: at('dailySaleVelocity'), n: rows.length, any: !!(low || at('averageSalePrice') || rows.length) };
  }

  function tileHtml(M, hq) {
    var s = sideOf(M, hq), on = detailHq === hq;
    return '<button type="button" class="d-tile' + (on ? ' active' : '') + '" data-hq="' + (hq ? 1 : 0) + '" aria-pressed="' + on + '">' +
      '<span class="d-q">' + (hq ? 'HQ' : 'NQ') + '</span>' +
      '<span class="d-price">' + (s.low ? '<b>' + fmt(s.low.price) + '</b> G' : '<b class="none">沒人在賣</b>') + '</span>' +
      '<span class="d-at">' + (s.low ? '最低在 ' + esc(s.low.worldId ? Universalis.worldName(s.low.worldId) : scopeLabel()) : '&nbsp;') + '</span>' +
      '<span class="d-more"><span>近期成交均價 <b>' + (s.avg ? fmt(s.avg.price) : '—') + '</b></span><span>每日賣出 <b>' + (s.vel && s.vel.quantity ? round1(s.vel.quantity) : '—') + '</b> 件</span></span></button>';
  }

  // 跨服比價：每個伺服器自己的最低價，便宜的排前面
  function worldTableHtml(M) {
    var L = ((M.lst && M.lst.listings) || []), up = (M.lst && M.lst.worldUploadTimes) || {}, cut = L.length >= DETAIL_CAP;
    var rows = Object.keys(Universalis.WORLDS).map(function (w) {
      var nm = Universalis.WORLDS[w], mine = L.filter(function (l) { return !!l.hq === detailHq && (l.worldName === nm || String(l.worldID) === w); });
      var lo = mine.reduce(function (a, l) { return !a || l.pricePerUnit < a.pricePerUnit ? l : a; }, null);
      return { w: w, nm: nm, lo: lo, n: mine.reduce(function (a, l) { return a + l.quantity; }, 0), up: up[w] };
    }).sort(function (a, b) { return (a.lo ? a.lo.pricePerUnit : Infinity) - (b.lo ? b.lo.pricePerUnit : Infinity) || a.w - b.w; });
    return '<table class="listings"><thead><tr><th>伺服器</th><th class="num">最低單價</th><th class="num">在架總數</th><th class="num">行情</th></tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr' + (r.lo ? '' : ' class="cg-noprice"') + '><td><span class="tag world">' + esc(r.nm) + '</span>' + (homeWorld != null && String(homeWorld) === r.w ? ' <span class="plan-of">我的伺服器</span>' : '') + '</td>' +
          '<td class="num">' + (r.lo ? '<b>' + fmt(r.lo.pricePerUnit) + '</b>' + (r.lo.quantity > 1 ? ' <span class="plan-of">×' + r.lo.quantity + '</span>' : '') : cut ? '不在最便宜的 ' + DETAIL_CAP + ' 筆裡' : '沒人在賣') + '</td>' +
          '<td class="num">' + (r.lo ? fmt(r.n) + (cut ? '＋' : '') : '—') + '</td>' +
          '<td class="num plan-of">' + (r.up ? esc(Universalis.fmtAge(r.up)) : '—') + '</td></tr>';
      }).join('') + '</tbody></table>';
  }

  function sec(title, note, body) { return '<section class="d-sec"><h3>' + title + (note ? ' <small>' + note + '</small>' : '') + '</h3>' + body + '</section>'; }

  function pagePanelHtml(id, M) {
    var q = detailHq ? 'HQ' : 'NQ', q1 = M.rec ? quoteFrom(M.rec, id, 1, detailHq) : null;
    var rows = ((M.lst && M.lst.listings) || []).filter(function (l) { return !!l.hq === detailHq; });
    var both = sideOf(M, true).any;       // 沒有 HQ 的東西（素材、水晶…）只畫一格
    return '<div class="d-tiles' + (both ? '' : ' one') + '" id="dHqSeg" role="group" aria-label="看哪一種品質">' + tileHtml(M, false) + (both ? tileHtml(M, true) : '') + '</div>' +
      '<div class="d-fresh">' + freshBadge(M.rec) + (both ? '<span>下面都是 ' + q + '，按上面的格子切換</span>' : '') + '</div>' +
      '<div class="d-cols"><div>' +
        sec('各伺服器最低價', q, worldTableHtml(M)) +
        sec('在架明細', q + '，' + rows.length + ' 筆', listingsTable(M.lst, listAll ? rows.length : LIST_SHOW) +
          (rows.length > LIST_SHOW ? '<button type="button" class="btn d-all" data-listall aria-expanded="' + listAll + '">' + (listAll ? '▴ 只看前 ' + LIST_SHOW + ' 筆' : '▾ 看全部 ' + rows.length + ' 筆') + '</button>' : '')) +
      '</div><div>' +
        sec('買多少個要多少錢', '含稅，從最便宜的往上買', '<div class="fold-row">' + bulkCalcHtml(id, M.rec) + '</div><div class="fold-row">' + overrideRowHtml(id) + '</div>') +
        sec('價格走勢', '近 30 日成交', historyHtml(M.hist, q1 ? q1.minUnit : null, detailHq, nameOf(id))) +
        (recipesByItem && recipesByItem.has(id) ? sec('自己做來賣', homeWorld == null ? '' : '賣在' + esc(homeLabel()), '<div id="dProfit"><div class="loading">計算材料成本中…</div></div>') : '') +
      '</div></div>';
  }

  async function showDetail(id) {
    var it = itemById.get(id);
    if (!it) { closeDetail(); return; }   // 連結的物品台服沒有：回到搜尋畫面，不要停在「載入中」
    currentDetailId = id; listAll = false; detailDraw = null;
    remember(id);
    var box = $('#itemDetail');
    $('#tab-search').classList.add('has-detail');
    box.innerHTML =
      '<button type="button" class="btn d-back" data-back>← 回到搜尋</button>' +
      '<div class="detail-head">' +
      '<img class="item-icon" src="' + iconUrl(it) + '" alt="" onerror="this.style.visibility=\'hidden\'">' +
      '<div class="d-id"><h2 class="detail-title">' + esc(it.name) + ' ' + copyBtn(it.name) + '</h2>' +
      '<div class="detail-sub">' + esc(it.category || '') + (it.marketable ? '' : ' · 不可交易') + '<span id="dJobs"></span></div>' +
      '<div class="detail-coll" id="dColl" hidden></div></div>' +
      '<div class="d-acts">' + qtyAddHtml(id) + '<span id="dSim"></span></div></div>' +
      (it.marketable ? '<div id="dMarket"><div class="loading">查詢市場資料中…</div></div>' : '') +
      '<div class="d-info"><div id="dSrc"></div><div id="dRecipe"></div><div id="dUses"></div></div>' + xlHtml(it);
    bindQtyAdd(box, id);
    renderColl(id);
    // 怎麼拿、能做什麼跟行情無關：查價失敗也要看得到
    renderSources($('#dSrc'), id, true);
    renderUses($('#dUses'), id);
    ensureRecipes().then(function () {
      if (currentDetailId !== id) return;
      $('#dJobs').innerHTML = craftJobsHtml(id);
      $('#dSim').innerHTML = simUrl(id) ? '<a class="btn" href="' + simUrl(id) + '" target="_blank" rel="noopener" aria-label="用製作模擬器試做這個配方，另開分頁">🔨 試做 ↗</a>' : '';
      $('#dRecipe').innerHTML = nmRecipeSection(id, true);
      bindFolds($('#dRecipe'));
    }).catch(function () {});
    if (!it.marketable) return;

    var got = await Promise.all([fetchItemMarket(id), ensureRecipes().catch(function () {})]), M = got[0];
    var mk = $('#dMarket');
    if (currentDetailId !== id || !mk) return;    // 期間換了物品
    if (!M.ok) {
      mk.innerHTML = '<div class="error">暫時連不上 Universalis，查不到價格。<button type="button" class="btn" data-again>↻ 重試</button></div>';
      return;
    }
    lastUpload = (M.rec && M.rec.upload) || lastUpload;
    renderUpdateTime();
    // 上一件看的是 HQ，這一件可能根本沒有 HQ；反過來只有 HQ 在賣的，也不要停在空的 NQ
    if (detailHq ? !sideOf(M, true).any : (!sideOf(M, false).n && sideOf(M, true).n > 0)) detailHq = !detailHq;
    detailDraw = function () { mk.innerHTML = pagePanelHtml(id, M); bindMarketPanel(mk, id, M, 'd', detailDraw); };
    detailDraw();
  }

  // 面板 id 要帶前綴：單品詳情與節點視窗可能同時存在於 DOM，
  // 兩邊用同一組 id 會讓 querySelector 抓錯人。
  // 可折疊區塊。**摘要那一行本身就要是資訊**——多數情況看摘要就夠了，
  // 展開只是為了看細節。單純把東西藏起來不算解決資訊過載，只是換個地方塞。
  // 展開狀態記在 localStorage：習慣看在架明細的人展開一次就一直開著。
  function foldHtml(key, title, summary, body, forceOpen) {
    var open = forceOpen || panelOpen[key];
    return '<details class="fold"' + (open ? ' open' : '') + ' data-fold="' + key + '">' +
      '<summary><span class="fold-t">' + title + '</span>' +
      '<span class="fold-s">' + (summary || '') + '</span></summary>' +
      '<div class="fold-b">' + body + '</div></details>';
  }

  function marketPanelHtml(id, M, pfx) {
    var it = itemById.get(id);
    var nm = it ? it.name : '#' + id;
    var q1 = M.rec ? quoteFrom(M.rec, id, 1, detailHq) : null;
    var curUnit = q1 ? q1.minUnit : null;
    var qlab = detailHq ? 'HQ' : 'NQ';

    // 一排數字只留三個：目前品質的最低價、近期成交均價、每日銷量。
    // 原本 NQ／HQ 兩張最低價卡跟下面的 NQ/HQ 切換講同一件事，重複又佔位；
    // 資料新鮮度改成標題列的小徽章，它是個附註，不值得一整張卡。
    var html = '<div class="quality-row">' +
      '<span class="seg" id="' + pfx + 'HqSeg" role="group" aria-label="品質">' +
      '<button data-hq="0" class="' + (detailHq ? '' : 'active') + '" aria-pressed="' + !detailHq + '">NQ</button>' +
      '<button data-hq="1" class="' + (detailHq ? 'active' : '') + '" aria-pressed="' + detailHq + '">HQ</button></span>' +
      freshBadge(M.rec) + '</div>';

    html += '<div class="stat-grid">' +
      statCheapest(M.agg, detailHq) + statAvg(M.agg, detailHq) + statVelocity(M.agg, detailHq) + '</div>';

    // ── 以下全部折疊，摘要行帶出關鍵數字 ──
    var hs = histSummary(M.hist, curUnit, detailHq);
    html += foldHtml('hist', '📈 價格走勢', hs, historyHtml(M.hist, curUnit, detailHq, nm));

    // 摘要只在「有東西可講」時才給（自訂價已設定）。標題本身就說明了這區在做什麼，
    // 再補一句「算買 N 個的實付金額」只是把標題換句話再講一次。
    html += foldHtml('calc', '🧮 買量試算 / 自訂買價',
      ovrOf(id) != null ? '已自訂 ' + fmt(ovrOf(id)) + ' G' : '',
      '<div class="fold-row">' + bulkCalcHtml(id, M.rec) + '</div>' +
      '<div class="fold-row">' + overrideRowHtml(id) + '</div>');

    if (recipesByItem && recipesByItem.has(id)) {
      html += foldHtml('profit', '💰 製作利潤', '<span id="' + pfx + 'ProfitSum">計算中…</span>',
        '<div id="' + pfx + 'Profit"><div class="loading">計算材料成本中…</div></div>');
    }

    html += '<div id="' + pfx + 'Src"></div>';

    var rows = ((M.lst && M.lst.listings) || []).filter(function (l) { return detailHq ? l.hq : !l.hq; });
    html += foldHtml('listings', '📋 在架明細',
      rows.length ? rows.length + ' 筆 ' + qlab + ' 在架' : '目前沒有 ' + qlab + ' 在架',
      listingsTable(M.lst));
    return html;
  }

  // 折疊狀態持久化：常看在架明細的人展開一次就一直開著，不必每開一個物品都點。
  // ⚠ details 的 toggle 事件**不會冒泡**，不能用事件委派，只能逐個掛；
  //    面板分兩段渲染（配方立刻、行情等 API 回來），所以兩處都要呼叫，用旗標防重複。
  function bindFolds(root) {
    if (!root) return;
    root.querySelectorAll('details.fold[data-fold]').forEach(function (d) {
      if (d.dataset.foldBound) return;
      d.dataset.foldBound = '1';
      d.addEventListener('toggle', function () {
        panelOpen[d.getAttribute('data-fold')] = d.open;
        savePanelOpen();
      });
    });
  }

  function bindMarketPanel(root, id, M, pfx, rerender) {
    bindFolds(root);
    var seg = $('#' + pfx + 'HqSeg', root);
    if (seg) seg.querySelectorAll('button').forEach(function (b) {
      b.addEventListener('click', function () { detailHq = b.getAttribute('data-hq') === '1'; rerender(); });
    });
    // 批量試算：邊打邊算（純本地運算，不碰網路），只重繪那一塊
    var bulk = root.querySelector('input[data-bulk="' + id + '"]');
    if (bulk) bulk.addEventListener('input', function () {
      var v = Math.max(1, Math.min(9999, parseInt(bulk.value, 10) || 1));
      bulkQty[id] = v;
      var boxEl = bulk.closest('.fold-row');
      if (boxEl) {
        boxEl.innerHTML = bulkCalcHtml(id, M.rec);
        // 只 focus，不要 setSelectionRange——type=number 不支援選取範圍，
        // 呼叫會丟 InvalidStateError（實測會噴 console error）
        var again = boxEl.querySelector('input[data-bulk="' + id + '"]');
        if (again) again.focus();
        bindMarketPanel(root, id, M, pfx, rerender);
      }
    });
    // 自訂實際買價
    var ovr = root.querySelector('input[data-ovr="' + id + '"]');
    if (ovr) ovr.addEventListener('change', function () {
      var v = parseInt(ovr.value, 10);
      if (isFinite(v) && v > 0) priceOverride[id] = v; else delete priceOverride[id];
      savePovr();
      if ($('#tab-craft').classList.contains('active')) renderCraft();
    });
    var ovrClr = root.querySelector('[data-ovrclr="' + id + '"]');
    if (ovrClr) ovrClr.addEventListener('click', function () {
      delete priceOverride[id]; savePovr(); rerender();
      if ($('#tab-craft').classList.contains('active')) renderCraft();
    });

    // 利潤與取得方式都要再打一次資料，放在面板畫出來之後跑（漸進式，不擋主要內容）
    var pf = $('#' + pfx + 'Profit', root);
    if (pf) renderProfit(pf, id, M, $('#' + pfx + 'ProfitSum', root));
    var sc = $('#' + pfx + 'Src', root);
    if (sc) renderSources(sc, id);
  }

  async function renderProfit(el, id, M, sumEl) {
    var setSum = function (t) { if (sumEl) sumEl.innerHTML = t; };
    var it = itemById.get(id);
    var qty = Math.max(1, bulkQty[id] || 1);
    var r = recipesByItem.get(id);
    var made = r ? Math.ceil(qty / (r.yield || 1)) * (r.yield || 1) : qty;
    if (!it || !it.marketable) {
      el.innerHTML = '<div class="note">此物品不可交易，沒有售價可算。</div>';
      setSum('<span class="plan-of">不可交易</span>');
      return;
    }
    // 售價一定要看**自家伺服器**：M 是全 DC 的資料，拿它當售價等於拿別服的價，
    // 你掛不上去。沒設主伺服器就明講在用哪個範圍估。
    var sellRec = M.rec, sellAgg = M.agg, sellWhere = null;
    if (homeWorld != null) {
      var hm = await fetchItemMarketAt(id, homeWorld);
      sellRec = hm.rec; sellAgg = hm.agg; sellWhere = homeLabel();
    }
    // 售價取「目前最低價」——想賣掉就得跟這個價競爭，用成交均價會高估自己賣得掉的價。
    // 但自家伺服器沒人在架時，「沒有競爭者」本身就是答案，退用該服近期成交均價估。
    var side = sellAgg && sellAgg[detailHq ? 'hq' : 'nq'];
    var q1 = sellRec ? quoteFrom(sellRec, id, 1, detailHq) : null;
    var sellUnit = q1 ? q1.minUnit : null, noComp = false;
    if (sellUnit == null) {
      var ap = side && side.averageSalePrice, p = ap && (ap.world || ap.dc);
      if (p && p.price > 0) { sellUnit = p.price; noComp = true; }
    }
    if (sellUnit == null) {
      el.innerHTML = '<div class="note">' + esc(sellWhere || scopeLabel()) +
        ' 既沒有在架商品、也沒有近期成交紀錄，無從估算售價。</div>';
      setSum('<span class="plan-of">無從估價</span>');
      return;
    }
    var cost = await directCraftCost(id, qty);
    if (!cost) { el.innerHTML = '<div class="note">沒有配方。</div>'; setSum('<span class="plan-of">無配方</span>'); return; }
    var vq = side && side.dailySaleVelocity;
    var vel = vq && (vq.world || vq.dc) ? (vq.world || vq.dc).quantity : 0;
    // 摘要行直接給結論：折疊狀態下不必展開就知道這東西做了賺不賺
    var netPreview = sellUnit * made * (1 - taxSell) - cost.cost;
    setSum('<b class="' + (netPreview > 0 ? 'good' : netPreview < 0 ? 'bad' : '') + '">' +
      (netPreview > 0 ? '▲ ＋' : netPreview < 0 ? '▼ −' : '＝ ') + fmt(Math.abs(netPreview)) + ' G</b>' +
      '<span class="plan-of"> / ' + made + ' 個' + (noComp ? ' · 無競爭者' : '') + '</span>');
    el.innerHTML = profitHtml(sellUnit, made, cost.cost, cost.na, vel, detailHq ? 'HQ' : 'NQ', made, sellWhere) +
      (noComp ? '<div class="note"><span class="flag info" title="沒有競爭者，價格可以自己開；但也代表這裡的需求可能不高">ⓘ 無競爭者</span>' +
        esc(sellWhere || scopeLabel()) + '沒人在賣，售價用成交均價估</div>' : '') +
      (homeWorld == null ? '<div class="note"><span class="flag warn">△ 未設定我的伺服器</span>售價暫以全 DC 估算</div>' : '');
  }

  // 指定伺服器的行情（利潤試算的售價側用；不含 history，省一次請求）
  async function fetchItemMarketAt(id, worldId) {
    var r = await Promise.all([
      Universalis.fetchAggregated(worldId, [id]),
      Universalis.fetchListings(worldId, [id], { listings: LISTINGS_CAP })
    ]);
    var lstItem = r[1] && r[1].items ? r[1].items[id] : null;
    return {
      agg: r[0] && r[0].items ? r[0].items[id] : null,
      rec: lstItem ? { listings: lstItem.listings || [], upload: lstItem.lastUploadTime || 0, cap: LISTINGS_CAP } : null
    };
  }

  // 資料新鮮度：冷門素材可能是三週前的報價，跟熱門素材擺在一起卻長得一模一樣。
  // 但它只是個附註，不值得佔一整張數字卡——縮成標題列旁的小徽章。
  function freshBadge(rec) {
    if (!rec || !rec.upload) return '<span class="flag warn">△ 無上傳紀錄</span>';
    var stale = (Date.now() - rec.upload) > STALE_MS;
    var txt = Universalis.fmtAge(rec.upload);
    return stale
      ? '<span class="flag warn" title="超過 3 天沒人上傳，價格可能已經不準">△ 行情 ' + esc(txt) + '</span>'
      : '<span class="fresh-ok">行情 ' + esc(txt) + '</span>';
  }

  // 走勢的一行摘要（折疊狀態下就看得到結論，不必展開）
  function histSummary(histItem, curUnit, hq) {
    var st = priceStats(histItem, hq);
    if (!st) return '<span class="plan-of">近 30 日成交樣本不足</span>';
    if (curUnit == null) return '近 30 日中位 ' + fmt(st.median) + ' G';
    var p = st.pctOf(curUnit);
    var v = p >= 75 ? { t: '偏高', c: 'bad' } : p <= 25 ? { t: '偏低', c: 'good' } : { t: '中間帶', c: '' };
    return '近 30 日第 <b class="' + v.c + '">' + p + '</b> 百分位（' + v.t + '）';
  }

  // 標籤＋placeholder 已經把用途說完了（「我實際買到的單價」／「留空＝用市價」），
  // 不需要再補一句話解釋它會怎麼影響製作清單。
  function overrideRowHtml(id) {
    var v = ovrOf(id);
    return '<div class="bulk-row"><label for="ovr' + id + '">我實際買到的單價</label>' +
      // 不放 placeholder：數字框有上下箭頭、寬度又窄，字會被截成「留空＝用市」
      '<input type="number" id="ovr' + id + '" class="bulk-input wide" min="1" value="' + (v != null ? v : '') + '" data-ovr="' + id + '" title="留空＝使用市價">' +
      '<span>G</span>' +
      (v != null ? '<button type="button" class="btn" data-ovrclr="' + id + '">清除</button>' : '') +
      '<span class="plan-of">填了就用這個價算製作清單</span>' +
      '</div>';
  }

  function statCheapest(aggItem, hq) {
    var q = aggItem && aggItem[hq ? 'hq' : 'nq'];
    var ml = q && q.minListing && (q.minListing.dc || q.minListing.world);
    var label = (hq ? 'HQ' : 'NQ') + ' 最低價';
    if (!ml) return stat(label, '—', '無在架');
    var where = ml.worldId ? Universalis.worldName(ml.worldId) : scopeLabel();
    return stat(label, fmt(ml.price) + ' <small>G</small>', isDcMode() ? '@ ' + esc(where) : esc(scopeLabel()));
  }
  // 均價／銷量都跟著上方的 NQ/HQ 切換走——原本寫死看 NQ，切到 HQ 時
  // 三張卡有兩張還在講 NQ，數字彼此對不起來。
  function statAvg(aggItem, hq) {
    var s = aggItem && aggItem[hq ? 'hq' : 'nq'];
    var q = s && s.averageSalePrice;
    var p = q && (q.dc || q.world);
    return stat('近期成交均價', p ? fmt(p.price) + ' <small>G</small>' : '—', hq ? 'HQ' : 'NQ');
  }
  function statVelocity(aggItem, hq) {
    var s = aggItem && aggItem[hq ? 'hq' : 'nq'];
    var q = s && s.dailySaleVelocity;
    var p = q && (q.dc || q.world);
    return stat('每日銷量', p ? (Math.round(p.quantity * 10) / 10) + ' <small>件/日</small>' : '—', hq ? 'HQ' : 'NQ');
  }
  function stat(label, value, sub) {
    return '<div class="stat"><div class="label">' + label + '</div><div class="value">' + value + '</div>' +
      (sub ? '<div class="label" style="margin-top:2px">' + sub + '</div>' : '') + '</div>';
  }

  function listingsTable(lstItem, limit) {
    var all = (lstItem && lstItem.listings) || [];
    var rows = all.filter(function (l) { return detailHq ? l.hq : !l.hq; });
    if (!rows.length) {
      // 「這個品質沒有」跟「這個物品沒人賣」是兩回事——另一種品質有貨時要講，
      // 否則使用者看到空表會以為整個物品都買不到（上面的報價其實已經退回另一種）
      var other = all.length - rows.length;
      return '<div class="note">目前沒有 ' + (detailHq ? 'HQ' : 'NQ') + ' 在架商品。' +
        (other > 0 ? '（' + (detailHq ? 'NQ' : 'HQ') + ' 有 ' + other + ' 筆，按上方切換）' : '') + '</div>';
    }
    rows.sort(function (a, b) { return a.pricePerUnit - b.pricePerUnit; });
    var head = '<table class="listings"><thead><tr>' +
      (isDcMode() ? '<th>伺服器</th>' : '') +
      '<th class="num">單價</th><th class="num">數量</th><th class="num">總價</th><th>雇員</th></tr></thead><tbody>';
    var body = rows.slice(0, limit || 15).map(function (l) {
      return '<tr>' +
        (isDcMode() ? '<td><span class="tag world">' + esc(l.worldName || '') + '</span></td>' : '') +
        '<td class="num">' + fmt(l.pricePerUnit) + '</td>' +
        '<td class="num">' + l.quantity + '</td>' +
        '<td class="num">' + fmt(l.total) + '</td>' +
        '<td>' + esc(l.retainerName || '') + '</td></tr>';
    }).join('');
    return head + body + '</tbody></table>';
  }

  function qtyAddHtml(id) {
    return '<div class="qty-add"><label class="note" for="addQty">加進製作清單</label>' +
      '<input type="number" inputmode="numeric" id="addQty" min="1" max="9999" value="1">' +
      '<button type="button" class="btn primary" id="addBtn">＋ 加入</button></div>';
  }
  function bindQtyAdd(box, id) {
    var btn = $('#addBtn', box);
    if (!btn) return;
    btn.addEventListener('click', function () {
      var q = Math.max(1, parseInt($('#addQty', box).value, 10) || 1);
      addToCraft(id, q);
      btn.textContent = '✓ 已加入';
      setTimeout(function () { btn.textContent = '＋ 加入'; }, 1200);
    });
  }

  // ===================== 製作清單 =====================
  // 上限與「同一件就併起來」的規則只有這一份。回 'added'／'merged'，滿了回 ''
  function putCraft(id, qty) {
    var ex = craft.find(function (c) { return c.itemId === id; });
    if (ex) { ex.qty += qty; return 'merged'; }
    if (craft.length >= MAX_CRAFT_ITEMS) return '';
    craft.push({ itemId: id, qty: qty });
    return 'added';
  }
  function addToCraft(id, qty) {
    if (!putCraft(id, qty)) {
      notify('製作清單最多 ' + MAX_CRAFT_ITEMS + ' 件物品。\n請先移除部分項目，或另存後清空再加入。', 'err');
      return;
    }
    saveDraft(); updateCraftCount();
    if ($('#tab-craft').classList.contains('active')) renderCraft();
    return true;
  }
  // 一次加很多件：全部加完才存檔、重畫一次。逐件呼叫 addToCraft() 的話每加一件就整頁重算、重新查價一次
  function addManyToCraft(list) {
    var r = { added: 0, merged: 0, left: 0 };
    list.forEach(function (x) { r[putCraft(x.itemId, x.qty) || 'left']++; });
    if (r.added || r.merged) { saveDraft(); updateCraftCount(); renderCraft(); }
    return r;
  }
  /* ── 貼一份清單 ──────────────────────────────────────────────────────
     使用者從別處（配裝網站、攻略、朋友給的名單）複製一整段物品名貼進來。

     **為什麼不解析 xivgear／Etro 的連結**（`gearset-import-shopping` 原案）：
     兩邊的 API 都回 `Access-Control-Allow-Origin: *`，技術上讀得到；
     但本站沒有後端，而且**拿不到真的 gearset 去驗證回傳的欄位結構**
     （兩邊的列表 API 未登入都回空、repo 的檔案樹也讀不到）。
     照猜寫出來的解析器會在對方改格式時**安靜地匯入錯的裝備**——
     那比沒有這個功能糟。貼名稱反而通用：從哪裡複製來的都能用。

     查名走 `assets/js/item-names.js`（四語、256 片按需載入），
     **不要在這裡重寫 normalizeName／shardOf**（知識庫 §4.63）。
     ⚠ `lookupMany()` 回的是 `Map<原字串, {tw,lang}|null>`，給的是**台服名不是 id**，
     所以還要用本頁的 `items` 表把名字換成 itemId。 */
  function parsePasteLines(text) {
    var out = [];
    String(text || '').split(/\r?\n/).forEach(function (raw) {
      var line = raw.trim();
      if (!line) return;
      /* 常見貼法：「名稱 3」「名稱 ×3」「名稱 x3」「名稱×3」「3 名稱」。
         ⚠ **數量前面一定要有分隔符**（空白或 ×／x／*）。
         寫成 `[\s　]*(\d{1,3})$` 的話「物品 12345」會被拆成名稱「物品 12」＋數量 345——
         因為 `\d{1,3}` 只吃得下三位數，剩下的就黏回名稱裡了，而且畫面上看不出來。 */
      var qty = 1;
      var m = line.match(/(?:[\s　]+(?:[x×*][\s　]*)?|[x×*][\s　]*)(\d{1,3})[\s　]*$/);
      if (m && line.length > m[0].length) { qty = Math.max(1, +m[1]); line = line.slice(0, -m[0].length).trim(); }
      else {
        var m2 = line.match(/^(\d{1,3})[\s　]*[x×*]?[\s　]+/);
        if (m2) { qty = Math.max(1, +m2[1]); line = line.slice(m2[0].length).trim(); }
      }
      // 常見前綴：條列符號、HQ 標記
      line = line.replace(/^[-–—•*・]\s*/, '').replace(/\s*\(hq\)\s*$/i, '').trim();
      if (line) out.push({ name: line, qty: qty });
    });
    return out;
  }

  function importPasted() {
    var hint = $('#pasteHint');
    var rows = parsePasteLines($('#pasteText').value);
    if (!rows.length) { hint.textContent = '沒有可辨識的行。'; return; }
    if (!window.ItemNames) { hint.textContent = '查名模組沒載到，請重新整理頁面。'; return; }
    hint.textContent = '查名中…（' + rows.length + ' 行）';

    /* 名字 → itemId。先試四語查名拿到台服名，再用台服名對本頁的物品表。
       直接貼繁中名的人也走同一條路（查名表裡 tw 也是鍵），不必分兩套。 */
    var byName = new Map();
    for (var i = 0; i < items.length; i++) {
      var nm = ItemNames.normalizeName(items[i].name);
      if (nm && !byName.has(nm)) byName.set(nm, items[i].id);
    }

    ItemNames.lookupMany(rows.map(function (r) { return r.name; })).then(function (map) {
      var bad = [], list = [];
      rows.forEach(function (r) {
        var hit = map.get(r.name);
        // 查名表沒中時，直接拿原字串對本頁物品表（繁中名本來就對得上）
        var id = null;
        if (hit && hit.tw) id = byName.get(ItemNames.normalizeName(hit.tw)) || null;
        if (id == null) id = byName.get(ItemNames.normalizeName(r.name)) || null;
        if (id == null) { bad.push(r.name); return; }
        list.push({ itemId: id, qty: r.qty });
      });
      var res = addManyToCraft(list);
      var msg = [];
      if (res.added) msg.push('加入 ' + res.added + ' 件');
      if (res.merged) msg.push('併入既有 ' + res.merged + ' 件');
      if (res.left) msg.push('清單已滿（上限 ' + MAX_CRAFT_ITEMS + ' 件），還有 ' + res.left + ' 件沒加');
      /* **查不到的要逐行列出來。** 只說「有 N 件查不到」的話使用者不知道是哪幾行，
         也無從判斷是打錯字、台服未開放、還是本站沒收。 */
      if (bad.length) msg.push('<span class="paste-bad">查不到 ' + bad.length + ' 行：' +
        esc(bad.slice(0, 8).join('、')) + (bad.length > 8 ? ' 等' : '') + '</span>');
      hint.innerHTML = msg.join('　·　') || '沒有任何變化。';
      if (res.added || res.merged) { notify('已加入製作清單', 'ok'); }
    }).catch(function (e) {
      hint.textContent = '查名失敗：' + (e && e.message ? e.message : '不明錯誤');
    });
  }

  function removeFromCraft(id) {
    craft = craft.filter(function (c) { return c.itemId !== id; });
    delete gotMap[id]; delete bought[id]; saveGot(); saveBought();   // 這件的「做好了」跟著走，下次再加進來要從頭算
    saveDraft(); updateCraftCount(); renderCraft();
  }
  function setQty(id, qty, soon) {
    var ex = craft.find(function (c) { return c.itemId === id; });
    if (!ex) return;
    ex.qty = Math.min(9999, Math.max(1, qty)); saveDraft();
    if (soon) renderSoon(); else renderCraft();
  }
  function updateCraftCount() { $('#craftCount').textContent = craft.length; }

  // 收集樹中所有會用到的物品 id（含全展開的可製作中間物；省略水晶時跳過）
  function collectIds(id, set, depth) {
    if (excludeCrystals && isCrystal(id)) return;
    set.add(id);
    if (depth >= MAX_DEPTH) return;
    var r = recipesByItem.get(id);
    if (!r) return;
    for (var i = 0; i < r.ingredients.length; i++) collectIds(r.ingredients[i].itemId, set, depth + 1);
  }

  // ── 報價引擎 ────────────────────────────────────────────────────────
  //
  // ⚠ 這裡是本頁最容易算錯的地方，改動前請先讀完。
  //
  // 「買 N 個要多少錢」**不是**最低單價 × N。市場板最便宜那一筆常常只有 1～3 個，
  // 要買 118 個木棉木材時真正的花費是往上吃掉好幾筆掛單。用乘法會系統性低估，
  // 而且低估幅度隨數量放大——它正好是 optimal() 判「買 vs 做」的關鍵輸入，
  // 所以量越大越容易誤判成「買比較划算」。逐筆吃單的實作在 Universalis.fillQuote。
  //
  // 想要的品質優先序：逐物品覆寫（hqOverride）> 全域「成品用 HQ 價」（只對可製作
  // 的成品生效）> NQ。fillQuote 把它當偏好而非硬條件：想要的品質完全沒在架時
  // 退回另一種並回報 hqFallback，畫面要明講，不能靜默換掉。
  function wantHq(id) {
    var o = hqOverride[id];
    if (o === 'hq') return true;
    if (o === 'nq') return false;
    return !!(recipesByItem && recipesByItem.has(id) && hqProduct);
  }

  // 同一次渲染內同一個 (id, need) 會被問很多次（樹、合併層、彙總、統計各問一遍），
  // 逐筆吃單不像取最低價那麼廉價，故記憶化。價格或前提一變就整份清掉。
  var quoteCache = new Map();
  function clearQuoteCache() { quoteCache = new Map(); }

  // 低階版：資料由呼叫端給（單品面板拿的是自己剛抓的 listings，沒有進 priceMap）
  function quoteFrom(p, id, need, hqPref) {
    if (!p || !(need > 0)) return null;
    var q = Universalis.fillQuote(p, need, { hq: hqPref === undefined ? wantHq(id) : hqPref, cap: p.cap || LISTINGS_CAP });
    if (!q) return null;
    // 誘餌單：最低價那筆量太少，實際加權均價遠高於它。只標示，不改算法——
    // 算法本來就吃真實掛單，這個旗標是要解釋「為什麼單價跟市場板首頁看到的不一樣」。
    q.bait = q.minUnit > 0 && (q.unit / q.minUnit) >= BAIT_RATIO;
    q.upload = p.upload || 0;
    q.stale = !!(q.upload && (Date.now() - q.upload) > STALE_MS);
    q.override = false;
    return q;
  }

  // 「買」用這個（含 5% 交易稅）；「賣」直接用 quoteFrom，因為賣方收到的就是標價。
  function quoteBuy(rec, id, need, hqPref) { return addTax(quoteFrom(rec, id, need, hqPref), need); }

  // 買方要付的 5% 交易稅。市場板顯示的是未稅價，所以：
  //   單價欄維持未稅（對得上遊戲畫面，才好比對）
  //   小計／總額含稅（那才是實際會離開錢包的錢）
  // 像購物車一樣：品項標價未稅、結帳金額含稅。
  function addTax(q, need) {
    if (!q) return q;
    q.subtotal = q.total;                 // 未稅市價
    q.tax = q.subtotal * taxBuy;
    q.total = q.subtotal + q.tax;         // 實際付出
    q.unitTaxed = q.total / need;
    return q;                             // q.unit 仍是未稅加權均價，別動
  }

  function quote(id, need) {
    if (!(need > 0)) return null;
    // 自訂「我實際付的單價」一旦設定就完全取代市價（也繞過 HQ／掛單深度）。
    // 它是**實付價**，所以不再另外加稅。
    var ov = ovrOf(id);
    if (ov != null) {
      return { total: ov * need, subtotal: ov * need, tax: 0, unit: ov, unitTaxed: ov,
        minUnit: ov, minQty: need, lines: [], worlds: [],
        filled: need, short: 0, estimated: false, hqUsed: null, hqFallback: false,
        capped: false, bait: false, stale: false, upload: 0, override: true };
    }
    var p = priceMap.get(id);
    if (!p) return null;
    var k = id + ':' + need;
    if (quoteCache.has(k)) return quoteCache.get(k);
    var q = addTax(quoteFrom(p, id, need), need);
    if (q) {
      // 誘餌單：最低價那筆量太少，實際加權均價遠高於它。只標示，不改算法——
      // 算法本來就吃真實掛單，這個旗標是要解釋「為什麼單價跟市場板首頁看到的不一樣」。
      q.bait = q.minUnit > 0 && (q.unit / q.minUnit) >= BAIT_RATIO;
      q.upload = p.upload || 0;
      q.stale = !!(q.upload && (Date.now() - q.upload) > STALE_MS);
      q.override = false;
    }
    quoteCache.set(k, q || null);
    return q;
  }

  // 買 need 個的總價；買不到回 Infinity（呼叫端一律用 Infinity 表示「這條路走不通」）
  function costOf(id, need) {
    var it = itemById.get(id);
    if (!it || !it.marketable) return Infinity;
    var q = quote(id, need);
    var market = q ? q.total : Infinity;
    // NPC 直購封頂：買得到的話，成本不該超過「NPC 單價 × 數量」。
    // NPC 的庫存是無限的，所以這裡就是單純乘法（與市場板的 fillQuote 不同，§3.14）。
    var v = vendorOf(id);
    if (v && v.p * need < market) return v.p * need;
    return market;
  }
  /** 這筆成本是不是走 NPC 直購來的（給畫面標示用；封頂不能是隱形的）。 */
  function costViaVendor(id, need) {
    var v = vendorOf(id);
    if (!v) return null;
    var it = itemById.get(id);
    if (!it || !it.marketable) return null;
    var q = quote(id, need);
    return (v.p * need < (q ? q.total : Infinity)) ? v : null;
  }
  // 顯示用的市場最低單價（單買 1 個的價）。成本計算一律走 quote/costOf，不要用這個乘。
  function unitBuy(id) { var q = quote(id, 1); return q ? q.minUnit : null; }
  function usedHq(id) { var q = quote(id, 1); return !!(q && q.hqUsed === true); }
  // 買 need 個會跨到哪些伺服器（DC 模式下才有意義）；第一個＝最便宜那筆所在
  function buyWorlds(id, need) { var q = quote(id, need || 1); return q ? q.worlds : []; }
  function buyWorld(id) { var w = buyWorlds(id, 1); return w.length ? w[0] : null; }

  // ── 報價可信度徽章 ──────────────────────────────────────────────────
  // 分三級：danger＝這個數字可能根本不成立；warn＝數字能用但有前提；info＝補充。
  // 每一枚都帶文字，色只是加權——依無障礙準則 color-not-only，不可只用顏色表意。
  // 回傳 [{lv, short, text}]，short 給密集表格（配 title），text 給詳情。
  function quoteFlags(q, id) {
    if (!q) return [];
    var f = [];
    if (q.override) f.push({ lv: 'info', short: '自訂價', text: '使用你自訂的實際買價 ' + fmt(q.unit) + ' G，未參考市價' });
    if (q.short > 0) f.push({ lv: 'danger', short: '缺 ' + q.short, text: '在架量不足：整個陸行鳥 DC 只湊得到 ' + q.filled + ' 個，還差 ' + q.short + ' 個（差額以最貴那筆的單價估算）' });
    else if (q.estimated) f.push({ lv: 'warn', short: '部分估算', text: '需求量超出取樣的前 ' + LISTINGS_CAP + ' 筆掛單，超出部分以第 ' + LISTINGS_CAP + ' 便宜的單價估算，實際可能更貴' });
    if (q.hqFallback) f.push({ lv: 'warn', short: q.hqUsed ? '改用HQ' : '改用NQ', text: (q.hqUsed ? '沒有 NQ 在架，改用 HQ 報價' : '沒有 HQ 在架，改用 NQ 報價') + '——這不是你選的品質' });
    if (q.bait) f.push({ lv: 'warn', short: '最低價僅 ' + q.minQty, text: '最便宜那筆只有 ' + q.minQty + ' 個（單價 ' + fmt(q.minUnit) + ' G），買足數量的實際均價是 ' + fmt(q.unit) + ' G' });
    if (q.stale) f.push({ lv: 'warn', short: '行情 ' + Universalis.fmtAge(q.upload), text: '這筆行情是 ' + Universalis.fmtAge(q.upload) + '上傳的，可能已經不準' });
    if (q.worlds && q.worlds.length > 1) f.push({ lv: 'info', short: q.worlds.length + ' 服', text: '要湊足數量得跨 ' + q.worlds.length + ' 個伺服器：' + q.worlds.join('、') });
    return f;
  }
  function flagsHtml(q, id, compact) {
    var f = quoteFlags(q, id);
    if (!f.length) return '';
    // 一律包一層 .flag-run：多枚徽章之間靠 flex gap 撐開，不靠各自的 margin
    return '<span class="flag-run">' + f.map(function (x) {
      return '<span class="flag ' + x.lv + '" title="' + esc(x.text) + '">' +
        (x.lv === 'danger' ? '⚠ ' : x.lv === 'warn' ? '△ ' : 'ⓘ ') +
        esc(compact ? x.short : x.text) + '</span>';
    }).join('') + '</span>';
  }

  // 手上已有的存量池（Map<id, 還可分配的數量>），由 gotMap 建。
  function buildStockPool() {
    var m = new Map();
    Object.keys(gotMap).forEach(function (k) {
      var v = Math.floor(Number(gotMap[k]));
      if (isFinite(v) && v > 0) m.set(Number(k), v);
    });
    return m;
  }

  // 買 vs 做最佳化（省略水晶時材料不計入樹與成本）
  //
  // pool＝「手上已有」的存量，深度優先邊走邊扣。需求被存量蓋滿的節點收斂成
  // mode='have' 且**不再往下展開**——這就是「我已經有第一層材料，就不該再叫我去湊
  // 第二層」的實作。存量是全域的（同一物品出現在多處會依走訪順序先到先扣）。
  //
  // ⚠ 子節點要在 pool 的**複本**上試算：決定「直購」時整個子樹會被丟棄，
  //    若直接在本體上扣，那批存量就會被憑空吃掉。只有真的採自製才寫回。
  function optimal(id, qty, seen, depth, pool) {
    var it = itemById.get(id);
    var stock = pool.get(id) || 0;
    var have = Math.min(stock, qty);
    if (have > 0) pool.set(id, stock - have);
    var need = qty - have;
    var base = { id: id, qty: qty, have: have, need: need, marketable: !!(it && it.marketable) };
    if (need === 0) {
      return Object.assign(base, { leaf: true, mode: 'have', buy: 0, craft: Infinity, cost: 0, children: [] });
    }
    var buy = costOf(id, need);      // 逐筆吃掉掛單的真實總價，不是最低價 × need
    var r = recipesByItem.get(id);
    if (!r || (seen && seen.has(id)) || depth >= MAX_DEPTH) {
      return Object.assign(base, { leaf: true, mode: buy === Infinity ? 'na' : 'buy', buy: buy, craft: Infinity, cost: buy, children: [] });
    }
    var s2 = new Set(seen); s2.add(id);
    var batches = Math.ceil(need / (r.yield || 1));
    var ings = r.ingredients.filter(function (g) { return !(excludeCrystals && isCrystal(g.itemId)); });
    var sub = new Map(pool);
    var children = ings.map(function (ing) { return optimal(ing.itemId, batches * ing.qty, s2, depth + 1, sub); });
    var canCraft = children.every(function (c) { return c.cost !== Infinity; });
    var craftCost = canCraft ? children.reduce(function (a, c) { return a + c.cost; }, 0) : Infinity;
    var mode, cost;
    if (buy === Infinity && craftCost === Infinity) { mode = 'na'; cost = Infinity; }
    else if (buy <= craftCost) { mode = 'buy'; cost = buy; }
    else { mode = 'craft'; cost = craftCost; }
    if (mode !== 'buy') { pool.clear(); sub.forEach(function (v, k) { pool.set(k, v); }); }   // 子樹真的會做，才認列它扣掉的存量
    return Object.assign(base, { leaf: false, mode: mode, buy: buy, craft: craftCost, cost: cost, yield: r.yield, batches: batches, children: children });
  }

  // 目前計畫裡每個物品的**全計畫**合計需求：供「✓ 我有了」一次補滿所有分支，
  // 也用來提示「這一列只是其中一層，全部要幾個」。只走真的會做的分支
  // （決定直接買的節點，它的材料不在計畫裡，算進來會多補存量）。
  function indexPlan(n, idx) {
    var e = idx.get(n.id);
    if (!e) { e = { qty: 0, need: 0 }; idx.set(n.id, e); }
    e.qty += n.qty; e.need += n.need;
    activeChildren(n).forEach(function (c) { indexPlan(c, idx); });
    return idx;
  }

  // 逐物品的品質選擇。全域那個「成品用 HQ 價」是一刀切，但實務上同一份清單裡
  // 有的成品要 HQ（交件、裝備）、有的 NQ 就夠（自用消耗品），而且 7.x 之後很多
  // 素材根本沒有 HQ。「自動」＝跟隨全域開關。
  function hqSegHtml(id) {
    var o = hqOverride[id] || 'auto';
    var opt = [['auto', '自動'], ['nq', 'NQ'], ['hq', 'HQ']];
    return '<div class="hq-seg"><span class="seg" role="group" aria-label="' + esc(nameOf(id)) + ' 的品質選擇">' +
      opt.map(function (k) {
        return '<button data-hqo="' + id + '" data-hqv="' + k[0] + '"' + (o === k[0] ? ' class="active"' : '') +
          ' aria-pressed="' + (o === k[0]) + '">' + k[1] + '</button>';
      }).join('') + '</span></div>';
  }

  // ── 節點圖渲染 ──
  function nodeCardHtml(n, isRoot) {
    var it = itemById.get(n.id);
    var nm = it ? it.name : ('#' + n.id);
    var craftable = recipesByItem.has(n.id);
    var cls = (isRoot ? 'root' : (craftable ? 'prod' : 'mat')) + (n.mode === 'have' ? ' have' : '');
    // 單價按這個節點**實際要買的量**報（吃掉掛單後的加權均價），不是「最便宜那筆」——
    // 兩者差很多時 flagsHtml 會掛一枚「最低價僅 N 件」的徽章解釋落差。
    var q = n.need > 0 ? quote(n.id, n.need) : null;
    var world = q && q.worlds.length ? q.worlds[0] : null;
    var pr = n.mode === 'have'
      ? '<div class="pr done">✅ 已有</div>'
      : !q
        ? '<div class="pr none">' + (n.marketable ? '查無在架' : '不可交易') + '</div>'
        : ('<div class="pr">' + (q.hqUsed === true ? '<span class="hqb">HQ</span>' : '') + fmt(q.unit) + '</div>' +
           (isDcMode() && world ? '<div class="wd">' + esc(world) + (q.worlds.length > 1 ? ' +' + (q.worlds.length - 1) : '') + '</div>' : '') +
           (quoteFlags(q, n.id).length ? '<div class="node-flags">' + flagsHtml(q, n.id, true) + '</div>' : ''));
    // 每張卡都能直接標「我有了」——在樹上就地宣告，不必再回清單找
    var nTot = planIndex.get(n.id);
    var haveBtn = '<button class="node-have' + (n.need === 0 ? ' on' : '') + '" data-have="' + n.id + '" data-need="' + (nTot && nTot.need > 0 ? nTot.need : n.need) + '" title="標記為已有／取消">' +
      (n.need === 0 ? '✓ 已有' : (n.have > 0 ? '已有 ' + n.have + '/' + n.qty : '＋ 我有了')) + '</button>';
    var qtyBadge = '<span class="node-qty">' + n.qty + '</span>';
    return '<div class="node-card ' + cls + '" data-node="' + n.id + '" title="點擊查看詳情與上下游配方">' +
      qtyBadge +
      '<button type="button" class="node-copy" data-copy="' + esc(nm) + '" title="複製名稱" aria-label="複製名稱：' + esc(nm) + '">⧉</button>' +
      '<img class="ic" src="' + iconUrl(it) + '" alt="" loading="lazy" onerror="this.style.visibility=\'hidden\'">' +
      '<div class="nm" title="' + esc(nm) + '">' + esc(nm) + '</div>' + pr + haveBtn +
      '</div>';
  }

  function cmpBadgeHtml(n) {
    var prodLabel = (n.qty > 1 ? n.qty + '個成品' : '成品');
    if (n.buy === Infinity && n.craft === Infinity) return '<div class="cmp-badge cmp-na"><div class="l2">無法取得</div></div>';
    if (n.buy === Infinity) return '<div class="cmp-badge cmp-na"><div class="l1">成品無販售</div><div class="l2">採自製 ' + fmt(n.craft) + '</div></div>';
    if (n.craft === Infinity) return '<div class="cmp-badge cmp-buy"><div class="l1">材料缺市價</div><div class="l2">🛒 直購 ' + fmt(n.buy) + '</div></div>';
    if (n.mode === 'craft') return '<div class="cmp-badge cmp-craft"><div class="l1">材料 ' + fmt(n.craft) + '　vs　' + prodLabel + ' ' + fmt(n.buy) + '</div><div class="l2">✓ 自製省 ' + fmt(n.buy - n.craft) + '</div></div>';
    return '<div class="cmp-badge cmp-buy"><div class="l1">材料 ' + fmt(n.craft) + '　vs　' + prodLabel + ' ' + fmt(n.buy) + '</div><div class="l2">🛒 直購省 ' + fmt(n.craft - n.buy) + '</div></div>';
  }

  function rootBadgeHtml(n) {
    if (n.cost === Infinity) return '<div class="root-badge cmp-na"><div class="l1">以最優路線計算</div><div class="big">部分材料無市價</div></div>';
    var label = n.mode === 'craft' ? '自製最佳' : '直接購買最便宜';
    return '<div class="root-badge"><div class="l1">以最優路線計算（每項材料取買／製的較低價）</div><div class="big">✓ ' + label + '：' + fmt(n.cost) + ' G</div></div>';
  }

  function treeLi(n, isRoot) {
    var html = nodeCardHtml(n, isRoot);
    if (n.children && n.children.length) {
      var badge = isRoot ? rootBadgeHtml(n) : cmpBadgeHtml(n);
      var green = (n.mode === 'craft') ? ' green' : '';
      html += badge + '<ul class="children' + green + '">' + n.children.map(function (c) { return treeLi(c, false); }).join('') + '</ul>';
    }
    return '<li>' + html + '</li>';
  }

  // 共用：批次查價建 priceMap。
  // 存整份 listings（不只最低價），成本才算得出來——見 quote() 的說明。
  // 已經查過的 id 直接從 priceStore 取，勾「我有了」這類**只改計算前提**的操作
  // 就完全不碰網路，也不必重新 parse 一次回應。
  async function fetchPriceMap(ids) {
    var store = priceStore.get(scope);
    if (!store) { store = new Map(); priceStore.set(scope, store); }
    var missing = ids.filter(function (id) { return !store.has(id); });

    if (missing.length) {
      var lst = await Universalis.fetchListings(scope, missing, { listings: LISTINGS_CAP });
      priceFail = !(lst && lst.items);
      if (!priceFail) {
        lastUpload = lst.lastUploadTime || lastUpload;
        missing.forEach(function (id) {
          var d = lst.items[id];
          var nq = Universalis.minPrice(d, false), hq = Universalis.minPrice(d, true);
          store.set(id, {
            listings: (d && d.listings) || [],
            // 逐物品的上傳時間：整頁只顯示一個「最後更新」會讓冷門素材的
            // 三週前舊價看起來跟熱門素材一樣新鮮（見 staleBadge）
            upload: (d && d.lastUploadTime) || 0,
            cap: LISTINGS_CAP,
            nq: nq ? nq.pricePerUnit : null, nqWorld: nq ? nq.worldName : null,
            hq: hq ? hq.pricePerUnit : null, hqWorld: hq ? hq.worldName : null
          });
        });
      }
    } else priceFail = false;

    priceMap = new Map();
    ids.forEach(function (id) { if (store.has(id)) priceMap.set(id, store.get(id)); });
    clearQuoteCache();
    renderUpdateTime();
  }

  // 樹狀分析用：載入配方 + 查整棵樹所有材料價，回傳各需求物品的最省樹
  // 價格的 id 集合刻意**不看存量**（用全展開），這樣勾「已有」重算時
  // 不會因為集合變小而觸發新的查詢，也不會在取消勾選時缺價。
  async function prepareCraftData() {
    await ensureRecipes();
    var idset = new Set();
    craft.forEach(function (c) { collectIds(c.itemId, idset, 0); });
    await fetchPriceMap(Array.from(idset));
    var pool = buildStockPool();
    var trees = craft.map(function (c) { return optimal(c.itemId, c.qty, new Set(), 0, pool); });
    planIndex = new Map();
    trees.forEach(function (t) { indexPlan(t, planIndex); });
    return trees;
  }

  // ── 一站購足：8 個伺服器各自的採買總額 ──────────────────────────────
  //
  // 全DC 模式報的是「每一項各自的最低價」，但那些最低價散在 8 個服。為了省 2,000 G
  // 跑三個伺服器實務上不划算，畫面卻從來沒提過這個代價。這裡把「只在某一個伺服器
  // 買齊」的總額算出來排排站，讓使用者自己權衡。
  //
  // 每個世界都要單獨查價（不能拿 DC 前 N 筆去篩世界——DC 的前 30 筆裡可能只有 2 筆
  // 屬於泰坦，但泰坦自己可能還有 28 筆沒被取樣到，篩出來的數字會假性偏貴）。
  // 因此是 8 次請求，只在使用者按下按鈕時才跑。

  // 這份計畫的採買總額。缺料只影響那一件，不讓整份預算塌成 0。
  function planBuyTotal(trees) {
    var sum = 0, na = 0;
    (function walk(list) {
      list.forEach(function (n) {
        if (n.mode === 'have') return;
        if (n.mode === 'buy') { if (n.buy === Infinity) na++; else sum += n.buy; return; }
        var kids = n.children || [];
        if (!kids.length) { if (n.mode === 'na') na++; return; }
        walk(kids);
      });
    })(trees);
    return { sum: sum, na: na };
  }

  async function computeWorldCompare() {
    if (worldCompareBusy || !craft.length) return;
    worldCompareBusy = true;
    rerenderKeepScroll();
    try {
      await ensureRecipes();
      var idset = new Set();
      craft.forEach(function (c) { collectIds(c.itemId, idset, 0); });
      var ids = Array.from(idset);
      var res = [];
      var wids = Object.keys(Universalis.WORLDS);
      for (var i = 0; i < wids.length; i++) {
        var w = wids[i];
        var lst = await Universalis.fetchListings(w, ids, { listings: LISTINGS_CAP });
        var m = new Map();
        if (lst && lst.items) ids.forEach(function (id) {
          var d = lst.items[id];
          m.set(id, { listings: (d && d.listings) || [], upload: (d && d.lastUploadTime) || 0, cap: LISTINGS_CAP });
        });
        var savedMap = priceMap, savedCache = quoteCache;     // 一算完就還回去：等下一服的時候使用者還在打勾
        priceMap = m; clearQuoteCache();
        var trees = craft.map(function (c) { return optimal(c.itemId, c.qty, new Set(), 0, buildStockPool()); });
        var t = planBuyTotal(trees);
        priceMap = savedMap; quoteCache = savedCache;
        res.push({ id: Number(w), world: Universalis.WORLDS[w], sum: t.sum, na: t.na });
      }
      res.sort(function (a, b) {
        if (a.na !== b.na) return a.na - b.na;   // 缺料少的優先，其次才比價
        return a.sum - b.sum;
      });
      worldCompare = { sig: planSig(), rows: res };
    } catch (e) {
      worldCompare = { sig: planSig(), error: true };
    }
    worldCompareBusy = false;
    rerenderKeepScroll();
  }

  // 比較結果只對「當時那份計畫」有效。改數量、勾已有、換選項都會讓它失真，
  // 用簽章比對自動作廢，比在七八個地方各補一行 invalidate 可靠。
  function planSig() {
    return scope + '|' + craft.map(function (c) { return c.itemId + 'x' + c.qty; }).join(',') +
      '|' + JSON.stringify(gotMap) + '|' + (excludeCrystals ? 1 : 0) + '|' + (hqProduct ? 1 : 0) +
      '|' + JSON.stringify(hqOverride) + '|' + JSON.stringify(priceOverride);
  }

  function worldCompareHtml(trees) {
    if (!isDcMode()) return '';
    var head = '<div class="section-title">一站購足：只跑一個伺服器要多少</div>';
    if (worldCompareBusy) return head + '<div class="loading">逐一查詢 8 個伺服器的行情中…（每服一次請求，約需十幾秒）</div>';
    if (worldCompare && worldCompare.sig !== planSig()) worldCompare = null;
    if (!worldCompare) {
      // 按鈕文字已經說了它會做什麼，不必再用一段話重述一次
      return head + '<button class="btn primary" data-act="worldcmp">🧭 比較 8 個伺服器（各查一次，約十幾秒）</button>';
    }
    if (worldCompare.error) {
      return head + '<div class="error">查詢失敗，請稍後再試。</div><button class="btn" data-act="worldcmp">重試</button>';
    }
    var rows = worldCompare.rows;
    var base = planBuyTotal(trees).sum;   // 跨服分買的總額，當比較基準（跟上面各服同一種算法）
    var best = rows[0];
    return head +
      '<div class="note shop-hint">跨服分買共 <b>' + fmt(base) + ' G</b>。' +
      (best && best.sum > 0 ? '最省的單一伺服器是 <b>' + esc(best.world) + '</b>，多花 <b>' +
        fmt(Math.max(0, best.sum - base)) + ' G</b> 就能只跑一趟。' : '') + '</div>' +
      '<div class="shop-scroll"><table class="listings wc-table"><thead><tr>' +
      '<th>伺服器</th><th class="num">一站購足總額</th><th class="num">比跨服多花</th><th>備註</th>' +
      '</tr></thead><tbody>' +
      rows.map(function (r, i) {
        var diff = r.sum - base;
        return '<tr' + (i === 0 ? ' class="wc-best"' : '') + '>' +
          '<td><span class="tag world">' + esc(r.world) + '</span>' + (i === 0 ? ' <span class="flag info">★ 最省</span>' : '') + '</td>' +
          '<td class="num">' + fmt(r.sum) + '</td>' +
          '<td class="num ' + (diff > 0 ? 'delta-bad' : diff < 0 ? 'delta-good' : '') + '">' +
            (diff === 0 ? '持平' : (diff > 0 ? '＋' : '−') + fmt(Math.abs(diff))) + '</td>' +
          '<td>' + (r.na ? '<span class="flag warn">△ ' + r.na + ' 項此服買不到</span>' : '<span class="plan-of">全部買得到</span>') + '</td>' +
          '</tr>';
      }).join('') + '</tbody></table></div>' +
      '<button class="btn" data-act="worldcmp">↻ 重新比較</button>';
  }

  // 合併樹的虛擬總根卡（顯示整份清單的智慧最省總成本）
  function grandRootCardHtml(T) {
    var allNa = T.na === craft.length, save = T.buyAllOk && !T.na ? T.buyAll - T.best : 0;
    return '<div class="node-card grand-root">' +
      '<div class="nm">📋 製作清單（' + craft.length + ' 項）</div>' +
      '<div class="pr">' + (allNa ? '—' : fmt(T.best)) + '</div>' +
      '<div class="wd">最省總成本' + (T.na && !allNa ? '（有 ' + T.na + ' 件湊不齊價格，沒算進來）' : '') + (save > 0 ? '　比全買成品省 ' + fmt(save) + ' G' : '') + '</div>' +
      '</div>';
  }

  function legendHtml() {
    return '<div class="legend">' +
      '<span><span class="sw sw-root"></span>最終成品</span>' +
      '<span><span class="sw sw-prod"></span>可製作中間物</span>' +
      '<span><span class="sw sw-mat"></span>基礎素材</span>' +
      '<span><span class="sw-line"></span>綠線＝該層自製較省</span>' +
      '<span>價格＝NQ最低　HQ＝HQ最低　⧉＝複製名稱　·　點節點看詳情/配方</span>' +
      '</div>';
  }

  // ── 製作計畫清單（縮排可折疊的樹狀表格）──────────────────────────────
  //
  // 為什麼不是「攤平成一張表、再依層級分組」：每個節點各自比買／做，樹本來就不會
  // 齊頭停在同一層，攤平後「第 1 層原料」與「第 3 層原料」變成平行的兩堆，看不出
  // 誰是誰的材料；更糟的是**計畫中要自己做的中間物根本不會出現**（它不是 buy 節點），
  // 於是「我已經有第一層材料了」在畫面上無處可表達，只能被迫去勾第二層。
  //
  // 改成保留樹的形狀：一列一個節點、縮排＋導引線表示上下層、每列都能勾「已有」。
  // 勾了就 mode='have'、整個子樹從計畫消失（見 optimal 的 pool）。
  // 設計依據（ui-ux-pro-max）：階層 >3 層不適用 treemap／sunburst（無障礙 C），
  // 應以可折疊縮排表格為主檢視、圖形樹為輔；層級要靠縮排與間距表達而非只靠顏色。
  // 計畫「實際會做」的分支：買到就停（含做不出來的 na——底下買得到的仍要列）。
  // 項數、金額、採買彙總、存量分配都只認這個，否則會叫人去買用不到的東西。
  function activeChildren(n) {
    return (n.mode === 'craft' || n.mode === 'na') ? (n.children || []) : [];
  }
  // 畫面上「可以展開來看」的下層：決定買的節點也照樣列出它的材料（預設收起）。
  // 這不只是資訊——手上若已經有那些料，標記已有後自製成本會降，
  // 那一列就會自己從「買」翻成「做」。已標記為手上有的節點例外（都有了，底下不重要）。
  function displayChildren(n) {
    return n.mode === 'have' ? [] : (n.children || []);
  }
  function nameOf(id) { var it = itemById.get(id); return it ? it.name : ('#' + id); }

  // 同一層的相同物品合併成一列。不合併的話，一種料被兩個成品（或兩個中間物）用到
  // 就會拆成兩列各報各的數，根本看不出「總共要幾個」。
  // entries: [{ n: 計畫節點, parentName: 上游名稱 }]，回傳合併後的節點陣列。
  // active＝這一列真的要備（上游沒有任何一層是「直接買」）。false 的列照樣顯示，
  // 只是不計入項數／金額／採買彙總。
  // ⚠ active 必須逐個 occurrence 判斷再取聯集，不能整層共用一個旗標：同一種料
  //    可能在 A 成品底下是真的要備、在 B 成品底下卻因為上層改用買的而只是參考。
  function mergeLevel(entries) {
    var byId = new Map();
    entries.forEach(function (x) {
      var n = x.n;
      var e = byId.get(n.id);
      if (!e) { e = { id: n.id, qty: 0, have: 0, need: 0, batches: 0, active: false, kids: [], modes: new Set(), parents: new Set() }; byId.set(n.id, e); }
      e.qty += n.qty; e.have += n.have; e.need += n.need; e.batches += n.batches || 0;
      e.modes.add(n.mode);
      if (x.active) e.active = true;
      if (x.parentName) e.parents.add(x.parentName);
      var childActive = x.active && (n.mode === 'craft' || n.mode === 'na');
      displayChildren(n).forEach(function (c) { e.kids.push({ n: c, parentName: nameOf(n.id), active: childActive }); });
    });
    return Array.from(byId.values()).map(function (e) {
      // 合併後的狀態由合併後的數量決定：湊滿了就是「已有」，否則沿用各處的決定
      var mode = e.need === 0 ? 'have'
        : e.modes.has('craft') ? 'craft'
        : e.modes.has('buy') ? 'buy' : 'na';
      var children = mode === 'have' ? [] : mergeLevel(e.kids);
      var it = itemById.get(e.id);
      // 合併後數量變大，報價必須用合併後的 need 重問一次（掛單深度隨量而變）
      var buy = costOf(e.id, e.need);
      var craft = children.length
        ? children.reduce(function (a, c) { return a + c.cost; }, 0)
        : Infinity;
      var cost = mode === 'have' ? 0 : mode === 'buy' ? buy : mode === 'craft' ? craft : Infinity;
      return {
        id: e.id, qty: e.qty, have: e.have, need: e.need, mode: mode, active: e.active,
        buy: buy, craft: craft, cost: cost, children: children, batches: e.batches,
        marketable: !!(it && it.marketable), parents: Array.from(e.parents)
      };
    }).sort(byItemId);   // 每一層都照同一條規則排（見 byItemId）
  }
  // 成品本身不進計畫（它是目標，不是要備的料），所以從各成品的下一層開始合併攤平。
  // ⚠ 這裡要用 displayChildren 而非 activeChildren：成品若被判定「直購較省」，
  //    activeChildren 會回空陣列，整份配方都不進計畫——加了那種成品進清單，
  //    畫面上會完全看不出有變化（實測「五加木木材」加進去列數 20 → 20）。
  function buildMergedTop(trees) {
    return mergeLevel(trees.reduce(function (a, t) {
      var act = (t.mode === 'craft' || t.mode === 'na');
      return a.concat(displayChildren(t).map(function (c) { return { n: c, parentName: nameOf(t.id), active: act }; }));
    }, []));
  }
  // 展開狀態：買與做一視同仁，預設都展開（使用者指定兩者顯示方式要相同）。
  // 優先序：個別點過的覆寫 > 全部展開／收合 > 預設。
  // ⚠ 全部展開不能只套用在「當下畫面上有的列」——收合狀態下深層的列還沒渲染出來，
  //    那樣按一次只會展開一層。所以用一個全域旗標，讓沒被個別覆寫的節點通通跟著走。
  function planIsOpen(path) {
    if (planOpen.has(path)) return planOpen.get(path);
    if (planAll !== null) return planAll;
    return true;
  }
  function flattenPlan(n, depth, parentPath, out) {
    var path = parentPath + '/' + n.id;
    var kids = n.children || [];
    var open = planIsOpen(path);
    out.push({ n: n, depth: depth, path: path, hasKids: kids.length > 0, open: open });
    if (!open) return out;
    kids.forEach(function (c) { flattenPlan(c, depth + 1, path, out); });
    return out;
  }
  function buildPlanRows(mergedTop) {
    var out = [];
    mergedTop.forEach(function (n) { flattenPlan(n, 0, '', out); });
    return out;
  }

  // ── 多面向查閱：同一份計畫的四種攤平檢視 ──────────────────────────────
  // 階層看得出「誰是誰的材料」，但要「總共要幾個某某」得跨層加總；反過來攤平看得到
  // 總數卻看不出關係。兩種都要，所以做成可切換：
  //   direct 直接材料＝只列成品的第一層（不往下拆）
  //   all    全部素材＝整份計畫跨層合併（同一物品出現在第 1 層與第 3 層也併成一列）
  //   base   基礎素材＝all 之中沒有配方的（採集／掉落／商店）
  //   mid    中間物  ＝all 之中有配方的（自己做得出來的）
  // ⚠ 這裡**不能**用 active 過濾。過濾掉「買」節點底下的材料，會讓叫「全部素材」的
  //    檢視比「階層」還少（實測 16 項變 7 項），使用者只會覺得清單漏東西。
  //    攤平檢視回答的是「這份配方到底由什麼組成」，跟買／做的建議是兩回事。
  function flatAggregate(list, acc) {
    list.forEach(function (n) {
      var e = acc.get(n.id);
      if (!e) { e = { id: n.id, qty: 0, have: 0, need: 0, craftCost: 0, craftInf: false, modes: new Set(), parents: new Set() }; acc.set(n.id, e); }
      e.qty += n.qty; e.have += n.have; e.need += n.need;
      e.modes.add(n.mode);
      if (n.mode === 'craft') { if (n.craft === Infinity) e.craftInf = true; else e.craftCost += n.craft; }
      (n.parents || []).forEach(function (p) { e.parents.add(p); });
      flatAggregate(n.children || [], acc);
    });
    return acc;
  }
  function aggToNode(e) {
    var mode = e.need === 0 ? 'have'
      : e.modes.has('craft') ? 'craft'
      : e.modes.has('buy') ? 'buy' : 'na';
    var it = itemById.get(e.id);
    var buy = costOf(e.id, e.need);   // 跨層合併後的總量，掛單深度要按總量重問
    var craft = (e.craftInf || !e.craftCost) ? Infinity : e.craftCost;
    return {
      id: e.id, qty: e.qty, have: e.have, need: e.need, mode: mode, active: true,
      buy: buy, craft: craft, children: [], parents: Array.from(e.parents),
      cost: mode === 'have' ? 0 : mode === 'buy' ? buy : mode === 'craft' ? craft : Infinity,
      marketable: !!(it && it.marketable)
    };
  }
  // ── 材料排序：固定依物品 ID 遞增，不做排序選單 ────────────────────────
  // 為什麼不是「金額由大到小」：價格是會動的。重新查價、改數量、按一次「✓ 已有」，
  // 整份清單就重新洗牌，剛剛在看的那一列跑掉了——愈常互動的清單愈難用。
  // ID 不會變，順序因此每次都一樣；而且 FFXIV 的物品 ID 大致依資料片／等級遞增，
  // 同一階的材料本來就會排在一起，順帶有分組效果。
  // 不做排序選單：這裡沒有第二種排法值得使用者花心思挑，多一個選單只是把決定丟回去。
  // 站內所有材料列（製作計畫各層、三種攤平檢視、簡易清單原料、採買彙總、上下游配方）
  // 都吃這一條規則。
  function byItemId(a, b) { return a.id - b.id; }
  // 回傳 planRowHtml 吃的列（扁平檢視沒有縮排與展開鈕）
  function buildFlatRows(mergedTop, view) {
    if (view === 'direct') {
      return mergedTop.slice().sort(byItemId).map(function (n) {
        return { n: n, depth: 0, path: '', hasKids: false, open: true };
      });
    }
    var nodes = Array.from(flatAggregate(mergedTop, new Map()).values()).map(aggToNode);
    if (view === 'base') nodes = nodes.filter(function (n) { return !recipesByItem.has(n.id); });
    else if (view === 'mid') nodes = nodes.filter(function (n) { return recipesByItem.has(n.id); });
    return nodes.sort(byItemId).map(function (n) {
      return { n: n, depth: 0, path: '', hasKids: false, open: true };
    });
  }

  var PLAN_VIEWS = [
    { k: 'tree',   t: '階層' },
    { k: 'direct', t: '直接材料' },
    { k: 'all',    t: '全部素材' },
    { k: 'base',   t: '基礎素材' },
    { k: 'mid',    t: '中間物' }
  ];

  // 一列的狀態徽章（同時是「這層要買還是要做」的答案）
  function planBadge(n) {
    if (n.mode === 'have') return '<span class="plan-badge have">✅ 已有</span>';
    if (n.mode === 'buy') return '<span class="plan-badge buy">🛒 買</span>';
    if (n.mode === 'craft') return '<span class="plan-badge craft">🔨 做</span>';
    return '<span class="plan-badge na">⚠ 取不到</span>';
  }

  // ===================== 製作清單的畫面 =====================
  /* 從上到下：還要採買多少 → 要做的東西（數量、品質、刪除都在這裡）→ 四種看法。
     同一種材料在一個看法裡只出現一次。2026-12-27 之前的「簡易清單」把它列三次（原料籌碼、
     製作計畫、採買彙總），總價排在最底下，改數量與刪除卻要切到樹狀圖才做得到。 */
  var CVIEWS = [
    { k: 'simple', t: '🛒 採買與製作' },
    { k: 'plan', t: '📋 材料明細' },
    { k: 'tree', t: '🌲 樹狀圖' },
    { k: 'route', t: '🧭 自採路線' }
  ];
  function isCview(v) { return CVIEWS.some(function (x) { return x.k === v; }); }
  var MK_SHOW = 10;                  // 「要做的東西」先列幾件，其餘按一下才展開
  var mkAll = false;
  var lastPlan = null;               // 最近一次算出的計畫，給「買到了」的勾選與複製用
  var priceFail = false;             // 上一次查價是整批失敗（連不上），不是「沒人在賣」

  /* ── 計畫：把樹攤成「去買／自己拿／開始做」三份清單 ─────────────────
     畫面上的總價、每張伺服器卡、材料明細都從這一份來，加起來才會相等。 */
  var NPC_W = '🧍 NPC 直購', OWN_W = '（自訂價）', NONE_W = '（查無市價）';
  function tailOf(w) { return w === NPC_W ? 1 : w === OWN_W ? 2 : w === NONE_W ? 3 : 0; }

  // 買 n 個要分別去哪裡買。最便宜那筆常常只有 3 個、剩下的在別服，
  // 所以要照掛單逐筆拆，不能拿「最便宜的那個伺服器」代表整筆——那會叫人在買不到的地方買整批。
  function buyParts(id, n) {
    var v = costViaVendor(id, n);    // 跟「材料明細」同一條規則：NPC 賣得比市場板便宜就走 NPC
    if (v) return [{ w: NPC_W, qty: n, cost: v.p * n, v: v }];
    var q = quote(id, n);
    if (!q) return [{ w: NONE_W, qty: n, cost: null }];
    var hq = q.hqUsed === true;
    if (!isDcMode() || !q.lines.length) return [{ w: isDcMode() ? OWN_W : scopeLabel(), qty: n, cost: q.total, hq: hq, q: q }];
    var per = new Map(), raw = 0;
    q.lines.forEach(function (l) {
      var w = l.w || scopeLabel(), g = per.get(w) || { qty: 0, cost: 0 };
      g.qty += l.q; g.cost += l.q * l.p; per.set(w, g);
      raw += l.q * l.p;
    });
    per.forEach(function (g) { g.cost *= 1 + taxBuy; });     // 掛單是未稅價，總額是含稅的
    // 掛單湊不滿而外推的餘量：算在最後（最貴）那筆所在的伺服器
    var extra = n - q.filled;
    if (extra > 0) {
      var g = per.get(q.lines[q.lines.length - 1].w || scopeLabel());
      g.qty += extra; g.cost += Math.max(0, q.total - raw * (1 + taxBuy));
    }
    return Array.from(per, function (e) { return { w: e[0], qty: e[1].qty, cost: e[1].cost, hq: hq, q: q }; });
  }

  /* 一種材料要跑兩個伺服器時，買到一邊就能先勾那一邊（bought：id → { n: 需要量, w: [買到的伺服器], had: 勾之前手上有幾個 }）。
     全部勾完才寫進「已有」；只勾一邊就寫的話，需要量變少、報價重算，又會叫人回同一個伺服器再買一次。
     需要量變了（改數量、改計畫）就不算數，免得把舊的勾套到新的清單上。 */
  function buyLine(id, need, done) {
    var b = bought[id], n = done && b && b.n <= need ? b.n : need;
    var parts = buyParts(id, n);
    if (done) parts.forEach(function (p) { p.done = true; });
    else if (b && b.n === need) {
      var hit = parts.filter(function (p) { return b.w.indexOf(p.w) >= 0; });
      if (hit.length < parts.length) hit.forEach(function (p) { p.done = true; });
    }
    return { id: id, name: nameOf(id), qty: n, done: !!done, parts: parts };
  }

  function buildPlan(trees, top) {
    var acc = new Map();
    function put(n, final) {
      var e = acc.get(n.id);
      if (!e) { e = { id: n.id, buy: 0, get: 0, make: 0, have: 0, batches: 0, final: false }; acc.set(n.id, e); }
      if (final) e.final = true;
      if (n.mode === 'have') e.have += n.qty;
      else if (n.mode === 'buy') e.buy += n.need;
      else if ((n.children || []).length) { e.make += n.need; e.batches += n.batches || 0; }
      else e.get += n.need;
    }
    trees.forEach(function (t) { put(t, true); });
    (function walk(list) {
      list.forEach(function (n) {
        if (!n.active) return;                                // 上層改用買的，這裡只是參考
        put(n, false);
        if (n.mode === 'craft' || n.mode === 'na') walk(n.children || []);
      });
    })(top);

    var P = { buy: [], get: [], make: [], remain: 0, worlds: [] };
    Array.from(acc.values()).sort(byItemId).forEach(function (e) {
      if (e.buy) P.buy.push(buyLine(e.id, e.buy, false));
      if (e.get) P.get.push({ id: e.id, qty: e.get, done: false });
      if (e.make) P.make.push({ id: e.id, qty: e.make, batches: e.batches, final: e.final, done: false });
      if (e.have && !e.buy && !e.get && !e.make) {
        // 已經有的留在原來的地方打勾（勾錯了才找得到、取消得掉）；原本會歸到哪一類，用「手上沒有」重算一次
        var t = optimal(e.id, e.have, new Set(), 0, new Map());
        if (t.mode === 'buy') P.buy.push(buyLine(e.id, e.have, true));
        else if (t.children.length) P.make.push({ id: e.id, qty: e.have, batches: t.batches, final: e.final, done: true });
        else P.get.push({ id: e.id, qty: e.have, done: true });
      }
    });

    // 依伺服器分組。卡片用「含已買到的」金額排，勾一項才不會整排換位置；NPC、自訂價不是伺服器，排後面也不算進要跑幾個
    var by = new Map();
    P.buy.forEach(function (r) {
      r.parts.forEach(function (p) {
        if (!by.has(p.w)) by.set(p.w, { w: p.w, items: [], sub: 0, full: 0 });
        var g = by.get(p.w);
        g.items.push({ id: r.id, name: r.name, part: p });
        g.full += p.cost || 0;
        if (!p.done) { g.sub += p.cost || 0; P.remain += p.cost || 0; }
      });
    });
    P.worlds = Array.from(by.values()).sort(function (a, b) { return tailOf(a.w) - tailOf(b.w) || b.full - a.full; });
    P.nWorld = P.worlds.filter(function (g) { return !tailOf(g.w); }).length;

    // 製作順序：先做別人的材料。用配方關係排，不用「在樹上第幾層」——同一件中間物可能同時出現在好幾層
    var inMake = new Map(P.make.map(function (m) { return [m.id, m]; }));
    function level(m, seen) {
      if (m.lv) return m.lv;
      if (seen.has(m.id)) return 1;
      seen.add(m.id);
      var r = recipesByItem.get(m.id), lv = 1;
      (r ? r.ingredients : []).forEach(function (g) { var s = inMake.get(g.itemId); if (s) lv = Math.max(lv, 1 + level(s, seen)); });
      seen.delete(m.id);
      return (m.lv = lv);
    }
    P.make.forEach(function (m) { level(m, new Set()); });
    P.make.sort(function (a, b) { return a.lv - b.lv || a.id - b.id; });

    P.total = P.buy.length + P.get.length + P.make.length;
    P.done = [P.buy, P.get, P.make].reduce(function (a, l) { return a + l.filter(function (x) { return x.done; }).length; }, 0);
    return P;
  }

  // 勾「買到了」。w＝哪個伺服器的那一份
  function tickBuy(id, w) {
    var r = lastPlan && lastPlan.buy.find(function (x) { return x.id === id; });
    if (!r) return;
    var all = r.parts.map(function (p) { return p.w; });
    var on = r.parts.filter(function (p) { return p.done; }).map(function (p) { return p.w; });
    var i = on.indexOf(w);
    if (i >= 0) on.splice(i, 1); else on.push(w);
    var b = bought[id] && bought[id].n === r.qty ? bought[id] : { n: r.qty };
    if (r.done) gotMap[id] = b.had || 0;                      // 取消：回到勾之前手上有的數量
    else b.had = gotOf(id);
    if (on.length === all.length) gotMap[id] = (b.had || 0) + r.qty;
    b.w = on; bought[id] = b;
    if (!on.length) delete bought[id];
    saveGot(); saveBought(); renderCraft();
  }

  // ── 重畫 ────────────────────────────────────────────────────────────
  // 改數量、打勾都會整塊重畫；記住焦點在哪顆鈕上，用鍵盤操作的人才不會每按一次就被丟回頁首
  function focusKey(host) {
    var el = document.activeElement;
    if (!el || !host.contains(el)) return null;
    if (el.id) return '#' + el.id;
    var s = Array.from(el.attributes).filter(function (a) { return /^data-/.test(a.name) && !/^data-(need|act2)$/.test(a.name); })
      .map(function (a) { return '[' + a.name + '=' + JSON.stringify(a.value) + ']'; }).join('');
    return s || null;
  }
  function paint(el, html) {
    var host = $('#craftBody'), k = focusKey(host);
    el.innerHTML = html;
    if (!k || host.contains(document.activeElement)) return;
    try { var t = host.querySelector(k); if (t) t.focus({ preventScroll: true }); } catch (e) {}
  }
  var renderTimer = 0;
  // 數字框是離開時才重算。慢一點點再重畫：馬上重畫的話，使用者正要按下去的那顆鈕會先被換掉、那一下就沒反應
  function renderSoon() { clearTimeout(renderTimer); renderTimer = setTimeout(renderCraft, 200); }

  async function renderCraft() {
    clearTimeout(renderTimer);
    // 前提（已有數量／品質／自訂買價／選項）每次重畫都可能變，算好的報價要作廢。
    // 只清算好的報價，不清 priceStore，所以不會多打 API。
    clearQuoteCache();
    var body = $('#craftBody'), token = ++craftToken;
    if (!craft.length) {
      lastPlan = null; route = null; body.removeAttribute('data-view');
      body.innerHTML = '<div class="empty-state">清單是空的。<br>在上面搜尋要做的東西，按一下就會加進來，材料、去哪買、照什麼順序做會自動算好。</div>';
      return;
    }
    if (!$('#ckMake')) {
      body.innerHTML = '<div class="ck-bar" id="gotProgress"></div><section id="ckMake"></section><div id="ckTabs"></div><div id="ckView"></div>';
    }
    var fresh = body.getAttribute('data-view') !== craftView;
    body.setAttribute('data-view', craftView);
    var bar = $('#gotProgress'), view = $('#ckView'), isRoute = craftView === 'route';
    bar.hidden = isRoute;                                     // 自採路線不看錢，它自己有進度列
    paint($('#ckTabs'), craftTabsHtml());
    if (fresh) view.innerHTML = '<div class="loading">' + (isRoute ? '展開配方、排路線中…' : '展開配方、查詢材料價格中…') + '</div>';
    // 新加的東西先出現在清單上，價格查到再補
    if (isRoute || !allPriced()) {
      paint($('#ckMake'), makeHtml(null));
      if (!isRoute && !bar.innerHTML) bar.innerHTML = '<div class="ck-cost"><span class="ck-k">還要採買</span> 計算中…</div>';
    }
    if (isRoute) return renderCraftRoute(view, token);
    try {
      var trees = await prepareCraftData();
      if (craftView === 'simple') await ensureSources().catch(function () {});   // 載不到就只是少一行「哪裡拿」
      if (token !== craftToken) return;
      var top = buildMergedTop(trees), P = lastPlan = buildPlan(trees, top);
      if (craftView === 'simple') await fillSources(P.get);
      if (token !== craftToken) return;
      paint($('#ckMake'), makeHtml(trees));
      bar.innerHTML = barHtml(P, craftTotals(trees));
      paint(view, craftView === 'plan' ? planTableHtml(top) : craftView === 'tree' ? treeHtml(trees) : stepsHtml(P, trees));
    } catch (e) {
      if (token !== craftToken) return;
      view.innerHTML = '<div class="error">配方資料載入失敗。<button type="button" class="btn" data-act="retry">↻ 重試</button></div>';
    }
  }
  // 清單用的來源表只收配方會用到的東西；不是材料的（例如不能買賣的裝備）另外查一次
  function fillSources(list) {
    var ids = list.map(function (x) { return x.id; }).filter(function (id) { return sourcesDb && !sourcesDb[id]; });
    if (!ids.length || !window.ItemSources) return null;
    return ItemSources.getMany(ids).then(function (m) { m.forEach(function (rows, id) { if (rows.length) sourcesDb[id] = rows; }); }, function () {});
  }
  function allPriced() {
    var st = priceStore.get(scope);
    return !!(recipesByItem && st && craft.every(function (c) { return st.has(c.itemId); }));
  }

  // 勾「已有」會改變計畫（底下的材料整段消失），高度跟著變；重畫後把捲動位置放回去
  function rerenderKeepScroll() {
    var y = window.scrollY;
    return Promise.resolve(renderCraft()).then(function () { window.scrollTo(0, y); });
  }

  // 成本統計。數字都已扣掉手上已有的
  function craftTotals(trees) {
    var T = { best: 0, na: 0, buyAll: 0, buyAllOk: true };
    trees.forEach(function (t) {
      if (t.cost === Infinity) T.na++; else T.best += t.cost;
      if (t.need === 0) return;
      var c = costOf(t.id, t.need);                           // 全買成品的成本，同樣扣掉已有的，兩邊才是同一個基準
      if (c !== Infinity) T.buyAll += c; else T.buyAllOk = false;
    });
    return T;
  }

  function barHtml(P, T) {
    var all = P.total > 0 && P.done === P.total;
    var getN = P.get.filter(function (x) { return !x.done; }).length;
    var save = T.buyAllOk && !T.na ? T.buyAll - T.best : null;
    var tail = [];
    if (save > 0) tail.push('比直接買成品省 <b class="good">' + fmt(save) + '</b> G');
    if (getN) tail.push('另有 <b>' + getN + '</b> 樣' + (priceFail ? '沒有價格' : '要自己取得'));
    return '<div class="ck-cost">' + (all ? '<b class="good">✅ 全部完成</b>'
        : '<span class="ck-k">還要採買</span> <b>' + fmt(P.remain) + '</b> G <span class="ck-tax">含 ' + pctTxt(taxBuy) + ' 買方稅</span>') + '</div>' +
      (tail.length && !all ? '<div class="ck-tail">' + tail.join('　·　') + '</div>' : '') +
      '<div class="ck-prog"><span>完成 <b>' + P.done + '</b> / ' + P.total + ' 項</span>' +
      '<div class="got-bar"><div class="got-bar-fill' + (all ? ' full' : '') + '" style="width:' + (P.total ? Math.round(100 * P.done / P.total) : 0) + '%"></div></div></div>' +
      (priceFail ? '<div class="ck-fail" role="alert">⚠ 連不上 Universalis，有些價格沒查到，上面的金額不完整。<button type="button" class="btn" data-act="retry">↻ 重試</button></div>' : '');
  }

  // ── 要做的東西 ──────────────────────────────────────────────────────
  // 一句話講清楚這件該做還是該買、差多少
  function verdictHtml(t) {
    if (!t) return '<span class="plan-of">計算中…</span>';
    if (t.mode === 'have') return planBadge(t) + '<span>不用再準備</span>';
    var made = recipesByItem.has(t.id), h = planBadge(t);
    if (t.mode === 'craft') {
      h += '<span>' + (t.buy === Infinity ? '市場板買不到成品，自己做' : '比直接買省 <b class="good">' + fmt(t.buy - t.craft) + '</b> G（成品 ' + fmt(t.buy) + '）') + '</span>';
    } else if (t.mode === 'buy') {
      h += '<span>' + (!made ? '沒有配方，算市場價' : t.craft === Infinity ? '有材料市場板買不到，先算買成品'
        : '比自己做省 <b class="good">' + fmt(t.craft - t.buy) + '</b> G（材料 ' + fmt(t.craft) + '）') + '</span>';
      var v = costViaVendor(t.id, t.need), q = v ? null : quote(t.id, t.need);
      if (v) h += '<span class="vendor-tip">🧍 ' + esc(vendorText(v)) + '</span>';
      if (q) h += flagsHtml(q, t.id, true);
    } else {
      h += '<span>' + (!made ? (t.marketable ? '沒有配方，市場板目前也沒人在賣' : '不可交易、沒有配方，要自己取得')
        : '有材料市場板買不到，金額只算買得到的') + '</span>';
    }
    return h;
  }

  function makeRowHtml(c, t) {
    var it = itemById.get(c.itemId), nm = nameOf(c.itemId), id = c.itemId;
    var cost = !t || t.mode === 'have' ? null : t.cost !== Infinity ? t.cost : (planBuyTotal([t]).sum || null);
    return '<div class="mk-row' + (t && t.mode === 'have' ? ' done' : '') + '">' +
      '<img class="mk-ic" src="' + iconUrl(it) + '" alt="" loading="lazy" onerror="this.style.visibility=\'hidden\'">' +
      '<div class="mk-main"><div class="mk-nm"><span class="plan-node" data-node="' + id + '" role="button" tabindex="0" title="看市價與配方">' + esc(nm) + '</span>' + copyBtn(nm) + '</div>' +
        '<div class="mk-sub">' + (craftView === 'route' && !t ? esc(craftJobsText(id)) : verdictHtml(t)) + '</div></div>' +
      '<span class="stepper mk-qty"><button type="button" data-act="dec" data-id="' + id + '" aria-label="' + esc(nm) + ' 少一個"' + (c.qty <= 1 ? ' disabled' : '') + '>−</button>' +
        '<input type="number" inputmode="numeric" min="1" max="9999" value="' + c.qty + '" data-act="qty" data-id="' + id + '" aria-label="' + esc(nm) + ' 的數量">' +
        '<button type="button" data-act="inc" data-id="' + id + '" aria-label="' + esc(nm) + ' 多一個">＋</button></span>' +
      '<div class="mk-hq">' + (it && it.marketable && craftView !== 'route' ? hqSegHtml(id) : '') + '</div>' +
      '<div class="mk-cost">' + (cost != null ? '<b>' + fmt(cost) + '</b> G' : '') + '</div>' +
      '<button type="button" class="mk-del" data-act="del" data-id="' + id + '" aria-label="把 ' + esc(nm) + ' 從清單移除" title="從清單移除">✕</button></div>';
  }

  // 剛加的排最前面：就在搜尋框下面，看得到真的加進去了
  function makeHtml(trees) {
    var byId = new Map((trees || []).map(function (t) { return [t.id, t]; }));
    var list = craft.slice().reverse(), cut = !mkAll && list.length > MK_SHOW + 2;
    return '<div class="ck-head"><h2>要做的東西 <span>' + craft.length + ' 件</span></h2>' +
      '<div class="ck-acts"><button type="button" class="btn" data-act="saveAs">💾 另存成清單</button>' +
      '<button type="button" class="btn danger" data-act="clear">清空</button></div></div>' +
      '<div class="mk-list">' + (cut ? list.slice(0, MK_SHOW) : list).map(function (c) { return makeRowHtml(c, byId.get(c.itemId)); }).join('') + '</div>' +
      (list.length > MK_SHOW + 2 ? '<button type="button" class="btn mk-more" data-act="mkAll" aria-expanded="' + !cut + '">' +
        (cut ? '▾ 還有 ' + (list.length - MK_SHOW) + ' 件' : '▴ 只看前 ' + MK_SHOW + ' 件') + '</button>' : '');
  }

  // 看法切換＋這個看法用得到的選項
  function craftTabsHtml() {
    var sw = function (id, on, t, tip) {
      return '<label class="switch" title="' + tip + '"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '><span class="track"></span>' + t + '</label>';
    };
    return '<div class="ck-tabs"><span class="seg" role="group" aria-label="清單的看法">' + CVIEWS.map(function (v) {
        return '<button type="button" data-cview="' + v.k + '" class="' + (craftView === v.k ? 'active' : '') + '" aria-pressed="' + (craftView === v.k) + '">' + v.t + '</button>';
      }).join('') + '</span><span class="ck-opts">' +
      (craftView === 'route' ? sw('optNpc', routeNpc, 'NPC 有賣的就用買的', '關掉的話，採得到的都排進路線') : '') +
      sw('optCrystal', excludeCrystals, '省略水晶', '碎晶、水晶、晶簇不列進材料，也不算錢') +
      (craftView === 'route' ? '' : sw('optHq', hqProduct, '成品看 HQ 價', '做得出來的東西用 HQ 市價比；每一件可以再各自改')) +
      '</span></div>';
  }

  // ── 看法一：採買與製作 ──────────────────────────────────────────────
  function tickHtml(done, attrs, label) {
    return '<button type="button" class="got-all tick" ' + attrs + ' aria-pressed="' + done + '" aria-label="' + esc(label) + '" title="' + (done ? '取消' : '打勾') + '">✓</button>';
  }
  function nodeLink(id) {
    return '<span class="plan-node" data-node="' + id + '" role="button" tabindex="0" title="看市價、取得方式與配方">' + esc(nameOf(id)) + '</span>';
  }

  function stepsHtml(P, trees) {
    var no = 0;
    var head = function (t, sub, acts) {
      return '<div class="st-head"><h3><span class="st-no">' + (++no) + '</span>' + t + '</h3><span class="st-sub">' + sub + '</span>' + (acts || '') + '</div>';
    };
    var html = '';
    if (P.buy.length) {
      html += '<section class="st">' + head('去買', '共 ' + P.nWorld + ' 個伺服器　·　還要 ' + fmt(P.remain) + ' G',
        '<span class="st-acts"><button type="button" class="btn" data-copyplan="all">⧉ 複製全部</button>' +
        '<button type="button" class="btn" data-copyplan="world">⧉ 依伺服器複製</button></span>') +
        '<div class="route-grid">' + P.worlds.map(function (g) {
          return '<div class="route-card"><div class="route-head"><span class="tag world">' + esc(g.w) + '</span><span class="route-sub">' + fmt(g.sub) + ' G</span></div>' +
            g.items.map(function (r) {
              var p = r.part;
              return '<div class="route-line' + (p.done ? ' done' : '') + '">' +
                tickHtml(!!p.done, 'data-tick="' + r.id + '" data-w="' + esc(g.w) + '"', (p.done ? '取消「已買到」：' : '買到了：') + r.name + ' ×' + p.qty + (tailOf(g.w) ? '' : '（' + g.w + '）')) +
                '<span class="rl-nm">' + nodeLink(r.id) + ' ×' + p.qty + (p.hq ? ' <span class="hqb">HQ</span>' : '') + '</span>' + copyBtn(r.name) +
                '<span class="rl-sub">' + (p.cost != null ? fmt(p.cost) : '—') + '</span>' +
                (p.v ? '<span class="rl-src">' + esc(vendorText(p.v).replace('NPC 直購 ', '')) + '</span>' : '') +
                (p.q && !p.done ? riskHtml(p.q, r.id) : '') + '</div>';
            }).join('') + '</div>';
        }).join('') + '</div>' + worldCompareHtml(trees) + '</section>';
    }
    if (P.get.length) {
      html += '<section class="st">' + head(priceFail ? '還沒有價格' : '自己拿', P.get.length + ' 樣' + (priceFail ? '沒查到價格，或市場板買不到' : '市場板買不到'),
        '<span class="st-acts"><button type="button" class="btn" data-cview="route">🧭 看自採路線</button></span>') +
        '<ul class="st-list">' + P.get.map(function (r) {
          return '<li class="st-item' + (r.done ? ' done' : '') + '">' +
            tickHtml(r.done, 'data-gotall="' + r.id + '" data-need="' + (r.done ? 0 : r.qty) + '"', (r.done ? '取消「已有」：' : '拿到了：') + nameOf(r.id) + ' ×' + r.qty) +
            '<img class="mk-ic" src="' + iconUrl(itemById.get(r.id)) + '" alt="" loading="lazy" onerror="this.style.visibility=\'hidden\'">' +
            '<div class="mk-main"><div class="mk-nm">' + nodeLink(r.id) + ' <b class="st-q">×' + r.qty + '</b>' + copyBtn(nameOf(r.id)) + '</div>' +
            '<div class="mk-sub">' + sourceText(r.id, true) + '</div></div></li>';
        }).join('') + '</ul></section>';
    }
    if (P.make.length) {
      html += '<section class="st">' + head('開始做', P.make.length + ' 樣，照這個順序做就不會缺中間物') +
        '<ol class="st-list">' + P.make.map(function (m) { return makeStepHtml(m); }).join('') + '</ol></section>';
    }
    return html || '<div class="note">沒有要準備的東西。</div>';
  }
  // 採買卡上只掛「這個數字可能不成立」的旗標；跨幾個伺服器、最低價那筆有幾個，看卡片本身就知道
  function riskHtml(q, id) {
    var f = quoteFlags(q, id).filter(function (x) { return x.lv === 'danger' || /^改用|^行情|估算/.test(x.short); });
    return f.length ? '<span class="rl-flag flag-run">' + f.map(function (x) {
      return '<span class="flag ' + x.lv + '" title="' + esc(x.text) + '">' + (x.lv === 'danger' ? '⚠ ' : '△ ') + esc(x.short) + '</span>';
    }).join('') + '</span>' : '';
  }

  function makeStepHtml(m) {
    var r = recipesByItem.get(m.id), nm = nameOf(m.id), y = r.yield || 1, over = m.batches * y - m.qty, u = simUrl(m.id);
    var mats = r.ingredients.filter(function (g) { return !(excludeCrystals && isCrystal(g.itemId)); })
      .slice().sort(function (a, b) { return a.itemId - b.itemId; })
      .map(function (g) { return '<span>' + nodeLink(g.itemId) + ' ×' + g.qty * m.batches + '</span>'; }).join('');
    return '<li class="st-item' + (m.done ? ' done' : '') + '">' +
      tickHtml(m.done, 'data-gotall="' + m.id + '" data-need="' + (m.done ? 0 : m.qty) + '"', (m.done ? '取消「做好了」：' : '做好了：') + nm + ' ×' + m.qty) +
      '<img class="mk-ic" src="' + iconUrl(itemById.get(m.id)) + '" alt="" loading="lazy" onerror="this.style.visibility=\'hidden\'">' +
      '<div class="mk-main"><div class="mk-nm">' + nodeLink(m.id) + ' <b class="st-q">×' + m.qty + '</b>' + copyBtn(nm) +
        (m.final ? '<span class="plan-badge final">成品</span>' : '') +
        '<span class="st-job">' + esc((r.job || '') + (r.level ? ' Lv.' + r.level : '')) + (r.stars ? Array(r.stars + 1).join('★') : '') + '</span></div>' +
        '<div class="mk-sub st-mats">' + (over > 0 ? '<span class="plan-of">做 ' + m.batches + ' 次，會多 ' + over + ' 個</span>' : '') + mats + '</div></div>' +
      (u ? '<a class="btn st-sim" href="' + u + '" target="_blank" rel="noopener" aria-label="用製作模擬器試做 ' + esc(nm) + '，另開分頁">🔨 試做 ↗</a>' : '') + '</li>';
  }

  // ── 自採路線 ────────────────────────────────────────────────────────
  // 算與畫都在 route.js（ES module，打開這個檢視才載）。不查市場價，Universalis 掛了也能用。
  // 「✓ 已有」走同一組 data-got／data-gotall，三個檢視是同一份存量。
  var route = null;                  // { mod, r, ctx }，給按鈕與倒數用
  var loadNodes = lazyJson('../../data/gathering.json');
  var loadSpots = lazyJson('../../data/fishing-spots.json');
  var loadMaps = lazyJson('../../data/maps.json');
  function loadRouteMod() { return window.MarketRoute ? Promise.resolve(window.MarketRoute) : import('./route.js'); }

  // 沒有固定地點的材料：講第一個有對象或價錢的管道，其餘只列類型
  function sourceText(id, html) {
    var list = (sourcesDb && sourcesDb[id]) || [];
    var first = list.find(function (s) { return SRC_ACTIONABLE[s.t]; }) || list.find(function (s) { return s.qu || s.du; });
    var types = [];
    list.forEach(function (s) { if (s !== first && types.indexOf(s.t) < 0 && !(first && s.t === first.t)) types.push(s.t); });
    var it = itemById.get(id);
    if (!first && !types.length) return it && it.marketable ? '站內查不到取得管道，可在市場板買賣' : '站內查不到取得管道';
    var d = first && (html ? ItemSources.desc(first) : first.d), w = first && first.w && (html ? esc(first.w) : first.w);
    return (first ? first.t + '：' + d + (w ? '（' + w + '）' : '') : '') + (types.length ? (first ? '　另可由' : '') + types.join('、') : '');
  }

  async function renderCraftRoute(view, token) {
    try {
      var got = await Promise.all([loadRouteMod(), loadNodes(), loadMaps(), ensureRecipes(), ensureSources(), vendorReady]);
      var mod = got[0], maps = new Map(got[2].data.map(function (m) { return [m.id, m]; }));
      var ex = mod.expandAll(craft, recipesByItem, gotMap, function (id) { return excludeCrystals && isCrystal(id); }, MAX_DEPTH);
      var src = {
        nodes: got[1].data, spots: [], maps: maps, vendor: vendorOf,
        mobs: function (id) { return (sourcesDb[id] || []).filter(function (s) { return s.mob; }); },
        released: function (p) { return PatchGate.released(p, gamePatch); }
      };
      var cand = mod.makeCandidates(src, { npcFirst: routeNpc });
      // 釣場表只有清單裡真的有「採不到也買不到」的材料時才載
      if (ex.base.some(function (b) { var c = cand(b.id); return !c.length || c[0].kind === 'mob'; })) {
        src.spots = (await loadSpots()).data;
        cand = mod.makeCandidates(src, { npcFirst: routeNpc });
      }
      if (token !== craftToken) return;
      var r = mod.buildRoute(ex.base, cand);
      var ctx = {
        item: function (id) { var it = itemById.get(id); return { name: nameOf(id), icon: iconUrl(it) }; },
        map: function (id) { return maps.get(id); },
        vendor: vendorOf, stockOf: gotOf, sourceText: sourceText,
        craftText: function (id) { var rc = recipesByItem.get(id); return rc && rc.job ? rc.job + ' Lv' + rc.level : ''; },
        tracked: mod.trackedSet(window)
      };
      route = { mod: mod, r: r, ctx: ctx, maps: got[2].data };
      var midOpen = !!view.querySelector('.rt-mid[open]');
      paint($('#ckMake'), makeHtml(null));                    // 配方到位了，補上職業與等級
      paint(view, mod.routeHtml(r, ex.mid, ctx));
      if (midOpen) view.querySelector('.rt-mid').open = true;
      mod.tick(view, r);
    } catch (e) {
      if (token !== craftToken) return;
      view.innerHTML = '<div class="error">路線資料載入失敗。<button type="button" class="btn" data-act="retry">↻ 重試</button></div>';
    }
  }
  setInterval(function () { if (route && craftView === 'route' && craft.length && !document.hidden) route.mod.tick($('#craftBody'), route.r); }, 10000);

  var routeMapReady = null;
  function openRouteMap(opts) {
    if (!routeMapReady) routeMapReady = import('../../assets/js/map-modal.js').then(function (m) { m.initMapModal({ mapsData: route.maps, base: '../..' }); return m; });
    routeMapReady.then(function (m) { m.openMapModal(opts); }).catch(function () { routeMapReady = null; notify('地圖載入失敗', 'err'); });
  }
  // ── 看法二：材料明細（縮排可折疊的樹狀表格，或四種攤平）─────────────
  function planTableHtml(mergedTop) {
    var isTree = planView === 'tree';
    var rows = isTree ? buildPlanRows(mergedTop) : buildFlatRows(mergedTop, planView);
    var dc = isDcMode();
    var cols = dc ? 6 : 5;

    function planRowHtml(r) {
      var n = r.n, it = itemById.get(n.id);
      var nm = it ? it.name : '#' + n.id;
      var stock = gotOf(n.id);
      var total = n.active ? planIndex.get(n.id) : null;
      var open = r.open;
      var toggle = r.hasKids
        ? '<button type="button" class="plan-toggle" data-plan-toggle="' + esc(r.path) + '" aria-expanded="' + open + '" aria-label="' + (open ? '收合' : '展開') + esc(nm) + '的材料">' + (open ? '▾' : '▸') + '</button>'
        : '<span class="plan-spacer" aria-hidden="true"></span>';
      var guides = '';
      for (var i = 0; i < r.depth; i++) guides += '<span class="plan-guide" aria-hidden="true"></span>';

      // 副標：這一列是誰的材料（縮排看得出深淺，文字補上到底掛在哪些項目下；
      // 合併後可能同時供應多個上游，列出來才知道這個總數是怎麼來的）
      var ps = n.parents || [];
      var sub = esc(ps.slice(0, 3).join('、') + (ps.length > 3 ? ' 等 ' + ps.length + ' 項' : '')) + ' 的材料';
      // 買與做用同一種句型（只是方向相反），欄位也一樣填——兩者顯示方式一致
      if (n.mode === 'craft') sub += n.buy === Infinity ? ' · 自製（市場買不到成品）' : ' · 自製較省（直接買要 ' + fmt(n.buy) + ' G）';
      else if (n.mode === 'buy' && r.hasKids) sub += n.craft === Infinity ? ' · 直購（材料湊不齊）' : ' · 直購較省（自己做要 ' + fmt(n.craft) + ' G）';
      else if (n.mode === 'have') sub += ' · 已標記為手上有，底下的材料不用再湊';
      else if (n.mode === 'na' && r.hasKids) sub += ' · 這條路線缺料，做不出來';
      // 同一種料若還出現在別的層（同層才合併得起來），把全計畫總數講明，
      // 否則使用者看到 270 卻要買 297，會以為清單漏了
      if (total && total.need > n.need) sub += ' · <b>全計畫共需 ' + total.need + '</b>（另 ' + (total.need - n.need) + ' 個在其他層）';

      // 買的列掛上報價的可信度徽章（缺量／估算／HQ 退回／誘餌單／資料太舊／跨服）
      var bq = n.mode === 'buy' && n.need > 0 ? quote(n.id, n.need) : null;
      if (bq) { var fh = flagsHtml(bq, n.id, true); if (fh) sub += ' ' + fh; }   // flagsHtml 自帶 .flag-run

      /* NPC 直購封頂：成本走的是 NPC 而不是市場板時，一定要講出來。
         門檻表（VENDOR_GATES）只涵蓋 5 個部族 NPC，軍階／主線／城市解鎖那些沒建模，
         所以把「跟誰買、在哪、單價多少」攤開讓使用者自己判斷，不偷偷換數字。 */
      var vend = n.mode === 'buy' && n.need > 0 ? costViaVendor(n.id, n.need) : null;
      if (vend) {
        sub += ' <span class="vendor-tip">🧍 ' + esc(vendorText(vend)) + (bq ? '，比市場板便宜' : '') + '</span>';
      }

      var qtyCell = n.mode === 'have' ? '0' : ('<b>' + n.need + '</b>' + (n.have > 0 ? ' <span class="plan-of">/ ' + n.qty + '</span>' : ''));
      // 「做」的列也填單價／小計（自製的單位成本與總成本），欄位不再一邊有數字一邊空著。
      // 買的單價是**吃掉掛單後的加權均價**（跟 n.buy／n.need 一致），不是最便宜那筆。
      // 走 NPC 直購時單價就是 NPC 單價——否則單價顯示市場均價、小計卻是 NPC 價，兩欄對不起來
      var unitVal = n.mode === 'buy' ? (vend ? vend.p : (bq ? bq.unit : null))
        : (n.mode === 'craft' && n.need > 0 && n.craft !== Infinity) ? n.craft / n.need
        : null;
      var totalVal = n.mode === 'buy' ? n.buy : n.mode === 'craft' ? n.craft : null;
      var priceCell = unitVal != null ? fmt(unitVal) : '—';
      var subCell = (totalVal != null && totalVal !== Infinity) ? fmt(totalVal) : '—';
      var world = bq && bq.worlds.length ? bq.worlds[0] : null;
      // ✓ 要補的量：計畫內的列補到全計畫都夠，其餘只補它自己這一格
      var fillNeed = total && total.need > 0 ? total.need : n.need;

      // 綠底＝中間素材（自己做得出來），無底色＝基礎素材。與買／做的建議是兩件事：
      // 一個中間素材也可能因為市價便宜而被建議「買」。
      return '<tr class="plan-row' + (n.mode === 'have' ? ' plan-have' : '') +
        (recipesByItem.has(n.id) ? ' plan-mid' : '') + '" data-depth="' + r.depth + '">' +
        '<td class="plan-c"><div class="plan-cell">' + guides + toggle +
          '<img class="plan-ic" src="' + iconUrl(it) + '" alt="" loading="lazy" onerror="this.style.visibility=\'hidden\'">' +
          '<div class="plan-main"><div class="plan-nm">' + nodeLink(n.id) + copyBtn(nm) + planBadge(n) +
          '<div class="shop-use">' + sub + '</div></div></div></div></td>' +
        '<td class="num" data-l="還需要">' + qtyCell + '</td>' +
        '<td class="num got-cell" data-l="已有"><input type="number" inputmode="numeric" class="got-input" data-got="' + n.id + '" min="0" max="' + (total ? total.qty : n.qty) + '" value="' + stock + '" aria-label="' + esc(nm) + ' 手上已有的數量">' +
          '<button type="button" class="got-all" data-gotall="' + n.id + '" data-need="' + fillNeed + '" aria-pressed="' + (n.mode === 'have') + '" aria-label="' + esc(nm) + (n.mode === 'have' ? ' 取消「已有」' : ' 我已經有了') + '" title="我已經有了／再按一次歸零">✓</button></td>' +
        (dc ? '<td data-l="去哪買">' + (vend ? '<span class="vendor-tip">NPC</span>' : world ? '<span class="tag world">' + esc(world) + '</span>' +
          (bq.worlds.length > 1 ? ' <span class="plan-of">+' + (bq.worlds.length - 1) + '</span>' : '') : '—') +
          (!vend && bq && bq.hqUsed === true ? ' <span class="hqb">HQ</span>' : '') + '</td>' : '') +
        '<td class="num" data-l="單價">' + priceCell + '</td>' +
        '<td class="num" data-l="小計">' + subCell + '</td></tr>';
    }

    // 檢視切換：階層看關係，其餘三種攤平看總數
    var viewSeg = '<span class="seg plan-seg" role="group" aria-label="材料怎麼列">' + PLAN_VIEWS.map(function (v) {
      return '<button type="button" data-pview="' + v.k + '"' + (planView === v.k ? ' class="active"' : '') + ' aria-pressed="' + (planView === v.k) + '">' + v.t + '</button>';
    }).join('') + '</span>';

    // 攤平檢視的合計：只在「列與列之間不會互相包含」時才給。
    //   direct 全是兄弟、base 全是葉子 → 可加總
    //   all    含中間物與它的材料          → 重複計算
    //   mid    中間物本身也會互相巢套（氧化鎂砥石 在 黑星石 底下）→ 重複計算
    var viewTotal = '';
    if (!isTree && planView !== 'all' && planView !== 'mid' && rows.length) {
      var vs = 0, vna = false;
      rows.forEach(function (r) {
        var c = r.n.mode === 'buy' ? r.n.buy : r.n.mode === 'craft' ? r.n.craft : (r.n.mode === 'have' ? 0 : Infinity);
        if (c === Infinity) vna = true; else vs += c;
      });
      viewTotal = '<tfoot><tr class="plan-total"><th scope="row" colspan="' + (cols - 1) + '">本檢視合計 ' + rows.length + ' 項</th>' +
        '<td class="num">' + fmt(vs) + (vna ? ' <span class="plan-of">+無市價</span>' : '') + '</td></tr></tfoot>';
    }

    return '<div class="plan-bar">' + viewSeg +
      (isTree ? '<span class="plan-bulk"><button type="button" class="btn" data-plan-all="open">全部展開</button>' +
        '<button type="button" class="btn" data-plan-all="close">全部收合</button></span>' : '') +
      '<span class="plan-legend"><span class="lg-mid"></span>中間素材<span class="lg-base"></span>基礎素材</span></div>' +
      (rows.length ? (isTree ? '<div class="note shop-hint">按 <b>✓</b> ＝我已經有了，它底下的材料會整段從計畫消失。</div>' : '') +
        '<div class="shop-scroll"><table class="listings plan-table"><thead><tr>' +
        // 單價維持未稅（對得上遊戲裡市場板顯示的數字），小計含買方稅（那才是實付）
        // 表頭不做可點排序：順序是固定的（見 byItemId）。但要讓人看得出「這是有排過的」，
        // 否則會以為是隨機順序，於是 title 說明依據。
        '<th title="依遊戲內物品編號固定排序，不隨價格變動">材料</th>' +
        '<th class="num">還需要</th><th class="num">已有</th>' +
        (dc ? '<th>去哪買</th>' : '') +
        '<th class="num">單價<span class="th-sub">未稅</span></th>' +
        '<th class="num">小計<span class="th-sub">含 ' + pctTxt(taxBuy) + ' 稅</span></th>' +
        '</tr></thead><tbody>' + rows.map(planRowHtml).join('') + '</tbody>' + viewTotal + '</table></div>'
      : '<div class="note">' + (planView === 'mid' ? '這份清單沒有要先做的中間物。' : '清單裡的東西都沒有配方，或已經標記為手上有。') + '</div>');
  }

  // ── 看法三：樹狀圖 ──────────────────────────────────────────────────
  // 合併成單一樹：虛擬總根「製作清單」→ 各需求物品 → 材料
  function treeHtml(trees) {
    return '<div class="craft-item"><div class="tree-scroll"><div class="tree"><ul><li>' + grandRootCardHtml(craftTotals(trees)) +
      '<ul class="children">' + trees.map(function (t) { return treeLi(t, true); }).join('') + '</ul></li></ul></div></div>' + legendHtml() + '</div>';
  }

  // ===================== 節點詳情 / 上下游配方 =====================
  var nmCurrentId = null;
  async function openNodeDetail(id) {
    await ensureRecipes();
    var it = itemById.get(id);
    if (!it) return;
    nmCurrentId = id;
    var mask = $('#nodeModal'), body = $('#nodeModalBody');
    mask.classList.add('open');
    body.innerHTML =
      '<div class="modal-head">' +
      '<img class="ic" src="' + iconUrl(it) + '" alt="" onerror="this.style.visibility=\'hidden\'">' +
      '<div class="t">' + esc(it.name) + ' ' + copyBtn(it.name) + '</div>' +
      '<button class="modal-close" data-nm="close" title="關閉">✕</button></div>' +
      '<div class="detail-sub" style="margin-bottom:10px">' + esc(it.category || '') + ' · 物品 #' + it.id + ' · 採購範圍：' + esc(scopeLabel()) + (isCrystal(id) ? ' · 水晶' : '') + craftJobsHtml(id) + '</div>' +
      simBtnHtml(id) +
      '<div id="nmMarket">' + (it.marketable ? '<div class="loading">查詢市場資料中…</div>' : '<div class="note">此物品無法在市場交易。</div>') + '</div>' +
      nmRecipeSection(id) +
      '<div id="nmUses"></div>' + xlHtml(it) +
      '<div class="qty-add"><span class="note">加入製作清單：</span><input type="number" id="nmQty" min="1" value="1"><button class="btn primary" data-nm="add" data-id="' + id + '">＋ 加入</button></div>';
    bindFolds(body);
    renderUses($('#nmUses'), id);   // 不等行情：用途與 Universalis 無關，查價失敗也要看得到

    if (it.marketable) {
      var M = await fetchItemMarket(id);
      if (nmCurrentId !== id) return;
      if (M.rec && M.rec.upload) { lastUpload = M.rec.upload; renderUpdateTime(); }
      var mk = $('#nmMarket');
      if (mk) {
        if (!M.ok) mk.innerHTML = '<div class="error">暫時無法連線 Universalis。</div>';
        else {
          mk.innerHTML = marketPanelHtml(id, M, 'nm');
          bindMarketPanel(mk, id, M, 'nm', function () { openNodeDetail(id); });
        }
      }
    } else {
      // 不可交易＝要自己去弄。光說「無法交易」等於只給診斷不給處方，
      // 站內本來就有採集點／軍票／兌換的繁中資料，直接接上來。
      var mk2 = $('#nmMarket');
      if (mk2) renderSources(mk2, id);
    }
  }

  // 是否顯示某物品（有繁中名且台服已開放；無名者＝台服未開放，依站規隱藏）
  function visibleItem(id) {
    var it = itemById.get(id);
    return !!(it && it.name && PatchGate.released(it.patch, gamePatch));
  }
  // 上下游配方。「用於製作」動輒數十項，攤開來會直接淹掉整個視窗——
  // 折疊起來，摘要行講清楚各有幾項；展開後的上游也從 50 項收到 24 項。
  function nmRecipeSection(id, open) {
    // 水晶是基礎素材又被上千配方使用，列出上下游無意義——整區不出現即可，
    // 不必印一行字解釋為什麼不出現
    if (isCrystal(id)) return '';

    var r = recipesByItem.get(id);
    // 同 byItemId 的理由：依物品 ID 排，順序固定不隨行情變動。
    // 「用於製作」還會被截到 24 項——沒有排序的話連「留下哪 24 項」都是隨機的。
    var ings = r ? r.ingredients.filter(function (g) { return visibleItem(g.itemId); })
      .sort(function (a, b) { return a.itemId - b.itemId; }) : [];
    var ups = usedInByItem.get(id);
    var arr = ups ? Array.from(ups).filter(visibleItem).sort(function (a, b) { return a - b; }) : [];
    var CAP = 24;
    // 既沒有配方、也不是任何配方的材料：整區不出現（同水晶）。
    // 舊版在這裡印「基礎素材 · 無已知用途」——但這一區只看配方，而有 2,354 種物品
    // 不在任何配方裡、卻是 NPC 商店的兌換成本（巧手紫票、詩學神典石、狩獵任務的戰利品…），
    // 「無已知用途」對它們是錯的；坐騎笛、貨幣也不是「基礎素材」（2026-11-23）。
    if (!ings.length && !arr.length) return '';

    var body = '<div class="fold-row"><div class="nav-label">製作材料（向下）</div>' +
      (ings.length
        ? '<div class="nav-list">' + ings.map(function (g) {
            return navChipHtml(g.itemId, itemById.get(g.itemId).name + ' ×' + g.qty);
          }).join('') + '</div>'
        : '<div class="note">基礎素材，無製作配方。</div>') + '</div>' +
      '<div class="fold-row"><div class="nav-label">用於製作（向上）</div>' +
      (arr.length
        ? '<div class="nav-list">' + arr.slice(0, CAP).map(function (pid) {
            return navChipHtml(pid, itemById.get(pid).name);
          }).join('') + '</div>' + (arr.length > CAP ? '<div class="note">… 另有 ' + (arr.length - CAP) + ' 項</div>' : '')
        : '<div class="note">不是任何配方的材料。</div>') + '</div>';

    // 這一區只講配方關係，摘要不可以說成整件物品的結論（「無已知用途」）
    var sum = (ings.length ? '材料 ' + ings.length + ' 種' : '基礎素材') +
      ' · ' + (arr.length ? '用於 ' + arr.length + ' 項' : '不是配方材料');
    return foldHtml('recipe', '🔗 上下游配方', sum, body, open);
  }
  function navChipHtml(id, label) {
    var it = itemById.get(id);
    return '<button type="button" class="nav-chip" data-nm="nav" data-id="' + id + '"><img src="' + iconUrl(it) + '" alt="" onerror="this.style.display=\'none\'">' + esc(label) + '</button>';
  }

  // ===================== 會用掉它的地方（2026-11-23）=====================
  //
  // 回答「背包裡這個還有沒有用、能不能丟」。配方用途本頁本來就有（usedInByItem），
  // 其餘六種來自 data/item-uses/（scripts/build-item-uses.mjs）：NPC 兌換的成本、任務交付、
  // 製作理符、軍需品調達、部隊工房、收藏品；有專頁的貨幣直接連過去。
  // 片號由 id 直接算（同 item-sources），只寫有資料的片——404＝那段 id 都沒有紀錄，不是錯誤。
  //
  // **「都沒有」要講清楚查了什麼、沒查什麼**：這區的結論會被拿來決定要不要丟東西，
  // 而分解、精選、專家交納這幾種用途本站沒有資料，不能讓「查不到」讀起來像「沒用」。
  var USES_SHARD_BITS = 10;          // 必須與 scripts/build-item-uses.mjs 的 SHARD_BITS 一致
  var USES_CAP = 30;                 // 兌換一件東西最多列幾筆（戰利水晶有 333 筆），其餘給數量與連結
  var USES_CHECKED = '配方、NPC 兌換、任務交付、製作理符、軍需品調達、部隊工房、收藏品交納';
  var USES_NOT_COVERED = '分解、精選、專家交納、雇員探險、無人島、園藝配種';
  var usesCache = {};
  function loadUses(id) {
    var s = id >> USES_SHARD_BITS;
    if (!usesCache[s]) {
      usesCache[s] = fetch('../../data/item-uses/' + s + '.json')
        .then(function (r) {
          if (r.status === 404) return { data: {} };
          if (!r.ok) throw new Error(r.status);
          return r.json();
        })
        .then(function (j) { return j.data || {}; })
        .catch(function () { delete usesCache[s]; return null; });   // null＝載入失敗（≠ 沒有用途），下次再試
    }
    return usesCache[s].then(function (d) { return d ? (d[id] || {}) : null; });
  }
  function useItemName(id) {
    if (id === 1) return '金幣';                  // items.json 裡金幣的名字是 "Gil"（CLAUDE.md）
    var it = itemById.get(id);
    return it ? it.name : '#' + id;
  }
  function useGroup(label, rows, more) {
    return '<div class="fold-row"><div class="nav-label">' + label + '</div>' +
      '<div class="src-list">' + rows.join('') + '</div>' +
      (more ? '<div class="note use-more">' + more + '</div>' : '') + '</div>';
  }
  function useRow(main, where) {
    return '<div class="src-row"><span class="src-d">' + main + '</span>' +
      (where ? '<span class="src-where">' + where + '</span>' : '') + '</div>';
  }
  // 這件物品在站上其他頁（同外觀、數值比較、傢俱圖鑑、料理…），內容由 assets/js/cross-links.js 補
  function xlHtml(it) { return '<nav class="xl" data-xl="item" data-id="' + it.id + '" data-name="' + esc(it.name) + '"></nav>'; }
  async function renderUses(el, id) {
    if (!el || id === 1) return;
    try { await ensureRecipes(); } catch (e) { /* 配方載不到時其餘用途照樣顯示 */ }
    var u = await loadUses(id);
    if (!el.isConnected) return;                // 等資料的期間已經換了物品
    var it = itemById.get(id);
    var nm = it ? it.name : '';
    var title = '♻️ 會用掉它的地方';
    if (u === null) {
      el.innerHTML = foldHtml('uses', title, '載入失敗', '<div class="note">用途資料載入失敗，請重新整理頁面。</div>');
      bindFolds(el);
      return;
    }

    var parts = [], groups = [];
    var ups = usedInByItem && usedInByItem.get(id);
    var recN = ups ? Array.from(ups).filter(visibleItem).length : 0;
    if (recN) {
      parts.push('配方 ' + recN.toLocaleString() + ' 項');
      groups.push(useGroup('製作材料', [useRow('用於 <b>' + recN.toLocaleString() + '</b> 項配方',
        '見上方「🔗 上下游配方」')]));
    }
    if (u.cur) {
      parts.push('貨幣');
      var href = u.cur[0] === 'gs'
        ? '../gold-saucer/' + (u.cur[1] === 'reputation' ? '?c=reputation' : '')
        : '../gc-exchange/?c=' + u.cur[1];
      groups.push(useGroup('拿去兌換', [useRow('這是一種貨幣——能換的東西太多，另有專頁：<a class="use-link" href="' + href + '">' +
        (u.cur[0] === 'gs' ? '🎰 金碟獎品價目表' : '🎖️ 貨幣變現排行（含收藏缺口）') + ' →</a>')]));
    }
    var xs = (u.x || []).filter(function (r) { return visibleItem(r[0]); });
    if (xs.length) {
      parts.push('兌換 ' + xs.length + ' 種');
      /* 收藏缺口（2026-11-23，第四輪 §5-1）：兌換列的 r[6] 是收藏對應 {c,label,path,sk,k}（不是收藏品就 0），
         由 scripts/lib/collection-owners.mjs 產生——與金碟頁、貨幣變現排行同一份，這裡不自己拼存檔鍵。
         變現排行只收 49 種貨幣；成就幣、戰利水晶、部族幣、季節活動幣…的收藏缺口在這裡算。
         同一件收藏品有好幾種價錢時取最便宜的；缺的那幾件獨立列一排（不受下面「最多 30 筆」限制）。 */
      var gapHtml = '', ownSets = {};
      var hasOwn = function (o) {
        // 存檔鍵與格式由資料的 own.sk／own.k 決定（collection-owners.mjs），讀法在 assets/js/collection-owned.js
        if (!ownSets[o.sk]) ownSets[o.sk] = CollectionOwned.read(o.sk);
        return CollectionOwned.has(ownSets[o.sk], o.k);   // k 是陣列（一件解鎖好幾格）＝任何一格標了就算有
      };
      var best = new Map();
      xs.forEach(function (r) { if (r[6]) { var b = best.get(r[0]); if (!b || r[2] < b[2]) best.set(r[0], r); } });
      if (best.size) {
        var miss = [], gapCost = 0, gapOther = false, labels = [];
        best.forEach(function (r) {
          if (labels.indexOf(r[6].label) < 0) labels.push(r[6].label);
          if (!hasOwn(r[6])) { miss.push(r); gapCost += r[2]; if (r[3]) gapOther = true; }
        });
        miss.sort(function (a, b) { return a[2] - b[2] || a[0] - b[0]; });
        var noData = labels.filter(function (l) {
          var r = Array.from(best.values()).find(function (x) { return x[6].label === l; });
          return ownSets[r[6].sk] && ownSets[r[6].sk].size === 0;
        });
        parts.push(miss.length ? '收藏缺 ' + miss.length + ' 件' : '收藏已收齊');
        gapHtml = '<div class="use-gap">🧩 換得到的收藏品 <b>' + best.size + '</b> 件，' +
          (miss.length
            ? '你還缺 <b>' + miss.length + '</b> 件，全換要 <b>' + gapCost.toLocaleString() + '</b> 個' + esc(nm) + (gapOther ? '（部分另需其他代價）' : '')
            : '<span class="use-done">你都有了 ✓</span>') + '</div>' +
          (miss.length ? (function () {
            var list = '<div class="use-gap-list">' + miss.map(function (r) {
              return '<a class="use-gap-chip" href="../../' + esc(r[6].path) + '?id=' + encodeURIComponent(CollectionOwned.firstKey(r[6].k)) + '" title="到收藏頁看這一格">' +
                esc(useItemName(r[0])) + ' <span class="use-sub">' + esc(r[6].label) + '・×' + r[2].toLocaleString() + '</span></a>';
            }).join('') + '</div>';
            // 缺很多件（成就幣 28 件）時一次攤開會佔掉整個手機畫面、把兌換清單推到很下面——收起來，摘要行照樣有數字
            return miss.length > 6 ? '<details class="use-gap-more"><summary>看是哪 ' + miss.length + ' 件</summary>' + list + '</details>' : list;
          })() : '') +
          (noData.length ? '<div class="note use-more">⚠ 沒有讀到「' + esc(noData.join('、')) + '」頁的進度，這幾本全部當成還沒有算——先去那幾頁把已有的勾起來。</div>' : '');
      }
      /* 依「在哪幾位 NPC 換」分組，地點每組只講一次。白銀陸行鳥的羽毛 179 筆全是同三位失物管理人，
         逐列各印一次三個地點，畫面就只剩重複的字。組的順序跟著各組第一筆的物品 id（資料已排好，固定不跳）。 */
      var bySig = new Map();
      xs.forEach(function (r) {
        var k = JSON.stringify([r[4], r[5]]);
        if (!bySig.has(k)) bySig.set(k, { places: r[4], more: r[5], rows: [] });
        bySig.get(k).rows.push(r);
      });
      /* 截到 30 筆的前提是「其餘的在 NPC 商店目錄看得到」。這件的兌換店目錄全都沒收時（戀人巧克力2021——往年活動的無名攤位，
         目錄刻意不收），叫人去目錄搜只會撲空，所以整份列出來。 */
      var anyCatalog = xs.some(function (r) { return r[4].some(function (p) { return p[3]; }); });
      var cap = anyCatalog ? USES_CAP : Infinity;
      var shown = 0, blocks = [];
      bySig.forEach(function (g) {
        if (shown >= cap) return;
        var take = g.rows.slice(0, cap - shown);
        shown += take.length;
        /* p[3]＝NPC 商店目錄有沒有這位 NPC 收這件：有才連；沒有只印字，點過去是空的比不連更糟。
           p[4]＝這位 NPC 只在季節活動期間出現（與目錄的「季節活動期間限定」同一份規則，scripts/lib/seasonal-npcs.mjs）——
           不註明的話往年活動的攤位看起來跟常駐商人一樣。目錄沒收的地點 11-24 起全是這種（無名的活動攤位整間不收）。 */
        // 一組地點全是季節活動時只在開頭標一次（逐個標在手機上會變成三行標籤夾三個地點）；混著常駐的才逐個標
        var allEv = g.places.length > 0 && g.places.every(function (p) { return p[4]; });
        var places = g.places.map(function (p) {
          var ev = p[4] && !allEv ? '<span class="use-ev">季節活動期間</span>' : '';
          return p[3]
            ? '<a class="use-link" href="../npc-shops/?m=' + p[1] + '&amp;q=' + encodeURIComponent(nm) + '" title="在 NPC 商店目錄看這位 NPC">' +
              esc(p[0]) + '（' + esc(p[2]) + '）</a>' + ev
            : '<span title="' + (p[4] ? '季節活動的攤位（多半是往年活動），NPC 商店目錄不收' : 'NPC 商店目錄沒收這間店') + '">' + esc(p[0]) + '（' + esc(p[2]) + '）</span>' + ev;
        }).join('、') + (g.more ? ' 等 ' + (g.places.length + g.more) + ' 處' : '');
        blocks.push('<div class="use-where">📍 ' + (allEv ? '<span class="use-ev use-ev-all">季節活動期間</span> ' : '') + places + '</div><div class="use-grid">' + take.map(function (r) {
          var other = r[3] ? r[3].map(function (o) { return '＋' + esc(useItemName(o[0])) + '×' + o[1].toLocaleString(); }).join(' ') : '';
          var col = r[6] ? (hasOwn(r[6]) ? ' <span class="use-col have">✓ ' + esc(r[6].label) + '</span>' : ' <span class="use-col">' + esc(r[6].label) + '</span>') : '';
          return '<div class="use-cell"><span class="use-cell-main">' + navChipHtml(r[0], useItemName(r[0]) + (r[1] > 1 ? ' ×' + r[1] : '')) + col + '</span>' +
            '<span class="src-where">付 ×' + r[2].toLocaleString() + (other ? ' ' + other : '') + '</span></div>';
        }).join('') + '</div>');
      });
      groups.push('<div class="fold-row"><div class="nav-label">拿去兌換（NPC 收它當代價）</div>' + gapHtml + blocks.join('') +
        (xs.length > cap ? '<div class="note use-more">另有 ' + (xs.length - cap) + ' 項——到 NPC 商店目錄搜「' + esc(nm) + '」看全部</div>' : '') + '</div>');
    }
    if (u.q && u.q.length) {
      parts.push('任務 ' + u.q.length + ' 個');
      groups.push(useGroup('任務交付', u.q.map(function (r) {
        return useRow('<a class="use-link" href="../quest-finder/?id=' + r[0] + '">' + esc(r[1]) + '</a>');
      }), '資料裡沒有交付數量。'));
    }
    if (u.l && u.l.length) {
      parts.push('理符 ' + u.l.length + ' 張');
      groups.push(useGroup('製作理符', u.l.map(function (r) {
        return useRow('<a class="use-link" href="../leves/?job=' + encodeURIComponent(r[2]) + '&amp;lv=' + r[3] + '">' + esc(r[1]) + '</a>',
          esc(r[2]) + ' Lv.' + r[3] + ' · 交 ×' + r[4]);
      })));
    }
    if (u.g && u.g.length) {
      parts.push('軍需品');
      groups.push(useGroup('軍需品調達（輪到這一件的那天才收）', u.g.map(function (r) {
        return useRow('<a class="use-link" href="../gc-exchange/?m=earn&amp;job=' + r[0] + '">' + esc(r[1]) + '</a>',
          '交 ×' + r[2] + ' → ' + r[3].toLocaleString() + ' 軍票');
      })));
    }
    if (u.w && u.w.length) {
      parts.push('部隊工房 ' + u.w.length + ' 件');
      groups.push(useGroup('部隊工房的建造素材', u.w.map(function (r) {
        return useRow('<a class="use-link" href="../fc-workshop/?id=' + r[0] + '">' + esc(r[1]) + '</a>' +
          (r[2] ? ' <span class="use-sub">' + esc(r[2]) + '</span>' : ''), '各階段合計 ×' + r[3].toLocaleString());
      })));
    }
    if (u.c) {
      parts.push('收藏品');
      groups.push(useGroup('收藏品交納', [useRow('這件可以收藏品的形式交納（採集或製作時要做成收藏品）')]));
    }

    /* 賣給 NPC 商店（第五輪 ③，2026-11-24）：u.s＝客戶端 Item.Price{Low}（遊戲的賣出價格），只有 > 0 才有。
       它不是「用途」——沒有用途時摘要照樣說「查不到」，後面再附賣價；這正是「能不能丟」那一刻要的數字。
       沒有 u.s 時**什麼都不說**：沒有查證過「0＝賣不了」，不替遊戲下結論。 */
    var sellHtml = '';
    if (u.s) {
      sellHtml = useGroup('賣給 NPC 商店', [useRow('每個 <b>' + u.s.toLocaleString() + '</b> 金幣',
        '遊戲資料裡的賣出價格')]);
    }
    var foot = '<div class="fold-row note">本站查的是：' + USES_CHECKED + '。沒收錄的用途：' + USES_NOT_COVERED + '。</div>';
    var sellSum = u.s ? '賣商店 ' + u.s.toLocaleString() + ' 金幣' : '';
    el.innerHTML = foldHtml('uses', title,
      parts.length ? esc(parts.concat(sellSum ? [sellSum] : []).join(' · ')) : '本站資料裡查不到' + (sellSum ? ' · ' + sellSum : ''),
      (groups.length ? groups.join('') : '<div class="fold-row">' + USES_CHECKED + '都沒有用到它。</div>') + sellHtml + foot);
    bindFolds(el);
  }
  function closeNodeModal() { nmCurrentId = null; $('#nodeModal').classList.remove('open'); }
  // 關閉節點視窗＝退回上一筆歷史，讓瀏覽器上/下頁與工具內導覽一致
  function backOrClose() { if (applied.node != null) history.back(); else closeNodeModal(); }

  // ===================== 賺錢排行 =====================
  //
  // 本頁原本只能「我想做這個 → 算成本」，但實際需求常常是反過來的：
  // 「我 90 級鍛造師，做什麼有賺頭？」
  //
  // 成本一律以**第一層直接材料的市價**計，並且**把水晶算進去**（水晶要花錢，
  // 排除掉會系統性高估利潤——這跟製作清單的「省略水晶」是不同的取捨：
  // 那邊是為了讓樹好讀，這邊是要算對錢）。
  var pfJobs = new Set();
  var pfHq = false;
  var pfRows = [];
  var pfSort = { key: 'perDay', dir: -1 };
  var pfBusy = false;
  var pfToken = 0;
  var pfMeta = null;

  // 欄位的計算方式放在表頭的 title（想知道才滑過去看），不佔畫面
  var PF_COLS = [
    { k: 'name',  t: '物品',      num: false },
    { k: 'level', t: '製作',      num: true },
    { k: 'sell',  t: '售價/個',   num: true, h: '自家伺服器目前最低價——要賣掉就得跟同一服的價競爭' },
    { k: 'cost',  t: '材料成本',  num: true, h: '第一層直接材料的全 DC 市價，含水晶，已加買方交易稅' },
    { k: 'net',   t: '淨利/輪',   num: true, h: '售價 ×(1−賣方稅) − 材料成本，一輪產出量計' },
    { k: 'rate',  t: '利潤率',    num: true, h: '淨利 ÷ 材料成本' },
    { k: 'vel',   t: '日銷量',    num: true, h: '該伺服器每日成交量' },
    { k: 'perDay', t: '日均可賺', num: true, h: '單件淨利 × 日成交量。假設成交量全被你吃下（實際會被別的製作者分掉），用途是把「賺很多但賣不掉」和「賺一點但走量」放在同一把尺上比' }
  ];

  // 取樣量大時會是好幾十次請求，逐批送並回報進度——一個不動的「查詢中…」
  // 掛 40 秒，使用者只會以為當掉了。每批 100 個是 Universalis 的單次上限。
  /* 失敗的批次一定要回報。2026-10-03 前這裡只在 `r && r.items` 時合併、失敗的批次直接略過：
     成品批失敗會落入下面「這一服沒人在架」的退路被標成「無競爭者」，材料批失敗會讓成本被低估、
     淨利虛高——兩種都會讓查價失敗看起來像商機，而且畫面上完全看不出來。
     「失敗」只算整批拿不到（r 是 null）；批次成功但某件不在回應裡，那是真的沒資料，不算。 */
  async function fetchInChunks(fn, ids, label, onProg, tokenOk, sc) {
    var out = {}, chunks = [], failed = [], failedChunks = 0;
    for (var i = 0; i < ids.length; i += 100) chunks.push(ids.slice(i, i + 100));
    for (var c = 0; c < chunks.length; c++) {
      if (!tokenOk()) return null;
      onProg(label, c + 1, chunks.length);
      var r = await fn(sc == null ? scope : sc, chunks[c], { listings: LISTINGS_CAP });
      if (r && r.items) Object.keys(r.items).forEach(function (k) { out[k] = r.items[k]; });
      else { failedChunks++; failed = failed.concat(chunks[c]); }
    }
    return { items: out, failed: failed, failedChunks: failedChunks, chunks: chunks.length };
  }


  /* ── 自己的製作數值：把硬門檻標出來 ─────────────────────────────────
     收益排行原本只看「賺多少」，但清單裡常常混著**你根本做不了**的配方——
     等級不夠、作業精度或加工精度不到配方的硬門檻。那不是「利潤低」，是「按不下去」。

     數值取自製作模擬器存的 `ffxiv_craftsim_stats`（`{v, lastJob, jobs:{jobId:{level,craftsmanship,control,cp}}}`）。
     **沒存過就完全靜默**——不提示、不預填、不標記，維持原本的行為。

     門檻欄位在 `data/craft-recipes.json`（`craftsmanshipReq`／`controlReq`／`lvl`），
     市場頁平常載的 `recipes.json` 沒有這些欄位，所以**延遲載**：只有在使用者存過數值、
     而且真的跑了一次收益掃描時才抓（那份 13,835 列不小）。 */
  // 台服官方職業名（＝recipes.json 的 job；data/official-terms.json，10-11 改，validate-official-terms.mjs 會比對）
  var CRAFT_JOBS = { 8: '木工師', 9: '鍛造師', 10: '甲冑師', 11: '金工師', 12: '皮革師', 13: '裁縫師', 14: '鍊金術師', 15: '烹調師' };
  var loadCraftRecipesRaw = lazyJson('../../data/craft-recipes.json');
  var myStats = null;          // { byJobName: { 鍊金術師: {level, craftsmanship, control} }, lastJob }
  var reqByItem = null;        // itemId -> { c, ct, lvl, job }（取門檻最低的那個職業）
  var reqPromise = null;

  function readMyStats() {
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem('ffxiv_craftsim_stats') || 'null'); } catch (e) { return null; }
    if (!raw || !raw.jobs) return null;
    var by = {};
    Object.keys(raw.jobs).forEach(function (id) {
      var n = CRAFT_JOBS[id];
      var s = raw.jobs[id];
      if (n && s && s.craftsmanship) by[n] = { level: s.level || 0, craftsmanship: s.craftsmanship || 0, control: s.control || 0 };
    });
    if (!Object.keys(by).length) return null;
    return { byJobName: by, lastJob: CRAFT_JOBS[raw.lastJob] || null };
  }

  function ensureReqs() {
    if (reqByItem) return Promise.resolve(reqByItem);
    if (reqPromise) return reqPromise;
    reqPromise = loadCraftRecipesRaw()
      .then(function (db) {
        var c = db.columns, ix = {};
        c.forEach(function (k, i) { ix[k] = i; });
        reqByItem = new Map();
        for (var i = 0; i < db.data.length; i++) {
          var row = db.data[i];
          var itemId = row[ix.itemId];
          var rec = {
            c: row[ix.craftsmanshipReq] || 0,
            ct: row[ix.controlReq] || 0,
            lvl: row[ix.lvl] || 0,
            job: CRAFT_JOBS[row[ix.jobId]] || null,
          };
          var cur = reqByItem.get(itemId);
          // 同一件可能有多個職業的配方，取「最好做的」那個當代表
          if (!cur || (rec.lvl < cur.lvl) || (rec.lvl === cur.lvl && rec.c < cur.c)) reqByItem.set(itemId, rec);
        }
        return reqByItem;
      })
      .catch(function () { reqByItem = new Map(); return reqByItem; });   // 抓不到就當作沒有，不擋掃描
    return reqPromise;
  }

  /* 「套用我的數值」——**刻意做成按鈕而不是自動預填**。
     提案原本寫「有存數值就預填職業／等級」，但那樣使用者一打開分頁就會看到自己沒設過的篩選，
     而且不知道東西為什麼變少。做成一鍵、可反悔，效果一樣但不會嚇到人。
     沒存過數值時這顆鈕根本不顯示（提案要求的「完全靜默」）。 */
  function applyMyStats() {
    var st = readMyStats();
    if (!st) return;
    var jobs = Object.keys(st.byJobName);
    // 只挑有練到的職業（等級 > 1），全都是預設值時就不挑職業、只設等級
    var real = jobs.filter(function (n) { return st.byJobName[n].level > 1; });
    pfJobs.clear();
    real.forEach(function (n) { pfJobs.add(n); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-pfjob]'), function (chip) {
      chip.classList.toggle('active', pfJobs.has(chip.dataset.pfjob));
    });
    var top = 0;
    real.forEach(function (n) { top = Math.max(top, st.byJobName[n].level); });
    if (top > 0) { $('#pfMax').value = top; $('#pfMin').value = Math.max(1, top - 10); }
    notify('已套用製作模擬器存的數值：' + (real.length ? real.join('、') : '（未設定職業）') +
      (top ? '　等級 ' + Math.max(1, top - 10) + '–' + top : ''), 'ok');
  }

  /** 這一列以使用者的數值做不做得了？回 null＝沒存數值或查無門檻（不標記）。 */
  function gateOf(row) {
    if (!myStats || !reqByItem) return null;
    var req = reqByItem.get(row.id);
    if (!req) return null;
    var s = myStats.byJobName[row.job];
    if (!s) return null;
    var why = [];
    if (req.lvl && s.level && s.level < req.lvl) why.push('等級 ' + s.level + ' < ' + req.lvl);
    if (req.c && s.craftsmanship < req.c) why.push('作業精度 ' + s.craftsmanship + ' < ' + req.c);
    if (req.ct && s.control < req.ct) why.push('加工精度 ' + s.control + ' < ' + req.ct);
    return why.length ? why.join('、') : null;
  }
  function pfCandidates(min, max, limit) {
    var out = [];
    recipesByItem.forEach(function (r, id) {
      var it = itemById.get(id);
      if (!it || !it.name || !it.marketable) return;      // 賣不掉的東西談不上利潤
      if (!PatchGate.released(it.patch, gamePatch)) return; // 台服未開放
      var jm = recipeJobsByItem.get(id);
      if (!jm || !jm.size) return;
      var best = null;
      jm.forEach(function (j) {
        if (pfJobs.size && !pfJobs.has(j.job)) return;
        if (min != null && j.level < min) return;
        if (max != null && j.level > max) return;
        if (!best || j.level < best.level) best = j;       // 同物品取門檻最低的職業
      });
      if (!best) return;
      out.push({ id: id, r: r, job: best });
    });
    // 取樣策略：等級高的先（收益通常也高），同級按 id 穩定排序。
    // total 要一起回傳——被截掉多少必須讓使用者知道，否則他會以為
    // 「鍊金術師全等級」只有 250 個配方（實際 1081 個）。
    out.sort(function (a, b) { return b.job.level - a.job.level || a.id - b.id; });
    return { list: out.slice(0, limit), total: out.length };
  }

  function recOf(lst, id) {
    var d = lst && lst.items ? lst.items[id] : null;
    return d ? { listings: d.listings || [], upload: d.lastUploadTime || 0, cap: LISTINGS_CAP } : null;
  }

  async function runProfitScan() {
    if (pfBusy) return;
    var token = ++pfToken;
    pfBusy = true;
    var body = $('#profitBody');
    body.innerHTML = '<div class="loading">載入配方…</div>';
    try { await ensureRecipes(); }
    catch (e) { body.innerHTML = '<div class="error">配方資料載入失敗，請稍後再試。</div>'; pfBusy = false; return; }
    if (token !== pfToken) { pfBusy = false; return; }

    var min = $('#pfMin').value === '' ? null : Math.max(1, parseInt($('#pfMin').value, 10) || 1);
    var max = $('#pfMax').value === '' ? null : Math.max(1, parseInt($('#pfMax').value, 10) || 1);
    if (min != null && max != null && min > max) { var t = min; min = max; max = t; $('#pfMin').value = min; $('#pfMax').value = max; }
    var limit = parseInt($('#pfLimit').value, 10) || 60;

    /* 有存過製作數值才載門檻表（13,835 列不小）。沒存過完全靜默，行為與以前一樣。 */
    myStats = readMyStats();
    if (myStats) { try { await ensureReqs(); } catch (e) { /* 抓不到就不標記，不擋掃描 */ } }
    if (token !== pfToken) { pfBusy = false; return; }

    var cand = pfCandidates(min, max, limit);
    var cands = cand.list;
    if (!cands.length) {
      body.innerHTML = '<div class="search-note">沒有符合條件的配方' +
        (pfJobs.size ? '（職業：' + esc(Array.from(pfJobs).join('、')) + '）' : '') +
        (min != null || max != null ? '（等級 ' + (min == null ? 1 : min) + '–' + (max == null ? '不限' : max) + '）' : '') +
        '。放寬條件再試一次。</div>';
      pfBusy = false; return;
    }

    var prodIds = cands.map(function (c) { return c.id; });
    var ingSet = new Set();
    cands.forEach(function (c) { c.r.ingredients.forEach(function (g) { ingSet.add(g.itemId); }); });
    var ingIds = Array.from(ingSet);

    // ⚠ 賣與買是兩個不同的範圍，不能共用一次查詢：
    //   售價／日銷量 → **自家伺服器**（掛售只能在自己那一服，別服的最低價你掛不上去）
    //   材料成本     → 全 DC（採購可以跨服）
    var sellScope = homeWorld == null ? scope : homeWorld;
    var totalReq = Math.ceil(prodIds.length / 100) * 2 + Math.ceil(ingIds.length / 100);
    var setProg = function (label, i, n) {
      body.innerHTML = '<div class="loading">' + esc(label) + '（第 ' + i + '/' + n + ' 批）…<br>' +
        '<span class="note">' + cands.length + ' 項成品 · ' + ingIds.length + ' 種材料 · 共約 ' + totalReq +
        ' 次查詢 · 售價看 ' + esc(homeLabel() || scopeLabel()) + '、材料看 ' + esc(scopeLabel()) + '</span></div>';
    };
    var alive = function () { return token === pfToken; };

    var prodLst, prodAgg, ingLst;
    try {
      prodLst = await fetchInChunks(Universalis.fetchListings, prodIds, '查詢成品售價', setProg, alive, sellScope);
      if (!alive()) { pfBusy = false; return; }
      prodAgg = await fetchInChunks(function (s, ids) { return Universalis.fetchAggregated(s, ids); },
        prodIds, '查詢成品成交量', setProg, alive, sellScope);
      if (!alive()) { pfBusy = false; return; }
      ingLst = await fetchInChunks(Universalis.fetchListings, ingIds, '查詢材料行情', setProg, alive, scope);
    } catch (e) { prodLst = null; }
    if (!alive()) { pfBusy = false; return; }
    if (!prodLst) {
      body.innerHTML = '<div class="error">無法連線 Universalis，請稍後再試或按頁首「↻ 重新整理」。</div>';
      pfBusy = false; return;
    }

    var failP = new Set(prodLst.failed || []);
    var failI = new Set((ingLst && ingLst.failed) || []);
    var failN = [prodLst, prodAgg, ingLst].reduce(function (s, x) { return s + ((x && x.failedChunks) || 0); }, 0);
    var allN = [prodLst, prodAgg, ingLst].reduce(function (s, x) { return s + ((x && x.chunks) || 0); }, 0);
    var lost = 0;

    pfRows = [];
    cands.forEach(function (c) {
      var it = itemById.get(c.id);
      // 成品的掛單批查價失敗：不知道這一服有沒有人在賣，不能走下面「沒人在架」的均價退路
      if (failP.has(c.id)) { lost++; return; }
      var aggIt = prodAgg && prodAgg.items ? prodAgg.items[c.id] : null;
      var side = aggIt && aggIt[pfHq ? 'hq' : 'nq'];
      // 售價不加買方稅（賣方收到的是標價，再被抽賣方稅）。
      // ⚠ 限定自家伺服器後，很多成品**在這一服根本沒人在架**——早期版本直接
      //    跳過，結果整張表變空。沒人在架不是「沒有價值」，而是「沒有競爭者」，
      //    是這個功能最該告訴你的情況之一。退而用該服近期成交均價估，並標示來源。
      var sq = quoteFrom(recOf(prodLst, c.id), c.id, 1, pfHq);
      var sellUnit = null, basis = 'listing';
      if (sq) sellUnit = sq.minUnit;
      else {
        var ap = side && side.averageSalePrice;
        var p = ap && (ap.world || ap.dc);
        if (p && p.price > 0) { sellUnit = p.price; basis = 'avg'; }
      }
      if (sellUnit == null) return;                      // 既無在架也無成交紀錄
      var y = c.r.yield || 1;
      var cost = 0, na = 0, nf = 0;
      c.r.ingredients.forEach(function (g) {
        // 查價失敗（nf）與真的沒人賣（na）分開算：前者重查就可能有價，後者重查也沒有
        if (failI.has(g.itemId)) { nf++; return; }
        var q = quoteBuy(recOf(ingLst, g.itemId), g.itemId, g.qty, false);   // 含買方稅
        if (q) cost += q.total; else na++;
      });
      var gross = sellUnit * y;
      var net = gross * (1 - taxSell) - cost;
      var vq = side && side.dailySaleVelocity;
      var vel = vq && (vq.world || vq.dc) ? (vq.world || vq.dc).quantity : 0;
      pfRows.push({
        id: c.id, name: it ? it.name : '#' + c.id, level: c.job.level, job: c.job.job,
        stars: c.job.stars || 0, yield: y, sell: sellUnit, cost: cost, net: net,
        rate: cost > 0 ? net / cost : null, vel: vel,
        perDay: vel > 0 ? (net / y) * vel : 0,       // 單件淨利 × 市場日成交量
        na: na, nf: nf, stale: !!(sq && sq.stale), basis: basis
      });
    });
    pfMeta = { fail: { chunks: failN, of: allN, lost: lost, ings: failI.size },
      scanned: cands.length, total: cand.total, priced: pfRows.length,
      ings: ingIds.length, min: min, max: max, limit: limit, reqs: totalReq,
      sellWhere: homeLabel() || scopeLabel(), buyWhere: scopeLabel(), noHome: homeWorld == null };
    pfBusy = false;
    renderProfitTab();
  }

  function renderProfitTab() {
    var body = $('#profitBody');
    var fail = pfMeta && pfMeta.fail;
    var failNote = fail && fail.chunks
      ? '<span class="flag danger" title="Universalis 那幾批沒有回應（逾時或限流）。成功的批次在快取裡，重查只會重抓失敗的部分">⚠ ' +
        fail.chunks + '／' + fail.of + ' 批查價失敗</span>' +
        (fail.lost ? fail.lost + ' 項成品沒查到售價、未列入；' : '') +
        (fail.ings ? fail.ings + ' 種材料沒查到價，相關列標「材料查價失敗」並排在最後；' : '') +
        ' <button type="button" class="btn" id="pfRetry">↻ 重查</button>'
      : '';
    if (!pfRows.length) {
      // 空狀態該給下一步（UX empty-states），但一句就夠
      body.innerHTML = pfMeta
        ? (fail && fail.lost
          ? '<div class="note shop-hint">' + failNote + '</div>'
          : '<div class="search-note">取樣的 ' + pfMeta.scanned + ' 項都沒有在架商品，算不出售價。換個職業或等級區間再試。</div>')
        : '<div class="empty-state">選好職業與等級區間，按「💰 計算利潤」。</div>';
      return;
    }
    var rows = pfRows.slice().sort(function (a, b) {
      // 材料查價失敗的列成本被低估，不管依哪一欄排都放最後
      if (!!a.nf !== !!b.nf) return a.nf ? 1 : -1;
      var k = pfSort.key;
      var av = a[k], bv = b[k];
      if (k === 'name') return String(av).localeCompare(String(bv), 'zh-Hant') * pfSort.dir;
      if (av == null) av = -Infinity;
      if (bv == null) bv = -Infinity;
      return (av - bv) * pfSort.dir;
    });

    var head = PF_COLS.map(function (c) {
      var active = pfSort.key === c.k;
      var srt = active ? (pfSort.dir === 1 ? 'ascending' : 'descending') : 'none';
      return '<th' + (c.num ? ' class="num"' : '') + ' aria-sort="' + srt + '">' +
        '<button class="pf-sort' + (active ? ' on' : '') + '" data-pfsort="' + c.k + '"' +
        (c.h ? ' title="' + esc(c.h) + '"' : '') + '>' +
        esc(c.t) + (active ? (pfSort.dir === 1 ? ' ▲' : ' ▼') : '') + '</button></th>';
    }).join('');

    // 被截掉多少一定要講。不講的話「鍊金術師全等級」看起來就只有 250 個配方
    // （實際 1081 個），而且被砍掉的一律是低等級那一批。
    var cut = pfMeta.total > pfMeta.scanned
      ? '<span class="flag warn" title="被砍掉的一律是製作等級較低的那批">△ 符合 ' + pfMeta.total +
        ' 項，只取樣等級最高的 ' + pfMeta.scanned + ' 項</span>縮小等級區間或調大取樣可看到其餘。'
      : '';
    // 沒設主伺服器＝售價退回全 DC 最低價，那是「別服的價」，你掛不上去也賣不到
    if (pfMeta.noHome) {
      cut += (cut ? '<br>' : '') +
        '<span class="flag danger" title="掛售只能在自家伺服器，用別服的最低價當售價會讓利潤失真">⚠ 未設定我的伺服器</span>' +
        '售價暫以全 DC 估算，請在頁首選擇。';
    }

    // 計算方法的完整說明搬進表頭的 title（滑過才看）與文件；這裡只留
    // 「這份結果是用什麼算的」一行事實，加上真的會影響判讀的截斷／未設伺服器警告。
    body.innerHTML =
      '<div class="note shop-hint">' + (failNote ? failNote + '<br>' : '') + cut + (cut ? '<br>' : '') +
      '取樣 <b>' + pfMeta.scanned + '</b> 項，<b>' + pfMeta.priced + '</b> 項有售價　·　' +
      '售價看 <b>' + esc(pfMeta.sellWhere) + '</b>（扣 ' + pctTxt(taxSell) + ' 賣方稅）　·　' +
      '材料看 <b>' + esc(pfMeta.buyWhere) + '</b>（加 ' + pctTxt(taxBuy) + ' 買方稅）</div>' +
      '<div class="shop-scroll"><table class="listings pf-table rows-m"><thead><tr>' + head + '</tr></thead><tbody>' +
      rows.map(function (r) {
        var netCls = r.net > 0 ? 'good' : r.net < 0 ? 'bad' : '';
        var arrow = r.net > 0 ? '▲' : r.net < 0 ? '▼' : '＝';
        var it = itemById.get(r.id);
        return '<tr>' +
          '<td class="rm-n"><div class="pf-name">' +
            '<img class="pf-ic" src="' + iconUrl(it) + '" alt="" loading="lazy" onerror="this.style.visibility=\'hidden\'">' +
            '<div class="pf-nm"><span class="plan-node" data-node="' + r.id + '" role="button" tabindex="0" title="查看行情與配方">' + esc(r.name) + '</span>' + copyBtn(r.name) +
            (r.yield > 1 ? ' <span class="plan-of">×' + r.yield + '/輪</span>' : '') +
            (function () {
              /* **做不了 ≠ 利潤低**。等級或精度不到配方的硬門檻時，這一列按下去也做不出來，
                 所以獨立標出來而不是讓它混在利潤排序裡。沒存數值時 gateOf 回 null，什麼都不畫。 */
              var g = gateOf(r);
              return g ? '<span class="flag-run"><span class="flag bad" title="你目前的製作數值做不了這個配方：' +
                esc(g) + '">✗ 做不了</span></span>' : '';
            })() +
            ((r.na || r.nf || r.stale || r.basis === 'avg') ? '<span class="flag-run">' +
              (r.nf ? '<span class="flag danger" title="有 ' + r.nf + ' 種材料那一批查價失敗，成本被低估；按上方「↻ 重查」">⚠ 材料查價失敗</span>' : '') +
              (r.na ? '<span class="flag warn" title="有 ' + r.na + ' 種材料查不到市價，成本被低估">△ 缺 ' + r.na + ' 項材料價</span>' : '') +
              (r.stale ? '<span class="flag warn" title="售價資料可能已過期">△ 舊價</span>' : '') +
              (r.basis === 'avg' ? '<span class="flag info" title="你的伺服器目前沒人在賣，售價改用該服近期成交均價估算——沒有競爭者，價格可以自己開">ⓘ 無競爭者</span>' : '') +
              '</span>' : '') +
            '</div></div></td>' +
          '<td class="num" data-l="製作">' + esc(r.job) + ' ' + r.level + (r.stars ? Array(r.stars + 1).join('★') : '') + '</td>' +
          '<td class="num" data-l="售價">' + fmt(r.sell) + '</td>' +
          '<td class="num" data-l="材料">' + fmt(r.cost) + '</td>' +
          '<td class="num ' + netCls + '" data-l="淨利">' + arrow + ' ' + (r.net < 0 ? '−' : '') + fmt(Math.abs(r.net)) + '</td>' +
          '<td class="num ' + netCls + '" data-l="利潤率">' + (r.rate == null ? '—' : (r.rate < 0 ? '−' : '＋') + Math.abs(Math.round(r.rate * 100)) + '%') + '</td>' +
          '<td class="num" data-l="日銷量">' + (r.vel > 0 ? (Math.round(r.vel * 10) / 10) : '<span class="flag warn">△ 0</span>') + '</td>' +
          '<td class="num rm-m ' + (r.perDay > 0 ? 'good' : '') + '" data-l="日均可賺">' + (r.perDay > 0 ? fmt(r.perDay) : '—') + '</td>' +
          '</tr>';
      }).join('') + '</tbody></table></div>';
  }

  // ===================== 我的清單 =====================
  function saveAsList() {
    if (!craft.length) return;
    var name = prompt('清單名稱：', '製作清單 ' + (lists.length + 1));
    if (name == null) return;
    name = name.trim() || ('製作清單 ' + (lists.length + 1));
    var now = Date.now();
    lists.push({ id: 'L' + now + Math.floor(Math.random() * 1000), name: name, createdAt: now, updatedAt: now, items: craft.map(function (c) { return { itemId: c.itemId, qty: c.qty }; }) });
    saveLists(); renderLists();
    notify('已儲存清單「' + name + '」', 'ok');
  }
  function loadList(id) {
    var l = lists.find(function (x) { return x.id === id; });
    if (!l) return;
    craft = l.items.slice(0, MAX_CRAFT_ITEMS).map(function (c) { return { itemId: c.itemId, qty: c.qty }; });
    if (l.items.length > MAX_CRAFT_ITEMS) notify('此清單有 ' + l.items.length + ' 件，超過上限，已載入前 ' + MAX_CRAFT_ITEMS + ' 件。', 'err');
    saveDraft(); updateCraftCount(); switchTab('craft'); renderCraft();
  }
  function renameList(id) {
    var l = lists.find(function (x) { return x.id === id; });
    if (!l) return;
    var n = prompt('新名稱：', l.name);
    if (n == null) return;
    l.name = n.trim() || l.name; l.updatedAt = Date.now(); saveLists(); renderLists();
  }
  function deleteList(id) {
    var l = lists.find(function (x) { return x.id === id; });
    if (!l) return;
    askConfirm('刪除清單「' + l.name + '」？', true).then(function (ok) {
      if (!ok) return;
      lists = lists.filter(function (x) { return x.id !== id; }); saveLists(); renderLists();
      notify('已刪除清單「' + l.name + '」', 'ok');
    });
  }
  // 展開狀態只記在記憶體：改名／刪除後整區會重繪，不希望使用者剛展開的卡被收回去。
  // 不寫進 localStorage——清單會增減，存了反而留下一堆已刪清單的殘留鍵。
  var listOpen = {};
  var SL_ICONS = 6;   // 收合時最多排幾個圖示，其餘用「+N」帶過

  function listItemName(c) { var it = itemById.get(c.itemId); return it ? it.name : '#' + c.itemId; }

  function listItemsHtml(l) {
    if (!l.items.length) return '<div class="note">這份清單是空的。</div>';
    return '<div class="sl-items">' + l.items.map(function (c) {
      var nm = listItemName(c);
      return '<div class="sl-cell"><button type="button" class="sl-item" data-goto="' + c.itemId + '" title="查看「' + esc(nm) + '」的市價">' +
        '<img class="sl-ic" src="' + iconUrl(itemById.get(c.itemId)) + '" alt="" loading="lazy" onerror="this.style.visibility=\'hidden\'">' +
        '<span class="sl-inm">' + esc(nm) + '</span>' +
        '<span class="sl-qty">×' + c.qty + '</span></button>' + copyBtn(nm) + '</div>';
    }).join('') + '</div>';
  }

  function renderLists() {
    var body = $('#listsBody');
    if (!lists.length) { body.innerHTML = '<div class="empty-state">還沒有儲存任何清單。<br>在「製作清單」分頁按「💾 另存為清單」即可建立。</div>'; return; }
    body.innerHTML = lists.slice().sort(function (a, b) { return b.updatedAt - a.updatedAt; }).map(function (l) {
      // 「項」＝不同品項數，「件」＝總數量。兩個數字常常差很多（4 項 120 件），
      // 只給其中一個會讓人誤判這份清單的規模。
      var units = l.items.reduce(function (s, c) { return s + (Number(c.qty) || 0); }, 0);
      var ics = l.items.slice(0, SL_ICONS).map(function (c) {
        return '<img src="' + iconUrl(itemById.get(c.itemId)) + '" alt="" loading="lazy" onerror="this.style.visibility=\'hidden\'">';
      }).join('');
      if (l.items.length > SL_ICONS) ics += '<span class="sl-more">+' + (l.items.length - SL_ICONS) + '</span>';
      return '<details class="fold saved-fold"' + (listOpen[l.id] ? ' open' : '') + ' data-lid="' + l.id + '">' +
        '<summary>' +
          '<span class="sl-main"><span class="sl-nm">' + esc(l.name) + '</span>' +
          '<span class="sl-meta">' + l.items.length + ' 項 · 共 ' + fmt(units) + ' 件 · 更新於 ' +
            new Date(l.updatedAt).toLocaleDateString('zh-TW') + '</span></span>' +
          // 圖示只是輔助辨識，品名在展開後才是正式資訊，故對輔助技術隱藏
          (ics ? '<span class="sl-ics" aria-hidden="true">' + ics + '</span>' : '') +
          '<span class="sl-acts">' +
            '<button class="btn primary" type="button" data-act="load" data-id="' + l.id + '">載入</button>' +
            '<button class="btn" type="button" data-act="rename" data-id="' + l.id + '">改名</button>' +
            '<button class="btn danger" type="button" data-act="del" data-id="' + l.id + '">刪除</button>' +
          '</span>' +
        '</summary>' +
        '<div class="fold-b">' + listItemsHtml(l) + '</div></details>';
    }).join('');

    // ⚠ toggle 不冒泡，只能逐個掛（同 bindFolds 的理由）
    body.querySelectorAll('details[data-lid]').forEach(function (d) {
      d.addEventListener('toggle', function () { listOpen[d.getAttribute('data-lid')] = d.open; });
    });
    // 這三顆鈕在 <summary> 裡，不擋掉預設行為的話按「刪除」會順手把卡片展開
    body.querySelectorAll('[data-act]').forEach(function (el) {
      var act = el.getAttribute('data-act'), id = el.getAttribute('data-id');
      el.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        if (act === 'load') loadList(id); else if (act === 'rename') renameList(id); else if (act === 'del') deleteList(id);
      });
    });
    body.querySelectorAll('[data-goto]').forEach(function (el) {
      el.addEventListener('click', function () { navTo({ node: Number(el.getAttribute('data-goto')) }); });
    });
  }

  function exportLists() {
    var blob = new Blob([JSON.stringify({ schema: 'sgt-market-lists', exported: new Date().toISOString(), lists: lists }, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'market-lists.json'; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }
  function importLists(file) {
    var fr = new FileReader();
    fr.onload = function () {
      try {
        var obj = JSON.parse(fr.result);
        var incoming = Array.isArray(obj) ? obj : (obj.lists || []);
        if (!Array.isArray(incoming) || !incoming.length) { notify('檔案內沒有清單資料。', 'err'); return; }
        var ok = 0;
        incoming.forEach(function (l) {
          if (l && Array.isArray(l.items)) {
            lists.push({ id: 'L' + Date.now() + Math.floor(Math.random() * 100000), name: (l.name || '匯入清單'), createdAt: l.createdAt || Date.now(), updatedAt: Date.now(), items: l.items.filter(function (c) { return c && c.itemId; }).slice(0, MAX_CRAFT_ITEMS).map(function (c) { return { itemId: Number(c.itemId), qty: Math.max(1, Number(c.qty) || 1) }; }) });
            ok++;
          }
        });
        saveLists(); renderLists();
        notify('已匯入 ' + ok + ' 份清單。', 'ok');
      } catch (e) { notify('匯入失敗：檔案格式錯誤。', 'err'); }
    };
    fr.readAsText(file);
  }

  /* ===================== 補收藏（收藏缺口採買清單）=====================
     把站內收藏頁「還沒取得」且「買得到」的項目湊成一份採買清單。

     進度來自各收藏頁自己的 localStorage（`ffxiv_*_owned`），本頁**只讀不寫**——
     使用者的收藏進度是那幾頁的資產，這裡動它會很難追。

     ⚠ 已取得與否的判定要**沿用各頁的 keyOf**，不能一律當成數字 id：
     引擎預設的 key 是 `'id:' + e.id`，但寵物頁沿用舊存檔格式、存的是純數字。
     搞錯的後果是「整份收藏都顯示成未取得」，而畫面上看起來很正常。

     髮型的解鎖道具 id 不叫 itemId：`hairstyles.json` 的 `id` 就是樣式書的道具 id（44/44，名稱逐字相同）。
     2026-12-13 前這裡寫「髮型全部沒有 itemId、查不了價」而沒收，那是看錯欄位（共用對照表 scripts/lib/collection-owners.mjs 同一個錯）。 */
  var CG_SOURCES = [
    { key: 'mounts', name: '坐騎', file: '../../data/mounts.json', ls: 'ffxiv_mounts_owned', numeric: false },
    { key: 'minions', name: '寵物', file: '../../data/minions.json', ls: 'ffxiv_minions_owned', numeric: true },
    { key: 'orchestrion', name: '樂譜', file: '../../data/orchestrion.json', ls: 'ffxiv_orchestrion_owned', numeric: false },
    { key: 'barding', name: '鳥鞍', file: '../../data/barding.json', ls: 'ffxiv_barding_owned', numeric: false },
    { key: 'emotes', name: '表情', file: '../../data/emotes.json', ls: 'ffxiv_emotes_owned', numeric: false },
    { key: 'hairstyles', name: '髮型', file: '../../data/hairstyles.json', ls: 'ffxiv_hairstyles_owned', numeric: false, itemOf: function (e) { return e.id; } }
  ];
  var cgPicked = new Set(CG_SOURCES.map(function (s) { return s.key; }));
  var cgCache = {};        // key -> 該收藏的完整 data（只載一次）
  var cgRows = null;       // 上次算出的結果
  var cgBusy = false;

  function cgKeyOf(src, e) {
    // 與各收藏頁的 keyOf 對齊（見上方註解）
    if (src.numeric) return e.id;
    return e.id != null ? 'id:' + e.id : 'name:' + e.name;
  }

  async function cgLoad(src) {
    if (cgCache[src.key]) return cgCache[src.key];
    var j = await fetch(src.file).then(function (r) { return r.json(); });
    cgCache[src.key] = j.data || [];
    return cgCache[src.key];
  }

  async function cgCompute() {
    if (cgBusy) return;
    cgBusy = true;
    var body = $('#collectBody');
    body.innerHTML = '<div class="search-note">讀取收藏進度…</div>';
    try {
      var picked = CG_SOURCES.filter(function (s) { return cgPicked.has(s.key); });
      if (!picked.length) { body.innerHTML = '<div class="empty-state">先選至少一種收藏類別。</div>'; cgBusy = false; return; }

      var missing = [];
      for (var i = 0; i < picked.length; i++) {
        var src = picked[i];
        var list = await cgLoad(src);
        var owned = CollectionOwned.read(src.ls);          // 鍵一律是字串（assets/js/collection-owned.js）
        for (var j2 = 0; j2 < list.length; j2++) {
          var e = list[j2];
          if (owned.has(String(cgKeyOf(src, e)))) continue; // 已取得
          var iid = src.itemOf ? src.itemOf(e) : e.itemId;
          if (!iid) continue;                                // 沒有對應道具＝買不到
          var it = itemById.get(iid);
          if (!it || !it.marketable) continue;               // 不可交易
          if (!PatchGate.released(it.patch, gamePatch)) continue;
          missing.push({ src: src, entry: e, item: it });
        }
      }
      if (!missing.length) {
        body.innerHTML = '<div class="search-note">選到的類別裡，沒有「未取得且買得到」的項目——可能已經收齊，或這些收藏都不在市場板上流通。</div>';
        cgBusy = false; return;
      }

      body.innerHTML = '<div class="search-note">查詢 ' + missing.length + ' 件的市價…</div>';
      var agg = await Universalis.fetchAggregated(scope, missing.map(function (m) { return m.item.id; }));
      if (!agg) {
        body.innerHTML = '<div class="search-note err">查價失敗，請按上方「↻ 重新整理」再試。</div>';
        cgBusy = false; return;
      }
      cgRows = missing.map(function (m) {
        var a = agg.items[m.item.id];
        var nq = (a && a.nq) || {};
        var minL = nq.minListing && (nq.minListing.dc || nq.minListing.world);
        var avg = nq.averageSalePrice && (nq.averageSalePrice.dc || nq.averageSalePrice.world);
        var vel = nq.dailySaleVelocity && (nq.dailySaleVelocity.dc || nq.dailySaleVelocity.world);
        return {
          srcName: m.src.name, srcKey: m.src.key,
          id: m.item.id, name: m.item.name, icon: m.item.icon,
          collName: m.entry.name || m.item.name,
          price: minL ? minL.price : null,
          world: minL && minL.worldId ? Universalis.worldName(minL.worldId) : null,
          avg: avg ? avg.price : null,
          vel: vel ? vel.quantity : 0
        };
      });
      cgRender();
    } catch (e) {
      $('#collectBody').innerHTML = '<div class="search-note err">讀取失敗：' + esc(e.message) + '</div>';
    }
    cgBusy = false;
  }

  function cgRender() {
    var body = $('#collectBody');
    if (!cgRows) { body.innerHTML = '<div class="empty-state">選好收藏類別，按「🔍 查缺口與價格」。</div>'; return; }
    // 買得到的排前面、便宜的排前面；買不到的沉底。排序鍵是價格（這份清單不會邊看邊變，
    // 與製作計畫那種「邊操作邊看」的清單不同，依價格排是使用者要的）
    var rows = cgRows.slice().sort(function (a, b) {
      var ap = a.price == null ? Infinity : a.price, bp = b.price == null ? Infinity : b.price;
      return ap - bp || a.id - b.id;
    });
    var buyable = rows.filter(function (r) { return r.price != null; });
    var total = buyable.reduce(function (s, r) { return s + r.price; }, 0);

    var byCat = {};
    rows.forEach(function (r) { byCat[r.srcName] = (byCat[r.srcName] || 0) + 1; });
    var summary = Object.keys(byCat).map(function (k) { return k + ' ' + byCat[k]; }).join('、');

    var html = '<div class="search-note">還沒取得且買得到的共 <b>' + rows.length + '</b> 件（' + esc(summary) + '）；' +
      '其中 <b>' + buyable.length + '</b> 件目前有人在賣，全買齊約需 <b>' + fmt(total) + '</b>' +
      '<span class="dim">（各取最低在架價，未計 ' + Math.round(Universalis.TAX_RATE * 100) + '% 交易稅；同一件只算一個）</span></div>';

    html += '<table class="listings"><thead><tr>' +
      '<th>類別</th><th>收藏名</th><th>道具</th><th class="num">最低在架</th><th class="num">近期均價</th><th class="num">日銷量</th><th></th>' +
      '</tr></thead><tbody>';
    rows.forEach(function (r) {
      html += '<tr' + (r.price == null ? ' class="cg-noprice"' : '') + '>' +
        '<td>' + esc(r.srcName) + '</td>' +
        '<td>' + esc(r.collName) + '</td>' +
        '<td>' + (r.icon ? '<img class="ic" src="' + esc(ICON_CDN + r.icon) + '" alt="" loading="lazy">' : '') +
          '<a href="#item=' + r.id + '" data-cgitem="' + r.id + '">' + esc(r.name) + '</a> ' + copyBtn(r.name) + '</td>' +
        '<td class="num">' + (r.price != null ? fmt(r.price) + (r.world ? ' <span class="dim">' + esc(r.world) + '</span>' : '') : '<span class="dim">無人在賣</span>') + '</td>' +
        '<td class="num">' + (r.avg != null ? fmt(r.avg) : '<span class="dim">—</span>') + '</td>' +
        '<td class="num dim">' + (Math.round(r.vel * 10) / 10) + '</td>' +
        '<td><button class="btn" data-cgadd="' + r.id + '">＋ 加入清單</button></td>' +
        '</tr>';
    });
    html += '</tbody></table>';
    body.innerHTML = html;
  }

  function renderCollectTab() {
    document.querySelectorAll('#cgRow [data-cg]').forEach(function (b) {
      b.classList.toggle('active', cgPicked.has(b.getAttribute('data-cg')));
    });
    cgRender();
  }

  // ===================== 分頁 / 瀏覽歷史（上一頁/下一頁）=====================
  // 用 History API 讓瀏覽器上一頁/下一頁可在「分頁 → 物品詳情 → 節點視窗」之間
  // 逐步前進後退，而不是一按上一頁就離開整個工具回首頁。
  // 狀態 nav = { tab, detail(物品查詢選中的物品), node(節點視窗開啟的物品) }。
  var applied = { tab: 'search', detail: null, node: null };

  function setTab(name) {
    document.querySelectorAll('.tab').forEach(function (t) { t.classList.toggle('active', t.getAttribute('data-tab') === name); });
    document.querySelectorAll('.tab-panel').forEach(function (p) { p.classList.toggle('active', p.id === 'tab-' + name); });
    if (name === 'craft') renderCraft();
    if (name === 'lists') renderLists();
    if (name === 'profit') renderProfitTab();
    if (name === 'collect') renderCollectTab();
  }

  var listY = 0;                     // 打開物品頁之前，結果列捲到哪裡
  function closeDetail() {
    $('#itemDetail').innerHTML = ''; currentDetailId = null; detailDraw = null;
    $('#tab-search').classList.remove('has-detail');
    if (!$('#searchInput').value.trim() && !searchOut.length) renderRecent();
  }
  // 從結果列點進來的用上一頁回去（不多留一筆歷史）；從別的頁面直接連進來的，上一頁會離開本站，改成關掉物品頁
  function backToList() {
    if (history.state && history.state.fromList) history.back();
    else navTo({ detail: null, node: null });
  }

  // 套用某個歷史狀態到畫面（不再寫入歷史）
  function applyNav(s) {
    s = s || { tab: 'search', detail: null, node: null };
    if (s.tab !== applied.tab) setTab(s.tab);
    if (s.tab === 'search' && s.detail !== applied.detail) {
      if (s.detail != null) showDetail(s.detail);
      else closeDetail();
      if (s.detail != null && applied.detail == null) { listY = window.scrollY; if (listY) window.scrollTo(0, 0); }
      else if (s.detail != null) window.scrollTo(0, 0);
      else window.scrollTo(0, listY);                       // 回到剛才看到的那一列
    }
    if (s.node !== applied.node) {
      if (s.node != null) openNodeDetail(s.node);
      else { nmCurrentId = null; $('#nodeModal').classList.remove('open'); }
    }
    applied = { tab: s.tab, detail: s.detail != null ? s.detail : null, node: s.node != null ? s.node : null };
  }

  function urlFor(s) {
    if (s.node != null) return '#node=' + s.node;
    if (s.tab === 'search' && s.detail != null) return '#item=' + s.detail;
    return '#' + s.tab;
  }

  // 使用者操作 → 寫入一筆歷史並套用（上一頁即可回到先前狀態）
  function navTo(partial) {
    var s = {
      tab: 'tab' in partial ? partial.tab : applied.tab,
      detail: 'detail' in partial ? partial.detail : applied.detail,
      node: 'node' in partial ? partial.node : applied.node
    };
    // 節點視窗內的上下游導覽（node→node、同分頁）以 replaceState 取代，
    // 讓整個視窗瀏覽只佔一筆歷史；如此關閉／點空白處／上一頁一次即可回到原頁面，
    // 不必依瀏覽層數重複點擊。
    s.fromList = s.tab === 'search' && s.detail != null && applied.tab === 'search' && applied.detail == null;
    var inModalNav = (applied.node != null && s.node != null && s.tab === applied.tab);
    try {
      if (inModalNav) history.replaceState(s, '', urlFor(s));
      else history.pushState(s, '', urlFor(s));
    } catch (e) {}
    applyNav(s);
  }
  function switchTab(name) { navTo({ tab: name, node: null }); }
  function renderUpdateTime() {
    $('#updateTime').textContent = lastUpload ? ('資料更新：' + relTime(lastUpload)) : '';
  }
  // 我的伺服器：只影響「賣」那一側（售價、利潤、日銷量）。採購不受它影響。
  function buildHomeSelect() {
    var sel = $('#homeSel');
    var opts = '<option value="">（尚未設定）</option>';
    Object.keys(Universalis.WORLDS).forEach(function (id) {
      opts += '<option value="' + id + '">' + Universalis.WORLDS[id] + '</option>';
    });
    sel.innerHTML = opts;
    sel.value = homeWorld == null ? '' : String(homeWorld);
    sel.addEventListener('change', function () {
      homeWorld = sel.value === '' ? null : Number(sel.value);
      saveHome();
      pfRows = []; pfMeta = null;                 // 售價基準變了，舊結果一律作廢
      if ($('#tab-profit').classList.contains('active')) renderProfitTab();
      if ($('#nodeModal').classList.contains('open') && nmCurrentId) openNodeDetail(nmCurrentId);
      if (currentDetailId && $('#tab-search').classList.contains('active')) showDetail(currentDetailId);
    });
  }
  function homeLabel() { return homeWorld == null ? null : Universalis.worldName(homeWorld); }

  // ===================== 初始化 =====================
  async function init() {
    loadState();
    buildHomeSelect();
    updateCraftCount();

    // 分頁切換
    document.querySelectorAll('.tab').forEach(function (t) {
      t.addEventListener('click', function () { switchTab(t.getAttribute('data-tab')); });
    });

    // 深連結：初次載入若帶 #item=<id> / #node=<id> / #craft|#lists|#profit，套用之
    // （供收藏頁「💰 市場行情」等外部連結直接開到指定物品）
    //
    // ⚠ 兩個順序都不能顛倒，各踩過一次：
    //  ① 必須**在下面的 replaceState 之前**讀 location.hash——那一行把 URL 換成
    //     pathname+search，hash 會當場被洗掉，晚一步讀到的永遠是空字串。
    //  ② 必須**等 items-market.json 載完才套用**——showDetail／openNodeDetail
    //     第一件事就是 itemById.get(id)，物品庫還沒到位時它們會靜默 return，
    //     畫面停在空白，看起來就像連結是壞的。所以這裡只記下來，稍後才套用。
    // `?view=simple|plan|tree|route`：製作分頁直接開在哪個檢視（製作模擬器的「材料去哪採」走這條），不寫回偏好
    var qView = new URLSearchParams(location.search).get('view');
    if (isCview(qView)) craftView = qView;
    var pendingHash = (function () {
      var h = location.hash || '';
      var mItem = h.match(/^#item=(\d+)/);
      var mNode = h.match(/^#node=(\d+)/);
      if (mItem) return { tab: 'search', detail: Number(mItem[1]), node: null };
      if (mNode) return { node: Number(mNode[1]) };
      if (h === '#craft' || h === '#lists' || h === '#profit' || h === '#collect') return { tab: h.slice(1), node: null };
      /* `#craft=<id>:<數量>,<id>:<數量>…`：從別的頁面帶一份材料清單過來。
         園藝頁與製作模擬器算得出「要做這個得先湊哪些東西」，但使用者拿到清單之後
         還得一件一件搜進來，這條就是把那一步接起來。
         走 addManyToCraft()（MAX_CRAFT_ITEMS 上限與合併同物品都在 putCraft()），
         **不另外寫一套**——上限與去重的規則只能有一份。 */
      var mCraft = h.match(/^#craft=(.+)$/) || [null, new URLSearchParams(location.search).get('craft')];
      if (mCraft[1]) {
        var add = String(mCraft[1]).split(',').map(function (pair) {
          var kv = pair.split(':');
          var cid = parseInt(kv[0], 10);
          var cq = kv.length > 1 ? parseInt(kv[1], 10) : 1;
          return (cid > 0 && cq > 0) ? { itemId: cid, qty: Math.min(cq, 9999) } : null;
        }).filter(Boolean);
        if (add.length) return { tab: 'craft', node: null, craftAdd: add };
      }
      // 查詢字串別名：`?item=<id>` / `?tab=<分頁>` 等同 `#item=` / `#<分頁>`。
      // 站上其他頁一律用查詢字串（見 docs/deep-links.md），本頁因為歷史因素用 hash，
      // 兩種都收才不會讓連進來的人要記「這頁比較特別」。內部導覽仍產生 hash。
      var qp = new URLSearchParams(location.search);
      var qItem = parseInt(qp.get('item'), 10);
      if (qItem > 0) return { tab: 'search', detail: qItem, node: null };
      var qTab = qp.get('tab');
      if (['search', 'craft', 'profit', 'lists', 'collect'].indexOf(qTab) >= 0) return { tab: qTab, node: null };
      // `?q=<關鍵字>`（全站搜尋面板的「到市場查價搜…」）與其他條件由 restoreConds() 填
      return null;
    })();

    // 瀏覽歷史：初始狀態 + 上一頁/下一頁。item／tab／craft 已經讀進 pendingHash，拿掉才不會關掉物品頁之後重新整理又跳回去
    var opened = new URLSearchParams(location.search), rest = new URLSearchParams(location.search);
    ['item', 'tab', 'craft'].forEach(function (k) { rest.delete(k); });
    try { history.replaceState({ tab: 'search', detail: null, node: null }, '', location.pathname + (String(rest) ? '?' + rest : '')); } catch (e) {}
    window.addEventListener('popstate', function (e) { applyNav(e.state || { tab: 'search', detail: null, node: null }); });

    // 賺錢排行：職業複選、售價品質、執行、表頭排序、點物品名開詳情
    $('#pfJobRow').addEventListener('click', function (e) {
      var chip = e.target.closest('.job-chip');
      if (!chip) return;
      var j = chip.getAttribute('data-pfjob');
      if (pfJobs.has(j)) pfJobs.delete(j); else pfJobs.add(j);
      chip.classList.toggle('active', pfJobs.has(j));
    });
    // 補收藏：類別複選、執行、點物品名開詳情、加入製作清單
    $('#cgRow').addEventListener('click', function (e) {
      var chip = e.target.closest('.job-chip');
      if (chip) {
        var k = chip.getAttribute('data-cg');
        if (cgPicked.has(k)) cgPicked.delete(k); else cgPicked.add(k);
        chip.classList.toggle('active', cgPicked.has(k));
        return;
      }
      if (e.target.closest('#cgRunBtn')) cgCompute();
    });
    $('#collectBody').addEventListener('click', function (e) {
      var add = e.target.closest('[data-cgadd]');
      if (add) { addToCraft(Number(add.getAttribute('data-cgadd')), 1); notify('已加入製作清單', 'ok'); return; }
      var link = e.target.closest('[data-cgitem]');
      if (link) { e.preventDefault(); navTo({ tab: 'search', detail: Number(link.getAttribute('data-cgitem')), node: null }); }
    });

    $('#pfHqSeg').addEventListener('click', function (e) {
      var b = e.target.closest('[data-pfhq]');
      if (!b) return;
      pfHq = b.getAttribute('data-pfhq') === '1';
      $('#pfHqSeg').querySelectorAll('button').forEach(function (x) {
        var on = (x.getAttribute('data-pfhq') === '1') === pfHq;
        x.classList.toggle('active', on);
        x.setAttribute('aria-pressed', String(on));
      });
    });
    $('#pfRun').addEventListener('click', runProfitScan);
    // 「↻ 重查」：排行是重畫出來的，用事件委派。成功的批次在 universalis.js 的快取裡，
    // 所以整個重跑實際上只會重抓失敗的那幾批。
    $('#profitBody').addEventListener('click', function (e) {
      if (e.target.closest('#pfRetry')) runProfitScan();
    });
  // 有存過製作數值才長出「套用我的數值」（沒存過完全靜默）
  if (readMyStats()) {
    var mineBtn = $('#pfMine');
    if (mineBtn) { mineBtn.style.display = ''; mineBtn.addEventListener('click', applyMyStats); }
  }
    $('#profitBody').addEventListener('click', function (e) {
      var s = e.target.closest('[data-pfsort]');
      if (s) {
        var k = s.getAttribute('data-pfsort');
        // 再按同一欄＝反向；換欄時文字欄預設升冪、數字欄預設降冪（大的先看）
        if (pfSort.key === k) pfSort.dir = -pfSort.dir;
        else pfSort = { key: k, dir: k === 'name' ? 1 : -1 };
        renderProfitTab();
        return;
      }
      var nd = e.target.closest('.plan-node[data-node]');
      if (nd) navTo({ node: Number(nd.getAttribute('data-node')) });
    });
    $('#profitBody').addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var nd = e.target.closest('.plan-node[data-node]');
      if (!nd) return;
      e.preventDefault();
      navTo({ node: Number(nd.getAttribute('data-node')) });
    });

    // 搜尋：打字、改條件都馬上重算
    var input = $('#searchInput');
    input.addEventListener('keydown', function (e) {
      // 注音選字時的 Enter（isComposing / keyCode 229）不是要搜尋
      if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
      e.preventDefault(); executeSearch();
    });
    input.addEventListener('input', function (e) { if (!e.isComposing) searchSoon(); });
    input.addEventListener('compositionend', searchSoon);
    $('#craftRow').addEventListener('click', function (e) {
      var chip = e.target.closest('.job-chip');
      if (!chip) return;
      var j = chip.getAttribute('data-job');
      if (jobFilter.has(j)) jobFilter.delete(j); else jobFilter.add(j);
      markChip(chip, jobFilter.has(j));
      executeSearch();
    });
    document.querySelectorAll('#craftRow .job-chip').forEach(function (c) { markChip(c, false); });
    ['craftMin', 'craftMax', 'equipMin', 'equipMax'].forEach(function (id) { $('#' + id).addEventListener('input', searchSoon); });
    ['equipJob', 'sortSel', 'catSel', 'srcSel', 'onlyMarket'].forEach(function (id) { $('#' + id).addEventListener('change', executeSearch); });
    $('#condBar').addEventListener('click', function (e) {
      var c = e.target.closest('[data-cond]');
      if (c) { clearCond(c.getAttribute('data-cond')); input.focus({ preventScroll: true }); }
    });
    $('#searchResults').addEventListener('click', function (e) {
      if (e.defaultPrevented) return;
      var t = e.target.closest('.page-btn, [data-radd], [data-retry], [data-recentclear], a[data-open], .rr');
      if (!t) return;
      if (t.matches('.page-btn')) { searchPage = Number(t.getAttribute('data-page')); renderResultsPage(true); }
      else if (t.hasAttribute('data-retry')) executeSearch();
      else if (t.hasAttribute('data-recentclear')) { recent = []; try { localStorage.removeItem(LS_RECENT); } catch (x) {} renderRecent(); }
      else if (t.hasAttribute('data-radd')) {
        if (!addToCraft(Number(t.getAttribute('data-radd')), 1)) return;
        t.textContent = '✓ 已加入'; setTimeout(function () { t.textContent = '＋ 清單'; }, 1200);
      } else {
        // 整列都能點；Ctrl／Shift 點名稱照瀏覽器的規矩開新分頁
        if (e.ctrlKey || e.metaKey || e.shiftKey) return;
        if (String(window.getSelection && window.getSelection())) return;      // 正在反白名稱
        e.preventDefault();
        navTo({ detail: Number(t.getAttribute('data-open') || t.getAttribute('data-id')), node: null });
      }
    });
    $('#priceFail').addEventListener('click', function (e) { if (e.target.closest('button')) { listFail = false; this.hidden = true; pricesSoon(shownItems()); } });
    wireAddBox();
    renderRecent();

    // 製作清單在別處被改了（同一頁的物品小卡、另一個分頁）：重讀，不然下一次存檔會把那邊加的蓋掉
    var reloadDraft = function () {
      try { var d = JSON.parse(localStorage.getItem(LS_DRAFT) || '[]'); if (Array.isArray(d)) craft = d; } catch (x) { return; }
      updateCraftCount();
      if ($('#tab-craft').classList.contains('active')) renderCraft();
    };
    window.addEventListener('sgt-draft', reloadDraft);
    window.addEventListener('storage', function (e) { if (e.key === LS_DRAFT) reloadDraft(); });

    // 重新整理
    $('#refreshBtn').addEventListener('click', function () {
      Universalis.clearCache(); priceMap = new Map(); priceStore.clear(); listPrice.clear();   // priceStore 不清的話，製作清單會一直用舊價
      if (applied.detail == null && $('#tab-search').classList.contains('active')) { if (searchOut.length) renderResultsPage(false); else renderRecent(); }
      if (currentDetailId && $('#tab-search').classList.contains('active')) showDetail(currentDetailId);
      if ($('#tab-craft').classList.contains('active')) renderCraft();
      if ($('#nodeModal').classList.contains('open') && nmCurrentId) openNodeDetail(nmCurrentId);
    });

    // 貼一份清單（製作分頁）
    var pb = $('#pasteBtn');
    if (pb) {
      pb.addEventListener('click', importPasted);
      // Ctrl/Cmd+Enter 直接送出——貼完一大段之後手還在輸入框裡
      $('#pasteText').addEventListener('keydown', function (e) {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); importPasted(); }
      });
      // 名稱翻譯頁「全部帶去市場查價」帶來的清單：先填好，讓人看過再按（用一次就清掉，重新整理不會再冒出來）
      try {
        var brought = sessionStorage.getItem('ffxiv_market_paste');
        if (brought) {
          sessionStorage.removeItem('ffxiv_market_paste');
          $('#pasteText').value = brought; $('#pasteBox').open = true;
          $('#pasteHint').textContent = '從名稱翻譯帶來 ' + parsePasteLines(brought).length + ' 件，按「查名並加入清單」就會一起查價。';
        }
      } catch (e) { /* 不給用 sessionStorage：當作沒帶 */ }
    }

    // 匯出 / 匯入
    $('#exportBtn').addEventListener('click', exportLists);
    $('#importBtn').addEventListener('click', function () { $('#importFile').click(); });
    $('#importFile').addEventListener('change', function (e) { if (e.target.files[0]) importLists(e.target.files[0]); e.target.value = ''; });

    wireCopyButtons();

    // 製作清單：事件委派（點節點 / 數量 / 複製 / 動作 / 選項切換）
    var cb = $('#craftBody');
    cb.addEventListener('click', function (e) {
      var cview = e.target.closest('[data-cview]');
      if (cview) { craftView = cview.getAttribute('data-cview'); saveCview(); renderCraft(); return; }
      var rt = e.target.closest('[data-rt]');
      if (rt && route) {
        route.mod.handle(rt, route.r, route.ctx, { win: window, notify: notify, openMap: openRouteMap, copy: function (t) { copyName(t); } });
        return;
      }
      // 「✓ 我有了」：一次補滿該物品在計畫裡**所有分支**的剩餘需求（同一料被兩個成品用到
      // 也一起解決）；已經滿足時再按一次歸零。之後整份計畫重算——子樹會整段消失。
      var gall = e.target.closest('[data-gotall], [data-have]');
      if (gall) {
        var gid = Number(gall.getAttribute('data-gotall') || gall.getAttribute('data-have'));
        var fill = Number(gall.getAttribute('data-need'));
        if (!isFinite(fill)) { var tt = planIndex.get(gid); fill = tt ? tt.need : 0; }
        gotMap[gid] = fill > 0 ? gotOf(gid) + fill : 0;
        delete bought[gid]; saveBought();
        saveGot(); rerenderKeepScroll();
        return;
      }
      var tk = e.target.closest('[data-tick]');
      if (tk) { tickBuy(Number(tk.getAttribute('data-tick')), tk.getAttribute('data-w')); return; }
      var cp = e.target.closest('[data-copyplan]');
      if (cp) {
        var ot = cp.getAttribute('data-copyplan') === 'world' ? '⧉ 依伺服器複製' : '⧉ 複製全部';
        copyName(planText(cp.getAttribute('data-copyplan'))).then(function (ok) {
          cp.textContent = ok ? '✓ 已複製' : '✕ 複製失敗';
          setTimeout(function () { cp.textContent = ot; }, 1400);
        });
        return;
      }
      var hqo = e.target.closest('[data-hqo]');
      if (hqo) {
        var hid = Number(hqo.getAttribute('data-hqo')), hv = hqo.getAttribute('data-hqv');
        if (hv === 'auto') delete hqOverride[hid]; else hqOverride[hid] = hv;
        saveHqo(); rerenderKeepScroll();
        return;
      }
      var pview = e.target.closest('[data-pview]');
      if (pview) { planView = pview.getAttribute('data-pview'); savePview(); rerenderKeepScroll(); return; }
      var ptog = e.target.closest('[data-plan-toggle]');
      if (ptog) {
        var pth = ptog.getAttribute('data-plan-toggle');
        planOpen.set(pth, ptog.getAttribute('aria-expanded') !== 'true');
        rerenderKeepScroll();
        return;
      }
      var pall = e.target.closest('[data-plan-all]');
      if (pall) {
        planAll = pall.getAttribute('data-plan-all') === 'open';
        planOpen = new Map();
        rerenderKeepScroll();
        return;
      }
      var act = e.target.closest('[data-act]');
      if (act) {
        var a = act.getAttribute('data-act'), id = Number(act.getAttribute('data-id'));
        if (a === 'inc') setQty(id, getQty(id) + 1);
        else if (a === 'dec') setQty(id, getQty(id) - 1);
        else if (a === 'del') removeFromCraft(id);
        else if (a === 'worldcmp') computeWorldCompare();
        else if (a === 'mkAll') { mkAll = !mkAll; renderCraft(); }
        else if (a === 'retry') renderCraft();
        else if (a === 'saveAs') saveAsList();
        else if (a === 'clear') {
          askConfirm('確定清空目前的製作清單？（已儲存的清單不受影響，「已有」的標記將一併重設）', true).then(function (ok) {
            if (!ok) return;
            craft = []; gotMap = {}; bought = {}; planOpen = new Map(); mkAll = false; saveGot(); saveBought(); saveDraft(); updateCraftCount(); renderCraft();
          });
        }
        return;
      }
      var card = e.target.closest('[data-node]');
      if (card) navTo({ node: Number(card.getAttribute('data-node')) });
    });
    // 計畫列的品名是 role="button"，鍵盤也要能開詳情
    cb.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var nd = e.target.closest('.plan-node[data-node]');
      if (!nd) return;
      e.preventDefault();
      navTo({ node: Number(nd.getAttribute('data-node')) });
    });
    cb.addEventListener('change', function (e) {
      if (e.target.matches('input[data-act="qty"]')) { setQty(Number(e.target.getAttribute('data-id')), parseInt(e.target.value, 10) || 1, true); }
      else if (e.target.matches('input[data-got]')) { renderSoon(); }   // 打完數字才重算，不要邊打邊重繪
      else if (e.target.id === 'optCrystal') { excludeCrystals = e.target.checked; saveOpts(); renderCraft(); }
      else if (e.target.id === 'optNpc') { routeNpc = e.target.checked; saveOpts(); renderCraft(); }
      else if (e.target.id === 'optHq') { hqProduct = e.target.checked; saveOpts(); renderCraft(); }
    });
    // 「已有」數量：邊打邊存（夾在 0～計畫總需求），重算等到 change
    cb.addEventListener('input', function (e) {
      if (!e.target.matches('input[data-got]')) return;
      var gid = Number(e.target.getAttribute('data-got'));
      var gmax = Number(e.target.getAttribute('max')) || 0;
      var v = parseInt(e.target.value, 10);
      if (!isFinite(v) || v < 0) v = 0;
      if (v > gmax) { v = gmax; e.target.value = v; }
      gotMap[gid] = v;
      saveGot();
    });

    // 物品頁裡點到別的物品 → 換成那一件的物品頁（上一頁回得來）
    $('#itemDetail').addEventListener('click', function (e) {
      var t = e.target.closest('[data-nm="nav"], [data-back], [data-again], [data-listall]');
      if (!t) return;
      if (t.hasAttribute('data-back')) backToList();
      else if (t.hasAttribute('data-again')) showDetail(currentDetailId);
      else if (t.hasAttribute('data-listall')) { listAll = !listAll; if (detailDraw) detailDraw(); }
      else navTo({ detail: Number(t.getAttribute('data-id')), node: null });
    });

    // 節點詳情 modal：委派（關閉 / 上下游導覽 / 加入清單）
    $('#nodeModalBody').addEventListener('click', function (e) {
      var t = e.target.closest('[data-nm]');
      if (!t) return;
      var k = t.getAttribute('data-nm');
      if (k === 'close') backOrClose();
      else if (k === 'nav') navTo({ node: Number(t.getAttribute('data-id')) });
      else if (k === 'add') {
        var q = Math.max(1, parseInt($('#nmQty').value, 10) || 1);
        addToCraft(Number(t.getAttribute('data-id')), q);
        t.textContent = '✓ 已加入'; setTimeout(function () { t.textContent = '＋ 加入'; }, 1200);
      }
    });
    $('#nodeModal').addEventListener('click', function (e) { if (e.target === this) backOrClose(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && $('#nodeModal').classList.contains('open')) backOrClose(); });

    // 載入資料
    try {
      gamePatch = await PatchGate.loadGamePatch('../../data/_meta.json');
      // 讀精簡表而不是 10MB 的 items.json：本頁只用到六個欄位，整包載完才能動實在太貴。
      // 產生方式與欄位說明見 scripts/build-items-market.mjs（改完 items.json 要重跑）。
      var res = await fetch('../../data/items-market.json');
      var db = await res.json();
      items = expandMarketItems(db);
      itemById = new Map(items.map(function (it) { return [it.id, it]; }));
      // 分類清單本來就在 items-market.json 裡（113 種），白拿的篩選維度
      var cats = (db.categories || []).filter(Boolean).slice().sort(function (a, b) { return a.localeCompare(b, 'zh-Hant'); });
      $('#catSel').innerHTML = '<option value="">全部分類</option>' +
        cats.map(function (c) { return '<option value="' + esc(c) + '">' + esc(c) + '</option>'; }).join('');
      /* 取得方式選單：選項名單來自 item-source-types.json 本身（17 種），不寫死——
         寫死的話新增一種管道就會從篩選裡消失，而畫面上完全看不出來。
         這份 gzip 只有 15KB，開頁就背景載，按下選單時已經在了。 */
      ensureSrcTypes().then(function (st) {
        var sel = $('#srcSel');
        if (!sel) return;
        fillPick(sel, '<option value="">不限</option>' +
          st.types.slice().sort(function (x, y) { return x.localeCompare(y, 'zh-Hant'); })
            .map(function (t) { return '<option value="' + esc(t) + '">' + esc(t) + '</option>'; }).join(''));
      }).catch(function () { /* 載不到就維持「不限」，不影響其他篩選 */ });
      // 物品庫到位了，這時才套用深連結（見上面 pendingHash 的說明）
      if (pendingHash) {
        // 先加進清單再切分頁：navTo 會 render，順序顛倒的話第一次畫出來是空的
        if (pendingHash.craftAdd) {
          var known = pendingHash.craftAdd.filter(function (x) { return itemById.get(x.itemId); });   // 台服未開放或 id 打錯，安靜略過
          var skipped = pendingHash.craftAdd.length - known.length;
          var over = addManyToCraft(known).left;
          if (over) notify('製作清單最多 ' + MAX_CRAFT_ITEMS + ' 件，還有 ' + over + ' 件沒加進來。', 'err');
          if (skipped) notify('帶進來的清單有 ' + skipped + ' 件在本站查不到（台服未開放或 id 有誤），已略過。', 'warn');
        }
        navTo({ tab: pendingHash.tab, detail: pendingHash.detail, node: pendingHash.node });
        pendingHash = null;
      }
      restoreConds(opened);
      executeSearch();                   // 物品庫到位：把剛才打的字查出來，沒打字就列最近看過的
      // 背景預載：配方（卡片職業列／製作清單零等待）＋裝備限制（填職業下拉）
      ensureRecipes().then(function () {
        if (searchOut.length) renderResultsPage(false); else if (applied.detail == null) renderRecent();   // 補上製作職業
      }).catch(function () {});
      ensureEquip().then(function () {
        var html = '<option value="">全部</option>' +
          '<option value="g:all">全職業可裝</option>' +
          '<optgroup label="職能分類">' +
          EQUIP_ROLES.filter(function (r) { return r.key !== 'all'; }).map(function (r) {
            return '<option value="g:' + r.key + '">' + esc(r.name) + '</option>';
          }).join('') + '</optgroup>';
        EQUIP_ROLES.forEach(function (r) {
          if (r.key === 'all') return;
          var jobs = r.abbrs.filter(function (a) { return !HIDDEN_JOBS[a] && equipData.names[a]; });
          if (!jobs.length) return;
          html += '<optgroup label="' + esc(r.name) + '">' + jobs.map(function (a) {
            return '<option value="j:' + a + '">' + esc(equipData.names[a]) + '</option>';
          }).join('') + '</optgroup>';
        });
        fillPick($('#equipJob'), html);
      }).catch(function () {});
    } catch (e) {
      $('#itemDetail').innerHTML = '<div class="error">物品資料載入失敗，請重新整理頁面。</div>';
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
