// 製作理符試算回歸 — 改完 tools/leves/ 或 data/craft-leves.json 必跑。
//
// 這頁最重要的一條是**不能宣稱 HQ 加成**：那個倍率不在遊戲資料裡
//（`Leve.ExpFactor` 恆為 1，`LeveSystemDefine` 只是 UI 訊息常數），
// 憑印象寫的話使用者會照著算錯整條練級規劃。所以這裡把「頁面不得出現 HQ 倍率」釘死。
//
// 需要 jsdom：npm i jsdom --no-save
// 執行（repo 根目錄）：node scripts/validate-leves.mjs

import { JSDOM, VirtualConsole } from './lib/jsdom.mjs';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..').split('\\').join('/');
const results = [];
const push = (n, ok, d) => results.push([n, ok, d]);

const DB = JSON.parse(readFileSync(join(ROOT, 'data/craft-leves.json'), 'utf8'));
const HTML = readFileSync(join(ROOT, 'tools/leves/index.html'), 'utf8');
const CR = JSON.parse(readFileSync(join(ROOT, 'data/craft-recipes.json'), 'utf8'));

// ── 資料面 ──────────────────────────────────────────────
{
  const jobs = [...new Set(DB.data.map((l) => l.job))];
  push('八大製作職都在', jobs.length === 8, jobs.join('、'));
  const byJob = {};
  DB.data.forEach((l) => { byJob[l.job] = (byJob[l.job] || 0) + 1; });
  const counts = [...new Set(Object.values(byJob))];
  push('  每個職業張數相同（資料完整的訊號）', counts.length === 1, counts.join('／') + ' 張');
  push('  沒有採集／戰鬥理符混進來', DB.data.every((l) => jobs.includes(l.job)), '');

  push('每張都有台服理符名', DB.data.every((l) => /[\u4e00-\u9fff]/.test(l.name)), '');
  push('  沒有日文原文', !/[\u3041-\u3096\u30A1-\u30FA]/.test(JSON.stringify(DB.data.map((l) => l.name))), '');
  push('每張都有交付物且都有台服名',
    DB.data.every((l) => l.turnIn.length && l.turnIn.every((t) => /[\u4e00-\u9fff]/.test(t.name))), '');
  push('  交付數量都 ≥ 1（沒有把空格 0 收進來）',
    DB.data.every((l) => l.turnIn.every((t) => t.count >= 1)), '');

  push('經驗與配額都是正數', DB.data.every((l) => l.exp > 0 && l.allowance > 0), '');
  const lv = [...new Set(DB.data.map((l) => l.level))].sort((a, b) => a - b);
  push('  等級橫跨全遊戲', lv[0] === 1 && lv[lv.length - 1] >= 90, 'Lv' + lv[0] + '–' + lv[lv.length - 1]);

  // recipeId 要真的指得到配方（模擬器深連結靠它）
  const ids = new Set(CR.data.map((r) => r[CR.columns.indexOf('id')]));
  const withR = DB.data.filter((l) => l.turnIn.every((t) => t.recipeId));
  push('交付物都帶得出配方 id', withR.length === DB.data.length, withR.length + '/' + DB.data.length);
  const bad = DB.data.flatMap((l) => l.turnIn).filter((t) => t.recipeId && !ids.has(t.recipeId));
  push('  每個 recipeId 都真的存在於 craft-recipes', bad.length === 0,
    bad.slice(0, 3).map((t) => t.name + '#' + t.recipeId).join('、') || '全對');

  const x3 = DB.data.filter((l) => l.repeats > 0);
  push('可以多交幾次的標記來自資料（3 次或 6 次）', x3.length > 0 && x3.length < DB.data.length && x3.every((l) => l.repeats === 2 || l.repeats === 5),
    x3.length + ' 張，等級 ' + Math.min(...x3.map((l) => l.level)) + '–' + Math.max(...x3.map((l) => l.level)));
}

// ── 每級所需經驗、發放地點、合併重複的格 ─────────────────
{
  const e = DB.expToNext;
  push('每級所需經驗：1–99 級都有、逐級遞增', e.length === 100 && e.slice(2).every((v, i) => v > e[i + 1]) && e[1] === 300, 'Lv99 ' + e[99].toLocaleString());
  const npcs = new Map(JSON.parse(readFileSync(join(ROOT, 'data/npcs.json'), 'utf8')).data.map((n) => [n.id, n]));
  const maps = new Map(JSON.parse(readFileSync(join(ROOT, 'data/maps.json'), 'utf8')).data.map((m) => [m.id, m]));
  const bad = Object.entries(DB.npcs).filter(([id, [name, mapId, map, x, y]]) => {
    const n = npcs.get(+id); return !n || n.name !== name || n.coords.mapId !== mapId || n.coords.x !== x || n.coords.y !== y || maps.get(mapId)?.name !== map;
  });
  push('每張都知道在哪接，名字與座標跟 npcs.json 一致', DB.data.every((l) => DB.npcs[l.at]) && !bad.length, Object.keys(DB.npcs).length + ' 位發放人');
  push('同一件不會拆成好幾格（大規模理符原始資料是三格各 1 個）', DB.data.every((l) => new Set(l.turnIn.map((t) => t.itemId)).size === l.turnIn.length), '');
}

// ── 不可宣稱 HQ 加成 ────────────────────────────────────
{
  /* 只找「HQ ＋ 倍數」同時出現的敘述。頁面說明裡本來就會提到「不提供 HQ 倍率」，
     所以不能單看有沒有 HQ 兩個字。 */
  const claims = HTML.match(/HQ[^<。\n]{0,20}(×\s*2|兩倍|2 倍|加倍)/g) || [];
  push('頁面沒有宣稱 HQ 的加成倍率', claims.length === 0, claims.join('、') || '乾淨');
  push('  並講明為什麼沒有', /HQ 交付多給多少查不到/.test(HTML) && /ExpFactor/.test(HTML), '');
  push('  資料檔的 note 也寫了', /HQ[^"]*不在遊戲資料裡|不提供/.test(DB.note || ''), (DB.note || '').slice(0, 40));
}

// ── 前端 ────────────────────────────────────────────────
{
  const vc = new VirtualConsole();
  const errs = [];
  vc.on('jsdomError', (e) => errs.push(e.message));
  const dom = new JSDOM(HTML, {
    runScripts: 'outside-only',
    url: 'https://seagod99.github.io/tools/leves/?job=%E7%83%B9%E8%AA%BF%E5%B8%AB&lv=70',
    virtualConsole: vc,
  });
  const { window } = dom, doc = window.document;
  window.fetch = async (u) => {
    const rel = String(u).replace(/^.*\/(data|assets)\//, '$1/');
    if (!existsSync(join(ROOT, rel))) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => JSON.parse(readFileSync(join(ROOT, rel), 'utf8')) };
  };
  window.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
  for (const f of ['official-terms', 'my-jobs']) window.eval(readFileSync(join(ROOT, 'assets/js/' + f + '.js'), 'utf8'));
  window.eval([...doc.querySelectorAll('script:not([src])')].map((s) => s.textContent).join(';\n'));
  await new Promise((r) => setTimeout(r, 700));

  push('網址參數有吃進去', doc.getElementById('jobSel').value === '烹調師' &&
    doc.getElementById('lvIn').value === '70', doc.getElementById('jobSel').value + ' Lv' + doc.getElementById('lvIn').value);

  const trs = () => doc.querySelectorAll('#tbody tr');
  push('  有列出理符', trs().length > 0, trs().length + ' 張');

  /* 「現在接得到」＝等級不超過你的全部，取最划算的 12 張。
     **不可以只看等級最高的那一檔**：Lv60 檔每點配額最多 81 萬，Lv58 檔有 126 萬。 */
  const full = (l) => l.exp * (l.repeats + 1);
  const cook = DB.data.filter((l) => l.job === '烹調師');
  const want = cook.filter((l) => l.level <= 70).map((l) => full(l) / l.allowance).sort((a, b) => b - a).slice(0, 12);
  push('  列的是接得到的裡面最划算的 12 張', trs().length === 12 && [...trs()].every((tr) => +tr.cells[0].textContent <= 70), '');

  // 排序：預設依「經驗／配額」由高到低
  const per = [...trs()].map((tr) => +tr.cells[6].textContent.replace(/,/g, ''));
  push('  預設依每點配額經驗由高到低', per.every((v, i) => i === 0 || v <= per[i - 1]), per.join(' ≥ '));

  push('  效率欄有乘上可交次數（以前沒乘，排序也跟著錯）', per.every((v, i) => v === Math.round(want[i])), per.slice(0, 3).join('、'));

  // ── 練到幾級要幾張 ──
  const $ = (id) => doc.getElementById(id);
  const set = async (id, v) => { $(id).value = v; $(id).dispatchEvent(new window.Event('input', { bubbles: true })); await new Promise((r) => setTimeout(r, 5)); };
  const nums = (s) => (s.match(/[\d,]+/g) || []).map((x) => +x.replace(/,/g, ''));
  /* 另外寫的一份：照畫面列的每一段一次一次交，算最後幾級 */
  const run = (segs, job, lv, xp, bonus, drop = 0) => {
    const seq = segs.flatMap((s) => Array(s.n).fill(s.l)); seq.length -= drop;
    let x = xp; for (const l of seq) for (let i = 0; i <= l.repeats; i++) { x += lv >= 90 && l.level < 90 ? 1000 : l.exp * (1 + bonus / 100); while (lv < 100 && x >= DB.expToNext[lv]) x -= DB.expToNext[lv++]; }
    return lv;
  };
  const read = (job) => [...doc.querySelectorAll('.seg-row')].map((r) => ({ n: nums(r.querySelector('.cnt').textContent)[0], l: DB.data.find((l) => l.job === job && l.name === r.querySelector('.lv-name').textContent && r.querySelector('.turn').textContent.includes(l.turnIn[0].name)), row: r }));
  const bad = [], early = [], sums = [], over90 = [];
  for (const [job, lv, to, xp, bonus, by] of [['烹調師', 1, 100, 0, 0, 'per'], ['木工師', 50, 60, 200000, 0, 'per'], ['鍛造師', 58, 70, 0, 100, 'per'], ['裁縫師', 20, 50, 0, 35, 'item'], ['鍊金術師', 88, 93, 5000000, 0, 'per'], ['皮革師', 99, 100, 0, 0, 'item']]) {
    await set('jobSel', job); await set('lvIn', lv); await set('toIn', to); await set('xpIn', xp); await set('bonusIn', bonus); await set('bySel', by);
    const segs = read(job), tag = job + lv + '→' + to;
    if (segs.some((s) => !s.l) || run(segs, job, lv, xp, bonus) < to) bad.push(tag);
    if (run(segs, job, lv, xp, bonus, 1) >= to) early.push(tag);
    const [sheets, allow, , made] = nums($('planSum').querySelector('.sum').textContent), t = (f) => segs.reduce((n, s) => n + s.n * f(s.l), 0);
    if (sheets !== t(() => 1) || allow !== t((l) => l.allowance) || made !== t((l) => (l.repeats + 1) * l.turnIn.reduce((n, i) => n + i.count, 0))) sums.push(tag);
    let at = lv; for (const s of segs) { const [from, end] = nums(s.row.querySelector('.seg-lv').textContent); if (from !== at) sums.push(tag + ' 段落不連續'); if (from >= 90 && s.l.level < 90) over90.push(tag); if (s.l.level > from) bad.push(tag + ' 接不到'); at = end; }
  }
  push('練到目標等級：照列出來的交真的到得了，而且每一張當時都接得到', !bad.length, bad.join('、'));
  push('  少交一張就到不了', !early.length, early.join('、'));
  push('  張數、配額、件數的總計等於各段加總，段落首尾相接', !sums.length, sums.join('、'));
  push('  Lv90 以後不叫人交 90 以下的（只給 1,000 經驗）', !over90.length, over90.join('、'));

  await set('jobSel', '木工師'); await set('bySel', 'per'); await set('bonusIn', 0); await set('lvIn', 60); await set('toIn', 62);
  push('  換等級時「已有經驗」歸零', $('xpIn').value === '0', '');
  const noBonus = nums($('planSum').querySelector('.sum').textContent)[0]; await set('bonusIn', 100);
  push('  加成填 100% 張數變少', nums($('planSum').querySelector('.sum').textContent)[0] < noBonus, noBonus + ' 張 → ' + nums($('planSum').querySelector('.sum').textContent)[0] + ' 張');
  await set('bonusIn', 0);
  const r0 = trs()[0], l0 = DB.data.find((l) => l.job === '木工師' && l.name === r0.querySelector('.lv-name').textContent);
  push('  「到下一級」那欄＝剩下的經驗 ÷ 一張交滿的經驗', nums(r0.cells[7].textContent)[0] === Math.ceil(DB.expToNext[60] / full(l0)), r0.cells[7].textContent);
  const seg = read('木工師')[0], href = seg.row.querySelector('.acts a').getAttribute('href');
  push('  帶去市場頁的數量＝張數 × 可交次數 × 每次幾個', href === '../market/#craft=' + seg.l.turnIn[0].itemId + ':' + seg.n * (seg.l.repeats + 1) * seg.l.turnIn[0].count, href);
  push('  也能看材料去哪採、在哪接', !!seg.row.querySelector('a[href^="../market/?view=route#craft="]') && seg.row.querySelector('.at').textContent.includes(DB.npcs[seg.l.at][0]), seg.row.querySelector('.at').textContent);
  push('  狀態寫進網址', /to=62/.test(window.location.search) && /lv=60/.test(window.location.search), window.location.search);
  await set('toIn', 60); push('  目標不比現在高：講明白', /目標等級要比 Lv60 高/.test($('planSum').textContent) && !doc.querySelector('.seg-row'), '');
  await set('lvIn', 100); push('  滿級', /已經滿級/.test($('planSum').textContent) && !/NaN|undefined|Infinity/.test(doc.querySelector('.wrap').textContent), '');
  await set('jobSel', '烹調師'); await set('lvIn', 70); await set('toIn', 80);

  // 切到「全部」要變多
  const before = trs().length;
  doc.getElementById('modeSel').value = 'all';
  doc.getElementById('modeSel').dispatchEvent(new window.Event('change', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 200));
  push('  切「這個職業全部」會變多', trs().length > before, before + ' → ' + trs().length);

  // 深連結
  const links = [...doc.querySelectorAll('#tbody a')].map((a) => a.getAttribute('href'));
  push('每列都有「算成本」深連結', links.some((h) => h.startsWith('../market/#craft=')),
    links.find((h) => h.includes('#craft=')) || '(沒有)');
  push('  也有「模擬」深連結', links.some((h) => h.startsWith('../crafting-sim/#r=')),
    links.find((h) => h.includes('#r=')) || '(沒有)');
  push('  無 console error', errs.length === 0, errs.slice(0, 1).join('') || '乾淨');
}

push('data/craft-leves.json 有進 _meta', (() => {
  const meta = JSON.parse(readFileSync(join(ROOT, 'data/_meta.json'), 'utf8'));
  return (meta.databases || []).some((d) => d.file === 'craft-leves.json');
})(), '');

let fail = 0;
for (const [n, ok, d] of results) { console.log(`${ok ? '✓' : '✗'} ${n}  ${d ?? ''}`); if (!ok) fail++; }
console.log(fail ? `\n${fail} 項失敗（共 ${results.length}）` : `\n全部通過（${results.length} 項）`);
process.exit(fail ? 1 : 0);
