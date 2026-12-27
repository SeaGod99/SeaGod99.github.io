// validate-hotbar.mjs — 快速鍵規劃回歸（jsdom）。改完 tools/hotbar/、build-hotbar.mjs、hotbar.json、my-jobs.js 或 canvas-kit.js 必跑。
//
// 最重要的是 ③：巨集的每一行都要是遊戲認得的寫法，貼進遊戲才知道錯就太晚了。寫法拿台服官方說明（text-commands.json）的語法和範例對。
//
//   node scripts/validate-hotbar.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

let JSDOM;
try { ({ JSDOM } = await import('./lib/jsdom.mjs')); } catch { console.error('需要 jsdom：npm i jsdom --no-save'); process.exit(2); }
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8'), J = (f) => JSON.parse(read('data/' + f));
const results = [], push = (n, ok, d = '') => results.push([n, !!ok, d]);
const tick = (n = 0) => new Promise((r) => setTimeout(r, n));
const D = J('hotbar.json'), nameOf = (i) => D.acts[i][0], find = (job, n) => D.jobs[job].find((g) => g.some((i) => nameOf(i) === n));

/* ① 資料 */
{
  const jobs = Object.keys(D.jobs), codex = J('action-codex/_index.json').jobs.map((j) => j.name);
  push('① 33 個職業，順序＝頁面分組的順序', jobs.length === 33 && jobs.join() === 'PLD,WAR,DRK,GNB,WHM,SCH,AST,SGE,MNK,DRG,NIN,SAM,RPR,VPR,BRD,MCH,DNC,BLM,SMN,RDM,PCT,BLU,CRP,BSM,ARM,GSM,LTW,WVR,ALC,CUL,MIN,BTN,FSH');
  push('  每個技能都有台服名、圖示、等級', Object.values(D.acts).every((a) => /[一-鿿]/.test(a[0]) && !/[ぁ-ゖァ-ヺ]/.test(a[0]) && a[1] > 0 && a[2] > 0 && D.cats[a[3]]) && codex.length > 30);
  push('  同一串裡等級一路往上，同一個技能不會出現兩次', jobs.every((j) => D.jobs[j].every((g) => g.every((i, k) => !k || D.acts[g[k - 1]][2] < D.acts[i][2])) && new Set(D.jobs[j].flat()).size === D.jobs[j].flat().length));
  // 升級關係的兩種來源各挑一串：閃耀那串寫在特性說明的文字裡、天輝那串在 ReplaceAction 表
  const chain = (j, n) => (find(j, n) || []).map((i) => nameOf(i) + D.acts[i][2]).join('→');
  push('  白魔的巨岩一路換到閃灼、勁風換到天輝', chain('WHM', '巨岩') === '巨岩1→中巨岩18→大巨岩54→超巨岩64→閃耀72→閃灼82' && chain('WHM', '勁風') === '勁風4→中勁風46→天輝72', chain('WHM', '巨岩'));
  push('  連擊不是升級：先鋒劍和暴亂劍各放各的', !!find('PLD', '先鋒劍') && find('PLD', '先鋒劍') !== find('PLD', '暴亂劍'));
  const craft = J('craft-actions.json').data, bad = craft.filter((a) => D.jobs.CRP.concat(D.jobs.CUL).flat().filter((i) => nameOf(i) === a.name).length < 1 && a.name).map((a) => a.name);
  push('  製作模擬器的每個製作技能這裡都有，只差不能放快速鍵的冒進', bad.join() === '冒進', bad.join('、'));
  push('  共通技能有衝刺、傳送、返回', ['衝刺', '傳送', '返回'].every((n) => D.general.some((g) => g[1] === n)));
}

/* ② 頁面 */
const HTML = read('tools/hotbar/index.html').replace(/<script[^>]*src="[^"]*"[^>]*><\/script>/g, ''), LS = 'ffxiv_hotbars';
async function open({ ls = {}, qs = '', fail } = {}) {
  const dom = new JSDOM(HTML, { runScripts: 'outside-only', url: 'https://x.test/tools/hotbar/' + qs, pretendToBeVisual: true }), w = dom.window;
  for (const [k, v] of Object.entries(ls)) w.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  const msgs = [], copied = [], keys = []; w.Toast = { show: (m) => msgs.push(m), confirm: async (m) => { msgs.push(m); return w.yes !== false; } };
  w.SGT_copy = async (t) => { copied.push(t); return w.copyOk !== false; }; w.SGT_SHORTCUTS = { register: (l) => keys.push(...l) };
  w.fetch = async (u) => { const f = String(u).replace(/^.*\/data\//, ''); if (f === fail) return { ok: false, status: 404 }; return { ok: true, json: async () => J(f) }; };
  for (const f of ['assets/js/official-terms.js', 'assets/js/my-jobs.js', 'assets/js/patch-gate.js', 'assets/js/canvas-kit.js', 'tools/hotbar/hotbar.js']) w.eval(read(f));
  await tick(5);
  const $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)];
  return { w, $, $$, msgs, copied, keys, st: () => JSON.parse(w.localStorage.getItem(LS) || 'null'), ac: (n) => $$('.ac').find((b) => b.querySelector('span').firstChild.textContent === n), sl: (b, s) => $(`.sl[data-b="${b}"][data-s="${s}"]`), text: () => $$('#macros pre').map((x) => x.textContent) };
}
const lay = (job, m, l) => ({ [LS]: { v: 1, job, mode: m, jobs: { [job]: { k: {}, x: {}, [m]: l } } } }), tok = (job, n) => 'a' + find(job, n)[0];
{
  const p = await open();
  push('② 第一次來：騎士 Lv100、三列、選在第 1 格', p.$('#job').value === 'PLD' && p.$('#lv').value === '100' && p.$$('.hb').length === 3 && p.sl(1, 1).classList.contains('on') && p.st() === null);
  p.ac('先鋒劍').click(); p.ac('暴亂劍').click();
  push('  點技能就放進去，自動跳到下一格', p.st().jobs.PLD.k['1']['1'] === tok('PLD', '先鋒劍') && p.st().jobs.PLD.k['1']['2'] === tok('PLD', '暴亂劍') && p.sl(1, 3).classList.contains('on'));
  push('  放過的標出位置', /已放 1-1/.test(p.ac('先鋒劍').textContent));
  p.sl(1, 1).click(); p.$('[data-do="move"]').click(); p.sl(1, 2).click();
  push('  換位置＝兩格對調', p.st().jobs.PLD.k['1']['1'] === tok('PLD', '暴亂劍') && p.st().jobs.PLD.k['1']['2'] === tok('PLD', '先鋒劍'));
  p.$('#undo').click(); push('  可以復原', p.st().jobs.PLD.k['1']['1'] === tok('PLD', '先鋒劍'));
  p.sl(1, 1).dispatchEvent(new p.w.KeyboardEvent('keydown', { key: 'Delete', bubbles: true })); push('  Delete 拿掉那一格', !p.st().jobs.PLD.k['1']['1']);
  p.$('#fill').click(); const n = D.jobs.PLD.length, all = Object.values(p.st().jobs.PLD.k).flatMap((o) => Object.values(o));
  push(`  依序排入：騎士 ${n} 個都放好，沒有重複`, all.length === n && new Set(all).size === n, all.length + ' 個');
  p.$('#job').value = 'WHM'; p.$('#job').dispatchEvent(new p.w.Event('change'));
  push('  換職業：各存各的', p.$$('.sl[draggable]').length === 0 && p.st().job === 'WHM' && Object.keys(p.st().jobs.PLD.k).length > 1);
  push('  網址跟著變；s 可以跳到搜尋', p.w.location.search === '?job=WHM' && p.keys.some((k) => k.keys === 's'));
}

/* ③ 巨集 */
{
  const T = J('text-commands.json'), cmd = T.data ?? T.cmds ?? T.commands, raw = JSON.stringify(cmd);
  push('③ 指令和子指令都在台服官方說明裡', ['/快速鍵', '/十字快速鍵', '設置', '清除', '共通技能', '情感動作', '坐騎', '青魔法技能', '隨機坐騎'].every((x) => raw.includes(x)));
  push('  官方範例就是「名稱 列 格」的順序', /\/快速鍵 設置 [^ "\\]+ \d+ \d+|\/快速鍵 共通技能 [^ "\\]+ \d+ \d+/.test(raw));
  push('  手把的 16 個位置碼照官方說明', ['LDL', 'LDU', 'LDR', 'LDD', 'LAL', 'LAU', 'LAR', 'LAD', 'RDL', 'RDU', 'RDR', 'RDD', 'RAL', 'RAU', 'RAR', 'RAD'].every((x) => raw.includes(x)));
  const st = D.general.find((g) => g[1] === '隨機坐騎')[0];
  const p = await open({ ls: lay('WHM', 'k', { 1: { 1: tok('WHM', '巨岩'), 2: 'g' + st, 12: 'e1' }, 10: { 3: tok('WHM', '醫治') } }) }); await tick(20);
  const l = p.text()[0].split('\n');
  push('  技能寫現在等級的那一款、共通技能用「共通技能」', l[0] === '/快速鍵 設置 閃灼 1 1' && l[1] === '/快速鍵 共通技能 隨機坐騎 1 2' && /^\/快速鍵 設置 \S+ 10 3$/.test(l.at(-1)), l.join(' | '));
  const emo = J('emotes.json').data.find((e) => e.id === 1); push('  情感動作的名稱是台服名', l[2] === `/快速鍵 情感動作 ${emo.name} 1 12`, l[2]);
  p.$('#lv').value = '40'; p.$('#lv').dispatchEvent(new p.w.Event('input')); const l40 = p.text()[0].split('\n')[0], g = find('WHM', '巨岩'), at40 = nameOf(g.filter((i) => D.acts[i][2] <= 40).at(-1));
  push('  等級調低就換回那個等級的款', l40 === `/快速鍵 設置 ${at40} 1 1`, l40);
  p.$('#lv').value = '5'; p.$('#lv').dispatchEvent(new p.w.Event('input')); const late = find('WHM', '醫治');
  push('  還沒學會的不寫進巨集、講出來', D.acts[late[0]][2] > 5 ? /醫治/.test(p.$('#warn').textContent) && !/醫治/.test(p.text()[0]) : true, p.$('#warn').textContent);
  p.$('#lv').value = '100'; p.$('#lv').dispatchEvent(new p.w.Event('input')); p.$('#wipe').checked = true; p.$('#wipe').dispatchEvent(new p.w.Event('change'));
  push('  先清空：每列清一次，在那一列的技能之前', p.text()[0].split('\n').filter((x) => /清除/.test(x)).join() === '/快速鍵 清除 1 全部,/快速鍵 清除 10 全部' && p.text()[0].startsWith('/快速鍵 清除 1 全部'));

  const x = await open({ ls: lay('PLD', 'x', { 2: { 1: tok('PLD', '先鋒劍'), 6: tok('PLD', '暴亂劍'), 16: tok('PLD', '戰逃反應') } }) });
  push('  手把：L2 左、L2 △、R2 ×', x.text()[0] === '/十字快速鍵 設置 先鋒劍 2 LDL\n/十字快速鍵 設置 暴亂劍 2 LAU\n/十字快速鍵 設置 戰逃反應 2 RAD', x.text()[0]);
  const b = await open({ ls: lay('BLU', 'k', { 1: { 1: 'a' + D.jobs.BLU.find((g) => D.cats[D.acts[g[0]][3]] === '青魔法')[0] } }) });
  push('  青魔法用「青魔法技能」，等級上限 80', /^\/快速鍵 青魔法技能 \S+ 1 1$/.test(b.text()[0]) && b.$('#lv').max === '80' && b.$('#lv').value === '80');
  const f = await open(); f.$('#fill').click(); const all = f.text();
  push('  超過 15 行分成好幾份，一行不少', all.every((t) => t.split('\n').length <= 15) && all.join('\n').split('\n').length === D.jobs.PLD.length && all.length === Math.ceil(D.jobs.PLD.length / 15));
  f.$('[data-mac="1"]').click(); await tick(); push('  複製的就是那一份', f.copied[0] === all[1]);
  const bad = []; for (const j of Object.keys(D.jobs)) for (const g of D.jobs[j]) for (const i of g) if (/["\n]/.test(nameOf(i))) bad.push(nameOf(i)); push('  沒有會弄壞巨集的名稱', !bad.length, bad.join());
}

/* ④ 分享與存檔 */
{
  const p = await open({ ls: lay('PLD', 'k', { 1: { 1: tok('PLD', '先鋒劍') }, 10: { 12: 'g4' } }) }); p.$('#link').click(); await tick();
  const hash = p.copied[0].slice(p.copied[0].indexOf('#')), mine = lay('PLD', 'k', { 3: { 3: tok('PLD', '暴亂劍') } }); mine[LS].jobs.PLD.x = { 1: { 1: tok('PLD', '暴亂劍') } };
  const q = await open({ ls: mine, qs: hash });
  push('④ 打開分享連結：看得到、還沒動到自己的', !q.$('#guest').hidden && /先鋒劍/.test(q.sl(1, 1).getAttribute('aria-label')) && JSON.stringify(q.st()) === JSON.stringify(mine[LS]));
  q.ac('暴亂劍').click(); push('  這時候改也不會存', JSON.stringify(q.st()) === JSON.stringify(mine[LS]));
  q.$('#keep').click(); await tick(5); push('  按存成我的才換掉；另一種操作方式的排法留著', q.st().jobs.PLD.k['1']['1'] === tok('PLD', '先鋒劍') && !q.st().jobs.PLD.k['3'] && q.st().jobs.PLD.x['1']['1'] === tok('PLD', '暴亂劍') && q.$('#guest').hidden);
  const r = await open({ qs: '#h=XXX.k.1' }); push('  壞掉的連結講得出來', r.msgs.some((m) => /讀不出來/.test(m)) && r.$('#guest').hidden);
  const c = await open({ ls: { [LS]: '{"jobs":' } }); c.ac('先鋒劍').click();
  push('⑤ 存檔壞掉：不覆蓋、講出來，照樣能排', c.w.localStorage.getItem(LS) === '{"jobs":' && c.msgs.some((m) => /讀不出來/.test(m)) && c.text().length === 1);
  const d = await open({ ls: lay('PLD', 'k', { 1: { 1: tok('WHM', '巨岩'), 2: 'a99999999', 3: 'z1', 13: tok('PLD', '先鋒劍') }, 11: { 1: tok('PLD', '先鋒劍') }, 2: { 1: tok('PLD', '先鋒劍') } }) });
  push('  別的職業的技能、不存在的 id、超出範圍的格都略過', d.$$('.sl[draggable]').length === 1);
  const e = await open({ ls: { ffxiv_job_quests: { lv: { MRD: 63 }, rec: ['WAR'] } } }); push('  沒存過排法時：職業和等級跟著記過的', e.$('#job').value === 'WAR' && e.$('#lv').value === '63', e.$('#lv').value);
}
{
  const p = await open(); p.$('#q').value = '坐騎'; p.$('#q').dispatchEvent(new p.w.Event('input')); await tick(20);
  p.$('#q').value = 'x'; const gp = 7.3, M = J('mounts.json').data.filter((m) => m.name && parseFloat(m.patch) > gp).map((m) => m.name); let leak = [];
  for (const n of M.slice(0, 5)) { p.$('#q').value = n; p.$('#q').dispatchEvent(new p.w.Event('input')); await tick(); if (p.ac(n)) leak.push(n); }
  push('⑥ 台服還沒開放的坐騎搜不到', M.length > 0 && !leak.length, leak.join());
  const ok = J('mounts.json').data.find((m) => m.name && parseFloat(m.patch) <= 5); p.$('#q').value = ok.name; p.$('#q').dispatchEvent(new p.w.Event('input')); await tick(5); push('  開放的搜得到', !!p.ac(ok.name), ok.name);
  const f = await open({ fail: 'hotbar.json' }); push('  資料載不到要講', /載入失敗/.test(f.$('#pal').textContent));
}
push('⑦ 登記：nav、首頁、存檔鍵進得了備份', /tools\/hotbar\//.test(read('assets/js/nav.js')) && /href="tools\/hotbar\/"/.test(read('index.html')) && LS.startsWith('ffxiv_'));

let bad = 0;
for (const [n, ok, d] of results) { if (!ok) bad++; console.log((ok ? '✓ ' : '✗ ') + n + (d && !ok ? '　' + d : '')); }
console.log(bad ? `\n${bad} 項失敗（共 ${results.length} 項）` : `\n全部通過（${results.length} 項）`);
process.exit(bad ? 1 : 0);
