/* 水神的工具箱 — Service Worker（PWA 離線殼層）
 *
 * 策略：
 *  - 導覽請求（HTML）：network-first。線上一律拿最新頁面（部署更新即時生效），
 *    離線時回退快取；連快取都沒有才回退首頁。
 *  - 同源程式碼（.css / .js / .mjs）：network-first。這些是「改了就該立刻生效」的東西，
 *    走 stale-while-revalidate 會讓使用者第一次重整仍吃到舊版（要重整兩次才更新）。
 *    檔案都只有數十 KB，且 SW 的 fetch 仍走瀏覽器 HTTP 快取（多為 304），成本很低。
 *    離線時回退快取。
 *  - 資料庫（/data/ 底下）：network-first，但**最多等 DATA_WAIT_MS**，逾時就先用快取（2026-12-20）。
 *    逾時的那一次畫面用的是舊資料，背景下載完若**內容真的不同**，postMessage
 *    `{type:'sgt-data-updated'}` 給那一頁，由 theme.js 長一條「資料已更新 ↻」。
 *    ⚠ 比的是內容，**不可以比 ETag／Last-Modified**：GitHub Pages 的 ETag 是「部署時間-檔案大小」，
 *    每次部署全部的檔都會換，內容一個字沒動也一樣（實測見知識庫 §4.90）。
 *    原本是 stale-while-revalidate＋比 ETag，結果每次部署後每一頁都跳一次提示。
 *  - 其餘同源靜態資源（圖示、底圖）：stale-while-revalidate。
 *    先回快取讓畫面秒開，背景再更新快取供下次使用（圖換了不影響任何數字，不通報）。
 *  - 跨源請求（XIVAPI / Universalis / 外部圖床）：完全不介入，直接走網路，
 *    確保市價等即時資料不被快取污染。
 *  - 大檔（> MAX_CACHE_BYTES，如 glamour 的 10MB js）：不寫入快取，避免撐爆配額。
 *
 * 換版：CACHE_VERSION 由 `node scripts/bump-sw-version.mjs` 依共用資產內容雜湊產生，
 *      不要手改。改完 assets/ 下的 css/js 就跑一次（`--check` 可驗證是否已過期）。
 *
 * 注意：本站為 GitHub Pages 使用者頁（根網域託管），故 scope／start_url 皆為 "/"。
 */
const CACHE_VERSION = 'sgt-f1d40e51c1'; /* AUTO-BUMP */
const MAX_CACHE_BYTES = 5 * 1024 * 1024;
const DATA_WAIT_MS = 1500;   // 資料檔等網路的上限；超過就先用快取，不讓慢網路卡住整頁

// 安裝時預先快取的最小殼層（全站共用資源 + 首頁）
const PRECACHE = [
  '/',
  '/index.html',
  '/manifest.json',
  '/assets/css/tokens.css',   /* 全站 token 單一來源，每頁都載，缺了會整站掉色 */
  '/assets/css/common.css',
  '/assets/css/theme.css',
  '/assets/js/theme.js',
  '/assets/js/patch-gate.js',
  '/assets/icons/icon.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      // 個別加入：任一資源 404 不致讓整個安裝失敗
      .then((cache) => Promise.all(PRECACHE.map((u) => cache.add(u).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function tooBig(res) {
  const len = res.headers.get('content-length');
  return len && parseInt(len, 10) > MAX_CACHE_BYTES;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch (e) { return; }

  // 跨源（API、外部圖床）不介入
  if (url.origin !== self.location.origin) return;

  // 導覽（HTML）：network-first
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_VERSION).then((c) => c.put(req, copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match(req).then((r) => r || caches.match('/index.html')))
    );
    return;
  }

  // 同源程式碼（css / js / mjs）：network-first，離線才回退快取。
  // 避免「改了共用 js，使用者要重整兩次才生效」。
  if (/\.(css|m?js)$/i.test(url.pathname)) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok && res.type === 'basic' && !tooBig(res)) {
            const copy = res.clone();
            caches.open(CACHE_VERSION).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // 資料庫：network-first，最多等 DATA_WAIT_MS
  if (/^\/data\//.test(url.pathname)) {
    event.respondWith(dataResponse(event, url.pathname));
    return;
  }

  // 其餘同源靜態資源（圖示 / 底圖）：stale-while-revalidate
  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res && res.ok && res.type === 'basic' && !tooBig(res)) {
            const copy = res.clone();
            caches.open(CACHE_VERSION).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});

async function dataResponse(event, path) {
  const req = event.request;
  const cached = await caches.match(req).catch(() => undefined);
  let saved = Promise.resolve();   // 寫進快取的那一步：通報前要等它，不然使用者按了重新整理可能又拿到舊的
  const save = (res) => {
    if (!res || !res.ok || res.type !== 'basic' || tooBig(res)) return;
    const copy = res.clone();
    saved = caches.open(CACHE_VERSION).then((c) => c.put(req, copy)).catch(() => {});
  };
  if (!cached) {
    const res = await fetch(req);
    save(res);
    return res;
  }

  // 有快取可以退：新版要**整份下載完**才算拿到（只等標頭的話，慢網路會卡在下載內容那一段）
  const fresh = fetch(req).then(async (res) => {
    if (!res.ok) return null;      // 部署空檔的 404／5xx：用快取
    save(res);
    return { res, body: await res.clone().arrayBuffer() };
  }).catch(() => null);            // 離線：立刻用快取，不必等到逾時

  let timer;
  const late = new Promise((r) => { timer = setTimeout(() => r('late'), DATA_WAIT_MS); });
  const got = await Promise.race([fresh, late]);
  clearTimeout(timer);
  if (got !== 'late') return got ? got.res : cached;

  // 逾時：這一頁先用舊的，下載完再看內容有沒有變
  const old = cached.clone();
  event.waitUntil(fresh.then(async (f) => {
    if (!f || sameBytes(await old.arrayBuffer(), f.body)) return;
    await saved;
    await notify(event.clientId, path);
  }).catch(() => {}));
  return cached;
}

/** 兩份內容是不是逐 byte 相同 */
function sameBytes(a, b) {
  if (a.byteLength !== b.byteLength) return false;
  const x = new Uint8Array(a), y = new Uint8Array(b);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

/** 只通報**拿到舊資料的那一頁**——其他開著的分頁不見得用到這份檔 */
async function notify(clientId, path) {
  try {
    const c = clientId && await self.clients.get(clientId);
    if (c) c.postMessage({ type: 'sgt-data-updated', path });
  } catch (e) { /* 關掉的頁面：忽略 */ }
}
