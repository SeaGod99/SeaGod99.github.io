# 時尚品鑑推薦 — 週更操作手冊（SOP）

> **2026-07-25 大改版**：整條管線已程式化，週更從「照著十個步驟手工跑＋人工挑推薦裝」變成**跑一支腳本**。
> 本文件只留「怎麼跑、跑出問題怎麼辦」。改版的動機、推薦標準與版型設計見 [fashion-report-spec.md](fashion-report-spec.md)；
> 首跑探索的原始記錄留在 [fashion-report-workflow.md](fashion-report-workflow.md)（歷史文件，流程已被本檔取代）。

---

## 0. 什麼時候跑

一週只有兩個時間點有意義（皆為台北時間；官方是 PST 12:00 a.m.，固定 UTC-8 不套夏令時，故全年不漂移）：

| 時刻 | 發生什麼 | 該做什麼 |
|------|---------|---------|
| **週二 16:00** | 上一週收榜＋新主題與 4 提示同時揭曉（中間沒有空窗） | 等來源站更新後跑腳本 → 產出 `predicted` 版 |
| **週五 16:00** | 評分開放，社群約 1～3 小時後產出驗證解 | 傍晚後重跑腳本 → 產出 `verified` 版 |

> **「過渡期」不是遊戲造成的，是資料落後造成的。** 遊戲端週二 16:00 一刀切換；但來源站 fashionreportxiv 要幾十分鐘到幾小時才會換週。
> 這段期間腳本會**主動拒跑**（見下方錯誤訊息），前端則自動顯示「第 N 週尚未收錄」＋本週主題＋外部來源，並把上週資料降級為存檔。**不需要人工介入。**

---

## 0b. 自動化（2026-10-03 起，平常不用手動跑）

週更由 GitHub Actions 代跑：`.github/workflows/fashion-report.yml`。

- **什麼時候**：週二、週五 台北 16:30／18:30／21:00 各跑一次（來源站換週要幾十分鐘到幾小時，早的那次報「來源尚未換週」就空跑，由晚的補上）。
- **做什麼**：`build-fashion-report.mjs` → `validate-data.mjs` → `validate-fashion-render.mjs`，全過且資料有變才 commit `data/fashion-report.json`＋`data/_meta.json` 並推上 main（機器人：github-actions[bot]）。推完會讀線上的 `data/fashion-report.json` 確認週次真的變了；10 分鐘沒變就主動要求 Pages 重建（用 `GITHUB_TOKEN` 推送不一定會觸發部署）。
- **出錯時**：不推送，開一個標籤 `fashion-report-bot` 的 issue（已有開著的就改成留言）。另一支 `.github/workflows/fashion-report-check.yml` 每週三、六中午檢查資料是否落後，落後也開 issue——這是防「自動週更根本沒跑」（排程被延遲或停用）。
- **手動跑一次**：GitHub repo 的 Actions 頁 →「時尚品鑑自動週更」→「Run workflow」（publish 預設勾選＝會推送）。本機照下面第 1 節跑也完全可以，兩者不衝突（機器人推送前會先 rebase）。
- **改了那支 workflow 檔**：推上去會自動試跑一次，**不推送**，並檢查 token 的三個權限（推臨時分支再刪、建標籤、讀 Pages 設定）。2026-10-03 第一次試跑全過，報告「會更新到 week 453（verified）」。
- **本機開工前**：機器人每週會推兩次，記得先 `git pull`（repo 很大，timeout 拉長）。
- ⚠ **它的 checkout 是手寫的檔案清單**（`sparse-checkout`，只抓 790MB repo 裡用得到的部分）。**在別處給 `validate-data.mjs` 加檢查、而那條檢查要讀清單外的檔案，週更就會從此掛在「驗證」步驟，而且本機怎麼跑都正常**——2026-10-16 加的「版本號只有一份」要讀 `assets/js/patch-gate.js`，清單沒有 `assets/`，10-30 起每次都 ENOENT。清單已改成整個拿 `/assets/js/`。**改驗證腳本時回頭看一眼那份清單。**
- **怎麼查「自動化到底怎麼了」**（不必有 gh CLI，公開 repo 的這兩個端點不用 token）：
  ```bash
  # 每次跑的結論
  curl -s "https://api.github.com/repos/SeaGod99/SeaGod99.github.io/actions/workflows/fashion-report.yml/runs?per_page=10"     | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>JSON.parse(s).workflow_runs.forEach(r=>console.log(r.created_at,r.event,r.conclusion)))'
  # 哪一個步驟掛的（logs 要 token，steps 不用）
  curl -s "https://api.github.com/repos/SeaGod99/SeaGod99.github.io/actions/runs/<run id>/jobs"     | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>JSON.parse(s).jobs[0].steps.forEach(x=>console.log(x.conclusion,x.name)))'
  ```
  **`conclusion: success` 不代表有更新**：「來源尚未換週」與「週次狀態沒變」都是成功的空跑（步驟表上會看到「驗證」之後全是 skipped）。看步驟表比看結論準。
- **「確認網站真的更新了」失敗 ≠ 資料沒推上去**。那一步跑在 commit＋push **之後**：它讀線上 JSON 等 10 分鐘、沒變就 `POST repos/<repo>/pages/builds` 要求重建、再等 10 分鐘，還沒變才 exit 1。所以它失敗時資料通常已經在 git 裡了（2026-11-07 week 458 `predicted` 就是這樣，Pages 部署慢了 20 分鐘以上，機器人照規矩開了 issue，但同一晚的下一格就回報「週次狀態沒變」＝資料早就在了）。**看到這個失敗先查 `git log -- data/fashion-report.json`，不要急著重跑。**
- **夜裡第三格偶發掛在「跑週更腳本」**（2026-10-23、2026-11-14 各一次，都在台北 04:00 前後）。兩次都發生在同一晚前面兩格已經把資料推上去之後，所以沒有損失；logs 要 token 查不到原因，合理的嫌疑是來源站或 Universalis 當下抽風（查價重試三次就中止）。**只有在那一晚沒有任何一格成功時才需要追。**
- **目前的排程有一個固定缺口：週六凌晨跑完之後，下一次要等到週二深夜**（實際時間見下一條）。這段空窗讓兩種情況修不回來，三週內各發生一次：①week 458 在 11-07 拿到 `predicted` 後，等不到下一格就被來源站換成 459，**它的 `verified` 版永遠沒出現** ②week 460 的週二三格全空跑，站上從 11-17 16:00 到 11-21 01:03 **顯示了 3.5 天的上一週答案**。兩次落後檢查都正確通報（11-04、11-18），所以缺的不是偵測、是補跑。**2026-11-29 已補上** `0 2 * * 3`（實際約週三 15:00–17:00 台北，補 `predicted`）＋`0 2 * * 0`（約週日下午，補沒拿到的 `verified`），6 格變 8 格、每週對來源站多 2 次請求（站主決定）。week 461 又重演一次（3.4 天）之後才動手——**在那之前它在待辦裡擺了四週**。
- ⚠ **排程寫的時間跟實際跑的時間差 4.5～7.5 小時**（2026-10-31 實測，三支排程 workflow 都一樣）。GitHub 對 `schedule` 事件只保證「不早於」，免費方案、整點／半點尤其會被排隊。週更寫「週二／週五 台北 16:30／18:30／21:00」，近 8 次實際落在 **21:41～03:48**（常跨到隔天）；落後檢查寫週三／週六 12:00，實際 16:24～18:43；版本偵測寫 10:23，實際 16:01／16:45。**YAML 註解裡的台北時間要讀成「最早不會早於」**。推論也要跟著改：週二那三格其實都在深夜跑、距離週次在週二 16:00 換週已超過 6 小時，所以週二空跑**不是跑太早，是來源站（社群維護）自己還沒更新**。要加「週三補跑」的話寫 `0 2 * * 3` 實際大約落在週三 15:00–17:00 台北。
- **最快的「什麼時候開始落後」時間軸**＝`fashion-report-bot` 那個 issue 的留言史（目前是 [issue #1](https://github.com/SeaGod99/SeaGod99.github.io/issues/1)）：落後檢查與失敗通報都往同一個 issue 留言，日期一眼看完，不用翻 Actions。
- **誰真的推成功過**＝`git log --date=format-local:'%Y-%m-%d %H:%M %a' --pretty=format:'%h %ad %an %s' -- data/fashion-report.json`。機器人 commit 的時間分布比排程表更能看出哪一格有效。
- **要重現 CI 環境**（本機全過但 CI 掛掉時唯一可靠的辦法）：照清單做一份只有那些檔案的樹，再跑同樣三個指令。
  ```bash
  git archive HEAD package.json package-lock.json scripts data tools/fashion-report assets/js       out_data/npcs.msgpack out_data/shops.msgpack out_data/equipment.msgpack out_data/en-items.msgpack     | tar -x -C <空目錄>
  # node_modules 用目錄連結借過去（ESM 不吃 NODE_PATH）：cmd //c "mklink /J <空目錄>
ode_modules <repo>
ode_modules"
  ```

## 1. 跑就對了

```bash
node scripts/build-fashion-report.mjs        # 產出 data/fashion-report.json
node scripts/validate-data.mjs               # 資料驗收（必跑）
node scripts/validate-fashion-render.mjs     # 頁面 render 回歸（必跑，七個週狀態）
```

腳本會自己做完這些事，全部有驗收門檻，過不了就中止不出檔：

1. 抓 `fashionreportxiv.com/api/report-state`，**拿 API 週次比對本站時鐘**決定要不要動；`dyesFresh/easy80Fresh/easy100Fresh` 三旗標全 true 才標 `verified`
2. 抓四個部位的 `/api/hint`（間隔 1 秒禮貌延遲）
3. 英文名 →`en-items.msgpack`→ itemId →`items.json`台服名（對不到就報錯中止；台服無名者標為未開放、不顯示）
4. 提示分類與主題繁中化（XIVAPI 英文表對 row → 陸服 CSV 同 row → OpenCC；**簡轉繁、非台服官方譯名**，資料檔標 `hintSource/nameSource: "cn-hant"`）
5. XIVAPI 批次查 `DyeCount`／`EquipRestriction`（可否染色、性別種族限制）
6. 逐件解析取得方式、金幣價、販賣 NPC 與座標、貨幣與門檻（全離線，走 `scripts/lib/game-sources.mjs`）
7. 接上 `data/dyes.json` 得到每個指定色的取得方式、價格與門檻
8. **解最佳化**產出「拿滿 MGP」與「滿分」兩套完整配裝表（見 spec §2）
9. 拿來源站自家的 easy80／easy100 回頭**驗算計分公式**，對不上就中止（**準備期社群解還沒出時會跳過**，見 §2.6）

其他旗標：`--dry-run` 只印不寫、`--offline` 用 `out_data/cache/` 的上次回應（改邏輯時反覆測用）。

---

## 2. 會遇到的錯誤與處置

| 錯誤訊息 | 意思 | 處置 |
|---|---|---|
| `來源尚未換週：API week=443，本站時鐘 week=444` | 正常的換週真空期 | **什麼都不用做**，晚點再跑。前端已自動處理 |
| `英文名對不到物品 N 件` | 來源站出現本站 `en-items.msgpack` 沒有的新裝 | 重建 `en-items.msgpack`；急用可先人工確認該件是否台服未開放 |
| `⚠️ 來源品名少了所有格、以寬鬆比對救回 N 件` | **不是錯誤，是要你看一眼**。來源站的品名偶爾會掉所有格 | 核對印出的「來源名 → 遊戲名（台服名・id）」對得沒錯就好。詳見下方 |
| `染劑對不到 data/dyes.json：「X」` | **多半是台服升版後沒重跑染劑庫**（`dyes.json` 是 `items.json` 的衍生檔） | 先比對 `dyes.json` 與 `items.json` 的 `patch` 欄，不一致就跑 `node scripts/build-dyes.mjs`；重跑後仍對不到才是台服未實裝 |
| `Universalis 查價連續 3 次失敗` | 市場板查價掛了 | **稍後重跑**。不能放行——沒有價格的件會被當 0 元排序，產出「更便宜」的假最省解 |
| `⚠️ 有 N 件取得方式未收錄，已當門檻處理` | 離線來源還沒收錄那件怎麼拿（多半是剛開放的新道具） | **不是錯誤**。腳本已把它排到所有門檻之後，不會被當免費選進推薦。想真正修好就更新 `obtainable-methods.json`／`shops.msgpack` 的 dump |
| `計分公式驗算失敗：easy100 依公式只有 N 分` | 本週有公式沒涵蓋的規則（例如罕見的 +9 提示） | **不要硬改資料**，先人工確認實際規則，再更新腳本的 `SCORING` 常數 |
| 只在 CI：`ENOENT: … assets/js/patch-gate.js`（或其他清單外的檔） | workflow 的 `sparse-checkout` 沒抓到某個驗證要讀的檔 | 把那個路徑補進 `.github/workflows/fashion-report.yml` 的清單，並照 §0b 的辦法重現確認。**本機跑不出這個錯** |

### 2.1 來源站品名掉所有格（week 444 首見）

week 444 腿部清單送來 `Picaroon Trousers of Maiming`，但遊戲裡叫 `Picaroon's Trousers of Maiming`（已用 XIVAPI 確認**沒有**不帶所有格的同名物品，台服則有這三件：9952／9958／9970 歹徒制敵・強襲・游擊軟甲褲）。同一份清單裡的 `Flame Private's Sarouel` 卻是好的，所以這不是整站規則，是零星髒資料。

腳本的處置：精確比對失敗才退一步用「拿掉所有格後相同」的鍵再找，且**只接受唯一解**——配到兩件以上寧可讓它掛掉，也不默默選錯。每次動用都會印出來並寫進 `quality.looseMatched`，**每週要看一眼**。

### 2.2 非金幣的兌換貨幣一律有門檻（week 444 踩到的假結論）

week 444 第一版推薦排出「80 分只要 42 金幣」，因為身體部位的「鑽石禦敵戰甲」兌換價是**西格瑪戰鬥記錄之四 ×8**（零式戰利品），卻被判成 `access=open`、無門檻，等於把「要打零式」當成不用錢。

修法寫在 [`scripts/lib/game-sources.mjs`](../scripts/lib/game-sources.mjs) 的 `currencyGate()`：**只要兌換貨幣不是金幣（id 1），就一定掛門檻**，沒有白名單。認得出種類的給準確的門檻標籤（零式戰利品 raid、神典石 tome、軍票／金碟 grind、戰績 pvp、限時活動 event…），認不出來的給通用門檻 currency。各類的代價高低見 §2.5 的 `GATE_GIL`。寧可高估代價，也不要再把高難度內容講成免費。

> 一般化的教訓：**推薦器的預設值要往「代價被高估」偏**。少算成本會產生自信的錯誤建議，多算只是保守一點。

### 2.3 沒有 NPC 標價的件要去撈市價，不能當「未知」丟給排序

同樣是 week 444：把「價格不明」排在「金幣總額」前面比較，會逼出 12,680 金幣的解，只為了避開一支市場板染劑，而正解是 270 金幣。腳本現在會對「可上市場板但沒有 NPC 標價」的件打一次 Universalis（`quality.marketRefAt` 記錄抓取時間），拿參考價進成本模型；真的查不到報價（沒人上架）才算 unknown，並在頁面明說總額沒把它算進去。

### 2.4 未知部位代碼會中止（week 446 首次飾品週）

來源站的部位字彙是 `weapon / head / body / hands / legs / feet / ear / neck / wrist / ring / left_ring`（**注意是單數 ear、wrist，戒指是 ring 且左手另有 left_ring**）。腳本用 `KNOWN_SLOTS` 檢查，出現表外的值就中止並要你先確認那是防具還是飾品——因為認錯會同時弄錯基礎分（68／70）與提示分（+8／+6），卻算得出一個看似正常的分數。

week 446 是本站第一個飾品週（手鐲＝浴衣）。當時本站把飾品欄寫成 `wrists` 認不出來，基礎分用成 68，被「計分公式驗算失敗：easy80 依公式只有 78 分」擋下。**遇到這個錯誤先看提示部位裡有沒有飾品**。

### 2.5 門檻的金幣當量（`GATE_GIL`）

推薦器比的是「實付金幣 ＋ 門檻折算的金幣當量」，不是先比門檻再比錢。折算值定在 `build-fashion-report.mjs` 的 `GATE_GIL`：肯花時間就拿得到的（詩學／軍票／金碟／振興票）5,000、要先養別的東西的（部族聲望／製作職業／PvP）20,000、可能根本拿不到的（零式／限時活動／隨機掉落）200,000。同一種門檻只罰一次。

這些是**本站訂的估值、不是遊戲數據**，代表「你大概願意花多少錢換掉這個麻煩」。要調整就改這張表，不要去動比較器。

### 2.6 準備期出檔（`predicted`）要注意什麼

週二 16:00 提示揭曉後就可以跑，產出 `status: "predicted"`。此時來源站**只有 `hints` 是本週的**，`dyeData` 與 `easy80/easy100` 都還是上一週的殘值（API 只用 `dyesFresh`／`easy80Fresh`／`easy100Fresh` 為 false 表示，不會另外講）。腳本已據此：

- `dyesFresh=false` → **一格染色都不收**，輸出 `dyesPending: true`，前端顯示「本週指定染色尚未公布」
- `easy*Fresh=false` → **跳過計分公式驗算**（拿上週的解驗本週公式沒有意義，而且多半會剛好通過）
- 方案改用**不靠染色**的組合；配裝表仍維持六個染色部位各一列（版型不因缺資料而塌）

另外準備期的**接受裝備清單常常還沒補齊**（week 447 的頭部與身體各只有 1 件），所以 predicted 的推薦可能被之後找到的更便宜的件取代。**週五 16:00 評分開放、社群實測後要再跑一次**取得 `verified` 版。

> ⚠️ **`--offline` 的輸出不能當正式週更結果**：離線會跳過 Universalis 查價，市場板的件在成本模型裡變成 0 元，最佳解會被帶偏（week 447 實測：86 分方案從 180 金幣「變便宜」成 100，其實只是把沒查到價的件當免費）。腳本會印警告。`--offline` 只用於改邏輯時反覆測。

### 2.7 「取得方式未收錄」一律當門檻（week 449 踩到）

離線來源查不到取得方式的件，欄位長這樣：`access: "none"`、`gil: null`、`gate: null`——在成本模型裡等於**免費又沒門檻**，只有第三順位的 `unknown` 件數看得到它。week 449 第一版就這樣選了取得方式不明的羅蘭紫染劑，標題卻寫「80 分・**42 金幣・無門檻**」。

腳本現在對 `access === "none"` 的裝備與染劑一律掛上 `UNKNOWN_GATE`（`GATE_GIL.unknown = 100,000`），排在所有說得出作法的門檻之後——**使用者至少能照著「去打零式」行動，卻無法照著「不知道」行動**。前端也只印一顆「⚠ 取得方式未收錄」，不會出現空白的「—」標籤。

> 這是 week 443／444／449 同一個錯誤的第三次：**任何「資料裡是 null」的欄位都不能預設成 0**。新增成本來源時先問一句「查不到的時候會被當成多少？」

---

## 3. 跨週不變、不用每週跑的資料

這三份跑一次就好，只有在遊戲改版或發現錯誤時才重建：

```bash
node scripts/build-dyes.mjs             # data/dyes.json     全 125 支染劑的顏色／取得／價格／門檻（**台服每次升版必跑**，新版本會加新染劑）
node scripts/build-fashion-fillers.mjs  # data/fashion-fillers.json  每部位最便宜的可染填充裝
node scripts/build-fashion-themes.mjs   # data/fashion-themes.json   主題預查表（目前到 week 525）
```

---

## 4. 驗收

```bash
node scripts/validate-data.mjs              # 必跑
node scripts/validate-fashion-render.mjs    # 必跑：DOM stub 把頁面跑過七個週狀態（含第二張方案卡）
```

`validate-fashion-render.mjs` 不需要瀏覽器，直接 import 頁面的 module script、換掉 `Date.now` 逐一渲染六個正常狀態＋資料超前防呆＋方案對調（讓分頁裡的第二張卡也畫一次），檢查沒有洩漏 `undefined`／`NaN`。產出的 HTML 放在 `out_data/cache/fashion-render/`（不進 git），有疑問可以打開看。

> 這支以前放在 scratchpad，被系統清掉三次、每次都要重寫，2026-09-19 起收進 repo。

有瀏覽器時再開 `tools/fashion-report/index.html` 確認：週狀態列、兩套方案的成本摘要與門檻警示、染色表色票與取得方式、完整清單的篩選排序都正常，無 console error。

---

## 5. 歷史：這支腳本取代了什麼

改版前每週要手動跑 9 個步驟，其中**步驟 8「挑推薦裝」是純人工判斷**，導致每週產出的形狀都不一樣（440 給 4 件、441～443 給 3 件＋一段人工散文）。
舊流程還有兩個實質錯誤，已由新標準修正：

- **染劑成本完全沒算**。week 443 舊頁寫「省事 80 分・全程 116 金幣」，實際上它要染的萄乾棕只有南薩納蘭的蜥蜴人族雜用商人賣（**需部族聲望**）；100 分方案要的東洲藍是**刻木匠製作限定且不可交易**。新標準把兩者都算進去後，同一週的最省解變成 **146 金幣、0 支染劑、0 門檻**（80 分線）與 **472 金幣、0 支染劑、0 門檻**（100 分線）。
- **取得方式改用站內離線資料，不再逐件打 Garland Tools**。國際服 7.5 已把單色染劑整併下架，Garland／XIVAPI／英文 wiki 現在都查不到那些染劑的取得方式，對台服（目前 7.21，仍是舊染劑系統）而言等於失效來源（詳見 `scripts/lib/game-sources.mjs` 檔頭）。
