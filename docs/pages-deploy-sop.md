# 網站部署改用 GitHub Actions（SOP）

> 第二輪路線圖 `pages-deploy-via-actions`（§7-2）。2026-10-03 建好，**2026-12-13 起已生效**（10-03 之後試過兩輪都沒生效，原因見下面「現況」）。
> 啟用要站主在 GitHub 設定頁按兩下——那是 repo 的管理設定，工作流程本身的權限改不到。

## 現況（2026-12-13 起：已生效）

**已生效。網站由 `pages.yml` 發佈，不再是整包從 main 分支發佈。** 第一次成功的 Actions 部署是
`4e96e36a`（2026-12-13 02:38Z）：build／deploy／verify 三個 job 全綠，同一次推送**沒有**再出現
`pages build and deployment`。上線驗證——`build.json` 的 `sha` 等於該 commit；`docs/PROGRESS.md`
與 `scripts/build-pages-artifact.mjs` 回 **404**（兩者都在 `EXCLUDE` 裡）；`data/_meta.json` 與
`data/item-sources/_index.json` 回 **200**（底線開頭的檔拿得到）。

> **`.nojekyll` 線上回 404 是正常的，不要去「修」它。** Actions 模式不跑 Jekyll，這個檔只有切回舊方式時
> 才需要；它仍在 repo 裡、也仍在發佈清單的必備檔閘門裡，只是 Pages 不對外供應這個路徑。要確認 Jekyll
> 沒在吃檔（§4.94），看的是上面那兩個**底線開頭的檔有沒有 200**，不是看 `.nojekyll`。

**前兩次啟用為什麼沒生效**（10-03 建好後試了兩輪都卡住，徵狀一模一樣，留著免得第三次再踩）：
`pages.yml` 每次推送都有跑、但結論都是 `skipped`，而內建的 `pages-build-deployment` 照常 success。
兩個原因各自獨立，**兩個都要對**：

- **變數沒被 `vars.` 讀到**——`vars.PAGES_VIA_ACTIONS` 只認 **Variables 分頁**的 **Repository variables**
  區塊。建成 secret（隔壁分頁）、或建在 **Environment variables**（這個 repo 有 `github-pages`
  environment）都會讓 `build` job 讀到空字串（它沒有宣告 environment），閘門永遠不過。
- **Source 沒真的切成 GitHub Actions**——判別方式：切成功之後，Settings → Pages 底下那組
  **Branch（`main` ／ `/ (root)`）選單會整個消失**；還看得到那組選單就是還沒切。

診斷手法（repo 是公開的，不必認證）：`https://api.github.com/repos/<owner>/<repo>/actions/workflows`
列出已註冊的 workflow，再用 `.../actions/runs?per_page=N` 看每一筆的 `conclusion`。
⚠ **`GET /repos/<owner>/<repo>/pages` 讀不到**（要管理權限，未認證回 404），所以不要指望用 API 讀設定
本身——**要看行為，不是看設定**。

## 怎麼確認真的生效了

挑一條驗就夠：

- 線上 `https://seagod99.github.io/build.json` 回得出 JSON，且 `sha` 等於最後一個 commit（**舊方式沒有這個檔**）。
- 線上 `https://seagod99.github.io/docs/PROGRESS.md` 回 **404**（`docs/` 在 `EXCLUDE` 裡；舊方式會回 200）。
- Actions 頁「部署網站（GitHub Pages）」最新一筆**不是「略過」**，三個 job 都綠。

## 為什麼要換

| | 舊方式（從 main 分支發佈） | Actions 部署 ← **現在是這個**（12-13 起） |
|---|---|---|
| 發佈範圍 | git 追蹤的**全部**檔（32,106 檔／844.8MiB） | `scripts/build-pages-artifact.mjs` 挑出來的（31,763 檔／751.9MiB） |
| 1GB 上限的餘裕 | 約 109MiB（用掉 88.6%） | **約 202MiB**（用掉 78.8%，**省 92.9MiB**）← 實際算額度的是這一欄 |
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
