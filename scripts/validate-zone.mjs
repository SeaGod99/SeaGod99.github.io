// 「地圖待辦」回歸 — 改完 tools/zone/、assets/js/collection-owned.js 的 mark()、六個追蹤頁的 keyOf／include，
// 或重建它吃的六份資料後必跑。
//
// 這頁會**寫**別頁的進度，錯了是使用者的紀錄壞掉，而且畫面上看起來都正常：
//   ① 鍵的型別不對（"4905" 而不是 4905）——這邊顯示已勾，釣魚頁認不得
//   ② 收錄規則比追蹤頁鬆或緊——「還缺」永遠清不完，或漏列
//   ③ 整份覆寫而不是只動一格——別頁勾的被洗掉
// 所以 ①② 不比原始碼字串，直接把這頁產生的鍵全部餵給**真的追蹤頁**，看它認得幾個、分母對不對。
//
// 需要 jsdom：npm i jsdom --no-save
// 執行（repo 根目錄）：node scripts/validate-zone.mjs

import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

let JSDOM, VirtualConsole;
try { ({ JSDOM, VirtualConsole } = await import('./lib/jsdom.mjs')); }
catch { console.error('需要 jsdom：npm i jsdom --no-save'); process.exit(2); }
// 採集紀錄頁會動態 import map-explorer，jsdom 的 eval 解不到路徑——harness 的限制，不是頁面的錯
process.on('unhandledRejection', (e) => { if (e && e.code === 'ERR_MODULE_NOT_FOUND') return; throw e; });

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const db = (f) => JSON.parse(read(`data/${f}.json`));
const results = [];
const push = (n, ok, d) => results.push([n, ok, d]);

globalThis.fetch = async (u) => ({ ok: true, json: async () => JSON.parse(read(String(u).replace(/^(\.\.\/)+/, ''))) });
const W = await import('../assets/js/eorzea-weather.js');
await W.initWeatherTables('data/maps.json');
const { CATS, buildZones, countZone } = await import('../tools/zone/zone-data.js');
const { mountZone, PREF_KEY } = await import('../tools/zone/zone.js');
const HTML = read('tools/zone/index.html');

const gate = {}; new Function('window', read('assets/js/patch-gate.js'))(gate);
const gp = db('_meta').gamePatch;
const gi = db('items-gathering');
const DATA = {
  maps: db('maps').data, aether: db('aether-currents').zones, explog: db('exploration-log').data, hunting: db('hunting-log').data,
  triad: db('triple-triad').data, nodes: db('gathering').data, gatherItems: gi.data || gi, fishes: db('fishes').data,
  spots: db('fishing-spots').data, released: (p) => gate.PatchGate.released(p, gp),
};
const { zones, unplaced } = buildZones(DATA);
const keysOf = (cat) => { const s = new Map(); for (const z of zones) for (const r of z.rows) if (r.cat === cat) for (const u of r.units) s.set(u.k, u); return [...s.keys()]; };
const units = Object.fromEntries(CATS.map((c) => [c.id, keysOf(c.id)]));

// ══ ① ② 餵給真的追蹤頁 ══════════════════════════════════
async function bootTracker(page, seed) {
  const html = read(page + 'index.html');
  const blocks = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)];
  let body = html; for (const b of blocks) body = body.replace(b[0], '');
  const dom = new JSDOM(body.replace(/<script[^>]*src=[^>]*><\/script>/g, ''), { runScripts: 'outside-only', url: 'https://seagod99.github.io/' + page, virtualConsole: new VirtualConsole() });
  const w = dom.window;
  w.fetch = async (u) => ({ ok: true, json: async () => JSON.parse(read(String(u).replace(/^.*?(data|assets)\//, '$1/'))) });
  w.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
  for (const [k, v] of Object.entries(seed)) w.localStorage.setItem(k, v);
  for (const f of ['toast', 'patch-gate', 'official-terms', 'collection-tracker']) w.eval(read(`assets/js/${f}.js`));
  for (const b of blocks) if (!/type="module"/.test(b[0])) w.eval(b[1]);
  for (let i = 0; i < 60 && !(+w.document.getElementById('ct-total')?.textContent > 0); i++) await new Promise((r) => setTimeout(r, 50));
  return w;
}
const num = (w, id) => +w.document.getElementById(id).textContent;
await Promise.all(CATS.filter((c) => c.id !== 'fi').map(async (c) => {
  const w = await bootTracker(c.page, { [c.sk]: JSON.stringify(units[c.id]) });
  const got = num(w, 'ct-owned'), total = num(w, 'ct-total'), want = units[c.id].length;
  push(`${c.name}：這頁的 ${want} 個鍵，追蹤頁全部認得`, want > 100 && got === want, `追蹤頁算出 ${got}／${total}`);
  // 幻卡的分母是全部的卡（這頁只列 NPC 對戰拿得到的），其餘分母＝列得出來的＋沒座標的
  if (c.id !== 'tt') push('  分母也相同（收錄規則一致）', total === want + unplaced[c.id], `${want} ＋ 沒座標 ${unplaced[c.id]} ＝ ${total}`);
  w.close();
}));
{
  // 釣魚頁整頁是 ES module，jsdom 跑不起來 → 用引擎的預設收錄規則算
  const FH = read('tools/fishing/index.html');
  const all = DATA.fishes.filter((e) => e.name && e.name !== e.nameEn && e.order !== -1 && DATA.released(e.patch)).map((e) => e.itemId);
  push('釣魚：鍵是數字、storageKey 與 keyOf 沒變、沒有自訂收錄規則', units.fi.every((k) => typeof k === 'number') &&
    FH.includes(`LS_KEY     = '${CATS.find((c) => c.id === 'fi').sk}'`) && /keyOf: f => f\.itemId/.test(FH) && !/^\s*include\s*:/m.test(FH), '');
  push('  件數＝釣魚頁的分母', all.length === units.fi.length + unplaced.fi, `${units.fi.length} ＋ ${unplaced.fi} ＝ ${all.length}`);
}

// ══ 資料層 ═════════════════════════════════════════════
push('每張圖都有台服地名、每一列都有名稱', zones.length >= 70 && zones.every((z) => z.map.name && z.rows.every((r) => r.name && r.units.length)), `${zones.length} 張`);
push('同一張圖裡列的 id 不重複（圖釘與列靠它對應）', zones.every((z) => new Set(z.rows.map((r) => r.id)).size === z.rows.length), '');
{
  const bad = [];
  for (const z of zones) z.rows.filter((r) => r.no).forEach((r, i) => { if (r.no !== i + 1) bad.push(z.map.name + r.id); });
  push('圖釘編號從 1 連號（照列的順序）', bad.length === 0, bad.slice(0, 3).join('、'));
  const deck = zones.flatMap((z) => z.rows).filter((r) => r.cat === 'tt');
  const real = new Set(DATA.triad.flatMap((c) => (c.sources || []).filter((s) => s.type === 'NPC對戰').map((s) => 'id:' + c.id + '@' + s.npcId)));
  push('幻卡只列「NPC對戰」拿得到的，不混進「NPC牌組」', deck.every((r) => r.units.every((u) => real.has(u.k + '@' + r.id.slice(3)))), `${deck.length} 個 NPC`);
  const odd = zones.flatMap((z) => z.rows).flatMap((r) => [...r.meta, ...r.units.map((u) => u.time)]).filter((s) => s && /\d\.\d+:|:\d{3}|NaN|undefined/.test(s));
  push('時段文字沒有小數點（船長聖杯 23.5–1.0833 要寫成 23:30–01:05）', odd.length === 0 &&
    zones.flatMap((z) => z.rows).flatMap((r) => r.units).some((u) => u.n === '船長聖杯' && u.time === 'ET 23:30–01:05'), odd[0] || '');
  const q = new Set(db('quests/_index').data.map((r) => r[0]));
  const links = zones.flatMap((z) => z.rows).filter((r) => r.href);
  push('風脈泉任務的連結，任務查詢頁都有那一筆', links.length > 50 && links.every((r) => q.has(+r.href.split('id=')[1])), `${links.length} 個`);
  push('討伐筆記：一隻怪的每個出沒地都有列', DATA.hunting.every((g) => g.entries.every((e) => e.targets.every((t) => t.zones.every((z) =>
    zones.find((x) => x.map.id === z.mapId)?.rows.some((r) => r.id === 'hl:' + t.baseId))))), '');
}

// ══ ③ 畫面（jsdom）═════════════════════════════════════
const SK = Object.fromEntries(CATS.map((c) => [c.id, c.sk]));
function boot(query = '', ls = {}) {
  const dom = new JSDOM('<!DOCTYPE html><title>地圖待辦 | 水神的工具箱</title><body><div id="zone"></div></body>', { url: 'https://seagod99.github.io/tools/zone/' + query, runScripts: 'outside-only' });
  const w = dom.window;
  w.scrollTo = () => {}; w.HTMLElement.prototype.scrollIntoView = function () { w.__scrolled = this; };
  w.eval(read('assets/js/collection-owned.js'));
  w.eval(read('assets/js/official-terms.js'));
  w.Toast = { msgs: [], show(m, k) { this.msgs.push([m, k]); } };
  const copied = []; Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: async (s) => { copied.push(s); } } });
  for (const [k, v] of Object.entries(ls)) w.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  const clock = { t: Date.UTC(2026, 11, 26, 4, 0, 0) };
  const host = w.document.getElementById('zone');
  const api = mountZone(host, { data: DATA, win: w, now: () => clock.t, shopMaps: new Set(db('npc-shops/_index').maps.map((m) => m.mapId)), loadShop: async (id) => db('npc-shops/' + id) });
  return { w, host, api, clock, copied, $: (s) => host.querySelector(s), $$: (s) => [...host.querySelectorAll(s)], ls: (k) => JSON.parse(w.localStorage.getItem(k) || 'null') };
}
const click = (x) => x.click();
const Z = (id) => zones.find((z) => z.map.id === id);
const WL = 18;   // 西拉諾西亞：探索、討伐、採集、釣魚都有，也有沒座標的怪

{
  const p = boot();
  push('清單：沒帶參數時列出全部地圖，每張都是真的連結', p.$$('.z-tile').length === zones.length && p.$('.z-tile').getAttribute('href') === '?m=' + p.$('.z-tile').dataset.m, `${p.$$('.z-tile').length} 張`);
  const total = p.$$('.z-cat b').map((b) => +b.textContent);
  push('  上方的數字＝去重後的件數（同一件採集品在好幾張圖只算一件）', CATS.every((c, i) => total[i] === units[c.id].length), total.join('／'));
  const inp = p.$('.z-search'); inp.focus(); inp.value = '薩納蘭'; inp.dispatchEvent(new p.w.Event('input', { bubbles: true }));
  push('  搜尋吃地名與地區，打字時輸入框不會被換掉', p.$$('.z-tile').length > 4 && p.$$('.z-tile').every((t) => /薩納蘭/.test(t.textContent)) && p.w.document.activeElement === p.$('.z-search'), `${p.$$('.z-tile').length} 張`);
  inp.value = '沒有這張圖'; inp.dispatchEvent(new p.w.Event('input', { bubbles: true }));
  push('  找不到時講出來', /沒有叫「沒有這張圖」的地圖/.test(p.$('.z-empty')?.textContent || ''), '');
  inp.value = ''; inp.dispatchEvent(new p.w.Event('input', { bubbles: true }));
  click(p.$(`[data-m="${WL}"]`));
  push('點一張圖：網址變 ?m=、標題換成地名、焦點移到地名', p.w.location.search === '?m=' + WL && p.w.document.title.startsWith('西拉諾西亞・') && p.w.document.activeElement === p.$('.z-title'), p.w.document.title);
  const z = Z(WL);
  push('  列數、圖釘數＝資料', p.$$('.z-row').length === z.rows.length && p.$$('.z-pin').length === z.rows.filter((r) => r.no).length && z.rows.some((r) => !r.no), `${p.$$('.z-row').length} 列／${p.$$('.z-pin').length} 釘`);
  push('  圖釘編號與列上的編號一致', p.$$('.z-pin').every((x) => x.textContent === p.$(`[data-row="${x.dataset.pin}"] .z-no`).textContent), '');
  push('  這張圖沒有的類別顯示「—」而不是 0（0 是做完了）', p.$('[data-cat="ac"] b').textContent === '—' && /沒有風脈泉/.test(p.$('[data-cat="ac"]').title), '');
  await new Promise((r) => setTimeout(r, 20));
  const shop = db('npc-shops/' + WL), nOwn = Object.keys(shop.own || {}).length;
  push('  商店賣的收藏品：件數＝目錄資料，連到只看還缺的', new RegExp(`還缺 ${nOwn}／${nOwn} 件`).test(p.$('[data-shop]').textContent) && p.$('[data-shop] a').getAttribute('href') === `../../tools/npc-shops/?m=${WL}&c=need`, p.$('[data-shop]').textContent);
  p.w.history.back(); await new Promise((r) => setTimeout(r, 30));
  push('  按上一頁回到清單', !!p.$('.z-list') && p.w.location.search === '' && p.w.document.title.startsWith('地圖待辦'), '');
}

{
  // 就地打勾：只動那一格、型別對、不重排
  const before = { [SK.fi]: [4906, 99999999], [SK.hl]: [49], [SK.ex]: ['id:1'] };
  const p = boot('?m=' + WL, before);
  const ids = () => p.$$('.z-row').map((r) => r.dataset.row).join();
  const seq = ids(), nodes = p.$$('.z-row');
  const z = Z(WL), ex = z.rows.find((r) => r.cat === 'ex'), hl = z.rows.find((r) => r.cat === 'hl'), fi = z.rows.find((r) => r.cat === 'fi'), ga = z.rows.find((r) => r.cat === 'ga' && r.units.length > 2);
  const need = (id) => +p.$(`[data-cat="${id}"] b`).textContent;
  const n0 = need('ex');
  const cb = p.$(`[data-row="${ex.id}"] input`); cb.focus(); click(cb);
  push('勾探索筆記：存成 "id:<id>"，原本勾的還在', JSON.stringify(p.ls(SK.ex)) === JSON.stringify(['id:1', ex.units[0].k]), JSON.stringify(p.ls(SK.ex)));
  push('  數字少一、那一列變淡、圖釘也變淡', need('ex') === n0 - 1 && p.$(`[data-row="${ex.id}"]`).classList.contains('done') && p.$(`[data-pin="${ex.id}"]`).classList.contains('done'), `${n0} → ${need('ex')}`);
  push('  勾完那一列留在原位、焦點還在（「只列還缺的」開著也一樣）', ids() === seq && p.$$('.z-row').every((x, i) => x === nodes[i]) && p.w.document.activeElement === cb, '');
  click(p.$(`[data-row="${hl.id}"] input`));
  push('勾討伐筆記：存的是數字', JSON.stringify(p.ls(SK.hl)) === JSON.stringify([49, hl.units[0].k]) && typeof p.ls(SK.hl)[1] === 'number', JSON.stringify(p.ls(SK.hl)));
  const u = fi.units.find((x) => x.k !== 4906), chip = p.$(`[data-row="${fi.id}"] .z-chip[data-k="${u.k}"]`);
  click(chip);
  push('勾魚：存的是數字、不認得的舊鍵也留著', JSON.stringify(p.ls(SK.fi)) === JSON.stringify([4906, 99999999, u.k]), JSON.stringify(p.ls(SK.fi)));
  push('  同一種魚在這張圖別的釣場也一起變', p.$$(`.z-chip[data-cat="fi"][data-k="${u.k}"]`).every((x) => x.getAttribute('aria-pressed') === 'true'), `${p.$$(`.z-chip[data-cat="fi"][data-k="${u.k}"]`).length} 處`);
  click(chip);
  push('  再按一次取消', JSON.stringify(p.ls(SK.fi)) === JSON.stringify([4906, 99999999]) && chip.getAttribute('aria-pressed') === 'false', '');
  click(p.$(`[data-row="${ga.id}"] .z-chip`));
  push('勾採集品：存的是數字', p.ls(SK.ga).length === 1 && typeof p.ls(SK.ga)[0] === 'number', JSON.stringify(p.ls(SK.ga)));
  push('  只多出偏好以外的那幾本進度，沒有另存一份', Object.keys(p.w.localStorage).every((k) => k === PREF_KEY || Object.values(SK).includes(k)), Object.keys(p.w.localStorage).join('、'));
  // 換篩選之後，已經有的才收起來
  click(p.$('[data-need]')); push('關掉「只列還缺的」：全部列出', p.$$('.z-row').length === z.rows.length, '');
  click(p.$('[data-need]')); push('  再打開：剛剛勾完的收起來', !p.$(`[data-row="${ex.id}"]`) && !p.$(`[data-pin="${ex.id}"]`) && p.$$('.z-row').length < z.rows.length, `${p.$$('.z-row').length} 列`);
  // 別的分頁改了進度
  p.w.localStorage.setItem(SK.ga, JSON.stringify(ga.units.map((x) => x.k)));
  p.w.dispatchEvent(new p.w.StorageEvent('storage', { key: SK.ga }));
  push('別的分頁勾了（storage 事件）→ 就地更新', p.$(`[data-row="${ga.id}"]`).classList.contains('done'), '');
  click(p.$('.z-coord')); await new Promise((r) => setTimeout(r, 5));
  push('座標鈕：複製 /coord X Y 地圖名，不會順手打勾', /^\/coord \d+\.\d \d+\.\d 西拉諾西亞$/.test(p.copied[0]) && p.w.Toast.msgs.some((m) => m[0].includes(p.copied[0])), p.copied[0]);
  click(p.$('.z-pin'));
  push('點圖釘：捲到那一列', p.w.__scrolled === p.$(`[data-row="${p.$('.z-pin').dataset.pin}"]`), '');
}

{
  // 存不進去、存檔壞掉
  const p = boot('?m=' + WL, { [SK.ex]: '{壞掉' });
  const cb = p.$('.z-pick input[data-cat="ex"]'); click(cb);
  push('存檔壞掉時不覆蓋它、講出來、畫面不假裝勾成功', p.w.localStorage.getItem(SK.ex) === '{壞掉' && p.w.Toast.msgs.some((m) => /存不進去/.test(m[0]) && m[1] === 'err') && !cb.checked, '');
}

{
  // 偏好：類別、職業
  const p = boot('?m=' + WL);
  click(p.$('.z-cat[data-cat="fi"]'));
  push('關掉一類：列與圖釘一起消失、記住', !p.$('[data-sec="fi"]') && !p.$('.z-pin.fi') && p.ls(PREF_KEY).off.join() === 'fi', '');
  const sel = p.$('[data-hl]'); sel.value = 'archer'; sel.dispatchEvent(new p.w.Event('change', { bubbles: true }));
  const want = Z(WL).rows.filter((r) => r.cat === 'hl' && r.groups.includes('archer')).length;
  push('討伐筆記選一個職業：只列那本要打的', want > 0 && p.$$('[data-sec="hl"] .z-row').length === want && +p.$('.z-cat[data-cat="hl"] b').textContent === want, `${want} 種`);
  const p2 = boot('?m=' + WL, { [PREF_KEY]: p.ls(PREF_KEY) });
  push('  下次來還是這樣', !p2.$('[data-sec="fi"]') && p2.$('[data-hl]').value === 'archer', '');
  const p3 = boot('?m=' + WL, { [PREF_KEY]: '{壞' }); push('  偏好壞掉就用預設', !!p3.$('[data-sec="fi"]'), '');
  const p4 = boot('?m=123456'); push('?m= 是沒有的地圖 → 回清單', !!p4.$('.z-list'), '');
}

{
  // 時間窗：釀酒師燈塔 ET 5:00–7:59。跳到 ET 6:30 要是「現在可以，剩 1.5 ET 小時（約 4 分）」
  const p = boot('?m=' + WL);
  const row = Z(WL).rows.find((r) => r.name === '釀酒師燈塔');
  const live = () => p.$(`[data-row="${row.id}"] .z-live`);
  const day = 4200000, base = Math.ceil(p.clock.t / day) * day;      // 只往後撥，時鐘不會倒退
  p.clock.t = base + 6.5 * 175000; p.api.tick();
  push('時間窗：ET 6:30 時「現在可以，剩 4 分」（timeEnd 含該小時）', live().textContent === '現在可以，剩 4 分' && live().classList.contains('open'), live().textContent);
  p.clock.t = base + 8.1 * 175000; p.api.tick();
  push('  過了就換成下一次（快取要在窗結束時失效）', /後（ET 05:00）/.test(live().textContent) && !live().classList.contains('open'), live().textContent);
  push('  天氣那行有現在與下一段', /^天氣 .+，.+後(轉為|仍是).+$/.test(p.$('[data-wx]').textContent), p.$('[data-wx]').textContent);
}

{
  const none = countZone(Z(WL), () => true), all = countZone(Z(WL), () => false);
  push('countZone：全有＝還缺 0、全無＝還缺全部', CATS.every((c) => none[c.id].need === 0 && all[c.id].need === all[c.id].all), '');
}

// ══ 頁面接線與登記 ═══════════════════════════════════════
{
  const files = [...HTML.matchAll(/get\('([\w/-]+)'\)/g)].map((m) => m[1]);
  push('頁面抓的資料檔都存在', files.length >= 8 && files.every((f) => existsSync(join(ROOT, 'data', f + '.json'))), files.join('、'));
  push('載了 collection-owned／official-terms／patch-gate／toast', ['collection-owned', 'official-terms', 'patch-gate', 'toast', 'theme'].every((f) => HTML.includes(`assets/js/${f}.js`)), '');
  push('common.css 在頁面 <style> 之前', HTML.indexOf('common.css') > 0 && HTML.indexOf('common.css') < HTML.indexOf('<style>'), '');
  push('nav.js 與首頁都登記，首頁卡片有 data-added', read('assets/js/nav.js').includes("p: 'tools/zone/'") && /<a href="tools\/zone\/" class="tool-card available" data-added="\d{4}-\d{2}-\d{2}">/.test(read('index.html')), '');
  push('視窗計算走共用的 window-calc，沒有自己再寫一份', !/function (statusOf|nextWindows)\b/.test(read('tools/zone/zone.js') + read('tools/zone/zone-data.js')), '');
}

let fail = 0;
for (const [n, ok, d] of results) { console.log(`${ok ? '✓' : '✗'} ${n}  ${d ?? ''}`); if (!ok) fail++; }
console.log(fail ? `\n${fail} 項失敗（共 ${results.length}）` : `\n全部通過（${results.length} 項）`);
process.exit(fail ? 1 : 0);
