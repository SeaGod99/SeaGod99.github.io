// validate-outfit-card.mjs — 穿搭卡產生器回歸（jsdom，畫布用假的，記下畫了哪些字）。改完 tools/outfit-card/、assets/js/canvas-kit.js、
// tools/look-alikes/look-data.js、幻化圖鑑的 syncCardBtn()，或重建 look-alikes／dyes／facewear／ornaments 之後必跑。
//
// 最重要的是 ②：圖上寫的裝備和染色＝選的那些；③：截圖不上傳、不存起來。
//
//   node scripts/validate-outfit-card.mjs

import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

let JSDOM;
try { ({ JSDOM } = await import('./lib/jsdom.mjs')); } catch { console.error('需要 jsdom：npm i jsdom --no-save'); process.exit(2); }
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8'), J = (f) => JSON.parse(read('data/' + f));
const results = [], push = (n, ok, d = '') => results.push([n, !!ok, d]);
const tick = (n = 0) => new Promise((r) => setTimeout(r, n));
const cacheJ = {}, JJ = (f) => cacheJ[f] || (cacheJ[f] = J(f));
const LS = 'ffxiv_outfit_card', HTML = read('tools/outfit-card/index.html').replace(/<script[^>]*src="[^"]*"[^>]*><\/script>/g, '');

async function open({ ls = {}, qs = '', fail, icons = true } = {}) {
  const dom = new JSDOM(HTML, { runScripts: 'outside-only', url: 'https://x.test/tools/outfit-card/' + qs, pretendToBeVisual: true }), w = dom.window;
  for (const [k, v] of Object.entries(ls)) w.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  const msgs = [], copied = [], asked = [], saved = []; w.Toast = { show: (m) => msgs.push(m), confirm: async (m) => { msgs.push(m); return true; } }; w.SGT_copy = async (t) => { copied.push(t); return w.copyOk !== false; };
  w.fetch = async (u, o) => { asked.push([u, o]); const f = String(u).replace(/^.*\/data\//, ''); return f === fail ? { ok: false, status: 404 } : { ok: true, json: async () => JJ(f) }; };
  // 假的畫布：每次整張重畫（fillRect 從 0,0 蓋滿）就清掉重記
  const text = [], imgs = []; w.__draw = { text, imgs, n: 0 };
  const g = new Proxy({ font: '16px x', measureText: (t) => ({ width: String(t).length * (+/(\d+)px/.exec(g.font)[1]) }), fillText: (t, x, y) => text.push([String(t), x, y]), drawImage: (...a) => imgs.push(a), fillRect: (x, y, W, H) => { if (!x && !y && W >= 1080 && H >= 900) { text.length = 0; imgs.length = 0; w.__draw.n++; } }, createLinearGradient: () => ({ addColorStop() {} }), getImageData: () => ({ data: new Uint8ClampedArray(32 * 32 * 4).map((v, i) => [200, 40, 60, 255][i % 4]) }) }, { get: (o, k) => k in o ? o[k] : () => {}, set: (o, k, v) => { o[k] = v; return true; } });
  w.HTMLCanvasElement.prototype.getContext = () => g; w.HTMLCanvasElement.prototype.toBlob = function (cb) { saved.push(this); cb(new w.Blob(['x'], { type: 'image/png' })); };
  w.HTMLAnchorElement.prototype.click = function () { saved.push(this.download); }; w.URL.createObjectURL = () => 'blob:x'; w.URL.revokeObjectURL = () => {};
  Object.defineProperty(w.HTMLImageElement.prototype, 'src', { configurable: true, get() { return this._s; }, set(v) { this._s = v; asked.push([v]); if (this.width === 0) { Object.defineProperty(this, 'width', { value: 900 }); Object.defineProperty(this, 'height', { value: 1600 }); } setTimeout(() => (icons || !/xivapi/.test(v) ? this.onload : this.onerror)?.call(this)); } });
  for (const f of ['assets/js/canvas-kit.js', 'assets/js/patch-gate.js', 'tools/look-alikes/look-data.js', 'tools/outfit-card/outfit-card.js']) w.eval(read(f));
  await tick(40);
  const $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)];
  const p = { w, $, $$, msgs, copied, asked, saved, text, imgs, st: () => JSON.parse(w.localStorage.getItem(LS) || 'null'), raw: () => w.localStorage.getItem(LS), words: () => text.map((t) => t[0]), draw: async () => { const n = w.__draw.n; for (let i = 0; i < 100 && w.__draw.n === n; i++) await tick(20); },
    ready: async () => { for (let i = 0; i < 100 && !text.some((t) => t[0] === '里克斯長衣' || imgs.length > 4); i++) await tick(20); await tick(40); },
    find: (q) => { $('#q').value = q; $('#q').dispatchEvent(new w.Event('input')); return $$('.hit').map((b) => b.querySelector('span').firstChild.textContent); }, pick: (q) => { p.find(q); $$('.hit').find((b) => b.querySelector('span').firstChild.textContent === q).click(); },
    set: (s, v, ev = 'input') => { $(s).value = v; $(s).dispatchEvent(new w.Event(ev, { bubbles: true })); },
    photo: async () => { const f = new w.File(['x'], 'a.png', { type: 'image/png' }); Object.defineProperty($('#file'), 'files', { configurable: true, value: [f] }); $('#file').dispatchEvent(new w.Event('change')); for (let i = 0; i < 100 && !imgs.some((a) => a[0].width === 900 && a[3] > 32); i++) await tick(20); } };
  return p;
}
const DY = JJ('dyes.json').data, SETS = { head: [47891, 5729, 5740], body: [47892, 5740, 5731], hands: [47893, 5729, 0], legs: [47894, 5736, 5729], feet: [47895, 5730, 0] };
const card = (o = {}) => ({ [LS]: { v: 1, items: SETS, title: '夏夜散步', by: '水神', lay: 'top', tone: 'dark', ...o } });

/* ① 選裝備 */
{
  const p = await open();
  push('① 第一次來：沒有截圖不能存圖、沒有存檔', p.$('#png').disabled && p.$('#link').disabled && p.st() === null && p.words().includes('點這裡放一張截圖'));
  const l = p.find('夏令'); push('  打名稱就找得到，各部位都有', l.length >= 5 && l.every((x) => x.includes('夏令')) && l.includes('夏令禮服'), l.join('、'));
  p.pick('夏令禮服'); push('  選了就放進部位、存起來', /夏令禮服/.test(p.$('#its').textContent) && p.st().items.body && p.$('#q').value === '');
  const n = p.$$('[data-dye]').length; p.set('[data-dye="body.1"]', '5740', 'change'); push('  能染幾色就有幾個選單；染色存得住', n === 2 && p.st().items.body[1] === 5740);
  p.$('[data-want="legs"]').click(); const legs = p.find('夏令'); push('  先選部位就只找那個部位', legs.length > 0 && p.$$('.hit').every((b) => b.dataset.slot === 'legs'), legs.join('、'));
  p.$$('.hit')[0].click(); p.$('[data-del="legs"]').click(); push('  拿得掉', !p.st().items.legs && p.$('[data-want="legs"]'));
  const ring = JJ('look-alikes.json'), rn = p.find('戒指').length ? '戒指' : '指環'; p.$('[data-want="ring"]').click(); p.find(rn); const [a, b] = p.$$('.hit'); a.click(); p.find(rn); p.$$('.hit').find((x) => x.dataset.slot === 'ring').click();
  push('  戒指可以戴兩個', p.st().items.ring && p.st().items.ring2 && ring && b);
  const orn = JJ('ornaments.json').data[0].name, fw = JJ('facewear.json').data[0].name; p.pick(orn); p.$('[data-want="glasses"]').click(); p.pick(fw); push('  時尚配飾和臉部配件也能放（橢圓眼鏡有同名的頭部防具，先選部位就不會選錯；它的 id 是 0）', p.st().items.fashion && p.st().items.glasses && p.$$('.it').some((x) => /臉部配件/.test(x.textContent) && x.textContent.includes(fw)));
}

/* ② 圖上的字 */
for (const lay of ['top', 'side', 'over']) {
  const p = await open({ ls: card({ lay }) }); await p.ready(); const w = p.words(), size = lay === 'side' ? [1600, 900] : [1080, 1350];
  const names = ['里克斯頭鏈', '里克斯長衣', '里克斯半指護手', '里克斯騎兵褲', '里克斯長靴'], dy = (i) => DY.find((d) => d.id === i).short;
  push(`② ${{ top: '上圖下文', side: '左圖右文', over: '疊在圖上' }[lay]}：標題、署名、五件裝備、八個染色都寫上去`, ['夏夜散步', '水神', ...names].every((n) => w.includes(n)) && [5729, 5740, 5731, 5736, 5730].every((i) => w.includes(dy(i))) && w.filter((x) => DY.some((d) => d.short === x)).length === 8, w.join('／'));
  push('  都在圖裡面、沒有疊在同一行', p.$('#cv').width === size[0] && p.$('#cv').height === size[1] && p.text.every((t) => t[1] >= 0 && t[1] <= size[0] && t[2] > 0 && t[2] < size[1]) && new Set(p.text.map((t) => t[1] + '|' + t[2])).size === p.text.length);
  push('  寫了版權和站名', w.some((x) => /SQUARE ENIX/.test(x)) && w.includes('水神的工具箱'));
}
{
  const all = { ...SETS, main: [0], off: [0], ears: [0], neck: [0], wrists: [0], ring: [0], ring2: [0], glasses: [JJ('facewear.json').data[0].id], fashion: [JJ('ornaments.json').data[0].id] }, w = {}; new Function('window', read('tools/look-alikes/look-data.js'))(w); const by = Object.values(w.LookData.unpack(JJ('look-alikes.json')).byId);
  const one = (re) => by.filter((x) => re.test(x.shape.cat)).sort((a, b) => b.name.length - a.name.length)[0].id; Object.assign(all, { main: [one(/主工具|大劍|弓/), 0, 0], ears: [one(/耳飾/), 0, 0], neck: [one(/項鍊/), 0, 0], wrists: [one(/手鐲/), 0, 0], ring: [one(/戒指/), 0, 0], ring2: [one(/戒指/), 0, 0], off: [one(/^盾$/), 0, 0] });
  for (const lay of ['top', 'side', 'over']) { const p = await open({ ls: card({ items: all, lay }) }); await p.ready(); const H = p.$('#cv').height, foot = p.text.find((t) => /SQUARE/.test(t[0]))[2], ys = p.text.filter((t) => !/SQUARE|水神的工具箱/.test(t[0])).map((t) => t[2]); push(`  14 個部位都選滿、名稱最長的那些，${lay} 也放得下`, p.$$('.it').length === 14 && Math.max(...ys) < foot - 12 && Math.min(...ys) > 30, `${p.$$('.it').length} 件，最下面 ${Math.max(...ys)}／頁尾 ${foot}／高 ${H}`); }
}

/* ③ 截圖 */
{
  const p = await open({ ls: card() }), before = p.raw(), n = p.asked.length; await p.photo();
  push('③ 放了截圖就能存圖', !p.$('#png').disabled && !p.$('#zoomBox').hidden && p.imgs.some((a) => a[0].width === 900));
  push('  截圖沒有存起來，也沒有送出去', p.raw() === before && p.asked.slice(n).every(([u, o]) => (/^blob:/.test(u) || /^https:\/\/v2\.xivapi\.com\/api\/asset/.test(u)) && !o));
  const pos = () => p.imgs.find((a) => a[0].width === 900 && a.length === 5 && a[3] > 32).slice(1), a = pos(), fh = p.text.find((t) => t[0] === '夏夜散步')[2] - 68;
  push('  直式截圖先對到偏上的地方，填滿不留白', a[0] <= 0 && a[1] <= 0 && a[0] + a[2] >= 1080 && a[1] + a[3] >= fh - 2 && -a[1] / a[3] < 0.2, a.map(Math.round).join());
  p.$('#cv').dispatchEvent(new p.w.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })); await p.draw(); const b = pos(); push('  方向鍵移得動', b[1] > a[1]);
  for (let i = 0; i < 80; i++) p.$('#cv').dispatchEvent(new p.w.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })); await p.draw(); push('  移到底也不會露出空白', Math.abs(pos()[1]) < 1e-6);
  p.set('#zoom', '2'); await p.draw(); push('  放大', Math.round(pos()[2]) === Math.round(a[2] * 2));
  p.$('#png').click(); await tick(60); push('  存成圖片：檔名帶標題', p.saved.includes('穿搭-夏夜散步.png') && p.msgs.some((m) => m === '圖片存好了'), p.msgs.join('；'));
  const q = await open({ ls: card(), icons: false }); await q.photo(); q.$('#png').click(); await tick(80); push('  圖示拿不到也存得出來，講出來', q.saved.length > 1 && q.msgs.some((m) => /有 5 個圖示沒載到/.test(m)), q.msgs.join('；'));
  push('  圖示走有 CORS 的那台（xivapi.com/i 畫進去就存不出來）', !/xivapi\.com\/i/.test(read('assets/js/canvas-kit.js').replace(/\/\*[\s\S]*?\*\//g, '')) && /crossOrigin = 'anonymous'/.test(read('assets/js/canvas-kit.js')));
}

/* ④ 連結與存檔 */
{
  const p = await open({ ls: card() }); p.$('#link').click(); p.$('#txt').click(); await tick(); const hash = p.copied[0].slice(p.copied[0].indexOf('#'));
  push('④ 複製文字：部位、裝備、染色', p.copied[1].split('\n').length === 6 && p.copied[1].includes('頭部：里克斯頭鏈（素雪白／果酒紅）'), p.copied[1]);
  const mine = card({ items: { head: SETS.head }, title: '我的', by: '阿水' }), q = await open({ ls: mine, qs: hash });
  push('  打開別人的連結：裝備、染色、標題都在，還沒動到自己的', !q.$('#guest').hidden && q.$$('.it').length === 5 && q.$('[data-dye="legs.1"]').value === '5736' && q.$('#title').value === '夏夜散步' && q.raw() === JSON.stringify(mine[LS]));
  q.set('[data-dye="legs.1"]', '0', 'change'); push('  這時候改也不會存', q.raw() === JSON.stringify(mine[LS])); q.$('#keep').click(); await tick(5); push('  存成我的才換掉；署名留自己的', Object.keys(q.st().items).length === 5 && q.st().by === '阿水');
  const r = await open({ qs: '#o=zzz' }); push('  壞掉的連結講得出來', r.msgs.some((m) => /讀不出來/.test(m)) && r.$('#guest').hidden);
  const c = await open({ ls: { [LS]: '{"items":' } }); c.pick('夏令禮服'); push('⑤ 存檔壞掉：不覆蓋、講出來，照樣能做', c.raw() === '{"items":' && c.msgs.some((m) => /讀不出來/.test(m)) && c.$$('.it').length === 1);
  const d = await open({ ls: card({ items: { head: [47892, 1, 1], body: [47892, 123456, 5731], xx: [1], ears: 'x' } }) }); push('  部位不對、不存在的染劑都略過', d.$$('.it').length === 1 && d.$('[data-dye="body.1"]').value === '0' && d.$('[data-dye="body.2"]').value === '5731');
  const t = await open({ ls: card({ title: '<img src=x onerror=1>' }) }); push('  標題跳脫過', !t.$('.main img[src="x"]') && t.$('#title').value.startsWith('<img'));
  const f = await open({ fail: 'dyes.json' }); push('  資料載不到要講', /載入失敗/.test(f.$('#hits').textContent) && !f.$('#hits').hidden);
}

/* ⑥ 從幻化圖鑑帶過來 */
{
  const g = read('tools/glamour/index.html'), src = /function syncCardBtn\(e\) \{[\s\S]*?\n\}/.exec(g)[0], cx = createContext({}); runInContext(read('tools/glamour/curated_outfits.js') + ';this.C = _CURATED_RAW;', cx);
  const a = { style: {} }, sync = new Function('document', src + ';return syncCardBtn')({ getElementById: () => a }), short = new Set(DY.map((d) => d.short));
  const good = cx.C.find((o) => o.pieces.length >= 4 && o.pieces.every((p) => p.zh && p.iid && JJ('items.json').data.some((x) => x.id === p.iid) && [p.dye1, p.dye2].every((d) => !d || d === '—' || short.has(d))));
  sync(good); const p = await open({ qs: a.href.slice(a.href.indexOf('#')) }), names = p.$$('.it .nm').map((x) => x.lastChild.textContent);
  push(`⑥ 幻化圖鑑的「${good.name}」帶過來：${good.pieces.length} 件都在、名稱相同`, !p.$('#guest').hidden && good.pieces.every((x) => names.includes(x.zh)) && p.$('#title').value === good.name, names.join('、'));
  const want = good.pieces.flatMap((x) => [x.dye1, x.dye2]).filter((d) => d && d !== '—').sort().join(), got = p.$$('[data-dye]').map((s) => s.selectedOptions[0].textContent).filter((x) => x !== '沒染').sort().join(); push('  染色也一樣', want === got && want.length > 0, want + ' ≠ ' + got);
  sync({ type: 'set', pieces: [{ id: 1, ja: 'x' }] }); push('  沒有台服名的整套不長這顆鈕', a.style.display === 'none');
  const q = await open({ qs: '#g=99999999_47892.不存在的顏色' }); push('  對不到的講出來', q.$$('.it').length === 1 && q.msgs.some((m) => /有 2 個裝備或染色對不到/.test(m)), q.msgs.join('；'));
}
/* 圖鑑的染色名不是官方名時，帶過來會變成「沒染」 */
{
  const G = 'tools/glamour/', val = (f, v) => { const cx = createContext({}); runInContext(read(G + f) + ';this.V = ' + v + ';', cx); return cx.V; };
  const ok = new Set(DY.map((d) => d.short)), bad = new Set(), chk = (id, d) => { if (d && d !== '—' && !ok.has(d)) bad.add(id + ' ' + d); };
  for (const o of val('curated_outfits.js', '_CURATED_RAW')) for (const p of o.pieces) { chk(o.id, p.dye1); chk(o.id, p.dye2); }
  for (const f of ['mirapri_piece_dyes', 'mirapri_dyes']) for (const [id, v] of Object.entries(JSON.parse(read(G + 'data/' + f + '.json')))) for (const d of Object.values(v).flat()) chk(id, d);
  push('  圖鑑的精選與社群配裝，染色名全是台服官方名', !bad.size, [...bad].slice(0, 8).join('、'));
  const C = val('dye_colors.js', '_DYE_COLORS'); push('  圖鑑的色點＝dyes.json 的官方色，一色不少', Object.keys(C).length === DY.length && DY.every((d) => C[d.short] === d.color) && read(G + 'index.html').includes('src="dye_colors.js"'));
}
push('⑦ 登記：nav、首頁', /tools\/outfit-card\//.test(read('assets/js/nav.js')) && /href="tools\/outfit-card\/"/.test(read('index.html')));

let bad = 0;
for (const [n, ok, d] of results) { if (!ok) bad++; console.log((ok ? '✓ ' : '✗ ') + n + (d && !ok ? '　' + d : '')); }
console.log(bad ? `\n${bad} 項失敗（共 ${results.length} 項）` : `\n全部通過（${results.length} 項）`);
process.exit(bad ? 1 : 0);
