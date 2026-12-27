// 「資料已更新 ↻」回歸 — 改完 sw.js 的快取策略、theme.js 的 SW 區、或 toast.js 必跑。
//
// 這條路徑整個是「不報錯的沉默」：
//   ① 網路太慢時 `data/*.json` 先用快取裡的舊資料，**畫面上完全看不出來**。
//      提示沒長出來的話，使用者會拿舊數字做決定。
//   ② 反過來，**比對太寬鬆就會每次部署後每一頁都喊一次狼來了**。2026-12-20 前就是這樣：比的是 ETag，
//      而 GitHub Pages 的 ETag 是「部署時間-檔案大小」，內容一個字沒動也會換。當時這支全綠——
//      它只驗「ETag 不同＝變了」，把錯的前提寫成了斷言。所以 ① 改成**把 sw.js 整支跑起來**，
//      餵它假的快取與網路，驗「回了哪一份、有沒有通報、通報給誰」。
//   ③ `Toast.action()` 忘了 `key` 去重的話，一個頁面載 20 份資料就疊 20 條提示。
//
// 需要 jsdom：npm i jsdom --no-save
// 執行（repo 根目錄）：node scripts/validate-sw-update.mjs

import { JSDOM, VirtualConsole } from './lib/jsdom.mjs';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..').split('\\').join('/');
const results = [];
const push = (n, ok, d) => results.push([n, ok, d]);

const SW = readFileSync(join(ROOT, 'sw.js'), 'utf8');
const THEME = readFileSync(join(ROOT, 'assets/js/theme.js'), 'utf8');
const TOAST = readFileSync(join(ROOT, 'assets/js/toast.js'), 'utf8');

// ── ① SW 端：把 sw.js 整支跑起來 ─────────────────────────
{
  const WAIT = Number((SW.match(/const DATA_WAIT_MS = (\d+);/) || [])[1]);
  push('資料檔等網路有上限（≤ 3 秒，慢網路不可以卡住整頁）', WAIT > 0 && WAIT <= 3000, WAIT + 'ms');

  const T = 80;   // 測試用的等待上限，其餘程式一字不改
  const code = SW.replace(/const DATA_WAIT_MS = \d+;/, 'const DATA_WAIT_MS = ' + T + ';');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const mk = (body, etag, status = 200) => {
    const r = new Response(body, { status, headers: { etag, 'last-modified': etag } });
    const basic = (x) => {                       // Node 的 Response.type 是 'default'，瀏覽器同源是 'basic'
      Object.defineProperty(x, 'type', { value: 'basic' });
      const clone = x.clone.bind(x);
      x.clone = () => basic(clone());
      return x;
    };
    return basic(r);
  };
  /** 跑一次請求。cached＝快取裡的 [內容, etag]、net＝{ body, etag, delay, status, fail } */
  async function run({ path = '/data/x.json', cached, net, mode = 'cors' }) {
    const handlers = {}, store = new Map(), posted = [], pending = [];
    const url = 'https://x' + path;
    if (cached) store.set(url, mk(...cached));
    const cache = { put: async (q, r) => { store.set(q.url, r); }, add: async () => {} };
    const caches = { open: async () => cache, keys: async () => [], delete: async () => true, match: async (q) => { const r = store.get(q.url || 'https://x' + q); return r && r.clone(); } };
    const client = (id) => ({ id, postMessage: (m) => posted.push([id, m, store.get(url) && store.get(url).headers.get('etag')]) });
    const self = { location: { origin: 'https://x' }, addEventListener: (t, f) => { handlers[t] = f; }, skipWaiting() {},
      clients: { claim() {}, get: async (id) => client(id), matchAll: async () => [client('me'), client('other-tab')] } };
    const fetch = async () => { await sleep(net.delay || 0); if (net.fail) throw new TypeError('offline'); return mk(net.body, net.etag, net.status); };
    new Function('self', 'caches', 'fetch', code)(self, caches, fetch);
    const t0 = Date.now();
    let answer;
    handlers.fetch({ request: { method: 'GET', url, mode }, clientId: 'me', respondWith: (p) => { answer = p; }, waitUntil: (p) => pending.push(p) });
    const res = await answer;
    const took = Date.now() - t0, body = await res.text();
    await sleep((net.delay || 0) + 40); await Promise.all(pending);
    return { body, took, posted, saved: store.get(url) && await store.get(url).clone().text() };
  }
  const OLD = ['{"v":1}', '"100-7"'], SLOW = T * 3;

  const [same, fresh, slowNew, slowSame, off, first, gap, icon] = await Promise.all([
    run({ cached: OLD, net: { body: '{"v":1}', etag: '"200-7"' } }),
    run({ cached: OLD, net: { body: '{"v":2}', etag: '"200-7"' } }),
    run({ cached: OLD, net: { body: '{"v":2}', etag: '"200-7"', delay: SLOW } }),
    run({ cached: OLD, net: { body: '{"v":1}', etag: '"200-7"', delay: SLOW } }),
    run({ cached: OLD, net: { fail: true } }),
    run({ net: { body: '{"v":2}', etag: '"200-7"', delay: SLOW } }),
    run({ cached: OLD, net: { body: 'not found', etag: '"200-9"', status: 404 } }),
    run({ path: '/assets/a.webp', cached: OLD, net: { body: 'NEW', etag: '"200-3"', delay: 20 } }),
  ]);
  push('重新部署、內容沒變（只有 ETag 換了）→ 不通報', same.posted.length === 0 && same.body === '{"v":1}', same.posted.length + ' 次');
  push('資料真的更新 → **直接拿到新的**，不必提示也不必重整', fresh.body === '{"v":2}' && fresh.posted.length === 0 && fresh.saved === '{"v":2}', fresh.body);
  push('網路太慢＋內容真的變了 → 先用快取、背景下載完通報一次', slowNew.body === '{"v":1}' && slowNew.took < SLOW && slowNew.posted.length === 1 &&
    slowNew.posted[0][1].type === 'sgt-data-updated', slowNew.took + 'ms 回應、通報 ' + slowNew.posted.length + ' 次');
  push('  只通報拿到舊資料的那一頁（其他分頁不受影響）', slowNew.posted.every((p) => p[0] === 'me'), slowNew.posted.map((p) => p[0]).join('、'));
  push('  通報時新版已經寫進快取（按重新整理一定拿得到新的）', slowNew.posted.length === 1 && slowNew.posted[0][2] === '"200-7"' && slowNew.saved === '{"v":2}', '');
  push('網路太慢＋內容沒變 → 用快取、不通報（不要喊狼來了）', slowSame.body === '{"v":1}' && slowSame.posted.length === 0, '');
  push('離線 → 立刻用快取，不等到逾時、不通報', off.body === '{"v":1}' && off.took < T && off.posted.length === 0, off.took + 'ms');
  push('沒有快取 → 等網路、不通報（第一次載入本來就是最新的）', first.body === '{"v":2}' && first.posted.length === 0, '');
  push('部署空檔回 404 → 用快取，而且不把 404 寫進快取', gap.body === '{"v":1}' && gap.saved === '{"v":1}' && gap.posted.length === 0, '');
  push('圖示與底圖仍是先回快取、背景更新、不通報（換了不影響任何數字）', icon.body === '{"v":1}' && icon.saved === 'NEW' && icon.posted.length === 0, '');

  const code2 = SW.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');   // 先拿掉註解再掃（§4.90）
  push('不拿 ETag／Last-Modified 判斷資料有沒有變', !/etag|last-modified/i.test(code2), '');
}

// ── ② theme.js 端：接線與一次只講一次 ───────────────────
{
  push('theme.js 聽 SW 的 message', /navigator\.serviceWorker\.addEventListener\('message'/.test(THEME), '');
  push('  只認 sgt-data-updated', /d\.type !== 'sgt-data-updated'/.test(THEME), '');
  push('  一次進站只提示一次（20 份資料不會疊 20 條）', /if \(notified\) return;/.test(THEME), '');
  push('  用 Toast.action 而不是自己做浮層', /window\.Toast\.action\(/.test(THEME), '');
  push('  帶 key 去重', /key: 'sgt-data-updated'/.test(THEME), '');
  /* **不可以自動重整。** 正在填表、正在看清單的人被重整會很惱人，
     而且這頁的資料本來就還能用（只是不是最新的）。 */
  const blk = THEME.slice(THEME.indexOf('sgt-data-updated'));
  push('  不自動重整（要使用者自己按）',
    /onClick: function \(\) \{ location\.reload\(\); \}/.test(blk) &&
    !/^\s*location\.reload\(\);/m.test(blk.replace(/onClick[\s\S]*?\},/, '')), '');
  /* Toast 還沒載好時什麼都不做——退回原生對話框會凍住整個分頁
     （ET 時鐘、鬧鐘倒數全停），代價比不提示高。
     ⚠ **要先把註解拿掉再掃**：theme.js 的說明文字本身就寫著那個函式名，
     直接掃原始碼會被自己的註解騙過去（第一版就是這樣，看起來像真的有呼叫）。 */
  const blkCode = blk.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  push('  Toast 沒載好時不退回原生對話框（那會凍住分頁）',
    !/\balert\s*\(/.test(blkCode), '');
}

// ── ③ Toast.action() 的行為 ─────────────────────────────
{
  const vc = new VirtualConsole();
  const errs = [];
  vc.on('jsdomError', (e) => errs.push(e.message));
  const dom = new JSDOM('<!doctype html><body>', { runScripts: 'outside-only', url: 'https://x/', virtualConsole: vc });
  const { window } = dom, doc = window.document;
  window.eval(TOAST);
  push('Toast 有 action()', typeof window.Toast.action === 'function', '');
  push('  原有的 show()／confirm() 還在',
    typeof window.Toast.show === 'function' && typeof window.Toast.confirm === 'function', '');

  let clicked = 0;
  const el = window.Toast.action('資料已更新', { label: '↻ 重新整理', key: 'k', onClick: () => { clicked++; } });
  push('  長出來了', !!el && !!doc.querySelector('.sgt-sticky'), '');
  push('  訊息與動作鈕都在', doc.querySelector('.sgt-sticky-msg').textContent === '資料已更新' &&
    /重新整理/.test(doc.querySelector('.sgt-sticky .sgt-btn.primary').textContent), '');
  push('  有 role="status"（讀得出來但不搶焦點）',
    doc.querySelector('.sgt-sticky').getAttribute('role') === 'status', '');
  push('  ✕ 有 aria-label（圖示鈕不能只有符號）',
    !!doc.querySelector('.sgt-sticky button[aria-label]'), '');

  // 同 key 不疊第二條
  const again = window.Toast.action('資料已更新', { label: '↻', key: 'k', onClick: () => {} });
  push('  同 key 只存在一則', again === null && doc.querySelectorAll('.sgt-sticky').length === 1,
    doc.querySelectorAll('.sgt-sticky').length + ' 條');

  /* **不會自動消失**：show() 3.2 秒就走，這則是「非做不可但不急」的事，
     走掉了使用者就永遠不知道自己在看舊資料。 */
  const before = doc.querySelectorAll('.sgt-sticky').length;
  await new Promise((r) => setTimeout(r, 400));
  push('  不會自動消失（show() 會，action() 不能）',
    doc.querySelectorAll('.sgt-sticky').length === before, '');

  // 按動作鈕：先關閉再呼叫 onClick
  doc.querySelector('.sgt-sticky .sgt-btn.primary').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  push('  按動作鈕會呼叫 onClick', clicked === 1, 'clicked=' + clicked);
  await new Promise((r) => setTimeout(r, 300));
  push('  按完就收起來', doc.querySelectorAll('.sgt-sticky').length === 0, '');

  // ✕ 只關閉、不呼叫 onClick
  let c2 = 0;
  window.Toast.action('m', { label: 'L', key: 'k2', onClick: () => { c2++; } });
  doc.querySelector('.sgt-sticky button[aria-label]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 300));
  push('  按 ✕ 只關閉、不執行動作', c2 === 0 && doc.querySelectorAll('.sgt-sticky').length === 0, 'c2=' + c2);

  // onClick 丟例外不可以讓提示留在畫面上
  window.Toast.action('m', { label: 'L', key: 'k3', onClick: () => { throw new Error('boom'); } });
  doc.querySelector('.sgt-sticky .sgt-btn.primary').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 300));
  push('  onClick 丟例外時提示仍然收起來', doc.querySelectorAll('.sgt-sticky').length === 0, '');

  push('  觸控裝置上動作鈕有 44px（沿用 .sgt-btn 的規則）',
    /@media \(pointer: coarse\)\{\.sgt-btn\{min-height:44px\}\}/.test(TOAST), '');
  push('  尊重 prefers-reduced-motion（沿用既有 keyframes 規則）',
    /prefers-reduced-motion: reduce\)\{\.sgt-toast/.test(TOAST), '');
  push('  無 console error', errs.length === 0, errs.slice(0, 1).join('') || '乾淨');
}

// ── ④ SW 版本號有跟著 assets 走 ─────────────────────────
{
  const m = SW.match(/CACHE_VERSION = '([^']+)'/);
  push('sw.js 的 CACHE_VERSION 是自動產生的', !!m && /AUTO-BUMP/.test(SW), m ? m[1] : '');
  push('  提醒：改完 assets/ 的 css/js 要跑 bump-sw-version.mjs',
    /bump-sw-version\.mjs/.test(SW), '');
}

let fail = 0;
for (const [n, ok, d] of results) { console.log(`${ok ? '✓' : '✗'} ${n}  ${d ?? ''}`); if (!ok) fail++; }
console.log(fail ? `\n${fail} 項失敗（共 ${results.length}）` : `\n全部通過（${results.length} 項）`);
process.exit(fail ? 1 : 0);
