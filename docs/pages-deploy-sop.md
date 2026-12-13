# 網站部署改用 GitHub Actions（SOP）

> 第二輪路線圖 `pages-deploy-via-actions`（§7-2）。2026-10-03 建好。**2026-12-13 實測：還沒生效，網站仍是舊方式（從 main 分支發佈）**——證據見下面「現況」。
> 啟用要站主在 GitHub 設定頁按兩下——那是 repo 的管理設定，工作流程本身的權限改不到。

## 現況（2026-12-13 實測）

**還沒生效。網站仍走舊方式（從 main 分支發佈）。** 12-13 推 glamour 那一輪後確認部署時查到的，三個互相獨立的證據：

| 查什麼 | 結果 | 代表 |
|---|---|---|
| `pages.yml` 的執行紀錄（公開 API `actions/workflows/373808502/runs`） | 40 筆**全部 `skipped`**（含 12-13 `df644660`、12-01 `7708fc95`／`80b294aa`） | `if: vars.PAGES_VIA_ACTIONS == 'true'` 沒過 → **下面第 2 步的 repo 變數沒設成 `true`** |
| 內建的 `dynamic/pages/pages-build-deployment`（id 224693288） | 仍 active，每次推送都 **success** | **下面第 1 步的 Pages Source 還是「Deploy from a branch」**——切成 GitHub Actions 後這支就不會再跑 |
| 線上抓 `docs/`、`scripts/`、`build.json` | 前兩個回 **200**（它們都在 `EXCLUDE` 裡）、`build.json` 回 **404** | 線上是整包 main，不是 artifact |

所以 12-01 記的「設定頁的兩步都按了」**兩步都沒生效**。`pages.yml` 本身沒問題：YAML 合法、`on` 有 `push` 與
`workflow_dispatch`、GitHub 已把它註冊成 active。**要生效就把下面「啟用」的兩步重做一次，兩步都要。**

## 怎麼確認真的生效了

挑一條驗就夠：

- 線上 `https://seagod99.github.io/build.json` 回得出 JSON，且 `sha` 等於最後一個 commit（**舊方式沒有這個檔**）。
- 線上 `https://seagod99.github.io/docs/PROGRESS.md` 回 **404**（`docs/` 在 `EXCLUDE` 裡；舊方式會回 200）。
- Actions 頁「部署網站（GitHub Pages）」最新一筆**不是「略過」**，三個 job 都綠。

## 為什麼要換

| | 舊方式（從 main 分支發佈）← **現在是這個** | Actions 部署（**尚未生效**） |
|---|---|---|
| 發佈範圍 | git 追蹤的**全部**檔（32,106 檔／844.8MiB） | `scripts/build-pages-artifact.mjs` 挑出來的（31,763 檔／751.9MiB） |
| 1GB 上限的餘裕 | **約 109MiB**（用掉 88.6%） | 約 202MiB（用掉 78.8%，**省 92.9MiB**） |
| 機器人推送會不會部署 | 不一定（`GITHUB_TOKEN` 推送不保證觸發，週更才要補打 `pages/builds`） | 週更推送後主動 dispatch，**一定會跑** |
| 部署後確認 | 只有時尚品鑑週更會到線上看 | **每次**部署都比對線上 `build.json` 的 commit sha，對不上就開 issue |
| Jekyll | 會跑（所以需要 `.nojekyll`） | 不跑（`.nojekyll` 照樣留著，無害；切回來時還用得到） |

數字是 2026-12-13 實測（`node scripts/build-pages-artifact.mjs` dry-run ＋ `git ls-files -z | xargs -0 du -cb`）。
**單位**：MiB＝/1048576，上限一律以**保守的 1GB＝10⁹ bytes** 計（那支腳本就是這樣算的）；若用寬鬆的
1GiB＝1024MiB，餘裕分別是 179MiB／272MiB。

被排除的路徑與理由寫在 `scripts/build-pages-artifact.mjs` 的 `EXCLUDE`（`out_data/`、`scripts/`、`docs/`、
`tools/glamour/data/`、`tools/glamour/scripts/`、`*.md`、`*.bat`…）。那支有四道閘門，任何一道不過就中止、不會發佈半套網站：
必備檔都在（含底線開頭的 `_index.json`，§4.94）、`nav.js` 登記的每一頁都在、前端寫死的 `data/…json` 都在、
被排除的路徑沒有任何前端字串指向它。

## 啟用（兩步，順序不拘，兩步都做完才會開始部署）

1. **Settings → Pages → Build and deployment → Source** 改成 **GitHub Actions**。
2. **Settings → Secrets and variables → Actions → Variables 分頁 → New repository variable**：
   名稱 `PAGES_VIA_ACTIONS`、值 `true`。

做完之後：

- 到 **Actions → 部署網站（GitHub Pages）→ Run workflow** 手動跑一次，看三個 job（build／deploy／verify）都綠。
  **按了之後 Actions 頁沒出現新的一筆**（12-01 第一次啟用時按了兩次都這樣）→ 推一個 commit 到 main
  也會觸發，效果相同。12-13 查過公開 API：那兩次的 `workflow_dispatch` 執行紀錄是 0 筆，確實沒送出；
  但**變數沒設成 `true` 的話，dispatch 成功了也只會得到一筆「略過」**，所以先確認第 2 步。注意左側清單要選「部署網站（GitHub Pages）」，不是名字很像的「pages build and deployment」
  （那是舊方式的部署）。
- verify 會印「✓ 線上 build.json 已是 <sha>」。打開 `https://seagod99.github.io/build.json` 也看得到。
- 之後每次推到 main 都會自動部署；時尚品鑑週更推送後會自己叫這支。

## 回復舊方式

1. Source 改回 **Deploy from a branch**，分支 `main`、資料夾 `/ (root)`。
2. 刪掉 `PAGES_VIA_ACTIONS` 變數（或改成 `false`）。

兩步都做完就回到原狀；`pages.yml` 會變回每次推送「略過」，週更也會改回補打 `pages/builds`。

## 出事時

- 部署或線上確認失敗 → 會開一張標籤 `pages-deploy-bot` 的 issue（同一件事只開一張，之後改成留言）。
  **網站這時多半停在上一版**，不會壞成白頁——Pages 只有部署成功才換版。
- 常見原因：
  - **build 失敗**：多半是閘門擋下來的（例如新頁面忘了 commit、或前端開始讀一個被排除的路徑）。照錯誤訊息改
    `EXCLUDE` 或補檔。**不要為了讓它過就把閘門拿掉**。
  - **verify 逾時**：Pages 的 CDN 偶爾很慢。到 Actions 頁再 Run workflow 一次；連續失敗就先照上面回復舊方式。
- 本機想先驗「發佈檔能不能用」：
  ```
  node scripts/build-pages-artifact.mjs --out <暫存目錄>
  MSYS_NO_PATHCONV=1 node scripts/validate-pages.mjs --serve <暫存目錄>
  ```
  第二支會用真瀏覽器開每一頁，被排除而其實要用的檔會出現在「404」清單裡。

## 新增前端會讀的檔時

- 放在既有的前端目錄（`data/`、`assets/`、`tools/<頁>/`…）就會自動被發佈，不用改任何東西。
- 如果放進了 `EXCLUDE` 裡的路徑（例如 `tools/glamour/data/`），閘門④會擋下來——那時把檔搬到前端目錄，
  而不是把整個目錄從 `EXCLUDE` 拿掉。
