// validate-overlay.mjs — 浮動小窗回歸（jsdom）。改完 tools/overlay/、assets/js/pop-window.js、assets/js/my-targets.js、et-bar.js 的連結，
// 或 tools/now/reset-clock.js、window-calc.js 的介面之後必跑。
//
// 這頁最容易安靜壞掉的地方：
//   · 小窗會開一整晚。時間窗算好就記著，過了沒重算的話畫面會停在「剩 0:00」。
//   · 提示音只能在小窗開著時響，而且要傳 openTs（這一窗真正的起點），不然已經開著的窗每 2 分鐘重響一次。
//   · 「上次拉的大小」要跟開好的樣子比，不是跟要求的大小比——瀏覽器會把太大的窗縮小，比錯對象小窗會一次比一次小。
//
//   node scripts/validate-overlay.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

let JSDOM;
try { ({ JSDOM } = await import('./lib/jsdom.mjs')); } catch { console.error('需要 jsdom：npm i jsdom --no-save'); process.exit(2); }
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const results = [], push = (n, ok, d = '') => results.push([n, !!ok, d]);
const tick = (n = 0) => new Promise((r) => setTimeout(r, n));

// ── 頁面真的跑起來：用 Node 載入模組，把 jsdom 的 window／document 掛成全域 ──
const HTML = read('tools/overlay/index.html').replace(/<script[^>]*src="[^"]*"[^>]*><\/script>/g, '');
const dom = new JSDOM(HTML, { runScripts: 'outside-only', url: 'https://x.test/tools/overlay/', pretendToBeVisual: true });
const { window } = dom, doc = window.document, LS = window.localStorage;
const got = [];
globalThis.window = window; globalThis.document = doc; globalThis.localStorage = LS;
globalThis.fetch = window.fetch = async (u) => { const p = String(u).replace(/^(\.\.\/)+/, ''); got.push(p); return { ok: true, json: async () => JSON.parse(read(p)), text: async () => read(p) }; };
window.eval(read('assets/js/patch-gate.js')); globalThis.PatchGate = window.PatchGate;
window.eval(read('assets/js/et-alarm.js'));
// 記下每次 check 傳了什麼（真的引擎照跑，只是不出聲）
const checks = [], create = window.ETAlarm.create;
window.ETAlarm.create = (o) => { const a = create(o), c = a.check; a.chime = () => {}; a.check = (now, list, prime) => { checks.push({ now, list, prime }); return c.call(a, now, list, prime); }; return a; };
// 假的「永遠在最上層」小窗：另一個 document；innerWidth 可以自己改
let opened = [], shrink = 0;
const mkWin = (width, height) => {
  const w = new JSDOM('<!doctype html><body>', { pretendToBeVisual: true, url: 'https://x.test/' }).window, o = { w, every: [], closed: false };
  w.innerWidth = width; w.innerHeight = height - shrink;
  w.setInterval = (f, ms) => { o.every.push([f, ms]); return 1; };
  w.close = () => { if (!o.closed) { o.closed = true; w.dispatchEvent(new w.Event('pagehide')); } };
  opened.push(o); return w;
};
window.documentPictureInPicture = { requestWindow: async ({ width, height }) => mkWin(width, height) };

LS.setItem('ffxiv_fishing_targets', JSON.stringify([7948, 17589, 24993, 12803]));
LS.setItem('ffxiv_gathering_tracked', JSON.stringify([1014, 1015]));
LS.setItem('ffxiv_weather_watch', JSON.stringify([{ zone: 15, w: ['clearSkies'] }]));
LS.setItem('ffxiv_overlay', '{"wx":[15,25],"rows":');              // 壞掉的設定
LS.setItem('ffxiv_now_routine', JSON.stringify({ v: 1, items: [{ id: 'p:x', name: '<b>挑戰</b>', p: 'w' }], done: {} }));

const W = await import('../tools/overlay/widget.js');
const { nextWindows, statusOf } = await import('../assets/js/window-calc.js');
const { loadTargets } = await import('../assets/js/my-targets.js');

/* ① 設定的清洗 */
{
  const d = W.cleanCfg(null);
  push('① 沒有設定＝預設（時間、目標、重置都開，探索筆記不列）', d.clock && d.targets && d.reset && d.rows === 5 && d.off.join() === 'log' && d.box === null);
  const c = W.cleanCfg({ clock: 'yes', wx: [15, '15', -1, 'x', 25, 30, 31, 32], off: ['fish', '<img>'], rows: 999, size: 'huge', box: [1, 99999], foo: 1 });
  push('  不認得的值一律退回預設、地圖去重並封頂', c.clock === true && c.wx.join() === '15,25,30,31' && c.off.join() === 'fish' && c.rows === 5 && c.size === 'm' && c.box === null && !('foo' in c), JSON.stringify(c));
  push('  陣列、字串、數字都不當設定', [[], 'x', 3].every((x) => JSON.stringify(W.cleanCfg(x)) === JSON.stringify(d)));
}

/* ② 剩餘時間的寫法 */
{
  const t = [[0, '0:00'], [7, '0:07'], [187, '3:07'], [3599, '59:59'], [3600, '1 小時 0 分'], [8000, '2 小時 13 分'], [86400, '1 天 0 小時'], [-5, '0:00']];
  push('② 剩餘時間的寫法', t.every(([s, w]) => W.fmtLeft(s) === w), t.map(([s]) => W.fmtLeft(s)).join('｜'));
}

/* ③ 排序與快取：記著時間窗的結果，要和每次重算的一樣 */
{
  LS.setItem('ffxiv_overlay_probe', '1'); LS.removeItem('ffxiv_overlay_probe');
  const items = await loadTargets({ explog: true });
  push('③ 讀得到各頁的標記（魚、採集點、天氣、探索筆記）', ['fish', 'node', 'wx', 'log'].every((k) => items.some((i) => W.kindOf(i) === k)), items.map(W.kindOf).join());
  push('  座標只到小數一位', items.filter((i) => i.xy).length > 3 && items.every((i) => !i.xy || /^X:\d+(\.\d)? Y:\d+(\.\d)?$/.test(i.xy)), items.find((i) => i.xy).xy);
  push('  採集點列的是採得到什麼', items.filter((i) => W.kindOf(i) === 'node').every((i) => /[一-鿿]/.test(i.name) && !/良材 Lv/.test(i.name)), items.find((i) => W.kindOf(i) === 'node').name);
  const t0 = Date.UTC(2026, 11, 26, 12, 0, 0); let bad = 0, n = 0, order = 0, sawChange = 0; const prev = new Map();
  for (let k = 0; k < 240; k++) {                                   // 4 小時，每分鐘看一次——每一窗都會被跨過好幾次
    const now = t0 + k * 60000, rows = W.rowsOf(items, now);
    for (const r of rows) {
      const w = nextWindows(r.it.spec, now, { max: 1, horizon: r.it.horizon || 700 })[0], st = statusOf([w], now, W.SOON_SECS); n++;
      if (st.state !== r.state || Math.abs(st.secsLeft - r.secs) > 1 || w.we !== r.it._win.we) bad++;
      if (prev.has(r.it.key) && prev.get(r.it.key) !== r.openTs) sawChange++;
      prev.set(r.it.key, r.openTs);
    }
    const open = rows.map((r) => r.state === 'open'); if (open.lastIndexOf(true) > open.indexOf(false) && open.includes(false) && open.includes(true)) order++;
  }
  push(`  4 小時裡每分鐘的狀態和剩餘時間＝現算的（${n} 筆）`, bad === 0 && n > 1000, bad + ' 筆不同');
  push('  跨過一窗之後真的換成下一窗', sawChange > 5, sawChange + ' 次');
  push('  開著的永遠排在前面', order === 0);
}

/* ④ 內容 */
{
  const now = Date.UTC(2026, 11, 26, 12, 0, 0), it = { key: 'fish:1', name: '<img src=x onerror=1>', at: '某處', xy: 'X:1 Y:2', spec: { startHour: 0, endHour: 24, weather: {} } };
  const base = { cfg: W.cleanCfg({ wx: [15], rows: 3 }), mapName: new Map([[15, '中拉<諾>西亞']]), routine: { items: [{ id: 'a', name: '<b>仙彩</b>', p: 'd' }], done: {} } };
  const row = (state, i) => ({ it: { ...it, key: 'fish:' + i }, state, secs: 60 * (i + 1), openTs: 0 });
  const h = W.widgetHtml({ ...base, total: 5, rows: [row('open', 0), row('soon', 1), row('closed', 2), row('closed', 3), row('closed', 4)] }, now);
  push('④ 名稱都跳脫過', !/<img|<b>仙彩|<諾>/.test(h) && /&lt;img/.test(h) && /&lt;b&gt;仙彩/.test(h));
  push('  超過要列的個數就說還有幾個', (h.match(/<li class/g) || []).length === 3 && /還有 2 個/.test(h));
  push('  開著的有文字，不只靠顏色', /<em>開著<\/em>/.test(h) && /剩 1:00/.test(h) && /2:00 後/.test(h));
  const none = W.widgetHtml({ ...base, total: 0, rows: [] }, now), dead = W.widgetHtml({ ...base, total: 2, rows: [] }, now);
  push('  沒標記和算不出時間窗說得不一樣', /還沒有標記/.test(none) && /算不出時間窗/.test(dead));
  const off = W.widgetHtml({ ...base, cfg: W.cleanCfg({ clock: false, targets: false, reset: false }), rows: [], total: 0 }, now);
  push('  全部關掉會說要選一樣', /至少選一樣/.test(off));
}

/* ⑤ 頁面 */
await import('../tools/overlay/overlay.js');
for (let i = 0; i < 80 && !/li class/.test(doc.getElementById('demo').innerHTML); i++) await tick(50);
const $ = (s) => doc.querySelector(s), change = async (el, v) => { if (typeof v === 'boolean') el.checked = v; else el.value = v; el.dispatchEvent(new window.Event('change', { bubbles: true })); await tick(30); };
const cfgOf = () => JSON.parse(LS.getItem('ffxiv_overlay'));
{
  push('⑤ 設定壞掉照樣開得起來，預覽有內容', $('#demo .w-tg li') && $('#demo .w-et'), $('#demo').textContent.slice(0, 40));
  push('  探索筆記預設不列、也不載那份資料', !got.slice(got.lastIndexOf('data/_meta.json')).includes('data/exploration-log.json') && !/未完成/.test($('#demo').textContent));
  push('  例行清單還沒做的列出來，名稱跳脫過', /還沒做：<b>挑戰<\/b>/.test($('#demo').textContent) && !$('#demo .w-rs b'));
  push('  沒開小窗時不檢查鬧鐘', checks.length === 0);
  push('  時鐘列不放「開成浮動小窗」（就是這一頁）', !$('#etBar .et-pop') && /et-pop/.test(read('assets/js/et-bar.js')));
}

/* ⑥ 開小窗 */
{
  // 提示音打開（開窗的時候響）
  await change($('[data-s="snd"]'), '0');
  $('#go').click(); await tick(30);
  const p = opened[0], root = p && p.w.document.querySelector('.w');
  push('⑥ 按下去開出小窗，內容和預覽相同', root && root.querySelectorAll('.w-tg li').length === doc.querySelectorAll('#demo .w-tg li').length && root.querySelector('.w-et'));
  const css = [...p.w.document.querySelectorAll('link')].map((l) => l.href.replace(/.*\/(assets|tools)\//, '$1/'));
  push('  小窗載了色票和自己的樣式', css.join() === 'assets/css/tokens.css,assets/css/theme.css,tools/overlay/widget.css', css.join());
  push('  計時器掛在小窗自己的 window 上，每秒一次', p.every.length === 1 && p.every[0][1] === 1000);
  push('  按鈕變成關掉小窗，並說明要保持分頁開啟', $('#go').textContent === '關掉小窗' && $('#go').getAttribute('aria-pressed') === 'true' && !$('#keep').hidden && /需保持此分頁開啟/.test($('#keep').textContent));
  push('  第一次登記不響（prime）', checks.length >= 1 && checks[0].prime === true);
  const before = checks.length; p.every[0][0]();
  const c = checks[checks.length - 1];
  push('  之後每秒檢查一次，每一項都給真正的開窗時刻', checks.length === before + 1 && !c.prime && c.list.length > 0 && c.list.every((x) => x.key && Math.abs(x.openTs - nextWindows(x.item.spec, c.now, { max: 1, horizon: x.item.horizon || 700 })[0].ws) < 1), c.list.length + ' 項');
  doc.documentElement.dataset.theme = 'light'; p.every[0][0]();
  push('  亮暗色跟著主頁', p.w.document.documentElement.dataset.theme === 'light');
  // 沒拉過大小
  await tick(750); $('#go').click(); await tick(10);
  push('  再按一次就關掉；沒拉過就不記大小', p.closed && $('#go').textContent === '開啟浮動小窗' && $('#keep').hidden && cfgOf().box === null);
  const n = checks.length; await tick(1100);
  push('  關掉之後不再檢查鬧鐘', checks.length === n);
  // 瀏覽器把窗縮小 80：沒拉過就不能當成使用者拉的
  shrink = 80; $('#go').click(); await tick(750); opened[1].w.close(); await tick(10);
  push('  瀏覽器自己縮小的不算拉過', cfgOf().box === null);
  $('#go').click(); await tick(750); const q = opened[2], w0 = q.w.innerWidth, h0 = q.w.innerHeight; q.w.innerWidth = w0 + 60; q.w.innerHeight = h0 + 40; q.w.close(); await tick(10);
  push('  自己拉過就記住（存的是下次該要求的大小）', cfgOf().box && cfgOf().box[0] === w0 + 60 && cfgOf().box[1] === h0 + 40 + 80, JSON.stringify(cfgOf().box));
  $('#go').click(); await tick(750); push('  下次照開', opened[3].w.innerWidth === w0 + 60 && opened[3].w.innerHeight === h0 + 40);
  push('  有「改回自動」', !!$('#unbox')); $('#unbox').click(); push('  按了就清掉', cfgOf().box === null);
  shrink = 0;
}

/* ⑦ 改設定、別的分頁改了標記 */
{
  const p = opened[3], txt = () => p.w.document.querySelector('.w').textContent;
  await change($('[data-c="clock"]'), false);
  push('⑦ 改設定，開著的小窗立刻跟著變，而且存起來', !p.w.document.querySelector('.w-ck') && cfgOf().clock === false);
  await change($('[data-s="rows"]'), '12');
  const fish = JSON.parse(read('data/fishes.json')).data.filter((f) => [7948, 17589, 24993, 12803].includes(f.itemId)).map((f) => f.name), has = () => fish.filter((n) => txt().includes(n)).length, n0 = has();
  await change($('[data-c="k:fish"]'), false);
  push('  關掉目標魚就不列魚', n0 >= 3 && has() === 0 && cfgOf().off.includes('fish'), n0 + ' → ' + has());
  await change($('[data-c="k:fish"]'), true);
  got.length = 0; await change($('[data-c="k:log"]'), true); await tick(200);
  push('  打開探索筆記才去載那份資料，而且列得出來', got.includes('data/exploration-log.json') && cfgOf().off.length === 0);
  await change($('[data-s="rows"]'), '3'); push('  最多列 3 個', p.w.document.querySelectorAll('.w-tg li').length === 3);
  const o = [...$('#addWx').options].filter((x) => x.value);
  push('  天氣地圖只列台服已開放、有天氣表的，名稱是中文', o.length > 50 && o.every((x) => /[一-鿿]/.test(x.textContent)), o.length + ' 張');
  await change($('#addWx'), '15'); push('  加一張地圖就出現在小窗', p.w.document.querySelectorAll('.w-wx li').length === 1 && cfgOf().wx.join() === '15');
  $('[data-del="15"]').click(); push('  拿掉就不見', !p.w.document.querySelector('.w-wx') && cfgOf().wx.length === 0);
  $('.chip[data-size="l"]').click(); push('  字的大小', p.w.document.querySelector('.w').dataset.size === 'l' && $('.chip[data-size="l"]').getAttribute('aria-pressed') === 'true');
  await change($('[data-c="k:log"]'), false);
  for (const k of ['ffxiv_fishing_targets', 'ffxiv_gathering_tracked', 'ffxiv_weather_watch']) LS.setItem(k, '[]');
  window.dispatchEvent(new window.StorageEvent('storage', { key: 'ffxiv_fishing_targets' })); await tick(300);
  push('  別的分頁把標記全拿掉，小窗跟著變', /還沒有標記/.test(txt()), txt().slice(0, 60));
  LS.setItem('ffxiv_now_routine', JSON.stringify({ v: 1, items: [], done: {} }));
  window.dispatchEvent(new window.StorageEvent('storage', { key: 'ffxiv_now_routine' })); await tick(20);
  push('  例行清單改了也跟著變', !/還沒做/.test(txt()));
  window.dispatchEvent(new window.Event('pagehide')); push('  離開主頁時小窗一起收掉', p.closed);
}

/* ⑧ 沒有「永遠在最上層」的瀏覽器：原始碼裡有另一條路，而且講得出差別 */
{
  const src = read('tools/overlay/overlay.js'), pop = read('assets/js/pop-window.js');
  push('⑧ 不支援時改開一般小視窗，並先講清楚', /window\.open\('', o\.name/.test(pop) && /點到別的視窗就會被蓋住/.test(HTML) && /被瀏覽器擋下來/.test(pop));
  push('  開窗走共用的 pop-window.js，頁面沒有自己再寫一份', /from '\.\.\/\.\.\/assets\/js\/pop-window\.js'/.test(src) && !/requestWindow|window\.open\(/.test(src));
  push('  時間窗、天氣、重置都用共用的那一份', !/getUTC|175|createOscillator/.test(src + read('tools/overlay/widget.js')));
  push('  登記：nav、首頁', /tools\/overlay\//.test(read('assets/js/nav.js')) && /href="tools\/overlay\/"/.test(read('index.html')));
  push('  設定不跟著角色切換', /ffxiv_overlay:/.test(read('assets/js/profiles.js')));
}

let bad = 0;
for (const [n, ok, d] of results) { if (!ok) bad++; console.log((ok ? '✓ ' : '✗ ') + n + (d && !ok ? '　' + d : '')); }
console.log(bad ? `\n${bad} 項失敗（共 ${results.length} 項）` : `\n全部通過（${results.length} 項）`);
process.exit(bad ? 1 : 0);
