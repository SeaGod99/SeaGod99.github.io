// 市場頁「製作計畫」與「採買彙總」回歸 — 改完 tools/market/market.js 的 craftSummaryHtml／renderCraftSimple／
// quote／costOf／copyBtn，或 data/vendor-prices.json 必跑。
//
// 會安靜出錯的地方：
//   ① 兩張表的總額要相同。12-26 前採買彙總用市場價、製作計畫用「NPC 較便宜就算 NPC」，而且彙總的伺服器小計沒含買方稅，
//      兩個數字對不起來但畫面不會報錯。
//   ② NPC 直購、自訂價、查無市價不是伺服器，不可以算進「要跑幾個伺服器」。
//   ③ 每一個列出物品名的地方都要有複製鈕；複製的是純物品名（不含數量、HQ），不然貼進遊戲的市場板搜尋找不到。
//   ④ 沒複製到不准打 ✓；複製鈕放在整塊可點的卡片裡，按了不可以連帶打開那件物品。
//
// 相依：jsdom（npm i jsdom --no-save）
// 執行（repo 根目錄）：node scripts/validate-craft-plan.mjs

import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

let JSDOM, VirtualConsole;
try { ({ JSDOM, VirtualConsole } = await import('jsdom')); }
catch { console.error('需要 jsdom：npm i jsdom --no-save'); process.exit(2); }

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const rj = (p) => JSON.parse(read(p));
const results = [];
const push = (n, ok, d = '') => results.push([n, !!ok, d]);

const HTML = read('tools/market/index.html'), JS = read('tools/market/market.js');
const vendor = rj('data/vendor-prices.json').data, items = new Map(rj('data/items.json').data.map((x) => [x.id, x]));
const recipes = rj('data/recipes.json').data, made = new Set(recipes.map((r) => r.itemId));
const byName = (n) => [...items.values()].find((x) => x.name === n).id;
// 三件都有「NPC 比市場便宜」與「只能跟玩家買」的材料
const DRAFT = [['餐具套裝', 3], ['野餐籃', 2], ['剛力之幻藥', 2]].map(([n, qty]) => ({ itemId: byName(n), qty }));

// 假市價：做得出來的賣很貴（才會走自製），材料便宜；一筆掛單只有幾個，逼它跨好幾個伺服器
const W = ['利維坦', '鳳凰', '巴哈姆特', '泰坦', '伊弗利特'];
const listings = (id) => Array.from({ length: 30 }, (_, i) => ({ pricePerUnit: (made.has(id) ? 90000 : 100) + (id % 97) * 13 + i * 7, quantity: 1 + (id + i) % 4, hq: i % 3 === 0, worldName: W[(id + i) % 5], worldID: 4030 + (id + i) % 5 }));

async function boot(view, { ls = {}, clip = 'ok' } = {}) {
  const errs = [], vc = new VirtualConsole(); vc.on('jsdomError', (e) => errs.push(e.message));
  const dom = new JSDOM(HTML, { runScripts: 'outside-only', url: 'https://seagod99.github.io/tools/market/#craft', virtualConsole: vc }), w = dom.window;
  for (const [k, v] of Object.entries({ ffxiv_market_draft: DRAFT, ffxiv_market_craftview: view, ...ls })) w.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  const copied = [];
  w.fetch = async (u) => {
    if (/universalis\.app/.test(u)) {
      const ids = String(u).split('?')[0].split('/').pop().split(',').map(Number), out = {};
      for (const id of ids) out[id] = { itemID: id, listings: listings(id), lastUploadTime: Date.now() };
      return { ok: true, status: 200, json: async () => (ids.length > 1 ? { items: out } : out[ids[0]]) };
    }
    const rel = String(u).replace(/^.*\/(data|assets)\//, '$1/');
    return existsSync(join(ROOT, rel)) ? { ok: true, status: 200, json: async () => rj(rel) } : { ok: false, status: 404, json: async () => ({}) };
  };
  w.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
  w.scrollTo = () => {}; w.Element.prototype.scrollIntoView = () => {};
  Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: async (s) => { if (clip !== 'ok') throw new Error('denied'); copied.push(s); } } });
  w.document.execCommand = () => false;
  for (const f of ['assets/js/universalis.js', 'assets/js/patch-gate.js']) w.eval(read(f));
  w.Toast = { show() {}, confirm: async () => true };
  w.eval(JS);
  const $$ = (s) => [...w.document.querySelectorAll('#craftBody ' + s)], $ = (s) => $$(s)[0];
  const until = async (f) => { for (let i = 0; i < 120 && !f(); i++) await new Promise((r) => setTimeout(r, 50)); };
  await until(() => $('.route-card'));
  return { w, $, $$, errs, copied, until, tick: () => new Promise((r) => setTimeout(r, 20)), click: (e) => e.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })) };
}
const num = (s) => +(String(s).replace(/[^0-9]/g, '') || 0);
const cardsOf = (p) => p.$$('.route-card').map((c) => ({ head: c.querySelector('.tag').textContent, sub: num(c.querySelector('.route-sub').textContent),
  lines: [...c.querySelectorAll('.route-line')].map((l) => ({ name: l.querySelector('.copy-name')?.dataset.copy, text: l.querySelector('.rl-nm').textContent, qty: +(l.querySelector('.rl-nm').textContent.match(/×(\d+)/) || [])[1], sub: num(l.querySelector('.rl-sub').textContent), src: l.querySelector('.rl-src')?.textContent || '' })) }));
const buys = (p) => num(p.$('#gotProgress').textContent.match(/還要採買\s*([\d,]+)/)?.[1]);

const p = await boot('tree');
{
  const C = cardsOf(p), npc = C.find((c) => /NPC 直購/.test(c.head)), world = C.filter((c) => W.includes(c.head));
  const sum = C.reduce((a, c) => a + c.sub, 0), plan = buys(p);
  push('① 採買彙總各卡片加起來＝製作計畫的「還要採買」', plan > 0 && Math.abs(sum - plan) <= C.length, `${sum}／${plan}`);
  push('  每張卡的小計＝卡裡各行相加（四捨五入內）', C.every((c) => Math.abs(c.lines.reduce((a, l) => a + l.sub, 0) - c.sub) <= c.lines.length), '');
  push('  NPC 比較便宜的歸到 NPC 卡：單價、NPC、地點都寫、金額＝單價 × 數量', npc && npc.lines.length > 0 && npc.lines.every((l) => { const v = vendor[byName(l.name)]; return v && l.sub === v.p * l.qty && l.src.includes(v.n) && l.src.includes(v.m) && l.src.includes(Number(v.x).toFixed(1)); }), npc?.lines.map((l) => l.text + l.src).join('　'));
  const cheap = (l) => { const v = vendor[byName(l.name)]; return v && v.p < 100; };
  push('  伺服器卡裡沒有 NPC 明顯更便宜的東西', world.every((c) => !c.lines.some(cheap)), '');
  push('② NPC 卡不算伺服器，而且排在伺服器後面', new RegExp('共 ' + world.length + ' 個伺服器').test(p.$('.route-grid').parentElement.textContent) && C.findIndex((c) => c === npc) === world.length && world.length > 1, `${world.length} 個伺服器、${C.length} 張卡`);
  push('  沒有例外、畫面沒有 undefined／NaN', !p.errs.length && !/undefined|NaN/.test(p.$('.summary-card').textContent), p.errs.join());

  const plain = (b) => [...items.values()].some((x) => x.name === b.dataset.copy) && b.getAttribute('aria-label') === '複製名稱：' + b.dataset.copy;
  for (const [n, row, btn] of [['製作計畫', '.plan-row', '.copy-name'], ['採買彙總', '.route-line', '.copy-name'], ['樹狀圖', '.node-card[data-node]', '.node-copy']])
    push(`③ ${n}：每一列都有複製鈕，複製的是純物品名`, p.$$(row).length > 2 && p.$$(row).every((r) => { const b = r.querySelectorAll(btn); return b.length === 1 && plain(b[0]); }), p.$$(row).length + ' 列');

  for (const sel of ['.plan-row .copy-name', '.route-line .copy-name', '.node-copy']) {
    const b = p.$(sel); p.copied.length = 0; p.click(b); await p.tick();
    push(`④ 按 ${sel}：複製到、打 ✓、不開物品視窗`, p.copied.join() === b.dataset.copy && b.textContent === '✓' && !p.w.document.querySelector('#nodeModal').classList.contains('open'), p.copied.join());
  }
  p.copied.length = 0; p.click(p.$('[data-copyplan="world"]')); await p.tick();
  push('  依伺服器複製：NPC 那段寫得出跟誰買', npc && p.copied[0]?.includes('NPC 直購') && npc.lines.every((l) => new RegExp(l.name + ' ×' + l.qty + '　NPC 直購 [\\d,]+ G/個（').test(p.copied[0])), p.copied[0]?.split('\n').slice(-1)[0]);
}
{
  const q = await boot('tree', { clip: 'denied' }), b = q.$('.plan-row .copy-name');
  q.click(b); await q.tick(); await q.tick();
  push('④ 剪貼簿被擋：打 ✕ 並講出來，不打 ✓', b.textContent === '✕' && b.classList.contains('fail') && /複製失敗/.test(q.w.document.querySelector('#copyLive').textContent), b.textContent);
}
{
  // 自訂價是實付價（不加稅），也不屬於任何伺服器
  const C0 = cardsOf(p), one = C0.find((c) => W.includes(c.head)).lines[0].name, id = byName(one);
  const q = await boot('tree', { ls: { ffxiv_market_priceoverride: { [id]: 50 } } }), C = cardsOf(q);
  const own = C.find((c) => c.head === '（自訂價）'), nW = C.filter((c) => W.includes(c.head)).length;
  push('② 自訂價自成一張（不說成查無市價），也不算伺服器', own?.lines.length === 1 && own.lines[0].name === one && own.sub === 50 * own.lines[0].qty && q.$('.route-grid').parentElement.textContent.includes('共 ' + nW + ' 個伺服器'), C.map((c) => c.head + c.lines.length).join('、'));
  push('  這時兩張表的總額仍相同', Math.abs(C.reduce((a, c) => a + c.sub, 0) - buys(q)) <= C.length, C.reduce((a, c) => a + c.sub, 0) + '／' + buys(q));
}
{
  const q = await boot('simple');
  push('③ 簡易清單：成品與原料每一塊都有複製鈕', q.$$('.sr-prod, .sr-mat').length > 5 && q.$$('.sr-prod, .sr-mat').every((r) => r.querySelectorAll('.copy-name').length === 1), q.$$('.sr-mat').length + ' 種原料');
  const b = q.$('.sr-mat .copy-name'); q.click(b); await q.tick();
  push('④ 按了不會連帶打開那件物品', q.copied[0] === b.dataset.copy && !q.w.document.querySelector('#nodeModal').classList.contains('open'), q.copied[0]);
  const ok = q.$$('.simple-row').every((r) => { const s = [...r.querySelectorAll('.sr-mat .sr-price')].reduce((a, e) => a + num(e.textContent), 0); return Math.abs(s - num(r.querySelector('.sr-mats .sr-total').textContent.split('（')[0])) <= 6; });
  push('① 原料合計＝各原料籌碼的金額相加（NPC 較便宜的寫 NPC 價）', ok && q.$$('.sr-mat .vendor-tip').length > 0, q.$$('.simple-row').map((r) => r.querySelector('.sr-mats .sr-total').textContent).join('　'));
}
{
  // 其他列出物品名的地方（搜尋結果、物品詳情、節點視窗、收益排行、我的清單、補收藏、自採路線）
  const body = (n) => JS.match(new RegExp('function ' + n + '\\([^)]*\\) \\{[\\s\\S]*?\\n  \\}'))?.[0] || '';
  push('③ 搜尋結果、我的清單也有', /copyBtn\(it\.name\)/.test(body('resultCardHtml')) && /copyBtn\(nm\)/.test(body('listItemsHtml')), '');
  push('  物品詳情、節點視窗、收益排行、補收藏也有', /detail-title">' \+ esc\(it\.name\) \+ ' ' \+ copyBtn/.test(JS) && /class="t">' \+ esc\(it\.name\) \+ ' ' \+ copyBtn/.test(JS) && (JS.match(/esc\(r\.name\) \+ '<\/(span|a)> ?' \+ copyBtn\(r\.name\)/g) || []).length === 2, '');
  push('  自採路線也有，跟這頁同一個 class', /class="copy-name" data-copy=/.test(read('tools/market/route.js')), '');
}

let fail = 0;
for (const [n, ok, d] of results) { console.log(`${ok ? '✓' : '✗'} ${n}  ${d ?? ''}`); if (!ok) fail++; }
console.log(fail ? `\n${fail} 項失敗（共 ${results.length}）` : `\n全部通過（${results.length} 項）`);
process.exit(fail ? 1 : 0);
