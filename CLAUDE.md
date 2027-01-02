# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

水神的工具箱（SeaGod's Toolbox）— FFXIV 繁中玩家工具站。純靜態頁面，部署於 GitHub Pages，無後端。專案概況、工具清單、資料來源與結構詳見 [README.md](README.md)。

---

## ⭐ 開工前必讀（跨機延續規則）

**這個專案會在多台電腦上輪流開發。** Claude Code 的本機記憶（`~/.claude/projects/<專案>/memory/`）與 session 快取（`*.jsonl`）**不會跟著 git 走**，所以所有長期知識都必須落在 repo 內的文件。動任何工作前先讀：

1. [docs/PROGRESS.md](docs/PROGRESS.md) — **單一進度來源**：各頁狀態、資料庫狀態、更新紀錄。完工後**必更新**。
2. [docs/專案慣例與記憶.md](docs/專案慣例與記憶.md) — **可攜知識庫**：慣例、決策、資料權威來源、踩過的雷（本機 memory 資料夾的鏡像）。完整文件地圖也在此檔 §6。
3. [docs/DATA-SOURCES.md](docs/DATA-SOURCES.md)＋[data/SCHEMA.md](data/SCHEMA.md) — 資料管線與格式。

動到幻化配裝圖鑑（`tools/glamour/`）時另讀 [tools/glamour/CLAUDE.md](tools/glamour/CLAUDE.md)——那是併進來的獨立子專案，有自己的 Python 管線，慣例與全站其他頁不同。**2026-07-28 起它的資料已併回主庫**（`data/`＋`out_data/`，入口 `tools/glamour/scripts/maindb.py`），不再自帶 `資料來源/`。

**三條最容易踩的鐵則**（細節見知識庫 §4）：
- **繁中名稱絕不用簡轉繁（s2t／OpenCC）硬翻、也不憑印象寫**。台服官方來源優先，社群繁中站次之；對不到＝台服未開放 → 前端直接不顯示，不用英文／簡中補。
- **職業名、資料片名、天氣名**一律台服官方：單一來源 `data/official-terms.json`（台服客戶端；建置腳本走 `scripts/lib/official-terms.mjs`、前端走 `assets/js/official-terms.js`）。製作採集職是木工師、鍛造師、甲冑師、金工師、皮革師、裁縫師、鍊金術師、烹調師、採掘師、園藝師、漁師（2026-10-11 全站改，舊名刻木匠…捕魚人只當別名）。**其他名稱**（地名、NPC、怪物、任務、技能、狀態、店名）台服客戶端優先、Teamcraft 備援——建置腳本走 `scripts/lib/client-names.mjs` 的 `preferClient()`（**客戶端解包落後時它會自動疊上 Teamcraft 那一版的新條目與「這次才改的」官方改譯**，2026-11-17 升 7.3 起，見知識庫 §4.5／§4.101）；**副本名**查 `data/dungeons.json` 的 `name`（客戶端 CFC）。名稱中點一律「・」（客戶端沒有「·」，知識庫 §4.100）。
- **取得方式不憑印象**，一律回查資料來源。

**維護規則（務必遵守，否則換機知識遺失）**：
- 有**新慣例／決策定案** → 除了讓 Claude 存進本機 memory，**同步補進 `docs/專案慣例與記憶.md`**。
- 有**新流程／SOP 說明** → 寫成 `docs/*.md` 並在上述知識庫的文件地圖（§6）＋本檔登記；本檔的「gstack 使用情境／常見工作流」是流程索引的入口。
- 有**功能或資料變更** → 更新 `docs/PROGRESS.md`。
- 條目過時或被推翻 → 直接修正／刪除，不要疊加矛盾敘述。

> 換到新電腦時，只要 clone repo 並讀完上面三份文件，即可無縫接續——本機 memory 缺席不影響延續。

---

## 專案結構與常用指令

純靜態站，**沒有建置步驟、沒有測試框架**——HTML 直接開就是成品。`package.json` 只有資料腳本用的三個依賴（msgpack／opencc-js／sharp），沒有 npm scripts。

```
index.html              # 入口頁（含進度備份匯出入；2026-09-01 起不再呈現收藏進度）
tools/<name>/           # 各工具頁，一頁一目錄，index.html 自帶樣式與邏輯
                        #（邏輯長到難維護就抽成同目錄的 .js，如 tools/market/market.js；
                        #  別放 assets/js/——那裡是跨頁共用的東西）
collections/<name>/     # 收藏追蹤頁（+ minions/ 在根目錄，歷史因素）
data/                   # 統一資料庫（SCHEMA.md／_meta.json）＋前端讀的 json
scripts/*.mjs           # 資料產生／校正腳本（node，非執行期依賴）
assets/css|js/          # 共用樣式與腳本（tokens.css＝全站色票/字體/圓角單一來源、theme.css＝亮色覆蓋、common.css、eorzea-weather.js…）
out_data/               # 大型中繼檔（msgpack），不進前端
tools/glamour/          # 併入的獨立子專案，自帶 Python 管線與 CLAUDE.md（資料吃主庫，見 scripts/maindb.py）
```

| 我要做的事 | 指令 |
|-----------|------|
| 重建某份資料 | `node scripts/build-<名稱>.mjs` |
| 校正既有資料（patch 系列） | `node scripts/patch-<名稱>.mjs`（多數 dry-run 預設，`--apply` 才寫入） |
| 資料驗收（改完資料必跑） | `node scripts/validate-data.mjs`（會順便報 `_meta.json` 不同步） |
| ↑ 那支同時掃「日文原文有沒有漏到前端資料」 | 走 `scripts/lib/tw-text.mjs` 的守門掃整個 `data/`（含分片目錄）；白名單在 `validate-data.mjs` 裡，每條都要寫得出為什麼。守門本身跑 `node scripts/lib/tw-text.mjs`（21 項自我測試）|
| 重建全站搜尋索引（改完任一收藏／工具資料後；**含 `currency-shop`／`beast-tribes`／`fc-workshop`／`npc-shops/`／`action-codex/`，以及天氣頁 `tools/weather/index.html` 的 `GROUPS`**） | `node scripts/build-site-index.mjs`（dry-run 預設／`--apply`；gzip 超過 200KB 會中止，12-26 是 182.6KB）。深連結不是 `?id=` 的類別（貨幣 `?c=`、部族 `?tribe=`、商店 NPC `?m=&q=`、技能 `?q=`、天氣 `?zone=`、無人島動物 `?t=an&an=`（12-14 起，吃 `island-animals.json`、社群舊名當別名）、地圖待辦 `?m=`、狩獵目標 `?m=&r=`（12-26 起））帶 `qs: true`、key 存**未編碼**的查詢字串，面板（`nav.js` 的 `entryToRow`）用 URLSearchParams 編碼——值裡出現 `& = + % #` 建置會中止 |
| 重建軍需品調達＋專家交納 | `node scripts/build-gc-supply.mjs`（dry-run 預設／`--apply`／`--offline`） |
| 補成就的達成條件與官方名 | `node scripts/patch-achievement-sources.mjs`（dry-run 預設／`--apply`／`--offline`） |
| 重建討伐筆記 | `node scripts/build-hunting-log.mjs`（dry-run 預設／`--apply`／`--offline`） |
| 重建雇員探險 | `node scripts/build-ventures.mjs`（dry-run 預設／`--apply`；吃 obtainable-methods，不連網） |
| 重建季節活動商店 | `node scripts/build-seasonal-shop.mjs`（dry-run 預設／`--apply`；吃 out_data/cache/tc-shops.json） |
| 追蹤頁回歸（**改完 `collection-tracker.js` 或 `toast.js` 必跑**） | `node scripts/validate-tracker-pages.mjs`（jsdom，需先 `npm i jsdom --no-save`；驗 12 頁控制面＋「按清除→取消，進度不能動」＋製作配方連結的資料與畫面） |
| 頁內快捷鍵與命令面板回歸（**改完 `nav.js` 的快捷鍵區或命令面板、`collection-tracker.js` 的 `wireShortcuts`、或 `build-site-index.mjs` 必跑**） | `node scripts/validate-shortcuts.mjs`（jsdom，67 項；命令面板的排序與七類 qs 深連結也在這支——只有 PvP 版的技能要帶 `pvp=pvp`、天氣只收天氣頁 `GROUPS` 的圖、無人島動物 43 隻都收且舊名搜得到、無人島頁完全同名的排第一：登記佇列、s／o／`[`／`]`、`?` 浮層、焦點不外逃、輸入框與 `<dialog open>` 時不攔）|
| 刷新 Teamcraft 台服語系檔（成就／FATE／理符／怪物／探險／商店／幻卡規則…） | `node scripts/fetch-tw-locales.mjs`（dry-run 預設／`--apply`／`--list` 看內容）→ `out_data/tw-locales.msgpack`，讀取走 `scripts/lib/tw-locales.mjs` |
| 多幣種變現排行重建（49 種貨幣） | `node scripts/build-currency-shop.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/currency-shop.json`（每種另帶圖示、兌換 NPC 與地點、所屬部族，以及 `collect[]`＝換得到的收藏圖鑑品；**吃 `npc-shops/`、`beast-tribes.json` 與各收藏庫，那些重建後要重跑這支**）|
| ↑ 那頁的回歸（**改完 `tools/gc-exchange/`、上面那支、`currency-shop.json` 或 `scripts/lib/collection-owners.mjs`、`assets/js/collection-owned.js` 必跑**） | `node scripts/validate-currency-shop.mjs`（jsdom，70 項：打「無人島」要搜得到謝爾達萊青船幣／綠島幣、圖示與 items.json 一致、NPC 商店目錄連結只給目錄裡真的收這種貨幣的 NPC、部族連結對位、鍵盤操作、表頭不可蓋住第 1 名；**複製名稱**：兩個排行每一列都有、複製的＝那一列的物品名、沒複製到不准打 ✓；**收藏缺口**：共用對照表的 storageKey／keyOf 要與各收藏頁原始碼逐字一致（金碟頁資料也驗）、標了一件就少一件、寵物的純數字鍵認得、切貨幣保留展開、髮型 44 件道具名逐字相同、`GAP_ORDER` 涵蓋每一本；**⑦ 讀進度的 5 頁（貨幣／金碟／市場／副本圖鑑／NPC 商店目錄）都載 `collection-owned.js` 而且沒人自己再讀一份**、市場頁補收藏的存檔鍵與共用表一致；**一件解鎖好幾格**：`own.k` 與收藏資料重算逐筆相同（演技教材・看書＝`["id:207","id:296"]`）、只標看書也算有、連結到第一格、5 頁都不准直接 `encodeURIComponent(k)`）|
| 系統解鎖＋職業行會重建 | `node scripts/build-system-unlocks.mjs`（dry-run／`--apply`／`--offline`／`--find <關鍵字>` 查候選任務）→ `data/system-unlocks.json` 的 `data[]`＋`jobs[]`；對照表人工維護在 `scripts/lib/system-unlock-map.mjs`（`SYSTEMS` 26 條、`GUILD_QUESTS` 20 條；**24 個進階職不用維護，走 `ClassJob.UnlockQuest`**）|
| 收藏頁任務來源補接取點（改完上述任一或 tw-quests 後） | `node scripts/patch-collection-quest-npc.mjs`（dry-run 預設／`--apply`／`--offline`；來源的任務名一併換成官方名；季節活動的任務只認是哪一個、不補接取點；**寫的是 pretty JSON，必接 `minify-data.mjs --apply`**）|
| 重建理符報酬＋收藏品交納（改版時才跑；**兩個消費端的上游**） | `node scripts/build-extra-sources.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/extra-sources.json`（理符 1,030 件＋收藏品 127 件）；**跑完必接 `build-market-sources.mjs` 與 `build-item-sources.mjs --apply`** |
| ↑ 那兩型的回歸（**改完上面那支或兩個消費端的合併處必跑**） | `node scripts/validate-extra-sources.mjs`（29 項；最重要的是「措辭不可承諾」與「分片層要走 om ∪ extra 的聯集」）|
| 重建取得管道分片層（改完 obtainable-methods、items、extra-sources 或 **triple-triad** 後） | `node scripts/build-item-sources.mjs`（dry-run 預設／`--apply`）→ `data/item-sources/`（48 片＋`_index.json`）；前端走 `assets/js/item-sources.js`，**刻意不進 `minify-data.mjs`** |
| ↑ 上面那支同時產 `data/item-source-types.json` | itemId → 取得管道位元遮罩（差分陣列，gzip 15KB），市場頁的「🎁 取得方式」篩選吃這份。**與分片層由同一支保證同步**，不要另外寫一支 |
| 重建物品用途分片層（取得管道的反方向：「會用掉它的地方」） | `node scripts/build-item-uses.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/item-uses/`（48 片＋`_index.json`，7,528 件）：NPC 兌換的成本、任務交付、製作理符、軍需品、部隊工房、收藏品；有專頁的貨幣只連過去。**兌換吃完整商店表**（`scripts/lib/shops.mjs`，不是 NPC 商店目錄——目錄略過客戶端沒店名的 360 間店，成就幣就在裡面），每一處地點標「目錄有沒有」，兌換品是收藏品的另帶收藏對應（`collection-owners.mjs`）供前端算收藏缺口；**另帶 `s`＝賣給 NPC 商店的價格**（客戶端 `Item.Price{Low}`，33,313 件；建置時拿 `Price{Mid}` 對 `vendor-prices.json` 驗欄位對位，不到 99% 中止；`s` 不是用途、不算進 `count`）；**每處地點第 5 欄＝只在季節活動期間出現**（與 NPC 商店目錄的 `ev` 同一份規則 `scripts/lib/seasonal-npcs.mjs`，要讀 `out_data/cache/tc-npcs.json`）。**吃 `npc-shops/`（只用來標連結）、`quests/`、`craft-leves`、`gc-supply`、`fc-workshop`、`collectable-items`、`currency-shop` 與各收藏庫，那些重建後要重跑這支**；刻意不進 `minify-data.mjs`。前端在 `tools/market/market.js` 的 `renderUses()`，片號常數 `USES_SHARD_BITS` 要與建置端一致 |
| ↑ 那一層的回歸（**改完上面那支、`data/item-uses/` 或市場頁的用途區必跑**） | `node scripts/validate-item-uses.mjs`（jsdom，75 項；**⑨ 物品詳情的收藏標示**也在這支——對照表與收藏資料重算逐筆相同、一件解鎖好幾格的表情存全部的格、標一件變已有、寵物數字鍵、不是收藏品不長、storage／pageshow 重畫：賣價——沒用途時摘要仍說查不到再接賣價、沒有 `s` 時什麼都不說；季節活動旗標與目錄卡片一致、目錄沒收的地點全是季節活動的無名攤位、一組全是季節活動時只在開頭標一次；片號位數前後端一致、地點的「目錄有沒有」旗標兩個方向都對、任務／理符／軍需品／貨幣連結的參數都是目標頁真的吃的、**404 的片＝查不到、網路錯誤＝載入失敗不可混**、查不到時講出沒收錄哪些用途、節點視窗與 `?item=` 兩個入口都有；**收藏缺口**：收藏對應對得到圖鑑的格、成就幣 28 件／72 個、標一件少一件、缺件超過 6 件收起來、目錄沒收的店不截 30 筆也不叫人去目錄搜）|
| 視窗計算回歸（**改完 `window-calc.js` 或釣魚／限時採集／無人島動物的時間窗邏輯必跑**） | `node scripts/validate-window-calc.mjs`（41 項。差分測：把重構前兩頁的實作抄一份當參照，307 種魚＋36 組天氣案例＋225 個節點逐筆比對；**參照本身有「已開的窗起點被切在天氣週期開頭」的毛病**，11-24 修掉後第一個已開窗的起點改要求等於暴力解，其餘仍逐筆相同；**⑥ 無人島**：把頁面原始碼的 `specOf()`／`stateOf()` 切出來執行，對換掉前的演算法 43 隻 × 19 個時刻逐筆相同、已開窗的起點＝暴力解）|
| 鬧鐘回歸（**改完 `et-alarm.js` 或釣魚／限時採集／天氣／無人島任一頁的鬧鐘接線必跑**） | `node scripts/validate-et-alarm.mjs`（70 項：四頁和浮動小窗真的載了引擎且沒有人自己再寫一份、同一窗只響一次、**已開的窗連續 check 30 分鐘只響一次**、四頁都傳 `openTs`、primeOnly、提前量、舊 key 遷移、天氣訂閱；**⑥ 用真的 window-calc 算 `openTs` 走過午夜與天氣週期邊界只響一次**（11-24 修：起點會被切在 ET 0／8／16 點，鬧鐘重響）|
| 全站頁面體檢（**改完任何版面、共用 CSS／JS 或新增頁面必跑**） | `MSYS_NO_PATHCONV=1 node scripts/validate-pages.mjs`（真瀏覽器：每一頁 × 360／768／1280 三寬度，驗 console error／水平溢出／字貼到螢幕邊／重複 id／缺 alt／點擊目標／**打開時畫面會不會跳**，知識庫 §3.22）；全站要跑約 7 分鐘，**三種寬度同時跑**：`--width 360 --slot 1`、`--width 768 --slot 2`、`--width 1280 --slot 3` 各開一個（再加 `--part 1/2`、`2/2` 各給不同 slot 就是六段同時跑，約 2 分半）；`--page <關鍵字>` 只驗某頁、`--shot <目錄>` 存截圖 |
| 重建金碟獎品價目表（改完 items 或商店表後） | `node scripts/build-gold-saucer.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/gold-saucer.json`（金碟幣＋金碟聲譽，附收藏對應——走共用的 `scripts/lib/collection-owners.mjs`，與貨幣變現排行同一份；**各收藏庫重建後要重跑**）|
| 重建「物品 → 收藏格」對照（市場頁物品詳情的「這是收藏品・你有沒有」；**各收藏庫重建後要重跑**） | `node scripts/build-collection-items.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/collection-items.json`（2,429 件、gzip 12.5KB）；走共用 `collection-owners.mjs` 的 `all`（一件道具解鎖好幾格的表情存全部的格），只收台服已開放的格。回歸在 `validate-item-uses.mjs` ⑨（漏跑會紅）|
| 重建物品四語名稱查詢分片（換台服版本或四語快照後） | `node scripts/build-item-names.mjs`（dry-run 預設／`--apply`）→ `data/item-names/`（256 片＋`_index.json`）；**跑完必接 `node scripts/validate-item-names.mjs`**（驗前後端的正規化與雜湊一致）|
| 重建技能／狀態四語查詢分片（換台服版本後） | `node scripts/build-action-names.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/action-names/`（256 片）；**與 `build-item-names.mjs` 共用 `shardOf`，SHARDS 要一起改**；跑完必接 `validate-item-names.mjs` |
| 重建副本／地名／怪物／任務的查詢分片（換台服版本後） | `node scripts/build-term-names.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/term-names/`（256 片，65,740 鍵）；**與 `build-item-names.mjs` 共用 `shardOf`**。一個英文名對到多個台服名時**值存陣列、全部列出**（怪物 200、地名 209 個鍵），不挑一個。跑完接 `node scripts/validate-term-names.mjs`（17 項）|
| 重建 NPC 金幣直購價（改完 items 或商店表後） | `node scripts/build-vendor-prices.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/vendor-prices.json`（4,641 種，市場頁用它對材料成本封頂）|
| 重建 NPC 商店目錄（改完 items／npcs／商店表後） | `node scripts/build-npc-shops.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/npc-shops/`（97 張圖＋`_index.json`，依 mapId 分片）；**刻意不進 `minify-data.mjs`**。2026-11-24 起也收**客戶端沒有店名的店**（不寫 `n`，改帶 `p`／`pn`，前端標「無店名・付 ○○」；同一位 NPC 名下代價相同的合併），但**活動圖層上的 NPC（Teamcraft npcs.json 的 `festival`）的無名店不收**——要讀 `out_data/cache/tc-npcs.json`（17MB、不進 git，第一次不帶 `--offline` 跑會自己抓）。有店名的活動 NPC 照收但帶 `ev: 1`（官方頭銜含「季節」等三條，前端標「季節活動期間限定」、排在常駐 NPC 後面；**規則在 `scripts/lib/seasonal-npcs.mjs`，與 `build-item-uses.mjs` 共用，不要各寫一份**）。**重建後要接 `build-currency-shop.mjs --apply` → `build-item-uses.mjs --apply` → `patch-collection-shop-links.mjs --apply`**（三支都吃目錄決定給不給連結）**→ `build-site-index.mjs --apply`**（命令面板的「商店 NPC」吃目錄）。12-13 起每張圖另寫 `own`（itemId → [收藏頁路徑, 鍵]）／`sk`／`lb`（收藏標示，走 `collection-owners.mjs`），**各收藏庫重建後也要重跑這支**|
| ↑ 那一頁的回歸（**改完 `tools/npc-shops/`、上面那支或 `data/npc-shops/` 必跑**） | `node scripts/validate-npc-shops.mjs`（jsdom，48 項：季節活動標籤——星芒祭執行委員有標、渴望灣宇宙探索的不標、排在常駐後面；無名店的 `p` 真的是那間店收的、照筆數排；同一位 NPC 沒有兩間代價相同的無名店；沒有無名店收往年活動貨幣；本機有 `tc-npcs.json` 快取時逐筆驗活動 NPC，CI 略過；**收藏標示**：`own` 的鍵對得到收藏頁真的有、台服已開放的格、`sk` 與共用表一致、標一件少一件、篩選開著時只列收藏品）|
| 地圖待辦回歸（**改完 `tools/zone/`、`collection-owned.js` 的 `mark()`，或它吃的六份資料必跑**） | `node scripts/validate-zone.mjs`（jsdom，57 項：**把這頁產生的鍵餵給真的追蹤頁**，看它認不認得——鍵的型別錯了比原始碼是比不出來的；打勾只動一格、存檔壞掉不覆蓋、別的分頁勾了要跟上、`?m=` 深連結）。這頁沒有自己的資料檔，`tools/zone/zone-data.js` 的 `buildZones()` 也給 `build-site-index.mjs` 用 |
| 重建狩獵目標（換台服版本後；**重建怪物庫後也要重跑**） | `node scripts/build-hunts.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/hunts.json`（47 張圖的精英與出現點、316 張通緝令）；跑完接 `sync-meta.mjs --apply` 與 `build-site-index.mjs --apply`。精英的階級與地圖只有一份：`scripts/lib/hunt-marks.mjs`（`build-monsters.mjs` 也用它；**階級不可從通緝令推**，知識庫 §4.112）。出現點來自 HuntHelper（MIT），`tools/hunts/LICENSE-HuntHelper.txt` 不可刪 |
| ↑ 那一頁的回歸（**改完 `tools/hunts/`、上面兩支或 `data/hunts.json` 必跑**） | `node scripts/validate-hunts.mjs`（jsdom，52 項：階級與 `monsters.json` 逐隻相同、出現點對玩家回報座標、每週通緝令＝全部 B 級、同種通緝令只留一張、存檔壞掉、授權檔還在）|
| 重建怪物庫（座標、掉落、狩獵階級） | `node scripts/build-monsters.mjs` → **必接** `patch-backfill-proxy.mjs --apply`（會順手動到別的檔，只留 `monsters.json` 的變動）、`build-hunting-log.mjs --apply`、`build-relic-note.mjs --apply`、`build-hunts.mjs --apply`、`build-market-sources.mjs`、`build-bestiary.mjs --apply` → `minify-data`／`sync-meta`。假座標、玩家召喚物、上游沒有的三張圖它自己會處理（`lib/mob-positions.mjs`，知識庫 §4.157）；只想修座標不重抓整份就跑 `patch-monster-positions.mjs --apply`。**上游的鍵是 BNpcName 的 id，不是 baseid**（知識庫 §4.110）；三隻哨兵的地圖不對就中止。替一隻怪挑代表座標走 `scripts/lib/mob-spot.mjs` |
| 幻卡來源語意修正（**跑完 `build-triple-triad-all.mjs` 必接**） | `node scripts/patch-triple-triad-sources.mjs`（dry-run 預設／`--apply`／`--offline`） |
| 探索筆記補座標（已補完 338/340，留著備查） | `node scripts/patch-exploration-coords.mjs`（dry-run 預設／`--apply`／`--offline`） |
| `_meta.json` 與資料檔同步（validate 報不同步時跑） | `node scripts/sync-meta.mjs`（`--apply`） |
| 副本庫補收漏掉的副本 | `node scripts/patch-dungeon-add-missing.mjs`（`--apply`／`--offline`） |
| 幻卡英文散文來源結構化 | `node scripts/patch-triple-triad-prose-sources.mjs`（`--apply`） |
| 連結檢查 | `node scripts/validate-links.mjs` |
| **站上資料有沒有過期**（升版後、改過任何建置腳本或上游資料後必跑） | `node scripts/check-rebuild.mjs`（約 40 秒，不碰 repo、不連網）：在暫存區把 62 支建置腳本全部離線重跑，逐檔和 `data/` 比；有差異就 exit 1 並列出是哪支、差在哪。漏跑某一支不會報錯、畫面只是安靜地少東西，靠這支抓（知識庫 §4.132） |
| 操作巡查（**改完版面、共用元件或新增頁面後跑**） | `MSYS_NO_PATHCONV=1 node scripts/check-interactions.mjs`（約 1 分鐘；`--page`／`--width 1280`／`--tabs`／`--per`；兩種寬度同時跑時各給一個 `--slot`）：每一頁把看得到的鈕、選單、搜尋框都動一遍，量溢出與程式錯誤。`validate-pages` 只看剛打開的畫面，操作之後才壞的看不到 |
| 重建頁跟頁之間的連結（**地圖待辦／小地名／狩獵／FATE／商店目錄／天氣／怪物查詢、武器與房屋照片、同外觀／裝備／NPC 服裝／傢俱／箱子／料理／神典石／採集點加成／配裝計算／**幻化圖鑑的配裝**、藍色任務／支線故事／職業任務／系統解鎖的資料重建後都要重跑**） | `node scripts/build-cross-links.mjs`（dry-run 預設／`--apply`，不連網）→ `data/links-map.json`／`links-item.json`／`links-quest.json`；前端走 `assets/js/cross-links.js`（知識庫 §4.137） |
| ↑ 那一層的回歸（**改完上面那支、`cross-links.js` 或任何一頁的網址參數必跑**） | `node scripts/validate-cross-links.mjs`（jsdom，23 項；漏跑重建會紅；43 個職業的每一條連結都驗目的頁認不認得）|
| 職業等級與數值跨頁帶入的回歸（**改完 `assets/js/my-jobs.js`，或製作模擬器／職業任務／採集點加成／料理／配裝計算的存檔格式、練級裝備／理符／FATE／隨機任務／裝備查詢／技能辭典讀等級的地方必跑**） | `node scripts/validate-my-jobs.mjs`（jsdom，74 項，約 8 秒：拿上一頁留下的存檔開下一頁；在別頁試別的等級不改到記錄、網址優先、沒填過的人和以前一樣、預設值不算填過） |
| 每日小工具四頁的回歸（**改完天書奇談／仙人微彩／幻巧拼圖／藏寶圖任一頁，或 `treasure-maps.json` 必跑**） | `node scripts/validate-dailies.mjs`（jsdom，26 項）|
| 挖寶排路線回歸（**改完 `tools/treasure-route/`（算法在 `route.js`，新月島找寶也用），或重建 `treasure-maps`／`places`／`maps`／`treasure-fragments` 必跑**） | `node scripts/validate-treasure-route.mjs`（jsdom，33 項：路線長度＝把所有順序走一遍的最短、每種寶圖的每張地圖都說得出從哪個傳送點去；知識庫 §4.148） |
| 重建藏寶圖（換台服版本後） | `node scripts/build-treasure-maps.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/treasure-maps.json`（22 種、821 個地點，全部取自台服客戶端）；**`locations` 的順序不能改**，碎圖用「第幾個」對 |
| 重建收藏品清單（換台服版本後；**漏跑會讓釣魚頁、名稱、市場頁少一批收藏品**） | `node scripts/build-collectable-items.mjs` → `data/collectable-items.json`（1,482 件） |
| 收藏頁寫死的兌換價對齊台服（重建收藏資料或換台服版本後） | `node scripts/patch-collection-prices.mjs`（dry-run 預設／`--apply`／`--offline`，冪等）：只改確定的，代價有好幾種的列出來不猜 |
| 地圖底圖對齊台服客戶端（補新地圖後） | `node scripts/patch-maps-client-base.mjs`（dry-run 預設／`--apply`／`--offline`，冪等）→ 接 `download-maps.mjs --id …`，再重建 quests、system-unlocks，最後跑 `check-rebuild.mjs` 看還有誰要跟（知識庫 §4.138） |
| 重建魚的圖示與用途（改完 items／recipes／collectable-items 後） | `node scripts/build-fish-uses.mjs`（dry-run 預設／`--apply`；產 `data/fish-uses.json`，釣魚頁的圖示、收藏品旗標與料理用途） |
| 釣魚資料缺角一次性補正（已跑完，留著備查） | `node scripts/patch-fishing-upstream-gaps.mjs`（dry-run 預設／`--apply`／`--offline`，冪等；魚叉釣場＋官方地名＋5 個上游欄位＋傳承錄書。`build-fishing.mjs` 已同步修好，重建不需再跑） |
| 壓縮前端會載入的 data/*.json（改完資料後） | `node scripts/minify-data.mjs`（dry-run 預設／`--apply` 寫入；`_meta.json` 刻意保留可讀） |
| 刷新台服物品繁中名快照（**升台服版本的第一步**） | `node scripts/build-tw-items-msgpack.mjs`（dry-run 預設／`--apply`／`--offline`；**預設 `--source=client`＝台服客戶端解包 `Item.Name`**，Teamcraft 只當後備；報表分新增／改名／只差中點／只差空白，上游欄位錯位的列改取 `Singular` 並印出；跑完必接 `build-items.mjs`；**客戶端解包比 Teamcraft 晚出時用 `--source=teamcraft`**——先跑 `check-tw-version.mjs` 看兩邊各在哪一版，流程見知識庫 §4.5） |
| 台服版本清單＋閘門重標（升版第 3 步） | 先在 `scripts/lib/tw-releases.mjs` 登記 `{version, client:{version,sha}, prev:{version,sha}, file}` → `node scripts/patch-tw-release.mjs --build`（兩版客戶端差集 → `scripts/lib/tw-release-<版>.json`）→ `--apply`（patch 是 null 或晚於台服版的條目重標回台服版：物品、配方、魚、釣場、坐騎、寵物、表情、鳥鞍、樂譜、時尚配飾、園藝、髮型、成就）|
| 閘門預演（**升 gamePatch 之前必跑**） | `node scripts/check-gate-release.mjs --to <版>`（唯讀；列出這次會放出的條目與名稱狀態，**任何一筆沒有台服名就 exit 1**；`--from` 可指定起點）|
| 改名之後掃舊名（升版後必跑） | `node scripts/check-stale-names.mjs --ref <升版前的 commit>`（唯讀；拿兩版 `items.json` 做舊名→新名表，逐檔逐欄位列出還帶著舊名的地方；Teamcraft 命名空間與 `*-tc.json` 社群快照列為預期內；有要處理的 exit 1）|
| 收藏名稱跟上台服客戶端 | `node scripts/patch-collection-names-client.mjs`（dry-run 預設／`--apply`／`--offline`）：違反鐵則的（英文名寵物、簡轉繁坐騎、OpenCC 表情）、只差中點的、**官方改譯的**（站上名＝上一版客戶端名，用 `loadTcSheet(…,{sha})` 判斷）跟客戶端；**社群名與官方用字不同的也換成客戶端名、社群名收進 `aliases`**（站主 10-10 決定；寵物、坐騎、青魔法），上一版的官方名也進 `aliases`（收藏頁搜尋與命令面板都吃）。**重建坐騎／寵物／表情／鳥鞍／青魔法後要重跑** |
| 寵物補解鎖道具 id（升版或重建寵物後；`validate-data` 報「寵物沒有道具 id」時跑） | `node scripts/patch-minion-item-ids.mjs`（dry-run 預設／`--apply`／`--offline`／`--refresh` 重抓對照）：對照走道具 `ItemAction` 的 `Data[0]`（`scripts/lib/minion-items.mjs`，`build-minions.mjs` 也用它），只補 null 的、已有的只核對（對不上就中止）。2026-12-01 補上釣魚釣上來的 6 隻；遊戲裡真的沒有道具的登記在同檔的 `NO_ITEM` |
| 台服改譯同步到沒走共用名表的舊欄位（升版後跑，客戶端解包落後時才有事做） | `node scripts/patch-tw-renames.mjs`（dry-run 預設／`--apply`／`--offline`）：對照表由 `clientNameMap()` 推導（每筆有 id），只做整串或空白／頓號分隔的整段替換；舊名仍是**任何類別**（含物品）現役名的不換（怪物「水道蜥蜴」改名、同名寵物道具沒改）；不碰 `aliases`、英日文欄位、`*-tc.json` |
| 名稱改成台服官方（10-11 那一輪的補丁；冪等，重建對應資料後重跑） | `patch-job-names.mjs`（職業）、`patch-expansion-names.mjs`（資料片）、`patch-map-weather-names.mjs`（天氣，**依 Weather row id**、先驗槽位）、`patch-dot-names.mjs`（名稱內部的「·」→「・」）、`patch-npc-names-client.mjs` → `patch-npc-renames.mjs` → `patch-collection-shop-links.mjs --apply`（NPC；**不做子字串替換**）、`patch-monster-names.mjs`（怪物）、`patch-squadron-client.mjs`（小隊）——全部 dry-run 預設／`--apply` |
| 術語單一來源（職業／資料片／天氣／種族） | `node scripts/build-official-terms.mjs`（`--apply`／`--offline`）→ `data/official-terms.json`＋`assets/js/official-terms.js`；回歸 `node scripts/validate-official-terms.mjs`（26 項：手寫副本與 JSON 一致、資料欄位只用官方名、14 頁搜尋摺疊）|
| 站上 vs 台服客戶端報表（升版後跑一次） | `node scripts/report-vs-client.mjs`（唯讀、只讀快取、**永不 exit 1、不進 CI**；六節：版本、物品名、收藏名、收藏缺列、Teamcraft 快照落後量、name-join）|
| 臉部配件（時尚配飾頁的一個類別） | `node scripts/build-facewear.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/facewear.json`（28 款，台服客戶端 GlassesStyle）；頁面 keyOf 是 `glasses:<款式 id>`；回歸在 `validate-tracker-pages.mjs` |
| 部隊工房建造材料（`/tools/fc-workshop/` 全部 162 件＋潛水艇頁「🔨 建造材料」） | `node scripts/build-fc-workshop.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/fc-workshop.json`（162 件；外牆 57 件另帶客戶端部位名 `parts`，任何一個部位查不到台服名就中止）；**與 Teamcraft 的部隊製作配方交叉核對，對不上就中止**；重建後要接 `build-item-uses.mjs --apply`（用途層吃這份）|
| ↑ 那一頁的回歸（**改完 `tools/fc-workshop/`、上面那支或 `fc-workshop.json` 必跑**；潛水艇頁那塊仍在 `validate-submarine.mjs`） | `node scripts/validate-fc-workshop.mjs`（jsdom，28 項：空的階段不顯示也不算進階段數、外牆部位標題照資料、類型選單由資料長出、用素材名搜時「用到 ×N」＝合計、每件都有市場頁的部隊製作配方、`?id=`／`?type=`、nav.js 與首頁都登記）|
| 本來就是物品名的欄位跟著改譯 | `node scripts/patch-names-follow-items.mjs`（dry-run 預設／`--apply`）：魚名、餌（**含「／」的段落跳過**，§4.9）、傳承錄書、園藝產物與配種種子、髮型名；樂譜名用字不同的也跟（社群舊名進 `aliases`，10-11 起）；收藏頁整串是物品名的 `sources[].detail` 只認「只差中點」。冪等，**重建魚／園藝／收藏後要重跑** |
| 樂譜／髮型補漏（**這兩份沒有建置腳本**，升版必跑） | `node scripts/patch-orchestrion-add-missing.mjs`、`node scripts/patch-hairstyles-add-missing.mjs`（dry-run 預設／`--apply`；新條目只 append；`patch ≤ gamePatch` 才補；取得方式走客戶端商店／任務反查。樂譜那支另會**回填這一版新曲**缺的遊戲內分類、官方說明與流水號——客戶端解包落後時補進來的曲子，解包追上後重跑就補齊；**樂譜補完必接下一列**）|
| 樂譜的英文名與取得方式對齊道具（2026-11-23；冪等，**改過 `orchestrion.json` 或補過新曲後跑**） | `node scripts/patch-orchestrion-official.mjs`（dry-run 預設／`--apply`／`--offline`）：`nameEn` ← 道具英文名；「只有類型、沒有細節」的取得方式 ← 官方說明（客戶端 `Orchestrion.Description`）推出的類型＋原文；細節含「？？」（防雷遮名）的拿掉。帶細節的來源不動。跑完接 `patch-collection-duty-links.mjs --apply`、`patch-collection-shop-links.mjs --apply`（換掉的來源上的連結由它們依道具重接）。回歸 `node scripts/validate-orchestrion.mjs`（**每一首的道具都是「管弦樂琴樂譜：」**——「陳舊的樂譜：」是素材不是曲子，11-30 拿掉 4 件，知識庫 §4.11；英文名＝道具英文名、只有類型的只准是例外清單、官方說明句式的類型一致、不印「？？」；本機有客戶端快取時再逐首核對官方說明都已用上，CI 略過）|
| 台服新條目的取得方式（收藏頁） | `node scripts/patch-collection-client-shops.mjs`（dry-run 預設／`--apply`）：只動台服版本清單裡的道具、只補細節是空的來源；商店結構走 Teamcraft 全球 `shops.json`、NPC 名與位置走 `scripts/lib/client-shop-sources.mjs`。**地點的 mapId 不在 `maps.json` 的記 null**（新地圖還沒收進 maps.json 時；新月島南部 967、渴望灣 1003 已於 10-10 補進，之後地名能唯一對到的會補回 mapId），地名與座標照留 |
| 補新開放條目的繁中名（魚／園藝／鳥鞍／隨從） | `node scripts/patch-tw-names.mjs`（dry-run 預設／`--apply`，來源＝items.json，只補不覆蓋） |
| 重建搜尋用的簡體對照表（換台服版本後；只用來比對，不用來顯示） | `node scripts/build-zh-fold.mjs`（dry-run 預設／`--apply`）→ `assets/js/zh-fold.js`；跑完接 `bump-sw-version.mjs`（知識庫 §4.160） |
| 重建物品精簡表（改完 items.json **兩支都要跑**） | `node scripts/build-items-lite.mjs`（採集兩頁用；同時產 `items-craft.json` 給製作模擬器，所以**重建配方後也要跑**）＋`node scripts/build-items-market.mjs`（市場頁用；同時產 `data/item-brief/` 48 片，物品小卡用；`--offline`；「能不能上市場板」取自台服客戶端 `ItemSearchCategory`；小卡查不到取得管道的道具改印遊戲內說明，所以**無人島資料、`build-item-sources.mjs` 重建後也要重跑**） |
| 重建市場頁的「取得管道」索引（改完 recipes／gathering／obtainable-methods／**monsters**） | `node scripts/build-market-sources.mjs` → 必接 `minify-data.mjs --apply`（怪物掉落的名字、等級、座標從 `monsters.json` 反查，知識庫 §4.113） |
| 自採路線回歸（**改完 `tools/market/route.js`、`market.js` 的製作清單段、限時採集頁的追蹤，或重建 gathering／fishing-spots／vendor-prices／market-sources／recipes 必跑**） | `node scripts/validate-craft-route.mjs`（jsdom，35 項：批次進位與「已有」只扣一次、每種材料剛好列一次、地圖數＝暴力解、填「已有」不改變地圖與順序、怪物座標對得回怪物庫、追蹤寫的是數字且存檔壞掉不覆蓋、`?view=route` 不改平常的檢視）|
| 更新 SW 快取版本（改完 assets/ 的 css/js 必跑） | `node scripts/bump-sw-version.mjs`（`--check` 只驗證） |
| 重建 PWA 圖示（改了 `assets/icons/icon.svg` 才要跑） | `node scripts/build-pwa-icons.mjs`（dry-run 預設／`--apply`）→ 192／512／180／maskable-512 四張 PNG |
| PWA 可安裝性回歸（**改完 `manifest.json`、`assets/icons/` 或 `theme.js` 的注入區必跑**） | `node scripts/validate-pwa.mjs`（jsdom，36 項：圖示規格、shortcuts 指得到頁、三種深度的頁面都注入得到 link、安裝鈕行為）|
| 「資料已更新 ↻」回歸（**改完 `sw.js` 的快取策略、`theme.js` 的 SW 區或 `toast.js` 必跑**） | `node scripts/validate-sw-update.mjs`（36 項：**把 `sw.js` 整支跑起來**餵假的快取與網路——重新部署但內容沒變不通報、資料真的更新直接拿到新的、慢網路先用快取並只通報那一頁、離線立刻用快取；`Toast.action()` 的去重與不自動消失）|
| 「現在能做什麼」回歸（**改完 `tools/now/` 或它吃的四份資料必跑**） | `node scripts/validate-now.mjs`（71 項，12-26 起會把頁面的 `load()` 真的跑起來，用各頁真正的存檔格式餵它；重點在兩個單位：探索筆記 `timeEnd` 含該小時、節點 `duration` 是 ET 分鐘；另釘住「沒標就不載魚與採集表、探索筆記一律載」；**重置倒數**（`tools/now/reset-clock.js`）：400 個時刻都落在台北每日 23:00／週二 16:00、內建建議＝官網的 2 項＋站主 11-24 確認的 4 項（週期與出處逐項釘住，理符／軍需品／仙彩不准混進來）、同一張卡已有同名的不再建議、跨過重置才清勾、每秒 tick 不吃焦點、存不進去要講；**無人島動物**：沒追蹤就不載 `island-animals.json`、常駐的不列、spec 與無人島頁的 `specOf()` 相同、連回去的 `?an=` 那頁真的讀）|
| 浮動小窗回歸（**改完 `tools/overlay/`、`assets/js/pop-window.js`、`my-targets.js`、`et-bar.js` 或 `tools/now/reset-clock.js` 必跑**） | `node scripts/validate-overlay.mjs`（jsdom，50 項：計時器掛在小窗自己的 window、主分頁退到背景照走、使用者拉過的大小才記、沒有這個功能的瀏覽器改開一般小視窗；知識庫 §4.141） |
| 上線行程表回歸（**改完 `tools/session-plan/`（算法在 `plan.js`）、`assets/js/ics.js`、`assets/js/my-targets.js`、`window-calc.js`，或重建 `fishes`／`fishing-spots` 必跑**） | `node scripts/validate-session-plan.mjs`（jsdom，65 項，約 2 秒：哪幾天遇得到＝每 10 秒看一次天氣的笨方法、說排不下的真的沒空檔、行事曆的時間＝畫面上寫的、跨過午夜；知識庫 §4.155） |
| 重建魔晶石與禁忌鑲嵌資料（改版時才跑） | `node scripts/build-materia.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/materia.json`（31 種屬性／229 件／12 階成功率）|
| 禁忌鑲嵌試算回歸（**改完 `tools/melding/` 或 `data/materia.json` 必跑**） | `node scripts/validate-melding.mjs`（35 項：成功率不可寫死、期望值與 90% 累積機率的算式、孔位選單要反映資料）|
| Universalis 客戶端回歸（**改完 `assets/js/universalis.js` 的請求／快取段必跑**） | `node scripts/validate-universalis.mjs`（9 項：在途請求合併、4xx 不重試、5xx 重試、逾時 signal、配額滿時清最舊快取、`homeWorld()`、兩個賣出頁扣稅）|
| 收益排行接製作數值的回歸（**改完 `market.js` 的 `gateOf`／`applyMyStats` 必跑**） | `node scripts/validate-profit-stats.mjs`（18 項：沒存數值的人要完全不受影響、門檻欄位靠 `columns` 對位）|
| 重建製作理符（改版時才跑） | `node scripts/build-craft-leves.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/craft-leves.json`（1,120 張，另帶每級所需經驗與 22 位發放人）；跑完必接 `build-item-uses.mjs --apply`（市場頁的「製作理符」用途吃這份）|
| 重建料理與藥品（換台服版本後；**items／recipes／vendor-prices／npc-shops 重建後也要重跑**） | `node scripts/build-foods.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/foods.json`（591 件，台服客戶端 `ItemFood`）；持續時間與經驗加成逐件對官方說明，對不上就中止；順便報與 Teamcraft 的數值差異。**藥品沒有經驗加成**（`ItemFood` 每列都填 3 是假的，知識庫 §4.115）|
| ↑ 那一頁的回歸（**改完 `tools/food/`、上面那支或 `foods.json` 必跑**） | `node scripts/validate-food.mjs`（jsdom，40 項：算式去小數／封頂／固定值不可被上限 0 吃掉、「多少才加滿」＝暴力解、抄來的欄位與上游一致、與製作模擬器那份逐值相同、最便宜的指得對、查價失敗要講出來）|
| 重建同外觀查詢（換台服版本後；**`items.json` 重建後也要重跑**） | `node scripts/build-look-alikes.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/look-alikes.json`（27,524 件，欄式存放）；依客戶端模型編號分組，四組已知同外觀的件數對不上就中止（知識庫 §4.116） |
| ↑ 那一頁的回歸（**改完 `tools/look-alikes/`、上面那支或該資料必跑**） | `node scripts/validate-look-alikes.mjs`（jsdom，28 項）|
| 穿搭卡回歸（**改完 `tools/outfit-card/`、`assets/js/canvas-kit.js`、`look-data.js`、幻化圖鑑的 `syncCardBtn()` 或精選配裝的染色，或重建 `look-alikes`／`dyes`／`facewear`／`ornaments` 必跑**） | `node scripts/validate-outfit-card.mjs`（jsdom，45 項：圖鑑的染色名全是官方名、圖上寫的＝選的、14 個部位選滿也放得下、截圖不上傳也不存、幻化圖鑑帶過來的染色相同）|
| 重建武器照片（**`look-alikes` 重建後要重跑**，換台服版本後一定有新武器） | `node scripts/build-weapon-photos.mjs`（dry-run 預設／`--apply` 下載缺的照片並寫入／`--offline`／`--refresh` 重抓圖集頁，**換台服版本後要加**）→ `data/weapon-photos.json`＋`assets/weapons/<物品 id>.avif`；來源與授權見知識庫 §4.156；跑完接 `sync-meta.mjs --apply`、`build-cross-links.mjs --apply` |
| ↑ 那一頁的回歸（**改完 `tools/weapon-gallery/`、`look-data.js`、上面那支、該資料或 `assets/weapons/` 必跑**） | `node scripts/validate-weapon-gallery.mjs`（jsdom，37 項：每一張都真的有檔、造型不同的不會共用同一張、左右翻與上一頁） |
| 重建房屋照片（**`furniture` 重建後要重跑**） | `node scripts/build-house-photos.mjs`（dry-run 預設／`--apply` 下載缺的照片並寫入／`--offline`／`--refresh` 重抓圖集頁，**換台服版本後要加**）→ `data/house-photos.json`＋`assets/housing/<物品 id>.avif`（知識庫 §4.158）；跑完接 `sync-meta.mjs --apply`、`build-cross-links.mjs --apply` |
| ↑ 那一頁的回歸（**改完 `tools/house-gallery/`、`assets/js/photo-viewer.js`、`assets/css/photo-wall.css`、上面那支、該資料或 `assets/housing/` 必跑**；動到兩支共用檔時武器圖鑑的也要跑） | `node scripts/validate-house-gallery.mjs`（jsdom，31 項：每一張都真的有檔、兩件不同的東西不會用到同一張） |
| 截圖時間與天氣的回歸（**改完 `tools/photo-time/`（算法在 `when.js`）、`window-calc.js`、`eorzea-weather.js` 或 `ics.js` 必跑**） | `node scripts/validate-photo-time.mjs`（jsdom，21 項：檔名日月年／年月日都讀對、下次什麼時候＝每 10 秒看一次的笨方法；知識庫 §4.159） |
| 重建怪物查詢（**`monsters`／`hunting-log`／`relic-note`／`hunts`／`blue-magic`／`places`／`items` 重建後要重跑**） | `node scripts/build-bestiary.mjs`（dry-run 預設／`--apply`，不連網）→ `data/bestiary/`（`_index.json`＋每張圖一檔）；**刻意不進 `minify-data.mjs`** |
| ↑ 那一頁的回歸（**改完 `tools/bestiary/`、上面那支、`lib/mob-positions.mjs` 或重建怪物庫必跑**） | `node scripts/validate-bestiary.mjs`（jsdom，42 項：假座標不可以回來、座標落在官方討伐筆記寫的地點附近、同名不同怪的標籤跟著地圖走；知識庫 §4.157） |
| 重建隨機任務查詢（換台服版本後；**`dungeons.json`／`msq.json` 重建後也要重跑**） | `node scripts/build-roulettes.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/roulettes.json`（10 種、280 個副本）；「副本是哪個任務開的」走 `scripts/lib/duty-unlock.mjs`（知識庫 §4.117） |
| ↑ 那一頁的回歸（**改完 `tools/roulettes/`、上面那支、`duty-unlock.mjs` 或該資料必跑**） | `node scripts/validate-roulettes.mjs`（jsdom，27 項：解鎖任務挑得對、主線進度推出來的不寫進存檔、存檔壞掉不覆蓋）|
| 重建一個人能打的副本（換台服版本後；**`dungeons`／`msq`／`quests` 重建後也要重跑**） | `node scripts/build-solo-duties.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/solo-duties.json`（160 個）；副本圖鑑也讀這份（能和 NPC 打的標示、解鎖任務）。`DawnContent` 有 4 列是還不能打的（知識庫 §4.143） |
| ↑ 那一頁的回歸（**改完 `tools/solo-duties/`、上面那支或該資料必跑**） | `node scripts/validate-solo-duties.mjs`（jsdom，40 項：官網手冊的支援名單當獨立對照、照主線位置算還有幾個要找真人）|
| 重建文字指令辭典（換台服版本後） | `node scripts/build-text-commands.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/text-commands.json`（505 個指令、58 組代名詞）；**分類是人工的（`CATS`），新指令沒分類會中止**（知識庫 §4.118） |
| ↑ 那一頁的回歸（**改完 `tools/text-commands/`、上面那支或該資料必跑**） | `node scripts/validate-text-commands.mjs`（jsdom，26 項：說明逐字核對客戶端原文，沒有快取時略過）|
| 重建製作筆記追蹤（換台服版本後；**`items-market`／`craft-recipes`／`achievements` 重建後也要重跑**） | `node scripts/build-crafting-log.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/crafting-log/`（`_index.json`＋八個職業檔，12,074 個配方）；直接讀客戶端 `Recipe`，不吃 `recipes.json`；**刻意不進 `minify-data.mjs`**（知識庫 §4.119） |
| ↑ 那一頁的回歸（**改完 `tools/crafting-log/`、上面那支或該目錄資料必跑**） | `node scripts/validate-crafting-log.mjs`（jsdom，26 項）|
| 重建 FATE 查詢（換台服版本後；**`items-market`／`relic-note`／`obtainable-methods`／寵物・鳥鞍・樂譜・幻卡重建後也要重跑**） | `node scripts/build-fates.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/fates.json`（1,117 個、54 張圖）；座標取自 Teamcraft，每一列的 `Location` 與等級要和客戶端相同，差一筆就中止（知識庫 §4.120） |
| ↑ 那一頁的回歸（**改完 `tools/fates/`、上面那支或 `fates.json` 必跑**） | `node scripts/validate-fates.mjs`（jsdom，36 項：110 個 FATE 對獨立來源比種類・等級・位置、季節活動不可混進來、元素等級不拿職業等級比）|
| 重建藍色任務清單（換台服版本後；**`build-quests`／`build-msq`／`build-system-unlocks`／`dungeons`／`aether-currents`／`beast-tribes` 重建後也要重跑**） | `node scripts/build-blue-quests.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/blue-quests.json`（1,015 個）；人工備註 `NOTES` 的任務名對不到會中止（知識庫 §4.122） |
| 重建支線故事清單（換台服版本後；**quests／blue-quests／msq／beast-tribes／dungeons 與各收藏庫重建後也要重跑**） | `node scripts/build-side-stories.mjs`（dry-run 預設／`--apply`／`--offline`／`--list` 印出每一條）→ `data/side-stories.json`（147 條、1,077 集）；介紹人工寫在 `scripts/lib/side-story-intros.mjs`，鍵＝第一集的任務 id，對不到故事會中止、新故事沒介紹會列出來（知識庫 §4.162）；跑完接 `build-cross-links.mjs --apply` |
| ↑ 那一頁的回歸（**改完 `tools/side-stories/`、上面那支、介紹、該資料，或藍色任務頁的存檔格式必跑**） | `node scripts/validate-side-stories.mjs`（jsdom，46 項：前置一個都沒漏、主線條件和藍色任務清單算的一樣、勾一集只存那一集） |
| ↑ 藍色任務頁的回歸（**改完 `tools/blue-quests/`、`build-blue-quests.mjs` 或該資料必跑**） | `node scripts/validate-blue-quests.mjs`（jsdom，33 項：推算出來的不寫進存檔、存檔壞掉不覆蓋）|
| 重建採集點加成（換台服版本後；**`gathering.json`／`items.json` 重建後也要重跑**） | `node scripts/build-gathering-bonus.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/gathering-bonus.json`（592 個採集點）；`GatheringPoint` 的欄名錯位（知識庫 §4.121） |
| ↑ 那一頁的回歸（**改完 `tools/gathering-bonus/`、上面那支或該資料必跑**） | `node scripts/validate-gathering-bonus.mjs`（jsdom，20 項：加成接在對的採集點上＝對獨立來源的值）|
| 重建製作採集配裝（換台服版本後；**`items`／`materia`／`foods`／`recipes` 重建後也要重跑**） | `node scripts/build-gear-calc.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/gear-calc.json`（3,043 件）；自帶數值超過上限的多於一件就中止（知識庫 §4.123） |
| ↑ 那一頁的回歸（**改完 `tools/gear-calc/`（算式在 `engine.js`）、上面那支、該資料，或製作模擬器／採集點加成的存檔格式必跑**） | `node scripts/validate-gear-calc.mjs`（jsdom，52 項：公開的畢業配裝當核對、自動鑲到得了公開的高階組、存進製作模擬器只動那一個職業）|
| 重建箱子內容（**`build-obtainable`／`items`／各收藏庫重建後要重跑**） | `node scripts/build-containers.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/containers.json`（489 種）；**沒有機率，不可以算期望值**；新箱子分不出種類會中止，去補 `KINDS`（知識庫 §4.124） |
| ↑ 那一頁的回歸（**改完 `tools/containers/`、上面那支或該資料必跑**） | `node scripts/validate-containers.mjs`（jsdom，23 項）|
| 重建傢俱圖鑑（換台服版本後；**`items`／`build-item-sources`／`recipes` 重建後也要重跑**） | `node scripts/build-furniture.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/furniture.json`（2,320 件＋243 種魚）；水族箱等級逐條對官方說明，對不上就中止（知識庫 §4.125） |
| ↑ 那一頁的回歸（**改完 `tools/furniture/`、上面那支或該資料必跑**） | `node scripts/validate-furniture.mjs`（jsdom，27 項）|
| 重建陸行鳥染色（台服新增一般色或果實改名時） | `node scripts/build-chocobo-dye.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/chocobo-dye.json`；**每顆 ±5 不是遊戲資料**（知識庫 §4.126） |
| ↑ 那一頁的回歸（**改完 `tools/chocobo-dye/`、上面那支或該資料必跑**） | `node scripts/validate-chocobo-dye.mjs`（jsdom，18 項：84 色每一組都照步驟重走一遍）|
| 重建 NPC 服裝查詢（換台服版本後；**`look-alikes`／`items`／`npcs`／`maps` 重建後也要重跑**） | `node scripts/build-npc-outfits.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/npc-outfits.json`（7,199 個名字）；裝備欄名錯開一格（知識庫 §4.127） |
| ↑ 那一頁的回歸（**改完 `tools/npc-outfits/`、`tools/look-alikes/look-data.js`、上面那支或該資料必跑**） | `node scripts/validate-npc-outfits.mjs`（jsdom，23 項）|
| 重建小地名與傳送點（換台服版本後） | `node scripts/build-places.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/places.json`（181 張圖）；底圖與比例用客戶端 `Map` 自己的，不用 `maps.json` 的（知識庫 §4.129） |
| ↑ 那一頁的回歸（**改完 `tools/places/`、上面那支或該資料必跑**） | `node scripts/validate-places.mjs`（jsdom，27 項）|
| 重建戰鬥職業任務清單（換台服版本後；**`build-quests`／`build-msq` 重建後也要重跑**） | `node scripts/build-job-quests.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/job-quests.json`（518 個）；職能分組手寫在 `ROLE`（知識庫 §4.130） |
| ↑ 那一頁的回歸（**改完 `tools/job-quests/`、上面那支、該資料，或主線／藍色任務頁的存檔格式必跑**） | `node scripts/validate-job-quests.mjs`（jsdom，28 項）|
| 重建改版內容一覽（換台服版本後；**`items`／各收藏庫／`dungeons`／`fishes`／`achievements`／`recipes` 重建後也要重跑**） | `node scripts/build-patch-contents.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/patch-contents/`（一版一檔＋`_index.json`）；副本類型的說法讀副本圖鑑頁的 `TYPES`；**刻意不進 `minify-data.mjs`** |
| ↑ 那一頁的回歸（**改完 `tools/patch-contents/`、上面那支或該目錄資料必跑**） | `node scripts/validate-patch-contents.mjs`（jsdom，24 項：逐版件數＝各資料庫重算、存檔鍵與各頁原始碼相同）|
| 重建裝備數值（換台服版本後；**`look-alikes` 重建後也要重跑**） | `node scripts/build-gear-stats.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/gear-stats.json`（27,524 件，只存數值；名稱、職業共用 `look-alikes.json`）；HQ 只在 `ItemSpecialBonus`＝1 時算（知識庫 §4.131） |
| ↑ 那一頁的回歸（**改完 `tools/gear-finder/`、上面那支、`look-data.js`，或重建 `gear-calc`／`item-source-types` 後必跑**） | `node scripts/validate-gear-finder.mjs`（jsdom，35 項：製作採集裝 6,079 個數值和配裝計算那份相同）|
| 重建神典石兌換計畫（換台服版本後；**`items`／`look-alikes`／`npcs`／`maps`／`quests`／`roulettes`／`dungeons` 重建後也要重跑**） | `node scripts/build-tome-plan.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/tome-plan.json`（2,103 種）；商店直接讀客戶端 `SpecialShop`（要每件的解鎖任務，共用的 `shops.mjs` 不帶；兩邊的價錢由回歸互相核對，知識庫 §4.128） |
| ↑ 那一頁的回歸（**改完 `tools/tome-plan/`、上面那支、該資料或 `tools/now/reset-clock.js` 必跑**） | `node scripts/validate-tome-plan.mjs`（jsdom，33 項：店名寫的神典石＝解出來的、第幾週換得到＝對照組、過了重置就歸零、存檔壞掉不覆蓋）|
| 製作理符回歸（**改完 `tools/leves/` 或 `craft-leves.json` 必跑**） | `node scripts/validate-leves.mjs`（40 項；最重要的是「頁面不得宣稱 HQ 加成倍率」與「一張的經驗要乘上可交次數」，知識庫 §4.114）|
| 重建製作職練級路線（換台服版本後；**`recipes`／`items`／`craft-leves`／`npcs` 重建後也要重跑**） | `node scripts/build-crafter-leveling.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/crafter-leveling.json`（248 件）；收藏品經驗的公式、軍需品那張表的職業順序見知識庫 §4.161 |
| ↑ 那一頁的回歸（**改完 `tools/crafter-leveling/`（算法在 `plan.js`）、上面那支或該資料必跑**） | `node scripts/validate-crafter-leveling.mjs`（jsdom，44 項：收藏品的門檻與經驗＝wiki 抄下來的、照路線一件一件交剛好到目標） |
| 重建宇宙工具資料（換台服版本後；**`items` 重建後也要重跑**） | `node scripts/build-cosmic-tools.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/cosmic-tools.json`（973 個任務、11 職 × 14 階）；`WKS*` 表沒有欄名，欄位意思寫在檔頭、每條都有斷言（開新星球會中止，要重看 `MOON`）；跑完接 `sync-meta.mjs --apply`、`build-cross-links.mjs --apply`（知識庫 §4.164） |
| ↑ 那一頁的回歸（**改完 `tools/cosmic-tools/`（算法在 `plan.js`）、上面那支、該資料或 `my-jobs.js` 必跑**） | `node scripts/validate-cosmic-tools.mjs`（jsdom，49 項，約 9 秒：需要量和 wiki 的表逐格相同、最少幾個＝暴力解、照列出來的做每一階都升得上去） |
| 重建新月島資料（換台服版本後；**`npc-shops/`／`places`／`fates`／`items` 與各收藏庫重建後也要重跑**） | `node scripts/build-crescent.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/crescent.json`（找寶、計時板、還要打幾場三頁共用，優雷卡幸福兔也在這份）；寶箱、甕、兔子的位置來自 EurekaTrackerAutoPopper（MIT），`tools/crescent-treasure/LICENSE-EurekaTrackerAutoPopper.txt` 不可刪；跑完接 `sync-meta.mjs --apply`、`build-cross-links.mjs --apply`（知識庫 §4.163） |
| ↑ 那三頁的回歸（**改完 `tools/crescent-treasure/`、`tools/crescent-timer/`、`tools/crescent-plan/`、`assets/js/pop-window.js`、`tools/treasure-route/route.js`、上面那支或該資料必跑**） | `node scripts/validate-crescent.mjs`（jsdom，90 項：五種可能的距離界線都不可以把真的那一處刪掉、倒數到 0 的那一秒要響、收藏頁已經有的不再算） |
| 重建練級裝備路線（改完 items.json 後） | `node scripts/build-leveling-gear.mjs`（dry-run 預設／`--apply`）→ `data/leveling-gear/`（43 個職業檔＋`_index.json`）；**刻意不進 `minify-data.mjs`** |
| 練級裝備回歸（**改完 `tools/leveling-gear/` 或該目錄資料必跑**） | `node scripts/validate-leveling-gear.mjs`（28 項：槽位眾數比對、前緣單調性、取得管道真的有填上）|
| 重建潛水艇資料（改版時才跑） | `node scripts/build-submarine.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/submarine.json`（部件 40／航點 123／階級 145；`airship` 區塊：部件 28／航點 24／等級 50。航點名用「Sea of Clouds NN ↔ 雲海NN」驗 row id 對齊，對不上就中止）|
| 潛水艇回歸（**改完 `tools/submarine/` 或 `data/submarine.json` 必跑**） | `node scripts/validate-submarine.mjs`（61 項，含飛空艇分頁 17 項；最重要的是「部位名不可從 Slot 編號推」「不提供多點航程試算」「四艘存檔切艇前要先存、存 itemId 不存索引、網址參數優先」）|
| 重建技能辭典（換台服版本後） | `node scripts/build-action-codex.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/action-codex/`（技能 1,098／特性 668／狀態 4,193；**名字客戶端優先**，說明仍走 Teamcraft；早就移除的技能不收，知識庫 §4.160）|
| 技能辭典回歸（**改完 `tools/action-codex/`、該目錄資料或 `tools/macro-translator/` 必跑**） | `node scripts/validate-action-codex.mjs`（48 項：UI 標記洗乾淨、條件式收斂、PvP／PvE 分得開、連擊樹不畫半截也不混 PvP、解鎖時程沒選職業時不畫；巨集轉譯換出來的名字連到辭典且點過去搜得到；命令面板帶 `?q=` 進來時同名的排第一）|
| 重建快速鍵規劃（換台服版本後；**`craft-actions` 重建後也要重跑**） | `node scripts/build-hotbar.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/hotbar.json`（33 個職業、1,157 個技能）；升級關係的兩種來源見知識庫 §4.145 |
| ↑ 那一頁的回歸（**改完 `tools/hotbar/`、上面那支、該資料、`my-jobs.js` 或 `canvas-kit.js` 必跑**） | `node scripts/validate-hotbar.mjs`（jsdom，40 項：指令寫法拿台服官方說明對、等級調低就換回那個等級的技能、分享連結不動到自己的）|
| 貼清單匯入回歸（**改完 `market.js` 的 `parsePasteLines`／`importPasted` 必跑**） | `node scripts/validate-paste-import.mjs`（45 項，含名稱翻譯頁「全部帶去市場查價」的交接、上限 100 件與超過時講得出來；數量解析的 11 種貼法、查不到的要逐行列出、不解析外站連結這個決定）|
| 製作清單回歸（**改完 `market.js` 的 `buildPlan`／`renderCraft`／`quote`／`costOf`／`copyBtn` 或 `vendor-prices.json` 必跑**） | `node scripts/validate-craft-plan.mjs`（jsdom，38 項：總價＝各張採買卡相加、NPC 與自訂價不算伺服器、製作順序與數量守恆、買到的勾在需要量變了就不算、別頁加的東西不被蓋掉、每個物品名旁邊都有複製鈕、沒複製到不准打 ✓）|
| 物品查詢與物品頁回歸（**改完 `market.js` 的搜尋段、`showDetail`、`applyNav` 或市場頁的 HTML 必跑**） | `node scripts/validate-market-search.mjs`（jsdom，32 項：打字就出結果、一批只查一次價、不可交易／沒人在賣／查不到價格分開講、8 個伺服器的最低價＝掛單暴力解、開物品頁再回來結果不變、重新整理真的重查）|
| 物品小卡與任務小卡回歸（**改完 `assets/js/peek.js`、`peek-island.js`、`data/island-*.json`、`nav.js` 攔連結那一段、`item-sources.js`、`data/item-brief/`、`lib/obtainable.mjs`，或任何一頁連到物品／任務的地方必跑**） | `node scripts/validate-peek.mjs`（jsdom，36 項：`SGT_item`／`SGT_quest` 產生的連結點得開、查不到管道時印遊戲內說明、該攔不該攔的 16 種連結、無人島 209 件每一件的內容、無人島頁 `?i=` 落在對的分頁、換卡後舊資料不寫進來、清單的存檔鍵與市場頁相同、任務獎勵的任務都查得到、43 頁的連結還在）|
| 首頁回歸（**改完 `index.html`、`nav.js` 的 `TOOLS`／`CATS`，或新增、移除、改名工具頁必跑**） | `node scripts/validate-home.mjs`（jsdom，40 項：首頁的卡片與分類＝nav.js 的那一份、情境句子的工具名＝卡片、收合與上一頁、搜尋每個工具打全名都排第一；知識庫 §4.150） |
| 綁定備份檔回歸（**改完首頁的進度備份區必跑**） | `node scripts/validate-backup-file.mjs`（32 項：不支援的瀏覽器不長鈕、`requestPermission` 只能在使用者手勢裡要、handle 只能放 IndexedDB、被拒時不可靜默失敗）|
| 多角色設定檔回歸（**改完 `assets/js/profiles.js` 必跑**） | `node scripts/validate-profiles.mjs`（41 項：白名單反轉、只覆蓋不刪、存不進去就不切、**匯入備份時名單取聯集且目前進度歸給備份當時作用中的角色**）|
| 重建主線任務（換台服版本後） | `node scripts/build-msq.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/msq.json`（14 章／1,012 個）|
| 重建任務查詢（換台服版本後；**先跑 `build-system-unlocks.mjs` 讓 `quests-v2.json` 快取存在，並在 `build-msq.mjs` 之後跑**——主線旗標讀 `msq.json`） | `node scripts/build-quests.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/quests/`（`_index.json` 5,130 筆＋依資料片 6 片）；**跑完必接 `build-site-index.mjs --apply`**（命令面板吃任務名）。報酬只收 sheet 是 `Item` 的（`Quest.Reward` 是多型欄位）|
| 任務查詢回歸（**改完 `tools/quest-finder/` 或 `data/quests/` 必跑**） | `node scripts/validate-quests.mjs`（27 項：報酬只收 Item 表、同名任務以 id 為鍵、前置 id 都在索引裡、沒條件不倒 5,000 筆、`?id=` 只列那一筆並展開）|
| 主線進度回歸（**改完 `tools/msq/` 或 `msq.json` 必跑**） | `node scripts/validate-msq.mjs`（36 項；最重要的是章節順序＝`JournalGenre` 的 row id；另驗解鎖索引 → 主線頁的單向連結與 `?id=` 不改進度）|
| 重建部族聲望（改版開新部族時才跑） | `node scripts/build-beast-tribes.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/beast-tribes.json`（19 個部族＋9 階門檻；**部族名取自台服客戶端 `BeastTribe`**，欄名位移——名稱在 `Adjective`、貨幣在 `DisplayOrder`、友好度名在無欄名的 `_c19`，每列都斷言貨幣對位，對不上就中止）|
| 部族聲望回歸（**改完 `tools/beast-tribes/` 或該資料必跑**） | `node scripts/validate-beast-tribes.mjs`（46 項；最重要的是「不可接到玩家種族表」、「部族名來自客戶端且貨幣逐列對位」與「盟友階門檻是 null 不是 0」）|
| 重建文書討伐目標（改版時才跑） | `node scripts/build-relic-note.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/relic-note.json`（9 本 × 19 個目標）|
| 文書跑圖回歸（**改完 `tools/relic-note/` 或 `relic-note.json` 必跑**） | `node scripts/validate-relic-note.mjs`（43 項；最重要的是「打勾的鍵要含書的 id」與「同名副本不給連結」）|
| 重建成就追蹤資料（換台服版本後） | `node scripts/build-achievements.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/achievements.json`（3,408 個；**名稱、達成條件、分類名、稱號名都取自台服客戶端解包**（`scripts/lib/tc-datamining.mjs`；名稱與條件 2026-10-10 起客戶端優先、Teamcraft tw-locales 後備——後者是 7.2 的舊文字；與 Teamcraft 成就名一致率 <99% 就中止）、版本以台服版本清單為準、英文分類名只當搜尋參照；舊版 Legacy 不收；物品獎勵帶種類／圖示，裝備另帶部位・裝備等級・品級・可裝備職業，幻卡靠 `Item.AdditionalData` 連幻卡頁並以名稱驗證；**條件結構**（系列 `sr`、前置 `pre`、條件種類 `ck`、站內連結 `lk`、由其他頁推論 `inf`、遊戲內隱藏 `h`）來自 `Achievement.Type/Key/Data`，任務／副本連結**名稱對得上才連**）；跑完接 `sync-meta.mjs --apply` 與 `build-site-index.mjs --apply` |
| 成就追蹤回歸（**改完 `collections/achievements/`、`achievements.json` 或 `build-site-index.mjs` 必跑**） | `node scripts/validate-achievements.mjs`（jsdom，69 項；任務連結只能指向任務查詢頁收錄的任務；最重要：畫面不准出現英文詞（台服官方的拉丁字串如「PvP」除外，名單由資料長出）、分類與稱號名都是台服字串、收藏頁（含幻卡）連結要對得到該頁 keyOf、索引的「成就」排在大類別區、**裝備獎勵的可裝備職業只准用 equip.json 的職業名**（10-11 起即台服官方名）|
| 時尚品鑑週更（每週二／週五各一次；**2026-10-03 起由 GitHub Actions 自動跑**，`.github/workflows/fashion-report.yml`，出錯開 issue，本機手動跑仍可） | `node scripts/build-fashion-report.mjs`（`--dry-run` 只印／`--offline` 用快取）→ `node scripts/validate-fashion-render.mjs`（頁面 render 回歸，七個週狀態，不需瀏覽器） |
| 時尚品鑑跨週不變資料（改版時才跑） | `node scripts/build-dyes.mjs`／`build-fashion-fillers.mjs`／`build-fashion-themes.mjs` |
| 重建無人島資料層 | `node scripts/build-island.mjs`（`--offline` 用快取／`--refresh` 強制重抓）。**會把 11 個 `island-*.json` 整份寫成 pretty JSON，跑完必接 `minify-data.mjs --apply`**與 `build-items-market.mjs`（小卡的無人島道具記號）；工坊主題名優先取 `tw-locales` 的台服官方表（2026-10-03 起）。**動物名取台服客戶端 `BNpcName`**（12-13 起；`MJIAnimals`→`BNpcName` 的對位走 Teamcraft `island-animals.json`，逐列驗 `bnpcBase`，快取 `out_data/cache/tc-island-animals.json`，沒有快取時 `--offline` 會中止——退回人工表等於把 22 個官方名換回社群俗名）。**動物的出現條件（座標／時段／天氣）逐隻對 Teamcraft `animals-spawn-data.ts`**，不同就中止（12-13 起；那份是程式碼，只當文字解析、不執行，快取 `out_data/cache/tc-island-animal-spawns.ts.txt`）。只改了一份檔的話，其餘 10 份是時間戳變動，記得還原 |
| 幻卡補新卡（台服開新卡時） | `node scripts/patch-triple-triad-new-cards.mjs`（dry-run／`--apply` 寫入）→ `node scripts/download-triple-triad-images.mjs` |
| 幻卡取得方式補繁中名（補完新卡後） | `node scripts/patch-triple-triad-source-names.mjs`（`--apply`／`--offline`，冪等） |
| 幻卡接上道具與兌換代價（**重建或改過幻卡後最後跑**） | `node scripts/patch-triple-triad-items.mjs`（dry-run 預設／`--apply`／`--offline`，冪等）→ 寫 `itemId`、`sources[].itemCost`；對不到的列出來不猜。必接 `build-item-sources.mjs --apply` |
| 副本補資料片欄位（改完 dungeons.json） | `node scripts/patch-dungeon-expansion.mjs`（`--apply`／`--offline`；**寫 pretty JSON，必接 `minify-data.mjs --apply`**）。2026-11-24 起：版號護欄**不對稱**——版號的資料片早於所需資料片＝不可能、清成 null；晚於＝合理（死者宮殿 3.35 只要新生）、保留並列出。資料片欄位**只填空的、不覆蓋**（`patch-dungeon-add-missing` 用 TerritoryType.ExVersion，這支用 RequiredExVersion，兩個定義不同的會被最後跑的那支翻掉），不一致的列出。回歸在 `validate-duty-codex.mjs` |
| 副本補時限／通關經驗／解鎖任務（改完 dungeons.json） | `node scripts/patch-dungeon-details.mjs`（dry-run 預設／`--apply`／`--offline`）；補 `timeLimit`（516/520）、`clearExp`、`clearGil`、`unlock`（32/520），並把 `image` 的 `000000` 佔位改成 null |
| 副本圖鑑回歸（**改完 `tools/duty-codex/` 或 `dungeons.json` 必跑**） | `node scripts/validate-duty-codex.mjs`（jsdom，82 項：兩種「資料片」定義不同的 2 個副本釘住直覺分組（站主 11-24 決定維持現狀）、類型標籤、篩選、`?id=duty:<id>` 深連結、圖檔存在率、掉落段、取得管道與收藏頁的副本連結、回連文書跑圖；**收藏缺口**：每個收藏連結對得到收藏頁真的有、台服已開放的格（11-30 拿掉的陳舊的樂譜留下 4 個死連結就是這條沒驗）、`sk` 與共用表一致、標一件少一件、寵物數字鍵、篩選數、storage 事件、`?c=`）|
| 幻卡缺卡跑圖與道具連結回歸（**改完 `collections/triple-triad/` 或 `triple-triad.json` 必跑**） | `node scripts/validate-triad-route.mjs`（jsdom，38 項：只認 `NPC對戰` 不認 `NPC牌組`、地圖篩選、`?id=` 指到後面的頁要選中那一張、每張卡的道具與代價、**標記取得不會讓清單重排**）|
| 坐騎／寵物補手冊排序（重建後必跑，用來擋幻影條目） | `node scripts/patch-collection-order.mjs`（`--apply`／`--offline`） |
| 青魔補副本／地區連結 | `node scripts/patch-blue-magic-content-ids.mjs`（`--apply`） |
| 收藏頁取得方式的英文清掉／改中文格式、類型名換成官方說法（`TYPE_RENAME`）（**`validate-data` 報「英文或舊說法漏到收藏頁」時跑**；任何重建收藏資料後也跑一次） | `node scripts/patch-collection-source-text.mjs`（dry-run 預設／`--apply`，冪等）。規則與白名單只有這一份，`validate-data.mjs` import 它來掃；查不到台服名的英文一律清掉只留類型，不憑印象翻 |
| 收藏頁副本類來源連到副本圖鑑（重建收藏資料後跑） | `node scripts/patch-collection-duty-links.mjs`（dry-run 預設／`--apply`，冪等）→ 寫 `sources[].duty = [[dungeons.json id, 名稱]]`，共用的 `CollectionTracker.sourceWhere()` 自動畫連結。副本 id 對照只有一份：`scripts/lib/duty-map.mjs`（InstanceContent → CFC id，走 `out_data/cfc-content.json`） |
| 收藏頁商店來源連到 NPC 商店目錄（重建收藏資料或 `build-npc-shops.mjs` 後跑） | `node scripts/patch-collection-shop-links.mjs`（dry-run 預設／`--apply`，冪等）→ 寫 `sources[].shop = [[mapId, NPC 名, 地圖名]]`（最多 3 處），共用的 `CollectionTracker.sourceShop()` 畫成「🏪 NPC 商店目錄」連結。**每一處都必須是目錄裡真的賣這件的 NPC**；來源寫了 NPC 就只認同名的，目錄裡同名的沒賣就不接。`validate-links` 有一條驗這個 |
| 收藏頁取得方式寫到的代價、箱子接上小卡（重建收藏資料或 `items.json` 後跑） | `node scripts/patch-collection-source-items.mjs`（dry-run 預設／`--apply`，不連網、冪等）→ 寫 `sources[].item = [道具 id, 名稱]`，共用的 `CollectionTracker.sourceText()` 把那幾個字變成連結；規則只有一份 `scripts/lib/source-items.mjs`（臉部配件由 `build-facewear.mjs` 自己寫）。回歸在 `validate-tracker-pages.mjs`（漏跑會紅）|
| 收藏頁製作來源接上配方（重建收藏資料或 `recipes.json` 後跑） | `node scripts/patch-collection-recipe-links.mjs`（dry-run 預設／`--apply`，冪等）→ 寫 `sources[].recipe = [[配方 id, 道具 id, 職業, 等級, 星數]]`，共用的 `CollectionTracker.sourceRecipe()` 畫成「🔨 製作配方：鍛造師 Lv90 ★」＋「材料與成本」（市場頁）「試做」（製作模擬器）兩顆鈕（`.ct-act`；**不要借 `.ct-flag`**——座標鈕的點擊委派會去複製 `data-flag`）。只認 `type: "製作"`、道具要在 `items-market.json`、職業要是官方名；回歸在 `validate-tracker-pages.mjs`（漏跑補丁會紅）|
| 副本圖鑑的掉落反查（改完 obtainable-methods 或 dungeons.json 後） | `node scripts/build-duty-drops.mjs`（dry-run 預設／`--apply`／`--offline`）→ `data/duty-drops.json`；措辭固定「資料列為此副本的產出」，不寫機率。收藏對應吃 `collection-owners.mjs`（12-13 起，不再自己抄一份），**各收藏庫重建後也要重跑** |
| 重建揪團刷收藏（**各收藏庫、`duty-drops`、`dungeons`、`items` 重建後要重跑**） | `node scripts/build-group-farm.mjs`（dry-run 預設／`--apply`，不連網）→ `data/group-farm.json`；**`cells` 的順序＝已經發出去的代碼的格式，只能往後加**，檔案不見會中止，不要用 `--init` 重來（知識庫 §4.142） |
| ↑ 那一頁的回歸（**改完 `tools/group-farm/`（代碼格式在 `code.js`）、上面那支、該資料或 `collection-owned.js` 必跑**） | `node scripts/validate-group-farm.mjs`（jsdom，47 項：前 594 格的順序釘住、300 份隨機進度來回相同、漏字認得出來）|
| 收藏頁補空 sources（由 obtainable-methods 推） | `node scripts/patch-sources-from-om.mjs`（`--apply`） |
| 幻化配裝圖鑑重建 | `py tools\glamour\scripts\update_all.py local`（離線）／不帶 `local`＝完整抓取 |
| 套裝分享圖卡回歸（**改完 `tools/glamour/share-card.js` 或 `syncShareBtn` 必跑**） | `node scripts/validate-share-card.mjs`（32 項；最重要的是「資料不齊全的套整顆鈕隱藏」與「精選被擋掉的比例不可以突然變小」）|
| 幻化圖鑑頁面回歸（**改完 `tools/glamour/index.html`、`build_site.py`，或配裝資料重建後必跑**） | `node scripts/validate-glamour-page.mjs`（jsdom，20 項，約 10 秒：整頁真的跑起來——上下套之後 ✕ 關得掉、網址的 `?id=` 有清、`?item=<id>`「有穿這件的配裝」數量對、小卡連結只給台服有的裝備、染劑 id 對）|
| 幻化圖鑑「🗓️ 活動」分類回歸（**改完 `build_item_sources.py` 或 `index.html` 的 `stOfKey`／`eventKeys` 必跑**） | `node scripts/validate-glamour-event.mjs`（19 項；最重要的是「社群配裝的活動篩選不可以是 0 筆」）|
| 幻化配裝圖鑑的主庫健檢 | `py tools\glamour\scripts\check_maindb.py`（不改檔；msgpack 解不開會直接報出來） |
| 幻化配裝圖鑑查重複投稿 | `py tools\glamour\scripts\check_duplicates.py`（只稽核／`--report` 出清單／`--apply` 標記移除，之後要跑 `build_site.py` 才生效） |
| 幻化配裝圖鑑：把 Claude 親讀的判讀寫回快取 | `py tools\glamour\scripts\inject_claude_ocr.py 判讀.json`（dry-run 預設／`--apply`；名稱查無會整批中止，確認過的缺口用 `--allow-unknown "名稱"` 具名放行）→ 接 `apply_dyes`→`reconstruct_empty`→`build_site`→`build_item_sources`→`health_check` |
| 幻化配裝圖鑑圖片兩層化（新增圖片後） | `py tools\glamour\scripts\build_image_tiers.py`（卡片 320px WebP ＋ 彈窗 AVIF，已有的跳過）→ 兩層齊了再加 `--drop-jpg` 清中間檔。`update_all.py` full 模式已含這兩步 |
| 重建物品分類對照表（改完 items.json） | `node scripts/build-item-categories.mjs`（`--offline` 只驗證） |
| 重建園藝配種庫（含 216 件花色與種子取得管道） | `node scripts/build-gardening.mjs`（dry-run 預設／`--apply`／`--offline`；上游少掉的兩種作物登記在 `UPSTREAM_MISSING`，可以放心重跑；**直寫 minified**，看差異請看腳本摘要，別看 git diff） |
| 重建製作模擬器資料（技能表＋模擬用配方＋料理／藥品） | `node scripts/build-craft-sim.mjs`（`--offline` 用 `out_data/cache/craft-sim` 快取／`--refresh` 強制重抓；會用 XIVAPI 校驗每個技能的 CP 與等級） |
| 製作模擬引擎回歸驗證（**改引擎、求解器或技能表必跑**） | `node scripts/validate-craft-sim.mjs`（Teamcraft 官方測試案例 ＋ 內建範本是否仍做得完 ＋ 自動求解在同樣情境不輸範本） |
| 看頁面 | 直接開檔或 `/browse`；無 dev server |

**一次性／低頻腳本**（不在上表，但 repo 裡有；2026-07-29 盤點補登記，免得換機後不知道它們幹嘛）：

| 腳本 | 什麼時候跑 | 產出 |
|------|-----------|------|
| `build-squadron.mjs` | 幾乎不用（4.x 後小隊內容未變，數值內嵌在腳本裡）。**跑完必接 `minify-data.mjs --apply`＋`sync-meta.mjs --apply`**（腳本寫的是 pretty JSON，但前端載的是壓縮版） | `data/squadron.json` |
| `build-blue-magic.mjs` | 台服開新青魔法時（XIVAPI AozAction 全抓） | `data/blue-magic.json` |
| `build-barding.mjs` | 新增鳥鞍時 | `data/barding.json` |
| `build-ornaments.mjs` | 台服開新時尚配飾時（XIVAPI search `Item.ItemAction.Action=20086`）。**跑完必接 `minify-data.mjs --apply`＋`sync-meta.mjs --apply`** | `data/ornaments.json` |
| `build-npcs.mjs` | 換 Teamcraft TW 版本時（只有建置用，前端不載） | `data/npcs.json` |
| `build-obtainable.mjs` | 重建取得方式摘要表（前端篩選用；**詳細版在 `out_data/obtainable-methods.msgpack`**） | `data/obtainable-methods.json` |
| `build-mounts-desc.mjs` | `build-mounts` 跑完補 description（那支跑完會是 null） | 就地改 `data/mounts.json` |
| `patch-aether-coords.mjs` | 補風脈座標（303 筆，已補完） | 就地改 `data/aether-currents.json` |
| `tools/glamour/scripts/backfill_curated_added.py` | 補精選套裝的 `added`（收錄日期，95 筆已補完）。資料來源只剩檔案 mtime——git 歷史全是同一個 commit、EXIF 0/95，細節見該檔檔頭與知識庫 §4.37 | 就地改 `tools/glamour/data/curated_outfits.json` |
| `patch-fishing-common.mjs` | 補常駐普通魚（12-26 起吃台服客戶端 `FishingSpot`，走 `lib/fishing-spot-items.mjs`；**換台服版本後要重跑**） | 就地改 `data/fishes.json` |
| `download-emotes-icons.mjs` | 新表情出現時 | `assets/emotes/`（前端用本地路徑） |
| `download-barding-icons.mjs` | 新鳥鞍出現時 | `assets/barding/` |
| `download-blue-magic-icons.mjs` | 新青魔法出現時 | `assets/blue-magic/` |
| `download-dungeon-images.mjs` | 副本圖鑑（`/tools/duty-codex/`）用的圖，`assets/dungeons/` 目前 433 檔 13MB。**跑完會把 `dungeons.json` 整份寫成 pretty JSON**（303KB → 426KB）且不會提醒你——必接 `minify-data.mjs --apply`＋`sync-meta.mjs --apply` | `assets/dungeons/`＋改 `dungeons.json.image` |

**環境注意**：
- 本機 `python` 指令是 Microsoft Store 假捷徑（執行會靜默結束），**Python 一律用 `py`**。
- 終端機走 VS Code 內建終端機，避免彈出獨立視窗。
- Bash 工具下多行 commit 訊息要用 `git commit -F <檔案>`，**不要用 PowerShell here-string**（Bash 是 POSIX sh，`@'...'@` 會變成字面字元）。

**repo 很大（約 860MB／2.8 萬檔，主要是 glamour 的圖）**：
- `git clone`／`git pull`／`git checkout` 動輒數分鐘，**下 git 指令請把 timeout 拉到 5 分鐘以上**。曾因 2 分鐘超時中斷 checkout，留下 index.lock ＋ 5 千個沒寫完的檔案。
- 還原檔案時**先確認範圍**：`git restore .` 會連同你正在編輯的檔案一起還原（曾因此洗掉未 commit 的文件修改），只想補回某目錄就寫 `git restore tools/glamour`。
- **根目錄的 `.nojekyll` 絕對不能刪**：GitHub Pages 預設跑 Jekyll，而 **Jekyll 會把底線開頭的檔案與目錄整個排除在發佈之外**。本站有 7 個這種檔（`data/_meta.json` ＋五個分片層的 `_index.json`），少了 `.nojekyll` 它們線上一律 404、而且回的是 HTML 404 頁，前端徵狀是 `Unexpected token '<', "<!DOCTYPE "... is not valid JSON`。**這個問題本機完全測不出來**（`file://` 與任何本機伺服器都正常供應）。`validate-links.mjs` 有一條斷言在防它被誤刪。
- **GitHub Pages 1GB 發佈上限**：**2026-12-13 起走 Actions 發佈，算額度的是「發佈的 artifact」＝751.9MiB（用掉 78.8%、餘裕 202MiB），不是 git 追蹤量**（加了武器與房屋照片之後約 88%；**12-31 地圖底圖改 AVIF 之後 83.1%**）；切回分支發佈才看後者。2026-12-13 實測 git 追蹤總計 **844.8MiB**（＝885.8×10⁶ bytes，**用掉 88.6%、餘裕 109MiB**；10-02 是 789.5MB、09-27 是 784MB。大頭是 `tools/glamour/配裝圖片/`＝588.5MiB）。**上限一律以保守的 1GB＝10⁹ bytes 計**，`build-pages-artifact.mjs` 就是這樣算的（舊版本句用寬鬆的 1GiB＝1024MiB 算成「餘裕約 234MB」，已更正）。⚠ **`out_data/` 有 40 個檔（64.0MiB）在 git 裡**，所以也被發佈到 Pages、佔上限額度，雖然前端從來不讀它們——不進 git 的只有 `out_data/cache/`、`out_data/tmp-newdb/`、`node_modules/` 與 glamour 的中間檔（舊版本句寫「out_data 不進 git」是錯的，10-02 更正）。新增大批圖片前先估增量，量法：`git ls-files -z | xargs -0 du -cb | awk '/total$/{s+=$1} END{print s/1048576}'`。
- **部署改用 GitHub Actions**（2026-10-03 建好、⚠ **2026-12-13 起生效**——第一次成功的部署是 `4e96e36a`；10-03 之後試過兩輪都卡在「變數建錯分頁／區塊」與「Source 沒真的切」，兩個徵狀與判別法見 [docs/pages-deploy-sop.md](docs/pages-deploy-sop.md) 的「現況」）：`.github/workflows/pages.yml`＋`scripts/build-pages-artifact.mjs` 只上傳前端會讀的檔（排除 `out_data/`、`scripts/`、`docs/`、`tools/glamour/data/` 等，省 92.9MiB），部署後比對線上 `build.json` 的 commit sha，失敗開 `pages-deploy-bot` issue。啟用＝Pages Source 改「GitHub Actions」＋repo 變數 `PAGES_VIA_ACTIONS=true`，步驟與回復方式見 [docs/pages-deploy-sop.md](docs/pages-deploy-sop.md)。**新增前端會讀的檔不要放進 `EXCLUDE` 的路徑**（閘門會擋）。本機驗發佈檔：`node scripts/build-pages-artifact.mjs --out <目錄>` → `MSYS_NO_PATHCONV=1 node scripts/validate-pages.mjs --serve <目錄>`。
- 跑完 `update_all` 後，衍生的 js 與新縮圖**記得 commit**（`.gitignore` 已不擋）。

**另外三條鐵則**（違反過、代價高，細節見「專案慣例與記憶」）：
- **對使用者一律繁體中文回覆**；技術名詞可保留原文（§1.1）。
- 天氣槽位順序不可合併同名天氣、`WEATHER_TC` 與 `eorzea-weather.js` 的譯名表改任一邊必須同步另一邊（§4.4）；收藏頁「取得方式」永遠預設顯示，勿改回 hover／toggle（§2.1）。
- **色票／字體／圓角一律取自 `assets/css/tokens.css`，頁面不要自己開一份 `:root` 色票**（§3.6）。曾經 26 頁各抄一份、值全飄掉。單頁專屬的顏色（含亮色版）寫在該頁自己的 `<style>`，**不要塞進 `theme.css`**——那裡的 `:root[data-theme="light"]` 是全域選擇器，一個「weather 專用」的 `--accent` 就把 13 頁的識別色全壓成同一個藍。

---

## UI/UX 設計輔助 Skill（ui-ux-pro-max）

已安裝 [nextlevelbuilder/ui-ux-pro-max-skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) 到系統層 `~/.claude/skills/`（隨帳號走、非本 repo 內容，不會進 git）。內含 7 個技能，本站以 `ui-ux-pro-max` 為主：可查版面／色彩／字體／無障礙／動效／圖表的設計知識庫（84 種風格、192 組色票、74 組字體配對、98 條 UX 準則），涵蓋純 HTML/CSS（本站無框架）。其餘 6 個（banner-design／brand／design／design-system／slides／ui-styling）多半是 React/Tailwind 元件庫或品牌／簡報用途，本站少用，備而不查。

**規則：本專案只要碰到「畫面」相關的問題或任務（版面、間距、配色、字體排印、無障礙、互動動效、圖表呈現、視覺一致性），一律先呼叫 `ui-ux-pro-max` Skill 取得設計依據，再動手改**。與既有 gstack 流程分工：`ui-ux-pro-max` 提供「該怎麼設計／哪裡不符準則」的知識庫查詢，`/design-review`（gstack）負責實際開頁截圖抓視覺缺陷並修——兩者可接續使用（先問 ui-ux-pro-max 定調，再用 `/design-review` 驗收）。

---

## gstack 使用情境

本專案已安裝 gstack 技能組（目前 v1.60.x）。以下依「我現在想做什麼」列出對應該叫用的指令。多數情況直接以自然語言描述需求即可，Claude 會自動叫用；也可手動以 `/指令` 觸發。

> **不確定用哪個指令？** 直接輸入 `gstack`（或 `/gstack`）即可——它現在是「總路由」，你描述想做什麼，它會幫你導到對的技能。它已不再等同 `/browse`；開瀏覽器看畫面請直接用 `/browse`。

### 🌐 開瀏覽器看畫面（最常用）

| 我要做的事 | 指令 | 說明 |
|-----------|------|------|
| 打開某頁、截圖、檢查畫面 | `/browse` | 無頭瀏覽器，導航、點擊、填表、量測 RWD、截圖存證 |
| 確認部署後的線上站正常 | `/browse` | 開 `seagod99.github.io` 對應頁面 dogfood |
| 匯入真實瀏覽器 cookie | `/setup-browser-cookies` | 需登入狀態時使用（本站多為公開頁，少用） |

> 本站每個工具都是獨立頁面（`/tools/...`、`/collections/...`、`/minions/`）。改完版面或 JS 後，用 `/browse` 開該頁截圖比對是最快的驗收方式。

### ✅ 測試與驗收

| 我要做的事 | 指令 | 說明 |
|-----------|------|------|
| 系統性 QA 並自動修 bug | `/qa` | 走查使用流程、發現問題並修復 |
| 只跑 QA 出報告（不改碼） | `/qa-only` | 純測試報告，適合先盤點問題 |
| 確認某次改動真的有效 | `/verify` | 實際跑起來觀察行為，驗證 PR / 修復 / 功能 |
| 設計／視覺層面的 QA | `/design-review` | 抓間距、層級、不一致、AI slop、互動卡頓並修正 |
| 效能回歸檢查 | `/benchmark` | 用 browse daemon 偵測效能退化（資料量大的收藏頁適用） |

### 🔍 改碼前後的審查

| 我要做的事 | 指令 | 說明 |
|-----------|------|------|
| 找正確性 bug + 清理 | `/code-review` | 審當前 diff，low→ultra 不同深度 |
| 只做精簡／重用清理 | `/simplify` | 不抓 bug，只做可讀性與重用優化 |
| 上線前 PR 審查 | `/review` | land 前的整體把關 |
| 雲端多代理深度審查 | `/code-review ultra` | 由使用者觸發、計費；Claude 無法自行啟動 |
| 程式碼品質儀表板 | `/health` | 整體健康度概覽 |

### 🚢 出貨與部署

| 我要做的事 | 指令 | 說明 |
|-----------|------|------|
| 完整出貨流程 | `/ship` | 合併基底分支、跑測試、審 diff、bump VERSION、更新 CHANGELOG、commit、推送、開 PR |
| 出貨並部署 | `/land-and-deploy` | land + 部署一條龍（首次需 `/setup-deploy` 設定） |
| 部署後金絲雀監控 | `/canary` | 上線後監測 |

### 🐛 除錯與設計

| 我要做的事 | 指令 | 說明 |
|-----------|------|------|
| 系統性除錯找根因 | `/investigate` | 結構化追根究柢 |
| 從網頁抓資料 | `/scrape` | 抓 XIVAPI / Universalis / Teamcraft 等來源資料（本站資料管線常用） |
| 規劃一份可執行 spec | `/spec` | 把模糊需求轉成精確規格 |
| 設計系統諮詢 / 多版型比稿 | `/design-consultation`、`/design-shotgun` | 字型、色彩、版面提案與比較 |

### 📄 文件與圖表

| 我要做的事 | 指令 | 說明 |
|-----------|------|------|
| markdown 轉高品質 PDF | `/make-pdf` | |
| 文字描述產生圖表 | `/diagram` | 產出 source + 可編輯 `.excalidraw` |
| 補產缺漏文件 | `/document-generate` | 為功能／模組／整站產文件 |
| 上線後更新文件 | `/document-release` | |

### 🛡️ 安全防護（操作 gstack 時）

| 我要做的事 | 指令 | 說明 |
|-----------|------|------|
| 危險指令護欄 | `/careful` | 破壞性指令警告 |
| 限制只能改某目錄 | `/freeze` / `/unfreeze` | session 內鎖定編輯範圍 |
| 完整安全模式 | `/guard` | 破壞性警告 + 目錄鎖定 |

### 🧰 gstack 本身的維運

| 我要做的事 | 指令 | 說明 |
|-----------|------|------|
| 升級到最新版 | `/gstack-upgrade` | 檢查新版、升級並列出更新內容 |
| 存 / 取工作脈絡 | `/context-save`、`/context-restore` | 長 session 中斷前後保存與還原進度 |
| 記錄專案學習 | `/learn` | 把踩過的雷、慣例存成專案 learnings，之後自動帶入 |

---

## 本站常見工作流建議

- **改了收藏頁版面 / 樣式** → 改碼 → `/browse` 開該頁截圖 → `/design-review` 視覺把關。
- **改了共用資料或腳本（`/data`、`/scripts`、`/assets/js`）** → `node scripts/validate-data.mjs` → `/verify` 確認受影響頁面行為正常 → `/code-review`。改到 `assets/` 的 css/js 還要跑 `node scripts/bump-sw-version.mjs`（否則使用者會被舊 SW 快取黏住）。
- **push 之前用 CI 的同一個迴圈把全部回歸跑一遍**，不要只挑「看起來相關」的：`for f in scripts/validate-*.mjs; do case "$f" in */validate-pages.mjs|*/validate-fashion-render.mjs) continue;; esac; node "$f" >/dev/null 2>&1 || echo "✗ $f"; done`（約 3 分鐘；`xargs -P 4` 四支一起跑更快，各支互不相干）。2026-11-23 的教訓：市場頁加了用途區，`validate-extra-sources.mjs` 有一條查「整份 market.js 不准出現『收藏品交納』」（防篩選選項寫死），說明文字也被判成違規——那支看起來跟改動無關所以沒跑，CI 才報出來（斷言已改成只掃建選項的程式段）。
- **改了版面／共用樣式／新增頁面** → `MSYS_NO_PATHCONV=1 node scripts/validate-pages.mjs`。頁面清單**直接讀 `nav.js` 的 TOOLS**，新頁只要登記在那裡就會自動納入。點擊目標分兩級：低於 24×24 違反 WCAG AA（擋），24–44 只是沒達到 AAA 建議（警告）。**站內好幾處用 `::after` 透明擴張層把小圖示的命中區推到 44px**，所以這支量的是 `elementFromPoint` 的實際命中區而不是盒子尺寸——新做小圖示鈕請沿用那個做法，不要改字級。
- **首頁不標「新」徽章**（2026-09-27 起，站主決定）→ 徽章的 JS 與 `.badge-new` 樣式都已移除，**不要再加回來**。`data-added="YYYY-MM-DD"` 仍然要補，但它現在只是「這個工具什麼時候上線」的記錄（`validate-relic-note.mjs` 等回歸會驗新頁有沒有補），不驅動任何顯示。
- **登記在 `nav.js` 不等於首頁有入口** → 兩者各自維護，**新頁兩邊都要登記**：`nav.js` 的 `TOOLS`（`c` 填 10 類之一）＋首頁同一類的 `.tool-group` 裡一張卡（帶 `data-added`）。少登記、放錯類、名稱不同，`validate-home.mjs` 會報。各類的數量由卡片數算，不要寫死。
- **首頁是「先選目的、再選工具」**（2026-12-27）→ 剛打開只有 10 個入口＋8 句情境，點了才展開那一類。**不要改回整面卡片牆，也不要在第一屏加公告或區塊**；一類超過 13 個就該拆。分類照「使用者想做什麼」分，不照頁面的技術性質分（知識庫 §4.150）。
- **`sync-meta.mjs` 只同步既有登記** → 新資料庫要自己補一筆 `{name,file,count,updated,desc,source}`（分片目錄登記 `<目錄>/_index.json`；一整組同前綴的檔用 `family: "island-"` 讓一筆代表）。**登記的意思是「前端會讀」**：建置快照與中繼檔不登記，但要寫進 `sync-meta.mjs` 的 `NOT_REGISTERED` 並寫理由（2026-10-03 起）。所以它現在報「⚠ 沒登記」時，那一條就是真的漏了——不再是 25 個建置快照混在裡面。
- **追蹤頁的「✨ 本次新增」不必各頁實作** → `collection-tracker.js` 的 `addWhatsNewFilter()` 會自動掛，13 頁一次受惠。它比對的是 `ffxiv_seen_patch`（使用者上次看到的版本）與 `_meta.json` 的 `gamePatch`。三條規則寫在那支的註解裡：**第一次來的人不掛**（沒有比較基準時全部都算新）、**該頁沒有新條目就不掛**、**數量由該頁過濾後的 LIST 算**（不是資料庫總數——同一版新增的東西不見得每頁都收）。
- **寫「查不到台服名就不收」的過濾時，記得金幣（id 1）是例外** → `items.json` 與 `tw-items.msgpack` 裡它的名字都是 **"Gil"**，沒有中日韓字。NPC 商店目錄第一版因此丟掉 **16,237 筆**交易（佔被濾掉的 46% 裡絕大多數）——金幣是全遊戲最常見的成本。前端顯示成「金幣」。這不是破例：鐵則要擋的是「把英文名放行到畫面上」，金幣的顯示字串是我們自己給的 UI 標籤。
- **一行接一行的連結不能用 `::after` 透明擴張層補命中區** → 44px 高的擴張層會蓋到上下兩列，`elementFromPoint` 探到的是鄰居，體檢會報「點擊目標太小」而你怎麼加都沒用。**改用真實 padding／`min-height` 把自己的盒子撐大**（金碟頁的預算格、NPC 商店目錄的交易列都是這樣修的）。擴張層只適合**孤立**的小圖示鈕（頂列站名、橫幅連結）。
- **算材料成本時不要只看市場板** → 有 4,641 種可交易物品是 NPC 直接賣金幣的（配方材料裡佔 13%），市場板上常常更貴（有人掛高價等新手）。市場頁的 `costOf()` 會用 `data/vendor-prices.json` **對成本封頂**。但 `VENDOR_GATES` 只涵蓋 5 個部族 NPC，**軍階／主線／城市解鎖那些門檻沒有建模**，所以封頂之後一定要把「跟誰買、在哪、單價多少」顯示出來讓使用者判斷——**不可以偷偷把數字換掉**。NPC 庫存視為無限，所以是單純乘法、不走 `fillQuote`（那是市場板掛單才需要的，§3.14）。
- **技能名有「玩家技能」與「敵人技能」之分，一定要優先玩家技能** → `tw-actions.json` 的 38,490 筆裡只有 **1,373 個是玩家技能**（XIVAPI v2 的 `Action.IsPlayerAction`），其餘是敵人／NPC 技能。全部一起收會撞出 3,113 個同名衝突：英文 `Infuriate` 同時是戰士的「戰嚎」與某敵人的「勃然大怒」、`Attack` 同時是「攻擊」與「防衛反應」。先到先贏的話巨集翻譯會把玩家技能翻成敵人技能的名字，**而且完全看不出來**。`build-action-names.mjs` 分兩輪寫（玩家先佔位），並把剩下的 4 組「玩家技能互撞」單獨報出來。
- **台服技能說明有三層要洗，每一層洗錯都會直接印到畫面上** → ①`<UIForeground>F201F8</UIForeground>` 包的是**顏色碼**，要連內容一起刪，只刪標籤會印出 `F201F8F201F9威力：0101180` ②`<If(…)>A<Else/>B</If>` 條件式有 **359/1326** 個技能在用，多數分支文字相同，拆行後去重就對了，不處理會看到七八行一樣的句子 ③**說明也要各自過守門**——名字翻了不代表說明也翻了（實測 16 條狀態的說明仍是日文），`validate-data` 的掃描會抓到。
- **技能的 PvP 版與 PvE 版同名但威力差幾十倍** → 火焰 PvE 180、PvP 6000。而且 **PvP 版的 `ClassJob` 掛在進階職（黑魔道士）、PvE 版掛在基礎職（咒術士）**，所以依職業篩選時 PvP 版會排在前面——黑魔點進來第一個看到的就是 6000。用 `Action.IsPvP` 分開（159 個），**預設只看 PvE**。
- **要用「名字」查東西（跨語言）** → 前端用 `assets/js/item-names.js` 的 `ItemNames.lookup()`／`lookupMany()`。**它的 `normalizeName()` 與 `shardOf()` 必須與 `scripts/build-item-names.mjs` 逐字一致**——不一致的徵狀是「明明收錄了的東西查不到」，兩邊都不會報錯。`validate-item-names.mjs` 會拿 12,000 個真實名稱逐筆比對兩邊的輸出。
- **分片層要依「查詢鍵」切時，別套用 id 分片的經驗** → `item-sources` 依 `id >> 10` 切，因為它用 id 查；`item-names` 用名字查，所以依 `FNV-1a(正規化鍵) % 256` 切。**試過「片內共用名稱陣列」去重，結果反而更大**（3.4MB → 3.76MB）：雜湊分片會把同一件物品的四個鍵打散到四個不同的片，片內根本沒有重複可去。真正有效的是把片切小。
- **要把一整段物品名變成清單** → 市場頁製作分頁的「📋 貼一份物品清單」：走 `assets/js/item-names.js` 的四語查名，一行一件、可帶數量。**不解析 xivgear／Etro 的連結**——兩邊的 API 都回 `ACAO: *`（技術上讀得到），但**拿不到真的 gearset 去驗證回傳的欄位結構**（兩邊的列表 API 未登入都回空、repo 的檔案樹也讀不到），照猜寫的解析器會在對方改格式時**安靜地匯入錯的裝備**。**數量前面一定要有分隔符**（空白或 ×／x／*）——少了這個要求的話「物品 12345」會被拆成名稱「物品 12」＋數量 345（數量的樣式只吃得下三位數，剩下兩位黏回名稱裡），而且畫面上看不出來。查不到的要**逐行列出來**，只報數量的話使用者不知道是哪幾行。
- **要在頁面之間傳一份材料清單** → 市場頁的 `#craft=<id>:<數量>,…`（也收 `?craft=`）。它逐件走既有的 `addToCraft()`，上限與去重的規則只有那一份；查無的 id 安靜略過並提示件數。製作模擬器的「💰 帶這些材料去市場頁算成本」就是走這條。
- **要打 XIVAPI** → 用 `scripts/lib/xivapi.mjs` 的 `xiv.sheet/rows/row`，**不要再手寫一份 `getJson`＋分頁迴圈**（站內曾有 13 份副本）。三個內建的雷：`?rows=` 不指名 `fields` 只回預設欄位、`?rows=` 有一個 id 不存在會整批 404、**v1（`xivapi.com/<Sheet>`）已停更但仍回 200**（TripleTriadCard 在 v1 是 425 筆、v2 是 475 筆）。注意 `xivapi.com/i/...` 是圖示 CDN，不是 v1 API。**search API 翻頁的 cursor 網址也要帶 `fields`**——不帶的話第二頁之後只回預設欄位、要的欄位全是空的而且不報錯（12-01：寵物「幻夢」因此被判成沒有解鎖道具，知識庫 §4.77）。
- **要讓一頁連到別頁的同一張圖／同一件物品／同一個任務** → 放一個 `<nav class="xl" data-xl="map|item|quest" data-id="…" data-here="自己這頁的代號" data-name="名稱">` 並載 `assets/js/cross-links.js`，內容它自己補，**不要在各頁手寫連結**。同一個職業用 `data-xl="job" data-id="PLD" data-name="騎士" data-lv="70"`（不用對照表）；清單的每一列用精簡版 `<div class="xl xl-s" …>`（用 div，免得一頁幾十個導覽區），那幾頁先等 `CrossLinks.get('item')` 再畫，列高才不會跳。新頁查得到地圖／物品／任務的，也要登記進 `build-cross-links.mjs`（位元順序要和 `cross-links.js` 一致，`validate-cross-links` 會驗）。
- **要列「使用者標記過的限時目標」**（魚、採集點、無人島動物、探索筆記、天氣）→ 走 `assets/js/my-targets.js` 的 `loadTargets()`，拿到的每一項直接餵 `window-calc.js`。不要自己讀那幾個存檔鍵（知識庫 §4.141）。
- **要讓使用者把時間帶進行事曆** → 走 `assets/js/ics.js` 的 `SGT_ics.save()`／`google()`，不要自己組 `BEGIN:VEVENT`（知識庫 §4.155）。
- **要用到使用者的職業等級或製作採集數值** → 走 `assets/js/my-jobs.js`（要先載 `official-terms.js`）：`MyJobs.level(縮寫)`、`last(這頁收的職業)`、`craft(縮寫)`、`gather()`；等級欄位下面放一個空元素叫 `MyJobs.note()` 就有「改看／改記成」；只問一個等級的頁用 `MyJobs.follow()`。**讀取自動、寫入一定要使用者按鈕**，不要自己讀寫 `ffxiv_job_quests`（知識庫 §4.140）。新頁要加進 `validate-my-jobs.mjs` 的 `PAGES`。
- **要做一整面照片、點開看大圖** → 用 `assets/css/photo-wall.css`＋`assets/js/photo-viewer.js`（武器圖鑑、房屋實景圖鑑共用），不要再寫一份大圖（知識庫 §4.158）。
- **要把畫面做成圖片** → 走 `assets/js/canvas-kit.js`（圖示、截短文字、存檔、複製、分享）。圖示不可以用 `xivapi.com/i/`，沒有 CORS、按存檔才會壞（知識庫 §4.146）。
- **要做疊在遊戲上面的小窗** → 走 `assets/js/pop-window.js` 的 `popWindow()`（浮動小窗、新月島計時板共用），不要自己開視窗：計時器要掛在小窗自己的 window 上，不然主分頁退到背景就會變慢（知識庫 §4.141）。
- **要列出物品或任務的名稱** → 用 `SGT_item(id, 名稱)`／`SGT_quest(id, 名稱)`（在 `theme.js`，每頁都有；名稱不要先跳脫，`<label>`／`<button>` 裡不要放），它們產生 `tools/market/?item=<id>`／`tools/quest-finder/?id=<id>` 的連結，點了會原地開小卡（`nav.js` 攔、`assets/js/peek.js` 畫，頁面不用載）；無人島道具寫 `tools/island/?i=<id>`。字面就是「去市場頁」的連結加 `data-full`（知識庫 §4.151）。
- **新頁的版面三件事**（知識庫 §3.22）→ ①等資料才長出來的區塊加 `data-fill`（短的寫 `style="--fill:手機高度;--fill-t:平板高度;--fill-d:桌機高度"`），不然打開時畫面會跳 ②欄多的表加 `<table class="rows-m">`，`td` 標 `.rm-n` 名稱、`.rm-m` 最重要的數字、其餘 `data-l="欄名"`，手機上自動變一筆一塊，不要橫向捲動 ③長清單的列加 `content-visibility: auto`。
- **頁面上的說明只寫玩家用得到的**：檔名、欄位名、為什麼這樣設計，寫在註解或知識庫。
- **要寫小工具函式之前先看 `theme.js` 的 `kit:start`～`kit:end`** → 跳脫 `SGT_esc`、搜尋 `SGT_fold`＋`SGT_match`、重新整理後條件還在 `SGT_keep`、複製 `SGT_copy`、圖示網址 `SGT_icon`、寫網址 `SGT_query`、物品與任務連結 `SGT_item`／`SGT_quest`；查最低價 `Universalis.lowest`／`fetchLowest`；職業選單 `OfficialTerms.jobOptions`。不要再各頁寫一份（知識庫 §4.153）。
- **要寫 jsdom 回歸** → `const { JSDOM, VirtualConsole } = await import('./lib/jsdom.mjs')`，不要直接 import `jsdom`（少了上面那些小工具，頁面會整頁掛掉）。
- **要複製文字** → 用 `window.SGT_copy(text)`（在 `theme.js`，回傳 Promise<是否成功>），成功才打 ✓；失敗時它自己會開「請按 Ctrl+C」的視窗。不要直接呼叫 `navigator.clipboard`。
- **要讀商店表** → 用 `scripts/lib/shops.mjs` 的 `loadShops()`（12-26 起內容一律以台服客戶端為準，Teamcraft 只提供店的清單與 NPC，見 `lib/client-shops.mjs` 檔頭；「哪些 NPC 開這間店」走 `lib/shop-keepers.mjs`），別直接讀 `out_data/shops.msgpack`（舊 dump，7.21 後的兌換品不在裡面）或自己抓 Teamcraft `shops.json`。台服店名：**客戶端 SpecialShop／GilShop 優先**、`tw-locales` 的 `shops` 備援（10-11 起，`loadShops()` 內建）。
- **要「依取得方式篩選」而不是「查單一物品的取得方式」** → 那是兩件事：分片層（`data/item-sources/`）按需載入、答得了「這一件哪來的」，但答不了「哪些家具是 NPC 直接買得到的」——後者要把 36,335 件掃一遍。用 `data/item-source-types.json`（類型位元遮罩，差分陣列 gzip 15KB）。**選項名單要從那份檔案自己長出來**，寫死的話新增一種管道會從篩選裡安靜消失。
- **要判斷「這個字串能不能印在畫面上」** → 用 `scripts/lib/tw-text.mjs` 的 `isTw()`，**不要再手寫 `/[一-鿿]/`**（站內曾有 19 份，每一份都有同一個洞：只要字串裡任何一處有漢字就整串放行，所以「コメンデーションクリスタルの取引」這種日文原文會直接上畫面）。`twName()` 用的是寬鬆版 `isTranslated()`——它只擋假名與遊戲內部佔位列，不要求漢字，因為台服真的會顯示 HP／PvP／F.A.T.E. 這類拉丁字串。**`twName()` 回傳有值不等於那是台服名**：上游語系檔的 `shops` 10 筆、`mobs` 89 筆、`statuses` 77 筆是未翻譯的日文。
- **寫搜尋** → `SGT_match(SGT_fold(被查的字), SGT_fold(打的字))`（都在 `theme.js`，每頁同步載入，不用寫後備），不要自己寫 `indexOf`／`includes`。它會把「·」「‧」「・」當成同一個、中間打空白也找得到、打簡體字也找得到（對照表 `assets/js/zh-fold.js`，**只用來比對**）。**不要在頁面裡再抄一份正規式**（`validate-official-terms.mjs` 會抓；知識庫 §4.160）。
- **資料載不到、重新整理後條件還在、篩選列排法、對比、鍵盤** → 都有全站共用的做法，見知識庫 §4.160，不要各頁自己寫。
- **要用台服客戶端的名字** → `scripts/lib/client-names.mjs`：`preferClient(Teamcraft 表, 種類)` 回傳與 `twName()` 相容的表（呼叫端只換一行），`overlayNames()` 給名字不在同一張表的（副本）。**改名時不要做子字串替換**：「船頭」是 NPC 舊名、也是官方地名「船頭小屋」的一部分（知識庫 §4.100-3）。以名稱雜湊出來的 id（glamour 官方套裝）雜湊前要把「・」摺回「·」，不然 id 會換號（§4.100-6）。
- **`ItemSources.getMany()` 回的是 `Map` 不是物件，而且鍵是數字** → 寫成 `map[id]` 會永遠拿到 `undefined`，**而且完全不報錯**——那一欄只是留白，看起來像「本站資料沒收」。正確寫法是 `map.get(+id)`。練級裝備路線第一版就是這樣，分片明明載進來了（log 看得到 `item-sources/18.json`）畫面上卻全空。回歸要驗「取得管道有填上」而不只是「有去載分片」。
- **要在別頁標「這件收藏你有沒有」** → 資料端由建置腳本走 `scripts/lib/collection-owners.mjs` 寫進 `[收藏頁路徑或 sk, 鍵]`（**不要自己抄一份對照表**——副本圖鑑抄過一份，11-30 樂譜頁拿掉 4 件後留下 4 個死連結），前端只用 `assets/js/collection-owned.js` 的 `CollectionOwned.read(sk)`／`snapshot().has(sk, k)` 讀進度（**不要自己 `localStorage.getItem`**，寵物頁存數字、鍵要轉字串）。新頁載了它，**驗那頁的 jsdom 回歸也要 eval 它**（回歸是自己挑檔案載的，漏了會被頁面的 try 吞掉、篩選安靜變 0 筆）；另在 `validate-currency-shop.mjs` ⑦ 的頁面名單登記。已在用的 11 頁：貨幣變現、金碟、市場（用途區＋補收藏＋物品詳情）、副本圖鑑、NPC 商店目錄、FATE、箱子內容、改版內容一覽、揪團刷收藏、支線故事清單、新月島還要打幾場（地圖待辦走 `mark()`，另有自己的回歸）。⚠ **一件道具解鎖好幾格**（只有表情，9 件，例如「演技教材・雀躍」＝雀躍 1～5、「演技教材・看書」＝看書＋認真看書）：共用表的 `key` 只記最後一格（歷來如此），**寫進前端資料用 `ownKey`**（已開放的格只有一格＝字串、好幾格＝陣列；`ownField()` 已改用，12-14 起上面 5 頁的資料都是）、要逐格講清楚的用 `all`（市場頁物品詳情）。前端判斷一律 `snapshot().has(sk, k)` 或 `CollectionOwned.has(set, k)`（陣列＝任何一格標了就算有：用了道具就全部解鎖），**連結一律 `CollectionOwned.firstKey(k)`**——寫 `read(sk).has(String(k))` 或 `encodeURIComponent(k)` 遇到陣列會安靜地算錯、連到不存在的格（`validate-currency-shop` ⑦ 掃 5 頁的原始碼擋這兩種寫法；知識庫 §4.109-5）。
- **要在別頁直接改某本收藏的進度** → 只走 `CollectionOwned.mark(sk, key, on)`（重讀 → 動一格 → 存；存檔壞掉回 `false` 且不覆蓋，要講出來）。鍵用那一頁原本的型別（討伐、採集、釣魚是數字）。回歸要讓**真的追蹤頁**認得那個鍵（知識庫 §4.111）。
- **要印遊戲內時段** → 用 `window-calc.js` 的 `fmtEtHour()`，不要自己接 `':00'`：22 種魚的時段是半點制，會印出「23.5:00」。
- **接了外部資料的座標、掉落之後** → 拿**另一個獨立來源**驗，名字對不代表那一列的其他欄位對（知識庫 §4.110：怪物庫接到別隻怪，半年沒人發現）。覆蓋率低得奇怪時先懷疑接錯。
- **要把取得管道翻成畫面上的字** → 用 `scripts/lib/obtainable.mjs` 的 `convertOm()`＋`normalizeEntries()`。**兩種 skip 集合不要混用**：`SKIP_MARKET`（市場頁湊材料，濾掉製作／秘籍／商城）與 `SKIP_CATALOG`（分片層，製作與商城**是**有效答案）。上游的 `shopName`／NPC 名有 2,444 處是英文，`twOnly` 會擋掉，補得回來的走 `twShop` 解析器。
- **做「下次什麼時候開」的功能** → 用 `assets/js/window-calc.js` 的 `nextWindows()`＋`statusOf()`，鬧鐘用 `assets/js/et-alarm.js`。**不要再寫第二份視窗演算法**。⚠ 2026-10-03 前收斂只做了一半：釣魚頁 `fishStatus()`（卡片／開窗看板／排序／鬧鐘都用它）一直留著頁內自己的演算法，不合併連續符合的天氣段，112 種魚開窗中的剩餘時間被低估，而 `validate-window-calc.mjs` 全綠——它只比「共用模組 vs 重構前抄本」，沒檢查頁面有沒有真的在用。現在兩頁都是薄包裝，那支的 ⑤ 會驗頁面原始碼。改完必跑 `node scripts/validate-window-calc.mjs`（鬧鐘的錯誤是該響沒響，畫面上看不出來）。**呼叫 `alarm.check()` 一定要傳 `openTs`（該窗的真實起點）**——只給 `secsUntilOpen` 的話已開的窗會每 2 分鐘重響一次（10-03 修掉的 bug）。
  **鬧鐘 2026-09-27 才真的接上**：`et-alarm.js` 先前是寫好卻沒有任何頁面載它的死碼，兩頁各自留著自己的實作，而本檔與知識庫都宣稱「已收斂」。現在釣魚／限時採集／天氣三頁都走 `ETAlarm.create()`，改完跑 `node scripts/validate-et-alarm.mjs`——那支的第一組斷言就是「檔案真的被載了，而且沒有人自己再寫一份」。
- **天氣的時間窗不要拿 window-calc 算**（單獨查「下次下雨」時）→ 天氣是 8 ET 小時一段、由雜湊決定，權威是 `assets/js/eorzea-weather.js` 的 `getWeatherAt()`；天氣頁的 `scanWeather()` 是目標搜尋／天氣鏈／我的天氣目標三處共用的那一份。**但把天氣當成條件掛在別的視窗上時走 window-calc**（`spec.weather = {mapId, keys, prevKeys}`，`startHour 0`／`endHour 24` 等於不限時段）。
- **新增或改了「某個系統要先解鎖」的資訊** → 改 `scripts/lib/system-unlock-map.mjs` → `node scripts/build-system-unlocks.mjs`（先 dry-run 看閘門過不過）→ `--apply` → **`node scripts/build-site-index.mjs --apply`**（命令面板吃這份，漏跑會搜不到新系統）→ `validate-data` → `sync-meta --apply`。工具頁的橫幅**不必改頁面**——`assets/js/unlock-banner.js` 認的是 `system-unlocks.json` 的 `tool` 欄位對上網址路徑；新工具頁只要在 `<head>` 加一行 `<script src="../../assets/js/unlock-banner.js"></script>`。
- **改了收藏頁的 `sources`（尤其 `type: "任務"`）** → `node scripts/patch-collection-quest-npc.mjs`（dry-run 看認出幾筆）→ `--apply` → **`node scripts/minify-data.mjs --apply`**（那支寫 pretty JSON）→ `validate-links`（`收藏頁 sources[].at.mapId → maps` 要 0 斷鏈）→ `validate-tracker-pages`。接取點的畫面層是共用的 `CollectionTracker.sourceWhere()`，**各頁不要自己排版**。
- **改了追蹤頁／共用引擎（`assets/js/collection-tracker.js`）** → 12 個追蹤頁全部吃這支，改完務必跑一次 jsdom 回歸（見 [docs/專案慣例與記憶.md](docs/專案慣例與記憶.md) §2.5；本機 headless Chromium 在此環境跑不起來）。
- **新頁有頁尾就要載 `assets/css/common.css`**（`.page-footer`／`.footer-text`／`.container` 都定義在那裡），而且 `<link>` 要排在該頁自己的 `<style>` **之前**——common.css 有 `*`／`body`／`html` 這些全域規則，順序顛倒會把頁面自己的版面壓掉。⚠ **`validate-pages.mjs` 抓不到這個**：沒樣式的頁尾不會溢出、沒有 console error、點擊目標也沒變小，所以 46 頁全綠而畫面是壞的（2026-09-27 實測有 9 頁是這樣）。`validate-links.mjs` 有一條在驗。
- **新增工具頁** → `/spec` 釐清需求 → 實作 → `/qa` → `/ship`。
- **要更新外部來源資料** → `/scrape` 抓取 → 跑 `/scripts` 產生 → `node scripts/validate-data.mjs` → `/verify`。
- **改了幻化配裝圖鑑** → 先讀 [tools/glamour/CLAUDE.md](tools/glamour/CLAUDE.md) → 改碼／改 `data/curated_outfits.json` → `py tools\glamour\scripts\update_all.py local` 重建＋健檢 → `/browse` 驗收。**重建任何一份前端 js 後都會連帶重跑 `build_item_sources.py`**，漏跑不會報錯、只會安靜地退回單一來源。
- **幻化配裝圖鑑抓新投稿（「更新名單」那一輪）** → `py tools\glamour\scripts\pipeline.py all` → `compress_mirapri` → `make_thumbs` → `build_image_tiers`（＋`--drop-jpg`）→ **新圖由 Claude 逐張親讀**（不要跑 ollama 的 `ocr_check` 當真值，準度 58% vs 99%）→ `inject_claude_ocr.py --apply` → `apply_dyes` → `reconstruct_empty` → `build_site` → **`check_duplicates.py`（先看報告，類型 1 再 `--apply`，之後要再跑一次 `build_site`）** → `build_item_sources` → `health_check` → 開頁驗收。稽核**不能省**：09-05 那輪漏跑，8 組英文版重投一路活到 09-15 才被抓到。**每件裝備名一律回查 `ja-items.msgpack`＋`item_fallback_multilang.json`、每個染色對 `dye_names_ja.json`**——`inject_claude_ocr.py` 會強制這件事。英文介面投稿的**染色名是片假名讀回來的英文詞、不是官方英文染劑名**，別直接查 `dye_aliases.json`（知識庫 §4.38）。
- **改了社群配裝的前端資料格式** → 那份是「`item_db.js` 共用裝備字典 ＋ 緊湊編碼」，**格式定義只有 `tools/glamour/scripts/mira_codec.py` 一份**（`build_site.py` 寫，`build_review.py`／`check_duplicates.py`／前端 `rehydrateMirapri()` 讀）。`build_site.py` 每次建置都會把編碼解回來與原始結構完整比對，對不上直接中止——**不要為了讓建置過而拿掉這個閘門**，掉欄位在畫面上完全看不出來（知識庫 §4.35）。
- **在 `tools/glamour/配裝圖片/` 下新增產出目錄** → 先把所有會 `rglob` 圖片的腳本掃一遍。新增卡片層時 `make_thumbs.py`（`EXTS` 含 `.webp`）把它當來源圖、生了 237MB 的「縮圖的縮圖」，`health_check.py` 的覆蓋率分母也多算了 7,060 張，兩邊都不報錯（知識庫 §4.36）。
- **幻化圖鑑的配裝有增減（抓新投稿、改精選、標記移除）** → `build_site.py` 之後接 `node scripts/build-cross-links.mjs --apply`、`sync-meta.mjs --apply`（全站物品小卡的「看玩家怎麼搭」靠它；`update_all.py` 會自己跑，逐步手動跑的那條流程要自己接，漏跑 `validate-cross-links` 會紅）。
- **改了主庫 `data/items.json`（或跑了 `build-items.mjs`）** → 除了 `build-items-lite`／`build-items-market`／**`build-dyes.mjs`（染劑庫，新版本會加新染劑，漏跑會讓時尚品鑑週更直接中止）**，**幻化配裝圖鑑也吃這份**：跑 `py tools\glamour\scripts\update_all.py local` 讓它跟上。社群套裝的裝備名另外吃 `all_outfits_enriched.json` 快取，要一併更新得跑 `py tools\glamour\scripts\pipeline.py enrich`；精選的中文名 `build_site.py` 直接看主庫（12-27 起，不必連網）；日英名、可染、可交易與官方套裝仍來自 `item_fallback_multilang.json`，新版本有新裝備時要跑 `py tools\glamour\scripts\build_item_fallback.py`（連網約 3 分鐘）。**染色對照也吃主庫**：`py tools\glamour\scripts\build_dye_names.py --apply`（白名單／日繁／英文別名三份）——**漏跑不會報錯，新色會被模糊比對指派成最像的舊色**（知識庫 §4.24）。
- **時尚品鑑週更** → `node scripts/build-fashion-report.mjs` → `node scripts/validate-data.mjs` → `node scripts/validate-fashion-render.mjs` → 開頁驗收。**別再手工挑推薦裝**，推薦標準與換週狀態機是程式定的，規格見 [docs/fashion-report-spec.md](docs/fashion-report-spec.md)、操作見 [docs/fashion-report-update-sop.md](docs/fashion-report-update-sop.md)。腳本報「來源尚未換週」是**正常的換週真空期，什麼都不用做**。
- **重建釣魚資料** → `node scripts/build-fishing.mjs` → **必接** `patch-fishing-common.mjs`（補回 ~339 條常駐普通魚，build 只產得出上游的 1110 條）、`patch-fishing-multispot.mjs` 與 `patch-fish-legendary.mjs --apply`。跑完 `validate-links` 的「fishes.spotId → fishing-spots」要是 **0 斷鏈**；**釣場名一律走 `twPlaces` 不可用 OpenCC**（舊版簡轉繁，307 個裡 25 個是錯的，而釣場詳情的 `/coord` 會把錯地名複製進遊戲）。後者漏跑不會報錯，只會安靜地把 30 隻魚皇（釣場之皇）降級成普通魚王——上游沒有這個旗標，名單是我們自己維護的（見知識庫 §4.8）。
- **幻卡少了新卡** → `node scripts/patch-triple-triad-new-cards.mjs`（dry-run 看要補什麼）→ 加 `--apply` → `node scripts/download-triple-triad-images.mjs` 補卡面圖 → `node scripts/patch-triple-triad-source-names.mjs --apply`（補取得方式的繁中名）→ `node scripts/patch-triple-triad-items.mjs --apply` → `node scripts/build-item-sources.mjs --apply` → `node scripts/validate-data.mjs`。**張數不要相信 build 腳本裡的常數**（`build-triple-triad-all.mjs` 寫死 425，7.1 的 10 張新卡就這樣安靜漏掉）；真實張數＝`items.json` 裡 category「九宮幻卡」的道具數。7.1 以後的 sheet 只有 XIVAPI **v2** 有（v1 已停更）。
- **潛水艇的部位名不可以從 `SubmarinePart.Slot` 編號推** → 那個編號與道具順序**完全不一致**，照順序猜會四個部位全錯（船首→Slot 2、艦橋→Slot 3、船體→Slot 0、船尾→Slot 1）。正確關聯是 **`Item.AdditionalData` = SubmarinePart 的 row id**（同幻卡那條，§4.10）；部位名一律取自**道具分類**（`潛水艇組件（船首）`）。**另外不要提供「勾幾個點跑一趟要幾桶」的試算**——那個公式不在遊戲資料裡，算錯會讓人把艇派出去回不來。
- **接外部工具站的 id 之前** → **先用名稱對一次再接**。幻卡舊資料的 `instanceId` 是 Garland 自家 id，182 個裡 64 個「剛好」也是 `dungeons.json` 的有效 key，但其中 **151 個對到的是錯的副本**（知識庫 §4.10）。同一個坑在 mapId 已經踩過一次。
- **看到收藏頁某筆「沒有取得方式」** → 先確認**它在遊戲裡是不是真的存在**。坐騎有 4 筆是 `Mount.Order === -1` 的內部列（玩家拿不到、其中 3 筆還是重複），補 sources 是補錯方向（知識庫 §4.11）。寵物則是「一件道具、幾種外觀」：光之戰偶 68–70、袖珍盟主 72–74 是道具解鎖那一列（客戶端 `Companion.Model` = 0）召喚出來的外觀，登記在 `scripts/lib/companion-variants.mjs`，`build-minions.mjs` 排除並斷言、`validate-data` 防回歸（12-01）。
- **要重跑任何 `build-*.mjs` 之前** → 先確認那份 JSON 裡**每個 `kind`／區塊都有腳本會產生**。`squadron.json` 的 60 筆隊員曾經只存在於 JSON、沒有腳本產它，重跑會安靜洗掉（知識庫 §4.19）。最快的檢查＝跑完跟舊檔 diff 一次。
- **要加頁內快捷鍵** → 登記到 `window.SGT_SHORTCUTS`（在 `assets/js/nav.js`，全站都載得到），**不要自己掛 `document.keydown`**——那會繞過「輸入框裡不攔」「彈窗開著不攔」「修飾鍵不攔」三道守門，而且 `?` 說明浮層列不出你的鍵。**時序陷阱**：nav.js 是 `defer` 載的，追蹤頁的 `init()` 是 inline 同步跑的，登記時 `SGT_SHORTCUTS` 常常還不存在 → 推進 `window.SGT_SHORTCUTS_PENDING`，nav.js 自己會吸乾。改完跑 `node scripts/validate-shortcuts.mjs`。
- **跑 `download-dungeon-images.mjs` 之後一定要接 `minify-data.mjs --apply`** → 那支會**把 `dungeons.json` 整份改寫成 pretty JSON**（303KB → 426KB），而且會把 `image` 改寫成本地 `.webp` 路徑。它不會提醒你，`validate-data` 也不會報——只有檔案大小看得出來。順序：`patch-dungeon-details.mjs --apply` → `download-dungeon-images.mjs` → `minify-data.mjs --apply` → `sync-meta.mjs --apply`。
- **要讓使用者「一鍵覆寫同一個備份檔」** → File System Access 的 `FileSystemFileHandle` 可以結構化複製，**存 IndexedDB**（`localStorage` 只吃字串，`JSON.stringify(handle)` 得到 `{}`，下次讀回來是個沒有 `createWritable` 的空物件，**執行到寫入那一刻才爆**）。三條：①**`requestPermission()` 必須在使用者手勢裡呼叫**，開頁時只能 `queryPermission`，放錯位置會被瀏覽器擋掉而且不報錯 ②**不支援的瀏覽器整顆鈕不要長出來**（Firefox／Safari 都沒有這個 API）③沒取得權限時要講出來，不可以靜默失敗。首頁的實作見「進度備份」區，回歸 `validate-backup-file.mjs`。
- **新頁要存 localStorage** → key 一律 `ffxiv_` 開頭，否則首頁全站備份掃不到、使用者的資料備份不出去也不會有提示（知識庫 §2.3）。市場頁 2026-08-10 才從 `sgt-market-*` 補救回來，**改名要留一次性遷移、且不要刪舊 key**。
- **多角色設定檔的 key 分類是「白名單反轉」** → `assets/js/profiles.js` 預設把**每個 `ffxiv_*` key 都當成角色態**，只有明列在 `SHARED` 裡的才算共用偏好。**不要反過來做**——反過來的話，日後新增一個忘了登記的進度 key，兩隻角色會共用同一份進度，那是**靜默的資料損壞**。這樣做的話分類錯的代價只是「某個偏好不跟著角色走」，看得見也改得回來。切換時**只覆蓋不刪**（目標設定檔沒有的 key 保持原樣），而且**存不進去就不切**（配額爆了硬切會遺失資料）。
- **改了製作模擬器（`tools/crafting-sim/`）** → 改完 `craft-engine.js`、`craft-solver.js` 或 `data/craft-actions.json` **必跑 `node scripts/validate-craft-sim.mjs`**（Teamcraft 官方測試案例＋內建範本＋自動求解，104 項）。製作公式的取整點很多，差一個 `Math.floor` 在高階配方上差幾百品質、**畫面上完全看不出來**。規則出處、兩處刻意與 Teamcraft 不同的地方、範本怎麼解出來的、求解器為什麼只用「不靠運氣」的技能，見 [docs/crafting-sim.md](docs/crafting-sim.md)。**作業／品質的封頂只做在畫面上**（引擎要跟 Teamcraft 的期望值逐值對得上）。
- **要算「買 N 個多少錢」** → 一律用 `Universalis.fillQuote()` 逐筆吃掉掛單，**絕不可用「最低價 × N」**。最便宜那筆常常只有 1～3 個，乘法會系統性低估、且低估幅度隨數量放大（知識庫 §3.14）。
- **做「幾步才做得到」的東西（園藝配種、長鏈製作）** → **要算最短路徑，不要列配方**。列一層等於把問題丟回給使用者。園藝的成本模型＝`cost(種子)=0 若可直接買／採；否則 min over 配方 of max(cost(本),cost(鄰)) + 本株作物時數`，**用定點迭代不要用遞迴 memo**（配種關係有環，遞迴會把 `Infinity` 記進 memo 害整條鏈變無解）。另外「直接可得」**不能認市場板**——它對每個種子都成立，認了整棵樹會縮成一層。機制與出處見 [docs/gardening-rules.md](docs/gardening-rules.md)。
- **主線章節的順序是 `JournalGenre` 的 row id，不是 `SortKey`** → `SortKey` **只在章節內有意義**，拿來跨章排會排出「第七星曆在新生艾奧傑亞前面」（新生第一個任務的 SortKey 是 2、其餘章節都是 1）。row id 剛好就是劇情順序：1 新生 → 2 第七星曆 → 3 蒼天 → … → 14 黃金終章。**判斷「哪些算主線」也不要用 genre id 白名單**——用 `JournalSection` 的名稱以 `Main Scenario` 開頭，不然改版新增章節會安靜漏掉。
- **要查一張 XIVAPI sheet 存不存在** → 打 **`/api/sheet` 拿全表清單**，**不要用取某一列（`/api/sheet/<name>/1`）來試**——很多表的 row id 不從 1 開始（`CraftLeve` 從 917504、`CollectablesShop` 從 3866624），取 row 1 會 404 而讓你誤判成「這張表不存在」。這個誤判差點讓 `leve-calculator` 與 `collectables-scrip-table` 兩案一起被錯誤放棄（知識庫 §4.81）。
- **部族（蠻族）名取自台服客戶端 `BeastTribe`**（2026-10-10 起；09-27 曾以為沒有台服來源、改用貨幣道具名標示）→ 欄名位移：名稱在標 `Adjective` 的欄、貨幣道具 id 在標 `DisplayOrder` 的欄，**以貨幣欄逐列對位，對不上就中止**。⚠ **不要接 Teamcraft 的 `tw-locales.tribes`**（`tw/tw-tribes.json`，16 筆）：那是**玩家種族**（中原之民＝Midlander），**而它的 row id 恰好與 `BeastTribe` 的前 16 列對得上**——照 id 接會得到 16 個看起來很正常但全錯的名字（同 §4.10）。`BeastTribe.IntersocietalQuest` 是整個資料片共用的盟友任務（蒼天三族都指向「伊修加爾德的盟友們」）。另外：**`BeastTribe.MinLevel` 有 11 列是 0**，等級要取任務的 `ClassJobLevel`；**第 8 階「盟友」的 `RequiredReputation` 是 0**（它要先做完盟友部族任務），資料裡要寫 null，照抄 0 會讓試算算出「立刻就到」。
- **要拿禁忌鑲嵌的成功率** → 用 `data/materia.json` 的 `tiers`（來源 XIVAPI `MateriaGrade`，**12 列正好一階一列**）。⚠ XIVAPI 另有一張 `MateriaJoinRate`，欄位名幾乎一樣但**只有 10 列**，與 12 階對不起來——**別用那張**。「雙數階只能鑲第一個禁忌孔」這條規則**不要自己寫**：資料裡第 2–4 孔本來就是 0，讓 0 自己說話。`MateriaGrade.ReturnRate`（100／80／40）意義查不出來，**刻意不收也不顯示**。
- **要拿 `exploration-log.json` 的時間窗** → **`timeEnd` 是「含該小時」**：`17–17` 代表 17:00–17:59（見 `collections/exploration-log/index.html` 的 `fmtTime()`）。`window-calc` 的 `endHour` 是開區間，所以要 **+1** 再傳。直接傳的話 `17–17` 變成零長度視窗（會算出「開著但剩 272 小時」這種鬼東西）、`8–11` 每次少算一小時，**兩種都不報錯**。同理 `gathering.json` 的 `duration` 單位是 **ET 分鐘**（120／180／240），不是小時。
- **`data/*.json` 是 network-first、最多等 1.5 秒（`sw.js` 的 `DATA_WAIT_MS`），等不到才先用快取**（2026-12-20 起；先前是 stale-while-revalidate）→ 平常部署後直接拿到新資料、不會跳提示；只有「網路太慢、先給了舊的，而且背景下載完**內容真的不同**」才 `postMessage({type:"sgt-data-updated"})` 給那一頁，`theme.js` 長一條常駐提示「資料已更新 ↻ 重新整理」。⚠ **不可以拿 ETag／Last-Modified 判斷有沒有變**：GitHub Pages 的 ETag 是「部署時間-檔案大小」，**每次部署全站的檔都會換**（時尚品鑑週更也算一次部署）——09-27～12-20 就是比 ETag，所以每次部署後每一頁都要使用者按一次重新整理（知識庫 §4.90）。**不自動重整**（正在填表的人會被惱到）。要做常駐＋帶動作鈕的提示用 `Toast.action(msg, {label, onClick, key})`，別再開第四種飄浮物。
- **動到 PWA（manifest／圖示／安裝）** → 三件事很容易各自看起來沒問題卻裝不起來，而且**全都不報錯**：①**頁面要有 `<link rel="manifest">`**——本站沒有任何一頁的 HTML 寫它，是 `theme.js` 執行期注入的，所以 grep HTML 會以為沒有 ②**Android 的安裝橫幅要 192／512 的 PNG**，只掛 SVG（`sizes:"any"`）時桌面 Chrome 吃得下但手機不出現提示 ③**iOS 的 `apple-touch-icon` 不吃 SVG**，指向 SVG 時 Safari 直接忽略、「加入主畫面」拿到的是網頁截圖。maskable 圖示要**另外畫**（縮到 80% 置中），拿原圖兼任會被 Android 裁掉外圈、變成圓角裡再一個圓角。改完跑 `node scripts/validate-pwa.mjs`。
- **要做「某種收藏」的新頁，但那張 sheet 沒有 Name 欄** → 走坐騎那套已驗證的路子：XIVAPI search API 查 `Item.ItemAction.Action=<N>`，`ItemAction.Data[0]` 就是收藏 id，名字一律取自解鎖道具的 `items.json` 繁中名。**Action id 不要用猜的**——把整張 `ItemAction` 抓下來依 Action 分組，挑「筆數與該 sheet 列數相近、且 `Data[0]` 全落在 1..N」的那個，再逐件對名字確認（時尚配飾＝20086，坐騎笛＝1322）。
- **幻卡的 `NPC牌組` 不是取得管道** → 「對局時對手手上會有這張卡」≠「打贏就拿得到」。真正的取得管道是 `NPC對戰`（`ItemPossibleReward`），258 筆／233 張卡；`NPC牌組` 有 944 筆。兩者 2026-09-23 才拆開，**先前 938 筆「NPC對戰」有 99.6% 其實是牌組**。做任何「我缺的卡去哪拿」的功能都只能認 `NPC對戰`，混進牌組會叫使用者跑一堆白跑的路。判別：牌組有 `slot`（固定／隨機），對戰有 `fee` 與 `rules`。
- **做「會一邊操作一邊看」的清單** → **排序鍵不可以是會變的值**。市場頁的製作計畫原本依金額排，重新查價／改數量／按一次「✓ 已有」就整份洗牌，剛在看的那列跑掉了；改成依**物品 ID 遞增**（順序永遠一樣，且 FFXIV 的 id 大致依資料片遞增、同階材料自然聚在一起）。**不要為此開排序選單**，但要用表頭 `title` 說明依據；欄位不可點就**不要掛 `aria-sort`**（知識庫 §3.19）。
- **要量版面／水平溢出／console error** → 用 headless **Edge** ＋ CDP（本機 Chromium 起不來，Node 24 有原生 WebSocket 故不必裝 puppeteer）。**`setDeviceMetricsOverride` 要 `mobile:false`**，傳路徑參數要 `MSYS_NO_PATHCONV=1`（知識庫 §3.5）。jsdom 只驗得了 DOM 結構，量不了版面。
- **升台服版本**（2026-10-10 升 7.25 實跑定案；**2026-11-17 升 7.3 時客戶端解包比 Teamcraft 晚出，另一條路寫在知識庫 §4.5「客戶端解包落後、Teamcraft 先出時」與「客戶端解包追上之後」**，**完整步驟在知識庫 §4.5**，這裡只列骨架）→ **先確認台服真的在哪一版**：看官方[更新筆記索引](https://www.ffxiv.com.tw/web/special/patchnote_log/)＋台服客戶端解包 `thewakingsands/ffxiv-datamining-tc` 的最新 commit（訊息即客戶端版本）。⚠ **不要再拿 Teamcraft `tw/tw-items.json` 對 `patch-content` 反推**——Teamcraft 落後時它不報錯、只給舊答案（停在 7.2，站上因此落後 7.25 三週）。骨架：`build-tw-items-msgpack.mjs`（**預設 `--source=client`**，先 dry-run）→ `build-items.mjs` → `patch-backfill-all.mjs --apply` → 在 `scripts/lib/tw-releases.mjs` 登記新版的兩個客戶端 sha → `patch-tw-release.mjs --build` → `--apply`（**把全球標成下一版的台服新東西重標回台服版**——Teamcraft 全球版本表常沒有台服的小版號）→ **`check-gate-release.mjs --to <版>` 必須 exit 0** → `patch-backfill` 三支＋`backfill-sources`（gamePatch 由它寫；**TW_PATCH 10-11 起自動取台服版本清單最後一筆，不必再改**）＋改 `assets/js/patch-gate.js` 的 `FALLBACK_PATCH`（前端唯一寫死的版本號，`validate-data` 會擋不一致）→ 名稱三支（`patch-tw-names`／`patch-names-follow-items`／`patch-collection-names-client`）→ 收藏（**樂譜與髮型沒有建置腳本**，走兩支 `add-missing`；幻卡、時尚配飾、成就、新條目取得方式 `patch-collection-client-shops`、部族）→ 衍生檔（**別漏 `build-obtainable.mjs`**，它從 06-08 到 10-10 都沒人跑，1,390 件物品的取得管道因此缺了兩個月）＋`build-dyes.mjs` → `check-stale-names.mjs` 掃舊名 → `build-collectable-items`、`build-treasure-maps`、`patch-fishing-common`、`patch-collection-prices`、`build-weapon-photos --refresh`、`build-cross-links` → **`check-rebuild.mjs` 必須 exit 0（抓漏跑的）** → `minify-data`／`sync-meta` → 全部回歸＋`validate-pages` → 動過 `assets/` 再 `bump-sw-version.mjs` → commit。**版本號改了但沒刷新繁中名快照＝把英文名放行到前端**。

---

## Skill routing

當使用者的請求對得上某個可用技能時，以 Skill 工具叫用它。**只路由到本 session 的 available-skills 清單裡的技能**；快速問答或小範圍改動就直接做，不要繞技能。

本段是 gstack 的通用路由表；**本專案的細部對應（哪一頁改完要跑哪支回歸、什麼情況用 `/browse`）在上面的「gstack 使用情境」與「本站常見工作流建議」，那兩段優先**。三條專案層的覆寫：

- **碰到「畫面」的任何任務**（版面、間距、配色、字體排印、無障礙、動效、圖表）→ **一律先叫 `ui-ux-pro-max` 取得設計依據再動手**，之後才用 `/design-review` 驗收。
- **`/code-review ultra`（即 ultrareview）由使用者觸發且計費，Claude 不能自行啟動**，不要嘗試用 Bash 或其他方式叫起來。
- **`/ship`、`/steward` 只有使用者親自輸入那一行才算數**，Claude 不主動叫用；要用請提示使用者自己打。

Key routing rules:
- Product ideas/brainstorming → invoke /office-hours
- Strategy/scope → invoke /plan-ceo-review
- Architecture → invoke /plan-eng-review
- Design system/plan review → invoke /design-consultation or /plan-design-review
- Full review pipeline → invoke /autoplan
- Bugs/errors → invoke /investigate
- QA/testing site behavior → invoke /qa or /qa-only
- Code review/diff check → invoke /review
- Visual polish → invoke /design-review
- Ship/deploy/PR → invoke /ship or /land-and-deploy
- Save progress → invoke /context-save
- Resume context → invoke /context-restore
- Author a backlog-ready spec/issue → invoke /spec
