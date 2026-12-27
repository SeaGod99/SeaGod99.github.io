// 市場頁「製作清單」回歸 — 改完 tools/market/market.js 的製作清單那一段（buildPlan／buyParts／stepsHtml／makeHtml／
// planTableHtml／tickBuy／wireAddBox）、quote／costOf／copyBtn，或 data/vendor-prices.json 必跑。
//
// 會安靜出錯的地方：
//   ① 總價要等於各張採買卡加起來。12-26 前兩處用不同的價（市場價 vs NPC 較便宜就算 NPC、有沒有含稅），對不起來但不會報錯。
//   ② NPC 直購、自訂價、查無市價不是伺服器，不可以算進「要跑幾個伺服器」。
//   ③ 每一個列出物品名的地方都要有複製鈕；複製的是純物品名（不含數量、HQ），不然貼進遊戲的市場板搜尋找不到。
//   ④ 沒複製到不准打 ✓；複製鈕放在可點的卡片裡，按了不可以連帶打開那件物品。
//   ⑤ 同一種材料要跑兩個伺服器時，勾了一邊，另一邊的數量與金額不可以變（變了就會叫人回同一個伺服器再買一次）。
//   ⑥ 「開始做」的順序：中間物一定排在用到它的東西前面；每一步寫的材料數加起來＝前面叫人準備的數量。
//   ⑦ 查價整批失敗要講「連不上」，不可以說成沒人在賣。
//   ⑧ 別處（同頁的物品小卡、另一個分頁）改了清單，這頁要跟上，不然下一次存檔會把那邊加的蓋掉。
//
// 相依：jsdom（npm i jsdom --no-save）
// 執行（repo 根目錄）：node scripts/validate-craft-plan.mjs

import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

let JSDOM, VirtualConsole;
try { ({ JSDOM, VirtualConsole } = await import('./lib/jsdom.mjs')); }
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

async function boot(view, { ls = {}, clip = 'ok', down = false, wait } = {}) {
  const errs = [], vc = new VirtualConsole(); vc.on('jsdomError', (e) => errs.push(e.message));
  const dom = new JSDOM(HTML, { runScripts: 'outside-only', url: 'https://seagod99.github.io/tools/market/#craft', virtualConsole: vc }), w = dom.window;
  for (const [k, v] of Object.entries({ ffxiv_market_draft: DRAFT, ffxiv_market_craftview: view, ...ls })) w.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  const copied = [];
  w.fetch = async (u) => {
    if (/universalis\.app/.test(u)) {
      if (down) throw new Error('offline');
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
  for (const f of ['assets/js/universalis.js', 'assets/js/patch-gate.js', 'assets/js/item-sources.js', 'assets/js/item-names.js']) w.eval(read(f));
  w.Toast = { show() {}, confirm: async () => true };
  w.eval(JS);
  const $$ = (s) => [...w.document.querySelectorAll('#craftBody ' + s)], $ = (s) => $$(s)[0];
  const until = async (f) => { for (let i = 0; i < 120 && !f(); i++) await new Promise((r) => setTimeout(r, 50)); };
  await until(() => (wait ? $(wait) : $('#ckView > *:not(.loading)')));
  await new Promise((r) => setTimeout(r, 30));
  return { w, $, $$, errs, copied, until, tick: () => new Promise((r) => setTimeout(r, 20)), click: (e) => e.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })) };
}
const num = (s) => +(String(s).replace(/[^0-9]/g, '') || 0);
const cardsOf = (p) => p.$$('.route-card').map((c) => ({ head: c.querySelector('.tag').textContent, sub: num(c.querySelector('.route-sub').textContent),
  lines: [...c.querySelectorAll('.route-line')].map((l) => ({ name: l.querySelector('.copy-name')?.dataset.copy, text: l.querySelector('.rl-nm').textContent, qty: +(l.querySelector('.rl-nm').textContent.match(/×(\d+)/) || [])[1], sub: num(l.querySelector('.rl-sub').textContent), src: l.querySelector('.rl-src')?.textContent || '' })) }));
const buys = (p) => num(p.$('#gotProgress').textContent.match(/還要採買\s*([\d,]+)/)?.[1]);

const stepsOf = (p) => p.$$('ol.st-list .st-item').map((li) => ({ id: +li.querySelector('.plan-node').dataset.node, qty: num(li.querySelector('.st-q').textContent),
  mats: [...li.querySelectorAll('.st-mats > span')].filter((x) => x.querySelector('.plan-node')).map((x) => [+x.querySelector('.plan-node').dataset.node, +x.textContent.match(/×(\d+)$/)[1]]) }));

const p = await boot('simple');
{
  const C = cardsOf(p), npc = C.find((c) => /NPC 直購/.test(c.head)), world = C.filter((c) => W.includes(c.head));
  const sum = C.reduce((a, c) => a + c.sub, 0), plan = buys(p);
  push('① 各張採買卡加起來＝頂端的「還要採買」', plan > 0 && Math.abs(sum - plan) <= C.length, `${sum}／${plan}`);
  push('  每張卡的小計＝卡裡各行相加（四捨五入內）', C.every((c) => Math.abs(c.lines.reduce((a, l) => a + l.sub, 0) - c.sub) <= c.lines.length), '');
  push('  NPC 比較便宜的歸到 NPC 卡：單價、NPC、地點都寫、金額＝單價 × 數量', npc && npc.lines.length > 0 && npc.lines.every((l) => { const v = vendor[byName(l.name)]; return v && l.sub === v.p * l.qty && l.src.includes(v.n) && l.src.includes(v.m) && l.src.includes(Number(v.x).toFixed(1)); }), npc?.lines.map((l) => l.text + l.src).join('　'));
  const cheap = (l) => { const v = vendor[byName(l.name)]; return v && v.p < 100; };
  push('  伺服器卡裡沒有 NPC 明顯更便宜的東西', world.every((c) => !c.lines.some(cheap)), '');
  push('② NPC 卡不算伺服器，而且排在伺服器後面', new RegExp('共 ' + world.length + ' 個伺服器').test(p.$('.route-grid').parentElement.textContent) && C.findIndex((c) => c === npc) === world.length && world.length > 1, `${world.length} 個伺服器、${C.length} 張卡`);
  push('  沒有例外、畫面沒有 undefined／NaN', !p.errs.length && !/undefined|NaN/.test(p.$('#ckView').textContent + p.$('#ckMake').textContent), p.errs.join());

  const plain = (b) => [...items.values()].some((x) => x.name === b.dataset.copy) && b.getAttribute('aria-label') === '複製名稱：' + b.dataset.copy;
  for (const [n, row, btn, v] of [['要做的東西', '.mk-row', '.copy-name', p], ['去買', '.route-line', '.copy-name', p], ['開始做', '.st-item', '.copy-name', p],
    ['材料明細', '.plan-row', '.copy-name', await boot('plan')], ['樹狀圖', '.node-card[data-node]', '.node-copy', await boot('tree')]])
    push(`③ ${n}：每一列都有複製鈕，複製的是純物品名`, v.$$(row).length > 2 && v.$$(row).every((r) => { const b = r.querySelectorAll(btn); return b.length === 1 && plain(b[0]); }), v.$$(row).length + ' 列');

  for (const [sel, v] of [['.mk-row .copy-name', p], ['.route-line .copy-name', p], ['.plan-row .copy-name', await boot('plan')], ['.node-copy', await boot('tree')]]) {
    const b = v.$(sel); v.copied.length = 0; v.click(b); await v.tick();
    push(`④ 按 ${sel}：複製到、打 ✓、不開物品視窗`, v.copied.join() === b.dataset.copy && b.textContent === '✓' && !v.w.document.querySelector('#nodeModal').classList.contains('open'), v.copied.join());
  }
  p.copied.length = 0; p.click(p.$('[data-copyplan="world"]')); await p.tick();
  push('  依伺服器複製：NPC 那段寫得出跟誰買', npc && p.copied[0]?.includes('NPC 直購') && npc.lines.every((l) => new RegExp(l.name + ' ×' + l.qty + '　NPC 直購 [\\d,]+ G/個（').test(p.copied[0])), p.copied[0]?.split('\n').slice(-1)[0]);
}
{
  const q = await boot('plan', { clip: 'denied' }), b = q.$('.plan-row .copy-name');
  q.click(b); await q.tick(); await q.tick();
  push('④ 剪貼簿被擋：打 ✕ 並講出來，不打 ✓', b.textContent === '✕' && b.classList.contains('fail') && /複製失敗/.test(q.w.document.querySelector('#copyLive').textContent), b.textContent);
}
{
  // 自訂價是實付價（不加稅），也不屬於任何伺服器
  const C0 = cardsOf(p), one = C0.find((c) => W.includes(c.head)).lines[0].name, id = byName(one);
  const q = await boot('simple', { ls: { ffxiv_market_priceoverride: { [id]: 50 } } }), C = cardsOf(q);
  const own = C.find((c) => c.head === '（自訂價）'), nW = C.filter((c) => W.includes(c.head)).length;
  push('② 自訂價自成一張（不說成查無市價），也不算伺服器', own?.lines.length === 1 && own.lines[0].name === one && own.sub === 50 * own.lines[0].qty && q.$('.route-grid').parentElement.textContent.includes('共 ' + nW + ' 個伺服器'), C.map((c) => c.head + c.lines.length).join('、'));
  push('  這時總價仍等於各卡相加', Math.abs(C.reduce((a, c) => a + c.sub, 0) - buys(q)) <= C.length, C.reduce((a, c) => a + c.sub, 0) + '／' + buys(q));
}
{
  // ⑤ 跨伺服器的那一種材料：一邊一邊勾
  const q = await boot('simple'), key = (l) => l.querySelector('.tick').dataset;
  const lines = () => q.$$('.route-line').map((l) => ({ id: key(l).tick, w: key(l).w, qty: l.querySelector('.rl-nm').textContent.match(/×(\d+)/)[1], sub: num(l.querySelector('.rl-sub').textContent), done: l.classList.contains('done') }));
  const store = (k) => JSON.parse(q.w.localStorage.getItem(k) || '{}');
  const L0 = lines(), t0 = buys(q), id = L0.find((l) => L0.filter((x) => x.id === l.id).length > 1).id, mine = L0.filter((l) => l.id === id);
  const press = async (w) => { q.click(q.$$('.tick').find((b) => b.dataset.tick === id && b.dataset.w === w)); await new Promise((r) => setTimeout(r, 60)); };
  const same = (L) => L.map((l) => [l.id, l.w, l.qty, l.sub].join()).join('|');
  await press(mine[0].w);
  const L1 = lines();
  push('⑤ 勾一邊：只有那一行變成買到，其他行的數量、金額、位置都沒變', same(L1) === same(L0) && L1.filter((l) => l.done).length === 1 && L1.find((l) => l.done).w === mine[0].w, items.get(+id).name + '：' + mine.map((l) => l.w + '×' + l.qty).join('、'));
  push('  總價少掉的＝那一行的金額；還沒算成「已有」', Math.abs(t0 - buys(q) - mine[0].sub) <= 1 && !store('ffxiv_market_got')[id], t0 + ' → ' + buys(q));
  for (const l of mine.slice(1)) await press(l.w);
  const need = mine.reduce((a, l) => a + +l.qty, 0);
  push('  全部勾完才算「已有」，數量＝需要的量；那幾行留在原位、可以取消', store('ffxiv_market_got')[id] === need && lines().filter((l) => l.id === id).every((l) => l.done) && same(lines()) === same(L0), store('ffxiv_market_got')[id] + '／' + need);
  push('  總價少掉的＝那幾行相加；已完成多一項', Math.abs(t0 - buys(q) - mine.reduce((a, l) => a + l.sub, 0)) <= mine.length && /完成 1 \//.test(q.$('.ck-prog').textContent), q.$('.ck-prog').textContent.trim());
  for (const l of mine) await press(l.w);
  push('  取消之後回到原樣：已有、總價、每一行都一樣', !store('ffxiv_market_got')[id] && !store('ffxiv_market_bought')[id] && buys(q) === t0 && same(lines()) === same(L0) && !lines().some((l) => l.done), buys(q) + '／' + t0);
  // 數量變了，舊的勾不可以套到新的清單
  await press(mine[0].w); for (const d of DRAFT) { q.click(q.$('.mk-row [data-act="inc"][data-id="' + d.itemId + '"]')); await new Promise((r) => setTimeout(r, 60)); }
  const stale = lines().filter((l) => l.id === id), now = stale.reduce((a, l) => a + +l.qty, 0);
  push('  改了要做的數量，需要量不同就不沿用舊的勾', now > need && !stale.some((l) => l.done), need + ' → ' + now);
}
{
  // ⑥ 製作順序與數量
  const S = stepsOf(p), at = new Map(S.map((s, i) => [s.id, i]));
  push('⑥ 每一樣中間物都排在用到它的東西前面', S.length > 3 && S.every((s, i) => s.mats.every(([m]) => !at.has(m) || at.get(m) < i)), S.length + ' 步');
  const need = new Map(), have = new Map(), add = (m, k, v) => m.set(k, (m.get(k) || 0) + v);
  S.forEach((s) => s.mats.forEach(([m, n]) => add(need, m, n)));
  cardsOf(p).forEach((c) => c.lines.forEach((l) => add(have, byName(l.name), l.qty)));
  p.$$('ul.st-list .st-item').forEach((li) => add(have, +li.querySelector('.plan-node').dataset.node, num(li.querySelector('.st-q').textContent)));
  S.forEach((s) => add(have, s.id, s.qty)); DRAFT.forEach((d) => add(need, d.itemId, d.qty));
  const bad = [...new Set([...need.keys(), ...have.keys()])].filter((k) => (need.get(k) || 0) !== (have.get(k) || 0));
  push('  每一步的材料數加起來＝前面叫人買、拿、做的數量（一樣不多一樣不少）', need.size > 5 && !bad.length, bad.length ? bad.map((k) => items.get(k).name + ' 用 ' + need.get(k) + '、準備 ' + have.get(k)).join('、') : need.size + ' 種');
}
{
  // 加東西：邊打邊找、Enter 就加
  const q = await boot('simple'), d = q.w.document, inp = d.querySelector('#ckInput'), opts = () => [...d.querySelectorAll('#ckSug [role=option]')];
  const type = async (t, o = {}) => { inp.focus(); inp.value = t; inp.dispatchEvent(new q.w.InputEvent('input', { bubbles: true, ...o })); await new Promise((r) => setTimeout(r, 170)); };
  await type('ㄇ', { isComposing: true });
  push('⑨ 注音還在選字時不找', !opts().length, '');
  await type('秘銀');
  push('  打字就列出來、名稱都含那幾個字，做得出來的排前面', opts().length > 3 && opts().every((o) => o.textContent.includes('秘銀')) && made.has(byName(opts()[0].querySelector('.sug-n').firstChild.textContent)), opts().length + ' 筆');
  const nm = opts()[1].querySelector('.sug-n').firstChild.textContent, key = (k) => inp.dispatchEvent(new q.w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  key('ArrowDown'); key('Enter'); await new Promise((r) => setTimeout(r, 80));
  const draft = () => JSON.parse(q.w.localStorage.getItem('ffxiv_market_draft'));
  push('  ↓ 再 Enter：加的是選到的那一件，排在清單最上面、框清空、游標還在框裡', draft().at(-1).itemId === byName(nm) && q.$('.mk-row .plan-node').textContent === nm && inp.value === '' && d.activeElement === inp && !opts().length, nm);
  await type(nm); push('  已經在清單裡的要講出來', /清單裡有 1/.test(opts()[0].textContent), opts()[0].textContent);
  // ⑧ 別處加的
  const other = draft().concat({ itemId: byName('紫檀木材'), qty: 5 });
  q.w.localStorage.setItem('ffxiv_market_draft', JSON.stringify(other)); q.w.dispatchEvent(new q.w.Event('sgt-draft')); await new Promise((r) => setTimeout(r, 80));
  push('⑧ 同頁小卡加的東西馬上出現', q.$('.mk-row .plan-node').textContent === '紫檀木材' && d.querySelector('#craftCount').textContent === String(other.length), '');
  q.click(q.$('.mk-row [data-act="inc"]')); await new Promise((r) => setTimeout(r, 60));
  push('  之後再改數量，也不會把它蓋掉', draft().length === other.length && draft().at(-1).qty === 6, draft().length + ' 件');
  q.click(q.$('.mk-row [data-act="del"]')); await new Promise((r) => setTimeout(r, 60));
  push('  刪除就在那一列', draft().length === other.length - 1 && !draft().some((x) => x.itemId === byName('紫檀木材')), '');
}
{
  const q = await boot('simple', { down: true, wait: '.ck-fail' });
  push('⑦ 查價整批失敗：講「連不上」、有重試，不說成市場板買不到', /連不上 Universalis/.test(q.$('.ck-fail')?.textContent || '') && !!q.$('.ck-fail [data-act="retry"]') && /沒有價格/.test(q.$('.ck-tail').textContent) && !/目前也沒人在賣/.test(q.$('#ckMake').textContent), q.$('.ck-fail')?.textContent);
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
