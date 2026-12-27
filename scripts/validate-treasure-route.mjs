// validate-treasure-route.mjs — 挖寶排路線回歸（jsdom）。改完 tools/treasure-route/（算法在 route.js），
// 或重建 treasure-maps.json、places.json、maps.json、treasure-fragments.json 之後必跑。
//
// 最重要的是 ①：路線的長度等於把所有順序都走一遍的最短；②：每一種寶圖的每一張地圖都找得到從哪裡傳送。
//
//   node scripts/validate-treasure-route.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

let JSDOM;
try { ({ JSDOM } = await import('./lib/jsdom.mjs')); } catch { console.error('需要 jsdom：npm i jsdom --no-save'); process.exit(2); }
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8'), J = (f) => JSON.parse(read('data/' + f));
const results = [], push = (n, ok, d = '') => results.push([n, !!ok, d]);
const tick = (n = 0) => new Promise((r) => setTimeout(r, n));
const T = J('treasure-maps.json').data, P = J('places.json'), MAPS = new Map(J('maps.json').data.map((m) => [m.id, m])), LS = 'ffxiv_treasure_route';
const box = {}; new Function('window', read('tools/treasure-route/route.js'))(box); const R = box.TreasureRoute;

/* ① 算法 */
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pt = () => [+(1 + rnd() * 40).toFixed(1), +(1 + rnd() * 40).toFixed(1)];
const walk = (pts, st, order) => order.reduce((s, b, k) => { const tp = st.length ? Math.min(...st.map((x) => R.gap(x.at, pts[b]) + R.HOP + (x.extra || 0))) : 0; return s + (k ? Math.min(R.gap(pts[order[k - 1]], pts[b]), st.length ? tp : Infinity) : tp); }, 0);
const perms = (a) => a.length < 2 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((r) => [x, ...r]));
{
  let bad = 0, legs = 0;
  for (let t = 0; t < 120; t++) {
    const n = 1 + t % 6, pts = Array.from({ length: n }, pt), st = Array.from({ length: 1 + t % 4 }, (x, i) => ({ name: 'T' + i, at: pt(), extra: t % 7 ? 0 : 2 })), r = R.plan(pts, st);
    const best = Math.min(...perms(pts.map((x, i) => i)).map((o) => walk(pts, st, o)));
    if (Math.abs(r.cost - best) > 1e-6 || Math.abs(walk(pts, st, r.order) - r.cost) > 1e-6 || new Set(r.order).size !== n) bad++;
    // 每一段寫的走法加起來＝總長
    const sum = r.legs.reduce((s, l) => s + l.fly + (l.from < 0 ? 0 : R.HOP + (st[l.from].extra || 0)), 0); if (Math.abs(sum - r.cost) > 1e-6 || r.legs[0].from < 0) legs++;
  }
  push('① 120 組隨機地點：長度＝把所有順序走一遍的最短', bad === 0, bad + ' 組不是最短');
  push('  每一段的走法加起來＝總長；第一站一定從傳送點出發', legs === 0, legs + ' 組不對');
  const many = Array.from({ length: 30 }, pt), s = [{ name: 'A', at: [20, 20] }], t0 = performance.now(), a = R.plan(many, s), ms = performance.now() - t0, given = walk(many, s, many.map((x, i) => i));
  push('  超過 13 個點也算得完、每個都去一次、比照順序走短很多', new Set(a.order).size === 30 && a.cost < given * 0.6 && ms < 1500, `${a.cost.toFixed(0)} 比 ${given.toFixed(0)}，${ms.toFixed(0)}ms`);
  const t1 = performance.now(); R.plan(Array.from({ length: R.EXACT }, pt), s); const full = performance.now() - t1; push(`  ${R.EXACT} 個點全部算過也不會卡住畫面`, full < 1000, full.toFixed(0) + 'ms');
  push('  沒有點、沒有傳送點都不會壞', R.plan([], s).order.length === 0 && R.plan([[1, 1], [2, 2]], []).order.length === 2);
}

/* ② 頁面 */
const HTML = read('tools/treasure-route/index.html').replace(/<script[^>]*src="[^"]*"[^>]*><\/script>/g, '');
async function open({ ls = {}, qs = '', fail } = {}) {
  const dom = new JSDOM(HTML, { runScripts: 'outside-only', url: 'https://x.test/tools/treasure-route/' + qs, pretendToBeVisual: true }), w = dom.window;
  for (const [k, v] of Object.entries(ls)) w.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  const msgs = [], copied = []; w.Toast = { show: (m) => msgs.push(m), confirm: async (m) => { msgs.push(m); return true; } }; w.SGT_copy = async (t) => { copied.push(t); return w.copyOk !== false; };
  w.matchMedia = () => ({ matches: true }); w.Element.prototype.scrollIntoView = () => {};
  w.fetch = async (u) => { const f = String(u).replace(/^.*\/data\//, ''); return f === fail ? { ok: false, status: 404 } : { ok: true, json: async () => J(f) }; };
  for (const f of ['tools/treasure-route/route.js', 'tools/treasure-route/treasure-route.js']) w.eval(read(f));
  await tick(5);
  const $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)];
  return { w, $, $$, msgs, copied, st: () => JSON.parse(w.localStorage.getItem(LS) || 'null'), set: (s, v, ev = 'change') => { $(s).value = v; $(s).dispatchEvent(new w.Event(ev, { bubbles: true })); } };
}
const G17 = T.find((g) => g.grade === 'G17'), save = (stops, g = G17.id) => ({ [LS]: { v: 1, g, stops } });
{
  // 每一種、每一張地圖各放一張：都要說得出從哪個傳送點去
  const all = []; let n = 0, bad = [], names = new Set();
  for (const g of T) for (const z of new Set(g.locations.map((l) => l.mapId))) all.push([g.id, g.locations.findIndex((l) => l.mapId === z)]);
  for (let i = 0; i < all.length; i += 40) {
    const p = await open({ ls: save(all.slice(i, i + 40)) }); p.$('#txt').click(); await tick();
    for (const l of p.copied[0].split('\n')) { n++; if (!/傳送到 |從上一站直接飛/.test(l) || /\[|undefined|NaN/.test(l)) bad.push(l); const m = /傳送到 (\S+?)(?:再走進來)?(?: |$)/.exec(l); if (m) names.add(m[1]); }
  }
  push(`② ${T.length} 種寶圖的 ${all.length} 張地圖都說得出怎麼去`, n > 100 && !bad.length, bad.slice(0, 3).join('；'));
  const tp = new Set(Object.values(P.maps).flat().filter((r) => r[1] === 1).map((r) => r[0])); push(`  寫的 ${names.size} 個都是真的傳送點，沒有深層迷宮那種入口`, [...names].every((x) => tp.has(x) && !x.includes('[')), [...names].filter((x) => !tp.has(x)).join());
  push('  地圖順序表收了所有用得到的地圖', T.every((g) => g.locations.every((l) => P.order.includes(l.mapId) && MAPS.get(l.mapId)?.image?.local)), [...new Set(T.flatMap((g) => g.locations.map((l) => l.mapId)).filter((z) => !P.order.includes(z)))].join());
}
{
  const p = await open({ qs: '?g=G17' });
  push('③ 網址帶 G17 就選好；第一次來沒有存檔', +p.$('#grade').value === G17.id && p.st() === null && /還沒有加/.test(p.$('#sum').textContent));
  const n = p.$$('#pick .f').length, z0 = +p.$('[data-zone][aria-pressed="true"]').dataset.zone; push('  這張地圖的挖寶點都列出來，釘子和圖片一樣多', n === G17.locations.filter((l) => l.mapId === z0).length && p.$$('#pick .pin').length === n);
  p.$('#pick .f').click(); p.$('#pick .f').click(); p.$$('#pick .pin')[1].click();
  push('  點圖片或釘子都能加；同一個地方兩張併成一站', p.st().stops.length === 3 && p.$$('#out .st li').length === 2 && /3 張圖，1 張地圖 2 個地方/.test(p.$('#sum').textContent), p.$('#sum').textContent);
  {
    // 兩根釘子疊在一起時認最近的；離釘子太遠就不算
    const q = await open({ qs: '?g=G17' }), pins = q.$$('#pick .pin'); pins.forEach((x, i) => { x.getBoundingClientRect = () => ({ left: 100 + i * 12, top: 100, width: 26, height: 26 }); });
    const tap = (el, x, y) => el.dispatchEvent(new q.w.MouseEvent('click', { bubbles: true, clientX: x, clientY: y }));
    tap(q.$('#pick .map'), 400, 400); const none = q.st(); tap(pins[1], 114, 113); push('  釘子疊在一起時認離手指最近的，點遠了不算', none === null && q.st().stops.length === 1 && q.st().stops[0][1] === +pins[0].dataset.add, JSON.stringify(q.st()));
  }
  p.$('#out [data-who]').value = '阿水'; p.$('#out [data-who]').dispatchEvent(new p.w.Event('input', { bubbles: true })); push('  寫上誰的圖', p.st().stops.some((s) => s[2] === '阿水'));
  const order = p.$$('#out .xy').map((x) => x.textContent).join('|'); p.$('#out [data-done]').click(); push('  挖完了：打勾、順序不動', p.$$('#out li.done').length === 1 && p.$$('#out .xy').map((x) => x.textContent).join('|') === order && /還剩/.test(p.$('#sum').textContent));
  p.$('#clear').click(); push('  全部清掉、復原', p.$$('#out li').length === 0); p.$('#undo').click(); push('  復原拿得回來', p.st().stops.length === 3);
  // 加入的先後不影響排出來的路
  const s = G17.locations.map((l, i) => [G17.id, i, '', 0]).filter((x, i) => i % 5 === 0), a = await open({ ls: save(s) }), b = await open({ ls: save([...s].reverse()) }); a.$('#txt').click(); b.$('#txt').click(); await tick();
  push('  先加後加都排出同一條路', a.copied[0] === b.copied[0] && a.copied[0].split('\n').length === s.length);
  a.$('#mac').click(); await tick(); const m = a.copied[1].split('\n'); push('  隊伍頻道巨集：每行 /p 開頭、最多 15 行、每行不超過 180 個字', m.every((x) => x.startsWith('/p ') && x.length <= 180) && m.length === Math.min(15, s.length));
}

/* ④ 貼聊天 */
{
  const L = G17.locations.map((l, i) => ({ ...l, i })), a = L[0], far = L.findLast((l) => l.mapId !== a.mapId), nm = (l) => MAPS.get(l.mapId).name, p = await open({ qs: '?g=G17' });
  p.$('#paste').value = [`[21:03](阿水) \uE0BB${nm(a)} ( ${(a.x + 0.3).toFixed(1)}  , ${(a.y - 0.2).toFixed(1)} )`, `小明：${nm(far)}（${far.x}，${far.y}）`, `${nm(a)} X: ${a.x} Y: ${a.y}`, '等我一下', ''].join('\n'); p.$('#addPaste').click();
  const st = p.st().stops; push('④ 三種寫法都看得懂，取最近的挖寶點', st.length === 3 && st[0][1] === a.i && st[1][1] === far.i && st[2][1] === a.i, JSON.stringify(st));
  push('  名字帶進來', st[0][2] === '阿水' && st[1][2] === '小明' && st[2][2] === '', st.map((x) => x[2]).join('/')); push('  看不懂的那行講出來', /看不出位置：等我一下/.test(p.$('#pmsg').textContent) && /加了 3 張/.test(p.$('#pmsg').textContent));
  const c = [...Array(41)].flatMap((x, i) => [...Array(41)].map((y, j) => [i + 1, j + 1])).find((q) => L.filter((l) => l.mapId === a.mapId).every((l) => R.gap([l.x, l.y], q) > 4));
  p.$('#paste').value = `${nm(a)} (${c.join(', ')})`; p.$('#addPaste').click(); push('  附近沒有挖寶點就不收', p.st().stops.length === 3 && /附近沒有/.test(p.$('#pmsg').textContent));
  const names = Object.fromEntries([...MAPS].map(([i, m]) => [i, m.name])), fold = (x) => x.toLowerCase(); let bad = [];
  for (const g of T) for (const l of g.locations) { const r = R.parse(`(隊友) ${MAPS.get(l.mapId).name} ( ${l.x} , ${l.y} )`, names, fold); if (!r || MAPS.get(r.map).name !== MAPS.get(l.mapId).name || r.at[0] !== l.x || r.at[1] !== l.y || r.name !== '隊友') bad.push(MAPS.get(l.mapId).name); }
  push('  每一個挖寶點寫成聊天格式都讀得回來', !bad.length, [...new Set(bad)].join('、'));
}

/* ⑤ 分享與存檔 */
{
  const p = await open({ ls: save([[G17.id, 0, '阿_水~1', 0], [G17.id, 9, '<b>x', 1]]) }); p.$('#link').click(); await tick(); const hash = p.copied[0].slice(p.copied[0].indexOf('#')), mine = save([[G17.id, 3, '我', 0]]);
  const q = await open({ ls: mine, qs: '?g=G17' + hash });
  push('⑤ 打開別人的路線：看得到、還沒動到自己的', !q.$('#guest').hidden && q.$$('#out .st li').length === 2 && JSON.stringify(q.st()) === JSON.stringify(mine[LS]) && !q.$('#out b x, #out .own b'));
  q.$('#pick .f').click(); q.$('#jump').click(); push('  這時候改也不會存；按「看路線」不會把連結洗掉', JSON.stringify(q.st()) === JSON.stringify(mine[LS]) && q.w.location.hash === hash);
  q.$('#back').click(); push('  回到我自己的', q.$('#guest').hidden && q.$$('#out .st li').length === 1); const r = await open({ ls: mine, qs: hash }); r.$('#keep').click(); await tick(5); push('  存成我的才換掉', r.st().stops.length === 2 && r.st().stops.some((s) => s[2] === '阿 水 1'), JSON.stringify(r.st()?.stops));
  const x = await open({ qs: '#r=1.2_3' }); push('  壞掉的連結講得出來', x.msgs.some((m) => /讀不出來/.test(m)) && x.$('#guest').hidden);
  const c = await open({ ls: { [LS]: '{"stops":[' } }); c.$('#pick .f').click(); push('⑥ 存檔壞掉：不覆蓋、講出來，照樣能排', c.w.localStorage.getItem(LS) === '{"stops":[' && c.msgs.some((m) => /讀不出來/.test(m)) && c.$$('#out li').length === 1);
  const d = await open({ ls: save([[1, 1], [G17.id, 999], [G17.id, 2], 'x', ...Array.from({ length: 60 }, (y, i) => [G17.id, i % 30])]) }); push('  不存在的略過，最多 40 張', /^40 張圖/.test(d.$('#sum').textContent), d.$('#sum').textContent);
  d.$('#pick .f').click(); push('  超過 40 張要講', d.msgs.some((m) => /最多 40/.test(m)));
  const f = await open({ fail: 'places.json' }); push('  資料載不到要講', /載入失敗/.test(f.$('#pick').textContent));
}
push('⑦ 登記：nav、首頁；藏寶圖頁連得過來', /tools\/treasure-route\//.test(read('assets/js/nav.js')) && /href="tools\/treasure-route\/"/.test(read('index.html')) && /\.\.\/treasure-route\/\?g=/.test(read('tools/treasure-maps/index.html')));

let bad = 0;
for (const [n, ok, d] of results) { if (!ok) bad++; console.log((ok ? '✓ ' : '✗ ') + n + (d && !ok ? '　' + d : '')); }
console.log(bad ? `\n${bad} 項失敗（共 ${results.length} 項）` : `\n全部通過（${results.length} 項）`);
process.exit(bad ? 1 : 0);
