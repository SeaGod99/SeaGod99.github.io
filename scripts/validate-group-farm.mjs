// validate-group-farm.mjs — 揪團刷收藏回歸（jsdom）。改完 tools/group-farm/、build-group-farm.mjs、collection-owned.js，
// 或重建各收藏庫／duty-drops／dungeons 之後必跑。
//
// 最重要的是 ①：代碼是「第幾格有沒有」的位元串，cells 的順序一動，別人發出去的代碼會安靜地對到別的收藏品。
//
//   node scripts/validate-group-farm.mjs

import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

let JSDOM;
try { ({ JSDOM } = await import('./lib/jsdom.mjs')); } catch { console.error('需要 jsdom：npm i jsdom --no-save'); process.exit(2); }
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8'), J = (f) => JSON.parse(read('data/' + f));
const results = [], push = (n, ok, d = '') => results.push([n, !!ok, d]);
const tick = (n = 0) => new Promise((r) => setTimeout(r, n));
const D = J('group-farm.json'), C = await import('../tools/group-farm/code.js');

/* ① 順序不能動：上線時的 594 格 */
{
  const h = createHash('sha256').update(D.cells.slice(0, 594).map((c) => c[0] + '|' + c[1]).join('\n')).digest('hex').slice(0, 16);
  push('① 前 594 格的順序和上線時一樣（動了就會解錯所有發出去的代碼）', h === 'cfa5e12f4ac4b1e9', h);
  push('  種類的順序也是代碼的一部分', D.kinds.slice(0, 8).map((k) => k[0]).join() === '坐騎,寵物,樂譜,幻卡,鳥鞍,時尚配飾,髮型,青魔法');
  push('  沒有重複的格', new Set(D.cells.map((c) => c[0] + '|' + c[1])).size === D.cells.length);
}

/* ② 資料：每一格對得到收藏頁真的有的格，每個副本真的有這個產出 */
{
  const SRC = { 坐騎: [['mounts', (e) => 'id:' + e.id]], 寵物: [['minions', (e) => String(e.id)]], 樂譜: [['orchestrion', (e) => 'id:' + e.id]], 幻卡: [['triple-triad', (e) => 'id:' + e.id]], 鳥鞍: [['barding', (e) => 'id:' + e.id]], 時尚配飾: [['ornaments', (e) => 'id:' + e.id], ['facewear', (e) => 'glasses:' + e.id]], 髮型: [['hairstyles', (e) => 'id:' + e.id]], 青魔法: [['blue-magic', (e) => 'id:' + e.id]] };
  const pn = (p) => { const m = String(p ?? '').match(/^(\d+)\.(\d+)/); return m ? +(m[1] + '.' + m[2].padEnd(2, '0')) : 0; }, gp = pn(J('_meta.json').gamePatch);
  const real = D.kinds.map((k) => new Map(SRC[k[0]].flatMap(([f, key]) => J(f + '.json').data.filter((e) => pn(e.patch) <= gp).map((e) => [key(e), e]))));
  const used = new Set(D.duties.flatMap((d) => d[5])), bad = [...used].filter((i) => { const c = D.cells[i], e = real[c[0]].get(c[1]); return !e || e.name.replace(/^髮型樣式：/, '') !== c[2]; });
  push(`② ${used.size} 格都是收藏頁真的有、台服已開放的，名稱相同`, !bad.length && used.size > 580, bad.slice(0, 5).map((i) => D.cells[i].join('/')).join('、'));
  D.kinds.forEach((k) => { const src = read(k[1] + 'index.html'); if (!src.includes(`'${k[2]}'`)) push(`  ${k[0]}的存檔鍵和那一頁一樣`, false, k[2]); });
  push('  存檔鍵都和收藏頁的原始碼相同', D.kinds.every((k) => read(k[1] + 'index.html').includes(`'${k[2]}'`)));
  const dun = new Map(J('dungeons.json').data.map((d) => [d.id, d])), dd = J('duty-drops.json');
  push('  副本名稱、等級和副本庫相同，沒有一個人打的任務戰鬥', D.duties.every((d) => { const x = dun.get(d[0]); return x && x.name === d[1] && x.levelReq === d[3] && x.type !== 'quest_battle' && pn(x.patch) <= gp; }));
  // 兩個來源各自往回查：掉落反查有的都要在；收藏頁寫了副本的都要在
  const has = new Map(D.duties.map((d) => [d[0], new Set(d[5].map((i) => D.cells[i][0] + '|' + D.cells[i][1]))])); let lost = 0, n = 0;
  for (const [did, ids] of Object.entries(dd.data)) for (const i of ids) { const it = dd.items[i], k = D.kinds.findIndex((x) => x[1] === it[2]); if (k < 0 || !has.has(+did) && (!dun.has(+did) || dun.get(+did).type === 'quest_battle')) continue; for (const key of [].concat(it[3])) { if (!real[k].has(key)) continue; n++; if (!has.get(+did)?.has(k + '|' + key)) lost++; } }
  real.forEach((m, k) => m.forEach((e, key) => { for (const s of [...(e.sources || []).flatMap((s) => (s.duty || []).map((x) => x[0])), ...(e.learnFrom || []).map((s) => s.contentId).filter(Boolean)]) { const x = dun.get(s); if (!x || x.type === 'quest_battle' || pn(x.patch) > gp) continue; n++; if (!has.get(s)?.has(k + '|' + key)) lost++; } }));
  push(`  兩個來源的 ${n} 組「副本×收藏」都收進來了（漏跑重建會紅）`, lost === 0 && n > 1200, lost + ' 組沒有');
}

/* ③ 代碼 */
const mk = (name, f, o = {}) => C.encode({ name, n: D.cells.length, mask: 255, has: f, now: Date.UTC(2026, 11, 20, 15), ...o });
{
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647; let bad = 0;
  for (let r = 0; r < 300; r++) {
    const n = 1 + Math.floor(rnd() * 900), s = Array.from({ length: n }, () => rnd() < rnd()), nm = ['水神', '', 'A b', '🐟🐟', '月讀命命命命命'][r % 5], mask = Math.floor(rnd() * 256);
    const d = C.decode(C.encode({ name: nm, n, mask, has: (i) => s[i], now: Date.UTC(2026, 0, 1 + r * 3) }));
    if (!d || d.name !== nm || d.n !== n || d.mask !== mask || d.at !== Date.UTC(2026, 0, 1 + r * 3) || s.some((x, i) => x !== d.has(i)) || d.has(n)) bad++;
  }
  push('③ 300 份隨機進度來回都一樣（名字、日期、格數、每一格）', bad === 0, bad + ' 份不同');
  const code = mk('阿水', (i) => i % 3 === 0);
  push('  代碼不到 150 個字，貼得進聊天室', code.length < 150 && /^SGF1[\w-]+$/.test(code), code.length + ' 個字');
  let miss = 0; for (let i = 4; i < code.length; i++) { if (C.decode(code.slice(0, i) + code.slice(i + 1))) miss++; if (C.decode(code.slice(0, i))) miss++; const ch = code[i] === 'A' ? 'B' : 'A'; if (C.decode(code.slice(0, i) + ch + code.slice(i + 1))) miss++; }
  push('  少一個字、改一個字、斷在中間都認得出來', miss <= 1, miss + ' 種漏掉');
  push('  亂給的東西不丟例外', ['', null, 3, {}, 'SGF1', 'SGF1' + 'A'.repeat(2000), 'SGF1____', 'xSGF1'].every((x) => C.decode(x) === null));
  push('  名字最多 12 個字、去掉看不見的字元', C.cleanName('一二三四五六七八九十甲乙丙丁') === '一二三四五六七八九十甲乙' && C.cleanName('a\u202Eb\u0000 \n c') === 'ab c');
  const f = C.find(`阿水：${code}\n小明說 https://x/#c=${mk('小明', () => true)},${mk('小花', () => false)} 收\n${code} ${code.slice(0, 60)}`);
  push('  整段聊天貼進來找得出三個人，重複的算一次，斷掉的講得出來', f.ok.map((x) => x.name).join() === '阿水,小明,小花' && f.bad === 1);
}

/* ④ 頁面 */
const HTML = read('tools/group-farm/index.html').replace(/<script[^>]*src="[^"]*"[^>]*><\/script>/g, '');
let nPage = 0;
async function open({ ls = {}, hash = '' } = {}) {
  const dom = new JSDOM(HTML, { runScripts: 'outside-only', url: 'https://x.test/tools/group-farm/' + hash, pretendToBeVisual: true }), w = dom.window;
  for (const [k, v] of Object.entries(ls)) w.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  w.eval(read('assets/js/collection-owned.js'));
  const copied = []; w.SGT_copy = async (t) => { copied.push(t); return w.copyOk !== false; };
  const undo = []; w.Toast = { action: (m, o) => undo.push([m, o]) };
  Object.assign(globalThis, { window: w, document: w.document, localStorage: w.localStorage, location: w.location, history: w.history, fetch: async (u) => ({ json: async () => JSON.parse(read(String(u).replace(/^(\.\.\/)+/, ''))) }) });
  await import('../tools/group-farm/group-farm.js?' + ++nPage); await tick(60);
  const $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)];
  return { w, $, $$, copied, undo, msg: () => $('#msg').textContent, st: () => JSON.parse(w.localStorage.getItem('ffxiv_group_farm')), change: (el, v) => { if (typeof v === 'boolean') el.checked = v; else el.value = v; el.dispatchEvent(new w.Event('change', { bubbles: true })); } };
}
const idx = (k) => D.cells.map((c, i) => (c[0] === k ? i : -1)).filter((i) => i >= 0), KEY = (i) => (D.cells[i][0] === 1 ? +D.cells[i][1] : D.cells[i][1]);
const mounts = idx(0), pets = idx(1);
{
  const p = await open();
  push('④ 沒有任何進度：說要先去勾，並連到各收藏頁', /還沒有收藏進度/.test(p.$('#out').textContent) && p.$$('#out a').length === 8);
  p.$('#copyCode').click(); await tick(5);
  push('  沒填名字先不給複製', p.copied.length === 0 && /先填一個名字/.test(p.msg()));
}
const all = Object.fromEntries(D.kinds.map((k, i) => [k[2], idx(i).map(KEY)]));
{
  // 我：坐騎少兩隻、寵物全有（純數字鍵）、幻卡沒在記
  const mine = { ...all, ffxiv_mounts_owned: mounts.slice(2).map(KEY) }; delete mine.ffxiv_triadcards_owned;
  const p = await open({ ls: mine });
  const want = new Set(D.duties.filter((d) => d[5].some((i) => i === mounts[0] || i === mounts[1])).map((d) => d[1]));
  const got = p.$$('.d h3').map((x) => x.textContent);
  push('  只有自己時：列出的剛好是那兩隻坐騎的副本', got.length === want.size && got.every((x) => want.has(x)), got.join('、'));
  push('  沒在記的幻卡不算缺，表格寫「沒在記」並連過去', p.$$('.pt tbody tr td.n')[3].textContent === '沒在記' && p.$$('.pt tbody tr td.n')[3].querySelector('a') && !p.$('#out').textContent.includes('幻卡'));
  push('  寵物的純數字鍵認得', p.$$('.pt tbody tr td.n')[1].textContent === String(pets.length));
  push('  一個人時不寫「缺：我」，也沒有「大家都缺」的選項', !p.$('.lk') && /缺 \d+ 件/.test(p.$('.w').textContent) && p.$('#all').closest('label').hidden);
  // 給代碼
  p.change(p.$('#name'), ' 水神 <b> '); p.$('#copyCode').click(); await tick(5);
  const c = C.decode(p.copied[0]);
  push('  複製的代碼解得開，內容＝自己的進度', c && c.name === '水神 <b>' && !(c.mask >> 3 & 1) && D.cells.every((x, i) => c.has(i) === (x[0] !== 3 && i !== mounts[0] && i !== mounts[1])));
  p.$('#copyLink').click(); await tick(5); push('  複製連結', p.copied[1].startsWith('https://x.test/tools/group-farm/#c=SGF1'));
  push('  沒有朋友時不出現整組連結', p.$('#copyAll').hidden);
  // 加人：小明少第 1 隻與所有寵物、小花代碼比較舊（只有前 10 格）
  const ming = mk('小明', (i) => i !== mounts[0] && !pets.includes(i)), hua = mk('小花', () => false, { n: 10 });
  p.$('#paste').value = '聊天 ' + ming + ' 還有 ' + hua + ' 和 ' + ming.slice(0, 50); p.$('#add').click();
  push('  一次加兩個人，不完整的那個講出來', p.st().codes.length === 2 && /小明、小花/.test(p.msg()) && /1 個不完整/.test(p.msg()), p.msg());
  const cell = (nm) => p.$$('.d li').filter((x) => x.querySelector('.nm a').textContent === nm).map((x) => x.querySelector('.lk').textContent);
  push('  第 1 隻坐騎三個人都缺，第 2 隻只有我和小花', mounts[0] < 10 && cell(D.cells[mounts[0]][2])[0] === '大家都缺' && cell(D.cells[mounts[1]][2])[0] === '缺：水神 <b>、小花'.replace('水神 <b>', '我'), cell(D.cells[mounts[1]][2])[0]);
  push('  小花的代碼沒有的格不算他缺', p.$$('.lk').filter((x) => /小花/.test(x.textContent)).length <= D.duties.flatMap((d) => d[5]).filter((i) => i < 10).length && p.$$('.d li').some((x) => /缺：小明$/.test(x.textContent)));
  const who = p.$$('.w').map((x) => (/每個人/.test(x.textContent) ? 3 : +x.textContent[0]));
  push('  最多人缺的排前面', who[0] === 3 && who.every((x, i) => !i || who[i - 1] >= x), who.join());
  p.change(p.$('#all'), true); push('  只列大家都缺的', p.$$('.lk').length > 0 && p.$$('.lk').every((x) => x.textContent === '大家都缺' || !/小花/.test(x.textContent)) && p.st().all === true); p.change(p.$('#all'), false);
  p.change(p.$('[data-in="1"]'), false); push('  這次不來的人不算', !p.$$('.lk').some((x) => /小明/.test(x.textContent)) && p.st().off.join() === '小明'); p.change(p.$('[data-in="1"]'), true);
  p.$('[data-k="0"]').click(); push('  關掉坐騎就不列坐騎', !p.$$('.d .k').some((x) => x.textContent === '坐騎') && p.$('[data-k="0"]').getAttribute('aria-pressed') === 'false'); p.$('[data-k="0"]').click();
  p.change(p.$('#bound'), true); push('  不列可以交易的', !p.$$('.nm small').length && p.$$('.d').length > 0); p.change(p.$('#bound'), false);
  p.change(p.$('#type'), '討伐殲滅戰・極'); push('  選副本類型', p.$$('.ty').length > 0 && p.$$('.ty').every((x) => x.textContent.startsWith('討伐殲滅戰・極'))); p.change(p.$('#type'), '');
  // 更新、比較舊的
  const new1 = mk('小明', () => true, { now: Date.UTC(2026, 11, 25) }); p.$('#paste').value = new1; p.$('#add').click();
  push('  同一個名字再貼一次是更新', p.st().codes.length === 2 && p.st().codes[0] === new1 && /（更新）/.test(p.msg()));
  p.$('#paste').value = ming; p.$('#add').click(); push('  比較舊的不會蓋掉新的', p.st().codes[0] === new1 && /比較舊/.test(p.msg()), p.msg());
  p.$('#copyAll').click(); await tick(5); const g = C.find(p.copied.at(-1)).ok; push('  整組連結＝自己＋所有朋友', g.map((x) => x.name).join() === '水神 <b>,小明,小花');
  p.$('[data-del="0"]').click(); push('  拿掉一個人', p.st().codes.length === 1 && /小明/.test(p.undo[0][0])); p.undo[0][1].onClick(); push('  可以復原', p.st().codes.length === 2 && p.st().codes[0] === new1);
  // 收藏頁勾了
  p.w.localStorage.setItem('ffxiv_mounts_owned', JSON.stringify(mounts.map(KEY))); p.w.dispatchEvent(new p.w.StorageEvent('storage', { key: 'ffxiv_mounts_owned' }));
  push('  在收藏頁勾完，這裡跟著變', !p.$$('.lk').some((x) => /我|大家/.test(x.textContent)));
  push('  連到收藏頁那一格、副本圖鑑那一個', p.$('.nm a').getAttribute('href').match(/\?id=/) && /duty-codex\/\?id=duty:\d+$/.test(p.$('.d h3 a').getAttribute('href')));
}
{
  // 別人給的連結：要先問；名字要跳脫；自己的那份略過
  const evil = mk('<img src=x>', () => false), h = '#c=' + [evil, mk('水神', () => true), mk('阿水', () => false)].join(',');
  const p = await open({ ls: { ...all, ffxiv_group_farm: { v: 1, name: '水神' } }, hash: h });
  push('⑤ 打開連結先問，還沒加', !p.$('#inbox').hidden && /2 個人/.test(p.$('#inboxT').textContent) && !(p.st().codes || []).length, p.$('#inboxT').textContent);
  p.$('#yes').click(); push('  按了才加；網址清乾淨', p.st().codes.length === 2 && p.$('#inbox').hidden && p.w.location.hash === '');
  push('  名字跳脫過', !p.$('#who img') && !p.$('#out img') && p.$('#who').textContent.includes('<img src=x'));
  const q = await open({ hash: h }); q.$('#no').click(); push('  按不用就不加', q.w.localStorage.getItem('ffxiv_group_farm') === null && q.$('#inbox').hidden);
  const r = await open({ hash: '#c=' + evil.slice(0, 40) }); push('  連結斷掉講得出來', r.$('#inbox').hidden && /不完整/.test(r.msg()));
}
{
  const p = await open({ ls: { ...all, ffxiv_group_farm: '{"codes":[' } });
  p.$('#paste').value = mk('阿水', () => false); p.$('#add').click();
  push('⑥ 存檔壞掉：不覆蓋、講出來，這一次照樣能用', p.w.localStorage.getItem('ffxiv_group_farm') === '{"codes":[' && /加好了：阿水。這一頁的存檔讀不出來/.test(p.msg()) && /阿水/.test(p.$('#who').textContent), p.msg());
  const many = Array.from({ length: 30 }, (x, i) => mk('人' + i, () => false)), q = await open({ ls: all }); q.$('#paste').value = many.join(' '); q.$('#add').click();
  push('  最多 23 個朋友，超過的講出來', q.st().codes.length === 23 && /7 個沒加/.test(q.msg()), q.msg());
  q.$('#more').click(); push('  清單一次列 25 個，可以再列', q.$$('.d').length === 50);
}
push('⑦ 登記：nav、首頁', /tools\/group-farm\//.test(read('assets/js/nav.js')) && /href="tools\/group-farm\/"/.test(read('index.html')));

let bad = 0;
for (const [n, ok, d] of results) { if (!ok) bad++; console.log((ok ? '✓ ' : '✗ ') + n + (d && !ok ? '　' + d : '')); }
console.log(bad ? `\n${bad} 項失敗（共 ${results.length} 項）` : `\n全部通過（${results.length} 項）`);
process.exit(bad ? 1 : 0);
