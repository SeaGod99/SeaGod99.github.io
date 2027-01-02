// validate-crescent.mjs — 新月島三頁的回歸（jsdom）。改完 tools/crescent-treasure/、tools/crescent-timer/、tools/crescent-plan/、
// assets/js/pop-window.js、tools/treasure-route/route.js、scripts/build-crescent.mjs，或重建 data/crescent.json 必跑。
//
// 這三頁最容易安靜壞掉的地方：
//   · 找寶：把真的那一個點刪掉。使用者只會白跑一趟，看不出是這頁的錯。四級距離各幾碼是推的，所以拿五種可能的界線模擬。
//   · 計時板：倒數到 0 的那一秒要響。只把「下一個甕」交給鬧鐘的話，到點時它已經換成再下一個，永遠不會響。
//   · 還要打幾場：買得到的材料要換成貨幣、買不到的不可以；收藏頁已經有的不再算。
//
//   node scripts/validate-crescent.mjs

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

let JSDOM;
try { ({ JSDOM } = await import('./lib/jsdom.mjs')); } catch { console.error('需要 jsdom：npm i jsdom --no-save'); process.exit(2); }
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), read = (p) => readFileSync(join(ROOT, p), 'utf8'), J = (p) => JSON.parse(read(p));
const results = [], push = (n, ok, d = '') => results.push([n, !!ok, d]), tick = (n = 0) => new Promise((r) => setTimeout(r, n));
const D = J('data/crescent.json'), M = 60e3;
let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648, pick = (a) => a[Math.floor(rnd() * a.length)];

/* ① 資料 */
{
  push('① 位置的數量：寶箱 68（銀 8）、北甕南甕各 30、第二處 20、胡蘿蔔 25', D.chests.length === 68 && D.chests.filter((c) => c[2]).length === 8 && D.pots.n.length === 30 && D.pots.s.length === 30 && D.pots.x.length === 20 && D.carrots.length === 25);
  const all = [...D.chests, ...D.carrots, ...D.pots.n, ...D.pots.s, ...D.pots.x], route = [...D.chests, ...D.carrots].map((p) => p[0] + ',' + p[1]);
  push('  座標都在地圖裡；存檔用座標當鍵，寶箱和胡蘿蔔沒有兩個一樣的', all.every((p) => p[0] >= 1 && p[0] <= 42 && p[1] >= 1 && p[1] <= 42) && new Set(route).size === route.length);
  push('  位置來源的授權檔還在', /MIT License/.test(read('tools/crescent-treasure/LICENSE-EurekaTrackerAutoPopper.txt')) && /EurekaTrackerAutoPopper/.test(read('tools/crescent-treasure/index.html')));
  const shop = new Map(); J('data/npc-shops/967.json').npcs.forEach((n) => n.s.forEach((s) => s.tr.forEach((t) => t.g.forEach((g) => { const k = t.c.map((c) => c.join('×')).sort().join('+') + '→' + g[0]; shop.set(k, g[1]); }))));
  const miss = D.goods.filter((g) => shop.get(g[0] + '×' + g[1] + '→' + g[2]) !== 1); push('  兌換品每一件的價錢都和 NPC 商店目錄相同', D.goods.length > 40 && !miss.length, miss.slice(0, 3).map(String).join('｜'));
  push('  材料單價、裝備本體的價錢也相同', Object.entries(D.price).every(([id, p]) => shop.get(p.join('×') + '→' + id) === 1) && D.sets.every((s) => s[3].every((p) => shop.get(D.step[0][0].join('×') + '→' + p[0]) === 1)));
  const up = (a, b, k) => shop.get([a + '×1', ...D.step[k].map((m) => m.join('×'))].sort().join('+') + '→' + b) === 1;
  push('  35 件裝備 +1、+2 要的材料，逐件和升級的店相同', D.sets.every((s) => s[3].every((p) => up(p[0], p[1], 1) && up(p[1], p[2], 2))));
  push('  12 個輔助職業全部練滿 194,000 經驗、遭遇戰 15 場', D.jobs.length === 12 && D.jobs.reduce((a, j) => a + j[2].reduce((x, y) => x + y, 0), 0) === 194000 && D.ce.length === 15);
  push('  名稱都是台服名', [...Object.values(D.item).map((i) => i[0]), ...D.ce.map((c) => c[1]), ...D.jobs.map((j) => j[1]), ...D.tp.map((t) => t[0])].every((n) => /[一-鿿]/.test(n) && !/[ぁ-んァ-ヴ]/.test(n)));
}

/* ② 提示的推算 */
const page = (dir, js, store = {}, url = '') => {
  const html = read(dir + 'index.html').replace(/<script[^>]*src="[^"]*"[^>]*><\/script>/g, ''), dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://x.test/' + dir + url, pretendToBeVisual: true }), w = dom.window;
  for (const k in store) w.localStorage.setItem(k, typeof store[k] === 'string' ? store[k] : JSON.stringify(store[k]));
  w.fetch = async (u) => ({ ok: true, json: async () => J(String(u).replace(/^(\.\.\/)+/, '')) });
  w.HTMLElement.prototype.scrollIntoView = () => {}; for (const f of js) w.eval(read(f)); return w;
};
const HJS = ['assets/js/toast.js', 'tools/treasure-route/route.js', 'tools/crescent-treasure/hunt.js', 'tools/crescent-treasure/crescent-treasure.js'];
const w0 = page('tools/crescent-treasure/', HJS), H = w0.CrescentHunt, R = w0.TreasureRoute;
{
  const at = [20, 20], dirs = [[20, 10], [30, 10], [30, 20], [30, 30], [20, 30], [10, 30], [10, 20], [10, 10]];
  push('② 八個方向：上北右東，和遊戲的寫法一樣', dirs.every((p, i) => H.dirOf(at, p) === i) && H.DIRS.join() === '正北,東北,正東,東南,正南,西南,正西,西北' && H.FAR.join() === '很近,不遠,稍遠,很遠');
  // 照遊戲的說法走一遍：真的界線用五種可能，站的位置和點的差到 0.3 格，真的那一個一次都不可以被刪
  let wrong = 0, n = 0, one = 0, two = 0, runs = 0;
  for (const edge of [[25, 100, 200], [50, 150, 400], [30, 120, 300], [20, 60, 120], [40, 160, 320]]) for (const k of ['n', 's', 'x']) for (let t = 0; t < 2; t++) for (const real of D.pots[k]) {
    const pts = D.pots[k], hints = []; let me = k === 'x' ? pick(D.pots.n) : D.potAt[k].slice(1); runs++;
    for (let step = 0; step < 4; step++) {
      const d = H.gap(me, real), off = () => (rnd() - 0.5) * 0.6, e = edge.findIndex((x) => d < x);
      hints.push({ at: [me[0] + off(), me[1] + off()], dir: H.dirOf(me, real), far: e < 0 ? 3 : e });
      const l = H.left(pts, hints, me); n++; if (!l.some((r) => pts[r[0]] === real)) wrong++;
      if (step === 0) one += l.length; if (step === 1) two += l.length;
      if (d < 20) break; me = pts[(l.find((r) => pts[r[0]] !== me) || l[0] || [0])[0]];
    }
  }
  push(`  界線用五種可能各模擬一遍（${n} 句）：真的那一個一次都沒被刪掉`, wrong === 0, wrong + ' 次');
  push(`  聽一次平均剩 ${(one / runs).toFixed(1)} 個、兩次 ${(two / runs).toFixed(1)} 個，有縮小`, one / runs < 9 && two / runs < 4);
}

/* ③ 從現在的地方出發的路線＝把所有順序走一遍的最短 */
{
  const len = (from, o, p) => o.reduce((a, i, k) => a + R.gap(k ? p[o[k - 1]] : from, p[i]), 0), perm = (l) => l.length < 2 ? [l] : l.flatMap((x, i) => perm([...l.slice(0, i), ...l.slice(i + 1)]).map((r) => [x, ...r]));
  let bad = 0; for (let t = 0; t < 20; t++) { const p = [...D.chests].sort(() => rnd() - 0.5).slice(0, 7), from = [1 + rnd() * 40, 1 + rnd() * 40], r = R.plan(p, [], 0, from), best = Math.min(...perm([0, 1, 2, 3, 4, 5, 6]).map((o) => len(from, o, p))); if (Math.abs(r.cost - best) > 1e-6 || Math.abs(len(from, r.order, p) - best) > 1e-6 || r.legs.some((l) => l.from !== -1)) bad++; }
  push('③ 從站的地方出發，7 個點的路線＝把 5,040 種順序走一遍的最短', !bad, bad + ' 組不同');
}

/* ④ 找寶頁：照著做一遍 */
{
  await tick(20); const d = w0.document, q = (s) => d.querySelector(s), click = (s) => { const b = typeof s === 'string' ? q(s) : s; b.click(); }, S = () => JSON.parse(w0.localStorage.getItem('ffxiv_crescent_hunt'));
  push('④ 剛打開：北甕、30 個地方、沒有先列一整排', q('#sum').textContent === '30 個地方可能有' && !q('#list li') && q('#ax').value === D.potAt.n[1].toFixed(1) && d.querySelectorAll('#pins .d').length === 30);
  const real = D.pots.n[10], at = D.potAt.n.slice(1), far = H.farOf(H.gap(at, real));
  click(`[data-dir="${H.dirOf(at, real)}"]`); click(`[data-far="${far}"]`);
  const exp = H.left(D.pots.n, [{ at, dir: H.dirOf(at, real), far }], at), rows = () => [...d.querySelectorAll('#list [data-got]')].map((b) => b.dataset.got);
  push('  按方向和距離：清單＝算法的結果，真的那個在裡面，地圖上的號碼一樣多', rows().join('|') === exp.map((r) => D.pots.n[r[0]].join()).join('|') && rows().includes(real.join()) && d.querySelectorAll('#pins .pin').length === exp.length, rows().length + ' 個');
  push('  畫面寫的是遊戲那句話', q('#say').textContent === `「財寶好像是在${H.DIRS[H.dirOf(at, real)]}方向${H.FAR[far]}的地方！」`);
  const other = rows().find((k) => k !== real.join()); click(`[data-go="${other}"]`);
  push('  「我到這裡了」：換位置、開新的一句，前一句留著可以刪', S().h.length === 2 && S().h[1].at.join() === other && S().h[1].dir === null && d.querySelectorAll('#old li').length === 1 && q('#ax').value === (+other.split(',')[0]).toFixed(1));
  const me = other.split(',').map(Number); click(`[data-dir="${H.dirOf(me, real)}"]`); click(`[data-far="${H.farOf(H.gap(me, real))}"]`);
  push('  再聽一次就更少，真的那個還在', rows().length < exp.length && rows().includes(real.join()), rows().length + ' 個');
  click(`[data-got="${real.join()}"]`);
  push('  「找到了」：兩次的實際距離都記下來，從頭開始', S().log.length === 2 && S().log[0].join() === [far, Math.round(H.gap(at, real))].join() && S().h.length === 1 && S().h[0].at.join() === real.join() && /格（[12] 次）/.test(q('#log').textContent));
  click('[data-a="undo"]'); push('  復原拿得回來', S().log.length === 0 && S().h.length === 2);
  click('[data-w="n"]'); click('[data-dir="0"]'); click('[data-far="0"]');
  push('  距離對不上時改成只照方向，不會什麼都不列', /只照方向剩 \d+ 個/.test(q('#sum').textContent) && rows().length > 0 && rows().every((k) => H.fit({ at, dir: 0, far: null }, k.split(',').map(Number)) > 0), q('#sum').textContent);
  q('#map').getBoundingClientRect = () => ({ left: 0, top: 0, width: 410, height: 410 });
  q('#map').dispatchEvent(new w0.MouseEvent('click', { bubbles: true, clientX: 200, clientY: 100 }));
  push('  點地圖＝走到那裡', S().h[S().h.length - 1].at.join() === '21,11', S().h[S().h.length - 1].at.join());

  click('[data-m="route"]'); const pts = () => [...d.querySelectorAll('#list [data-see]')].map((b) => b.dataset.see);
  const near = D.chests.map((c) => [R.gap(D.tp[0].slice(1), c), c[0] + ',' + c[1]]).sort((a, b) => a[0] - b[0]).slice(0, 15).map((x) => x[1]).sort().join('|');
  push('  路線：離起點最近的 15 個寶箱', pts().slice().sort().join('|') === near && /還有 15 個地方，大約 \d+ 格/.test(q('#sum').textContent));
  const before = pts(); click(`[data-see="${before[0]}"]`); click(`[data-see="${before[3]}"]`);
  push('  標看過不會讓清單重排', pts().join('|') === before.join('|') && /還有 13 個/.test(q('#sum').textContent));
  click(`[data-off="${before[1]}"]`); click('[data-a="replan"]');
  push('  重排：從上一個看過的地方出發，看過的和不去的都不在裡面', pts().length === 15 && ![before[0], before[1], before[3]].some((k) => pts().includes(k)) && R.gap(before[3].split(',').map(Number), pts()[0].split(',').map(Number)) < 12);
  for (const k of [0, 1]) click(`[data-kind="${k}"]`); push('  至少要留一種', S().kind.length === 1);
  click('[data-kind="2"]'); click('[data-many="0"]'); push('  全部＋胡蘿蔔', S().kind.join() === '1,2' && pts().slice().sort().join('|') === [...D.chests.filter((c) => c[2]), ...D.carrots].map((c) => c[0] + ',' + c[1]).filter((k) => !S().seen[k] && !S().off[k]).sort().join('|'), pts().length + '');
  const b = page('tools/crescent-treasure/', HJS, { ffxiv_crescent_hunt: '{"h":[' }); await tick(20); b.document.querySelector('[data-dir="1"]').click();
  push('  存檔壞掉：講出來、不覆蓋，照樣能用', !b.document.querySelector('#bad').hidden && b.localStorage.getItem('ffxiv_crescent_hunt') === '{"h":[' && b.document.querySelectorAll('#list li').length > 0);
  const c = page('tools/crescent-treasure/', HJS, { ffxiv_crescent_hunt: { m: 'route', w: '<b>', h: [{ at: [99, 1] }], kind: [7], route: ['0,0', before[0]], seen: { '<img>': 1 } } }, '?m=pot'); await tick(20);
  push('  存檔裡不認得的值丟掉；?m= 指定模式', /30 個地方/.test(c.document.querySelector('#sum').textContent) && !c.document.querySelector('#pot').hidden && !/<b>|<img>/.test(c.document.querySelector('.wrap').innerHTML.replace(/<img src/g, '')));
}

/* ④之二 優雷卡幸福兔 */
{
  const B = D.bunny, all = Object.entries(B).flatMap(([m, l]) => l.map((f, i) => ({ m, i, f }))), fate = J('data/fates.json').data, img = J('data/maps.json').data, src = read('tools/crescent-treasure/crescent-treasure.js'), nr = read('tools/crescent-treasure/index.html');
  push('④之二 優雷卡：恆冰 31＋29、湧火 30＋30、豐水 30 個地方；恆冰、湧火的第一隻在南邊', all.map((x) => x.m + ':' + x.f[4].length).join() === '467:31,467:29,484:30,484:30,515:30' && [467, 484].every((m) => B[m][0][3] > B[m][1][3] && B[m][0][1] < B[m][1][1]));
  push('  五隻兔子的名稱、元素等級、位置＝FATE 查詢那一份', all.every(({ m, f }) => { const r = fate.find((x) => x[1] === f[0] && x[5] === +m); return r && r[3] === f[1] && Math.abs(r[6][0][0] - f[2]) < 0.06 && Math.abs(r[6][0][1] - f[3]) < 0.06; }) && fate.filter((x) => B[x[5]] && /幸福兔/.test(x[1])).length === all.length);
  push('  四張底圖：檔名＝地圖資料寫的、檔案真的在', [967, 467, 484, 515].every((m) => { const p = img.find((x) => x.id === m).image.local; return existsSync(join(ROOT, p)) && src.includes("'" + p.split('/').pop().replace('.avif', '') + "'"); }));
  // 豐水的地圖有位移，忘了加的話每個點都會往北偏 9.5 格、一大半跑出陸地。拿同一張圖的傳送點當尺
  const ys = B[515][0][4].map((p) => p[1]); push('  豐水有加上地圖的位移', Math.min(...ys) > 11 && Math.max(...ys) < 33, Math.min(...ys) + '～' + Math.max(...ys));
  let wrong = 0, n = 0, one = 0, two = 0, runs = 0;
  for (const edge of [[25, 100, 200], [50, 150, 400], [30, 120, 300], [20, 60, 120], [40, 160, 320]]) for (const { f } of all) for (const real of f[4]) {
    const hints = []; let me = [f[2], f[3]]; runs++;
    for (let step = 0; step < 4; step++) {
      const d = H.gap(me, real), off = () => (rnd() - 0.5) * 0.6, e = edge.findIndex((x) => d < x); hints.push({ at: [me[0] + off(), me[1] + off()], dir: H.dirOf(me, real), far: e < 0 ? 3 : e });
      const l = H.left(f[4], hints, me); n++; if (!l.some((r) => f[4][r[0]] === real)) wrong++; if (step === 0) one += l.length; if (step === 1) two += l.length;
      if (d < 20) break; me = f[4][(l.find((r) => f[4][r[0]] !== me) || l[0] || [0])[0]];
    }
  }
  push(`  五種界線各模擬一遍（${n} 句）：真的那一個一次都沒被刪掉；聽一次平均剩 ${(one / runs).toFixed(1)} 個、兩次 ${(two / runs).toFixed(1)} 個`, wrong === 0 && one / runs < 9 && two / runs < 4, wrong + ' 次');

  const LS = 'ffxiv_crescent_hunt', w = page('tools/crescent-treasure/', HJS, { [LS]: { v: 1, m: 'route', w: 's', h: [{ at: [11.9, 32.1], dir: 1, far: 2 }], log: [[2, 90]] } }); await tick(20);
  const d = w.document, q = (s) => d.querySelector(s), click = (s) => q(s).click(), S = () => JSON.parse(w.localStorage.getItem(LS)), rows = () => [...d.querySelectorAll('#list [data-got]')].map((b) => b.dataset.got);
  push('  以前的存檔（沒有記場地）照舊是新月島', !q('#route').hidden && !q('#mode').hidden && q('[data-p="o"]').getAttribute('aria-pressed') === 'true');
  click('[data-p="467"]'); const f = B[467][0];
  push('  換到恆冰：底圖、起點、說明都換，巡寶箱路線收起來（存檔停在路線也一樣）', /z3fb_00/.test(q('#base').getAttribute('src')) && /恆冰/.test(q('#base').alt) && q('#mode').hidden && !q('#pot').hidden && q('#route').hidden && q('#ax').value === f[2].toFixed(1) && q('#sum').textContent === '31 個地方可能有' && /雪上的幸福兔/.test(q('#who').textContent) && /幸運胡蘿蔔/.test(q('#askh').textContent) && !/聖靈藥|撒嬌甕/.test(q('#pot').textContent + q('#res').textContent));
  push('  最下面的說明跟著換', d.querySelector('[data-only="o"]').hidden && !d.querySelector('[data-only="e"]').hidden && /指引財寶/.test(d.querySelector('[data-only="e"]').textContent));
  click('[data-w="1"]'); const g = B[467][1], real = g[4][9], at = [g[2], g[3]], far = H.farOf(H.gap(at, real));
  push('  北邊那隻只看北邊的地方，並先提醒怪強', q('#sum').textContent === '29 個地方可能有' && /怪都很強/.test(q('#tip').textContent) && q('#ay').value === g[3].toFixed(1));
  click(`[data-dir="${H.dirOf(at, real)}"]`); click(`[data-far="${far}"]`); push('  按完剩下的裡面有真的那個，下一步講的是胡蘿蔔', rows().includes(real.join()) && rows().length < 15 && (rows().length > 4 ? /往那邊走一段/ : /對了寶箱就會出現/).test(q('#tip').textContent) && /再用一次幸運胡蘿蔔/.test(q('#tip').textContent), rows().length + ' 個');
  click(`[data-got="${real.join()}"]`); push('  「找到了」：回到兔子出現的地方；距離和新月島的分開記', S().h[0].at.join() === at.join() && S().log.length === 2 && S().log[1].join() === [far, Math.round(H.gap(at, real)), 1].join() && (q('#log').textContent.match(/次）/g) || []).length === 1);
  // 只剩一個、但那個是放寬才留下來的：不可以講得很肯定
  { const one = B[467][1]; let hit = null; for (let i = 0; i < 8 && !hit; i++) for (let j = 0; j < 4 && !hit; j++) { const l = H.left(one[4], [{ at, dir: i, far: j }], at); if (l.length === 1 && l[0][1] === 1) hit = [i, j]; }
    if (hit) { click(`[data-dir="${hit[0]}"]`); click(`[data-far="${hit[1]}"]`); } push('  只剩一個但差一點點的，不說「就是這裡」', hit && q('#sum').textContent === '只剩這裡，但差一點點', q('#sum').textContent); }
  click('[data-p="515"]'); push('  豐水只有一隻，不用選', q('#which').hidden && /戲水的幸福兔/.test(q('#who').textContent) && q('#sum').textContent === '30 個地方可能有');
  click('[data-p="o"]'); push('  換回新月島：剛才的路線還在', !q('#mode').hidden && !q('#route').hidden && /o6b1_01/.test(q('#base').getAttribute('src')) && d.querySelectorAll('#list [data-see]').length === 15);
  click('[data-a="undo"]'); push('  復原會回到上一個場地', S().a === '515' && /z3fd_01/.test(q('#base').getAttribute('src')));
  const u = page('tools/crescent-treasure/', HJS, { [LS]: { m: 'route', a: 'constructor', w: '7' } }, '?m=484'); await tick(20);
  push('  ?m=484 直接開湧火；存檔裡不認得的場地丟掉', /z3fc_00/.test(u.document.querySelector('#base').getAttribute('src')) && u.document.querySelector('#sum').textContent === '30 個地方可能有');
  const x = page('tools/crescent-treasure/', HJS, { [LS]: { a: '484', w: '1', h: [{ at: [20, 20], dir: 2, far: 1 }] } }, '?m=toString'); await tick(20);
  push('  亂寫的 ?m= 不理；上次的場地、兔子、按到一半的都還在', /z3fc_00/.test(x.document.querySelector('#base').getAttribute('src')) && x.document.querySelector('[data-w="1"]').getAttribute('aria-pressed') === 'true' && x.document.querySelector('#ax').value === '20.0');
  const y = page('tools/crescent-treasure/', HJS, { [LS]: { a: '515' } }, '?m=pot'); await tick(20);
  push('  ?m=pot 是新月島的撒嬌甕', /o6b1_01/.test(y.document.querySelector('#base').getAttribute('src')) && y.document.querySelector('#which').textContent.includes('北甕'));
  const links = J('data/links-map.json'), bit = 1 << links.bits.indexOf('moon'), ids = []; for (let i = 0, id = 0; i < links.d.length; i += 2) { id += links.d[i]; if (links.d[i + 1] & bit) ids.push(id); }
  push('  四張圖都從別頁連得過來', ids.join() === '467,484,515,967' && /\+id === 967 \? 'pot' : id/.test(read('assets/js/cross-links.js')), ids.join());
  push('  頁面講清楚優雷卡的事：名稱、標題、狀態', /新月島與優雷卡找寶/.test(nr) && /新月島與優雷卡找寶/.test(read('assets/js/nav.js')) && /新月島與優雷卡找寶/.test(read('index.html')));
}

/* ⑤ 計時板的時間 */
globalThis.localStorage = w0.localStorage; globalThis.window = w0;
const T = await import('../tools/crescent-timer/trip.js'), C = await import('../tools/crescent-plan/calc.js');
{
  const t0 = new Date(2027, 0, 2, 14, 3, 0).getTime(); let bad = 0;
  for (let i = 0; i < 400; i++) {                                              // 笨方法：從那一次開始每 30 分鐘換一邊，一格一格走到現在
    const p = { s: pick(['n', 's']), at: t0 - Math.floor(rnd() * 200) * M }, now = t0 + Math.floor(rnd() * 3600) * 1000; let s = p.s, at = p.at, last = null;
    while (at <= now) { last = { s, at }; s = s === 'n' ? 's' : 'n'; at += 30 * M; }
    const r = T.pots(p, now); if (r.next.s !== s || r.next.at !== at || r.last.s !== last.s || r.last.at !== last.at) bad++;
  }
  push('⑤ 甕：和一格一格走的笨方法相同（400 個時刻）', !bad, bad + '');
  const f = T.pots({ s: 'n', at: t0 + 5 * M }, t0); push('  剛開的分線：第一個還沒出現', f.last === null && f.next.s === 'n' && f.next.at === t0 + 5 * M);
  push('  「每小時第幾分」：最近一次，不會是未來', T.clock(T.atMinute(15, t0)) === '13:15' && T.clock(T.atMinute(3, t0)) === '14:03' && T.clock(T.atMinute(2, t0)) === '14:02');
  const self = D.ce.find((c) => !c[4]), mob = D.ce.find((c) => c[4]); push('  遭遇戰：自己出現的 2 小時、要先打怪的 1 小時', T.ceAgain(self, t0) === t0 + 120 * M && T.ceAgain(mob, t0) === t0 + 60 * M);
  push('  倒數的寫法', [[3600e3, '1:00:00'], [3599e3, '59:59'], [61e3, '1:01'], [400, '0:01'], [0, '0:00'], [-5, '0:00']].every(([v, s]) => T.left(v) === s));
  const old = T.clean({ in: t0 - 30 * 3600e3, buff: t0 - 30 * 3600e3, pot: { s: 'n', at: t0 - 30 * 3600e3 }, ce: { 33: t0 - 30 * 3600e3 }, n: { ce: 5 }, hist: [{ in: 1, out: 2, n: { ce: 1 } }] }, D, t0);
  push('  昨天忘了按離島：倒數不留到今天，紀錄還在', !old.in && !old.buff && !old.pot && !Object.keys(old.ce).length && old.n.ce === 0 && old.hist.length === 1);
}

/* ⑥ 計時板：真的跑起來，時間用假的 */
const mount = (dir, js, store) => { const w = page(dir, js, store); globalThis.window = w; globalThis.document = w.document; globalThis.localStorage = w.localStorage; globalThis.fetch = w.fetch; globalThis.HTMLElement = w.HTMLElement; return w; };
const realNow = Date.now, realEvery = globalThis.setInterval; let clock = new Date(2027, 0, 2, 20, 0, 0).getTime(); const every = [];
{
  Date.now = () => clock; globalThis.setInterval = (f) => { every.push(f); return 1; };
  const w = mount('tools/crescent-timer/', ['assets/js/toast.js', 'assets/js/et-alarm.js'], { ffxiv_alarm: { crescent: { on: true, lead: 60, sound: false } }, ffxiv_crescent_plan: { v: 1, have: { 45043: 500, 45044: 100 }, jobs: { 1: [2, 1] } } });
  const note = []; w.Notification = class { constructor(t, o) { note.push([clock, t, o.body]); } }; w.Notification.permission = 'granted'; w.confirm = () => true;
  const pips = []; w.documentPictureInPicture = { requestWindow: async () => { const x = new JSDOM('<!doctype html><body>', { url: 'https://x.test/' }).window; x.setInterval = (f) => { x.f = f; return 1; }; x.close = () => x.dispatchEvent(new x.Event('pagehide')); pips.push(x); return x; } };
  await import('../tools/crescent-timer/crescent-timer.js'); await tick(30);
  const d = w.document, q = (s) => d.querySelector(s), S = () => JSON.parse(w.localStorage.getItem('ffxiv_crescent_trip')), go = (min) => { for (let s = 0; s < min * 60; s++) { clock += 1000; every.forEach((f) => f()); } };
  push('⑥ 剛打開：15 場遭遇戰、還沒進島', d.querySelectorAll('#ce li').length === 15 && q('#stT').textContent === '還沒進島' && !q('[data-a="in"]').hidden && q('[data-a="bye"]').hidden);
  q('[data-a="in"]').click(); q('[data-pot="n"]').click(); q('[data-a="buff"]').click(); const ce = D.ce.find((c) => c[4]); q(`[data-ce="${ce[0]}"]`).click(); q('[data-n="fate"][data-d="1"]').click();
  push('  按下去就開始倒數', q('#stT').textContent === '3:00:00' && q('#poT').textContent === '30:00' && /南甕/.test(q('#h2').textContent) && q('#buT').textContent === '30:00' && /21:00 之後，還有 1:00:00/.test(q(`[data-st="${ce[0]}"]`).textContent), q(`[data-st="${ce[0]}"]`).textContent);
  push('  剛按完不會被自己吵', note.length === 0);
  push('  這一趟的場數與銀幣', S().n.ce === 1 && S().n.fate === 1 && /230 銀幣/.test(q('#cntS').textContent), q('#cntS').textContent);
  go(28); push('  還有 2 分鐘：不響', note.length === 0 && q('#poT').textContent === '2:00'); go(1.1);
  push('  提前 1 分鐘：甕和增益各響一次，說得出哪一個甕、在哪裡', note.length === 2 && note.some((n) => /南甕出現了/.test(n[1]) && /11\.9, 32\.1/.test(n[2])) && note.some((n) => /增益/.test(n[1])), note.map((n) => n[1]).join('｜'));
  go(29); push('  過了之後換成北甕，同一個不會再響', note.length === 2 && /北甕/.test(q('#h2').textContent) && q('#buT').textContent === '沒了', note.length + '');
  q('#lead').value = '0'; q('#lead').dispatchEvent(new w.Event('change', { bubbles: true })); const was = note.length; go(3);
  push('  「時間到才說」：到點的那一秒有響（不會因為換成下一個就漏掉）', note.length === was + 1 && /北甕/.test(note[was][1]), note.slice(was).map((n) => n[1]).join());
  push('  遭遇戰的提醒預設不開；過了一小時寫「可能又出現了」', !S().al.includes('ce') && /可能又出現了/.test(q(`[data-st="${ce[0]}"]`).textContent) && q(`[data-st="${ce[0]}"]`).className === 'st up');
  q('#pop').click(); await tick(5); const px = pips[0]; clock += 1000; px.f();
  push('  小窗：自己的計時器、列得出甕和停留時間、遭遇戰快到才列', px && /南甕/.test(px.document.body.textContent) && /停留時間/.test(px.document.body.textContent) && px.document.body.textContent.includes(ce[1]) && px.document.querySelectorAll('link').length === 3, px && px.document.body.textContent.slice(0, 80));
  q('#pop').click(); await tick(5); push('  再按一次就關掉', q('#pop').getAttribute('aria-pressed') === 'false');
  q('#stMin').value = '100'; q('[data-a="fix"]').click(); push('  時間不準可以改', q('#stT').textContent === '1:40:00', q('#stT').textContent);
  q('#pside').value = 's'; q('#pmin').value = '15'; q('[data-a="pmin"]').click(); push('  有人報「15 分 南」', S().pot.s === 's' && new Date(S().pot.at).getMinutes() === 15 && S().pot.at <= clock);
  q('[data-a="bye"]').click(); q('#byS').value = '1300'; q('#byG').value = '420'; q('[data-a="save"]').click();
  const plan = JSON.parse(w.localStorage.getItem('ffxiv_crescent_plan')), h = S().hist;
  push('  離島：記成一趟（賺的＝現在減進島時）、倒數清掉', h.length === 1 && h[0].got.join() === '800,320' && h[0].n.ce === 1 && !S().in && !S().pot && !Object.keys(S().ce).length && !q('#histBox').hidden, JSON.stringify(h));
  push('  「還要打幾場」的銀幣金幣跟著變，其他挑的還在', plan.have[45043] === 1300 && plan.have[45044] === 420 && plan.jobs[1].join() === '2,1');
  q('[data-a="undo"]').click(); push('  復原：倒數拿得回來', S().in > 0 && S().hist.length === 0);
  w.localStorage.setItem('ffxiv_crescent_plan', '{壞'); q('[data-a="bye"]').click(); q('#byS').value = '5'; q('[data-a="save"]').click(); push('  那一頁的存檔壞掉時不覆蓋', w.localStorage.getItem('ffxiv_crescent_plan') === '{壞');
  w.localStorage.setItem('ffxiv_crescent_trip', '[1'); w.dispatchEvent(new w.StorageEvent('storage', { key: 'ffxiv_crescent_trip' })); q('[data-a="in"]').click();
  push('  自己的存檔壞掉：講出來、不覆蓋', !q('#bad').hidden && w.localStorage.getItem('ffxiv_crescent_trip') === '[1');
  Date.now = realNow; globalThis.setInterval = realEvery;
}

/* ⑦ 還差多少：拿一件一件加的笨方法核對 */
{
  const keys = D.goods.map((g) => g[0] + ':' + g[2]); let bad = 0, sample = '';
  for (let t = 0; t < 300; t++) {
    const raw = { have: {}, jobs: {}, gear: {}, want: {}, give: { s: 50 + Math.floor(rnd() * 400), x: 100 + Math.floor(rnd() * 900) } }, own = new Set(keys.filter(() => rnd() < 0.2));
    for (const id of [45043, 45044, 47868, 47864, 47865, 47866, 47867]) if (rnd() < 0.5) raw.have[id] = Math.floor(rnd() * (id > 47000 ? 40 : 9999));
    for (const j of D.jobs) raw.jobs[j[0]] = [Math.floor(rnd() * (j[2].length + 2)), rnd() < 0.5 ? 1 : 0];
    for (const s of D.sets) if (rnd() < 0.5) raw.gear[s[3][0][0]] = [Math.floor(rnd() * 4), [0, 0, 0, 0, 0].map(() => Math.floor(rnd() * 4))];
    for (const k of keys) if (rnd() < 0.3) raw.want[k] = 1 + Math.floor(rnd() * 3);
    const S = C.clean(raw, D), r = C.need(D, S, (k) => own.has(k)), coin = { 45043: 0, 45044: 0, 47868: 0 }, bag = { ...raw.have }; let xp = 0, lack = 0;
    for (const j of D.jobs) { let [lv, on] = raw.jobs[j[0]]; if (!on) continue; if (!lv) { if (j[3][0] === 'buy') coin[j[3][1]] += j[3][2]; lv = 1; } while (lv <= j[2].length) xp += j[2][lv++ - 1]; }
    for (const s of D.sets) { const g = raw.gear[s[3][0][0]]; if (!g) continue; for (let p = 0; p < 5; p++) for (let at = g[1][p]; at < g[0]; at++) for (const [id, n] of D.step[at]) for (let i = 0; i < n; i++) { if (coin[id] != null) { coin[id]++; continue; } if (bag[id] > 0) bag[id]--; else if (D.price[id]) coin[D.price[id][0]] += D.price[id][1]; else lack++; } }
    for (const k in raw.want) if (!own.has(k)) { const g = D.goods[keys.indexOf(k)]; coin[g[0]] += g[1] * raw.want[k]; }
    const short = Math.max(0, coin[45043] - (raw.have[45043] || 0)), runs = Math.max(Math.ceil(short / raw.give.s), Math.ceil(xp / raw.give.x));
    if (r.xp !== xp || Object.keys(coin).some((c) => r.cur[c].need !== coin[c]) || (r.mat[47866] ? r.mat[47866].short : 0) !== lack || r.runs.n !== runs) { bad++; sample ||= JSON.stringify([r.xp, xp, coin, r.cur, runs, r.runs]).slice(0, 300); }
  }
  push('⑦ 還差多少：300 組隨機的挑法，和一件一件加的笨方法相同', !bad, bad + ' 組 ' + sample);
}

/* ⑧ 還要打幾場：頁面 */
{
  const mount1 = Object.entries(D.sk).find(([p]) => p === 'collections/mounts/')[1], gm = D.goods.find((g) => g[3] && g[3][0] === 'collections/mounts/');
  const w = mount('tools/crescent-plan/', ['assets/js/toast.js', 'assets/js/collection-owned.js'], { [mount1]: [gm[3][1]], ffxiv_crescent_trip: { hist: [{ in: 1e12, out: 1e12 + 2 * 3600e3, n: { ce: 9, fate: 1, pot: 1 }, got: [1800, 800] }] } });
  const hits = []; globalThis.location = w.location; await import('../tools/crescent-plan/crescent-plan.js'); await tick(30);
  const d = w.document, q = (s) => d.querySelector(s), set = (s, v) => { const e = q(s); e.value = v; e.dispatchEvent(new w.Event('change', { bubbles: true })); }, S = () => JSON.parse(w.localStorage.getItem('ffxiv_crescent_plan'));
  push('⑧ 剛打開：什麼都沒挑就不報數字', q('#runs').textContent === '—' && d.querySelectorAll('#jobs li').length === 12 && d.querySelectorAll('#sets > li').length === 7);
  q('[data-all="1"]').click(); push('  全部練滿：405 場、照紀錄一趟 9 場要 45 趟', /^405/.test(q('#runs').textContent) && /194,000/.test(q('#why').textContent) && /大約 45 趟/.test(q('#why').textContent), q('#why').textContent);
  const k = D.sets[0][3][0][0]; set(`[data-set="${k}"]`, '2'); push('  一套升到 +1：銀幣 38,000、金幣 24,000，分幾次換也講', /裝備 38,000/.test(q('#cur').textContent) && /裝備 24,000/.test(q('#cur').textContent) && /要分 5 次換/.test(q('#cur').textContent), q('#cur').textContent.slice(0, 120));
  push('  金幣不換成場數，照紀錄換成小時', /照你的紀錄大約 \d+ 小時/.test(q('#cur').textContent) && !q('#mats').hidden);
  set(`[data-pc="${k}:0"]`, '2'); push('  已經有的那一件不算', /裝備 30,400/.test(q('#cur').textContent));
  push('  收藏頁標過的寫「已經有」，不能再挑', !q(`[data-want="${gm[0]}:${gm[2]}"]`) && /已經有/.test([...d.querySelectorAll('#goods li')].find((l) => l.innerHTML.includes('item=' + gm[2])).textContent));
  q('[data-col]').click(); push('  還沒收的全選：剛好是收藏品、不含已經有的', Object.keys(S().want).length === D.goods.filter((g) => g[3]).length - 1, Object.keys(S().want).length + '');
  const dup = D.goods.find((g) => !g[3]); q(`[data-want="${dup[0]}:${dup[2]}"]`).click(); set(`[data-qty="${dup[0]}:${dup[2]}"]`, '3'); push('  可以換好幾個的填得了數量', S().want[dup[0] + ':' + dup[2]] === 3);
  set('#gx', '960'); push('  一場給多少改得了', S().give.x === 960 && /要 203 場/.test(q('#why').textContent), q('#why').textContent);
  set('[data-have="45043"]', '9000'); push('  填了身上有的就扣掉', /有 9,000/.test(q('#cur').textContent));
  w.localStorage.setItem(mount1, '[]'); w.dispatchEvent(new w.StorageEvent('storage', { key: mount1 })); push('  別的分頁改了收藏會跟上', !!q(`[data-want="${gm[0]}:${gm[2]}"]`));
  for (const id of [D.sets[2][3][3][1], gm[2], dup[2]]) { const x = page('tools/crescent-plan/', ['assets/js/toast.js', 'assets/js/collection-owned.js'], { [mount1]: [gm[3][1]] }, '?id=' + id); globalThis.window = x; globalThis.document = x.document; globalThis.localStorage = x.localStorage; globalThis.fetch = x.fetch; globalThis.location = x.location; await import('../tools/crescent-plan/crescent-plan.js?' + id); await tick(20); hits.push(x.document.querySelectorAll('.hit').length === 1 && (x.document.querySelector('.hit').innerHTML.includes('item=' + id) || !!x.document.querySelector('.hit [data-set="' + D.sets[2][3][0][0] + '"]')) && !x.localStorage.getItem('ffxiv_crescent_plan')); }
  globalThis.window = w; globalThis.document = w.document; globalThis.localStorage = w.localStorage; globalThis.location = w.location;
  push('  從別頁的物品連過來（?id=）：標出那一件（裝備、已經有的收藏、一般的都行），不替人挑', hits.every(Boolean) && hits.length === 3, hits.join());
  w.localStorage.setItem('ffxiv_crescent_plan', 'null!'); w.dispatchEvent(new w.StorageEvent('storage', { key: 'ffxiv_crescent_plan' })); q('[data-all="1"]').click(); push('  存檔壞掉：講出來、不覆蓋', !q('#bad').hidden && w.localStorage.getItem('ffxiv_crescent_plan') === 'null!');
  push('  收藏連結的鍵對得到收藏頁', D.goods.filter((g) => g[3]).every((g) => D.sk[g[3][0]] && D.lb[g[3][0]] && existsSync(join(ROOT, g[3][0], 'index.html'))));
}

/* ⑨ 登記與共用 */
{
  const nav = read('assets/js/nav.js'), home = read('index.html');
  push('⑨ 三頁都登記在 nav 和首頁，互相連得到', ['crescent-treasure', 'crescent-timer', 'crescent-plan'].every((p, i, a) => nav.includes(`'tools/${p}/'`) && home.includes(`href="tools/${p}/"`) && a.every((o) => o === p || read(`tools/${p}/index.html`).includes(`href="../${o}/"`))));
  push('  鬧鐘、小窗、排路線都走共用的那一份', /pop-window\.js/.test(read('tools/crescent-timer/crescent-timer.js')) && /ETAlarm\.create/.test(read('tools/crescent-timer/crescent-timer.js')) && /treasure-route\/route\.js/.test(read('tools/crescent-treasure/index.html')));
  push('  頁面講清楚哪些是玩家整理的', /國際服玩家整理/.test(read('tools/crescent-timer/index.html')) && /國際服同一版的數字/.test(read('tools/crescent-plan/index.html')) && /遊戲沒有寫/.test(read('tools/crescent-treasure/index.html')));
}

let bad = 0;
for (const [n, ok, d] of results) { if (!ok) bad++; console.log((ok ? '✓ ' : '✗ ') + n + (d && !ok ? '　' + d : '')); }
console.log(bad ? `\n${bad} 項失敗（共 ${results.length} 項）` : `\n全部通過（${results.length} 項）`);
process.exit(bad ? 1 : 0);
