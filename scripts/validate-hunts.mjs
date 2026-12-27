// 「狩獵目標」回歸 — 改完 tools/hunts/、scripts/build-hunts.mjs、scripts/lib/hunt-marks.mjs，或重建 data/hunts.json 後必跑。
//
// 錯了也不會報錯的地方：
//   ① 階級從通緝令推（2026-12-26 前 monsters.json 就是這樣，「B 級」變成路邊的雜兵）
//   ② 出現點接到別張圖，或階級旗標的位元兩邊不一致——畫面照樣有一堆漂亮的點
//   ③ 通緝令的組合接錯列——列出來的 5 個目標看起來很正常，但不是同一張
//
// 需要 jsdom：npm i jsdom --no-save
// 執行（repo 根目錄）：node scripts/validate-hunts.mjs

import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isTw } from './lib/tw-text.mjs';

let JSDOM, VirtualConsole;
try { ({ JSDOM, VirtualConsole } = await import('./lib/jsdom.mjs')); }
catch { console.error('需要 jsdom：npm i jsdom --no-save'); process.exit(2); }

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const db = JSON.parse(read('data/hunts.json'));
const maps = JSON.parse(read('data/maps.json')).data, mapOf = new Map(maps.map((m) => [m.id, m]));
const monsters = JSON.parse(read('data/monsters.json')).data;
const { BIT, RANKS, pointsOf, searchBills, billOf, addPick, groupPicks } = await import('../tools/hunts/hunts-data.js');
const { mountHunts, BILL_KEY, SEEN_KEY } = await import('../tools/hunts/hunts.js');
const { numberPoints } = await import('./build-hunts.mjs');
const results = [];
const push = (n, ok, d) => results.push([n, ok, d]);
const fold = (s) => String(s).toLowerCase();

// ══ 資料 ════════════════════════════════════════════════
{
  const field = maps.filter((m) => m.type === 'field').map((m) => m.id).sort().join();
  push('涵蓋的地圖＝全部野外地圖（地圖待辦靠這個決定要不要給連結）', db.data.map((z) => z.m).sort().join() === field, db.data.length + ' 張');
  const n = (z, r) => z.marks.filter((k) => k[1] === r).length;
  const odd = db.data.filter((z) => n(z, 'S') !== 1 || n(z, 'A') !== n(z, 'B') || n(z, 'A') !== (parseFloat(mapOf.get(z.m).patch) < 3 ? 1 : 2));
  push('每張圖 1 隻 S；新生各 1 隻 A、B，之後各 2 隻', odd.length === 0, odd.map((z) => mapOf.get(z.m).name).join('、'));
  push('SS 只在漆黑以後的圖', db.data.every((z) => !!z.ss === parseFloat(mapOf.get(z.m).patch) >= 5), new Set(db.data.map((z) => z.ss).filter(Boolean)).size + ' 隻');
  const names = db.data.flatMap((z) => z.marks.map((k) => k[0]));
  push('精英名稱都是台服名、不重複', names.every(isTw) && new Set(names).size === names.length, names.length + ' 隻');
  // 階級對 monsters.json（同一個來源表，但兩支腳本各自寫檔）
  const rank = new Map(monsters.filter((m) => m.huntRank && m.huntRank !== 'SS').map((m) => [m.name, m.huntRank]));
  push('monsters.json 的階級與這份逐隻相同', rank.size === names.length && db.data.every((z) => z.marks.every(([k, r]) => rank.get(k) === r)), rank.size + ' 隻');
  const known = [['千竿食腐獸希達', 'S', '黑衣森林北部林區'], ['庫雷亞', 'A', '摩杜納'], ['花林女郎', 'B', '中拉諾西亞'], ['伊休妲', 'S', '拉凱提卡大森林']];
  push('抽查：階級與地圖', known.every(([k, r, m]) => db.data.some((z) => mapOf.get(z.m).name === m && z.marks.some((x) => x[0] === k && x[1] === r))), known.map((k) => k[0]).join('、'));

  // 出現點對玩家回報（Teamcraft）：建置時驗過，這裡驗的是「資料檔裡的」沒有接錯圖、旗標沒有寫反
  const posOf = new Map(monsters.filter((m) => m.huntRank).map((m) => [m.name, m.positions || []]));
  const d = [], flag = [];
  for (const z of db.data) for (const [k, r] of z.marks) for (const p of posOf.get(k)) {
    if (p.mapId !== z.m) continue;
    const near = z.pts.map((q) => [Math.hypot(q[0] - p.x, q[1] - p.y), q]).sort((a, b) => a[0] - b[0])[0];
    d.push(near[0]);
    if (near[0] < 1 && !(near[1][2] & BIT[r])) flag.push(k);
  }
  d.sort((a, b) => a - b);
  push('玩家回報的位置離出現點的中位數 < 0.6 格', d.length > 400 && d[d.length >> 1] < 0.6, d.length + ' 筆，中位數 ' + d[d.length >> 1].toFixed(2));
  push('  沒有一筆站在「標明這個階級不會出現」的點上', flag.length === 0, flag.join('、'));
  push('每個階級在每張圖都有出現點、沒有重複的點', db.data.every((z) => RANKS.every((r) => pointsOf(z, r).length) && new Set(z.pts.map((p) => p[0] + ',' + p[1])).size === z.pts.length), db.data.reduce((s, z) => s + z.pts.length, 0) + ' 點');
  const step = (p) => p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0);
  const byX = (p) => [...p].sort((a, b) => a[0] - b[0]), byY = (p) => [...p].sort((a, b) => a[1] - b[1]);
  const tot = (f) => db.data.reduce((s, z) => s + step(f(z.pts)), 0);
  push('相鄰的編號在地圖上也相鄰（每張圖都不比照 X 或照 Y 排的長，全部加起來不到六成）',
    db.data.every((z) => step(z.pts) <= Math.min(step(byX(z.pts)), step(byY(z.pts))) + 1e-9) && tot((p) => p) < 0.6 * Math.min(tot(byX), tot(byY)), (tot((p) => p) / Math.min(tot(byX), tot(byY))).toFixed(2));
  const pts = db.data[0].pts, again = numberPoints(byX(pts));
  push('  編號不受輸入順序影響太多：重排後總長相同', Math.abs(step(again) - step(pts)) < 0.5, '');
}
{
  const daily = db.bills.filter((b) => !b.w), weekly = db.bills.filter((b) => b.w);
  push('通緝令：每日 5 個目標、每週 1 個', daily.length === 16 && weekly.length === 6 && daily.every((b) => b.o.every((l) => l.length === 5)) && weekly.every((b) => b.o.every((l) => l.length === 1)), db.bills.reduce((n, b) => n + b.o.length, 0) + ' 張');
  const elite = new Map(db.data.flatMap((z) => z.marks.filter((k) => k[1] === 'B').map((k) => [k[0], z.m])));
  const wk = weekly.flatMap((b) => b.o.flat().map(([t]) => db.targets[t]));
  push('每週通緝令的目標＝全部 B 級，地圖也相同（兩張獨立的表互相印證）', wk.length === elite.size && wk.every((t) => t.r === 'B' && elite.get(t.n) === t.m), wk.length + ' 隻');
  push('目標的名稱、地點、FATE 名都是台服名；地圖有名字', db.targets.every((t) => isTw(t.n) && (t.p == null || isTw(t.p)) && (t.f == null || isTw(t.f)) && isTw(mapOf.get(t.m)?.name)), db.targets.length + ' 個');
  const exp = (id) => Math.floor(parseFloat(mapOf.get(id).patch));
  const mixed = db.bills.filter((b) => new Set(b.o.flat().map(([t]) => exp(db.targets[t].m))).size > 1);
  push('同一種通緝令的目標都在同一個資料片的地圖（接錯列就會混）', mixed.length === 0, mixed.map((b) => b.n).join('、'));
  const mob = db.targets.filter((t) => !t.r && !t.f), fate = db.targets.filter((t) => t.f);
  push('一般怪九成有座標、FATE 幾乎都有', mob.filter((t) => t.x != null).length / mob.length > 0.9 && fate.filter((t) => t.x != null).length / fate.length > 0.95, `${mob.filter((t) => t.x != null).length}/${mob.length}、${fate.filter((t) => t.x != null).length}/${fate.length}`);
}

// ══ 純函式 ═══════════════════════════════════════════════
{
  push('沒打字也沒選種類 → 不列', searchBills(db, '  ', null, fold).length === 0, '');
  const one = searchBills(db, '伐木巨人', null, fold);
  push('打一個名字找得到整張', one.length >= 1 && one.every((h) => h.bill.o[h.i].some(([t], k) => db.targets[t].n === '伐木巨人' && h.hit[k])), one.length + ' 張');
  const five = one[0].bill.o[one[0].i].map(([t]) => db.targets[t].n);
  push('  再打第二個名字縮小', searchBills(db, five[0] + ' ' + five[4], null, fold).every((h) => five.every((n) => h.bill.o[h.i].some(([t]) => db.targets[t].n === n))), five.join('、'));
  const spaced = db.targets.find((t) => t.n.includes(' '));
  push('  名字裡有空白的也找得到', searchBills(db, spaced.n, null, fold)[0]?.exact === true, spaced.n);
  push('只選種類就列出那一種的全部', searchBills(db, '', 11, fold).length === db.bills.find((b) => b.id === 11).o.length, '');
  push('同一種通緝令只留新的那張', JSON.stringify(addPick(['1-3', '2-0'], '1-7')) === '["2-0","1-7"]', '');
  push('不認得的鍵 → null', ['99-0', '1-999', 'x', ''].every((k) => billOf(db, k) === null), '');
  const g = groupPicks(db, ['1-0', '2-0', '壞掉的']);
  push('依地圖分組：目標一個不少、地圖照編號', g.reduce((n, x) => n + x.rows.length, 0) === 10 && g.every((x, i) => !i || g[i - 1].m < x.m) && g.every((x) => x.rows.every((r) => r.target.m === x.m)), g.length + ' 張圖');
}

// ══ 畫面 ════════════════════════════════════════════════
const HTML = read('tools/hunts/index.html');
function boot(url = '', ls = {}, ss = {}) {
  const dom = new JSDOM('<title>狩獵目標 | 水神的工具箱</title><div id="hunts"></div>', { url: 'https://seagod99.github.io/tools/hunts/' + url, virtualConsole: new VirtualConsole() });
  const w = dom.window;
  w.scrollTo = () => {};
  const copied = [], toasts = [], opened = [];
  Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: async (s) => { copied.push(s); } } });
  w.Toast = { show: (s, k) => toasts.push([s, k]) };
  new Function('window', read('assets/js/official-terms.js')).call(w, w);
  for (const [k, v] of Object.entries(ls)) w.localStorage.setItem(k, v);
  for (const [k, v] of Object.entries(ss)) w.sessionStorage.setItem(k, v);
  const host = w.document.getElementById('hunts');
  const api = mountHunts(host, { db, maps, win: w, openMap: (x) => opened.push(x) });
  const $ = (s) => host.querySelector(s), $$ = (s) => [...host.querySelectorAll(s)];
  const type = (s, v) => { const e = $(s); e.value = v; e.dispatchEvent(new w.Event(e.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); };
  return { w, api, $, $$, type, copied, toasts, opened, click: (e) => e.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })), store: () => JSON.parse(w.localStorage.getItem(BILL_KEY) || 'null') };
}
{
  const p = boot();
  push('清單列出全部地圖', p.$$('.h-tile').length === db.data.length, p.$$('.h-gname').map((e) => e.textContent).join('｜'));
  p.type('[data-q="mark"]', '庫雷亞');
  push('  搜精英名：只剩那張圖，連結帶階級', p.$$('.h-tile').length === 1 && p.$('.h-tile').getAttribute('href') === '?m=25&r=A' && p.$('.h-tile mark').textContent === '庫雷亞', p.$('.h-tile')?.getAttribute('href'));
  p.click(p.$('.h-tile'));
  const z = db.data.find((x) => x.m === 25);
  push('點進去：網址、標題、只列 A 級的點', p.w.location.search === '?m=25&r=A' && p.w.document.title.startsWith('摩杜納・') && p.$$('.h-pin').length === pointsOf(z, 'A').length && p.$$('.h-pt').length === pointsOf(z, 'A').length, p.$$('.h-pin').length + ' 點');
  p.click(p.$('[data-rank="S"]'));
  push('  換成 S：點數跟著變、編號不重編、網址跟著變', p.$$('.h-pin').length === pointsOf(z, 'S').length && p.$$('.h-pin').every((e) => z.pts[e.textContent - 1].slice(0, 2).join() === e.dataset.pt) && p.w.location.search === '?m=25&r=S', p.$$('.h-pin').length + ' 點');
  p.click(p.$('[data-rank=""]'));
  push('  全部：不是三個階級都會出現的點有註明', p.$$('.h-only').length === z.pts.filter((x) => x[2] !== 7).length && p.$$('.h-only').length > 0, p.$('.h-only')?.textContent);
  p.click(p.$$('.h-pin')[1]);
  push('點圖釘＝勾那一列', p.$$('.h-pt')[1].classList.contains('seen') && p.$$('.h-pt input')[1].checked && /看過 1／/.test(p.$('[data-cnt]').textContent), p.$('[data-cnt]').textContent);
  push('  看過的只放 sessionStorage，不進備份', p.w.localStorage.length === 0 && JSON.parse(p.w.sessionStorage.getItem(SEEN_KEY))['25'].length === 1, '');
  p.click(p.$('[data-clear]'));
  push('  全部改回沒看過', p.$$('.h-pin.seen').length === 0 && p.$('[data-clear]').disabled, '');
  p.click(p.$('.h-pt [data-flag]')); await 0;
  push('複製座標', p.copied[0] === `/coord ${z.pts[0][0].toFixed(1)} ${z.pts[0][1].toFixed(1)} 摩杜納`, p.copied[0]);
  p.api.step(1);
  push('下一張地圖', p.w.location.search === '?m=' + db.data.map((x) => x.m).sort((a, b) => a - b)[db.data.map((x) => x.m).sort((a, b) => a - b).indexOf(25) + 1], p.w.location.search);
  push('?m= 不認得 → 清單；?r= 不認得 → 全部', boot('?m=999').$$('.h-tile').length === db.data.length && boot('?m=25&r=X').$('[data-rank=""]').getAttribute('aria-pressed') === 'true', '');
  push('SS 有寫名字並講明沒有出現點', /克爾.*沒有出現點資料/.test(boot('?m=695').$('.h-ss')?.textContent || ''), '');
}
{
  const p = boot('?t=bill');
  push('?t=bill 直接開通緝令分頁', p.$('[data-tab="bill"]').getAttribute('aria-selected') === 'true' && !!p.$('[data-type]'), '');
  p.type('[data-q="bill"]', '怪');
  push('  結果太多時收起來、講還有幾張', p.$$('.h-hit').length <= 12, p.$('.h-more')?.textContent || '');
  p.type('[data-q="bill"]', '伐木巨人');
  p.click(p.$('[data-add]'));
  const key = p.store().p[0];
  push('加入：存起來、列出 5 個目標、按鈕變已加入', p.store().p.length === 1 && p.$$('.h-tg').length === 5 && p.$('[data-add]').disabled && p.$('[data-left]').textContent === '還剩 5／5 個目標', key);
  const box = p.$$('.h-tg input')[1], id = p.$$('.h-tg')[1].dataset.tg;
  box.checked = true; box.dispatchEvent(new p.w.Event('change', { bubbles: true }));
  push('  打完一個：變淡、留在原位、存起來', p.$$('.h-tg')[1].dataset.tg === id && p.$$('.h-tg')[1].classList.contains('seen') && p.store().d[0] === id && p.$('[data-left]').textContent === '還剩 4／5 個目標', p.$('[data-left]').textContent);
  const m = p.$('[data-map]'); p.click(m);
  push('  地圖彈窗拿到的是那個目標的座標', p.opened.length === 1 && db.targets.some((t) => t.n === p.opened[0].title && t.m === p.opened[0].mapId && t.x === p.opened[0].x), p.opened[0]?.title);
  p.type('[data-q="bill"]', ''); p.type('[data-type]', key.split('-')[0]);
  p.click(p.$$('[data-add]').find((b) => !b.disabled));
  push('同一種再加一張：換掉舊的，舊的勾選一起清掉', p.store().p.length === 1 && p.store().p[0] !== key && p.store().d.length === 0 && /已換掉/.test(p.toasts.at(-1)[0]), p.toasts.at(-1)[0]);
  p.type('[data-type]', '13'); p.click(p.$('[data-add]'));
  const link = p.$$('.h-tg a[data-m]')[0];
  push('每週精英給出現點連結，不給假座標', /^\?m=\d+&r=B$/.test(link?.getAttribute('href') || ''), link?.getAttribute('href'));
  p.click(link);
  push('  點了就到那張圖的 B 級出現點', p.$('[data-rank="B"]')?.getAttribute('aria-pressed') === 'true', p.w.location.search);
  const saved = p.w.localStorage.getItem(BILL_KEY);
  push('下次來還在；壞掉的存檔不會弄壞頁面', boot('?t=bill', { [BILL_KEY]: saved }).$$('.h-mine button').length === 2 && ['{', '[]', '{"p":"x"}', '{"p":["99-1",5]}', 'null'].every((s) => boot('?t=bill', { [BILL_KEY]: s }).$('.h-picks .h-empty')), '');
  push('  sessionStorage 壞掉也一樣', ['{', '[]', '{"15":5}'].every((s) => boot('?m=15', {}, { [SEEN_KEY]: s }).$$('.h-pt').length > 0), '');
  const q = boot('?t=bill', { [BILL_KEY]: saved });
  q.click(q.$('[data-drop="*"]'));
  push('全部移除', q.store().p.length === 0 && !!q.$('.h-picks .h-empty'), '');
  q.w.localStorage.setItem(BILL_KEY, saved); q.w.dispatchEvent(new q.w.StorageEvent('storage', { key: BILL_KEY }));
  push('別的分頁加了通緝令 → 跟著變', q.$$('.h-mine button').length === 2, '');
}

// ══ 接線與登記 ═══════════════════════════════════════════
{
  push('載了 official-terms／patch-gate／toast／theme，common.css 在 <style> 之前', ['official-terms', 'patch-gate', 'toast', 'theme'].every((f) => HTML.includes(`assets/js/${f}.js`)) && HTML.indexOf('common.css') > 0 && HTML.indexOf('common.css') < HTML.indexOf('<style>'), '');
  push('nav.js 與首頁都登記，首頁卡片有 data-added', read('assets/js/nav.js').includes("p: 'tools/hunts/'") && /<a href="tools\/hunts\/" class="tool-card available" data-added="\d{4}-\d{2}-\d{2}">/.test(read('index.html')), '');
  push('同一張圖的其他頁走共用的 cross-links（validate-cross-links 驗內容）', /data-xl="map"/.test(read('tools/hunts/hunts.js')) && /assets\/js\/cross-links\.js/.test(HTML), '');
  push('出現點的來源與授權寫在頁尾，授權全文在頁面目錄裡（MIT 要求）', /imaginary-png\/HuntHelper/.test(HTML) && HTML.includes('LICENSE-HuntHelper.txt') && existsSync(join(ROOT, 'tools/hunts/LICENSE-HuntHelper.txt')) && /Copyright \(c\) 2022 imaginary-png/.test(read('tools/hunts/LICENSE-HuntHelper.txt')), '');
}

let fail = 0;
for (const [n, ok, d] of results) { console.log(`${ok ? '✓' : '✗'} ${n}  ${d ?? ''}`); if (!ok) fail++; }
console.log(fail ? `\n${fail} 項失敗（共 ${results.length}）` : `\n全部通過（${results.length} 項）`);
process.exit(fail ? 1 : 0);
