// 市場頁「物品查詢」與「物品頁」回歸 — 改完 tools/market/market.js 的搜尋段（findItems／executeSearch／priceCells／
// condList）、物品頁（showDetail／pagePanelHtml／worldTableHtml）、導覽（applyNav／navTo），或 market 的 index.html 必跑。
//
// 會安靜出錯的地方：
//   ① 打字、改條件要馬上重算（2026-12-27 前要按「搜尋」，忘了按看到的是上一次的結果）；注音選字中不可以觸發。
//   ② 價格一批只查一次、只查這一頁的；手停下來才查，每打一個字就查會被 Universalis 限流。
//   ③ 「不可交易」「沒人在賣」「查不到價格」三種要分開講。
//   ④ 套用中的條件收在標籤裡，篩選收起來時看不到就會以為「怎麼少東西」。
//   ⑤ 各伺服器最低價＝那個伺服器掛單裡最便宜的那筆；沒有 HQ 的東西不可以停在空的 HQ。
//   ⑥ 開物品頁再回來，結果要原封不動（字、頁數、條件）。
//   ⑦ 「重新整理」要真的重查（2026-12-27 前製作清單的價格存在另一份快取裡，按了沒有用）。
//
// 相依：jsdom（npm i jsdom --no-save）
// 執行（repo 根目錄）：node scripts/validate-market-search.mjs

import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

let JSDOM, VirtualConsole;
try { ({ JSDOM, VirtualConsole } = await import('./lib/jsdom.mjs')); }
catch { console.error('需要 jsdom：npm i jsdom --no-save'); process.exit(2); }

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8'), rj = (p) => JSON.parse(read(p));
const results = [], push = (n, ok, d = '') => results.push([n, !!ok, d]);
const HTML = read('tools/market/index.html'), JS = read('tools/market/market.js');
const items = rj('data/items.json').data, byId = new Map(items.map((x) => [x.id, x])), byName = (n) => items.find((x) => x.name === n);
const WORLDS = { 4028: '伊弗利特', 4029: '迦樓羅', 4030: '利維坦', 4031: '鳳凰', 4032: '奧汀', 4033: '巴哈姆特', 4034: '拉姆', 4035: '泰坦' };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const isEquip = new Set(Object.keys(rj('data/equip.json').items || {}).map(Number));

// 假市價：每件每個伺服器的掛單由 id 推出來，答案算得回去。NONE 的完全沒人賣；HQ 只有裝備才有
const NONE = byName('紫檀板材').id;
const listings = (id) => (id === NONE ? [] : Array.from({ length: 24 }, (_, i) => { const w = 4028 + (id + i * 3) % 7; const p = 50 + ((id * 7 + i * 31) % 400); return { pricePerUnit: p, quantity: 1 + i % 5, total: p * (1 + i % 5), hq: isEquip.has(id) && i % 2 === 0, worldID: w, worldName: WORLDS[w], retainerName: '雇員' + i }; }));
const low = (id, hq) => listings(id).filter((l) => l.hq === hq).sort((a, b) => a.pricePerUnit - b.pricePerUnit)[0];

async function boot(tail = '', { ls = {}, down = false, slowItems = 0 } = {}) {
  const errs = [], vc = new VirtualConsole(); vc.on('jsdomError', (e) => errs.push(e.message));
  const dom = new JSDOM(HTML, { runScripts: 'outside-only', url: 'https://seagod99.github.io/tools/market/' + tail, virtualConsole: vc }), w = dom.window, d = w.document;
  for (const [k, v] of Object.entries(ls)) w.localStorage.setItem(k, JSON.stringify(v));
  const st = { down, uni: [] };
  w.fetch = async (u) => {
    u = String(u);
    if (/universalis\.app/.test(u)) {
      st.uni.push(u);
      if (st.down) return { ok: false, status: 400, json: async () => ({}) };
      const ids = u.split('?')[0].split('/').pop().split(',').map(Number);
      const pack = (f) => ({ ok: true, status: 200, json: async () => (ids.length > 1 ? { items: Object.fromEntries(ids.map((i) => [i, f(i)])) } : f(ids[0])) });
      if (/\/aggregated\//.test(u)) return { ok: true, status: 200, json: async () => ({ results: ids.map((id) => {
        const side = (hq) => { const l = low(id, hq); return l ? { minListing: { dc: { price: l.pricePerUnit, worldId: l.worldID } }, averageSalePrice: { dc: { price: l.pricePerUnit + 9 } }, dailySaleVelocity: { dc: { quantity: 2.5 } } } : {}; };
        return { itemId: id, nq: side(false), hq: side(true) }; }) }) };
      if (/\/history\//.test(u)) return pack((id) => ({ itemID: id, entries: [] }));
      return pack((id) => ({ itemID: id, listings: listings(id), lastUploadTime: Date.now(), worldUploadTimes: { 4028: Date.now() - 3600e3 } }));
    }
    const rel = u.replace(/^.*\/(data|assets)\//, '$1/');
    if (slowItems && rel === 'data/items-market.json') await wait(slowItems);
    return existsSync(join(ROOT, rel)) ? { ok: true, status: 200, json: async () => rj(rel) } : { ok: false, status: 404, json: async () => ({}) };
  };
  w.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
  w.scrollTo = () => {}; w.Element.prototype.scrollIntoView = () => {};
  w.Toast = { show() {}, confirm: async () => true };
  for (const f of ['universalis', 'patch-gate', 'item-sources', 'item-names', 'collection-owned']) w.eval(read('assets/js/' + f + '.js'));
  w.eval(JS);
  const $ = (s) => d.querySelector(s), $$ = (s) => [...d.querySelectorAll(s)];
  const until = async (f, n = 100) => { for (let i = 0; i < n && !f(); i++) await wait(40); return !!f(); };
  if (!slowItems) { await until(() => $('#catSel').options.length > 5); await wait(700); }        // 物品與配方到位
  const type = async (t, o = {}) => { $('#searchInput').value = t; $('#searchInput').dispatchEvent(new w.InputEvent('input', { bubbles: true, ...o })); };
  const change = (id, v) => { const e = $('#' + id); if (e.type === 'checkbox') e.checked = v; else e.value = v; e.dispatchEvent(new w.Event(e.type === 'number' ? 'input' : 'change', { bubbles: true })); };
  const click = (e) => e.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  return { w, d, $, $$, errs, st, until, type, change, click, names: () => $$('.rr .rr-nm a').map((a) => a.textContent) };
}

{
  const p = await boot(), agg = () => p.st.uni.filter((u) => /aggregated/.test(u));
  push('① 沒有「搜尋」鈕要按', !p.$('#searchBtn') && !p.$$('.rr').length && /輸入名稱就會列出來/.test(p.$('#searchResults').textContent), '');
  await p.type('紫', { isComposing: true }); await wait(260);
  push('  注音還在選字時不找', !p.$$('.rr').length, '');
  await p.type('紫'); await wait(60); await p.type('紫木'); await wait(60); await p.type('紫檀');
  await p.until(() => p.names().length); const n1 = p.names();
  push('  打字就出結果：每一件都含那幾個字，開頭相同的排前面', n1.length > 3 && n1.every((n) => n.includes('紫檀')) && n1.some((n) => !n.startsWith('紫檀')) && n1.map((n) => +!n.startsWith('紫檀')).every((x, i, a) => !i || x >= a[i - 1]), n1.slice(0, 4).join('、'));
  await p.until(() => agg().length && !/查價中/.test(p.$('#searchResults').textContent));
  const asked = agg()[0]?.split('/').pop().split(',').map(Number) || [], shown = p.$$('.rr').map((r) => +r.dataset.id);
  push('② 連打三下只查一次價，而且只查畫面上能買賣的', agg().length === 1 && asked.every((i) => shown.includes(i) && byId.get(i).marketable !== false), agg().length + ' 次、' + asked.length + ' 件');
  const row = (n) => p.$$('.rr').find((r) => r.querySelector('.rr-nm a').textContent === n), idOf = (n) => +row(n).dataset.id;
  const okPrice = p.$$('.rr').every((r) => { const id = +r.dataset.id; if (!r.querySelector('.rr-p')) return true;
    return [[false, 0], [true, 1]].every(([hq, i]) => { const l = low(id, hq), c = r.querySelectorAll('.rr-p')[i]; return l ? c.querySelector('b').textContent.replace(/,/g, '') === String(l.pricePerUnit) && c.querySelector('small').textContent === l.worldName : c.querySelector('b').textContent === '—'; }); });
  push('  每一列的 NQ／HQ 最低價與伺服器都對', okPrice && p.$$('.rr-p').length > 6, '');
  push('③ 沒人在賣的寫「目前沒人在賣」', /目前沒人在賣/.test(row('紫檀板材').textContent) && !/目前沒人在賣/.test(row('紫檀木材').textContent), row('紫檀板材').querySelector('.rr-ps').textContent);

  // 加入清單
  p.st.uni.length = 0; p.click(row('紫檀木材').querySelector('[data-radd]')); await wait(60);
  push('  列上的「＋ 清單」直接加進製作清單，不跳頁、不順便查一堆價', JSON.parse(p.w.localStorage.getItem('ffxiv_market_draft'))[0].itemId === idOf('紫檀木材') && p.$('#craftCount').textContent === '1' && !p.st.uni.length && !p.w.location.hash, '');

  // ④ 條件
  const chips = () => p.$$('#condBar .cond:not(.all)').map((c) => c.textContent.replace(' ✕', ''));
  const before = p.names().length; p.click(p.$('[data-job="木工師"]')); await p.until(() => chips().length); await wait(60);
  push('④ 改條件馬上重算，套用中的條件列成標籤', chips().join() === '木工師' && p.names().length > 0 && p.names().length < before && p.$$('.rr').every((r) => /木工師/.test(r.querySelector('.rr-sub').textContent)) && /已套用 1 項/.test(p.$('#filterN').textContent) && p.$('[data-job="木工師"]').getAttribute('aria-pressed') === 'true', before + ' → ' + p.names().length);
  p.change('craftMin', '46'); await wait(260); p.change('onlyMarket', true); await wait(60);
  push('  多個條件一起成立', chips().join('｜') === '木工師｜製作等級 46–不限｜能買賣的', chips().join('｜'));
  p.click(p.$('#condBar [data-cond="cr"]')); await wait(60);
  push('  按標籤的 ✕ 只拿掉那一項', chips().join('｜') === '木工師｜能買賣的' && p.$('#craftMin').value === '', chips().join('｜'));
  p.click(p.$('#condBar [data-cond="*"]')); await wait(60);
  push('  全部清除回到原本的結果', !chips().length && p.names().length === before && !p.$('#onlyMarket').checked && !p.$$('.job-chip.active').length, String(p.names().length));
  await p.type(''); await wait(260); p.click(p.$('[data-job="烹調師"]')); await wait(120);
  const lv = p.$$('.rr .result-craft').map((e) => +(e.textContent.match(/烹調師 Lv\.(\d+)/) || [])[1]);
  push('  不打字、只給條件也找得到，等級高的在前', lv.length > 20 && lv.every((x, i) => !i || x <= lv[i - 1]) && /第 1 \/ \d+ 頁/.test(p.$('#resCount').textContent), p.$('#resCount').textContent);

  // ⑥ 開物品頁再回來
  p.click(p.$$('.page-btn').find((b) => b.textContent === '2')); await wait(60);
  const keep = p.names().join(), target = p.$$('.rr')[3], tid = +target.dataset.id;
  p.click(target); await wait(200);
  push('⑥ 點整列開物品頁，搜尋與結果收起來', p.w.location.hash === '#item=' + tid && p.$('#tab-search').classList.contains('has-detail') && p.$('.detail-title').textContent.startsWith(byId.get(tid).name) && !p.$('#nodeModal').classList.contains('open'), p.w.location.hash);
  p.click(p.$('[data-back]')); await p.until(() => !p.$('#tab-search').classList.contains('has-detail'));
  push('  回來時結果、頁數、條件都沒變', p.names().join() === keep && chips().join() === '烹調師' && !p.$('#itemDetail').innerHTML, p.$('#resCount').textContent);
  p.click(p.$('#condBar .cond')); await wait(80);
  push('  清空後列出最近看過的', p.names().join() === byId.get(tid).name && /最近看過/.test(p.$('#searchResults').textContent), p.names().join());
  push('  沒有例外、沒有 undefined／NaN', !p.errs.length && !/undefined|NaN/.test(p.d.body.textContent), p.errs.join());
}
{
  // 外文名、查無、從別頁帶關鍵字
  const p = await boot('?q=' + encodeURIComponent('Iron Ingot'));
  await p.until(() => p.names().length);
  push('① 英文名也找得到，並說出台服叫什麼', p.names().join() === '黑鐵錠' && /在台服叫做/.test(p.$('#resCount').textContent), p.$('#resCount').textContent + p.names().join());
  await p.type('不存在的東西'); await wait(260);
  push('  找不到時講出找的是什麼', /找不到「不存在的東西」/.test(p.$('#searchResults').textContent) && p.$('#resHead').hidden, '');
}
{
  // 物品庫還沒載完就開始打字
  const p = await boot('', { slowItems: 500 }); await p.type('紫檀木材'); await p.until(() => p.names().length);
  push('① 資料還沒載完就打字，載完會自己查出來', p.names()[0] === '紫檀木材', p.names().join());
}
{
  // ③ 查價失敗
  const p = await boot('', { down: true }); await p.type('紫檀木材'); await p.until(() => p.$('#priceFail') && !p.$('#priceFail').hidden);
  push('③ 查價失敗寫「查不到價格」、有重試，不說成沒人在賣', /查不到價格/.test(p.$('.rr-ps').textContent) && !/沒人在賣/.test(p.$('#searchResults').textContent) && !p.$('#priceFail').hidden, p.$('.rr-ps').textContent);
  p.st.down = false; p.click(p.$('#priceFail button')); await p.until(() => p.$('.rr-p b'));
  push('  按重試就查得到', !!p.$('.rr-p b') && p.$('#priceFail').hidden, p.$('.rr-ps').textContent);
  const un = items.find((x) => x.name && x.marketable === false && x.name.length > 4 && (!x.patch || x.patch < 7));
  await p.type(un.name); await p.until(() => p.names().includes(un.name));
  push('  不可交易的寫「不可交易」', /不可交易/.test(p.$$('.rr').find((r) => +r.dataset.id === un.id)?.textContent || ''), un.name);
}
{
  // ⑤ 物品頁
  const eq = byName('紫檀釣竿').id, p = await boot('#item=' + eq);
  await p.until(() => p.$('.d-tiles')); await p.until(() => p.$('#dRecipe .fold') && p.$('#dSrc .fold'));
  const tile = (hq) => p.$(`.d-tile[data-hq="${hq}"]`), num = (s) => +s.replace(/[^0-9]/g, '');
  push('⑤ NQ、HQ 並排，各自的最低價與伺服器都對', [0, 1].every((q) => { const l = low(eq, !!q); return num(tile(q).querySelector('.d-price b').textContent) === l.pricePerUnit && tile(q).querySelector('.d-at').textContent.includes(l.worldName); }), p.$('.d-tiles').textContent);
  const check = (hq) => { const rows = [...p.$('.d-sec table').querySelectorAll('tbody tr')].map((r) => [r.querySelector('.tag').textContent, r.cells[1].textContent, r.cells[2].textContent]);
    const want = Object.values(WORLDS).map((w) => { const L = listings(eq).filter((l) => l.hq === hq && l.worldName === w).sort((a, b) => a.pricePerUnit - b.pricePerUnit); return [w, L[0]?.pricePerUnit ?? null, L.reduce((a, l) => a + l.quantity, 0)]; });
    const got = rows.map(([w, t, n]) => [w, /沒人在賣/.test(t) ? null : num(t.split('×')[0]), num(n) || 0]), m = new Map(want.map((x) => [x[0], x]));
    return rows.length === 8 && got.every((g) => m.get(g[0])[1] === g[1] && m.get(g[0])[2] === g[2]) && got.every((g, i) => !i || (g[1] ?? Infinity) >= (got[i - 1][1] ?? Infinity)); };
  push('  8 個伺服器各自的最低價、在架數都對，便宜的在前', check(false), '');
  p.click(tile(1)); await wait(30);
  push('  按 HQ 那格，下面全部換成 HQ', check(true) && tile(1).getAttribute('aria-pressed') === 'true' && /下面都是 HQ/.test(p.$('.d-fresh').textContent), '');
  const n = listings(eq).filter((l) => l.hq).length, rowsN = () => p.$$('.d-sec')[1].querySelectorAll('tbody tr').length, a = rowsN();
  p.click(p.$('[data-listall]')); await wait(30);
  push('  在架明細先列幾筆、可以看全部', a < n && rowsN() === n, a + ' → ' + rowsN());
  push('  怎麼拿、上下游配方預設攤開', p.$('#dSrc .fold').open && p.$('#dRecipe .fold').open, '');
  // 換到沒有 HQ 的東西：剛才選的 HQ 不可以帶過去變成空的
  const chip = p.$$('#dRecipe .nav-chip').find((c) => !isEquip.has(+c.dataset.id)); p.click(chip); await p.until(() => p.$('.d-tiles.one'));
  push('  沒有 HQ 的東西只有一格，也不會停在空的 HQ', p.$$('.d-tile').length === 1 && /下面都是/.test(p.$('.d-fresh').textContent) === false && num(p.$('.d-price b').textContent) === low(+chip.dataset.id, false).pricePerUnit, chip.textContent);
  push('  最近看過存起來，新的在前', p.w.localStorage.getItem('ffxiv_market_recent') === JSON.stringify([+chip.dataset.id, eq]), p.w.localStorage.getItem('ffxiv_market_recent'));
}
{
  // 取得管道裡的任務可以點，連到任務查詢真的有的任務
  const sh = rj('data/item-sources/0.json').data, id = Object.keys(sh).find((k) => sh[k].some((r) => r.qu) && byId.get(+k)?.name), Q = new Set(rj('data/quests/_index.json').data.map((q) => (Array.isArray(q) ? q[0] : q.id)));
  const p = await boot('?item=' + id); await p.until(() => p.$('#dSrc a[href*="quest-finder"]'));
  const L = p.$$('#dSrc a[href*="quest-finder"]').map((a) => +a.href.split('id=')[1]);
  push('⑤ 任務給的東西，任務名連到任務查詢，而且那邊真的有', L.length > 0 && L.every((x) => Q.has(x)), byId.get(+id).name + '：' + L.length + ' 個');
}
{
  // ⑦ 重新整理
  const p = await boot('#craft', { ls: { ffxiv_market_draft: [{ itemId: byName('紫檀木材').id, qty: 2 }] } });
  await p.until(() => p.$('.route-card') || p.$('.st')); const L = () => p.st.uni.filter((u) => !/aggregated|history/.test(u)).length, a = L();
  p.click(p.$('.mk-row [data-act="inc"]')); await wait(200); const b = L();
  p.click(p.$('#refreshBtn')); await p.until(() => L() > b);
  push('⑦ 改數量不重查價；按「重新整理」真的重查', a > 0 && b === a && L() > b, `${a}／${b}／${L()} 次`);
}
{
  const all = JS + HTML, keys = [...new Set([...JS.matchAll(/= '(ffxiv_market_[a-z]+)'/g)].map((m) => m[1]))];
  push('  新的存檔鍵都是 ffxiv_ 開頭（首頁備份才帶得走）', keys.includes('ffxiv_market_recent') && keys.includes('ffxiv_market_bought') && !/setItem\('(?!ffxiv_)/.test(all), keys.length + ' 個');
}

let fail = 0;
for (const [n, ok, d] of results) { console.log(`${ok ? '✓' : '✗'} ${n}  ${d ?? ''}`); if (!ok) fail++; }
console.log(fail ? `\n${fail} 項失敗（共 ${results.length}）` : `\n全部通過（${results.length} 項）`);
process.exit(fail ? 1 : 0);
