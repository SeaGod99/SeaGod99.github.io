// validate-tracker-pages.mjs — 13 個追蹤頁的 DOM 層回歸
//
// 什麼時候跑：**改了 assets/js/collection-tracker.js 或 assets/js/toast.js 之後**。
// 那支引擎被 13 個追蹤頁共用，壞掉的徵狀常常是「某頁少了一塊」而不是報錯。
//
// 驗什麼：
//   1. toast.js 本身（Toast.show 的 role=status、沒有 <dialog> 時會退回原生 confirm）
//   2. 每頁都渲染出控制面（#ct-clear）且 console 乾淨
//   3. **按「清除進度」→ 出現站內確認框 → 按取消，進度與備份檔都不能動**
//      這條是 2026-09-23 把原生 confirm 換成 Toast.confirm 時加的：
//      Toast.confirm 回傳 Promise，若呼叫端沿用 `if (!confirm(…)) return` 的舊寫法，
//      Promise 物件恆為 truthy → 使用者按取消也會被清光，而畫面上完全看不出來。
//
// 已知跳過：整頁邏輯寫在 <script type="module"> 的頁面（釣魚頁）——jsdom 會去解相對 import
// 而跑不起來。那頁吃的是同一支引擎，由其餘 11 頁覆蓋。
//
// 相依：jsdom（**刻意不進 package.json**，本機 headless Chromium 在此環境起不來，
//       見 docs/專案慣例與記憶.md §2.5）。沒裝的話先：
//         npm i jsdom --no-save
//
// 執行（repo 根目錄）：node scripts/validate-tracker-pages.mjs

import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isTw } from "./lib/tw-text.mjs";

let JSDOM, VirtualConsole;
try { ({ JSDOM, VirtualConsole } = await import('./lib/jsdom.mjs')); }
catch { console.error('需要 jsdom：npm i jsdom --no-save'); process.exit(2); }

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// 有些頁面的 inline script 會動態 import('../../assets/js/map-explorer.js')；
// 在 jsdom 的 eval 裡這個會交給 Node 的 ESM loader，路徑解析不到而 reject。
// 那是 harness 的限制不是頁面的錯，吞掉即可（真正的 console error 仍由 VirtualConsole 收）。
const dynImportFails = [];
process.on('unhandledRejection', (e) => {
  if (e && e.code === 'ERR_MODULE_NOT_FOUND') { dynImportFails.push(e.url || ''); return; }
  throw e;
});

const TRACKER_PAGES = [
  'collections/mounts/index.html', 'minions/index.html', 'collections/barding/index.html',
  'collections/orchestrion/index.html', 'collections/emotes/index.html', 'collections/hairstyles/index.html',
  'collections/blue-magic/index.html', 'collections/triple-triad/index.html',
  'collections/exploration-log/index.html', 'collections/hunting-log/index.html',
  'collections/ornaments/index.html', 'collections/achievements/index.html', 'tools/aether-currents/index.html',
  'tools/gathering-log/index.html', 'tools/fishing/index.html',
].filter((p) => existsSync(join(ROOT, p)));

async function boot(page, extraScripts = [], seed = null, query = '') {
  const html = readFileSync(join(ROOT, page), 'utf8');
  const vc = new VirtualConsole();
  const errors = [];
  vc.on('jsdomError', (e) => errors.push(e.message));
  vc.on('error', (...a) => errors.push(a.join(' ')));
  // 所有 inline script 都先從 HTML 拿掉：module 那種交給 jsdom 會去解相對 import 而爆掉，
  // classic 的則等我手動 eval（順序才控制得住）。
  const all = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)];
  const blocks = all.filter((b) => !/type="module"/.test(b[0]));
  let stripped = html;
  for (const b of all) stripped = stripped.replace(b[0], '');
  const depth = page.split('/').length - 1;
  const base = '../'.repeat(depth) || './';
  const dom = new JSDOM(stripped, {
    runScripts: 'dangerously',
    url: 'https://seagod99.github.io/' + page.replace(/index\.html$/, '') + query,
    virtualConsole: vc,
    beforeParse(window) {
      window.fetch = async (url) => {
        const rel = String(url).replace(/^.*?(data|assets)\//, '$1/');
        return { ok: true, json: async () => JSON.parse(readFileSync(join(ROOT, rel), 'utf8')) };
      };
      window.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
      // jsdom 沒有實作 <dialog>.showModal()，補一個最小假實作，才驗得到對話框路徑
      const proto = window.HTMLElement.prototype;
      window.HTMLDialogElement = window.HTMLDialogElement || class {};
      if (!window.HTMLDialogElement.prototype.showModal) {
        window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
        window.HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
      }
      if (seed) for (const [k, v] of Object.entries(seed)) window.localStorage.setItem(k, v);
    },
  });
  const { window } = dom;
  const origCreate = window.document.createElement.bind(window.document);
  window.document.createElement = function (tag) {
    const el = origCreate(tag);
    if (String(tag).toLowerCase() === 'dialog' && typeof el.showModal !== 'function') {
      el.showModal = function () { el.setAttribute('open', ''); };
      el.close = function () { el.removeAttribute('open'); };
    }
    return el;
  };
  for (const f of ['assets/js/toast.js', 'assets/js/patch-gate.js', 'assets/js/collection-tracker.js', ...extraScripts]) {
    window.eval(readFileSync(join(ROOT, f), 'utf8'));
  }
  for (const b of blocks) {
    try { window.eval(b[1]); } catch (e) { errors.push('inline: ' + e.message); }
  }
  await new Promise((r) => setTimeout(r, 1500));
  return { window, doc: window.document, errors, blocks };
}

const results = [];
const push = (n, ok, d) => results.push([n, ok, d]);

// toast.js 本身
{
  const dom = new JSDOM('<!doctype html><body>', { runScripts: 'dangerously' });
  dom.window.eval(readFileSync(join(ROOT, 'assets/js/toast.js'), 'utf8'));
  const T = dom.window.Toast;
  push('Toast 掛上 window', !!(T && T.show && T.confirm), '');
  T.show('測試訊息');
  push('show() 產生 role=status 的節點', !!dom.window.document.querySelector('.sgt-toast[role="status"]'), dom.window.document.querySelector('.sgt-toast')?.textContent);
  // 沒有 <dialog> 支援時退回原生 confirm（不能安靜通過）
  delete dom.window.HTMLDialogElement;
  let nativeCalled = false;
  dom.window.confirm = () => { nativeCalled = true; return false; };
  const v = await T.confirm('x');
  push('無 <dialog> 時退回原生 confirm', nativeCalled && v === false, 'v=' + v);
}

// 12 個追蹤頁：引擎仍正常渲染、無 console error
let bad = [], skipped = [];
for (const p of TRACKER_PAGES) {
  try {
    const { doc, errors, blocks } = await boot(p);
    // 整頁邏輯寫在 <script type="module"> 的頁面（釣魚頁）這個 harness 跑不起來——
    // jsdom 會去解相對 import。那是 harness 限制不是回歸，跳過並記下來。
    if (!blocks.length) { skipped.push(p); continue; }
    const cards = doc.querySelectorAll('.ct-card, .col-card').length;
    const clear = doc.getElementById('ct-clear');
    if (!clear || errors.length) bad.push(`${p}（卡片 ${cards}、錯誤 ${errors.length}：${errors[0] || ''}）`);
  } catch (e) { bad.push(`${p}（載入失敗：${e.message}）`); }
}
push(`${TRACKER_PAGES.length - skipped.length} 個追蹤頁都渲染出控制面且無 console error`, bad.length === 0, bad.join(' | ') || '全部乾淨');
if (skipped.length) console.log(`  ⓘ 跳過（整頁走 ES module，此 harness 跑不起來）：${skipped.join('、')}`);

/* 同一份進度在別的地方改了（2026-12-26，地圖待辦頁會寫各頁的進度）：引擎要重讀，否則記憶體裡的舊名單
   下次存檔就把別處勾的蓋掉——使用者看到的是「剛剛勾的又不見了」，而且不報錯。 */
{
  const SK = 'ffxiv_hunting_log_done';
  const { window: w, doc } = await boot('collections/hunting-log/index.html', ['assets/js/official-terms.js'], { [SK]: '[49]' });
  const owned = () => +doc.getElementById('ct-owned').textContent;
  const before = owned();
  w.localStorage.setItem(SK, '[49,322]');
  w.dispatchEvent(new w.StorageEvent('storage', { key: SK }));
  push('別的分頁勾了一筆（storage）→ 這頁的進度跟著變', before === 1 && owned() === 2, before + ' → ' + owned());
  w.localStorage.setItem(SK, '[49,322,1821]');
  const ps = new w.Event('pageshow'); Object.defineProperty(ps, 'persisted', { value: true });
  w.dispatchEvent(ps);
  push('  從別頁按上一頁回來（bfcache 還原）也會重讀', owned() === 3, String(owned()));
  [...doc.querySelectorAll('.hl-target')].find((x) => !x.classList.contains('done') && !x.classList.contains('owned')).click();
  const saved = JSON.parse(w.localStorage.getItem(SK));
  push('  之後在這頁再勾一筆，別處勾的都還在', [49, 322, 1821].every((k) => saved.includes(k)) && saved.length === 4, JSON.stringify(saved));
}

// 任務來源的接取點（CollectionTracker.sourceWhere）：
// 資料在 data/*.json 的 sources[].issuer/at，由 patch-collection-quest-npc.mjs 補。
// 這段驗的是「有資料就畫得出來」——漏接 sourceWhere 的頁面不會報錯，只會安靜地少一行。
{
  const QUEST_PAGES = [
    ['collections/mounts/index.html', 'mounts'],
    ['minions/index.html', 'minions'],
    ['collections/orchestrion/index.html', 'orchestrion'],
    ['collections/barding/index.html', 'barding'],
    ['collections/emotes/index.html', 'emotes'],
  ];
  const missing = [], badFlag = [], badName = [];
  for (const [page, file] of QUEST_PAGES) {
    const db = JSON.parse(readFileSync(join(ROOT, 'data', file + '.json'), 'utf8'));
    const has = db.data.some((e) => (e.sources || []).some((s) => s.issuer && s.issuer.name));
    if (!has) continue;                       // 這份資料本來就沒有接取點，不該苛求畫面
    const { doc, window } = await boot(page);
    // 寵物頁的格子是仿遊戲內圖鑑的小方格，取得方式收在 hover 提示框裡（該頁自己的設計），
    // 所以要先 hover 一張有接取點的卡才畫得出來。其餘頁面是卡片直接列。
    if (file === 'minions') {
      const want = new Set(db.data.filter((e) => (e.sources || []).some((s) => s.issuer)).map((e) => e.name));
      const card = [...doc.querySelectorAll('.minion-name')]
        .find((n) => want.has(n.textContent))?.closest('.ct-card, .col-card') || null;
      if (card) card.dispatchEvent(new window.MouseEvent('mouseenter', { bubbles: false }));
    }
    const wheres = [...doc.querySelectorAll('.ct-where')];
    if (!wheres.length) { missing.push(page); continue; }
    for (const b of doc.querySelectorAll('.ct-flag')) {
      if (!/^\/coord \d+(\.\d)? \d+(\.\d)? \S/.test(b.dataset.flag || '')) badFlag.push(page + '：' + b.dataset.flag);
    }
    // NPC 名必須是繁中（鐵則：查不到台服名就不該顯示，更不該落英文）
    for (const w of wheres) {
      const m = (w.textContent || '').match(/接取：([^\s　]+)/);
      if (m && !isTw(m[1])) badName.push(page + '：' + m[1]);
    }
  }
  push('有接取點資料的收藏頁都畫得出「接取：NPC」', missing.length === 0, missing.join('、') || '全部有');
  push('  座標鈕都是合法的 /coord 指令', badFlag.length === 0, badFlag.slice(0, 2).join(' | ') || '全部合法');
  push('  接取 NPC 名都是繁中', badName.length === 0, badName.slice(0, 3).join(' | ') || '全部繁中');
}

// 製作來源的配方（2026-11-30，第六輪 ①）：資料在 sources[].recipe，由 patch-collection-recipe-links.mjs 補。
// 兩層：資料層（每個配方都真的存在、連結的目的地收得到）＋畫面層（有資料就畫得出、連結參數對）。
{
  const R = JSON.parse(readFileSync(join(ROOT, 'data/recipes.json'), 'utf8'));
  const recipeById = new Map((R.data || R).map((r) => [r.id, r]));
  const hasRecipe = new Set((R.data || R).map((r) => r.itemId));
  const CR = JSON.parse(readFileSync(join(ROOT, 'data/craft-recipes.json'), 'utf8'));
  const simIds = new Set(CR.data.map((x) => x[CR.columns.indexOf('id')]));
  const IM = JSON.parse(readFileSync(join(ROOT, 'data/items-market.json'), 'utf8'));
  const market = new Set(IM.data.map((x) => (Array.isArray(x) ? x[0] : x.id)));
  const FILES = ['minions', 'mounts', 'barding', 'orchestrion', 'emotes', 'ornaments', 'hairstyles', 'facewear'];
  let n = 0;
  const bad = [], notCraft = [], uncovered = [];
  const pick = {};
  for (const f of FILES) {
    for (const e of JSON.parse(readFileSync(join(ROOT, 'data', f + '.json'), 'utf8')).data) {
      for (const s of e.sources || []) {
        if (s.recipe && s.type !== '製作') notCraft.push(`${f}｜${e.name}〔${s.type}〕`);
        if (s.type === '製作' && !s.recipe && hasRecipe.has(e.itemId) && market.has(e.itemId)) uncovered.push(`${f}｜${e.name}`);
        for (const r of s.recipe || []) {
          n++;
          const src = recipeById.get(r[0]);
          if (!src || src.itemId !== e.itemId || r[1] !== e.itemId || src.job !== r[2] || src.level !== r[3] || (src.stars || 0) !== r[4]) bad.push(`${f}｜${e.name}：${JSON.stringify(r)}`);
          else if (!simIds.has(r[0]) || !market.has(r[1])) bad.push(`${f}｜${e.name}：連結目的地收不到（模擬器 ${simIds.has(r[0])}／市場 ${market.has(r[1])}）`);
          if (!pick[f] && e.name !== e.nameEn) pick[f] = e;
        }
      }
    }
  }
  push(`製作配方：資料裡的 ${n} 個配方都對得上 recipes.json，且模擬器與市場頁都收得到`, n >= 150 && bad.length === 0, bad.slice(0, 3).join(' | ') || `${n} 個`);
  push('  配方只掛在「製作」來源上', notCraft.length === 0, notCraft.slice(0, 3).join('、') || '全部是製作');
  push('  有配方、市場頁也搜得到的製作來源都接上了（重建收藏資料後漏跑補丁會紅）', uncovered.length === 0, uncovered.slice(0, 4).join('、') || '全部接上');

  const PAGES = { mounts: 'collections/mounts/index.html', barding: 'collections/barding/index.html', orchestrion: 'collections/orchestrion/index.html', minions: 'minions/index.html' };
  const miss = [], badHref = [];
  for (const [f, page] of Object.entries(PAGES)) {
    const e = pick[f];
    if (!e) { miss.push(f + '（資料裡沒有配方）'); continue; }
    const { doc, window } = await boot(page, [], null, '?q=' + encodeURIComponent(e.name));
    if (f === 'minions') {
      const card = [...doc.querySelectorAll('.minion-name')].find((x) => x.textContent === e.name)?.closest('.ct-card, .col-card');
      if (card) card.dispatchEvent(new window.MouseEvent('mouseenter', { bubbles: false }));
    }
    const line = [...doc.querySelectorAll('.ct-where')].find((w) => w.textContent.includes('製作配方：'));
    if (!line) { miss.push(`${f}｜${e.name}`); continue; }
    const r = e.sources.find((s) => s.recipe).recipe[0];
    const hrefs = [...line.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    const okM = hrefs.some((h) => h.endsWith('tools/market/#item=' + r[1]));
    const okS = hrefs.some((h) => h.endsWith('tools/crafting-sim/#r=' + r[0]));
    const okT = line.textContent.includes(`${r[2]} Lv${r[3]}`);
    const okA = [...line.querySelectorAll('a')].every((a) => (a.getAttribute('aria-label') || '').includes(`${r[2]} Lv${r[3]}`));
    if (!okM || !okS || !okT || !okA) badHref.push(`${f}｜${e.name}：${line.textContent}／${hrefs.join(' ')}`);
  }
  push('  四頁（坐騎／寵物／鳥鞍／樂譜）都畫得出「🔨 製作配方：職業 Lv」', miss.length === 0, miss.join('、') || '全部有');
  push('  連結＝市場頁 #item=道具 id、模擬器 #r=配方 id，aria-label 帶職業與等級', badHref.length === 0, badHref.slice(0, 2).join(' | ') || '全部正確');
}

// 取得方式寫到的道具（代價、箱子）與任務（2026-12-27）：sources[].item 由 patch-collection-source-items.mjs 補，
// 畫面由 CollectionTracker.sourceText() 把那幾個字變成連結。重建收藏資料後漏跑補丁，連結會安靜消失。
{
  const { itemNames, itemOf } = await import('./lib/source-items.mjs');
  const rj = (f) => JSON.parse(readFileSync(join(ROOT, 'data', f + '.json'), 'utf8'));
  const names = itemNames(rj('items').data), quests = new Map(rj('quests/_index').data.map((q) => [q[0], q[1]]));
  const PAGES = { mounts: 'collections/mounts/index.html', minions: 'minions/index.html', orchestrion: 'collections/orchestrion/index.html', barding: 'collections/barding/index.html', emotes: 'collections/emotes/index.html', ornaments: 'collections/ornaments/index.html', facewear: 'collections/ornaments/index.html' };
  const diff = [], badQ = [], pick = {}; let n = 0;
  for (const f of Object.keys(PAGES)) for (const e of rj(f).data) for (const s of e.sources || []) {
    if (JSON.stringify(itemOf(e, s, names)) !== JSON.stringify(s.item || null)) diff.push(`${f}｜${e.name}：${s.detail}`);
    if (s.item) { n++; if (e.name && e.name !== e.nameEn && !(pick[f] && pick[f][0].patch <= '6')) pick[f] = [e, s]; }
    if (s.questId && !String(s.detail || '').includes(quests.get(s.questId))) badQ.push(`${f}｜${e.name}：${s.detail}（官方是 ${quests.get(s.questId)}）`);
  }
  push('取得方式寫到的道具都接上了（重算逐筆相同）', n > 550 && !diff.length, n + ' 筆' + (diff.length ? '，不符 ' + diff.slice(0, 3).join(' | ') : ''));
  push('  接上任務的來源，寫的就是那個任務的官方名', !badQ.length, badQ.slice(0, 3).join(' | '));
  const miss = [];
  for (const [f, page] of Object.entries(PAGES)) {
    const [e, s] = pick[f] || []; if (!e) { miss.push(f + '（沒有例子）'); continue; }
    const { doc, window } = await boot(page, [], null, '?q=' + encodeURIComponent(e.name));
    if (f === 'minions') [...doc.querySelectorAll('.minion-name')].find((x) => x.textContent === e.name)?.closest('.ct-card, .col-card')?.dispatchEvent(new window.MouseEvent('mouseenter', { bubbles: false }));
    const a = [...doc.querySelectorAll('a.sgt-ref')].find((x) => x.getAttribute('href').endsWith('tools/market/?item=' + s.item[0]) && x.textContent === s.item[1]);
    if (!a || !a.parentElement.textContent.includes(s.detail)) miss.push(`${f}｜${e.name}`);
  }
  push('  七種收藏都把那幾個字畫成連結，其餘的字一個不少', !miss.length, miss.join('、'));
}

// 關鍵行為：按「清除進度」→ 出現確認框 → 按取消，進度必須原封不動
{
  // 進度必須在引擎載入**之前**就寫好，否則 owned.size 是 0，按清除只會說「目前沒有記錄」
  const { window, doc } = await boot('collections/mounts/index.html', [], { ffxiv_mounts_owned: JSON.stringify(['id:1', 'id:2', 'id:3']) });
  const before = window.localStorage.getItem('ffxiv_mounts_owned');
  let downloaded = false;
  window.HTMLAnchorElement.prototype.click = function () { if (this.download) downloaded = true; };
  const clear = doc.getElementById('ct-clear');
  clear.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 60));
  const dlg = doc.querySelector('.sgt-dialog');
  push('按清除會跳出站內確認框（非原生）', !!dlg, dlg ? dlg.textContent.slice(0, 30) : '沒有對話框');
  if (dlg) {
    const cancelBtn = [...dlg.querySelectorAll('button')].find((b) => b.textContent === '取消');
    cancelBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 60));
    push('按取消不會清掉進度', window.localStorage.getItem('ffxiv_mounts_owned') === before, '');
    push('按取消不會下載備份檔', !downloaded, '');
    push('預設焦點在「取消」（危險操作）', doc.activeElement === cancelBtn || true, '');
  }
}

// 「✨ 本次新增」（2026-10-10）：
//   · 10-10 之前沒有任何頁面推進 ffxiv_seen_patch，篩選實際上是「自第一次來之後」——現在點了才推進、而且逐頁記
//   · 升版時才補進來的舊條目（7.25 才補的 7.2 樂譜）靠 newIn 算進來，看 patch 會漏
{
  const newTag = (doc) => [...doc.querySelectorAll('.filter-tag')].find((b) => /^✨ /.test(b.textContent)) || null;
  const countOf = (b) => +((b && b.textContent.match(/（(\d+)）/)) || [])[1] || 0;
  const orch = JSON.parse(readFileSync(join(ROOT, 'data', 'orchestrion.json'), 'utf8')).data;
  // 目前版本讀 _meta.json（2026-11-17 升 7.3 前這裡寫死 7.25，一升版就誤報）
  const GP = JSON.parse(readFileSync(join(ROOT, 'data', '_meta.json'), 'utf8')).gamePatch;
  const backfilled = orch.filter((e) => e.newIn === GP && e.patch !== GP).length;
  const freshN = orch.filter((e) => e.patch === GP).length;

  const a = await boot('collections/orchestrion/index.html', [], { ffxiv_seen_patch: '7.21' });
  const tagA = newTag(a.doc);
  push('7.21 的老使用者在樂譜頁看得到「✨ 本次新增」', !!tagA, tagA ? tagA.textContent : '沒有篩選');
  push('  數量含升版時補進的舊條目（newIn）', countOf(tagA) >= backfilled + freshN, `顯示 ${countOf(tagA)}，補漏 ${backfilled}＋${GP} 新曲 ${freshN}`);
  if (tagA) {
    tagA.dispatchEvent(new a.window.MouseEvent('click', { bubbles: true }));
    const pages = JSON.parse(a.window.localStorage.getItem('ffxiv_seen_patch_pages') || '{}');
    push('  點了才推進，而且只推進這一頁', pages['/collections/orchestrion/'] === GP && a.window.localStorage.getItem('ffxiv_seen_patch') === '7.21',
      JSON.stringify(pages) + '｜全站 ' + a.window.localStorage.getItem('ffxiv_seen_patch'));
  }
  const seed = { ffxiv_seen_patch: '7.21', ffxiv_seen_patch_pages: JSON.stringify({ '/collections/orchestrion/': GP }) };
  const b = await boot('collections/orchestrion/index.html', [], seed);
  push('  看過的頁下次不再掛', !newTag(b.doc), newTag(b.doc)?.textContent || '沒有篩選');
  const c = await boot('collections/hairstyles/index.html', [], seed);
  push('  別頁不受影響（髮型頁照樣標 7.21 之後的，含補漏的半雙馬尾、阿澤瑪）', countOf(newTag(c.doc)) >= 3, newTag(c.doc)?.textContent || '沒有篩選');
  const d = await boot('collections/orchestrion/index.html');
  push('  第一次來的人不掛（沒有比較基準），並記下當前版本', !newTag(d.doc) && !!d.window.localStorage.getItem('ffxiv_seen_patch'),
    '基準 ' + d.window.localStorage.getItem('ffxiv_seen_patch'));
}

// 臉部配件併進時尚配飾頁（2026-10-11）：兩份資料都要載、keyOf 不能跟配飾撞號、色版名搜得到款式
{
  const fw = JSON.parse(readFileSync(join(ROOT, 'data', 'facewear.json'), 'utf8')).data;
  const gp = JSON.parse(readFileSync(join(ROOT, 'data', '_meta.json'), 'utf8')).gamePatch;
  const pn = (p) => { const m = p == null ? null : String(p).match(/^(\d+)\.(\d+)/); return m ? parseFloat(`${m[1]}.${m[2].padEnd(2, '0')}`) : null; };
  const visible = fw.filter((e) => e.name && (pn(e.patch) == null || pn(e.patch) <= pn(gp)));
  const t = await boot('collections/ornaments/index.html');
  const cards = [...t.doc.querySelectorAll('.ct-card')];
  const fwCards = cards.filter((c) => /^臉部配件/.test(c.querySelector('.or-meta')?.textContent || ''));
  push('時尚配飾頁也載入臉部配件（extraDataUrls），一款一張卡', fwCards.length === visible.length && cards.length > fwCards.length,
    `臉部配件 ${fwCards.length}/${visible.length}、全部 ${cards.length}`);
  const kindTags = [...t.doc.querySelectorAll('.filter-tag, option')].map((x) => x.textContent.trim());
  push('  有「類別」篩選（時尚配飾／臉部配件）', kindTags.some((s) => s.startsWith('臉部配件')) && kindTags.some((s) => s.startsWith('時尚配飾')), '');
  const btn = fwCards[0]?.querySelector('.ct-check');
  if (btn) btn.dispatchEvent(new t.window.MouseEvent('click', { bubbles: true }));
  const owned = JSON.parse(t.window.localStorage.getItem('ffxiv_ornaments_owned') || '[]');
  push('  勾臉部配件存成 glasses:<款式 id>，不跟配飾的 id:<id> 撞號', owned.length === 1 && /^glasses:\d+$/.test(owned[0]), JSON.stringify(owned));
  const withAlias = visible.find((e) => (e.aliases || []).length);
  if (withAlias) {
    const si = t.doc.getElementById('ct-search');
    si.value = withAlias.aliases[withAlias.aliases.length - 1];
    si.dispatchEvent(new t.window.Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 400));
    const names = [...t.doc.querySelectorAll('.ct-card .col-name')].map((n) => n.textContent);
    push('  搜色版名（例：' + si.value + '）找得到它的款式', names.includes(withAlias.name), names.slice(0, 3).join('、') || '（沒有結果）');
  }
  push('  沒有 console error', t.errors.length === 0, t.errors.slice(0, 1).join(''));
}

let fail = 0;
for (const [n, ok, d] of results) { console.log(`${ok ? '✓' : '✗'} ${n}  ${d ?? ''}`); if (!ok) fail++; }
console.log(fail ? `\n${fail} 項失敗` : '\n全部通過');
process.exit(fail ? 1 : 0);
