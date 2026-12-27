// 副本圖鑑回歸 — 改完 tools/duty-codex/ 或 data/dungeons.json 必跑。
//
// 這頁的錯誤多半是安靜的：類型標籤對錯了、圖片路徑指向不存在的檔、
// 篩選把不該濾的濾掉——畫面上都只是「東西比較少」，不會報錯。
//
// 需要 jsdom：npm i jsdom --no-save
// 執行（repo 根目錄）：node scripts/validate-duty-codex.mjs

import { JSDOM, VirtualConsole } from './lib/jsdom.mjs';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..').split('\\').join('/');
const results = [];
const push = (n, ok, d) => results.push([n, ok, d]);
const unhandled = [];
process.on('unhandledRejection', (e) => unhandled.push(String((e && e.message) || e)));

const DB = JSON.parse(readFileSync(join(ROOT, 'data/dungeons.json'), 'utf8'));
const META = JSON.parse(readFileSync(join(ROOT, 'data/_meta.json'), 'utf8'));
const pnum = (p) => { const m = String(p ?? '').match(/^(\d+)\.(\d+)/); return m ? parseFloat(m[1] + '.' + m[2].padEnd(2, '0')) : null; };
/** 頁面上看得到的＝有台服名、而且版本不晚於台服（與 tools/duty-codex/index.html 的過濾同一套） */
const VISIBLE = DB.data.filter((x) => x.name && (pnum(x.patch) == null || pnum(x.patch) <= pnum(META.gamePatch)));

// ── 資料面 ──────────────────────────────────────────────
{
  const d = DB.data;
  push('count 與 data.length 相符', DB.count === d.length, DB.count + ' / ' + d.length);
  push('有台服名的副本，名稱都不是英文原名', d.filter((x) => x.name).every((x) => x.name !== x.nameEn), '');
  /* 2026-10-10：國際服 7.3 以後的 23 個副本帶著簡轉繁名、patch 又是 null，閘門放行，上了這頁與命令面板。
     現在名稱以台服客戶端為準，客戶端沒有台服名的 name 設 null（scripts/patch-dungeon-names.mjs）。 */
  const hidden = d.filter((x) => !x.name);
  // 筆數會隨台服升版變少（10-10 是 23、升 7.3 後 19），只驗「有」而且全都標 none
  push('台服未開放的副本名稱是 null（不留簡轉繁名）', hidden.length > 0 && hidden.every((x) => x.nameSource === 'none'),
    hidden.length + ' 筆：' + hidden.slice(0, 3).map((x) => x.nameEn).join('、'));
  /* 優雷卡的 CFC.Content 是 PublicContent id，舊的名稱對應鏈把它當 InstanceContent 查，掛上同號迷宮的名字 */
  const eureka = d.filter((x) => x.type === 'eureka' && x.name);
  push('優雷卡區域的名稱都含「優雷卡」（不是借用迷宮名）', eureka.length >= 4 && eureka.every((x) => /優雷卡/.test(x.name)),
    eureka.map((x) => x.name).join('、'));
  /* 版號與資料片（2026-11-24，第四輪 §5-3）。「需要哪個資料片」與「哪一版加的」是兩件事，只有一個方向是錯：
     版號的資料片 **早於** 副本的資料片＝不可能（正統優雷卡標 5.2 卻是曉月內容）→ 不准出現；
     版號的資料片 **晚於** 副本的資料片＝合理（死者宮殿 3.35 只要新生、6.x 改版的新生主線副本）→ 版號要保留。
     舊版 patch-dungeon-expansion.mjs 的護欄不分方向、一律清，會把死者宮殿這 10 筆正確的版號清掉。 */
  const exOfPatch = (p) => { const m = String(p ?? '').match(/^(\d+)\./); return m ? Number(m[1]) - 2 : null; };
  const impossible = d.filter((x) => x.patch && x.expansionId != null && exOfPatch(x.patch) < x.expansionId);
  push('沒有副本的版號早於它的資料片（「不可能」那個方向）', impossible.length === 0,
    impossible.slice(0, 4).map((x) => x.id + ' ' + x.name + '：' + x.patch + ' vs ' + x.expansion).join('、') || '0 筆');
  const pod = d.filter((x) => /^死者宮殿 地下/.test(x.name || '') && x.patch === '3.35');
  push('「後來才加、門檻較低」的版號保留（死者宮殿 3.35 只要新生）', pod.length >= 5 && pod.every((x) => x.expansionId === 0),
    pod.length + ' 筆');
  /* 「資料片」兩種定義只在這 2 個副本不同（2026-11-24 量，529 個裡）：地圖所屬（TerritoryType.ExVersion，patch-dungeon-add-missing 用）
     與所需資料片（RequiredExVersion，patch-dungeon-expansion 用）。不論統一成哪一種都會把其中一個翻成反直覺的分組，
     站主決定維持現狀（第四輪 §5-7）：兩支都只填空的、不覆蓋。這裡釘住，防日後有人把其中一支改回覆蓋。 */
  const byId = new Map(d.map((x) => [x.id, x]));
  const pin = [[178, '死者宮殿 地下41～50層', 0, '地圖屬蒼天、所需新生'], [1042, '幻 青龍征魂戰', 5, '地圖屬黃金、所需新生']]
    .map(([id, name, ex, why]) => { const x = byId.get(id); return { ok: x && x.name === name && x.expansionId === ex, msg: `${name}（${why}）→ ${x ? x.expansion : '不在'}` }; });
  push('兩種「資料片」定義不同的 2 個副本維持直覺分組（死者宮殿 41～50 層＝新生、幻 青龍征魂戰＝黃金）', pin.every((p) => p.ok),
    pin.map((p) => p.msg).join('；'));
  // 名稱逐字等於台服客戶端（有快取才驗；CI 沒有 out_data/cache 就略過）
  const cfcCsv = join(ROOT, 'out_data/cache/tc-datamining/ContentFinderCondition.csv');
  if (existsSync(cfcCsv)) {
    const { loadTcSheet } = await import('./lib/tc-datamining.mjs');
    const tc = new Map((await loadTcSheet('ContentFinderCondition', { offline: true })).map((r) => [r.id, String(r.Name || '').replace(/[\uE000-\uF8FF]/g, '').trim()]));
    /* 客戶端解包落後時（2026-11-17，台服 7.3）名字取自 Teamcraft 那一版的列標 nameSource 'tw-teamcraft'：
       那些只要求「客戶端確實還沒有這列的台服名」——客戶端有了卻沒換回 tw-client，就是忘了重跑 patch-dungeon-names.mjs */
    const bad = d.filter((x) => x.nameSource === 'tw-teamcraft' ? !!tc.get(x.id) : x.name ? tc.get(x.id) !== x.name : !!tc.get(x.id));
    const viaTc = d.filter((x) => x.nameSource === 'tw-teamcraft').length;
    push('  副本名逐字等於台服客戶端；名稱是 null 的客戶端也沒有台服名', bad.length === 0,
      bad.slice(0, 3).map((x) => `${x.id} 站「${x.name}」客「${tc.get(x.id)}」`).join(' | ') || `${d.length} 筆全對` + (viaTc ? `（其中 ${viaTc} 筆客戶端還沒有、取自 Teamcraft）` : ''));
  }
  push('新類型（天佑女王／滅激鬥戰／蜃景幻界新月島）都有收', ['save_the_queen', 'chaotic_alliance_raid', 'occult_crescent']
    .every((t) => VISIBLE.some((x) => x.type === t)), '');
  push('台服名不含日文原文', d.every((x) => !/[\u3041-\u3096\u30A1-\u30FA]/.test(x.name)), '');

  const withTime = d.filter((x) => x.timeLimit).length;
  push('時限覆蓋率 > 95%', withTime / d.length > 0.95, withTime + '/' + d.length);

  const unlocked = d.filter((x) => x.unlock && x.unlock.questName);
  push('有解鎖任務的副本', unlocked.length > 20, unlocked.length + ' 個');
  push('  解鎖任務名都是繁中', unlocked.every((x) => /[\u4e00-\u9fff]/.test(x.unlock.questName) &&
    !/[\u3041-\u3096\u30A1-\u30FA]/.test(x.unlock.questName)), '');
  push('  解鎖等級是數字不是陣列', unlocked.every((x) => x.unlock.questLevel == null || typeof x.unlock.questLevel === 'number'),
    unlocked.slice(0, 1).map((x) => x.name + ' Lv' + x.unlock.questLevel).join(''));

  // 圖片：image 欄指到的本地檔要嘛在、要嘛前端得優雅退場
  const imgs = d.filter((x) => x.image);
  const present = imgs.filter((x) => existsSync(join(ROOT, 'assets/dungeons', String(x.image).split('/').pop())));
  push('image 欄指到的檔案多數存在', present.length > 300, present.length + '/' + imgs.length + ' 在本地');
}

// ── 前端層 ──────────────────────────────────────────────
const vc = new VirtualConsole();
const errors = [];
vc.on('jsdomError', (e) => errors.push(e.message));
vc.on('error', (...a) => errors.push(a.join(' ')));

const html = readFileSync(join(ROOT, 'tools/duty-codex/index.html'), 'utf8');
const dom = new JSDOM(html, {
  runScripts: 'outside-only',
  url: 'https://seagod99.github.io/tools/duty-codex/?t=ultimate',
  virtualConsole: vc,
});
const { window } = dom;
const doc = window.document;
window.fetch = async (url) => {
  const rel = String(url).replace(/^.*\/(data|assets)\//, '$1/');
  if (!existsSync(join(ROOT, rel))) return { ok: false, status: 404, json: async () => ({}) };
  return { ok: true, status: 200, json: async () => JSON.parse(readFileSync(join(ROOT, rel), 'utf8')) };
};
window.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });

for (const f of ['assets/js/patch-gate.js', 'assets/js/official-terms.js', 'assets/js/collection-owned.js']) window.eval(readFileSync(join(ROOT, f), 'utf8'));
window.eval([...doc.querySelectorAll('script:not([src])')].map((s) => s.textContent).join(';\n'));
await new Promise((r) => setTimeout(r, 900));

const cards = () => doc.querySelectorAll('.duty');
const status = () => doc.getElementById('status').textContent;

const ULT = VISIBLE.filter((x) => x.type === 'ultimate').length;
push('網址帶 ?t=ultimate 時只顯示絕殲滅戰（台服已開放的）', cards().length === ULT, status() + `（資料 ${ULT}）`);
const TYPES_N = new Set(VISIBLE.map((x) => x.type)).size + 1;
push('  類型選單是從資料長出來的', doc.getElementById('typeSel').options.length === TYPES_N,
  doc.getElementById('typeSel').options.length + ' 個選項（含「全部類型」），資料 ' + TYPES_N);
push('  資料片選單是台服官方名（新生艾奧傑亞…黃金遺產）', [...doc.getElementById('expSel').options].slice(1).map((o) => o.value).join('、') ===
  '新生艾奧傑亞、蒼天伊修加爾德、紅蓮解放者、漆黑反叛者、曉月之終途、黃金遺產',
  [...doc.getElementById('expSel').options].slice(1).map((o) => o.value).join('、'));
push('  資料片選單由舊到新', [...doc.getElementById('expSel').options].slice(1).map((o) => o.value).join('→'),
  [...doc.getElementById('expSel').options].slice(1, 3).map((o) => o.value).join('→'));

// 清掉篩選 → 全部顯示
doc.getElementById('typeSel').value = '';
doc.getElementById('typeSel').dispatchEvent(new window.Event('change', { bubbles: true }));
await new Promise((r) => setTimeout(r, 400));
push('清掉類型篩選後顯示全部台服已開放的（未開放的不在頁面上）', cards().length === VISIBLE.length,
  cards().length + ' 張卡／資料 ' + DB.count + ' 筆（可見 ' + VISIBLE.length + '）');
push('  依資料片分組', doc.querySelectorAll('.exp-head').length >= 6,
  doc.querySelectorAll('.exp-head').length + ' 組');

// 類型標籤用的是官方分類名
{
  doc.getElementById('typeSel').value = 'dungeon';
  doc.getElementById('typeSel').dispatchEvent(new window.Event('change', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 400));
  const kinds = [...doc.querySelectorAll('.tag.kind')].map((e) => e.textContent);
  push('迷宮挑戰用官方分類名', kinds.length > 0 && kinds.every((k) => k === '迷宮挑戰'),
    [...new Set(kinds)].join('、'));
  push('  卡片帶人數與時限', doc.querySelectorAll('.duty .tag').length > cards().length, '');
}

// 等級篩選
{
  doc.getElementById('typeSel').value = '';
  doc.getElementById('lvSel').value = '50-59';
  doc.getElementById('lvSel').dispatchEvent(new window.Event('change', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 400));
  const shown = [...doc.querySelectorAll('.duty-lv')].map((e) => +e.textContent.replace('Lv', ''));
  push('等級篩選 Lv50–59 有結果', shown.length > 0, shown.length + ' 個');
  push('  結果全都落在範圍內', shown.every((l) => l >= 50 && l <= 59),
    shown.filter((l) => l < 50 || l > 59).slice(0, 3).join('、') || '全對');
  doc.getElementById('lvSel').value = '';
  doc.getElementById('lvSel').dispatchEvent(new window.Event('change', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 400));
}

// 搜尋
{
  const q = doc.getElementById('q');
  q.value = '巴哈姆特';
  q.dispatchEvent(new window.Event('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 400));
  const names = [...doc.querySelectorAll('.duty-name')].map((e) => e.textContent);
  push('搜尋「巴哈姆特」有結果', names.length > 0, names.length + ' 個');
  push('  結果都含關鍵字', names.every((n) => n.indexOf('巴哈姆特') >= 0),
    names.filter((n) => n.indexOf('巴哈姆特') < 0).slice(0, 2).join('、') || '全對');
  push('  網址記下搜尋（可分享）', /q=/.test(window.location.search), window.location.search);
  q.value = '';
  q.dispatchEvent(new window.Event('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 400));
}

// 解鎖任務只在有資料時才出現
{
  const withUnlock = doc.querySelectorAll('.unlock').length;
  const more = new Set(JSON.parse(readFileSync(join(ROOT, 'data/solo-duties.json'), 'utf8')).data.filter((r) => r[8]).map((r) => r[0]));   // 12-26 起由 solo-duties 補上迷宮和討伐戰的
  const expect = DB.data.filter((x) => (x.unlock && x.unlock.questName) || more.has(x.id)).length;
  push('解鎖任務區塊只在有資料時出現', withUnlock === expect, withUnlock + ' / 資料有 ' + expect);
}

// 快捷鍵有登記
push('登記了頁內快捷鍵', Array.isArray(window.SGT_SHORTCUTS_PENDING) &&
  window.SGT_SHORTCUTS_PENDING[0] && window.SGT_SHORTCUTS_PENDING[0].length === 2,
  (window.SGT_SHORTCUTS_PENDING || [[]])[0].map((k) => k.keys).join('、'));

// ── ?id=duty:<名稱> 深連結（命令面板走這條進來）─────────────────
{
  const vc2 = new VirtualConsole();
  const err2 = [];
  vc2.on('jsdomError', (e) => err2.push(e.message));
  vc2.on('error', (...a) => err2.push(a.join(' ')));
  const NAME = '魔獸領域日影地修練所';
  const d2 = new JSDOM(html, {
    runScripts: 'outside-only',
    // 刻意同時帶一個會擋掉它的類型篩選：從面板點進來時不該看到空白
    url: 'https://seagod99.github.io/tools/duty-codex/?t=ultimate&id=' + encodeURIComponent('duty:' + NAME),
    virtualConsole: vc2,
  });
  const w2 = d2.window, dc2 = w2.document;
  w2.fetch = window.fetch;
  w2.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
  w2.eval(readFileSync(join(ROOT, 'assets/js/patch-gate.js'), 'utf8'));
  w2.eval(readFileSync(join(ROOT, 'assets/js/collection-owned.js'), 'utf8'));
  w2.eval([...dc2.querySelectorAll('script:not([src])')].map((s) => s.textContent).join(';\n'));
  await new Promise((r) => setTimeout(r, 900));

  const names = [...dc2.querySelectorAll('.duty-name')].map((e) => e.textContent);
  push('?id=duty:<名稱> 篩到那一個副本', names.length === 1 && names[0] === NAME,
    names.length + ' 個：' + names.slice(0, 2).join('、'));
  push('  會清掉衝突的既有篩選（不然會看到空白）', dc2.getElementById('typeSel').value === '',
    'typeSel=' + JSON.stringify(dc2.getElementById('typeSel').value));
  push('  這條路徑也沒有 console error', err2.length === 0, err2.slice(0, 1).join('') || '乾淨');

  // site-index 真的用這個格式
  const si = JSON.parse(readFileSync(join(ROOT, 'data/site-index.json'), 'utf8'));
  const types = si.types || [];
  const ti = types.findIndex((t) => t.label === '副本');
  push('site-index 的副本指向副本圖鑑', ti >= 0 && types[ti].path === 'tools/duty-codex/',
    ti >= 0 ? types[ti].path : '(找不到副本類別)');
  const rows = (si.data || si.rows || []).filter((r) => r[1] === ti);
  push('  key 是 duty:<名稱>', rows.length > 400 && rows.every((r) => typeof r[2] === 'string' && r[2].indexOf('duty:') === 0),
    rows.length + ' 筆，例：' + (rows[0] ? rows[0][2] : ''));
  /* 10-10：命令面板曾經收著 23 個台服未開放的副本（阿卡狄亞登天鬥技場 重量級1…），點進去是空白。
     索引裡的每一筆都要是頁面看得到的副本（key 可能是 id 或名稱）。 */
  const visIds = new Set(VISIBLE.map((x) => 'duty:' + x.id)), visNames = new Set(VISIBLE.map((x) => 'duty:' + x.name));
  const leak = rows.filter((r) => !visIds.has(r[2]) && !visNames.has(r[2]));
  push('  命令面板沒有台服未開放的副本', leak.length === 0, leak.length ? leak.slice(0, 3).map((r) => r[0]).join('、') + `…共 ${leak.length}` : '');
}

// ── 2026-10-03：?id=duty:<id> 精確定位＋「資料列為此副本的產出」──────────────
async function openWith(query, ls = {}) {
  const vc3 = new VirtualConsole(); const err3 = [];
  vc3.on('jsdomError', (e) => err3.push(e.message));
  const d3 = new JSDOM(html, { runScripts: 'outside-only', url: 'https://seagod99.github.io/tools/duty-codex/' + query, virtualConsole: vc3 });
  const w3 = d3.window;
  w3.localStorage.clear();
  for (const [k, v] of Object.entries(ls)) w3.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  w3.fetch = window.fetch;
  w3.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
  w3.eval(readFileSync(join(ROOT, 'assets/js/patch-gate.js'), 'utf8'));
  w3.eval(readFileSync(join(ROOT, 'assets/js/collection-owned.js'), 'utf8'));
  w3.eval([...w3.document.querySelectorAll('script:not([src])')].map((s) => s.textContent).join(';\n'));
  await new Promise((r) => setTimeout(r, 900));
  return { w: w3, doc: w3.document, err: err3 };
}
{
  const dun = JSON.parse(readFileSync(join(ROOT, 'data/dungeons.json'), 'utf8')).data;
  const cnt = {}; dun.forEach((d) => { cnt[d.name] = (cnt[d.name] || 0) + 1; });
  const dup = dun.find((d) => cnt[d.name] > 1);          // 同名副本（一般／高難度）
  const a = await openWith('?id=' + encodeURIComponent('duty:' + dup.id));
  push('?id=duty:<id> 在同名副本也只篩出那一個', a.doc.querySelectorAll('.duty').length === 1,
    `${dup.name}（id ${dup.id}，同名 ${cnt[dup.name]} 個）→ ${a.doc.querySelectorAll('.duty').length} 張`);
  push('  網址保留 id（可分享）', /id=duty%3A\d+|id=duty:\d+/.test(a.w.location.search), a.w.location.search);
  const b = await openWith('?id=' + encodeURIComponent('duty:' + dup.name));
  push('  舊的名稱連結仍可用（同名時列出全部）', b.doc.querySelectorAll('.duty').length === cnt[dup.name], `${b.doc.querySelectorAll('.duty').length} 張`);

  const drops = JSON.parse(readFileSync(join(ROOT, 'data/duty-drops.json'), 'utf8'));
  const dunIds = new Set(dun.map((d) => d.id));
  const badDuty = Object.keys(drops.data).filter((k) => !dunIds.has(+k));
  push('duty-drops 的副本 id 全都在 dungeons.json', badDuty.length === 0, `${Object.keys(drops.data).length} 個，錯 ${badDuty.length}`);
  const mounts = new Set(JSON.parse(readFileSync(join(ROOT, 'data/mounts.json'), 'utf8')).data.map((m) => 'id:' + m.id));
  const mountLinks = Object.values(drops.items).filter((it) => it[2] === 'collections/mounts/');
  push('  坐騎掉落的連結 key 都對得到坐騎頁 keyOf', mountLinks.length > 0 && mountLinks.every((it) => mounts.has(it[3])), `${mountLinks.length} 件`);
  const did = Object.keys(drops.data).find((k) => drops.data[k].some((i) => drops.items[i] && drops.items[i][2] === 'collections/mounts/'));
  const c = await openWith('?id=' + encodeURIComponent('duty:' + did));
  const det = c.doc.querySelector('details.drops');
  push('有掉落資料的副本卡片長出「資料列為此副本的產出」', !!det && /資料列為此副本的產出/.test(det.textContent), det ? det.querySelector('summary').textContent : '(沒有)');
  if (det) {
    det.open = true;
    det.dispatchEvent(new c.w.Event('toggle'));
    const a2 = det.querySelector('a[href*="collections/mounts/"]');
    push('  展開後坐騎連到坐騎頁的 ?id=', !!a2 && /\?id=id%3A\d+/.test(a2.getAttribute('href')), a2 ? a2.getAttribute('href') : '(沒有)');
    push('  註明來源與「不含機率」', /不含機率/.test(det.textContent), '');
  }
  // 掃程式碼的斷言要先拿掉註解（知識庫 §4.90）——註解裡正好寫著「不寫必掉」
  const code = html.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/^\s*\/\/.*$/gm, '');
  push('  不寫「必掉」「機率 N%」之類的承諾', !/必掉|掉落率|機率 ?\d/.test(code), '');
  const si = JSON.parse(readFileSync(join(ROOT, 'data/site-index.json'), 'utf8'));
  const ti = si.types.findIndex((t) => t.label === '副本');
  const rows = si.data.filter((r) => r[1] === ti);
  push('命令面板的副本 key 改用 duty:<id>（同名不會篩出好幾張）', rows.length > 400 && rows.every((r) => /^duty:\d+$/.test(r[2])), rows[0] && rows[0][2]);
  push('  這幾條路徑都沒有 console error', [a, b, c].every((x) => x.err.length === 0), [a, b, c].flatMap((x) => x.err).slice(0, 1).join('') || '乾淨');
}

// ── 2026-10-03：取得管道的副本來源點名並連到副本圖鑑（item-sources 分片層）──────────
{
  const dun = new Set(JSON.parse(readFileSync(join(ROOT, 'data/dungeons.json'), 'utf8')).data.map((d) => d.id));
  const { readdirSync } = await import('node:fs');
  let total = 0, named = 0, badId = 0, misaligned = 0, sample = null;
  for (const f of readdirSync(join(ROOT, 'data/item-sources'))) {
    if (f.startsWith('_')) continue;
    const d = JSON.parse(readFileSync(join(ROOT, 'data/item-sources', f), 'utf8')).data;
    for (const rows of Object.values(d)) for (const r of rows) {
      if (r.t !== '副本') continue;
      total++;
      if (!r.du) continue;
      named++;
      if (!sample) sample = r;
      if (r.du.some((x) => !dun.has(x))) badId++;
      if (String(r.d).split('、').length !== r.du.length) misaligned++;
    }
  }
  push('取得管道的副本來源大多直接點名（≤3 個副本時）', total > 0 && named / total > 0.9, `${named}/${total}`);
  push('  du 都是 dungeons.json 的 id', badId === 0, `錯 ${badId}`);
  push('  名稱與 du 一一對齊（前端靠這個逐一連結）', misaligned === 0, `對不齊 ${misaligned}`);
  const dom = new JSDOM('<!doctype html><body>', { runScripts: 'outside-only', url: 'https://seagod99.github.io/tools/leveling-gear/' });
  dom.window.eval(readFileSync(join(ROOT, 'assets/js/item-sources.js'), 'utf8'));
  const out = dom.window.ItemSources.render([sample]);
  push('  ItemSources.render() 把副本名連到副本圖鑑', /tools\/duty-codex\/\?id=duty:\d+/.test(out), out.slice(0, 140));
}

// ── 2026-10-03：收藏頁的副本類來源連到副本圖鑑（patch-collection-duty-links.mjs）─────
{
  const dun = new Set(JSON.parse(readFileSync(join(ROOT, 'data/dungeons.json'), 'utf8')).data.map((d) => d.id));
  let n = 0, bad = 0;
  for (const f of ['mounts', 'minions', 'orchestrion', 'barding', 'emotes', 'triple-triad']) {
    for (const e of JSON.parse(readFileSync(join(ROOT, `data/${f}.json`), 'utf8')).data) {
      for (const s of e.sources || []) if (s.duty) { n++; if (!s.duty.every((d) => dun.has(d[0]) && typeof d[1] === 'string')) bad++; }
    }
  }
  push('收藏頁的副本類來源補上 duty（連副本圖鑑）', n >= 450, `${n} 筆`);
  push('  duty 的 id 都在 dungeons.json', bad === 0, `錯 ${bad}`);
  const dom = new JSDOM('<!doctype html><body>', { runScripts: 'outside-only', url: 'https://seagod99.github.io/collections/mounts/' });
  dom.window.eval(readFileSync(join(ROOT, 'assets/js/patch-gate.js'), 'utf8'));
  dom.window.eval(readFileSync(join(ROOT, 'assets/js/collection-tracker.js'), 'utf8'));
  const html2 = dom.window.CollectionTracker.sourceWhere({ type: '高難度副本', detail: '極 迦樓羅殲滅戰', duty: [[65, '極 迦樓羅殲滅戰']] });
  push('  共用的 sourceWhere() 會畫出副本圖鑑連結（沒有接取 NPC 也要畫）', /tools\/duty-codex\/\?id=duty:65/.test(html2), html2.slice(0, 120));
  const bm = readFileSync(join(ROOT, 'collections/blue-magic/index.html'), 'utf8');
  push('  青魔頁的副本習得來源連到副本圖鑑', /bm-duty[^\n]*duty-codex\/\?id=duty:/.test(bm), '');
  const tt = readFileSync(join(ROOT, 'collections/triple-triad/index.html'), 'utf8');
  push('  幻卡頁的副本來源連到副本圖鑑', /duty-codex\/\?id=duty:' \+ s\.duty\[0\]\[0\]/.test(tt), '');
}

// ── 2026-10-03：副本圖鑑 → 文書跑圖（反向連結）──────────────
{
  const relic = JSON.parse(readFileSync(join(ROOT, 'data/relic-note.json'), 'utf8')).data;
  const dun = JSON.parse(readFileSync(join(ROOT, 'data/dungeons.json'), 'utf8')).data;
  const want = new Map();
  for (const b of relic) for (const m of b.nms) if (m.duty) {
    if (!want.has(m.duty)) want.set(m.duty, new Set());
    want.get(m.duty).add(b.name);
  }
  const notUnique = [...want.keys()].filter((n) => dun.filter((d) => d.name === n).length !== 1);
  push('文書跑圖連過來的副本名在 dungeons.json 都唯一（反向用名稱對不會對錯）', want.size > 0 && notUnique.length === 0,
    `${want.size} 個副本，不唯一 ${notUnique.length}`);
  const [name, books] = [...want].find(([, v]) => v.size > 1) || [...want][0];
  const d = dun.find((x) => x.name === name);
  const r = await openWith('?id=' + encodeURIComponent('duty:' + d.id));
  const links = [...r.doc.querySelectorAll('.relic a')].map((a) => decodeURIComponent(a.getAttribute('href')));
  push('  卡片列出每一本有討伐目標在這裡的文書，連到 ?id=book:<書名>',
    links.length === books.size && [...books].every((b) => links.includes('../relic-note/?id=book:' + b)), `${name}：${links.join(' ｜ ')}`);
  const other = dun.find((x) => !want.has(x.name) && x.type === 'dungeon');
  const o = await openWith('?id=' + encodeURIComponent('duty:' + other.id));
  push('  沒有文書目標的副本不長這一行', o.doc.querySelectorAll('.relic').length === 0, other.name);
}

// ── 2026-12-26：可以和 NPC 打的標出來；「極」都歸在討伐殲滅戰・極 ─────────
{
  const dun = JSON.parse(readFileSync(join(ROOT, 'data/dungeons.json'), 'utf8')).data, solo = JSON.parse(readFileSync(join(ROOT, 'data/solo-duties.json'), 'utf8')).data;
  // 11 個英文名是 the Minstrel's Ballad 的極級，曾經全被歸成一般討伐戰，選「極」會漏掉（知識庫 §4.144）
  const ex = dun.filter((d) => /^極 /.test(d.name || '') || /Minstrel's Ballad/.test(d.nameEn || '')), wrong = ex.filter((d) => d.type !== 'trial_ex');
  push('名稱是「極 …」或 the Minstrel\'s Ballad 的都歸在討伐殲滅戰・極', ex.length > 40 && !wrong.length, `${ex.length} 個；${wrong.map((d) => d.name).join('、')}`);
  const both = solo.find((r) => (r[7] & 3) === 3), later = solo.find((r) => (r[7] & 12) === 12), real = solo.find((r) => !r[7]);
  const line = async (id) => { const r = await openWith('?id=' + encodeURIComponent('duty:' + id)); const e = r.doc.querySelector('.solo'); return e ? e.textContent + '|' + e.querySelector('a').getAttribute('href') : ''; };
  push('可以和 NPC 打的副本寫出是哪幾種，連到「一個人能打的副本」', await line(both[0]) === '可以和 NPC 打劇情輔助器、親信戰友|../solo-duties/?s=all', both[1]);
  push('  劇情輔助器「將在今後開放」的只寫冒險者分隊', (await line(later[0])).startsWith('可以和 NPC 打冒險者分隊|'), later[1]);
  const both2 = dun.filter((d) => d.unlock?.questName && solo.find((r) => r[0] === d.id)?.[8]);
  push('  兩份資料都有解鎖任務的，任務相同', both2.length > 10 && both2.every((d) => solo.find((r) => r[0] === d.id)[8][1] === d.unlock.questName), both2.length + ' 個');
  push('  要找真人的不寫這一行', await line(real[0]) === '', real[1]);
}

// ── 2026-12-13：收藏缺口（第七輪 ② duty-collection-gap）──────────
/* 掉落清單的收藏品連到收藏頁的 ?id=，並標出「你有沒有」。三件事都是安靜的錯：
   · 連到收藏頁早就拿掉的格（11-30 樂譜頁拿掉 4 件「陳舊的樂譜」，這份 11-17 之後沒重建，4 個極神副本一直死連結）
   · 存檔鍵或格的鍵拼錯 → 已有的永遠算成還缺
   · 寵物頁存的是數字 → 用字串比就永遠對不到 */
{
  const { COLLECTIONS, TRIAD } = await import('./lib/collection-owners.mjs');
  const drops = JSON.parse(readFileSync(join(ROOT, 'data/duty-drops.json'), 'utf8'));
  const gp = pnum(META.gamePatch);
  const released = (e) => pnum(e.patch) == null || pnum(e.patch) <= gp;
  // 路徑 → 那一頁真的有（而且台服已開放、頁面會顯示）的格
  const keysAt = new Map(), skAt = new Map();
  for (const c of [...COLLECTIONS, TRIAD]) {
    const s = keysAt.get(c.path) || new Set();
    for (const e of JSON.parse(readFileSync(join(ROOT, `data/${c.file}.json`), 'utf8')).data) if (released(e)) s.add(String(c.keyOf(e)));
    keysAt.set(c.path, s);
    skAt.set(c.path, c.storageKey);
  }
  const collItems = Object.entries(drops.items).filter(([, it]) => it[2]);
  const dead = collItems.filter(([, it]) => ![].concat(it[3]).every((k) => keysAt.get(it[2])?.has(String(k))));   // 陣列＝一件解鎖好幾格
  push('收藏缺口：每個收藏連結都對得到收藏頁真的有、台服已開放的那一格', collItems.length > 400 && dead.length === 0,
    dead.slice(0, 4).map(([id, it]) => `${id} ${it[0]} → ${it[2]}?id=${it[3]}`).join('、') || `${collItems.length} 件`);
  const badSk = Object.entries(drops.sk || {}).filter(([p, sk]) => skAt.get(p) !== sk);
  push('  每個收藏頁的存檔鍵＝共用對照表（scripts/lib/collection-owners.mjs）', Object.keys(drops.sk || {}).length >= 6 && badSk.length === 0 &&
    collItems.every(([, it]) => drops.sk[it[2]]), badSk.map(([p, sk]) => `${p}: ${sk}`).join('、') || Object.keys(drops.sk).length + ' 本');
  push('  沒有「陳舊的樂譜」被當成樂譜（那是素材，知識庫 §4.11）', !collItems.some(([, it]) => /^陳舊的樂譜/.test(it[0])), '');
  const src = readFileSync(join(ROOT, 'scripts/build-duty-drops.mjs'), 'utf8');
  push('  build-duty-drops.mjs 吃共用對照表、沒有自己再抄一份', /loadCollectionOwners/.test(src) && !/const COLL\s*=\s*\[/.test(src), '');
  push('  頁面讀進度走共用的 collection-owned.js', /assets\/js\/collection-owned\.js/.test(html) && !/localStorage\.getItem/.test(html.replace(/\/\*[\s\S]*?\*\//g, '')), '');

  const isColl = (iid) => { const it = drops.items[iid]; return !!(it && it[2] && drops.sk[it[2]]); };
  const collOf = (d) => (drops.data[d.id] || []).filter(isColl);
  const withColl = VISIBLE.filter((d) => collOf(d).length);
  // 挑一個掉兩件以上收藏、其中有坐騎的副本
  const D = withColl.find((d) => collOf(d).length >= 2 && collOf(d).some((i) => drops.items[i][2] === 'collections/mounts/'));
  const its = collOf(D).map((i) => drops.items[i]);
  const lsOf = (list) => { const o = {}; list.forEach((it) => { const sk = drops.sk[it[2]]; (o[sk] = o[sk] || []).push(...[].concat(it[3])); }); return o; };   // it[3] 是陣列＝一件解鎖好幾格
  const sumText = (r) => (r.doc.querySelector('details.drops summary .coll') || { textContent: '' }).textContent;

  const a = await openWith('?id=' + encodeURIComponent('duty:' + D.id));
  push('收藏缺口：卡片摘要寫「收藏 N・還缺 N」（沒有進度時全算還缺）', sumText(a) === `收藏 ${its.length}・還缺 ${its.length}`, `${D.name}：${sumText(a)}`);
  const b = await openWith('?id=' + encodeURIComponent('duty:' + D.id), lsOf([its[0]]));
  push('  在收藏頁標了一件 → 少一件', sumText(b) === `收藏 ${its.length}・還缺 ${its.length - 1}`, sumText(b));
  const det = b.doc.querySelector('details.drops');
  det.open = true; det.dispatchEvent(new b.w.Event('toggle'));
  const owns = [...det.querySelectorAll('a.own')];
  push('  展開後只有那一件標 ✓ 已有（class own＋aria-label「（已有）」），其餘照常', owns.length === 1 && owns[0].textContent === its[0][0] &&
    /（已有）$/.test(owns[0].getAttribute('aria-label') || '') && det.querySelectorAll('a[href*="?id="]').length >= its.length,
    owns.map((x) => x.textContent).join('、'));
  const c = await openWith('?id=' + encodeURIComponent('duty:' + D.id), lsOf(its));
  push('  全部都有 → 「✓ 全有」', /全有/.test(sumText(c)) && !!c.doc.querySelector('.coll.done'), sumText(c));
  // 寵物頁存的是數字
  const M = withColl.find((d) => collOf(d).some((i) => drops.items[i][2] === 'minions/'));
  const mi = collOf(M).map((i) => drops.items[i]).find((it) => it[2] === 'minions/');
  const m = await openWith('?id=' + encodeURIComponent('duty:' + M.id), { ffxiv_minions_owned: [Number(mi[3])] });
  const md = m.doc.querySelector('details.drops'); md.open = true; md.dispatchEvent(new m.w.Event('toggle'));
  push('  寵物頁存純數字的進度也認得', [...md.querySelectorAll('a.own')].some((x) => x.textContent === mi[0]), `${M.name}：${mi[0]}（${mi[3]}）`);

  // 篩選
  const h = await openWith('?c=has');
  push('收藏缺口篩選：「有收藏品掉落」＝資料裡有收藏品的副本數', h.doc.querySelectorAll('.duty').length === withColl.length,
    `${h.doc.querySelectorAll('.duty').length} / 資料 ${withColl.length}`);
  const n0 = await openWith('?c=need');
  push('  「還有我沒收的收藏」沒有進度時＝全部，並講明「沒有讀到任何收藏進度」', n0.doc.querySelectorAll('.duty').length === withColl.length &&
    !n0.doc.getElementById('ownNote').hidden, `${n0.doc.querySelectorAll('.duty').length} 張`);
  const ownAll = lsOf(its);
  const expectNeed = withColl.filter((d) => collOf(d).some((i) => { const it = drops.items[i]; return ![].concat(it[3]).some((k) => (ownAll[drops.sk[it[2]]] || []).includes(k)); })).length;
  const n1 = await openWith('?c=need', ownAll);
  push('  收齊一個副本後少掉它（以及收藏品被它涵蓋的副本），提示收起來', n1.doc.querySelectorAll('.duty').length === expectNeed && expectNeed < withColl.length &&
    n1.doc.getElementById('ownNote').hidden, `${withColl.length} → ${n1.doc.querySelectorAll('.duty').length}（預期 ${expectNeed}）`);
  // 別的分頁勾了：storage 事件 → 重畫
  for (const [k, v] of Object.entries(ownAll)) n0.w.localStorage.setItem(k, JSON.stringify(v));
  n0.w.dispatchEvent(new n0.w.StorageEvent('storage', { key: Object.keys(ownAll)[0] }));
  push('  另一個分頁勾了收藏（storage 事件）→ 這頁跟著重算', n0.doc.querySelectorAll('.duty').length === expectNeed, `${n0.doc.querySelectorAll('.duty').length} 張`);
  const sel = h.doc.getElementById('collSel');
  sel.value = 'need'; sel.dispatchEvent(new h.w.Event('change'));
  push('  選單改了寫回網址 ?c=', /[?&]c=need/.test(h.w.location.search), h.w.location.search);
  push('  這幾條路徑都沒有 console error', [a, b, c, m, h, n0, n1].every((x) => x.err.length === 0), [a, b, c, m, h, n0, n1].flatMap((x) => x.err).slice(0, 1).join('') || '乾淨');
}

push('無 console error', errors.length === 0, errors.slice(0, 1).join('') || '乾淨');
push('沒有未捕捉的 rejection', unhandled.length === 0, unhandled.slice(0, 2).join(' | ') || '乾淨');

let fail = 0;
for (const [n, ok, d] of results) { console.log(`${ok ? '✓' : '✗'} ${n}  ${d ?? ''}`); if (!ok) fail++; }
console.log(fail ? `\n${fail} 項失敗（共 ${results.length}）` : `\n全部通過（${results.length} 項）`);
process.exit(fail ? 1 : 0);
