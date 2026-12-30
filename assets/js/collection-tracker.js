/* 水神的工具箱 — 收藏追蹤共用引擎（collection-tracker.js）
 *
 * 把各收藏頁共通的：資料載入＋台服版本過濾、進度條＋首頁快照、工具列
 * （搜尋／擁有切換／排序／批次標記／匯入匯出／清除）、標籤篩選、格線渲染、
 * 鍵盤與 ARIA、以及「可分享網址（URL 狀態）」全部收進單一引擎。
 * 各頁只需提供一份設定（資料位置、卡片樣板、篩選規則），呼叫：
 *
 *   CollectionTracker.init({
 *     mount: '#ct-root',                       // 控制面掛載點（預設 #ct-root）
 *     dataUrl: '../../data/mounts.json',
 *     metaUrl: '../../data/_meta.json',
 *     storageKey: 'ffxiv_mounts_owned',        // 沿用各頁既有 key（保留使用者進度）
 *     snapKey: 'mounts',                        // 首頁快照 ffxiv_snap_<snapKey>
 *     schema: 'mounts-progress',                // 匯出檔 schema（預設 <snapKey>-progress）
 *     verb: '擁有',                              // 已擁有／已解鎖／已習得 的動詞
 *     unit: '隻',                                // 結果統計單位（隻／個／張／首…）
 *     noun: '坐騎',                              // 空狀態、訊息用名詞
 *     searchPlaceholder: '搜尋坐騎名稱…',
 *     keyOf(e), include(e, gp), alwaysOwned(e), searchText(e), prepare(list),
 *     filters: [ { id, label, options(list)->[{value,label}], match(e,value),
 *                  render?:'select', allLabel?:'全部',     // render:'select' ＝選項多到標籤排不下時改下拉
 *                  alias?(v)->現值 },                      // 網址帶來的舊值換成現在的值（改名後舊分享連結不失效）
 *                { kind:'patch', of?:e=>e.patch } ],
 *
 * ── 收藏切換：一律是卡片右上角的 ✓ 鈕（2026-07-26 全站統一）──
 *   引擎會替每張卡片加上 `.ct-card` 與右上角的 `<button class="ct-check">`（樣式在
 *   common.css）。**卡片本身不再切換擁有**——點整張卡太容易誤觸，卡片的點擊留給
 *   各頁的 `onCardClick`（看詳情、開地圖…）。各頁若有自訂版型（青魔法術書、幻卡
 *   手帳）請呼叫 `tracker.buildCheck(entry, owned, locked)` 取得同一顆鈕，不要自刻。
 *   子項目模式（`subsOf`）的卡片不是收藏單位，引擎不會掛這顆鈕。
 *     sorts: [ 'name', 'patch-desc', 'patch-asc', {value,label,cmp} ],
 *     card(e) -> innerHTML,
 *     onError(err)  // 選用
 *   });
 *
 * ── 三個選用能力（不設定即完全維持原行為）──
 *
 * 1) subsOf(entry) -> [子項目]　「子項目模式」
 *    有些頁面的追蹤單位不是卡片本身，而是卡片裡的東西：風脈泉頁一張卡是「地區」、
 *    真正要打勾的是地區內的 303 個風脈泉；採集紀錄頁一張卡是「採集點」、要打勾的
 *    是點上的產物。設定 subsOf 後：keyOf 收到的是子項目、進度分母＝子項目總數、
 *    卡片的 .owned 代表「該卡子項目全數完成」、批次標記作用於篩選結果的所有子項目。
 *    此模式下引擎不綁卡片層級的點擊切換（由各頁在 onCardCreate 裡自己綁子項目），
 *    切換請呼叫 tracker.toggleKey(key)。
 *
 * 2) pageSize　分頁
 *    資料量大的頁面（釣魚 1449 筆、採集點 693 筆）一次畫完會卡。設定後在格線下方
 *    渲染頁碼列，頁碼同步到網址 ?p=（可分享），任何篩選／搜尋／排序變動都回到第 1 頁。
 *
 * 3) onRender(list, pageSlice, tracker)
 *    每次重畫格線後呼叫，讓各頁同步自己的附加檢視（地圖標點、目標清單…）。
 *
 * 4) onToggle(key, owned, tracker)　＋　tracker.markKeys(keys, owned?)
 *    單筆切換後、存檔前呼叫，頁面可以順手改 tracker.owned（成就頁：勾高階一併勾低階）。
 *    markKeys 是批次標記／取消，一次存檔一次重畫，回傳實際改了幾個。
 *
 * 相依：patch-gate.js（PatchGate）。需先於本檔載入。
 */
(function () {
  'use strict';

  // 提示與確認：優先用共用的 toast.js（由 theme.js 全站載入），
  // 它若還沒載好（或載入失敗）就退回原生對話框——寧可醜，也不能讓
  // 「確定要清除進度嗎」這種問句安靜消失。
  function ctNotify(msg, kind) {
    if (window.Toast) Toast.show(msg, kind);
    else window.alert(msg);
  }
  function ctConfirm(msg, danger) {
    if (window.Toast) return Toast.confirm(msg, { danger: !!danger });
    return Promise.resolve(window.confirm(msg));
  }

  /* 版本篩選的資料片標籤：台服官方資料片名（2026-10-10 起，站主拍板），由 assets/js/official-terms.js
     （台服客戶端 ExVersion 產生）長出，**頁面要在本檔之前載入它**——validate-official-terms.mjs 會驗。
     沒載到時退回只有「2.x」的標籤（不會壞，只是少了名字）。
     舊標籤（「2.x 原初之地」…）收在 alias：舊的分享連結 ?f_patch=2.x 原初之地 由 applyURL 換成新標籤，不會靜默失效。 */
  var PATCH_BANDS = (window.OfficialTerms && OfficialTerms.expansions ? OfficialTerms.expansions : [2, 3, 4, 5, 6, 7].map(function (m) {
    return { major: m, short: m + '.x', name: '' };
  })).map(function (e) {
    return {
      label: e.name ? e.short + ' ' + e.name : e.short,
      min: e.major + '.0', max: e.major + '.9',
      alias: (e.alias || []).map(function (a) { return e.short + ' ' + a; })
    };
  });

  var BUILTIN_SORTS = {
    'name':       { value: 'name',       label: '依名稱' },
    'patch-desc': { value: 'patch-desc', label: '版本新→舊' },
    'patch-asc':  { value: 'patch-asc',  label: '版本舊→新' }
  };

  function esc(s) { return window.SGT_esc(s); }
  function pv(p) { return parseFloat(p) || 0; }
  /* 中點摺疊：台服 7.25 把物品名的「·」（U+00B7）改成了「・」（U+30FB），站上各資料來源兩種都有，
     使用者打字時又常是注音輸入的「‧」。搜尋比對前一律換成同一個字，不然打「雅·修朵拉」搜不到「雅・修朵拉」。 */
  function foldDots(s) { return String(s).replace(/[·・‧•]/g, '・'); }

  function CollectionTracker(cfg) {
    var self = this;
    this.cfg = cfg;

    // ── 設定預設值 ──
    this.mountSel = cfg.mount || '#ct-root';
    this.verb = cfg.verb || '擁有';
    this.unit = cfg.unit || '個';
    this.noun = cfg.noun || '項目';
    this.snapKey = cfg.snapKey;
    this.schema = cfg.schema || (cfg.snapKey + '-progress');
    this.fileBase = cfg.fileBase || cfg.snapKey;   // 匯出檔名 <fileBase>-progress.json
    this.storageKey = cfg.storageKey;
    // 格線與卡片的 class 可覆寫（多數頁用 .col-grid/.col-card；髮型頁用自訂橫向卡）
    this.gridClass = cfg.gridClass || 'col-grid';
    this.cardClass = cfg.cardClass || 'col-card';

    this.keyOf = cfg.keyOf || function (e) { return e.id != null ? 'id:' + e.id : 'name:' + e.name; };
    // 預設顯示規則：有台服繁中名（name 且不等於 nameEn）＋台服版本已開放。
    // 另外擋掉 order === -1：那是遊戲 Mount／Companion sheet 裡「不在收藏手冊」的
    // 內部列（2026-07-28 加）。坐騎頁原本因此多出 4 筆玩家永遠拿不到的東西，其中
    // 3 筆還是既有坐騎的重複（真獅鷲一度在頁面上出現兩次）。**這些不是「取得方式
    // 待補」的資料缺口，是根本不該顯示的列**，補 sources 是補錯方向。
    // 目前只有 mounts.json 有 -1；minions/triple-triad/island-recipes 的 order 皆 ≥0，
    // 故此條對其餘 11 頁無影響。
    this.include = cfg.include || function (e, gp) {
      return e.name && e.name !== e.nameEn && e.order !== -1 && PatchGate.released(e.patch, gp);
    };
    this.alwaysOwned = cfg.alwaysOwned || function () { return false; };
    this.searchText = cfg.searchText || function (e) {
      /* aliases：社群站舊譯名、上一版的官方名（patch-collection-names-client.mjs 收的）——搜舊名照樣找得到 */
      var parts = [e.name, e.nameEn].concat(e.aliases || []);
      (e.sources || []).forEach(function (s) { if (s && s.detail) parts.push(s.detail); });
      return parts.filter(Boolean).join(' ').toLowerCase();
    };
    this.nameOf = cfg.nameOf || function (e) { return e.name || e.nameEn || ''; };

    // ── 狀態 ──
    this.LIST = [];
    this.owned = new Set();
    try { this.owned = new Set(JSON.parse(localStorage.getItem(this.storageKey) || '[]')); } catch (e) {}
    this.filterOwn = 'all';        // all | owned | missing
    this.filterState = {};         // filterId -> value|null
    this.searchQ = '';
    this.sortBy = cfg.defaultSort || 'default';   // 頁面可指定預設排序（釣魚頁：依開窗時間）

    // 子項目模式與分頁（皆為選用，見檔頭說明）
    this.subsOf = cfg.subsOf || null;
    this.pageSize = cfg.pageSize > 0 ? cfg.pageSize : 0;
    this.page = 0;

    // 正規化 filters（展開 kind:'patch'）
    this.filters = (cfg.filters || []).map(function (f) {
      if (f.kind === 'patch') {
        var of = f.of || function (e) { return e.patch; };
        return {
          id: f.id || 'patch',
          label: f.label || '版本',
          _patch: true, _of: of,
          options: function (list) {
            return PATCH_BANDS.filter(function (b) {
              return list.some(function (e) { var p = of(e); return p && p >= b.min && p <= b.max; });
            }).map(function (b) { return { value: b.label, label: b.label, _band: b }; });
          },
          match: function (e, value) {
            var b = PATCH_BANDS.filter(function (x) { return x.label === value; })[0];
            var p = of(e);
            return b ? (p && p >= b.min && p <= b.max) : true;
          }
        };
      }
      return f;
    });
    this.filters.forEach(function (f) { self.filterState[f.id] = null; self._opts = self._opts || {}; });
    this._opts = {};  // filterId -> [{value,label}]

    // 正規化 sorts
    this.sorts = (cfg.sorts || []).map(function (s) {
      if (typeof s === 'string') {
        var b = BUILTIN_SORTS[s];
        if (!b) return null;
        return b;
      }
      return s;
    }).filter(Boolean);
  }

  CollectionTracker.prototype.$ = function (id) { return this.root.querySelector('#' + id); };

  CollectionTracker.prototype.renderShell = function () {
    var host = document.querySelector(this.mountSel);
    if (!host) throw new Error('找不到掛載點 ' + this.mountSel);
    this.root = host;
    var ownLabel = '已' + this.verb, missLabel = '未' + this.verb;
    host.innerHTML =
      '<div class="progress-bar-wrap">' +
        '<div class="progress-info"><span id="ct-owned">0</span> / <span id="ct-total">0</span> <span>' + ownLabel + '</span></div>' +
        '<div class="progress-track"><div class="progress-fill" id="ct-fill" style="width:0%"></div></div>' +
        '<div class="progress-pct" id="ct-pct">0%</div>' +
      '</div>' +
      '<div class="toolbar">' +
        '<div class="search-wrap"><span class="search-icon">🔍</span>' +
          '<input class="search-input" id="ct-search" type="text" autocomplete="off" placeholder="' +
            esc(this.cfg.searchPlaceholder || ('搜尋' + this.noun + '名稱…')) + '"></div>' +
        '<div class="own-toggle" id="ct-own">' +
          '<button class="own-btn active" data-own="all">全部</button>' +
          '<button class="own-btn" data-own="owned">' + ownLabel + '</button>' +
          '<button class="own-btn" data-own="missing">' + missLabel + '</button>' +
        '</div>' +
        '<select class="sort-select" id="ct-sort" title="排序方式"></select>' +
        // 這兩顆只有手機看得到（common.css）：篩選和下面五顆鈕全攤開要滑過一整個畫面才看得到第一張卡片
        '<div class="ct-folds">' +
        '<button type="button" class="icon-btn ct-fold" id="ct-foldFilters" aria-expanded="false" aria-controls="ct-filters">篩選</button>' +
        '<button type="button" class="icon-btn ct-fold" id="ct-foldManage" aria-expanded="false" aria-controls="ct-manage">進度管理</button>' +
        '</div>' +
        '<div class="ct-manage" id="ct-manage">' +
        '<button class="icon-btn" id="ct-markAll" title="將目前篩選結果全部標記為' + ownLabel + '">✓ 標記全部</button>' +
        '<button class="icon-btn" id="ct-unmarkAll" title="取消目前篩選結果的' + ownLabel + '標記">✗ 取消全部</button>' +
        '<button class="icon-btn" id="ct-export">匯出進度</button>' +
        '<button class="icon-btn" id="ct-import">匯入進度</button>' +
        '<input type="file" id="ct-importFile" accept="application/json" style="display:none">' +
        '<button class="icon-btn clear-btn" id="ct-clear">清除進度</button>' +
        '</div>' +
      '</div>' +
      '<div id="ct-filters"></div>' +
      '<div class="result-meta" id="ct-meta"></div>' +
      '<div class="' + esc(this.gridClass) + '" id="ct-grid"></div>' +
      (this.pageSize ? '<div class="ct-pagination" id="ct-pagination"></div>' : '') +
      '<div class="empty-state" id="ct-empty" style="display:none">找不到符合條件的' + esc(this.noun) + '</div>';
  };

  CollectionTracker.prototype.buildSortOptions = function () {
    var sel = this.$('ct-sort');
    var html = '<option value="default">預設排序</option>';
    this.sorts.forEach(function (s) { html += '<option value="' + esc(s.value) + '">' + esc(s.label) + '</option>'; });
    sel.innerHTML = html;
  };

  /* 「✨ 本次新增」篩選：上次來過之後才開放的條目。
     掛在引擎而不是各頁，13 個追蹤頁一次受惠、規則也只有一份。

     三個刻意的決定：
     · **第一次來的人不掛**（PatchGate.initSeen 會回 hasNew:false）——沒有比較基準時
       全部條目都算新，等於整頁閃光。這時只把當前版本記下來，下次改版才有東西可標。
     · **這一頁真的沒有新東西就不掛**。掛一個永遠是 0 的篩選只會佔位置。
     · **數量由各頁自己過濾後的 LIST 算**，不是資料庫總數——同一版新增的東西不見得
       每一頁都收，寫死總數會讓使用者點進去發現是空的。 */
  /* 2026-10-10 補兩件事：
     · **逐頁記「看過」**：使用者點了這個篩選＝看過了，只推進這一頁（PatchGate.markSeenFor）；
       下次來這頁就不再掛，別頁不受影響。之前沒有任何地方推進，所以一直是「自第一次來之後」。
     · **補漏的舊條目也算新**：升版時才補進來的舊條目（7.25 才補的 7.2 樂譜）patch 比 seen 早，
       看 patch 會漏掉——資料裡的 newIn（站上補進的版本）一起看。 */
  CollectionTracker.prototype.addWhatsNewFilter = function (gp) {
    if (this.filters.some(function (f) { return f.id === 'new'; })) return;   // 頁面自己定義過就尊重它
    var scope = (location.pathname || '/').replace(/index\.html$/, '');
    var info = PatchGate.initSeen(gp, scope);
    if (!info.hasNew) return;
    var seen = info.seen;
    var isNew = function (e) { return PatchGate.isNewSince(e.patch, gp, seen, e.newIn); };
    var hit = this.LIST.filter(isNew);
    if (!hit.length) return;
    this.whatsNew = { seen: seen, gamePatch: gp, count: hit.length, scope: scope };
    this.filters.unshift({
      id: 'new',
      label: '更新',
      options: [{ value: 'y', label: '✨ ' + seen + ' 之後新增（' + hit.length + '）' }],
      match: function (e, value) {
        return value !== 'y' || isNew(e);
      },
      onChange: function (value) {
        if (value === 'y') PatchGate.markSeenFor(scope, gp);
      }
    });
    this.filterState.new = null;
  };

  CollectionTracker.prototype.buildFilterOptions = function () {
    var self = this;
    this.filters.forEach(function (f) {
      var opts = typeof f.options === 'function' ? f.options(self.LIST) : (f.options || []);
      self._opts[f.id] = opts || [];
    });
  };

  // 手機上的「篩選」「進度管理」兩顆收合鈕
  CollectionTracker.prototype.wireFolds = function () {
    var self = this;
    [['ct-foldFilters', 'ct-filters'], ['ct-foldManage', 'ct-manage']].forEach(function (p) {
      self.$(p[0]).addEventListener('click', function () { self.fold(p[0], p[1]); });
    });
  };
  CollectionTracker.prototype.fold = function (btnId, boxId, open) {
    var on = this.$(boxId).classList.toggle('open', open);
    this.$(btnId).setAttribute('aria-expanded', on ? 'true' : 'false');
  };
  // 頁面自己的「去改篩選」鈕用：收著的先打開
  CollectionTracker.prototype.openFilters = function () { this.fold('ct-foldFilters', 'ct-filters', true); };

  CollectionTracker.prototype.renderFilters = function () {
    var self = this;
    var host = this.$('ct-filters');
    host.innerHTML = '';
    this.filters.forEach(function (f) {
      var opts = self._opts[f.id] || [];
      if (!opts.length) return;
      var sec = document.createElement('div');
      // 收合時仍看得到正在用的那幾個（is-on），改版的「✨ 之後新增」一律看得到（is-keep）
      sec.className = 'filter-section' + (self.filterState[f.id] != null ? ' is-on' : '') + (f.id === 'new' ? ' is-keep' : '');
      var lab = document.createElement('div');
      lab.className = 'filter-label'; lab.textContent = f.label;
      var tags = document.createElement('div');
      tags.className = 'filter-tags';
      if (f.render === 'select') {
        // 選項多到標籤排不下時用下拉（釣魚頁的魚餌有 90 幾種）。
        // 這裡不重畫整個篩選區——下拉本身就顯示著目前值，重畫只會害使用者失去焦點。
        var sel = document.createElement('select');
        sel.className = 'sort-select filter-select';
        var html = '<option value="">' + esc(f.allLabel || '全部') + '</option>';
        opts.forEach(function (o) {
          html += '<option value="' + esc(o.value) + '">' + esc(o.label) + '</option>';
        });
        sel.innerHTML = html;
        sel.value = self.filterState[f.id] == null ? '' : self.filterState[f.id];
        sel.addEventListener('change', function () {
          self.filterState[f.id] = sel.value || null;
          sec.classList.toggle('is-on', !!sel.value);
          if (f.onChange) f.onChange(self.filterState[f.id]);
          self.page = 0;                     // 換條件回第一頁
          self.pushURL();
          self.renderGrid();
        });
        tags.appendChild(sel);
      } else {
        opts.forEach(function (o) {
          var btn = document.createElement('button');
          btn.className = 'filter-tag' + (self.filterState[f.id] === o.value ? ' active' : '');
          btn.textContent = o.label;
          btn.addEventListener('click', function () {
            self.filterState[f.id] = self.filterState[f.id] === o.value ? null : o.value;
            if (f.onChange) f.onChange(self.filterState[f.id]);
            self.page = 0;                     // 換條件回第一頁
            self.pushURL();
            self.renderFilters();
            self.renderGrid();
          });
          tags.appendChild(btn);
        });
      }
      sec.appendChild(lab); sec.appendChild(tags);
      host.appendChild(sec);
    });
    this.$('ct-foldFilters').hidden = !host.children.length;
  };

  // 一筆卡片實際追蹤的單位：一般模式就是它自己，子項目模式是它底下的子項目
  CollectionTracker.prototype.unitsOf = function (e) {
    return this.subsOf ? (this.subsOf(e) || []) : [e];
  };
  CollectionTracker.prototype.unitOwned = function (u) {
    return this.alwaysOwned(u) || this.owned.has(this.keyOf(u));
  };
  // 卡片是否算「已完成」：子項目模式下＝底下全部完成（空卡片不算完成）
  CollectionTracker.prototype.isOwned = function (e) {
    if (!this.subsOf) return this.unitOwned(e);
    var us = this.unitsOf(e);
    return us.length > 0 && us.every(this.unitOwned, this);
  };
  // 統計用：把一批卡片攤成「不重複的追蹤單位」。
  // 同一個單位可能出現在多張卡片（採集紀錄頁：同一件產物出現在多個採集點），
  // 依 keyOf 去重，進度分母才會是實際要蒐集的件數而不是出現次數。
  CollectionTracker.prototype.unitsIn = function (list) {
    if (!this.subsOf) return list;
    var seen = new Set(), out = [];
    for (var i = 0; i < list.length; i++) {
      var us = this.unitsOf(list[i]);
      for (var j = 0; j < us.length; j++) {
        var k = this.keyOf(us[j]);
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(us[j]);
      }
    }
    return out;
  };

  CollectionTracker.prototype.save = function () {
    try { localStorage.setItem(this.storageKey, JSON.stringify([].concat(Array.from(this.owned)))); } catch (e) {}
  };

  /* 同一份進度在別的地方改了（別的分頁、或從別頁按上一頁回來）→ 重讀。2026-12-26 加：
     這支只在建構時讀一次、存檔時整份覆寫，所以記憶體裡的舊名單下次一存，就把別處勾的蓋掉了。
     **就地改同一個 Set**，不換實體——釣魚頁把 tracker.owned 另存成自己的變數。 */
  CollectionTracker.prototype.reloadOwned = function () {
    var arr, self = this;
    try { arr = JSON.parse(localStorage.getItem(this.storageKey) || '[]'); } catch (e) { return; }
    if (!Array.isArray(arr)) return;
    if (arr.length === this.owned.size && arr.every(function (k) { return self.owned.has(k); })) return;
    this.owned.clear();
    arr.forEach(function (k) { self.owned.add(k); });
    if (this.LIST && this.LIST.length) { this.updateProgress(); this.renderGrid(); }
  };

  CollectionTracker.prototype.updateProgress = function () {
    var units = this.unitsIn(this.LIST);
    var total = units.length;
    var count = units.filter(this.unitOwned, this).length;
    var pct = total ? Math.round(count / total * 100) : 0;
    this.$('ct-owned').textContent = count;
    this.$('ct-total').textContent = total;
    this.$('ct-fill').style.width = pct + '%';
    this.$('ct-pct').textContent = pct + '%';
    try { localStorage.setItem('ffxiv_snap_' + this.snapKey, JSON.stringify({ c: count, t: total })); } catch (e) {}
  };

  CollectionTracker.prototype.toggle = function (e) {
    if (this.alwaysOwned(e)) return;
    this.toggleKey(this.keyOf(e));
  };

  // 子項目模式下各頁用它切換單一子項目（e.g. 一個風脈泉、一件採集產物）
  CollectionTracker.prototype.toggleKey = function (k) {
    if (this.owned.has(k)) this.owned.delete(k); else this.owned.add(k);
    /* 選用的 onToggle(key, owned, tracker)：在存檔前呼叫，頁面可以順手改 tracker.owned
       （成就頁：勾高階時一併勾同系列的低階），一次存檔、一次重畫。2026-10-04 加。 */
    if (this.cfg.onToggle) this.cfg.onToggle(k, this.owned.has(k), this);
    this.save();
    this.updateProgress();
    this.renderGrid();
  };

  /* 一次標記（或取消）多個 key，一次存檔、一次重畫。給頁面的批次動作用
     （成就頁的「依其他頁的標記套用」、復原）。回傳實際改變的個數。 */
  CollectionTracker.prototype.markKeys = function (keys, owned) {
    var n = 0, self = this;
    (keys || []).forEach(function (k) {
      if (owned === false) { if (self.owned.delete(k)) n++; }
      else if (!self.owned.has(k)) { self.owned.add(k); n++; }
    });
    if (n) { this.save(); this.updateProgress(); this.renderGrid(); }
    return n;
  };

  CollectionTracker.prototype.filtered = function () {
    var self = this;
    return this.LIST.filter(function (e) {
      var own = self.isOwned(e);
      if (self.filterOwn === 'owned' && !own) return false;
      if (self.filterOwn === 'missing' && own) return false;
      for (var i = 0; i < self.filters.length; i++) {
        var f = self.filters[i], v = self.filterState[f.id];
        if (v != null && !f.match(e, v)) return false;
      }
      if (self.searchQ) {
        if (foldDots(self.searchText(e)).indexOf(foldDots(self.searchQ)) < 0) return false;
      }
      return true;
    });
  };

  CollectionTracker.prototype.sortList = function (list) {
    if (this.sortBy === 'default') return list;
    var s = this.sorts.filter(function (x) { return x.value === this.sortBy; }, this)[0];
    var arr = list.slice();
    var nameOf = this.nameOf;
    if (s && s.cmp) { arr.sort(s.cmp); return arr; }
    if (this.sortBy === 'name') arr.sort(function (a, b) { return nameOf(a).localeCompare(nameOf(b), 'zh-Hant'); });
    else if (this.sortBy === 'patch-asc') arr.sort(function (a, b) { return pv(a.patch) - pv(b.patch); });
    else if (this.sortBy === 'patch-desc') arr.sort(function (a, b) { return pv(b.patch) - pv(a.patch); });
    return arr;
  };

  // 全站統一的「收藏」控制項：卡片右上角的 ✓ 鈕。各頁若有自訂版型（青魔法術書、
  // 幻卡手帳）也呼叫這支，格式才會跟引擎畫的卡片一致。
  CollectionTracker.prototype.buildCheck = function (e, owned, locked) {
    var self = this;
    var name = this.nameOf(e);
    var chk = document.createElement('button');
    chk.type = 'button';
    chk.className = 'ct-check';
    chk.textContent = '✓';
    if (locked) {
      // 恆為已擁有的項目（如預設表情）：顯示成已勾但不可點，不然使用者會以為點不動是壞了
      chk.classList.add('locked');
      chk.disabled = true;
      chk.title = '此' + this.noun + '恆為已' + this.verb + '，無法取消';
      chk.setAttribute('aria-label', name + '（恆為已' + this.verb + '）');
      return chk;
    }
    chk.setAttribute('aria-pressed', owned ? 'true' : 'false');
    chk.title = (owned ? '取消已' : '標記為已') + this.verb;
    chk.setAttribute('aria-label', (owned ? '取消' : '標記') + '「' + name + '」已' + this.verb);
    chk.addEventListener('click', function (ev) {
      ev.stopPropagation();      // 不要連帶觸發卡片本身的點擊（看詳情）
      self.toggle(e);
    });
    return chk;
  };

  CollectionTracker.prototype.renderGrid = function () {
    var self = this;
    var list = this.sortList(this.filtered());
    var grid = this.$('ct-grid'), empty = this.$('ct-empty'), meta = this.$('ct-meta');

    if (list.length === 0) { grid.style.display = 'none'; empty.style.display = ''; }
    else { grid.style.display = ''; empty.style.display = 'none'; }

    // 統計：子項目模式下「已完成 n / m」算的是子項目（如已解鎖幾個風脈泉），
    // 「顯示 X / Y」仍算卡片（如顯示幾個地區），兩者單位不同才講得通
    var unitsInView = this.unitsIn(list);
    var ownedInView = unitsInView.filter(this.unitOwned, this).length;
    meta.innerHTML = '顯示 <em>' + list.length + '</em> / ' + this.LIST.length + ' ' + this.unit +
      ' · 已' + this.verb + ' <em>' + ownedInView + '</em> / ' + unitsInView.length;

    // 分頁：頁碼超出範圍時夾回（篩選變窄後仍停在舊頁會看到空白）
    var pageSlice = list;
    if (this.pageSize) {
      var totalPages = Math.max(1, Math.ceil(list.length / this.pageSize));
      if (this.page > totalPages - 1) this.page = totalPages - 1;
      if (this.page < 0) this.page = 0;
      pageSlice = list.slice(this.page * this.pageSize, (this.page + 1) * this.pageSize);
    }

    /* 沒變的卡片沿用上次那一張，只重建內容或收藏狀態變了的（2026-12-30）。
       先前每按一次 ✓ 就把整頁幾百張卡重畫一遍，樂譜頁在手機上每按一下要等 0.3 秒。
       比的是 cfg.card() 產生的字串＋已收／恆有，所以各頁的卡片內容只要寫在 card() 裡就會自動跟上；
       在 onCardCreate 裡依外部狀態改樣子的，那個狀態變了要自己改那張卡（風脈泉頁的展開就是這樣）。 */
    var cache = this._cards || (this._cards = new Map());
    var active = document.activeElement, refocus = null;
    var focusables = function (el) { return Array.prototype.slice.call(el.querySelectorAll('button, a, input, [tabindex]')); };
    var cards = pageSlice.map(function (e) {
      var owned = self.isOwned(e);
      var locked = self.alwaysOwned(e);
      var html = self.cfg.card(e);
      var old = cache.get(e);
      if (old && old.html === html && old.owned === owned && old.locked === locked) return old.el;
      var card = document.createElement('div');
      card.className = self.cardClass + ' ct-card' + (owned ? ' owned' : '') + (locked ? ' locked' : '');
      card.innerHTML = html;
      // 收藏切換一律走卡片右上角的 ✓ 鈕（2026-07-26 全站統一，樣式見 common.css 的 .ct-check）。
      // 卡片本身不再切換擁有——點整張卡太容易誤觸，且各頁的卡片點擊要留給「看詳情」。
      // 子項目模式的卡片不是收藏單位（要打勾的是卡片裡的子項目），所以不掛 ✓ 鈕，
      // 由各頁在 onCardCreate 綁定子項目的點擊並呼叫 tracker.toggleKey()。
      if (!self.subsOf) card.appendChild(self.buildCheck(e, owned, locked));
      // 卡片點擊交給各頁自理（看詳情、開地圖…）；有掛才給 pointer 游標
      if (self.cfg.onCardClick) {
        card.classList.add('ct-clickable');
        card.addEventListener('click', function (ev) { self.cfg.onCardClick(e, ev); });
      }
      // 卡片建立後鉤子：讓各頁掛額外互動（如寵物頁的 hover 提示框、ⓘ 釘選）
      if (self.cfg.onCardCreate) self.cfg.onCardCreate(e, card);
      // 用鍵盤操作的人，換掉這張卡之後焦點要留在同一顆鈕（或同一個子項目）上
      if (old && active && active !== document.body && old.el.contains(active)) refocus = [card, focusables(old.el).indexOf(active)];
      cache.set(e, { html: html, owned: owned, locked: locked, el: card });
      return card;
    });
    var keep = new Set(cards), node = grid.firstChild;
    while (node) { var nx = node.nextSibling; if (!keep.has(node)) grid.removeChild(node); node = nx; }
    if (!grid.firstChild) { var frag = document.createDocumentFragment(); cards.forEach(function (c) { frag.appendChild(c); }); grid.appendChild(frag); }
    else {
      node = grid.firstChild;
      cards.forEach(function (c) { if (c === node) node = node.nextSibling; else grid.insertBefore(c, node); });
    }
    if (refocus) { var again = focusables(refocus[0])[refocus[1]]; if (again) again.focus({ preventScroll: true }); }

    if (this.pageSize) this.renderPagination(list.length);
    // 目標在別頁時 focusCard 會翻頁、整個重畫一次（onRender 也跑過了）。這裡不停下來的話，
    // 下面那行會拿第一頁的 pageSlice 再同步一次，幻卡手帳就永遠停在第一頁（2026-12-27）
    if (this.focusKey != null && this.focusCard(list)) return;
    // 讓各頁同步自己的附加檢視（地圖標點、目標清單…）
    if (this.cfg.onRender) this.cfg.onRender(list, pageSlice, this);
  };

  /* `?id=` 深連結：捲到那一筆並閃一下。
     ── 為什麼要自己翻頁 ──
     分頁頁面（釣魚 60／採集 40／幻卡 30）從別處連過來時，目標多半不在第 1 頁，
     不翻頁的話使用者會看到一個「什麼事都沒發生」的頁面。所以先算它在第幾頁，
     不對就換頁重畫，**只重試一次**（避免 focusKey 對不到任何一筆時無限重畫）。
     捲完就把 focusKey 清掉並從網址移除——它是一次性的導覽意圖，不是頁面狀態，
     留在網址上會讓使用者之後每次換篩選都被拉回那一筆。 */
  CollectionTracker.prototype.focusCard = function (list) {
    var self = this;
    var key = String(this.focusKey);
    var idx = -1;
    for (var i = 0; i < list.length; i++) {
      var units = this.unitsOf(list[i]);
      for (var j = 0; j < units.length; j++) {
        if (String(this.keyOf(units[j])) === key) { idx = i; break; }
      }
      if (idx >= 0) break;
    }
    var done = function () {
      self.focusKey = null;
      self.replaceURL();
    };
    if (idx < 0) { done(); return; }         // 對不到（已被篩掉或不存在）＝安靜放棄

    if (this.pageSize) {
      var want = Math.floor(idx / this.pageSize);
      if (want !== this.page && !this._focusRetried) {
        this._focusRetried = true;
        this.page = want;
        this.renderGrid();                    // 重畫後會再進來一次，這次頁碼對了
        return true;
      }
    }
    this._focusRetried = false;
    this.focused = list[idx];                 // 自己畫檢視的頁（幻卡手帳）在 onRender 拿去選中那一張，用完要清掉
    var cards = this.$('ct-grid').children;
    var pos = this.pageSize ? idx - this.page * this.pageSize : idx;
    var card = cards[pos];
    if (card) {
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      card.classList.add('ct-focus');
      setTimeout(function () { card.classList.remove('ct-focus'); }, 2200);
    }
    done();
  };

  // ── 分頁列 ──
  CollectionTracker.prototype.renderPagination = function (total) {
    var host = this.$('ct-pagination');
    if (!host) return;
    var self = this;
    var pages = Math.ceil(total / this.pageSize);
    host.innerHTML = '';
    if (pages <= 1) return;

    function btn(label, page, opts) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'ct-page-btn' + (opts && opts.active ? ' active' : '');
      b.textContent = label;
      if (opts && opts.disabled) { b.disabled = true; return b; }
      if (opts && opts.active) b.setAttribute('aria-current', 'page');
      b.addEventListener('click', function () { self.setPage(page); });
      return b;
    }

    host.appendChild(btn('‹', this.page - 1, { disabled: this.page === 0 }));
    // 首頁、末頁與當前頁前後兩頁；中間以 … 省略
    var shown = [];
    for (var i = 0; i < pages; i++) {
      if (i === 0 || i === pages - 1 || Math.abs(i - this.page) <= 2) shown.push(i);
    }
    var prev = -1;
    shown.forEach(function (i) {
      if (prev >= 0 && i - prev > 1) {
        var gap = document.createElement('span');
        gap.className = 'ct-page-gap';
        gap.textContent = '…';
        host.appendChild(gap);
      }
      host.appendChild(btn(String(i + 1), i, { active: i === self.page }));
      prev = i;
    });
    host.appendChild(btn('›', this.page + 1, { disabled: this.page >= pages - 1 }));
  };

  // ── 匯出／匯入 ──
  CollectionTracker.prototype.exportProgress = function () {
    var payload = { schema: this.schema, exported: new Date().toISOString(), owned: Array.from(this.owned) };
    // 頁面自有的額外進度（釣魚頁的目標魚清單）也要一起備份，否則匯出等於漏帶
    if (this.cfg.exportExtra) {
      var extra = this.cfg.exportExtra() || {};
      for (var k in extra) if (k !== 'schema' && k !== 'owned') payload[k] = extra[k];
    }
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = this.fileBase + '-progress.json';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  CollectionTracker.prototype.importProgress = function (file) {
    var self = this;
    var reader = new FileReader();
    reader.onload = function (ev) {
      try {
        var data = JSON.parse(ev.target.result);
        if (!Array.isArray(data) && data.schema !== self.schema) {
          ctNotify('匯入失敗：這不是「' + self.noun + '收藏」的進度檔', 'err'); return;
        }
        // 舊版各頁的鍵名不一致（owned／unlocked／done），一律接受，避免舊備份檔匯不回來
        var list = Array.isArray(data) ? data : (data.owned || data.unlocked || data.done);
        if (!Array.isArray(list)) throw new Error('格式錯誤');
        var applyImport = function () {
          self.owned = new Set(list);
          if (self.cfg.onImport) self.cfg.onImport(data);   // 還原頁面自有的額外進度
          self.save(); self.updateProgress(); self.renderGrid();
          ctNotify('匯入成功，共 ' + self.owned.size + ' 筆已' + self.verb + '記錄', 'ok');
        };
        // 目前沒有任何記錄就不必問；有記錄才確認（覆蓋是不可逆的）
        if (!self.owned.size) { applyImport(); return; }
        ctConfirm('匯入將以檔案內容（' + list.length + ' 筆）取代目前的 ' + self.owned.size + ' 筆記錄，確定嗎？', true)
          .then(function (ok) { if (ok) applyImport(); });
      } catch (err) { ctNotify('匯入失敗：檔案格式不正確', 'err'); }
    };
    reader.readAsText(file);
  };

  // ── URL 狀態（可分享）──
  CollectionTracker.prototype.buildQuery = function () {
    var p = new URLSearchParams();
    if (this.searchQ) p.set('q', this.cfg._rawSearch || this.searchQ);
    if (this.filterOwn !== 'all') p.set('own', this.filterOwn);
    if (this.sortBy !== (this.cfg.defaultSort || 'default')) p.set('sort', this.sortBy);
    var self = this;
    this.filters.forEach(function (f) {
      if (self.filterState[f.id] != null) p.set('f_' + f.id, self.filterState[f.id]);
    });
    if (this.pageSize && this.page > 0) p.set('p', String(this.page + 1));   // 網址用 1-based
    // `?id=` 是「連到特定一筆」的深連結（見 docs/deep-links.md）。
    // 值就是本頁 keyOf 的輸出——**各頁格式不同**（多數是 'id:123'，寵物頁是純數字），
    // 刻意不統一成純 id，因為那是各頁存檔用的鍵，改它會動到使用者進度（§2.5）。
    // 它只負責「開啟時捲到那一筆並高亮」，不參與篩選，所以捲過之後就從網址移除。
    if (this.focusKey != null) p.set('id', String(this.focusKey));
    var s = p.toString();
    return s ? '?' + s : location.pathname;
  };
  CollectionTracker.prototype.pushURL = function () {
    try { history.pushState(null, '', this.buildQuery()); } catch (e) {}
  };
  CollectionTracker.prototype.replaceURL = function () {
    try { history.replaceState(null, '', this.buildQuery()); } catch (e) {}
  };
  CollectionTracker.prototype.applyURL = function () {
    var self = this;
    var p = new URLSearchParams(location.search);
    var q = p.get('q') || '';
    this.cfg._rawSearch = q;
    this.searchQ = q.trim().toLowerCase();
    this.filterOwn = p.get('own') === 'owned' || p.get('own') === 'missing' ? p.get('own') : 'all';
    var sort = p.get('sort');
    this.sortBy = (sort && (sort === 'default' || this.sorts.some(function (s) { return s.value === sort; })))
      ? sort : (this.cfg.defaultSort || 'default');
    this.filters.forEach(function (f) {
      var v = p.get('f_' + f.id);
      // 各頁自己的舊值對照（例：樂譜的「版本」篩選舊值是「原初之地」，現在是「新生艾奧傑亞」）
      if (v != null && typeof f.alias === 'function') v = f.alias(v) || v;
      // 版本篩選的舊標籤（改官方資料片名之前分享出去的連結）換成現在的標籤
      if (v != null && f._patch) {
        var band = PATCH_BANDS.filter(function (b) { return b.alias.indexOf(v) >= 0; })[0];
        if (band) v = band.label;
      }
      // 僅接受確實存在於選項中的值
      var ok = v != null && (self._opts[f.id] || []).some(function (o) { return o.value === v; });
      self.filterState[f.id] = ok ? v : null;
    });
    if (this.pageSize) {
      var pg = parseInt(p.get('p'), 10);
      this.page = pg > 0 ? pg - 1 : 0;      // 超出範圍由 renderGrid 夾回
    }
    this.focusKey = p.get('id');            // 由 renderGrid 捲過去並高亮一次
    // 同步 UI 控件
    var si = this.$('ct-search'); if (si) si.value = q;
    var ss = this.$('ct-sort'); if (ss) ss.value = this.sortBy;
    Array.prototype.forEach.call(this.root.querySelectorAll('#ct-own .own-btn'), function (b) {
      b.classList.toggle('active', b.dataset.own === self.filterOwn);
    });
  };

  /* ── 狀態切換的單一入口 ─────────────────────────────────────────────
     滑鼠與快捷鍵走同一條路。分開寫的話兩邊會漂——鍵盤那條很容易漏掉
     「回第一頁」或「同步 active 樣式」，而畫面上看起來只是「按鍵有時沒反應」。 */
  CollectionTracker.prototype.setOwn = function (v) {
    if (v !== 'all' && v !== 'owned' && v !== 'missing') return;
    this.filterOwn = v;
    Array.prototype.forEach.call(this.root.querySelectorAll('#ct-own .own-btn'), function (b) {
      b.classList.toggle('active', b.dataset.own === v);
    });
    this.page = 0;
    this.pushURL();
    this.renderGrid();
  };

  CollectionTracker.prototype.setPage = function (n, opts) {
    if (!this.pageSize) return false;
    var pages = Math.max(1, Math.ceil(this.filtered().length / this.pageSize));
    var want = Math.min(Math.max(0, n), pages - 1);
    if (want === this.page) return false;
    this.page = want;
    this.pushURL();
    this.renderGrid();
    if (!opts || opts.scroll !== false) {
      var grid = this.$('ct-grid');
      if (grid && grid.scrollIntoView) grid.scrollIntoView({ block: 'start' });
    }
    return true;
  };

  /* ── 頁內快捷鍵 ─────────────────────────────────────────────────────
     登記給 nav.js 的 SGT_SHORTCUTS（`?` 會列出來）。12 個追蹤頁一次受惠。
     鍵位挑選：s=search、o=owned、`[`／`]`＝翻頁（與瀏覽器既有鍵不衝突）。
     **沒有登記 Esc**——Esc 在站內已經是「關閉彈窗」，搶過來會讓詳情彈窗關不掉。
     搜尋框裡的 Esc 改在 input 自己身上處理（清空＋失焦），不進全域登記。 */
  CollectionTracker.prototype.wireShortcuts = function () {
    var self = this;
    var ownLabel = '已' + this.verb;
    var keys = [
      { keys: 's', label: '聚焦搜尋框', run: function () {
        var i = self.$('ct-search'); if (!i) return;
        i.focus(); if (i.select) i.select();
      } },
      { keys: 'o', label: '切換全部 → ' + ownLabel + ' → 未' + this.verb, run: function () {
        var order = ['all', 'owned', 'missing'];
        var at = order.indexOf(self.filterOwn);
        self.setOwn(order[(at + 1) % order.length]);
      } }
    ];
    if (this.pageSize) {
      keys.push({ keys: '[', label: '上一頁', run: function () { self.setPage(self.page - 1); } });
      keys.push({ keys: ']', label: '下一頁', run: function () { self.setPage(self.page + 1); } });
    }
    /* nav.js 是 defer 載的、這支是 inline 同步跑的，所以 SGT_SHORTCUTS 常常還不存在。
       丟進待辦佇列讓 nav.js 自己吸乾——不要改成等 DOMContentLoaded，
       那在 init 比 DOMContentLoaded 晚的頁面會整個失效且不報錯。 */
    if (window.SGT_SHORTCUTS) window.SGT_SHORTCUTS.register(keys);
    else (window.SGT_SHORTCUTS_PENDING = window.SGT_SHORTCUTS_PENDING || []).push(keys);
  };

  // ── 事件綁定 ──
  CollectionTracker.prototype.wire = function () {
    var self = this;
    this.wireFolds();
    Array.prototype.forEach.call(this.root.querySelectorAll('#ct-own .own-btn'), function (btn) {
      btn.addEventListener('click', function () { self.setOwn(btn.dataset.own); });
    });
    this.$('ct-search').addEventListener('keydown', function (e) {
      // Esc 在搜尋框裡＝清空並失焦。**不要登記成全域快捷鍵**——
      // 站內的詳情彈窗都用 Esc 關，搶過去會讓彈窗關不掉。
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      if (e.target.value) {
        e.target.value = '';
        self.cfg._rawSearch = '';
        self.searchQ = '';
        self.page = 0;
        self.replaceURL();
        self.renderGrid();
      } else {
        e.target.blur();
      }
    });
    this.$('ct-search').addEventListener('input', function (e) {
      self.cfg._rawSearch = e.target.value;
      self.searchQ = e.target.value.trim().toLowerCase();
      self.page = 0;
      self.replaceURL();     // 打字用 replace，避免灌爆歷史
      self.renderGrid();
    });
    this.$('ct-sort').addEventListener('change', function (e) {
      self.sortBy = e.target.value;
      self.page = 0;
      self.pushURL();
      self.renderGrid();
    });
    this.$('ct-export').addEventListener('click', function () { self.exportProgress(); });
    this.$('ct-import').addEventListener('click', function () { self.$('ct-importFile').click(); });
    this.$('ct-importFile').addEventListener('change', function (e) {
      var file = e.target.files[0]; if (file) self.importProgress(file); e.target.value = '';
    });
    // ⚠ 以下三個都改用 Toast.confirm（回傳 Promise），流程必須寫成 .then。
    //   原生 confirm 是同步布林，直接把函式名換掉會讓 `if (!Toast.confirm(...))` 恆為 false
    //   ——使用者按「取消」也照樣執行。清除進度那條尤其致命（備份是在確認之後才下載的）。
    this.$('ct-clear').addEventListener('click', function () {
      if (!self.owned.size) { ctNotify('目前沒有已' + self.verb + '記錄'); return; }
      ctConfirm('確定要清除全部 ' + self.owned.size + ' 筆' + self.verb + '記錄嗎？\n將先自動下載一份備份檔以防誤刪。', true)
        .then(function (ok) {
          if (!ok) return;
          self.exportProgress();
          self.owned.clear(); self.save(); self.updateProgress(); self.renderGrid();
          ctNotify('已清除，備份檔已下載', 'ok');
        });
    });
    // 批次標記作用於「篩選結果的所有追蹤單位」（子項目模式下即卡片內的子項目）
    this.$('ct-markAll').addEventListener('click', function () {
      var toAdd = self.unitsIn(self.filtered()).filter(function (u) { return !self.unitOwned(u); });
      if (!toAdd.length) { ctNotify('目前篩選結果都已標記'); return; }
      ctConfirm('將目前篩選結果中未標記的 ' + toAdd.length + ' 筆標記為已' + self.verb + '？')
        .then(function (ok) {
          if (!ok) return;
          toAdd.forEach(function (u) { if (!self.alwaysOwned(u)) self.owned.add(self.keyOf(u)); });
          self.save(); self.updateProgress(); self.renderGrid();
          ctNotify('已標記 ' + toAdd.length + ' 筆', 'ok');
        });
    });
    this.$('ct-unmarkAll').addEventListener('click', function () {
      var toDel = self.unitsIn(self.filtered()).filter(function (u) { return self.owned.has(self.keyOf(u)); });
      if (!toDel.length) { ctNotify('目前篩選結果沒有可取消的標記'); return; }
      ctConfirm('取消目前篩選結果中 ' + toDel.length + ' 筆的已' + self.verb + '標記？')
        .then(function (ok) {
          if (!ok) return;
          toDel.forEach(function (u) { self.owned.delete(self.keyOf(u)); });
          self.save(); self.updateProgress(); self.renderGrid();
          ctNotify('已取消 ' + toDel.length + ' 筆標記', 'ok');
        });
    });
    window.addEventListener('popstate', function () {
      self.applyURL(); self.renderFilters(); self.renderGrid();
    });
    window.addEventListener('storage', function (e) { if (!e.key || e.key === self.storageKey) self.reloadOwned(); });
    window.addEventListener('pageshow', function (e) { if (e.persisted) self.reloadOwned(); });
  };

  CollectionTracker.prototype.start = function () {
    var self = this;
    this.renderShell();
    this.buildSortOptions();
    this.wire();
    this.wireShortcuts();
    /* extraDataUrls（選用，2026-10-11）：同一頁追蹤兩種收藏時，另一份資料的 data[] 併在後面
       （時尚配飾頁＋臉部配件）。兩份的 keyOf 要分得開——由頁面的 keyOf 依 e.kind 加前綴，不要撞號。 */
    var getJson = function (url) {
      return fetch(url).then(function (res) { if (!res.ok) throw new Error('無法載入資料 (' + res.status + ')'); return res.json(); });
    };
    Promise.all([getJson(this.cfg.dataUrl)].concat((this.cfg.extraDataUrls || []).map(getJson)))
      .then(function (all) {
        var json = all[0];
        // 多數庫是信封的 data[]；少數用別的鍵（風脈泉是 zones[]）→ 由 rowsOf 指定
        var raw = self.cfg.rowsOf ? (self.cfg.rowsOf(json) || [])
          : ((json && json.data) ? json.data : (Array.isArray(json) ? json : []));
        all.slice(1).forEach(function (j) { raw = raw.concat((j && j.data) || []); });
        return PatchGate.loadGamePatch(self.cfg.metaUrl).then(function (gp) {
          self.LIST = raw.filter(function (e) { return self.include(e, gp); });
          if (self.cfg.prepare) self.LIST = self.cfg.prepare(self.LIST) || self.LIST;
          self.gamePatch = gp;
          self.addWhatsNewFilter(gp);
          self.buildFilterOptions();
          self.applyURL();          // 依網址還原狀態（需在選項建好後）
          self.renderFilters();
          self.updateProgress();
          self.renderGrid();
        });
      })
      .catch(function (err) {
        var empty = self.$('ct-empty'), grid = self.$('ct-grid');
        if (grid) grid.style.display = 'none';
        if (empty) { empty.style.display = ''; empty.textContent = '資料載入失敗：' + err.message; }
        if (self.cfg.onError) self.cfg.onError(err);
      });
    return this;
  };

  /**
   * 來源的「達成條件」小字（目前只有成就來源有 `condition`，2026-09-25 由
   * patch-achievement-sources.mjs 補上）。
   *
   * 為什麼要有這個共用函式：五個收藏頁畫 sources 的寫法各不相同（有的 join 成一行、
   * 有的一行一個 <div>），條件那行若各頁各寫一次，遲早會長出四種樣式與四種措辭。
   * 各頁只要在自己的來源後面接上這一段即可。
   *
   * 回傳空字串代表「這筆沒有條件」——呼叫端直接串接就好，不必判斷。
   */
  CollectionTracker.prototype.constructor = CollectionTracker;
  /* 取得方式那串字。寫到的代價、箱子（s.item，patch-collection-source-items.mjs）變成連結，點了開小卡看它怎麼拿 */
  function sourceText(s) {
    var d = String((s && s.detail) || ''), it = s && s.item, i = it ? d.indexOf(it[1]) : -1;
    return i < 0 ? esc(d) : esc(d.slice(0, i)) + window.SGT_item(it[0], it[1]) + esc(d.slice(i + it[1].length));
  }
  /** 好幾筆接成一行 */
  function sourceTexts(sources) {
    return (sources || []).filter(function (s) { return s.detail; }).map(sourceText).join('、');
  }

  function sourceCondition(s) {
    return s && s.condition ? '<div class="ct-cond">' + esc(s.condition) + '</div>' : '';
  }
  /** 把一組 sources 的條件全部列出（給「detail 是 join 成一行」的頁面用） */
  function sourceConditions(sources) {
    return (sources || []).map(sourceCondition).join('');
  }

  /* 任務來源的接取點（patch-collection-quest-npc.mjs 補的 issuer／at）。
     「取得方式：任務」對玩家來說等於沒說——真正要的是去哪接。
     沒有 issuer 就整段不出現：寧可不顯示，也不要顯示猜的。 */
  /* 副本類來源連到副本圖鑑（patch-collection-duty-links.mjs 補的 duty：[[dungeons.json id, 名稱], …]，2026-10-03）。
     由 sourceWhere() 自動帶上，吃這支引擎的頁面不用各自改。 */
  var SITE_ROOT = (function () {
    var me = document.currentScript;
    return me && me.src ? me.src.replace(/assets\/js\/collection-tracker\.js.*$/, '') : '/';
  })();
  function sourceDuty(s) {
    if (!s || !s.duty || !s.duty.length) return '';
    return '<div class="ct-where">&#x2694;&#xFE0F; 副本圖鑑：' + s.duty.map(function (d) {
      return '<a href="' + SITE_ROOT + 'tools/duty-codex/?id=duty:' + d[0] + '">' + esc(d[1]) + '</a>';
    }).join('、') + '</div>';
  }
  /* 成就來源連到成就追蹤頁（patch-achievement-sources.mjs 補的 achievementId；108/108 都在成就頁裡，2026-10-03）。 */
  function sourceAchievement(s) {
    if (!s || s.achievementId == null) return '';
    return '<div class="ct-where">&#x1F3C6; <a href="' + SITE_ROOT + 'collections/achievements/?id=' +
      encodeURIComponent('id:' + s.achievementId) + '">成就追蹤</a></div>';
  }
  /* 商店／兌換來源連到 NPC 商店目錄（patch-collection-shop-links.mjs 補的 shop；2026-10-03）。
     每一處都是目錄裡**真的賣這件**的 NPC——點過去就看得到這位 NPC 還賣什麼（包括別的收藏）。 */
  function sourceShop(s) {
    if (!s || !s.shop || !s.shop.length) return '';
    return '<div class="ct-where">&#x1F3EA; NPC 商店目錄：' + s.shop.map(function (x) {
      return '<a href="' + SITE_ROOT + 'tools/npc-shops/?m=' + x[0] + '&amp;q=' + encodeURIComponent(x[1]) + '">' +
        esc(x[1]) + (x[2] ? '（' + esc(x[2]) + '）' : '') + '</a>';
    }).join('、') + '</div>';
  }
  /* 製作來源補上配方（patch-collection-recipe-links.mjs 補的 recipe：[[配方 id, 道具 id, 職業, 等級, 星數], …]；2026-11-30）。
     「取得方式：製作」只說了一半——要做的人第一個問題是哪個職業、幾級，第二個是要湊什麼。
     卡片上的「💰 市場行情」也是到市場頁同一件，但那個字面講的是行情；這裡把「材料與成本」說出來。 */
  function sourceRecipe(s) {
    if (!s || !s.recipe || !s.recipe.length) return '';
    return '<div class="ct-where">&#x1F528; 製作配方：' + s.recipe.map(function (r) {
      var lv = esc(r[2]) + ' Lv' + esc(r[3]);
      // 星數畫成 ★，報讀時唸成「N 星」（「黑色星星」唸三次沒有意義）
      var shown = lv + (r[4] ? ' <span aria-hidden="true">' + new Array(r[4] + 1).join('★') + '</span>' : '');
      var spoken = lv + (r[4] ? '（' + r[4] + ' 星）' : '');
      // 兩個動作另起一列：夾在字中間的話，手機上 44px 高的鈕會把那一行撐開、而且一個在行尾一個掉到下一行
      return shown + '<span class="ct-acts">' +
        '<a class="ct-act" href="' + SITE_ROOT + 'tools/market/#item=' + esc(r[1]) + '" aria-label="到市場頁看' + spoken +
        '配方的材料與成本">材料與成本</a><a class="ct-act" href="' + SITE_ROOT + 'tools/crafting-sim/#r=' + esc(r[0]) +
        '" aria-label="用製作模擬器試做' + spoken + '配方">試做</a></span>';
    }).join('') + '</div>';
  }
  /* 任務來源連到那個任務（questId；2026-12-27）。左鍵開任務小卡，不離開收藏頁。 */
  function sourceQuest(s) {
    if (!s || !s.questId) return '';
    return ' <a class="ct-quest" href="' + SITE_ROOT + 'tools/quest-finder/?id=' + esc(s.questId) + '"' +
      (s.detail ? ' aria-label="任務詳情：' + esc(s.detail) + '"' : '') + '>任務詳情</a>';
  }
  /* 卡片底部的「這件道具」：市價、怎麼拿、能做什麼。沒有解鎖道具的回空字串。 */
  function itemLink(id) {
    return id ? '<a class="ct-market" href="' + SITE_ROOT + 'tools/market/?item=' + esc(id) + '">&#x1F50E; 道具與市價</a>' : '';
  }
  function sourceWhere(s) {
    var duty = sourceDuty(s) + sourceAchievement(s) + sourceShop(s) + sourceRecipe(s);
    if (!s || !s.issuer || !s.issuer.name) return (s && s.questId ? '<div class="ct-where">&#x1F4DC;' + sourceQuest(s) + '</div>' : '') + duty;
    var at = s.at;
    /* 動詞可由資料指定。任務來源是「接取」（預設），NPC 商店是「販售」——
       版面與座標鈕完全共用，**各頁不要自己排一份**（CLAUDE.md 的工作流）。 */
    var verb = (s.issuer.verb || '接取');
    var html = '<div class="ct-where">&#x1F9CD; ' + esc(verb) + '：' + esc(s.issuer.name) +
      (at ? '　&#x1F4CD; ' + esc(at.mapName) + (at.x == null ? '' : ' (' + at.x + ', ' + at.y + ')') : '');
    // 座標鈕只在算得出座標時給（副本／室內的實例地圖沒有座標，只有地名）
    if (at && at.x != null) {
      html += ' <button type="button" class="ct-flag" data-flag="/coord ' + esc(at.x.toFixed(1)) + ' ' +
        esc(at.y.toFixed(1)) + ' ' + esc(at.mapName) + '" aria-label="複製座標指令">&#x1F4CB;</button>';
    }
    return html + sourceQuest(s) + '</div>' + duty;
  }
  /** 把一組 sources 的接取點全部列出 */
  function sourceWheres(sources) {
    return (sources || []).map(sourceWhere).join('');
  }

  // 座標鈕：事件委派掛一次，所有吃這支引擎的頁面都拿得到（卡片每次篩選都會重建）
  document.addEventListener('click', function (ev) {
    var btn = ev.target.closest && ev.target.closest('.ct-flag');
    if (!btn) return;
    window.SGT_copy(btn.dataset.flag).then(function (ok) {
      if (!ok) return;
      var old = btn.innerHTML;
      btn.innerHTML = '✓';
      btn.classList.add('copied');
      setTimeout(function () { btn.innerHTML = old; btn.classList.remove('copied'); }, 1400);
    });
  });

  window.CollectionTracker = {
    init: function (cfg) { return new CollectionTracker(cfg).start(); },
    PATCH_BANDS: PATCH_BANDS,
    esc: esc,
    sourceCondition: sourceCondition,
    sourceConditions: sourceConditions,
    sourceWhere: sourceWhere,
    sourceQuest: sourceQuest,
    itemLink: itemLink,
    sourceText: sourceText,
    sourceTexts: sourceTexts,
    sourceDuty: sourceDuty,
    sourceAchievement: sourceAchievement,
    sourceShop: sourceShop,
    sourceWheres: sourceWheres
  };
})();
