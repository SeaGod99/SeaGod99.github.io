// 物品小卡與任務小卡回歸 — 改完 assets/js/peek.js、peek-island.js、nav.js 的攔連結那一段、item-sources.js 的 desc()、
// build-items-market.mjs（data/item-brief/）、scripts/lib/obtainable.mjs 的任務獎勵，或任何一頁連到物品／任務的地方必跑。
//
// 會安靜出錯的地方：
//   ① 攔太多：Ctrl 點、另開分頁、字面就是「去市場頁」的連結被攔下來，使用者去不了那一頁。攔太少：點了整頁跳走。
//   ② 換了一張卡之後，前一張才載完的資料寫進新的卡裡（看到 A 的名字、B 的價錢）。
//   ③ 「沒載到」與「查不到」要分開講。
//   ④ 「加入製作清單」與市場頁共用同一份存檔：鍵、上限、格式要一致；滿了或存不進去不可以打 ✓。
//   ⑤ 任務獎勵帶的任務 id 要在任務查詢裡真的有；連到物品的 id 要在站上真的有。
//   ⑥ 無人島道具：在無人島頁自己也要攔；內容來自 island-*.json，不可以顯示市價或叫人加進製作清單；
//     209 件的記號（item-brief 第 5 格）漏了一件，那一件就會退回「採集 Lv.1」那種沒有用的摘要。
//
// 相依：jsdom（npm i jsdom --no-save）
// 執行（repo 根目錄）：node scripts/validate-peek.mjs

import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

let JSDOM, VirtualConsole;
try { ({ JSDOM, VirtualConsole } = await import('./lib/jsdom.mjs')); }
catch { console.error('需要 jsdom：npm i jsdom --no-save'); process.exit(2); }

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const files = new Map(), read = (p) => { if (!files.has(p)) files.set(p, readFileSync(join(ROOT, p), 'utf8')); return files.get(p); };
const rj = (p) => JSON.parse(read(p));
const results = [], push = (n, ok, d = '') => results.push([n, !!ok, d]);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const items = new Map(rj('data/items.json').data.map((x) => [x.id, x])), byName = (n) => [...items.values()].find((x) => x.name === n).id;
const QI = rj('data/quests/_index.json'), Q = new Map(QI.data.map((r) => [r[0], r]));
const MARKET = read('tools/market/market.js'), PEEK = read('assets/js/peek.js');

const SITE = 'https://seagod99.github.io/';
async function boot(body, { path = 'collections/mounts/', ls = {}, price = 'ok', gone = [], slow = {}, noPeek = false } = {}) {
  const errs = [], went = [], vc = new VirtualConsole();
  vc.on('jsdomError', (e) => (/navigation/i.test(e.message) ? went.push(1) : errs.push(e.message)));
  const dom = new JSDOM('<!DOCTYPE html><html><head></head><body><main>' + body + '</main></body></html>', { runScripts: 'outside-only', url: SITE + path, virtualConsole: vc }), w = dom.window, d = w.document;
  for (const [k, v] of Object.entries(ls)) w.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  w.__SGT_ROOT__ = '../../';
  w.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
  w.HTMLElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  w.HTMLElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new w.Event('close')); };
  Object.defineProperty(w.HTMLElement.prototype, 'open', { configurable: true, get() { return this.hasAttribute('open'); }, set(v) { this.toggleAttribute('open', !!v); } });
  const fetched = [];
  w.fetch = async (u) => {
    u = String(u);
    if (/universalis\.app/.test(u)) {
      if (price !== 'ok') return { ok: false, status: 400, json: async () => ({}) };
      const ids = u.split('?')[0].split('/').pop().split(',').map(Number);
      return { ok: true, status: 200, json: async () => ({ results: ids.map((id) => ({ itemId: id, nq: { minListing: { dc: { price: 1000 + id, worldId: 4031 } } }, hq: {} })) }) };
    }
    const rel = u.replace(SITE, '').replace(/^(\.\.\/)+/, '').split('?')[0]; fetched.push(rel);
    for (const k in slow) if (rel.includes(k)) await wait(slow[k]);
    if (gone.some((g) => rel.includes(g))) throw new TypeError('Failed to fetch');
    return existsSync(join(ROOT, rel)) ? { ok: true, status: 200, json: async () => rj(rel) } : { ok: false, status: 404, json: async () => ({}) };
  };
  // 動態載入的腳本：真的讀檔執行（document.currentScript 要指得到，不然算不出站根）
  const real = d.head.appendChild.bind(d.head), loaded = [];
  d.head.appendChild = (el) => {
    if (el.tagName !== 'SCRIPT' || !el.src) return real(el);
    const rel = el.src.replace(SITE, '');
    setTimeout(() => {
      if ((noPeek && /peek\.js/.test(rel)) || !existsSync(join(ROOT, rel))) { el.onerror?.(); return; }
      Object.defineProperty(d, 'currentScript', { configurable: true, get: () => el });
      try { w.eval(read(rel)); } finally { delete d.currentScript; }
      loaded.push(rel); el.onload?.();
    }, 1);
    return el;
  };
  if (d.readyState === 'loading') await new Promise((r) => d.addEventListener('DOMContentLoaded', r));
  w.eval(read('assets/js/nav.js'));
  const $ = (s) => d.querySelector(s), $$ = (s) => [...d.querySelectorAll(s)];
  const until = async (f, n = 100) => { for (let i = 0; i < n && !f(); i++) await wait(20); return !!f(); };
  const click = (el, o = {}) => { const e = new w.MouseEvent('click', { bubbles: true, cancelable: true, ...o }); el.dispatchEvent(e); return e.defaultPrevented; };
  const settled = () => until(() => $('.pk[open]') && !/載入中/.test($('.pk').textContent));
  return { w, d, $, $$, errs, went, fetched, loaded, until, click, settled, title: () => $('.pk[open] #pk-title')?.firstChild?.textContent.trim() || '' };
}

const WOOD = byName('紫檀木材');
// 任務會給、又是玩家買得到賣得掉的一件
const WITH_QUEST = (() => { for (let f = 4; f < 48; f++) { const d = rj('data/item-sources/' + f + '.json').data, k = Object.keys(d).find((k) => d[k].length > 1 && d[k].some((r) => r.qu) && items.get(+k)?.name); if (k) return +k; } })();
const A = (href, t = 'x', extra = '') => `<a href="${href}" ${extra}>${t}</a>`;
{
  const cases = [
    ['站上別頁的物品連結（?item=）', A('../../tools/market/?item=' + WOOD), {}, true],
    ['物品連結（#item=）', A('../../tools/market/#item=' + WOOD), {}, true],
    ['任務連結', A('../../tools/quest-finder/?id=65537'), {}, true],
    ['Ctrl 點', A('../../tools/market/?item=' + WOOD), { ctrlKey: true }, false],
    ['中鍵', A('../../tools/market/?item=' + WOOD), { button: 1 }, false],
    ['另開分頁的', A('../../tools/market/?item=' + WOOD, 'x', 'target="_blank"'), {}, false],
    ['字面就是「去市場頁」的（data-full）', A('../../tools/market/?item=' + WOOD, 'x', 'data-full'), {}, false],
    ['追蹤頁的「材料與成本」鈕', A('../../tools/market/#item=' + WOOD, 'x', 'class="ct-act"'), {}, false],
    ['市場頁帶關鍵字的', A('../../tools/market/?q=x'), {}, false],
    ['任務查詢帶兩個參數的', A('../../tools/quest-finder/?id=65537&lv=1'), {}, false],
    ['市場頁自己的物品連結', A('?item=' + WOOD), {}, false, 'tools/market/'],
    ['任務查詢頁自己的任務連結', A('?id=65537'), {}, false, 'tools/quest-finder/'],
    ['無人島道具（?i=）', A('../../tools/island/?i=37679'), {}, true],
    ['無人島頁自己的道具連結', A('?i=37679'), {}, true, 'tools/island/'],
    ['無人島頁的動物分頁連結', A('../../tools/island/?t=an&an=x'), {}, false],
    ['市場頁裡的任務連結', A('../../tools/quest-finder/?id=65537'), {}, true, 'tools/market/']
  ], bad = [];
  await Promise.all(cases.map(async ([n, h, o, want, path]) => { const p = await boot(h, path ? { path } : {}); if (p.click(p.$('main a'), o) !== want) bad.push(n); if (want && !(await p.until(() => p.$('.pk[open]')))) bad.push(n + '（沒開卡）'); }));
  push('① 該攔的開卡、不該攔的照平常走（' + cases.length + ' 種）', !bad.length, bad.join('、'));
  const p = await boot(A('../../tools/market/?item=' + WOOD), { noPeek: true }); p.click(p.$('main a')); await p.until(() => p.went.length);
  push('  小卡載不到就照原連結開那一頁', p.went.length === 1 && !p.$('.pk'), '');
}
{
  // 有任務獎勵、又有兌換用途的東西走一圈
  const id = WITH_QUEST;
  const p = await boot(A('../../tools/market/?item=' + id)); p.$('main a').focus(); p.click(p.$('main a')); await p.settled();
  push('② 物品卡：名稱、怎麼拿、能拿去做什麼都有', p.title() === items.get(id).name && p.$('#pk-src li') && p.$('#pk-use') && p.$('.xl[data-xl="item"]'), p.title());
  const q = p.$('#pk-src a[href*="quest-finder"]'), qid = +q.href.split('id=')[1], qn = q.textContent;
  push('  卡裡的任務可以點，換成任務卡', p.click(q) && (await p.until(() => p.title() === qn)) && qn === Q.get(qid)[1], qn);
  await p.settled();
  push('  任務卡：在哪接、複製得到座標指令', /在哪裡接/.test(p.$('.pk').textContent) && /^\/coord \d/.test(p.$('.pk [aria-label="複製座標指令"]')?.dataset.pkCopy || ''), p.$('.pk [aria-label="複製座標指令"]')?.dataset.pkCopy);
  p.click(p.$('.pk-back')); await p.until(() => p.title() === items.get(id).name);
  push('  「上一個」回到物品卡，第一張沒有「上一個」', p.title() === items.get(id).name && !p.$('.pk-back'), '');
  push('  「看完整資料」不會又被攔下來', p.click(p.$('.pk-go')) === false, p.$('.pk-go').getAttribute('href'));
  p.click(p.$('.pk-x')); push('  關掉之後焦點回到原本的連結', !p.$('.pk[open]') && p.d.activeElement === p.$('main a'), '');
  push('  沒有例外、沒有 undefined／NaN', !p.errs.length && !/undefined|NaN/.test(p.$('.pk').textContent), p.errs.join());
}
{
  // 慢的那張先開、快的後開：慢的回來時不可以寫進快的那張
  const B = byName('黑鐵錠'), p = await boot(A('../../tools/market/?item=' + WOOD, 'a', 'id="a"') + A('../../tools/market/?item=' + B, 'b', 'id="b"'), { slow: { ['item-uses/' + (WOOD >> 10)]: 0 } });
  p.click(p.$('#a')); await p.until(() => p.title()); const f = p.w.fetch;
  p.click(p.$('.pk-x')); p.w.fetch = async (u) => { if (/aggregated\/[^/]*\/?.*\b/.test(u) && String(u).endsWith('/' + WOOD)) await wait(250); return f(u); };
  p.w.sessionStorage.clear(); p.click(p.$('#a')); await wait(15); p.w.Peek.item(B); await p.until(() => p.title() === '黑鐵錠'); await wait(400);
  push('② 換了卡之後，前一張的價錢不會寫進來', p.title() === '黑鐵錠' && p.$('#pk-price').textContent.includes((1000 + B).toLocaleString('en-US')) && !p.$('#pk-price').textContent.includes((1000 + WOOD).toLocaleString('en-US')), p.$('#pk-price').textContent);
}
{
  const p = await boot(A('../../tools/market/?item=' + WOOD), { price: 'down', gone: ['item-uses/'] }); p.click(p.$('main a')); await p.settled();
  push('③ 查價失敗：講連不上，其他段照樣看得到', /連不上 Universalis/.test(p.$('#pk-price').textContent) && p.$('#pk-src').textContent.length > 4, p.$('#pk-price').textContent);
  push('  用途沒載到：講沒有載到，不說成沒有用途', /沒有載到/.test(p.$('#pk-use').textContent) && !/都沒有用到/.test(p.$('#pk-use').textContent), p.$('#pk-use').textContent);
  const g = await boot(A('../../tools/quest-finder/?id=99999999')); g.click(g.$('main a')); await g.until(() => g.title());
  push('  站上沒有的任務：講沒有，不是一片空白', /站上沒有這個任務/.test(g.$('.pk').textContent), g.$('.pk').textContent);
}
{
  const v = (src, n) => (src.match(new RegExp(n + " = '?([\\w]+)'?")) || [])[1];
  push('④ 清單的存檔鍵與上限和市場頁相同', v(PEEK, 'LS_DRAFT') === v(MARKET, 'LS_DRAFT') && v(PEEK, 'MAX_DRAFT') === v(MARKET, 'MAX_CRAFT_ITEMS') && +v(PEEK, 'MAX_DRAFT') > 0, v(PEEK, 'LS_DRAFT') + '、' + v(PEEK, 'MAX_DRAFT'));
  const add = async (ls, sab) => { const p = await boot(A('../../tools/market/?item=' + WOOD), { ls }); let ev = 0; p.w.addEventListener('sgt-draft', () => ev++); p.click(p.$('main a')); await p.settled(); if (sab) Object.defineProperty(p.w, 'localStorage', { configurable: true, value: { getItem: () => '[]', setItem() { throw new Error('quota'); } } }); const b = p.$('[data-pk-add]'); p.click(b); return { t: b.textContent, ev, s: sab ? null : p.w.localStorage.getItem('ffxiv_market_draft'), p, b }; };
  const a = await add({}); p2(a);
  function p2(x) { x.p.click(x.b); push('  加兩次＝同一件 2 個，並通知同一頁', JSON.parse(x.p.w.localStorage.getItem('ffxiv_market_draft')).map((y) => y.itemId + '×' + y.qty).join() === WOOD + '×2' && x.ev === 1 && /有 2 個/.test(x.b.textContent), x.b.textContent); }
  const full = Array.from({ length: +v(PEEK, 'MAX_DRAFT') }, (_, i) => ({ itemId: 100000 + i, qty: 1 })), b = await add({ ffxiv_market_draft: full });
  push('  滿了：講滿了，不加、不打 ✓', /滿了/.test(b.t) && JSON.parse(b.s).length === full.length, b.t);
  const c = await add({ ffxiv_market_draft: '{壞掉' }); push('  存檔壞掉：不覆蓋', c.s === '{壞掉' && !/✓/.test(c.t), c.t);
  const d = await add({}, true); push('  存不進去：不打 ✓', !/✓/.test(d.t), d.t);
}
{
  // ⑤ 資料
  let quN = 0, noQu = 0; const badQ = new Set(), badN = new Set();
  for (const f of readdirSync(join(ROOT, 'data/item-sources')).filter((f) => /^\d+\.json$/.test(f))) for (const rows of Object.values(rj('data/item-sources/' + f).data)) for (const r of rows) if (r.t === '任務獎勵') {
    if (!r.qu) { noQu++; continue; } quN++;
    for (const [i, n] of r.qu) { if (!Q.has(i)) badQ.add(i); else if (Q.get(i)[1] !== n) badN.add(i); }
    if (!String(r.d).startsWith(r.qu.map((x) => x[1]).join('、'))) badN.add(r.d);
  }
  push('⑤ 任務給的物品，任務都在任務查詢裡、名稱相同', quN > 3000 && !badQ.size && !badN.size, quN + ' 件連得到任務，' + noQu + ' 件查不到是哪個');
  push('  查不到是哪個任務的沒有變多', noQu <= 5, noQu + ' 件');
  let n = 0, bad = 0; for (const f of readdirSync(join(ROOT, 'data/item-brief')).filter((f) => /^\d+\.json$/.test(f))) { const j = rj('data/item-brief/' + f); for (const [id, x] of Object.entries(j.d)) { n++; const it = items.get(+id); if (!it || it.name !== x[0] || (+id >> 10) !== +f.split('.')[0] || (it.category || '') !== (j.c[x[2]] || '')) bad++; } }
  push('  小卡的名稱與分類和物品庫相同、切在對的那一片', n > 40000 && !bad, n + ' 件、不符 ' + bad);

  // 連得到物品／任務的頁面（少一頁就是哪次改版把連結弄丟了）
  const pages = (list) => list.trim().split(/\s+/), src = (dir) => readdirSync(join(ROOT, dir)).filter((x) => /\.(html|js)$/.test(x)).map((x) => read(dir + '/' + x)).join('\n'), miss = [];
  for (const d of pages('collections/achievements collections/triple-triad tools/beast-tribes tools/chocobo-dye tools/containers tools/crafting-log tools/crafting-sim tools/crescent-plan tools/duty-codex tools/fashion-report tools/fates tools/fc-workshop tools/fishing tools/food tools/furniture tools/gardening tools/gathering tools/gathering-bonus tools/gathering-log tools/gc-exchange tools/gear-calc tools/gear-finder tools/gold-saucer tools/leveling-gear tools/leves tools/look-alikes tools/melding tools/npc-shops tools/patch-contents tools/quest-finder tools/seasonal-shop tools/squadron tools/submarine tools/tome-plan tools/treasure-maps tools/unlock-index tools/ventures')) if (!/market\/\?item=|market\/#item=' \+|market\/#item=\$|SGT_item\(/.test(src(d))) miss.push(d + ' → 物品');
  for (const d of pages('collections/triple-triad tools/aether-currents tools/blue-quests tools/crafting-log tools/duty-codex tools/job-quests tools/market tools/msq tools/solo-duties tools/tome-plan tools/unlock-index tools/zone')) if (!/quest-finder\/\?id=|SGT_quest\(/.test(src(d))) miss.push(d + ' → 任務');
  for (const d of pages('collections/mounts collections/barding collections/orchestrion collections/ornaments collections/emotes minions')) if (!/CollectionTracker\.itemLink\(/.test(src(d)) || !/sourceWhere/.test(src(d))) miss.push(d + ' → 道具或來源');
  if (!/CollectionTracker\.itemLink\(/.test(src('collections/hairstyles'))) miss.push('collections/hairstyles → 道具');
  push('  列出物品或任務的頁面都連得過去', !miss.length, miss.join('、'));

  // 共用的「名稱 → 連結」（theme.js）：跳脫、沒有 id 就只有字、按了開得了卡
  const p = await boot(''), m = p.$('main'), id = byName('雪松長弓');
  m.innerHTML = p.w.SGT_item(id, '雪松長弓') + p.w.SGT_quest(65973, '<b>') + '<i>' + p.w.SGT_item(null, 'A&B') + '</i>';
  const [a1, a2] = p.$$('main a');
  push('  SGT_item／SGT_quest：連到對的地方、名稱有跳脫、沒有 id 就只有字', p.$$('main a').length === 2 && a1.getAttribute('href') === '../../tools/market/?item=' + id && a2.getAttribute('href') === '../../tools/quest-finder/?id=65973' && a2.textContent === '<b>' && p.$('main i').innerHTML === 'A&amp;B', m.innerHTML.slice(0, 120));
  push('  按了原地開卡', p.click(a1) && (await p.settled()) && p.title() === '雪松長弓', p.title());

  // 查不到取得管道的，至少印遊戲內說明；查得到的不印（看取得管道就夠了）
  const g = await boot(A('../../tools/market/?item=29')); g.click(g.$('main a')); await g.settled();
  push('  查不到取得管道（金碟幣）：印遊戲內說明，並講清楚站上沒有收錄', /金碟遊樂園中專用的代幣/.test(g.$('#pk-src').textContent) && /沒有收錄取得方式/.test(g.$('#pk-src').textContent), g.$('#pk-src').textContent.slice(0, 80));
  let dn = 0; const both = []; for (const f of readdirSync(join(ROOT, 'data/item-brief')).filter((f) => /^\d+\.json$/.test(f))) { const s = rj('data/item-sources/' + f).data; for (const [k, x] of Object.entries(rj('data/item-brief/' + f).d)) if (x[5]) { dn++; if ((s[k] || []).length) both.push(x[0]); } }
  push('  說明只給查不到取得管道的（多出來＝取得管道重建後沒跑 build-items-market）', dn > 3000 && !both.length, dn + ' 件' + (both.length ? '，多了 ' + both.slice(0, 4).join('、') : ''));
}
{
  // ⑥ 無人島
  const isl = (n) => rj('data/island-' + n + '.json').data, want = new Set(['materials', 'craftworks', 'recipes'].flatMap(isl).filter((x) => x.itemId && items.has(x.itemId)).map((x) => x.itemId)), got = new Set();
  for (const f of readdirSync(join(ROOT, 'data/item-brief')).filter((f) => /^\d+\.json$/.test(f))) for (const [id, x] of Object.entries(rj('data/item-brief/' + f).d)) if (x[4]) got.add(+id);
  push('⑥ 標成無人島道具的＝無人島三份資料的聯集', got.size > 200 && got.size === want.size && [...want].every((i) => got.has(i)), got.size + ' 件');
  const CARD = read('assets/js/peek-island.js'), isle = [].concat(rj('data/maps.json').data || rj('data/maps.json').maps).find((m) => m.id === 772);
  push('  地名和地圖資料的台服名相同', CARD.includes("MAP = '" + isle.name + "'") && isl('materials').every((m) => !m.gathering || m.gathering.area.mapId === 772), isle.name);

  const AXE = byName('開拓用石斧'), p = await boot(A('?i=' + AXE), { path: 'tools/island/' }); p.click(p.$('main a')); await p.settled();
  const t = p.$('.pk').textContent;
  push('  小卡：講得出怎麼做、能採到什麼', p.title() === '開拓用石斧' && /人工製作/.test(p.$('#pk-src').textContent) && /可以採到/.test(p.$('#pk-use').textContent), t.slice(0, 90));
  push('  沒有市價、沒有製作清單鈕、不去查 Universalis', !p.$('#pk-price') && !p.$('[data-pk-add]') && !p.loaded.includes('assets/js/universalis.js') && /tools\/island\/\?i=\d+$/.test(p.$('.pk-go').getAttribute('href')), '');
  const next = p.$('#pk-src a'), nn = next.textContent; push('  卡裡的素材再點一次換成那一件', p.click(next) && (await p.until(() => p.title() === nn)), nn);
  const off = await boot(A('?i=' + AXE), { path: 'tools/island/', gone: ['island-animals'] }); off.click(off.$('main a')); await off.settled();
  push('  資料沒載到：講沒有載到', /沒有載到/.test(off.$('#pk-src').textContent) && /沒有載到/.test(off.$('#pk-use').textContent), '');

  // 每一件都跑一遍：連出去的都是無人島道具、名稱是台服的，沒有 undefined
  const tool = { json: async (f) => rj('data/' + f), esc: (s) => String(s), copyB: () => '', root: '../../' }, bad = [], none = [];
  for (const id of want) {
    const r = await p.w.PeekIsland(id, tool), h = r.src + r.use;
    if (/undefined|NaN|null/.test(h)) bad.push(id + ' 有空值');
    for (const [, i, n] of h.matchAll(/\?i=(\d+)">([^<]*)</g)) if (!want.has(+i) || items.get(+i).name !== n) bad.push(id + ' → ' + i + n);
    if (!h) none.push(items.get(id).name);
  }
  push('  每一件的內容都接得到、名稱相同', !bad.length, want.size + ' 件' + (bad.length ? '，' + bad.slice(0, 5).join('、') : ''));
  push('  一段都沒有的沒有變多', none.length <= 1, none.join('、'));

  // 貨幣與幻卡不能做，不給「加入製作清單」
  const c = []; for (const n of ['雙色寶石', '九宮幻卡：渡渡鳥']) { const q = await boot(A('../../tools/market/?item=' + byName(n))); q.click(q.$('main a')); await q.settled(); if (q.title() !== n || q.$('[data-pk-add]') || !/不能在市場買賣/.test(q.$('.pk').textContent)) c.push(n); }
  push('  貨幣與幻卡：不能買賣、沒有製作清單鈕', !c.length, c.join('、'));
}
{
  // ⑦ 無人島頁的 ?i=：每一種道具都落在講得出它的分頁（真的把那一頁跑起來）
  const page = async (search) => {
    const errs = [], vc = new VirtualConsole(); vc.on('jsdomError', (e) => { if (!/navigation/i.test(e.message)) errs.push(e.message); });
    const dom = new JSDOM(read('tools/island/index.html').replace(/<script src=[^>]*><\/script>/g, ''), { runScripts: 'outside-only', url: SITE + 'tools/island/' + search, virtualConsole: vc }), w = dom.window;
    w.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} }); w.scrollTo = () => {}; w.HTMLElement.prototype.scrollIntoView = () => {};
    w.fetch = async (u) => ({ ok: true, status: 200, json: async () => rj(String(u).replace(/^.*\/data\//, 'data/')) });
    w.ETAlarm = { create: () => new Proxy({}, { get: () => () => false }) };
    const own = globalThis.fetch; globalThis.fetch = w.fetch;
    const W = await import('../assets/js/eorzea-weather.js'), C = await import('../assets/js/window-calc.js');
    w.__M = { ...W, ...C, initMapModal() {}, openMapModal() {} };
    const src = w.document.querySelector('script[type="module"]').textContent.replace(/^import\s*\{([^}]*)\}\s*from[^;]*;/gm, 'const {$1} = window.__M;');
    await w.eval('(async () => {' + src + '\n})()'); globalThis.fetch = own;
    return { w, errs, $: (q) => w.document.querySelector(q), tab: w.document.querySelector('.isl-tab.active').dataset.tab, close: () => dom.window.close() };
  };
  const bad = [];
  for (const [n, tab, ok] of [
    ['無人島蘋果', 'gather', (p) => p.$('#matDetail .mat-title').textContent === '無人島蘋果'],
    ['開拓工坊烤扇貝', 'cw', (p) => [...p.w.document.querySelectorAll('.cw-name')].map((x) => x.textContent).join() === '開拓工坊烤扇貝'],
    ['開拓用石斧', 'gather', (p) => p.$('#mapTool').value === String(byName('開拓用石斧'))],
    ['捕獸網', 'gather', (p) => p.$('#matDetail .mat-title').textContent === '捕獸網'],
    ['魔法人偶用耕種設備', 'rk', (p) => /魔法人偶用耕種設備/.test(p.$('#rkList').textContent)]
  ]) {
    const p = await page('?i=' + byName(n)); if (p.tab !== tab || !ok(p) || p.errs.length || /[?&]i=/.test(p.w.location.search)) bad.push(n + '（' + p.tab + '）' + p.errs.slice(0, 1)); p.close();
  }
  push('⑦ 無人島頁的 ?i=：素材、工坊生產品、工具、人偶設備都落在對的分頁', !bad.length, bad.join('、'));
}

let fail = 0;
for (const [n, ok, d] of results) { console.log(`${ok ? '✓' : '✗'} ${n}  ${d ?? ''}`); if (!ok) fail++; }
console.log(fail ? `\n${fail} 項失敗（共 ${results.length}）` : `\n全部通過（${results.length} 項）`);
process.exit(fail ? 1 : 0);
