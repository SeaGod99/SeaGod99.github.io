# 深連結規約

站上有 30 個工具，其中 9 處會把狀態寫進網址。這份文件記錄**每個參數叫什麼、代表什麼**，
以及新頁面該怎麼取名，免得下一個功能又自創一套。

> 2026-09-25 建立。當時的實況是：搜尋大家都用 `q`（好），但分頁有的用 `?t=` 有的用 `#craft`，
> 而 `?c=` 在貨幣變現頁是「貨幣」、在雇員探險頁是「職業分類」——同一個字母兩種意思。

---

## 1. 通用參數（新頁面請優先沿用這些名字）

| 參數 | 意義 | 用在哪 |
|------|------|--------|
| `q` | 搜尋關鍵字 | 收藏追蹤引擎（13 頁）、季節活動商店、無人島 |
| `own` | 擁有狀態篩選（`all`／`owned`／`missing`） | 收藏追蹤引擎 |
| `sort` | 排序鍵 | 收藏追蹤引擎、無人島 |
| `f_<篩選 id>` | 某一組標籤篩選的選中值 | 收藏追蹤引擎 |
| `p` | 分頁頁碼（**1-based**，給人看的） | 收藏追蹤引擎（有 `pageSize` 的頁） |
| `id` | **連到特定一筆**（見下方 §2） | 收藏追蹤引擎 |
| `scope` | 市場查價範圍（`dc` 或伺服器 id） | 貨幣變現、雇員探險 |
| `tab` / `t` | 分頁 | 見下方 §3 的現況 |

**取名原則**：能沿用就沿用；真的要新參數就取**在該頁讀得懂**的短名，
並回來補進這張表。不要用單字母表示「某種東西的 id」——`c` 已經被兩種意思用掉了。

---

## 2. `?id=` ——「連到特定一筆」（收藏追蹤引擎，14 頁；2026-10-03 加成就追蹤 `/collections/achievements/?id=id%3A<成就 id>`）

`/collections/mounts/?id=id%3A123` 會開啟坐騎頁、**自動翻到那一筆所在的分頁**、捲到它、閃兩秒。

- 值是**該頁 `keyOf` 的輸出**，不是物品 id。多數頁是 `'id:<id>'`，
  **寵物頁是純數字**（沿用舊存檔格式，§2.5 的相容性鐵則，不能改）。
  要產生連結的人請從該頁的資料算出 keyOf，或直接用本站的全站搜尋（它已經處理好）。
- 它是**一次性的導覽意圖**，不是頁面狀態：捲到之後就從網址移除。
  留著的話使用者每次改篩選都會被拉回那一筆。
- 對不到任何一筆（被篩掉、或根本不存在）就**安靜放棄**，不報錯也不清篩選。
- 與 `q`／`own`／`sort`／`f_*`／`p` 可以並存；`?id=` 只負責捲，不會動篩選。

實作在 `assets/js/collection-tracker.js` 的 `focusCard()`。

目前的產生方之一：成就追蹤頁的物品獎勵若是收藏道具（坐騎笛、寵物、樂譜…72 個），直接連到該收藏頁的 `?id=`
（key 由 `scripts/build-achievements.mjs` 依各頁 keyOf 算好寫進資料，`validate-achievements.mjs` 逐條驗得到）。

### 2.2 `#craft=` ——「帶一份材料清單過去」

`/tools/market/#craft=5057:3,5056:1` 會開市場頁的製作分頁，並把那兩件材料照數量加進清單。

- 值是 `<物品 id>:<數量>` 用逗號串起來；數量省略視為 1。
- 走市場頁的 `addManyToCraft()`——**上限（`MAX_CRAFT_ITEMS`，12-26 起 100 件）與同物品合併的規則只有 `putCraft()` 那一份**，
  產生連結的一方不要自己先去重或截斷。
- 查不到的 id（台服未開放或打錯）**安靜略過**，其餘照加，並提示略過了幾件。
- 也收 `?craft=` 查詢字串別名（同 §3 市場頁那列的說明）。

- 加上 `?view=simple|tree|route` 可指定開在哪個檢視（簡易清單／樹狀分析／自採路線），只影響這一次，不改使用者平常的選擇。
  例：`/tools/market/?view=route#craft=35383:1`。

目前的產生方：製作模擬器 HQ 材料區的「💰 帶這些材料去市場頁算成本」（帶材料）與「🧭 看材料去哪採」（帶成品、開路線）。
數量用**總需求量**不是 HQ 欄位的輸入值——要查的是「做這一個總共要買幾個」。

### 2.1 系統解鎖索引的 `?id=`

`/tools/unlock-index/?id=sys:gold-saucer`／`?id=job:PLD` 用的是**同一套語意**
（捲到、閃兩秒、用完從網址移除、對不到就安靜放棄），但那頁不吃收藏引擎，
所以值是自己的命名空間：`sys:<系統 key>` 或 `job:<職業縮寫>`，
對應卡片上的 `data-key`。

產生連結的兩個地方**都不要自己拼字串**：

- 命令面板：`data/site-index.json` 的「系統解鎖」「職業行會」兩類已經帶好 key
  （`scripts/build-site-index.mjs` 產生）。
- 工具頁解鎖橫幅：`assets/js/unlock-banner.js` 從 `system-unlocks.json` 直接取 `key`。

兩邊都走 `encodeURIComponent('sys:' + key)`，產出的網址完全一樣（冒號會編成 `%3A`）。
`validate-tracker-pages.mjs` 之外另有一支 jsdom 回歸驗「site-index 的 key 全部對得上卡片」——
對不上的話命令面板會安靜地捲不到東西，畫面上完全看不出來。

**深連結不是 `?id=` 的頁**（2026-11-24 起進命令面板：貨幣變現 `?c=`、部族聲望 `?tribe=`、NPC 商店目錄 `?m=&q=`；
11-30 再加技能辭典 `?q=`（只有 PvP 版的名字另帶 `pvp=pvp`）與天氣預報 `?zone=`；12-14 再加無人島動物 `?t=an&an=`；12-26 再加地圖待辦 `?m=`、狩獵目標 `?m=&r=`）：
`site-index.json` 的類別帶 `qs: true`，key 存**未編碼**的查詢字串（`m=3&q=喬納森`），面板用 `URLSearchParams` 編碼後整串接在 `?` 後面。
這樣**目標頁一個都不用改**、也不必為了面板硬加 `?id=` 別名。值裡不能有 `& = + % #`（建置時會中止）。回歸在 `validate-shortcuts.mjs`。

---

## 3. 各頁現況

| 頁面 | 參數 | 備註 |
|------|------|------|
| 收藏追蹤（13 頁） | `q` `own` `sort` `f_<id>` `p` `id` | 引擎統一提供，各頁不必自己寫 |
| 市場查價 `/tools/market/` | `#item=<id>` `#node=<id>` `#craft` `#craft=<id>:<數量>,…` `#profit` `#lists` `#collect`<br>別名：`?item=<id>` `?tab=<分頁>` `?craft=<id>:<數量>,…`；`?view=simple\|tree\|route` 指定製作清單的檢視 | **內部導覽用 hash**（歷史因素，與上一頁／下一頁的狀態機綁在一起）；<br>外部連進來兩種都收 |
| 製作理符 `/tools/leves/` | `job`＝職業名、`lv`、`to`＝目標等級、`xp`＝這一級已有經驗、`b`＝經驗加成 %、`by=item`、`m=all`、`s` | 沒給 `job`／`lv` 就用記錄的。市場頁「製作理符」用途連 `?job=&lv=` |
| 料理・藥品 `/tools/food/` | `k=med`＝藥品、`u`＝用途（`craft`／`gather`／`other`／`exp`）、`s`＝屬性 id（逗號分隔，**順序＝排序先後**）、`q=nq`、`o=price`、`scope`、`n`＝名稱 | 只給 `s` 時用途跟著屬性走。使用者的數值存 `ffxiv_food_stats`（`craft`／`gather`＝改用哪一頁的），不寫網址 |
| 同外觀 `/tools/look-alikes/` | `id`＝物品 id、`q`、`job`＝職業縮寫、`mk=1`＝市場板有的、`dye=1`＝能染的、`cat`＝部位（沒選裝備時） | 幻化配裝圖鑑的裝備列連 `?id=`；`q` 與 `id` 同時給時看 `q` |
| 隨機任務 `/tools/roulettes/` | `r`＝隨機任務 id、`left=1`＝只看沒解鎖的 | 已解鎖的副本存 `ffxiv_duty_unlocked`，等級跟著選的職業或手填，都不寫網址 |
| 一個人能打的副本 `/tools/solo-duties/` | `s=all`＝所有迷宮和討伐戰（不帶＝主線會遇到的）、`f=npc`／`real`、`old=1`＝主線做過的也列 | 主線進度讀 `ffxiv_msq_at`（只讀）；等級跟著選的職業或手填，不寫網址 |
| 揪團刷收藏 `/tools/group-farm/` | `#c=<代碼>,<代碼>…` | 放在 `#` 後面，代碼不會送到伺服器。打開時先問要不要加，加完就把網址清掉 |
| 文字指令 `/tools/text-commands/` | `q`、`c`＝分類序號（`p`＝代名詞）、`id`＝指令 id（展開那一個） | |
| 製作筆記 `/tools/crafting-log/` | `job`＝職業 id（8–15）、`page`＝頁 id、`left=1`＝只看沒做過的、`q` | 不認得的退回第一頁。進度存 `ffxiv_crafting_log` |
| FATE `/tools/fates/` | `m`＝地圖 mapId、`id`＝FATE id（攤開那張圖並標出來）、`lv`＝等級、`q`、`k`＝種類（`S` 討伐・`N` 頭目・`G` 收集・`D` 防衛・`E` 護送・`X` 其他，可連寫） | `id` 優先於 `m`。`lv` 只有手填的才寫進網址，跟著職業的不寫。同一隻頭目有好幾個出現點時只有第一個 id 認得 |
| 藍色任務 `/tools/blue-quests/` | `st`＝狀態（`now` 現在能接／`chain` 差前置／`msq` 差主線／`done` 做完／`all`）、`k`＝解鎖種類、`s`＝分組（`lv` 等級／`place` 地區）、`q` | 做完的任務存 `ffxiv_blue_quests` |
| 採集點加成 `/tools/gathering-bonus/` | `lv`＝等級段上限（100…50，`0`＝全部）、`j`＝0 採掘師／1 園藝師、`t`＝`n` 常駐／`l` 限時、`q` | 沒給 `lv` 就照記錄的採掘師／園藝師等級挑。數值存 `ffxiv_gather_stats`＝`{g,p,gp}`，配裝計算頁也會寫（另帶 `raw`＝沒吃料理的） |
| 配裝計算 `/tools/gear-calc/` | `j`＝職業序（0 木工師…10 漁師）、`s`＝整套配裝的一行字（格式在 `engine.js` 的 `encode()`）、`add`＝裝備 id（放進自己存的那一套，先不存） | 開分享連結不會動到自己的存檔 `ffxiv_gearcalc`，改了才存 |
| 箱子內容 `/tools/containers/` | `k`＝種類（`map`／`triad`／`maze`／`field`／`gift`／`gear`）、`q`、`m=1`＝只看還有缺的收藏、`id`＝箱子的物品 id（展開） | |
| 傢俱圖鑑 `/tools/furniture/` | `a`＝分區（0–7、`fish`、`list`）、`s`＝細分類、`g`＝取得方式、`d=1` 可染色、`m=1` 可上市、`q`、`id`＝打開哪一件 | 清單存 `ffxiv_furniture_list` |
| 陸行鳥染色 `/tools/chocobo-dye/` | `to`、`from`＝顏色（Stain）id | 沒給 `from` 就是陸行鳥黃 |
| NPC 服裝 `/tools/npc-outfits/` | `n`＝NPC 名字、`item`＝裝備 id（反查誰在穿）、`q`、`m`＝地圖、`full=1`＝只列整套都拿得到的 | |
| 小地名與傳送點 `/tools/places/` | `m`＝地圖 mapId、`p=X,Y`＝標出這個座標並找最近的傳送點、`q` | 別頁要「在地圖上看」就連這裡 |
| 戰鬥職業任務 `/tools/job-quests/` | `j`＝職業縮寫 | 等級存 `ffxiv_job_quests`（全站共用的職業等級，知識庫 §4.140）；同時讀主線與藍色任務的進度 |
| 改版內容 `/tools/patch-contents/` | `v`＝版本（沒給就是最新版）、`miss=1`＝收藏品只列還沒有的 | |
| 裝備查詢 `/tools/gear-finder/` | `j`＝職業縮寫、`s`＝部位、`q`、`lv`／`il`＝`起-迄`、`st`＝要有的數值（BaseParam id，逗號分隔）、`src`＝取得方式、`o`＝排序、`nq=1`、`c`＝比較的物品 id（第一件是基準）、`view=cmp` | 例：`?c=46553,46630&view=cmp` |
| 神典石計畫 `/tools/tome-plan/` | `t`＝1 詩學／2 天道／3 數理、`j`＝職業縮寫、`q` | 計畫存 `ffxiv_tome_plan`，網址不帶計畫 |
| 貨幣變現 `/tools/gc-exchange/` | `c`＝貨幣 id、`scope` | |
| 雇員探險 `/tools/ventures/` | `c`＝職業分類 id、`lv`、`s`＝識別力／裝等、`scope` | ⚠ 這裡的 `c` 與貨幣變現的 `c` 不同義 |
| 季節活動商店 `/tools/seasonal-shop/` | `t`＝分頁（`salvager`／`currency`）、`g`＝分組名、`q` | |
| 無人島 `/tools/island/` | `t` `h` `theme` `sort` `now` `star` `size` `drop` `asort` `m` `layer` `tool` `q`；只讀：`an`＝動物名 | 四個分頁各有自己的狀態。動物分頁 `now=1` 只看現在出現、`star=1` 只看 ⭐ 追蹤（12-13）。`?t=an&an=<動物名>` 是「現在能做什麼」與命令面板（12-14 起）連過來用的：填進搜尋框，之後就是一般的 `q`。有搜尋字時名稱或舊名完全相同的排第一 |
| 副本圖鑑 `/tools/duty-codex/` | `q`、`t`＝類型、`e`＝資料片、`lv`、`c`＝收藏（`has` 有收藏品掉落／`need` 還有我沒收的）、`id`＝`duty:<副本 id>` | `?id=` 只列那一個副本，會清掉其他篩選 |
| 地圖待辦 `/tools/zone/` | `m`＝地圖 mapId | 不帶＝地圖清單；沒有資料的 `m` 退回清單。命令面板的「地圖待辦」帶 `?m=`。「只列還缺的」等偏好存 `ffxiv_zone_prefs`，不寫網址 |
| 狩獵目標 `/tools/hunts/` | `m`＝地圖 mapId、`r`＝階級（`S`／`A`／`B`）、`t=bill`＝通緝令分頁 | 不帶＝地圖清單；不認得的 `m` 退回清單、不認得的 `r` 當成全部。命令面板的「狩獵目標」帶 `?m=&r=`。加入的通緝令存 `ffxiv_hunts_bills`，不寫網址 |
| NPC 商店目錄 `/tools/npc-shops/` | `m`＝地圖 mapId、`q`、`c`＝收藏（`has`／`need`，同副本圖鑑） | 命令面板的「商店 NPC」帶 `?m=&q=`（§2 的 qs 類別） |
| 製作模擬器 `/tools/crafting-sim/` | `#r=<recipeId>` | 市場頁的「🔨 試做」連這裡 |
| 園藝配種 `/tools/gardening/` | hash 帶目標作物 | |
| 系統解鎖索引 `/tools/unlock-index/` | `t`＝分頁（`sys`／`job`）、`f`＝篩選、`q`、`id`＝`sys:`／`job:`（見 §2.1）| `?id=` 自己說得出屬於哪個分頁，不必再帶 `t=` |
| 主線進度 `/tools/msq/` | `id`＝主線任務 id | 解鎖索引的主線任務連這裡。**只顯示「在哪一章的第幾個、離你還差幾個」，不改使用者的進度**（連過來的人不一定做到那裡）|
| 任務查詢 `/tools/quest-finder/` | `q`、`e`＝資料片 id、`id`＝任務 id | `?id=` 只列那一筆並展開；使用者一打字就解除。命令面板的「任務」連這裡。前置任務在頁內切換，不重新載入 |
| 天氣預報 `/tools/weather/` | `zone`＝地圖 mapId、`w`＝天氣鍵（逗號分隔）| 釣魚頁詳情的「🔭 下次什麼時候」連這裡。**只寫「看哪張圖／找哪些天氣」**，分頁與捲動位置不寫。`zone` 只認頁內 `GROUPS` 的 71 張圖（命令面板的「天氣」類別就是照那份產的）|
| 技能辭典 `/tools/action-codex/` | `k`＝檢視（`traits`／`statuses`／`combo`／`path`）、`q`、`job`、`lv`、`pvp`（`pvp`／`all`；不帶＝只看 PvE）| 巨集轉譯與命令面板連這裡。`q` 也比對說明，所以**名稱完全相同的排最前面**（11-30 起）|
| 幻化圖鑑 `/tools/glamour/` | `v`＝檢視、以及色系／來源等篩選 | 子專案，慣例與主站不同 |

---

**頁跟頁互連（12-26 起）**：同一張地圖、同一件物品、同一個任務要連到別頁時，放 `<nav class="xl" data-xl="map|item|quest|job" data-id="…" data-here="…" data-name="…">` 並載 `assets/js/cross-links.js`，它用的就是上表的參數。**改了某頁的參數名，要一起改 `cross-links.js` 的網址**（`validate-cross-links.mjs` 會驗）。

**帶一整份名稱清單到市場頁**：寫 `sessionStorage['ffxiv_market_paste']`（一行一件）再前往 `/tools/market/?tab=craft`；那邊填進「貼一份物品清單」、不自動加入，用一次就清掉。已經有物品 id 的照舊用 `#craft=`。

---

## 4. 寫新頁面時的三條

1. **先讀網址再 `replaceState`**（§3.17）。順序顛倒的話 hash 會被自己洗掉——
   市場頁踩過，見 `market.js` 的 `pendingHash` 註解。
2. **只把「使用者會想分享的狀態」寫進網址**。展開／收合、hover、暫存輸入不要寫。
3. **回來補這張表。** 這份文件的價值在於「新人寫第 31 個工具時會先看一眼」，
   沒補的話下次又會冒出第三種分頁寫法。
