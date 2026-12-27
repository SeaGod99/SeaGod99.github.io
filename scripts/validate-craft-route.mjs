// 市場頁「自採路線」回歸 — 改完 tools/market/route.js、market.js 的製作清單段、build-market-sources.mjs，
// 或重建 gathering／fishing-spots／vendor-prices／market-sources／recipes 後必跑。
//
// 錯了也不會報錯的地方：
//   ① 數量：拆到底時少乘一次批次、或「已有」扣了兩次——畫面照樣是一份漂亮的清單
//   ② 掉材料：某種材料沒有任何一站收，也沒列在「其他管道」
//   ③ 勾一項就整份換位置（排序或選圖吃到「還缺幾個」）
//   ④ 追蹤清單的鍵寫成字串，限時採集頁認不得
//
// 需要 jsdom：npm i jsdom --no-save
// 執行（repo 根目錄）：node scripts/validate-craft-route.mjs

import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isTw } from './lib/tw-text.mjs';

let JSDOM, VirtualConsole;
try { ({ JSDOM, VirtualConsole } = await import('./lib/jsdom.mjs')); }
catch { console.error('需要 jsdom：npm i jsdom --no-save'); process.exit(2); }

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const db = (f) => JSON.parse(read(`data/${f}.json`));
const R = await import('../tools/market/route.js');
const results = [];
const push = (n, ok, d) => results.push([n, ok, d]);

const recipes = new Map();
for (const r of db('recipes').data) { const c = recipes.get(r.itemId), s = (x) => (x.expert ? 1e6 : 0) + (x.rlvl || 0); if (!c || s(r) < s(c)) recipes.set(r.itemId, r); }
const maps = new Map(db('maps').data.map((m) => [m.id, m]));
const nodes = db('gathering').data, spots = db('fishing-spots').data, vendors = db('vendor-prices').data, sources = db('market-sources').data;
const items = new Map(db('items').data.map((i) => [i.id, i]));
const gate = {}; new Function('window', read('assets/js/patch-gate.js'))(gate);
const gp = db('_meta').gamePatch, released = (p) => gate.PatchGate.released(p, gp);
const crystal = (id) => items.get(id)?.category === '水晶';
const src = { nodes, spots, maps, released, vendor: (id) => vendors[id] || null, mobs: (id) => (sources[id] || []).filter((s) => s.mob) };
const cand = R.makeCandidates(src), candSelf = R.makeCandidates(src, { npcFirst: false });
const zoneKey = (r) => JSON.stringify(r.zones.map((z) => [z.mapId, z.stops.map((s) => [s.key, s.items.map((e) => e.id)])]));

// ══ 拆到底 ═══════════════════════════════════════════════
{
  const T = new Map([[100, { yield: 3, ingredients: [{ itemId: 200, qty: 2 }, { itemId: 1, qty: 5 }] }], [200, { yield: 1, ingredients: [{ itemId: 1, qty: 4 }, { itemId: 2, qty: 1 }] }]]);
  const q = (r, id) => { const e = [...r.base, ...r.mid].find((x) => x.id === id); return e ? e.qty + '/' + e.need : null; };
  const a = R.expandAll([{ itemId: 100, qty: 4 }], T, {});
  push('批次無條件進位：要 4 個、一次出 3 個 → 做 2 次', q(a, 200) === '4/4' && q(a, 1) === '26/26' && q(a, 2) === '4/4', JSON.stringify(a));
  const b = R.expandAll([{ itemId: 100, qty: 4 }], T, { 200: 3, 1: 10 });
  push('有現成的中間物：只拆還缺的那些；已有的只扣一次', q(b, 200) === '4/1' && q(b, 1) === '14/4' && q(b, 2) === '1/1', JSON.stringify(b));
  push('成品已經夠了 → 什麼都不用', R.expandAll([{ itemId: 100, qty: 4 }], T, { 100: 4 }).base.length === 0, '');
  push('清單裡直接放沒有配方的東西也算', q(R.expandAll([{ itemId: 2, qty: 7 }], T, {}), 2) === '7/7', '');
  push('跳過水晶', q(R.expandAll([{ itemId: 100, qty: 1 }], T, {}, (id) => id === 1), 1) === null, '');
  const loop = new Map([[1, { yield: 1, ingredients: [{ itemId: 2, qty: 1 }] }], [2, { yield: 1, ingredients: [{ itemId: 1, qty: 1 }] }]]);
  push('互相是對方材料的配方不會無限拆', R.expandAll([{ itemId: 1, qty: 1 }], loop, {}).base.length === 1, '');
}

// ══ 真的配方：不掉材料、選圖 ═══════════════════════════════
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const pool = [...recipes.keys()].filter((id) => items.get(id)?.name && released(items.get(id).patch));
const lists = Array.from({ length: 400 }, () => Array.from({ length: 1 + Math.floor(rnd() * 5) }, () => ({ itemId: pool[Math.floor(rnd() * pool.length)], qty: 1 + Math.floor(rnd() * 9) })));
{
  let lost = 0, dup = 0, over = 0, total = 0, timed = 0, moved = 0, npcSelf = 0, order = 0, best = 0;
  for (const L of lists) {
    const ex = R.expandAll(L, recipes, {}, crystal), r = R.buildRoute(ex.base, cand);
    const seen = [...r.zones.flatMap((z) => z.stops.flatMap((s) => s.items.map((e) => e.id))), ...r.rest.map((e) => e.id)];
    if (new Set(seen).size !== seen.length) dup++;
    if (seen.length !== ex.base.length) lost++;
    for (const z of r.zones) for (const s of z.stops) for (const e of s.items) if (s.timed && nodes.some((n) => !n.spawns.length && n.items.includes(e.id) && maps.get(n.coords.mapId)?.name && released(n.patch))) timed++;
    if (r.zones.some((z, i) => i && r.zones[i - 1].mapId >= z.mapId)) order++;
    // 已有的數量亂填（只填基礎材料）：地圖、站點、順序都不可以動
    const stock = {}; ex.base.forEach((e) => { if (rnd() < 0.6) stock[e.id] = Math.ceil(e.qty * rnd() * 1.4); });
    if (zoneKey(R.buildRoute(R.expandAll(L, recipes, stock, crystal).base, cand)) !== zoneKey(r)) moved++;
    const r2 = R.buildRoute(ex.base, candSelf);
    if (r2.zones.some((z) => z.stops.some((s) => s.kind === 'npc' && s.items.some((e) => nodes.some((n) => n.items.includes(e.id) && maps.get(n.coords.mapId)?.name && released(n.patch)))))) npcSelf++;
    // 地圖數對暴力解
    const sets = ex.base.map((b) => [...new Set(candSelf(b.id).map((c) => c.mapId))]).filter((s) => s.length);
    const min = (go, i) => { while (i < sets.length && sets[i].some((m) => go.has(m))) i++; if (i >= sets.length) return go.size; if (go.size >= lim) return Infinity; let b = Infinity; for (const m of sets[i]) { go.add(m); b = Math.min(b, min(go, i + 1)); go.delete(m); if (b < lim) lim = b; } return b; };
    sets.sort((a, b) => a.length - b.length);
    let lim = r2.zones.length + 1; const opt = min(new Set(), 0);
    total++; if (r2.zones.length > opt) over++; best += opt;
  }
  push('400 份隨機清單：每種材料剛好列一次', lost === 0 && dup === 0, `掉 ${lost}、重複 ${dup}`);
  push('  有隨時能採的點就不叫人等限時的', timed === 0, timed);
  push('  地圖照編號排', order === 0, '');
  push('  填「已有」之後地圖、站點、順序完全不動', moved === 0, moved);
  push('  關掉「NPC 有賣的就用買的」→ 採得到的都改成去採', npcSelf === 0, npcSelf);
  push('  地圖數等於暴力解的最少張數（容許 1% 多一張）', over <= total * 0.01, `${over}/${total} 份多了，平均 ${(best / total).toFixed(1)} 張`);
}

// ══ 怪物掉落的名字與座標 ═══════════════════════════════════
{
  const mon = new Map(); for (const m of db('monsters').data) { if (!mon.has(m.name)) mon.set(m.name, []); mon.get(m.name).push(m); }
  const bad = [], n = new Set();
  for (const [id, list] of Object.entries(sources)) for (const e of list) if (e.mob) {
    n.add(id);
    const hit = (mon.get(e.mob) || []).some((m) => (m.drops || []).some((d) => d.itemId === +id) && m.positions.some((p) => p.mapId === e.map && p.x === e.x && p.y === e.y && !p.fate && p.level > 0));
    if (!hit || !isTw(e.mob) || maps.get(e.map)?.type !== 'field' || !e.w.startsWith(maps.get(e.map).name)) bad.push(id + e.mob);
  }
  push('怪物掉落：每一筆都是真的會掉這件、平常就在那張野外圖上的怪', n.size > 140 && !bad.length, n.size + ' 種材料　' + bad.slice(0, 5).join('、'));
  push('  沒寫是哪隻的不會跟有寫的並列', Object.values(sources).every((l) => !l.some((e) => e.mob) || l.every((e) => e.t !== '怪物掉落' || e.mob)), '');
}

// ══ 追蹤清單 ═════════════════════════════════════════════
{
  const store = {}, win = { localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } } };
  store[R.TRACK_KEY] = '[5,9]';
  push('追蹤：存的是數字、只動一格；再按一次取消', R.toggleTrack(win, 12) === true && store[R.TRACK_KEY] === '[5,9,12]' && R.toggleTrack(win, 5) === false && store[R.TRACK_KEY] === '[9,12]', store[R.TRACK_KEY]);
  store[R.TRACK_KEY] = '{壞掉';
  push('  存檔壞掉：講出來、不覆蓋', R.toggleTrack(win, 1) === null && store[R.TRACK_KEY] === '{壞掉' && R.trackedSet(win).size === 0, '');
  const g = read('tools/gathering/index.html');
  push('  限時採集頁用同一個鍵、同一種型別，而且別頁改了會重讀', g.includes(`TRACK_KEY = '${R.TRACK_KEY}'`) && /trackedIds\.has\(n\.id\)/.test(g) && nodes.every((n) => typeof n.id === 'number') && /'storage'[^\n]*reloadTracked/.test(g) && /'pageshow'[^\n]*reloadTracked/.test(g), '');
}

// ══ 市場頁 ═══════════════════════════════════════════════
const HTML = read('tools/market/index.html'), JS = read('tools/market/market.js');
async function boot(ls, at = '#craft') {
  const errs = [], vc = new VirtualConsole(); vc.on('jsdomError', (e) => errs.push(e.message));
  const dom = new JSDOM(HTML, { runScripts: 'outside-only', url: 'https://seagod99.github.io/tools/market/' + at, virtualConsole: vc }), w = dom.window;
  for (const [k, v] of Object.entries(ls)) w.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  const fetched = [], uni = [], toasts = [], copied = [];
  w.fetch = async (u) => { const rel = String(u).replace(/^.*\/(data|assets)\//, '$1/'); fetched.push(rel); return existsSync(join(ROOT, rel)) ? { ok: true, status: 200, json: async () => JSON.parse(read(rel)) } : { ok: false, status: 404, json: async () => ({}) }; };
  w.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
  w.scrollTo = () => {};
  Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: async (s) => { copied.push(s); } } });
  w.Universalis = { WORLDS: {}, worldName: String, fmtGil: String, fmtAge: () => '', homeWorld: () => null, TAX_RATE: 0.05, clearCache() {}, minPrice: () => null, fillQuote: () => null,
    fetchListings: async (...a) => { uni.push(a); return { items: {} }; }, fetchHistory: async () => ({ items: {} }), fetchAggregated: async () => ({ items: {} }) };
  w.MarketRoute = R;
  w.eval(read('assets/js/patch-gate.js'));
  w.Toast = { show: (s, k) => toasts.push([s, k]), confirm: async () => true };
  w.eval(JS);
  const $$ = (s) => [...w.document.querySelectorAll('#craftBody ' + s)], $ = (s) => $$(s)[0];
  const until = async (f) => { for (let i = 0; i < 100 && !f(); i++) await new Promise((r) => setTimeout(r, 50)); };
  await until(() => $('.rt'));
  return { w, $, $$, errs, fetched, uni, toasts, copied, until, settle: () => new Promise((r) => setTimeout(r, 60)), click: (e) => e.dispatchEvent(new w.MouseEvent('click', { bubbles: true })), change: (e) => e.dispatchEvent(new w.Event('change', { bubbles: true })), got: () => JSON.parse(w.localStorage.getItem('ffxiv_market_got') || '{}') };
}
{
  // 挑一份同時有採集、限時、NPC、打怪、其他管道的清單
  const kinds = (L) => { const ex = R.expandAll(L, recipes, {}, crystal), r = R.buildRoute(ex.base, cand), s = new Set(r.zones.flatMap((z) => z.stops.map((x) => (x.timed ? 'timed' : x.kind)))); if (r.rest.length) s.add('rest'); if (ex.mid.length) s.add('mid'); return s; };
  const draft = []; const have = new Set();
  for (const want of ['timed', 'npc', 'mob', 'fish', 'rest', 'mid', 'gather']) if (!have.has(want)) { const id = pool.find((p) => kinds([{ itemId: p, qty: 2 }]).has(want)); draft.push({ itemId: id, qty: 2 }); kinds(draft).forEach((k) => have.add(k)); }
  const p = await boot({ ffxiv_market_draft: draft, ffxiv_market_craftview: 'route' });
  const ex = R.expandAll(draft, recipes, {}, crystal), r = R.buildRoute(ex.base, cand);
  push('開得起來：七種情況都有，列數＝材料數＋中間物數', have.size === 7 && p.$$('.rt-item').length === ex.base.length + ex.mid.length && !p.errs.length, p.$$('.rt-item').length + ' 列　' + p.errs.join());
  push('  不查市場價（Universalis 掛了也能用）', p.uni.length === 0, '');
  push('  地圖標題照順序、野外圖連到地圖待辦', p.$$('.rt-grid h3').map((h) => h.firstChild.textContent.trim()).join() === r.zones.map((z) => maps.get(z.mapId).name).join() && p.$$('.rt-grid h3 a').length === r.zones.filter((z) => maps.get(z.mapId).type === 'field').length, p.$$('.rt-grid h3').length + ' 張');
  push('  限時的有時段與倒數', /^ET \d\d:00/.test(p.$('.rt-time').textContent) && /(現在可以，剩|後（ET \d\d:\d\d）)/.test(p.$('.rt-live').textContent), p.$('.rt-time').textContent + '　' + p.$('.rt-live').textContent);
  push('  釣魚連到釣魚頁、NPC 有單價', /^\.\.\/fishing\/\?id=\d+$/.test(p.$('.rt-sub a')?.getAttribute('href') || '') && p.$$('.rt-sub').some((e) => /每個 [\d,]+ 金幣/.test(e.textContent)), '');
  push('  其他管道都講得出要去哪弄或明說查不到', p.$$('.rt > .rt-map .rt-sub').length === r.rest.length && p.$$('.rt > .rt-map .rt-sub').every((e) => e.textContent.length > 1), p.$('.rt > .rt-map .rt-sub')?.textContent);
  push('  畫面上沒有 undefined／NaN／null', !/undefined|NaN|null/.test(p.$('.rt').textContent), '');

  const order = () => p.$$('.rt-grid [data-gotall]').map((e) => e.dataset.gotall).join();
  const o0 = order(), first = p.$('.rt-grid [data-gotall]'), id = first.dataset.gotall, need = +first.dataset.need;
  p.click(first); await p.until(() => p.$(`[data-gotall="${id}"]`)?.getAttribute('aria-pressed') === 'true');
  push('按 ✓：補滿、變淡、不換位置，跟另外兩個檢視同一份存量', p.got()[id] === need && p.$(`[data-gotall="${id}"]`).closest('.rt-item').classList.contains('done') && order() === o0 && !/×0/.test(p.$('.rt-grid').textContent), id + ' ×' + need);
  p.click(p.$(`[data-gotall="${id}"]`)); await p.until(() => p.$(`[data-gotall="${id}"]`)?.getAttribute('aria-pressed') === 'false');
  push('  再按一次歸零', !p.got()[id], '');
  p.$('.rt-mid').open = true;
  const mid = p.$('.rt-mid [data-gotall]'), before = ex.base.length;
  p.click(mid); await p.settle(); await p.until(() => p.$('.rt-mid'));
  push('中間物標已有：它的材料從路線扣掉，摺疊區不會自己收起來', p.$('.rt-mid').open && p.$$('.rt-item:not(.done)').length < before + ex.mid.length, '');

  p.click(p.$('[data-rt="copy"]'));
  push('複製路線：有地圖、有座標、只列還缺的', /^【.+】\n　/.test(p.copied[0]) && /（X [\d.]+ Y [\d.]+）/.test(p.copied[0]) && !/×0/.test(p.copied[0]) && p.toasts.length === 1, p.copied[0].split('\n').slice(0, 2).join(' '));
  const tk = p.$('[data-rt="track"]'); p.click(tk);
  push('追蹤限時點：寫進限時採集頁的清單', p.w.localStorage.getItem(R.TRACK_KEY) === `[${tk.dataset.id}]` && tk.getAttribute('aria-pressed') === 'true' && p.toasts.length === 2, p.w.localStorage.getItem(R.TRACK_KEY));

  const npc0 = p.$$('.rt-name').filter((e) => /購買/.test(e.textContent)).length;
  const sw = p.$('#optNpc'); sw.checked = false; p.change(sw); await p.settle(); await p.until(() => p.$('#optNpc') && !p.$('#optNpc').checked);
  push('關掉 NPC：重排並記住', p.$$('.rt-name').filter((e) => /購買/.test(e.textContent)).length <= npc0 && JSON.parse(p.w.localStorage.getItem('ffxiv_market_opts')).routeNpc === false, npc0 + ' → ' + p.$$('.rt-name').filter((e) => /購買/.test(e.textContent)).length);
  p.click(p.$('[data-cview="simple"]')); await p.settle();
  push('切回簡易清單', p.w.localStorage.getItem('ffxiv_market_craftview') === 'simple' && !p.$('.rt'), '');
}
{
  // 製作模擬器的「看材料去哪採」：帶成品進來、直接開路線，但不改使用者平常用的檢視
  const link = read('tools/crafting-sim/crafting-sim.js').includes('../market/?view=route#craft=\' + r.itemId + \':1');
  for (const at of ['?view=route#craft=35383:2', '?view=route&craft=35383:2']) {
    const p = await boot({}, at);
    push('連結 ' + at + '：直接開路線、數量帶到、不改平常的檢視', link && JSON.stringify(JSON.parse(p.w.localStorage.getItem('ffxiv_market_draft'))) === '[{"itemId":35383,"qty":2}]' && p.$$('.rt-item').length > 0 && !p.w.localStorage.getItem('ffxiv_market_craftview'), p.$$('.rt-item').length + ' 列');
  }
}
{
  const e = R.routeHtml({ zones: [], rest: [] }, [], { tracked: new Set() });
  push('成品全都有了：不會壞', /已備齊 <b>0<\/b> \/ 0 種/.test(e) && !/NaN/.test(e), '');
  push('時間窗走共用的 window-calc，沒有自己再寫一份', /from '\.\.\/\.\.\/assets\/js\/window-calc\.js'/.test(read('tools/market/route.js')) && !/175/.test(read('tools/market/route.js')), '');
}

let fail = 0;
for (const [n, ok, d] of results) { console.log(`${ok ? '✓' : '✗'} ${n}  ${d ?? ''}`); if (!ok) fail++; }
console.log(fail ? `\n${fail} 項失敗（共 ${results.length}）` : `\n全部通過（${results.length} 項）`);
process.exit(fail ? 1 : 0);
