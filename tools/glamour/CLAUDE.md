# FF14 時尚配裝專案說明

本文件說明新增套裝圖片後，如何更新 `data/curated_outfits.json` 並重建網頁資料的完整流程。

---

## ⚠ 資料來源：一律走 repo 主庫（2026-07-28 改）

本圖鑑**不再自帶資料庫**。舊的 `資料來源/`（104MB，來自 cycleapple/ffxiv-item-search-tc）
已整個移除，所有腳本改由 [`scripts/maindb.py`](scripts/maindb.py) 讀 repo 主庫的
`data/` 與 `out_data/`。

**為什麼要改**（稽核結論）：那份快照有 45.6MB 與 `out_data/` 位元組完全相同（純重複），
而且比主庫舊一個月、少 590 筆 7.1/7.2 道具（含 6 個幻化套裝箱）；更嚴重的是 588 筆同 id
名稱不同，以 Teamcraft 台服 `tw-items` 當第三方裁判**主庫對 570、它只對 18**——錯的那批
是簡中用詞（打底褲←打底裤、莽漢面具、把台服保留英文的曲名硬翻），違反
[docs/專案慣例與記憶.md](../../docs/專案慣例與記憶.md) §4.2／§4.5。

**要改資料就去改主庫**，不要在本目錄下再存一份。對照關係與轉換細節寫在 `maindb.py` 檔頭。
跑 `py scripts\check_maindb.py` 可確認主庫齊不齊全。

---

## 執行環境注意

本機（Windows）的 `python` 指令是 Microsoft Store 假捷徑（執行會靜默結束），
請一律改用 `py`，例如：`py scripts\update_all.py`、`py -m pip install pillow msgpack`。

## 專案結構

```
FF14時尚配裝/
├── index.html            # 主要展示頁面（「配裝｜官方套裝」雙檢視 + 卡片列表 + 彈出視窗）
├── curated_outfits.js    # 精選套裝資料（由 build_site.py 產生，頁面立即載入）
├── dye_colors.js         # 染色名 → 官方色碼、染劑的道具 id（build_site.py 從主庫 data/dyes.json 產生）
├── item_db.js            # ★ 社群配裝共用的裝備字典（格式見 scripts/mira_codec.py；先於 mirapri 載入）
├── mirapri_outfits.js    # 社群套裝資料（緊湊編碼 v2，需搭配 item_db.js 才解得開）
├── mirapri_head.js       # 社群套裝最新 60 套（build_site.py 一起產）——打開頁面先畫這些，完整那份在背景載完再接上
├── official_sets.js      # 官方套裝資料（由 build_site.py 產生，社群載完後延遲載入）
├── site_meta.json        # 頁尾的「資料更新日與套數」（build_site.py 產生；**日期只在資料內容變了才更新**——雜湊算在 sort_keys 的資料上，不算輸出檔，因為 item_db.js 有個 dict 的鍵順序每次建置都可能不同）
├── 配裝圖片/             # 套裝圖片，命名格式：{編號}-{套裝名}.jpe
│   ├── 縮圖/             # ★ 彈窗層：原尺寸 AVIF（build_image_tiers.py 產生）
│   ├── 卡片/             # ★ 卡片層：寬 320px WebP（同上；卡片格子只需要這個尺寸）
│   ├── icons/            # 官方套裝裝備 icon（fetch_icons.py 下載，40px PNG）
│   └── 官方套裝/         # 官方套裝示意照（fetch_set_photos.py 從 consolegameswiki 抓，640px JPG）
├── scripts/
│   ├── maindb.py         # ★★ 唯一資料入口：讀 repo 主庫 data/ 與 out_data/，
│   │                     #    轉成本專案舊格式回傳。要查物品/取得方式/配方一律經由它
│   ├── check_maindb.py   # ★ 主庫健檢（取代舊的 update_db.py，不改檔）
│   ├── check_duplicates.py # 重複投稿稽核（裝備簽章 × md5/dHash）。預設只稽核，
│   │                     #   --report 出 data/重複稽核.md、--apply 標記類型 1 落選者
│   ├── patch_curated_sources.py # 精選「待確認／空白」取得方式補成 DB 答案（dry-run／--apply）
│   ├── update_all.py     # ★ 一鍵更新總控（full / local 兩種模式）
│   ├── build_site.py     # data/curated_outfits.json → curated/mirapri_outfits.js + official_sets.js
│   │                     #   並用 item_fallback 名稱精確比對把 iid/dye/mb（徽章）蓋進每件裝備
│   ├── build_sets.py     # ★ 官方套裝資料（見「官方套裝圖鑑」一節）→ data/official_sets.json
│   ├── build_item_sources.py # ★ 裝備ID → 完整取得方式清單 → item_sources.js（見「完整取得方式」）
│   ├── backfill_curated_iid.py # 精選套裝道具 ID 回填（名稱唯一才填；--apply 才寫入）
│   ├── backfill_curated_added.py # 精選 added（收錄日期）一次性回填（dry-run／--apply；已跑過）
│   ├── fetch_icons.py    # 官方套裝所需裝備 icon 批次下載（可續傳、已有跳過、失敗清單重試）
│   ├── fetch_set_photos.py # ★ 官方套裝示意照：consolegameswiki 模特照下載（見「官方示意照」）
│   ├── health_check.py   # 資料健檢（缺圖、缺繁中、重複編號、官方套裝 ID/icon/收錄準則…）
│   ├── make_thumbs.py    # 產生 640px 中間縮圖（已有同名 .avif 就跳過）
│   ├── build_image_tiers.py # ★ 縮圖 → 兩層（卡片 320px WebP ＋ 彈窗 AVIF），--drop-jpg 清中間檔
│   ├── mira_codec.py     # ★★ 社群配裝前端資料檔的編解碼（item_db.js ＋ mirapri v2）——
│   │                     #    **格式唯一定義處**，build_site 寫、build_review/check_duplicates 讀
│   ├── compress_mirapri.py # 壓縮 mirapri 原圖（長邊1100/q76，防重複壓縮）
│   ├── verify_data.py    # curated 資料正確性檢查（名稱/等級/職業/取得方式 vs DB），輸出 data/驗證報告.md
│   ├── pipeline.py       # Mirapri 抓取 + enrich 流程
│   ├── build_dye_names.py # ★ 由主庫產生染色三份對照（白名單／日繁／英文別名）——**改版後必跑**
│   ├── ocr_check.py      # ★ 用 Ollama 視覺模型對圖做 OCR（v2 逐件 item↔dye），比對現有資料（見「OCR 檢查流程」）
│   ├── inject_claude_ocr.py # ★★ Claude 親讀結果 → ocr_cache.json（src:"claude"）。**每輪新投稿的正規寫回路徑**；
│   │                     #    判讀為空會「刪除」既有假紀錄而非跳過，名稱不在道具庫就整批中止
│   ├── apply_dyes.py     # OCR 結果 → 逐件染色 mirapri_piece_dyes.json + 整套 fallback + 可見裝備
│   ├── itemdb.py         # FF14 道具資料庫索引（norm(日文)→id→繁中/英/日；resolve 解析 OCR 字串，
│   │                     #   本機 DB 對不到時自動查 item_fallback_multilang.json 救回 7.x 新裝備）
│   ├── build_item_fallback.py # 多語系裝備備選庫（XIVAPI＋本機 DB → item_fallback_multilang.json；
│   │                     #   含 7.x 日英名/部位/patch，繁中 DB 未收錄時 resolve 與重建靠它）
│   ├── resolve_ocr.py    # OCR 字串對回資料庫正式值（抓漏候選/繁中校正）→ 報告，不改 curated
│   ├── ab_resolution.py  # Phase 4：在 OCR 失敗集上 A/B 解析度與模型（決定 max_edge）
│   └── reconstruct_empty.py # 空殼套裝用 OCR+DB 重建裝備（部位/繁中/染色/取得方式）→ mirapri_reconstructed.json
├── data/
│   ├── curated_outfits.json       # ★ 精選套裝唯一資料來源（直接編輯這份）
│   ├── all_outfits_enriched.json  # pipeline 產出，build_site.py 的社群資料來源
│   ├── dye_names_ja.json          # 官方染色日文名白名單（ocr_check.py 降噪用）★由 build_dye_names.py 產生
│   ├── dye_ja_to_zh.json          # 日文染色官方名 → 繁中名對照（apply_dyes.py 用）★同上
│   ├── dye_aliases.json           # 英文色名 → 日文色名（英文投稿用）★同上
│   ├── mirapri_piece_dyes.json    # apply_dyes.py 產出：{outfit_id: {裝備日文名: [繁中染色]}}（v2 逐件，彈窗逐列顯示）
│   ├── mirapri_dyes.json          # apply_dyes.py 產出：{outfit_id: [繁中染色]}（整套 fallback，未有逐件時用）
│   ├── mirapri_visible.json       # apply_dyes.py 產出：{outfit_id: [圖上可見裝備]}，build_site.py 用來濾掉替代裝備
│   ├── official_sets.json         # build_sets.py 產出：官方套裝（兩層混合，v1 準則收錄約 2000 套）
│   ├── set_photos.json            # fetch_set_photos.py 產出：官方套裝 wiki 示意照對應表（含 miss 記錄）
│   ├── xivapi_sets_cache.json     # build_sets.py 的 XIVAPI 快取（離線重建靠它；--fetch 刷新）
│   ├── 套裝報告.md                 # build_sets.py 產出：分組統計＋同鍵衝突組＋收錄抽樣（調校用）
│   ├── item_fallback_multilang.json # build_item_fallback.py 產出：全裝備多語名+部位+patch
│   │                              #   ＋dye(染色欄數)/mb(可交易)/icon/ilvl/cjc；本地 DB 無 DyeCount，
│   │                              #   XIVAPI 是全件唯一來源，徽章與官方套裝分組都靠這份
│   └── OCR無解清單.md              # 重建時「無解」的件（附套裝 id/圖）→ 待 Claude 視覺複查補 aliases
└──（沒有 資料來源/ 了：物品／取得方式／配方一律讀 repo 主庫，見下表）
```

**資料庫來源＝repo 主庫**（全部經由 `scripts/maindb.py` 存取，不要自己開檔）：

| 主庫檔案 | 提供 |
|---------|------|
| `data/items.json` | 台服繁中名／分類／道具等級／裝備等級／職業／patch（權威＝`out_data/tw-items.msgpack`） |
| `data/item-categories.json` | ItemUICategory id ↔ 繁中分類名（`categoryId` 靠它，1–49＝裝備） |
| `data/recipes.json` | 製作配方 |
| `data/dungeons.json` | 副本台服官方名（取得方式的副本名靠它翻，見知識庫 §4.3b） |
| `data/monsters.json` | 怪物名（掉落來源；鍵是 **`baseId`** 不是 `id`） |
| `out_data/obtainable-methods.msgpack` | 取得方式原始表（39,257 筆，比舊的 cycleapple 版多 9,612 筆） |
| `out_data/npcs.msgpack`／`places.msgpack`／`tw-quests.json` | NPC／地名／任務的繁中名 |
| `out_data/{ja,en,cn}-items.msgpack` | 日／英／簡中道具名（OCR 比對與備選庫用；`cn` 只當參考欄位，**不可拿來顯示**） |

> 改版後要更新資料，**去跑主庫的 node 腳本**（`build-items.mjs`／`build-item-categories.mjs`…），
> 本目錄不再有下載步驟。`py scripts\check_maindb.py` 可先確認主庫齊全。
> **中文名一律看主庫**（2026-12-27 起 `build_site.py` 用主庫蓋掉備選庫的 `zh`）：備選庫要連網才更新，
> 升 7.3 之後沒人重跑，39 件精選裝備因此印了一個多月的英文名。
> 7.x 新裝備的日/英名不必手動補——`build_item_fallback.py` 會就地向 XIVAPI 抓。

---

## 套裝命名規則

- 編號：兩位數字，補零（01, 02, … 34, 35…）
- 圖片檔名：`{編號}-{套裝名}.jpe`，例如 `35-新套裝名稱.jpe`
- 套裝名稱：中文名稱，反映外觀主題或色彩，例如「緋紅蒸汽」「白雪魔法少女」
- 色彩描述：用 `×` 分隔主色與配色，例如 `深紅 × 黑`

---

## 裝備欄位（部位）

| 欄位名 | 說明 |
|--------|------|
| 頭部 | 頭盔、帽子、髮飾等 |
| 上身 | 上衣、外袍等 |
| 手部 | 手套、護腕等 |
| 腿部 | 長褲、裙子等 |
| 腳部 | 靴子、鞋子等 |
| 武器 | 武器（非戰鬥套裝通常省略） |
| 耳飾／項鍊／手鐲／戒指 | 圖上有標才填，排在最後 |

特殊情況：套裝 33 有 6 個子套裝（33a–33f），每個子套裝各有獨立裝備欄位。

---

## 裝備名稱查詢

### JSON 欄位格式（data/curated_outfits.json）

每套是一個物件：

```json
{
  "type": "curated",
  "id": "42",
  "added": "2026-08-28",
  "name": "套裝名稱",
  "color": "主色 × 配色",
  "image": "配裝圖片/42-套裝名稱.jpe",
  "note": "",
  "gender": "female",
  "race": "aura",
  "pieces": [
    {
      "slot": "頭部", "zh": "繁中名稱", "en": "English Name", "ja": "日本語名",
      "dye1": "—", "dye2": "—",
      "source": "🗡️副本名稱（迷宮挑戰）", "patch": "7.0",
      "lv": "1", "job": "全職業", "iid": 12345
    }
  ]
}
```

`st` 與 `tags` 不必填——build_site.py 會從 `source` 的 emoji 與 `job` 自動推導。

**`added`（收錄日期，`YYYY-MM-DD`）要填**：新增套裝時填當天日期即可。精選沒有投稿時間
（它們不是投稿、是站方自選），前端預設的「投稿新→舊」就是靠這欄把精選排進社群的時間軸；
**缺值會被當成最舊、掉到最後一頁**，`health_check.py` 會報出來。
既有 95 套的值由 [`scripts/backfill_curated_added.py`](scripts/backfill_curated_added.py)
一次性回填——**精度只到「日」，而且是批次時間不是逐套時間**（那支的檔頭寫了為什麼
只剩這個來源可用：git 歷史全部同一個 commit、EXIF 0/95、mtime 不進版控）。

**`iid`（道具 ID）要填**：這是每件裝備的權威識別，徽章（可染／可交易）與
`item_sources.js` 的完整取得方式都靠它外連。以前不填、由 build_site.py 每次用
「名稱精確且唯一」現猜——猜不到不會報錯，該件就靜默掉 iid 連帶掉徽章與取得方式
（改版撞同名或官方改譯名就會踩到）。現在 500/500 件都已回填，`stamp_badges()` 改為
**有 iid 就以 iid 為準**，只有沒 id 的新件才退回名稱比對。

**職業繁中名只有一個權威＝主庫 `data/equip.json` 的 names 表**（知識庫 §4.2），
由 `maindb.job_names()` 取用。白魔道士（非白魔法師）、召喚士（非召喚師）、
占星術師（非占星術士）、**奪魂者**（RPR，非鐮刀師）、**毒蛇劍士**（VPR，非劍蛇師）、
製作採集職是台服官方名（木工師／鍛造師／甲冑師／金工師／皮革師／裁縫師／鍊金術師／烹調師／採掘師／園藝師／漁師；
2026-10-09 對台服客戶端查證、10-11 全站改，以前寫的「一律『匠』」是陸服名轉繁）。2026-07-29 前 `build_site.py`、`verify_data.py`、`index.html`
各自抄了一份，33 個裡 16 個是錯的——**不要再在任何地方另抄一份**。

**`job`（職業限制）不要手填**：由 `iid` 的 `cjc`（ClassJobCategory）推導，
`apply_db_fields()`／`job_from_cjc()` 建置時算好。整職能→群組名（治療職業、近戰職業…）、
子集→列具體職業（cjc 103「ROG NIN VPR」＝忍者、毒蛇劍士）、全戰鬥→全職業、
Disciple of the Hand/Land→製作／採集職業。手填常錯：自創詞「偵察職業」、把整職能寫成
單一職業、只列部分職業、給專武填錯職能（月讀太刀填「盾衛職業」實為暗黑騎士專武）。

**`zh`／`ja`／`en`／`patch`／`lv` 不要手填**：這五個欄位客觀可由 `iid` 推導，
`build_site.py` 的 `apply_db_fields()` 每次建置都會以 DB 重算（`上身①/②` 標記保留）。
填錯了也會被蓋掉，不必手動維護。2026-07-20 稽核出 211 處人工輸入誤差就是這樣清掉的
（版本一律填 7.0、等級留在預設 1、日文名濁點長音抄錯、**自編繁中名**）。
一次性校正舊資料：`py scripts\normalize_curated_from_db.py --apply`（dry-run 預設）。
**`dye1`／`dye2` 只能填台服官方染色名**：讀圖上標的日文或英文，查 `data/dye_ja_to_zh.json`。
圖上空一行或「—」之後才有字的是染在第二格，填 `dye2`。沒標的不猜。不是官方名的
`health_check.py` 會報（知識庫 §4.149；2026-12-26 看圖重對，95 套裡 71 套有錯）。

手填的主觀欄位不受影響：`source`（取得方式）、`dye1`／`dye2`（該套實際染色）、
`gender`／`race`、套裝名稱與色彩描述。（`job` 已改為由 cjc 推導，見上一段。）

**`source` 雖是手填，「待確認／空白」的可以機器補**：`py scripts\patch_curated_sources.py`
（dry-run 預設）把 DB 查得出來的填上，只動「待確認／空白／—」與沒附註的「🪙Gil×N」；
JSON 與 DB 各說各話、多來源寫法、帶 NPC 附註的 Gil 一律不動，留在 `data/驗證報告.md`
第二章給人判斷（多半是「兩邊都對」，人工寫的比較有用）。

### 查詢流程

**步驟 1：從圖片辨識裝備**
圖片超過 256KB 時，需先縮圖再讀取：
```python
from PIL import Image
img = Image.open(path)
img.thumbnail((800, 800))
img.save('/tmp/thumb.jpg', 'JPEG', quality=70)
```

**步驟 2–4：查名稱（一律經由 `maindb`，不要自己開檔）**
```python
import sys; sys.path.insert(0, 'scripts')
import maindb, msgpack

items = maindb.load_items()          # {"道具ID": {"name": 台服繁中名, "categoryName": …, "patch": …}}
name_map = {v['name']: v for v in items.values()}     # 以繁中名反查

def _names(path, field):
    d = msgpack.unpackb(open(path, 'rb').read(), raw=False)
    return {k: v[field] for k, v in d.items() if isinstance(v, dict) and v.get(field)}

en_name_by_id = _names(maindb.EN_MSGPACK, 'en')       # out_data/en-items.msgpack
ja_name_by_id = _names(maindb.JA_MSGPACK, 'ja')       # out_data/ja-items.msgpack
```

**注意事項：**
- 繁中名的 ID 上限實測約 45590，更新版本的道具可能查不到繁中名稱，**留空即可**
  （台服未實裝＝不顯示，不要用日/英/簡中補，見知識庫 §4.5）
- 以 `(outfit編號, 部位)` 的位置對應方式比名稱比對更可靠

---

## 取得方式查詢

### 資料來源

- `maindb.load_sources()`：道具取得來源，以道具 ID 為 key
  （由主庫 `out_data/obtainable-methods.msgpack` 解析，副本／NPC／地名／任務都已轉成台服繁中名）
- `maindb.load_recipes()`：製作配方，含 `craftTypeName`／`classJobLevel`（由主庫 `data/recipes.json` 轉出）

### 取得方式格式（Emoji 前綴）

`source` 字串的 emoji 前綴決定 st 分類（12 桶，build_site.py 的 `ST_TAGS`／
index.html 的 `ST_TAG_SET` 兩邊要同步）。**同一套資料 curated／mirapri／official
共用這張表**，所以官方套裝的「🪙兌換：巧手橙票」與精選的「🔶巧手橙票」會落在同一桶。

| Emoji | 類型 | st 標籤 |
|-------|------|---------|
| 🗡️ | 副本（迷宮挑戰、討伐殲滅戰、聯隊突擊、深層迷宮等） | `raid` |
| 🗺️ | 探索型內容（優雷卡／博茲雅）——寶圖除外，見下方關鍵字 | `raid` |
| 📋 | 任務獎勵（單獨出現才算；與 🛒 合併顯示時 🛒 在前 → `npc`） | `quest` |
| 🛒 | NPC 商店 / 失物管理人 / 金幣購買 | `npc` |
| 🪙 | 代幣兌換（神典石、狩獵戰利品、軍票、部族貨幣等） | `token` |
| 🔶 | 巧手橙票（製作職業神典石） | `scrip` |
| 🟣 | 製作紫票 | `scrip` |
| 🔨 | 製作／採集／分解 | `craft` |
| 🎲 | 金碟遊樂園 MGP | `gs` |
| ⚔️ | PvP（狼印戰績 / 戰利水晶 / 排位） | `pvp` |
| 💎 | Mog Station（付費商城）／老玩家獎勵 | `store` |
| 🗓️ 💒 | 季節活動 | `event` |
| 🎁 | 來源對不出來的幻化套裝箱 | `other` |

**關鍵字覆寫（`ST_KEYWORDS`，比 emoji 優先，由上而下第一個命中就算數）**——
同一個 emoji 底下要再分家的：

| 順位 | 關鍵字 | st | 為什麼 |
|------|--------|-----|--------|
| 1 | 寶圖 | `other` | 🗺️ 但不是副本。**必須排第一**：箱子名會帶別的玩法字眼<br>（「🗺️寶圖（無人島特殊配給貨箱）」），排在 special 後面就會被誤判 |
| 2 | 重建伊修加爾德／無人島／宇宙探索／友好部族 | `special` | 🛒 但不是一般商人，是各自成套的長期玩法 |
| 3 | 成就 | `other` | 🪙成就獎勵不是兌換 |
| 4 | `Gil×` | `npc` | 🪙Gil×N ＝ 拿金幣買，等同商店 |
| 5 | 橙票／紫票／白票／黃票／綠票 | `scrip` | 官方套裝寫成「🪙兌換：巧手橙票」，靠票名歸回 scrip。<br>只認「{顏色}票」——「拉札漢的三類票據」是部族貨幣，留 `token` |
| 6 | 幻化套裝箱 | `other` | wiki 對不出 source-type 的殘餘（約 35 套） |

無 emoji 也無關鍵字（例：「待確認」）→ `other`。

⚠ 別加「優雷卡／南方博茲雅」之類的地名關鍵字：🗺️／🗡️ emoji 本來就歸 raid，
加了反而會把「🛒義軍整備兵（南方博茲雅戰線）」這種正牌 NPC 商人拖進 raid。
改 `ST_KEYWORDS` 後請跑一次全 source 字串的稽核（1102 條），確認沒有規則互相搶單。

⚠ **社群套（mirapri）的 st 一律在 build_site.py 重算**，不吃
`all_outfits_enriched.json` 帶來的舊值——那是 pipeline.py 用當年的分類算的，
改 `ST_TAGS` 時不會跟著更新。曾因此讓社群的 🪙 停在 `other`、精選的 🪙 卻是 `token`，
同一顆按鈕在兩個檢視行為不一致。

### 職業篩選

職業 tag（healer/tank/caster/melee/pranged/crafter）之外另有 **`alljob`（👥 全職業）**：
整套每一件的 `job` 都是「全職業」＝沒有職業限制，誰都能穿。判定三邊一致
（build_site.py `is_all_job()`／index.html `isAllJob()`／官方套裝在 `transform_sets()`
以 cjc 涵蓋全戰鬥職業或 XIVAPI `All Classes` 認定）。`alljob` 不列入 `CARD_TAGS`——
官方 454/1971、社群 1320/6533 都是全職業，上卡等於每張卡都掛同一個標。

### 副本類型對應

```python
INST_TYPE = {
    1: '試煉', 2: '迷宮挑戰', 3: '高難度討伐',
    4: '討伐殲滅戰', 5: '聯隊突擊', 6: '絕境戰',   # 「殲」不是簡體「歼」（pipeline.py 曾寫錯，已修）
    22: '聯隊突擊', 28: '絕境戰'   # 28=絕（絕巴哈姆特/絕龍詩…）
}
```

### 特殊情況

- **NPC 兌換升級**：`specialshop` 的 `currencyItemId` 指向裝備道具（categoryId 1–49）＝拿前一階裝備向 NPC 兌換升級版，顯示為「🛒{NPC}（{地點}）」（無 NPC 資料時「🛒裝備升級兌換」）。**注意：這不是任何副本，更沒有「幻洋奇境」這個地名——舊版誤標已修正。**
- **PvP 貨幣**：ID 25（狼印戰績）、36656、40479 顯示為「⚔️PvP …」
- **MGP**：ID 29、41629 顯示為「🎲金碟遊樂園 MGP×…」

---

## 裝備限制查詢

### 資料來源

`maindb.load_items()` 每個道具的 `equipStats` 欄位（只有可裝備的才有）：
```json
{
  "equipLevel": 80,
  "equipStats": {
    "classJobCategoryName": "CNJ WHM SCH AST SGE"
  }
}
```

### 職業分組邏輯

個別職業縮寫合併為群組名稱：

| 群組名稱 | 進階職業 | 排除基礎職業 |
|---------|---------|------------|
| 治療職業 | WHM SCH AST SGE | CNJ |
| 盾衛職業 | PLD WAR DRK GNB | GLA MRD |
| 法系職業 | BLM SMN RDM BLU PCT | THM ACN |
| 遠程物理職業 | BRD MCH DNC | ARC |
| 近戰職業 | MNK DRG NIN SAM RPR VPR | PGL LNC ROG |

所有進階戰鬥職業都在 → 顯示「全職業」

### 限制欄位格式

- 有等級限制：`Lv.80 治療職業`
- 無特定職業：`全職業`
- 製作職業：`布衣師`、`製革師` 等（以 `classJobCategoryName` 直接換算）

### 注意：繁中版跨職業投影限制

**繁中版目前尚未開放跨職業幻化（Glamour Plate 跨職業功能）**（2026-08-11 台服升上 7.21 後**仍然沒有**）。因此：
- 某套裝若含有特定職業限制的裝備（如盾衛職業的靴子用在治療職業套裝），在繁中版無法實際幻化
- 裝備限制欄位仍顯示 DB 的正確資料，供參考
- ⚠ **`index.html` 的 `jobCompatOK()`（「整套需有單一職業能同時穿上所有件」）不要拿掉**——
  它就是這條遊戲限制的實作。拿掉會讓「🇹🇼 繁中版可幻化」多放行 839 套玩家實際做不出來的配裝
  （社群 815、精選 24）。台服哪天真的開放跨職業混搭再改，並同步更新本節與按鈕 tooltip。

---

## 新增套裝的完整流程

### 1. 準備圖片

將圖片放入 `配裝圖片/` 資料夾，命名為 `{新編號}-{套裝名稱}.jpe`。

### 2. 在 JSON 新增套裝物件

複製 `data/curated_outfits.json` 中現有套裝的格式，新增於陣列末尾，
依「JSON 欄位格式」一節填寫（id 兩位數補零、image 對應實際檔名）。

### 3. 查詢名稱

1. 讀取圖片，從外觀辨識各部位裝備
2. 用 `maindb.load_items()` 搜尋繁中名稱
3. 透過道具 ID 在 `out_data/en-items.msgpack` 取得英文名稱
4. 透過道具 ID 在 `out_data/ja-items.msgpack` 取得日文名稱
5. **填 `added`**（收錄日期，`YYYY-MM-DD`，就填當天）——缺了排序會把它當最舊。
6. **把道具 ID 填進 `iid` 欄**（查名稱時本來就會拿到）。不想手填就先留空，
   之後跑 `py scripts\backfill_curated_iid.py --apply` 用名稱回填——但**名稱撞名或
   官方改譯名時它會拒填並列進報告**，屆時仍要人工補。`health_check.py` 會擋缺 id 的件。

### 4. 查詢取得方式與限制

使用 `maindb.load_sources()` 和 `maindb.load_recipes()` 查詢（格式參考「取得方式格式」一節），結果填入 JSON 的 `source` 欄位。

### 5. 重建資料檔（不再手動改 HTML）

```bash
python scripts/update_all.py local   # 一鍵：重建資料檔 + 健檢（改完 JSON 後用，數秒完成）
```

完整更新（抓 Mirapri 新資料 → 壓縮新圖 → 縮圖 → 重建 → 健檢）：

```bash
python scripts/update_all.py
```

（也可單獨跑 build_site.py / health_check.py / make_thumbs.py / compress_mirapri.py）

- 性別（gender）／種族（race）直接填在套裝物件上，未填會被歸入「未指定」
- 篩選 tag（healer/tank/…＋event/pvp/store/raid/craft/npc/scrip/gs/other）由 build_site.py 從 `job`、`source`
  自動推導（社群套由前端 annotate() 依同一邏輯推導）；卡片上只顯示 CARD_TAGS（職業＋event/pvp/store/raid），
  其餘 st 僅供「取得方式」按鈕篩選。改 ST_TAGS 記得同步 index.html 的 ST_TAG_SET
- `update_all.py` 已涵蓋 pipeline → 壓縮 → 縮圖 → build → 健檢 的完整順序
- 精選原圖可刪（縮圖留著即可）：彈窗載不到原圖會自動改用縮圖，健檢也只在「原圖與縮圖都不存在」時警告
- 舊的 `配裝清單.md` 已歸檔於 `archive/`，僅供查閱，不再是資料來源

### 前端功能備註

- **延遲載入**：index.html 先載精選資料立即顯示，其餘背景載入。**順序由 `viewMode` 決定**
  （`startLoading()`）——`?v=sets` 的分享連結會先載官方套裝，不讓使用者乾等他不看的社群資料。
- **社群資料是緊湊編碼**：`item_db.js`（共用裝備字典）＋ `mirapri_outfits.js`（每件只留
  `[iid, 染色1, 染色2, 旗標, 例外]`），前端 `rehydrateMirapri()` 解回原本的物件形狀。
  gzip 1,948KB → 660＋179KB、解析 235ms → 17ms。**改欄位順序要兩邊一起改**（見 mira_codec.py）。
- **圖片兩層**：卡片載 `配裝圖片/卡片/*.webp`（320px），彈窗載原圖 → `配裝圖片/縮圖/*.avif`
  → 卡片層，退路鏈在 `cardImgError()`／`modalImgError()`。一頁 60 張卡 5.3MB → 1.4MB。
- **色系篩選**：150 種染色名依尾字歸成 11 色系（`DYE_TAIL_FAMILY` ＋ `DYE_FAMILY_FIX` 例外表）。
  新增染色名時若尾字不在表內會落到「無色系」——加新色記得順手檢查。
- **發現入口**：🔥 熱門單品（前 60 名，點了以該件反查）、彈窗投稿者可點（看同一人的其他配裝）、
  官方套裝彈窗的「👗 看玩家怎麼配這套」（`?set=` 可分享）。
- **排序**：預設是**投稿新→舊**（`sortMode` 初值 `"new"`，也是網址 `?s=` 的省略值——改預設要同時改 `let sortMode`、`URL_KEYS` 的第三欄、`applyURLState()` 的 fallback 三處）。
  排序鍵：社群用 `timestamp`、精選用 `added + " 00:00:00#編號"`（所以精選會**排進社群的時間軸**，
  實測落在第 454–915 筆／第 8–16 頁），官方套裝無鍵＝值全同、`Array.sort` 穩定所以維持版本新→舊。
  ⚠ 編號補零只補**開頭的數字**——有 33a–33f 這種子套裝編號，整串 `padStart` 會讓「033f」排到「0091」之上。
  要把精選拉回最前面請選「⭐ 精選優先」（`?s=default`，直接用 `ALL_OUTFITS` 的原順序）。
- **繁中版可幻化**：套裝全部裝備都有繁中名稱才算（zh 欄空白 = 繁中版未實裝）
- **多選篩選**：取得方式／職業可複選，群組內 OR、群組間 AND，社群套裝也適用
- **裝備反查**：彈窗中點裝備名 = 以該裝備名搜尋全部套裝
- **複製清單**：彈窗右上「📋 複製清單」複製部位＋繁中名＋染色
- **小卡與反查**（2026-12-27）：每件裝備一顆「詳情」（`detailChip()`）、染劑名本身是連結，點了開全站的物品小卡；沒有中文名的（台服還沒開放）不給。
  名稱點了仍是「用這件搜尋配裝」。反方向是 `?item=<id>`＝有穿這件的配裝，全站物品小卡的「看玩家怎麼搭」連過來；配裝增減後要重跑 `node scripts/build-cross-links.mjs --apply`。
  頁面回歸：`node scripts/validate-glamour-page.mjs`。
- **染色色點**：`dye_colors.js`（`build_site.py` 從主庫 `data/dyes.json` 產生的官方色碼），不要在 index.html 手寫

---

## 官方套裝圖鑑（official sets）

「📖 官方套裝」檢視回答「遊戲裡有哪些整套裝備」，套裝資料全部自建；
示意照另從 consolegameswiki 抓官方模特照（見「官方示意照」小節，這是唯一的第三方來源）。

### 資料層（build_sets.py，三層混合）

- **第一層（權威）**：XIVAPI v2 `MirageStoreSetItem`——row_id＝幻化套裝箱道具 ID，
  Head/Body/… 欄＝各部位道具 ID。涵蓋商城/活動/特典套裝箱（約 1,080 套）。
  套裝 ID `mirage:{row_id}`（遊戲原生，永久穩定）。空列（~89）與 row 0 排除。
  ⚠ XIVAPI v2 sheet 必須「指名 fields 參數」才回資料，預設回空物件；
  `after` 參數只吃無號整數（首頁請求不帶 after）。
- **第二層（啟發式）**：sources.json 分組副本/兌換/任務/商店裝（1,060 套，含第三層）。
  分組鍵＝(來源簽名, ClassJobCategory ID, ilvl)——必含職業分類，否則同副本多職能套會黏住。
  來源簽名：inst:{副本名排序}／shop:cur{貨幣ID}／quest:{ID}／gc／npc:{NPC名排序}。
  同鍵撞出重複可見部位（如三大軍團色違）→ 整組進衝突桶不硬拆，記錄於 data/套裝報告.md。
- **第三層（製作裝退路，2026-11-18）**：上面五種來源簽名**都沒有**、只靠製作／秘籍拿得到的可見防具，
  照 `(cjc, ilvl)` 分組（簽名是常數 `CRAFT_SIG`）。職人裝一階一套、七個職能（禦敵／制敵／強襲／精準／
  游擊／治癒／詠咒）正好各自一個 cjc，靠 cjc 就分得開。164 套。
  ⚠ 三個不能拿掉的限制：**只在其他簽名都沒有時才給**（否則已各歸其位的件會按 (cjc, ilvl) 重新黏成一坨）、
  **只收可見部位**（鍵太弱，收飾品武器會湊出 4 個戒指 2 把武器，而同鍵衝突檢查只看可見部位、攔不到）、
  **過 `craft_set_ok()`（五個可見部位各恰一件）而不是 `visible_ok()`**（照 v1 的寬鬆度會多 58 組雜牌，
  2.x–3.x 的製作裝在同一階本來就是散裝）。⚠ **不要改用「名稱共同前綴」當門檻**——製作裝按材質逐件命名，
  「清銀強襲假面」＋「地懶革強襲高筒靴」其實同一套，前綴比對會把它判成雜牌。數字與量測見知識庫 §4.102。
  套裝名走 `craft_name_zh()`（共同前綴 ＋ `longest_common_substr()` 抓職能字，前綴空就合成
  「製作 i250 制敵套裝」）——**既有兩層的命名不動**，那是官方照對應與使用者收藏的基礎。
- **v1 收錄準則**：套內含上身＋可見件（頭/上身/手/腿/腳）≥2；跨層去重（啟發式 ⊆ 官方 → 砍啟發式）。
  製作層另有自己的嚴格準則（見上）。
- 「擁有」逐件勾選追蹤已整組移除（使用者不用；星號收藏 favs 保留）。
- **取得方式**：啟發式套用 sources.json（兌換會帶貨幣名；PvP 貨幣→⚔️、MGP→🎲、
  Gil→🛒金幣購買、貨幣是裝備→🛒裝備升級兌換）；幻化套裝箱在 sources.json 完全查不到
  （0/1078），改用 wiki `source-type`/`obtain-by`（見「官方示意照」，WIKI_STYPE_LABEL
  對照表在 build_site.py），對不出來的 35 套維持「🎁幻化套裝箱」。
- **逐件取得細項**：build_sets.py `fmt_piece_source()` 把每件的 sources.json 條目
  格式化成「🪙貨幣×價格（NPC｜地點）」「🗡️副本名（類型）」等（去重取前兩條，
  存 piece 的 `src` 欄），彈窗裝備名下方以 `.item-src` 樣式顯示；約 10,068/11,082 件有資料。

### 屬性徽章（可染/可交易）

- `DyeCount`（染色欄數 0-2）**本地 items.json 沒有**，唯一來源是 XIVAPI——由
  build_item_fallback.py 全件掃描帶回（同時帶 ItemSearchCategory→mb、Icon、LevelItem、cjc）。
- build_site.py 用「名稱精確且唯一」比對把 iid/dye/mb 蓋進 curated/mirapri 每件裝備
  （同名不同屬性＝放棄蓋章，寧缺勿錯）；前端 chips 顯示 🎨×n／可交易／擁有／📖所屬套裝。
- ⚠ EquipRestriction 不能當「Viera/Hrothgar 頭部顯示」訊號（那在 EST 模型表，XIVAPI 沒有），
  此徽章已否決，勿再嘗試。

### 官方示意照（fetch_set_photos.py，consolegameswiki）

- 來源：ffxiv.consolegameswiki.com（MediaWiki API），每套抓一張全身模特照的
  640px 縮圖 → `配裝圖片/官方套裝/{套裝ID安全化}.jpg`，對應表 `data/set_photos.json`
  （`{set_id: {img, page, file, who}}`；對不到記 `{miss: 原因}`，重試加 `--retry-miss`）。
- 對應方式：mirage 套「英文名＝wiki 頁名」直查（命中 ~97%）；啟發式套拿一件可見裝備
  查單品頁 wikitext 的 `set-name` → 家族頁，檔名須同時含套裝名頭字＋職能字才採用（寧缺勿錯）。
- 挑圖順位：`{頁名} Female.*` → `{頁名} Male.*` → `{頁名}N.*`（gallery）→ 職能圖
  （頁名任一實義字＋職能字；Augmented 頁的圖常不帶 Augmented 前綴）；
  都對不上再用裝備英文名交叉比對：共同**字尾**（Attire of the Behemoth King ↔
  Helm of the Behemoth King；圖檔名可能省略 of/the）→ 共同**字首**＋attire/set 泛字
  （Templar's attire ↔ Templar's Haubergeon）→ **詞庫比對**（檔名實義詞 ⊆ 裝備名＋頁名，
  且帶本套職能/群組字 heavy/war/magic/tank/healer/caster…，由 cjc 推得）→
  **職業名**（AF 頁 Dancer af1/Black Mage5，數字取頁面眾數防 navbox 混世代；含匠職）→
  上身裝備全名。⚠ 共同字首/字尾只用可見防具算——武器名（Rainmaker）會破壞字首。
  `…icon1.png` 等一律視為雜訊排除（曾誤抓過裝備 icon）；
  職能字比對一律整字（'aiming' 是 'maiming' 子字串，用 in 會誤判）。
- **第二來源 Gamer Escape**（[D] 段，consolegameswiki 沒圖才用）：逐件模型圖
  `Model-{裝備英文名}-Female-Hyur.png`（男性限定裝改 Male；GE 標題 `[F]`→`(F)`、`#` 拿掉），
  拿「上身」單件全身照當示意，快取 `src:"ge"`、前端標「上身單件模型圖（gamerescape）」。
  ⚠ GE 的 images 清單含紅鏈（引用了但沒上傳），要用 imageinfo 驗證檔案真的存在。
  覆蓋率：1970/1971（僅 7.5 新套 Zero's Luminary 兩站都還沒圖，改版後 --retry-miss 補）。
- build_site.py `attach_wiki_photos()`：wiki 照優先當 `img`（`imgSrc:"wiki"`），
  站內配裝照（attach_set_photos）只補沒 wiki 照的套；前端據 imgSrc 顯示
  「📖 官方外觀」或「👤 示意（N 件吻合）」。wiki 照已是 640px，thumbOf() 直接用原檔。
- 可續傳：已解析的吃 `set_photos.json` 快取、圖檔已在就跳過；`--force` 重新解析、
  `--limit N` 分批。⚠ 單品頁 wikitext 順帶有 `display-on-viera/hrothgar` 欄位
  （XIVAPI 沒有的 EST 資訊），日後想做該徽章可從這裡取。
- 同腳本第 [C] 段另抓 mirage 套裝頁 Outfit infobox 的 `source-type`＋`obtain-by`
  （活動名/Online Store/`{{i|副本名}}`）存進 set_photos.json → build_site.py
  `wiki_source_label()` 換掉籠統的「🎁幻化套裝箱」。改解析邏輯後把快取裡的
  stype/obtain/noinfo 欄清掉重跑即可（頁面 wikitext 會重抓，約 30 個請求）。

### 更新流程

```
py scripts\update_all.py           # full 模式已含：多語裝備庫 → 官方套裝(--fetch) → icon → 示意照 → 重建 → 健檢
py scripts\update_all.py local     # 離線重建（build_sets 吃 xivapi_sets_cache.json，不打網路）
py scripts\build_sets.py --fetch   # 單獨刷新官方套裝（改版後）
py scripts\fetch_icons.py          # 單獨補 icon（可續傳；--limit N 分批）
py scripts\fetch_set_photos.py     # 單獨補官方示意照（可續傳；--retry-miss 重試對不到的）
```

改版後順序：**先更新主庫**（repo 根：`node scripts/build-items.mjs` → `build-item-categories.mjs` →
`validate-data.mjs`）→ `check_maindb.py`（確認齊全）→ `build_item_fallback.py`（新裝備＋徽章）→
`build_sets.py --fetch` → `fetch_icons.py` → `fetch_set_photos.py` → `build_site.py` →
**`build_item_sources.py`**（吃 `curated_outfits.js`／`item_db.js`／`official_sets.js`，必須最後跑；
讀不到就直接失敗，不會安靜地少收裝備）。

### 完整取得方式（item_sources.js）

**每件裝備在三份資料檔裡只留一種來源**——`pipeline.py` 的 `_best()` 取優先度最高那個、
`build_sets.py` 的 `fmt_piece_source()` 取前兩條且一件掉多副本時只寫第一個副本名。
結果約四成裝備的其他取法根本沒進前端，用取得方式篩選會「拿得到卻找不到」。

修法是**外連**而非複製（`mirapri_outfits.js` 已 10MB）：`build_item_sources.py` 掃三份
前端 js 用到的裝備 ID（curated/mirapri 是 `iid`、官方套裝是 `id`），對 sources.json
＋recipes.json 產生 `item_sources.js`：

```js
const _ITEM_SOURCES = { k: [來源字串…], i: { 裝備ID: [k 的索引…] } };  // 792 種 / 11721 件 / 191KB
```

- 字串是**正規化來源鍵**：只有 emoji ＋ 來源名，**不含價格、NPC 地點、副本類型**
  （`🗡️水妖幻園多恩美格禁園`、`🪙亞拉戈詩學神典石`、`🛒葉川`）。這樣同一來源在官方套裝
  （「🗡️副本掉落：X」）與配裝（「🗡️X（迷宮挑戰）」）兩種寫法不會變成兩個對不起來的選項。
- 一件掉多個副本時**每個副本名各自成鍵**（不再是「等N處」），這是漏最多的一類。
- `instanceNames` 有些是英文（7.x 新副本，繁中 DB 未收）→ 共用 `build_site.duty_zh()` 翻成
  台服官方名，與官方套裝來源對齊。
- 前端 `pieceSrcKeys()` 優先查這張表，查不到（幻化套裝箱、商城／活動套等 sources.json 沒有的）
  才用 `srcKeyOf()` 把顯示字串正規化當退路；`entrySrcKeys()` 取整套聯集並快取在 `_sk`
  （`SK_GEN` 在表載入後 +1 讓快取重算）。篩選、搜尋、彈窗「取得方式總覽」都吃這份。
- **重建任何一份前端 js 後都要重跑這支**，否則新裝備查不到來源（前端會安靜地退回單一來源）。

### 前端（index.html）

- navbar「👗 配裝｜📖 官方套裝」切換；官方套裝檢視隱藏性別/種族篩選列。
- 「擁有」勾選追蹤（含備份/匯入工具列）已整組移除；星號收藏 favs 保留。
  **localStorage key 是 `ffxiv_favs`**（2026-08-28 由 `ff14_favs` 改名——舊名不符全站的
  `ffxiv_` 前綴慣例，首頁的「全站進度備份」掃不到它，使用者匯出時收藏會整包漏掉且沒有提示）。
  遷移是一次性的，**舊 key 不刪、`saveFavs()` 兩邊一起寫**，免得還開著舊快取的分頁互相蓋掉。
  舊的 `ff14_owned_items` 留著不動、無 UI 讀取。
- 彈窗「染色／交易」欄：dye 無資料留空（不誤標「不可染」）、可染 🎨×n／不可染、
  可交易／不可交易兩態都明示。
- 配裝彈窗每件裝備的「📖所屬套裝」chip 可跳到官方套裝彈窗（等 Bootstrap hide 動畫完再開，
  否則 show 會被吃掉）；官方套裝彈窗的裝備名反向跳回配裝搜尋。

## OCR 檢查流程（Ollama）

> ⚠ **不要拿 Ollama／Haiku 的輸出直接注入 `ocr_cache.json`。** 同一批圖對日文道具庫實測：
> ollama `qwen2.5vl:7b` 58%、Claude Haiku 39%、Claude 主模型親讀 99%
> （細節與搶救法的失敗數據見 [知識庫 §4.20](../../docs/專案慣例與記憶.md)）。
> 錯名進了快取不會報錯，只會讓 `mirapri_visible` 把玩家真的穿著的裝備靜靜隱藏。
> **這支腳本的定位是「先掃一遍找出可疑的套」，逐字轉錄要由 Claude 親讀並回查道具庫。**
> 低階模型倒是很適合做二元分類（「這張圖有沒有裝備清單面板」實測 11/11 正確）。

用 Ollama 視覺模型對配裝圖做 OCR，讀出圖上的「日文裝備名 + 染色名」，
跟現有資料比對，找出可能抓錯／抓漏的部位，並補抓資料缺的染色資訊。
mirapri 圖本身有裝備名標籤，所以 OCR 用來「驗證」既有抓取結果；
上傳的遊戲截圖（含裝備名）也能用同一流程辨識。

### 前置

1. 本機跑著 Ollama，並下載視覺模型（CJK OCR 最佳）：

   ```
   ollama pull qwen2.5vl:7b      # VRAM 不足可改 qwen2.5vl:3b
   ```

   注意：`qwen2.5:7b-instruct` 是純文字版，**不能**讀圖，要 `qwen2.5vl`（vl）。
2. 安裝套件：`py -m pip install requests pillow --break-system-packages`

### 用法

**不帶參數 = 互動選單**（推薦給手動操作）：

```
py scripts\ocr_check.py
```

會逐步問：要檢查哪些圖、範圍（all/missing/confirmed）、數量上限、是否重跑。
全部直接 Enter＝`mirapri` + `all` + 不限（＝全部跑，吃快取續跑）。

也可直接帶參數（給排程／批次用）：

```
py scripts\ocr_check.py --target mirapri  --mode missing  --limit 50
py scripts\ocr_check.py --target curated  --mode confirmed
py scripts\ocr_check.py --target uploads  --images "C:\路徑\新截圖"
py scripts\ocr_check.py --target mirapri  --id <outfit_id>  --force
```

- `--target`：`mirapri`／`curated`／`uploads`（尚未進庫的圖）／`all`
- `--mode`（決定要看「哪些套」，比對範圍一律是整套）：
  - `missing`：只看「還有部位沒填取得方法」的套（待補的）
  - `confirmed`：只看「取得方法都填好」的套（改版復查名稱用）
  - `all`：全部
- `--limit N`：最多處理 N 套（大量圖時分批跑）
- `--force`：忽略快取重新 OCR
- `--self-test`：不呼叫 Ollama，用假 OCR 驗證流程能跑

### OCR 能做 / 不能做（重要）

- 能：① 驗證圖上有畫的裝備名　② 抽染色　③ 找抓漏。
- 種族（race）：曾試過讓 OCR 看角色外觀判種族，但配裝圖的頭飾會干擾（鹿角/角造型帽誤判成 aura、帽子蓋住真耳朵），準度不足已移除；種族維持手動填。
- **不能讀「取得方法（source）」**——圖上沒這資訊，source 仍要靠 sources.json／手動。
- 比對「整套有畫出來的裝備」，不是只比未填 source 的部位，命中率才反映真實 OCR 準度。
  飾品／武器等圖上常沒畫的部位歸 `not_shown`，不列入命中率、不算需確認。

### 已 OCR 過的會跳過

- `data/ocr_cache.json` 記錄每張圖的原始 OCR 結果（以檔案修改時間+大小為憑），
  同一張圖沒變就用快取、不重跑（要重跑加 `--force`）。改了降噪/比對邏輯後直接重跑，
  會吃快取、瞬間重算，不必重新 OCR。

### 自動降噪

腳本對 OCR 結果做四項清理，讓報告更乾淨：

- 比對前先去掉資料裡重複的同名部位（避免同一條報好幾遍）
- 把黏在裝備名後面的染色切出來（例：「メイドブルマ スートブラック」→ 裝備名 + 染色）
- 用 `data/dye_names_ja.json`（官方 146 色）過濾假染色，並把 OCR 錯字校回官方名
  （例：スーツブラック→スートブラック、スノーホワイト→スノウホワイト）
- 「資料有但 OCR 沒讀到」依相似度分兩類：`not_shown`（圖上多半沒擺，耳飾／武器常見，低優先）
  與 `maybe_wrong`（名稱可能有出入，需確認）。純 not_shown 不算需確認

> 染色三份對照檔（`dye_names_ja.json`／`dye_ja_to_zh.json`／`dye_aliases.json`）由
> **`py scripts\build_dye_names.py --apply`** 從主庫產生（categoryId 55 染料，且日文名須以
> `カララント:` 開頭——分類裡還混著色素／生漆，那些不是可染的顏色）。缺檔時腳本照樣可跑，
> 只是不過濾染色。
>
> ⚠ **台服改版後必跑這支**。2026-08-12 前它是手工維護的，凍在 146 色，結果 7.21 的 11 個新色
> 不是留白而是被 `snap_dye()` 的模糊比對**指派成最像的舊色**（メタリックルビーレッド 顯示成
> 寶石紅，58 件）。細節見 [知識庫 §4.24](../../docs/專案慣例與記憶.md)。

### 輸出（給人看 + 給 Claude 確認）

- `data/OCR檢查報告.md`：開頭有總命中率（圖上有畫的名稱驗證 hit/shown），
  逐套分「需確認」與「全部吻合」。需確認再細分：名稱可能不符、抓漏、可補染色、
  圖上沒畫（<sub> 低優先）。每套標 `驗證 hit/shown`。
- `data/ocr_check_result.json`：結構化結果，含全域 `verify_hit/verify_shown`，
  每套 `diff.verify`、每個 missing 帶 `likely`（not_shown／maybe_wrong），給 Claude 逐項確認用。

### 種族代碼與官方名稱（重新確認過）

| code | 繁中 | EN | code | 繁中 | EN |
|------|------|----|------|------|----|
| hyur | 人族 | Hyur | aura | 敖龍族 | Au Ra |
| elezen | 精靈族 | Elezen | hrothgar | 硌獅族 | Hrothgar |
| lalafell | 拉拉菲爾族 | Lalafell | viera | 維埃拉族 | Viera |
| miqote | 貓魅族 | Miqo'te | roegadyn | 魯加族 | Roegadyn |

> Hrothgar 舊資料誤寫成「赫羅斯加族」（音譯），已更正為官方「硌獅族」（index.html 的篩選按鈕與 RACE_ZH）。

### 把 OCR 結果寫回網站（apply_dyes.py）

`apply_dyes.py` 讀 `data/ocr_cache.json`（累積所有 OCR 過的圖）產出三份，build_site.py 會用：

1. `data/mirapri_piece_dyes.json` — **逐件染色** `{outfit_id: {裝備日文名: [繁中染色]}}`：
   OCR v2 的 pieces 已把「裝備名↔它下面的染色」配對好，apply_dyes 再用 best_match 把每件
   染色掛到該套記錄裝備上 → 彈窗**逐列顯示** dye1/dye2（比照精選套裝）。
   ⚠ **這份不可以去重**：兩個染色槽染同一色是有效資料，去重會讓第二槽變成「—」，
   照著配的人不會知道第二槽也要染（2026-08-23 補回 250 件，見知識庫 §4.28）。
   逐件轉繁中一律走 `ocr_check.dyes_to_zh()`，別自己寫 `dict.fromkeys()`。
2. `data/mirapri_dyes.json` — 整套繁中染色 `{outfit_id: [繁中染色]}`，當 **fallback**：
   尚未重跑成 v2（無逐件資料）的套，彈窗底部仍顯示「使用染色」整套清單。
   這份**是色票清單、該去重**——與上面那份形狀不同，別套用同一套邏輯。
3. `data/mirapri_visible.json` — 每套「圖上實際畫出來」的裝備（= OCR 有讀到的）。
   build_site.py 用它**濾掉替代裝備**：Mirapri 投稿常在同配方附替代款，原始清單會比圖片多；
   過濾後彈窗清單只剩圖上實際穿的。

> OCR 輸出格式版本 `OCR_SCHEMA_VER=2`：快取每筆帶 `ver` 與 `pieces`；`ver<2`（舊扁平）視為
> 過期、即使圖片未變也會重跑。改 prompt 後用 `--mode all` 即可全量遷移（resumable）。
> 縮圖長邊 `OCR_MAX_EDGE`（預設 1280；A/B 實測 1568/2048 零增益，故維持 1280）。

```
py scripts\ocr_check.py     # 1. 跑/吃快取，產生 v2 OCR 結果（選單一路 Enter＝全部）
py scripts\apply_dyes.py    # 2. 快取 → mirapri_piece_dyes.json + mirapri_dyes.json + mirapri_visible.json
py scripts\build_site.py    # 3. 填逐件染色、濾掉替代裝備，重建 mirapri_outfits.js
py scripts\resolve_ocr.py   # （選用）OCR 字串對回 DB 正式值 → data/OCR解析建議.md（人工審後再套）
```

### Claude 親讀的寫回路徑（每輪新投稿走這條，不是上面那條）

上面第 1 步是 Ollama。**新投稿的逐字轉錄一律由 Claude 親讀**（準度 99% vs 58%），讀完用
`inject_claude_ocr.py` 寫回快取，再接第 2 步：

```
py scripts\inject_claude_ocr.py 判讀.json                                   # dry-run
py scripts\inject_claude_ocr.py 判讀.json --apply                           # 寫入（自動備份）
py scripts\inject_claude_ocr.py 判讀.json --apply --allow-unknown "某裝備名"  # 具名放行道具庫缺口
```

判讀檔格式、兩個非做不可的行為（空判讀要**刪**不是跳過、名稱查無要**整批中止**）寫在該腳本檔頭。
**別再寫成 `scripts/_tmp_*.py`**——那個路徑被 `.gitignore` 擋著，之前每輪都得重寫一次。

**張數多時可用 Workflow 分批判讀（2026-09-20 起的做法）**：每批一個「判讀者」（逐張讀 2x 圖、每件
`look.py` 回查）＋一個「複核者」（拿判讀結果**重讀每一張**，被明確要求推翻前者：找漏件／多收／錯字／
染色錯）。判讀規則整段寫進 prompt（只收圖上有標籤的、每件回查、兩槽同色寫兩次、facewear 不收、
英文介面的染色是片假名讀回來的…），輔助腳本（`look.py`／`crop2.py`／`validate.py`）放暫存區給
agent 用。**複核者的每一處改動主 session 都要親自裁決**——它標「推定」的（例如依標籤底色與字寬
推染色）就是沒讀出來，要自己開圖確認；能讀就讀，讀不出就依既有慣例留白，不要讓 agent 的推論直接落地。
54 張＝4 個 agent、31 分鐘、367 次工具呼叫，主 session 只花在裁決與抽查。

**prompt 裡一定要有的兩條**（2026-09-30 補；少了它們 agent 會自己發明證據）：
- **讀不出來就說讀不出來**。放大到極限仍不可辨的標籤，該件不收、染色給 `[]`，寫進 issues。
  **禁止用「標籤寬度」「底色色相」這類間接證據推字**——那是猜不是讀（09-20 那輪 #062 的染色
  就是這樣被推出來的）。複核 agent 的每處改動要自報 `read`／`inferred`，`inferred` 的一律由
  主 session 親自開圖裁決。
- **標籤被圖片邊緣裁斷**時，可讀前綴在道具庫**唯一對應**一件才收（用 `look.py` 確認候選只有一個），
  候選兩個以上（例如 C1／C2）就不收。例外是「有獨立第二來源能補那一個字」：09-30 的 #045 手部
  裁在「クリティカルヒッツ」，但本筆 API 只列一個且為 C1、該清單另外 3 件都已在圖上逐件驗證正確，
  才據以補回——**這是第二來源補字，不是推字形**，兩者要分清楚。

**Workflow 撞 session 限額時**：先讀結果 diagnostics 給的 `journal.jsonl`——工具回傳可能全是
`failed:true`，但 journal 裡有已完成 agent 的完整結果（09-30 那輪靠它救回兩批共 43 套）。
`resumeFromRunId` 需要 `scriptPath` 仍讀得到，**中途換 cwd 會讓那個路徑失效**。
**連續失敗兩次就換手自己讀**，別再重投（細節見[知識庫 §4.95](../../docs/專案慣例與記憶.md)）。

**英文介面投稿的染色要特別小心**：裝備名是官方英文名（照 `item_fallback_multilang.json` 的 `en` 查得到），
但**染色名是片假名讀回來的英文詞、不是官方英文染劑名**。和製英語那幾個對不上——
`Shine Gold` 的官方英文是 Metallic Gold、`Gunmetal` 官方是 Gunmetal Black。
直接查 `dye_aliases.json` 會查無，而 `snap_dye()` 的模糊比對會**指派成最像的舊色**。
遇到查無先回查白名單確認，不要讓它猜（見[知識庫 §4.38](../../docs/專案慣例與記憶.md)）。

注意：過濾只對「有 OCR 過且至少認出 1 件」的套生效，沒 OCR 的套原樣保留以免誤刪；
另外若某件其實有穿但 OCR 沒讀到（例如耳飾太小），會被一起隱藏——這是「直接隱藏」策略的已知取捨。

### 後續校正

OCR 可能有錯字或幻覺，報告／JSON 出來後，可請 Claude 把 OCR 名稱比對
`maindb.load_items()`、`out_data/ja-items.msgpack` 校正，再把確認好的 source／染色寫回
`data/curated_outfits.json`，最後照「新增套裝的完整流程」跑 `update_all.py local` 重建。

## 輔助腳本位置

腳本儲存於 Claude 的工作資料夾（`/outputs/`），每次新對話後路徑可能改變，但可請 Claude 重新生成。

| 腳本 | 功能 |
|------|------|
| `lookup_sources.py` | 查詢所有裝備的取得方式，輸出 `source_results.json` |

（舊的 `update_md_sources.py`、`update_html_final2.py`、`add_job_tags.py` 已不需要：
資料改由 `data/curated_outfits.json` 直接維護，tag 由 build_site.py 自動推導。）

---

## 常見問題

**道具在 DB 裡找不到繁中名稱**  
→ 繁中版尚未更新到該 patch，留空即可，英文名稱仍可正常查詢。

**取得方式顯示「待確認」**  
→ `sources.json` 中無此道具來源（通常是更新 patch 或付費商城道具）。

**Mog Station 道具的 st 為何是 `store` 而非 `other`**  
→ `源:💎Mog Station` 開頭的自動對應 `store`，付費內容獨立分類。

**腳本中的 msgpack 套件**  
```bash
pip install msgpack --break-system-packages
```
