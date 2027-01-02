// validate-cosmic-tools.mjs — 宇宙工具還要做幾個任務的回歸（jsdom）。改完 tools/cosmic-tools/、build-cosmic-tools.mjs、data/cosmic-tools.json 或 assets/js/my-jobs.js 必跑。
//
// 最重要的四件：
//   ① 每一階要多少、每個任務給多少：拿 wiki 抄下來的表和樣本逐值對（那是玩家從遊戲抄的，和客戶端解包無關）。
//   ② 「最少幾個」真的是最少：小題目把所有組合走一遍來比；照畫面列的做一遍，真的升得上去，少做一個就不行。
//   ③ 還拿不到的那種資料不可以算進去、超過上限的不可以算進去、連續任務前面那幾個也要算次數。
//   ④ 一把一把做的順序，是所有順序裡最省的（取整最多差 1 個）。
//
// 執行（repo 根目錄）：node scripts/validate-cosmic-tools.mjs
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), read = (f) => readFileSync(join(ROOT, f), 'utf8'), J = (f) => JSON.parse(read('data/' + f));
let JSDOM; try { ({ JSDOM } = await import('./lib/jsdom.mjs')); } catch { console.error('需要 jsdom：npm i jsdom --no-save'); process.exit(2); }
let bad = 0, n = 0; const push = (t, ok, d = '') => { n++; if (!ok) bad++; console.log((ok ? '✓ ' : '✗ ') + t + (d ? '　' + d : '')); };
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
globalThis.localStorage = { getItem: () => null, setItem() {} };
const P = await import('../tools/cosmic-tools/plan.js'), D = J('cosmic-tools.json'), JOBS = D.jobs.map((j) => j[0]), S0 = (o) => P.clean(o || {}, D);
let seed = 7; const rnd = (m) => (seed = (seed * 48271) % 2147483647) % m;

// ── ① 資料 ──────────────────────────────────────────
{
  // consolegameswiki「Cosmic Tools」的表（2027-01-02 抄下來）：v0.2、v0.3 … v0.8、宇宙、v1.1 … v1.4、太空
  const wiki = [[200, 500, 700, 1000, 1300, 1700, 2200, 2800, 3000, 3450, 3900, 4300, 4700], [0, 0, 300, 800, 1200, 1700, 2300, 2900, 3000, 3400, 3800, 4300, 4700], [0, 0, 0, 0, 500, 1100, 1700, 2300, 3000, 3250, 3650, 4150, 4700], [0, 0, 0, 0, 0, 0, 700, 1500, 2000, 2250, 2650, 3200, 4000], [0, 0, 0, 0, 0, 0, 0, 0, 0, 100, 400, 900, 1500]];
  push('① 每一階要的研究資料和 wiki 的表逐格相同', D.kinds.every((k, i) => k.req[0] === 0 && k.req.slice(1).join() === wiki[i].join()), '5 種 × 13 階');
  push('  要的量一定存得下：不超過前一階的上限', D.kinds.every((k) => k.req.every((v, i) => !i || v <= k.cap[i - 1])));
  // 任務頁抄下來的「普通評價給多少」：列號、職業、難度、五種資料
  const sample = [[200, 'LTW', 3, [5, 5, 7, 0, 0]], [453, 'FSH', 1, [19, 0, 0, 0, 0]], [463, 'FSH', 2, [19, 19, 0, 0, 0]]];
  const wrong = sample.filter(([id, a, g, q]) => { const m = D.missions.find((x) => x[0] === id), r = [0, 0, 0, 0, 0]; if (!m) return true; m[6].forEach(([j, k, v]) => { if (JOBS[j] === a) r[k] = v; }); return m[2] !== g || r.join() !== q.join(); });
  push('  抽樣的任務和 wiki 的任務頁相同', !wrong.length, wrong.map((x) => x[0]).join() || sample.length + ' 個（2027-01-02 曾拿全部 973 個比過一次，逐筆相同）');
  const items = new Map(J('items.json').data.map((x) => [x.id, x]));
  push('  11 職各 14 把，名稱、圖示、裝備等級和 items.json 相同（漏跑建置會紅）', D.jobs.length === 11 && D.jobs.every(([a, , t]) => t.length === 14 && t.every((id, s) => { const x = items.get(id); return x && x.name === D.names[id][0] && x.icon.includes(String(D.names[id][1])) && x.equip.jobs[0] === a && x.equip.level === D.lv[s]; })));
  push('  任務名都是台服名，沒有遊戲的私用字元', D.missions.every((m) => /[一-鿿]/.test(m[1]) && !/[\uE000-\uF8FF]/.test(m[1])), D.count + ' 個');
  const by = new Map(D.missions.map((m) => [m[0], m]));
  push('  連續任務的前一個都在、同一顆星球、最多三個一串', D.missions.every((m) => { let c = 1; for (let p = by.get(m[4]); p; p = by.get(p[4])) if (++c > 3 || (p[0] > D.moon) !== (m[0] > D.moon)) return false; return !m[4] || by.has(m[4]); }));
  const u = (q, star) => ({ q: [[q * D.star[star - 1], 0, 0, 0, 0]] }), open = [1, 1, 1, 1, 1];
  push('  星級與加成：15 點金星 +50% 是 112（遊戲訊息上看到的數字）、銀星 4 倍、19 點金星 95', P.gain(u(15, 3), 50, open)[0] === 112 && P.gain(u(15, 2), 0, open)[0] === 60 && P.gain(u(19, 3), 0, open)[0] === 95);
}

// ── ② 最少幾個 ───────────────────────────────────────
{
  const brute = (L, need) => { // 走遍所有「還差多少」的狀態
    const key = (r) => r.join(), best = new Map([[key(need), 0]]); let q = [need], N = 0;
    for (; ; N++) { const at = q.filter((r) => best.get(key(r)) === N); if (at.some((r) => r.every((v) => v <= 0))) return N; if (N > 60) return -1;
      for (const r of at) for (const u of L) { const t = r.map((v, k) => Math.max(0, v - u.g[k])), k = key(t); if (!(best.get(k) <= N + u.c)) { best.set(k, N + u.c); q.push(t); } } q = q.filter((r) => best.get(key(r)) > N); }
  };
  let wrong = '', cover = true, tried = 0, miss = 0;
  for (let i = 0; i < 400; i++) {
    const L = Array.from({ length: 3 + rnd(6) }, () => ({ c: rnd(6) ? 1 : 2 + rnd(2), g: Array.from({ length: 5 }, (_, k) => k < 3 && rnd(3) ? 1 + rnd(7) : 0) })), need = [rnd(28), rnd(28), rnd(20), 0, 0], r = P.solve(L, need);
    if (r.miss) { miss++; if (!r.miss.every((k) => need[k] && L.every((u) => !u.g[k]))) wrong = 'miss'; continue; }
    tried++; const b = brute(L, need); if (b !== r.n || r.take.reduce((s, [j, c]) => s + L[j].c * c, 0) !== r.n || r.lp > r.n + 1e-6) wrong = wrong || JSON.stringify({ L, need, r, b });
    if (!need.every((v, k) => r.take.reduce((s, [j, c]) => s + L[j].g[k] * c, 0) >= v)) cover = false;
  }
  push('② 隨機小題目：次數＝把所有組合走一遍的最少', !wrong, wrong.slice(0, 200) || tried + ' 題'); push('  照它列的做，每一種都夠；給不出來的說得出是哪一種', cover && miss > 0);
}
{
  const fails = [], t0 = Date.now(); let steps = 0, unsure = 0, gap = 0; const by = new Map(D.missions.map((m) => [m[0], m]));
  for (const star of [[3, 3, 3, 3, 0, 0], [3, 3, 3, 3, 3, 3], [2, 2, 2, 2, 0, 0], [0, 0, 1, 3, 2, 3]]) for (const when of [0, 1]) for (const a of ['CRP', 'WVR', 'MIN', 'FSH']) for (const lead of [0, 3]) {
    const at = Object.fromEntries(JOBS.slice(-4, -4 + lead).map((x) => [x, 14])); if (at[a]) continue;
    const S = S0({ star, when, at }), r = P.route(D, S, a, 14); let cur = P.held(D, S, a), stage = 1; if (r.miss) { fails.push(a + ' 缺'); continue; }
    for (const s of r.steps) { steps++; if (!s.sure) unsure++; gap = Math.max(gap, s.n - Math.ceil(s.lp - 1e-7)); let did = 0; const pct = lead ? 100 : 0;
      for (const [u, c] of s.take) for (let i = 0; i < c; i++) for (const id of u.ids) { const m = by.get(id), k = star[m[2] - 1]; did++; if (!k || (m[3] && !when)) fails.push('接了沒選的 ' + id); if (id !== u.ids[u.ids.length - 1] && k !== 3) fails.push('連續的前一個不是金星 ' + id);
        for (const [j, t, q] of m[6]) if (JOBS[j] === a && D.kinds[t].cap[stage - 1]) cur[t] += Math.floor(q * D.star[k - 1] * (100 + pct) / 100); }
      if (did !== s.n) fails.push('次數 ' + did + '≠' + s.n); if (!D.kinds.every((x, k) => cur[k] >= x.req[stage])) fails.push(a + ' 升不到 ' + (stage + 1)); stage++; cur = cur.map((v, k) => Math.min(v, D.kinds[k].cap[stage - 1])); }
    if (stage !== 14 || r.n !== r.steps.reduce((x, s) => x + s.n, 0)) fails.push(a + ' 沒到頂');
  }
  push('③ 照列出來的任務一個一個做，每一階都升得上去', !fails.length, fails.slice(0, 4).join('、') || steps + ' 階');
  push('  和下界最多差 1 個，算得也快', gap <= 1 && Date.now() - t0 < 5000, `${steps - unsure}/${steps} 階證明過是最少`);
  const L = P.choices(D, S0({ star: [3, 3, 3, 3, 3, 3] }), 0), chain = L.find((u) => u.c === 3), noGold = P.choices(D, S0({ star: [3, 3, 3, 2, 3, 3] }), 0);
  push('  連續任務整串算，前面那幾個選了不拿金星就不會出現', chain.ids.length === 3 && chain.q.length === 3 && by.get(chain.ids[2])[4] === chain.ids[1] && !noGold.some((u) => u.ids.slice(0, -1).some((id) => by.get(id)[2] === 4)));
  push('  還拿不到的那種算 0', P.gain(L.find((u) => u.q[0][3]), 0, D.kinds.map((k) => k.cap[4] > 0))[3] === 0);
  const low = P.route(D, S0(), 'BSM', 14, { level: 42 });
  push('  等級不夠的難度不會排：Lv42 第一階只有 D 階，後面照工具要求的等級放寬', low.steps[0].take.every(([u]) => u.m[2] === 1) && low.steps.every((s, i) => s.list.every((u) => P.LV[u.m[2] - 1] <= (i ? Math.max(42, D.lv[i]) : 42))) && !low.miss);
  const far = P.route(D, S0({ star: [3, 3, 0, 0, 0, 0] }), 'CRP', 9);
  push('  只做 D、C 階：到 v0.8 就拿不到第四種，說得出來', far.at === 8 && far.miss.join() === '3' && far.steps.length === 6);
  const h = P.held(D, S0({ at: { MIN: 5 }, have: { MIN: [99999, 5, 600, 50, 9] } }), 'MIN');
  push('  手上的資料：不會少於升到這把要的、不會超過上限', h.join() === [D.kinds[0].cap[4], D.kinds[1].req[4], 600, 0, 0].join(), h.join());
}

// ── ④ 一把一把做的順序 ─────────────────────────────────
{
  const perm = (l) => l.length < 2 ? [l] : l.flatMap((x, i) => perm([...l.slice(0, i), ...l.slice(i + 1)]).map((r) => [x, ...r]));
  const bads = [];
  for (const [at, off, top] of [[{ CRP: 4, MIN: 7, FSH: 2, CUL: 8 }, ['ARM', 'GSM', 'LTW', 'WVR', 'BTN'], 9], [{ CRP: 9, BSM: 14, MIN: 11, FSH: 9, CUL: 12 }, ['ARM', 'GSM', 'LTW', 'WVR', 'BTN'], 14], [{ CRP: 9, MIN: 9, BTN: 9 }, ['GSM', 'LTW', 'WVR'], 9]]) {
    const S = S0({ at, off: Object.fromEntries(off.map((x) => [x, 1])) }), q = P.queue(D, S, top), done = P.bonusOf(D, S, top).n, from = top === 9 ? 1 : 9, memo = {};
    const cost = (a, pct) => memo[a + pct] ??= P.route(D, S, a, top, { pct, from: P.stage(S, a) >= from ? null : [from, D.kinds.map((k) => k.req[from - 1])] }).n;
    const best = Math.min(...perm(q.order.map((o) => o.a)).map((l) => l.reduce((s, a, i) => s + cost(a, D.bonus[Math.min(done + i, 5)]), 0)));
    if (q.n > best + 1 || q.order.some((o) => off.includes(o.a) || P.stage(S, o.a) >= top) || q.n > q.flat) bads.push(top + '：' + q.n + ' vs ' + best);
  }
  push('④ 一把一把做的順序：和所有排列裡最省的最多差 1 個（取整）', !bads.length, bads.join('；'));
  const q = P.queue(D, S0(), 9);
  push('  加成是做完 1、3、5 把變多：每一把用的加成', q.order.map((o) => o.pct).join() === '0,50,50,100,100,150,150,150,150,150,150' && q.n < q.flat * 0.6, q.n + ' 個，每把輪流做 ' + q.flat);
  const b = (at, t) => P.bonusOf(D, S0({ at }), t).pct;
  push('  初級和中級分開算：做完宇宙工具不會讓中級變快', b({ CRP: 9 }, 5) === 50 && b({ CRP: 9 }, 10) === 0 && b({ CRP: 14 }, 10) === 50 && b({ CRP: 14, MIN: 9, FSH: 9 }, 9) === 100);
}

// ── ⑤ 畫面 ──────────────────────────────────────────
const LIBS = ['toast', 'official-terms', 'my-jobs'].map((f) => read('assets/js/' + f + '.js')), HTML = read('tools/cosmic-tools/index.html').replace(/<link[^>]*>/g, '').replace(/<script[\s\S]*?<\/script>/g, '');
let no = 0;
async function open(ls = {}, qs = '') {
  const w = new JSDOM(HTML, { url: 'https://x.test/tools/cosmic-tools/' + qs, runScripts: 'outside-only' }).window, $ = (s) => w.document.querySelector(s);
  for (const k in ls) w.localStorage.setItem(k, typeof ls[k] === 'string' ? ls[k] : JSON.stringify(ls[k]));
  w.fetch = async (u) => ({ ok: true, status: 200, json: async () => J(u.split('/data/')[1]) });
  for (const s of LIBS) w.eval(s);
  const toasts = []; w.Toast = { show: (t) => toasts.push(t) };
  for (const k of ['window', 'document', 'localStorage', 'fetch', 'location', 'Event']) globalThis[k] = k === 'window' ? w : w[k];
  await import('../tools/cosmic-tools/cosmic-tools.js?' + ++no); await tick(25);
  const fire = (el, ev) => el.dispatchEvent(new w.Event(ev, { bubbles: true }));
  return { w, $, toasts, text: (s) => $(s).textContent, get: () => JSON.parse(w.localStorage.getItem(P.LS) || 'null'), raw: (k) => w.localStorage.getItem(k), set: (s, v) => { const e = $(s); e.value = v; fire(e, 'input'); fire(e, 'change'); }, check: (s, v) => { $(s).checked = v; fire($(s), 'change'); }, click: (s) => $(s).click() };
}
{
  const p = await open(), r = P.route(D, S0(), 'CRP', 2);
  push('⑤ 第一次來：木工師 v0.1，只問一種資料', p.$('#jobs [aria-pressed="true"]').dataset.job === 'CRP' && p.$('#at').value === '1' && p.w.document.querySelectorAll('[data-have]').length === 1 && p.text('.big').includes('還要 ' + r.n + ' 個任務'), p.text('.big'));
  push('  打開頁面不會存東西', p.raw(P.LS) === null && p.raw('ffxiv_job_quests') === null);
  push('  任務清單＝算法排的，第一個是 100%', p.$('#rank tbody tr .rm-m').textContent === '100%' && p.text('#take .nm').includes(r.steps[0].take[0][0].m[1]));
  const odd = [], eng = [];
  for (const a of JOBS) { p.click('[data-job="' + a + '"]'); for (let s = 1; s <= 14; s++) { p.set('#at', s); const t = p.w.document.querySelector('.wrap').textContent; if (/undefined|NaN|null|Infinity|\[object/.test(t)) odd.push(a + s); const e = t.replace(/ET |Lv|v\d\.\d|渴望灣 X|Y\d|X\d/g, '').match(/[A-Za-z]{3,}/); if (e) eng.push(e[0]); if (s < 14 && (!/還要 \d+ 個任務/.test(p.text('.big')) || p.w.document.querySelectorAll('[data-have]').length !== D.kinds.filter((k) => k.cap[s - 1]).length)) odd.push(a + s + '?'); } }
  push('  11 職 × 14 把都畫得出來，沒有漏掉的值和英文', !odd.length && !eng.length, odd.concat(eng).slice(0, 5).join('、'));
  push('  最高一階寫「做完了」，不再列任務', p.text('.big') === '做完了' && p.$('#rank').hidden);
  push('  網址跟著職業', /job=FSH/.test(p.w.location.search));
}
{
  const p = await open({ [P.LS]: { v: 1, at: { CRP: 3 } } });
  p.set('[data-have="0"]', 620); push('填手上的資料：還差的跟著變', p.get().have.CRP[0] === 620 && /Ⅰ 80/.test(p.text('#next')), p.text('#next .line').slice(0, 30));
  p.set('[data-have="0"]', 99999); push('  超過上限的改成上限，並且講出來', p.$('[data-have="0"]').value === '1000' && /最多存 1000/.test(p.toasts.join()));
  p.set('[data-have="0"]', 3); push('  少於換這把要的也一樣', p.$('[data-have="0"]').value === '500' && /至少要 500/.test(p.toasts.join()));
  p.set('[data-have="0"]', 900); p.click('#up');
  push('  按「已經升到」：換下一把，資料留著、缺的補到剛好', p.get().at.CRP === 4 && p.get().have.CRP[0] === 900 && p.get().have.CRP[1] === 300 && p.$('#at').value === '4' && /v0\.4/.test(p.text('[data-job="CRP"]')));
  const before = p.text('#all .order'); p.set('[data-stage="MIN"]', 9); push('  下面那張表改別的職業：加成和順序跟著變，正在看的職業不換', p.get().at.MIN === 9 && p.text('#all .order') !== before && /\+50%/.test(p.text('#next')) && p.$('#jobs [aria-pressed="true"]').dataset.job === 'CRP');
  p.check('[data-off="BTN"]', false); push('  不打算做的不算進去', p.get().off.BTN === 1 && !/園藝師/.test(p.text('#all .order')) && /—/.test(p.$('#all tr.off').textContent));
  p.set('[data-star="3"]', 0); p.set('[data-star="2"]', 0); p.set('#at', 8); push('  選的難度拿不到：講出是哪一種，不列次數', /拿不到 木工宇宙資料Ⅳ/.test(p.text('#next')) && /多選一些/.test(p.text('#next')) && p.$('#rank').hidden);
  p.set('[data-star="2"]', 3); p.set('#planet', 2); push('  只做法恩娜：清單裡沒有渴望灣的', p.text('#rank').includes('行星法恩娜') && !p.text('#rank').includes('渴望灣'));
  p.set('#planet', 0); push('  預設不列限時段、限天氣的，勾了才有', !/出現/.test(p.text('#rank'))); p.set('[data-star="4"]', 3); p.set('[data-star="5"]', 3); p.check('#when', true); if (p.$('#more')) p.click('#more'); push('  　勾了之後寫得出什麼時候', /只在/.test(p.text('#rank')) && /連續 [23] 個：/.test(p.text('#rank')));
  const q = await open({ [P.LS]: p.raw(P.LS) }); push('  重新打開：選過的都在', q.$('#at').value === '8' && q.$('[data-star="4"]').value === '3' && q.$('#when').checked && !q.$('[data-off="BTN"]').checked);
}
{
  const jq = 'ffxiv_job_quests', p = await open({ [jq]: { lv: { MIN: 62, CRP: 100 }, rec: ['MIN'] } });
  push('等級跟著全站記錄的：開最近用的採掘師 Lv62', p.$('#lv').value === '62' && p.$('#jobs [aria-pressed="true"]').dataset.job === 'MIN' && /是你記錄的等級/.test(p.text('#mine')));
  push('  Lv62 不會叫人接 B 階', ![...p.w.document.querySelectorAll('#take .tag, #rank .tag')].some((t) => /^[AB]/.test(t.textContent)));
  p.set('#lv', 95); push('  試別的等級不會改到記錄', JSON.parse(p.raw(jq)).lv.MIN === 62 && p.w.document.querySelectorAll('#mine button').length === 2);
  p.click('#mine [data-mj="set"]'); push('  按了才記', JSON.parse(p.raw(jq)).lv.MIN === 95);
  p.click('[data-job="CRP"]'); push('  換職業，等級跟著換', p.$('#lv').value === '100' && JSON.parse(p.raw(jq)).rec[0] === 'CRP');
  const lo = await open({ [jq]: { lv: { BSM: 60 } }, [P.LS]: { v: 1, at: { BSM: 7 } } }, '?job=BSM'); push('  等級不夠才湊不齊的，寫要幾級', /Lv60 還接不到/.test(lo.text('#next')) && /B階要 Lv90/.test(lo.text('#next')), lo.text('#next .line'));
}
{
  const p = await open({ [P.LS]: '{壞掉' }); p.set('#at', 5); push('存檔讀不出來：講出來，也不蓋掉', !p.$('#bad').hidden && p.raw(P.LS) === '{壞掉');
  const q = await open({ [P.LS]: { at: { CRP: 99, XXX: 3, MIN: 'x' }, have: { CRP: 'a' }, star: [9, -1, 3], planet: 7, job: 'ZZZ' } }); push('  內容怪的存檔照樣打得開', q.$('#at').value === '14' && q.$('#planet').value === '2' && q.$('[data-star="0"]').value === '3');
  const id = D.jobs[9][2][10], o = await open({}, '?id=' + id), b = await open({ [P.LS]: { at: {}, job: 'CUL' } }, '?job=ALC'); push('  ?id= 切到那把的職業、不改手上是哪一把；?job= 優先於上次看的', o.$('#jobs [aria-pressed="true"]').dataset.job === 'BTN' && o.$('#at').value === '1' && b.$('#jobs [aria-pressed="true"]').dataset.job === 'ALC');
  const s = await open(); s.w.localStorage.setItem(P.LS, JSON.stringify({ at: { CRP: 6 } })); s.w.dispatchEvent(new s.w.StorageEvent('storage', { key: P.LS })); push('  別的分頁改了，這裡跟上', s.$('#at').value === '6');
}
{
  const nav = read('assets/js/nav.js'), home = read('index.html'), cl = read('assets/js/cross-links.js');
  push('⑥ 登記在 nav、首頁、跨頁連結', nav.includes("'tools/cosmic-tools/'") && home.includes('href="tools/cosmic-tools/"') && cl.includes("'tools/cosmic-tools/?job='") && cl.includes("'tools/cosmic-tools/?id='"));
  push('  頁面講清楚哪些是玩家整理的、數字是最順的情況', /星級倍率與加成參考/.test(read('tools/cosmic-tools/index.html')) && /任務板是隨機的/.test(read('tools/cosmic-tools/index.html')));
  push('  NPC 的位置和 npcs.json 相同', (J('npcs.json').data || []).some((x) => x.name === D.npc[0] && x.coords?.mapId === D.npc[2] && x.coords.x === D.npc[3]));
}
console.log(bad ? `\n✗ ${bad}/${n} 項失敗` : `\n全部 ${n} 項通過`); process.exit(bad ? 1 : 0);
