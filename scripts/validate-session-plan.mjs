// validate-session-plan.mjs — 上線行程表回歸（jsdom）。改完 tools/session-plan/、assets/js/ics.js、assets/js/my-targets.js、
// assets/js/window-calc.js，或重建 fishes／fishing-spots／gathering 之後必跑。
//
// 這頁最容易安靜壞掉的地方：
//   · 「哪幾天遇得到」算錯畫面上看不出來——這裡另外用「每 10 秒看一次天氣和時間」的笨方法算一遍來比，不拿同一支程式比自己。
//   · 上線時間跨過午夜：現在是凌晨 00:30 的話，要排的是昨晚開始的那一段，不是今天晚上。
//   · 行事曆的時間和畫面上寫的要是同一個。
//
//   node scripts/validate-session-plan.mjs

process.env.TZ = 'Asia/Taipei';                                     // CI 是 UTC；要在用到 Date 之前設
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

let JSDOM;
try { ({ JSDOM } = await import('./lib/jsdom.mjs')); } catch { console.error('需要 jsdom：npm i jsdom --no-save'); process.exit(2); }
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const results = [], push = (n, ok, d = '') => results.push([n, !!ok, d]);
const tick = (n = 0) => new Promise((r) => setTimeout(r, n));
const T = (s) => new Date(s + ':00+08:00').getTime(), MIN = 60000;

const P = await import('../tools/session-plan/plan.js');
push('（時區設成台北）', new Date(T('2026-12-28T20:00')).getHours() === 20);

/* ① 設定的清洗 */
{
  const d = P.cleanCfg(null);
  push('① 沒存過＝平日 20:00 到半夜、假日 14:00 到半夜，每個 10 分鐘', d.wk.join() === '1200,0' && d.we.join() === '840,0' && d.stay === 10 && d.mine && !d.log && d.rare === null);
  const c = P.cleanCfg({ wk: [1201, 0], we: null, stay: 7, rare: 'x', mine: 0, log: 1, day: { '2026-12-28': [60, 120], x: [0, 30], '2026-12-29': null, '2026-12-30': 'y' }, skip: { '2026-12-28': ['a', 'a', 3], bad: ['b'], '2026-12-29': [] } });
  push('  不認得的值退回預設；「不上線」留著', c.wk.join() === '1200,0' && c.we === null && c.stay === 10 && c.rare === null && c.log === false && JSON.stringify(c.day) === '{"2026-12-28":[60,120],"2026-12-29":null}' && JSON.stringify(c.skip) === '{"2026-12-28":["a"]}', JSON.stringify(c));
  push('  陣列、字串、數字都不當設定', [[], 'x', 3].every((x) => JSON.stringify(P.cleanCfg(x)) === JSON.stringify(d)));
}

/* ② 哪幾天、幾點到幾點 */
{
  const cfg = P.cleanCfg({ wk: [1200, 120], day: { '2026-12-30': null, '2026-12-31': [0, 0] } });
  const a = P.sessionsOf(cfg, T('2026-12-28T12:00'));                // 週一中午
  push('② 從今天起 14 天', a.length === 14 && a[0].id === '2026-12-28' && a[13].id === '2027-01-10', a.length + ' ' + a[0].id);
  push('  平日跨過午夜：20:00 到隔天 02:00', a[0].s === T('2026-12-28T20:00') && a[0].e === T('2026-12-29T02:00') && a[0].live);
  push('  週六、週日用假日的時間', a.filter((x) => x.dow % 6 === 0).length === 4 && a.filter((x) => x.dow % 6 === 0).every((x) => new Date(x.s).getHours() === 14 && x.e - x.s === 10 * 3600000));
  push('  單獨改過的那天用自己的；結束＝開始就是整整 24 小時', a[2].span === null && !a[2].live && a[2].own && a[3].e - a[3].s === 864e5);
  const b = P.sessionsOf(cfg, T('2026-12-29T00:30'));
  push('  凌晨 00:30：昨晚那段還沒完，排在最前面', b[0].id === '2026-12-28' && b[0].live && b[1].id === '2026-12-29' && b.length === 15);
  const c = P.sessionsOf(cfg, T('2026-12-29T02:00'));
  push('  那一段結束之後就不列了', c[0].id === '2026-12-29' && c.length === 14);
  const e = P.sessionsOf(P.cleanCfg({ wk: [480, 600] }), T('2026-12-28T12:00'));
  push('  今天的時間已經過了：還列著，但標成過了', e[0].id === '2026-12-28' && !e[0].live && !!e[0].span);
}

// ── 假的瀏覽器：Node 載入模組，window／document 掛成全域；時間固定在週二晚上 20:05 ──
const NOW = T('2026-12-29T20:05'), RealDate = Date; let shift = NOW - RealDate.now();
class FakeDate extends RealDate { constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + shift); } static now() { return RealDate.now() + shift; } }
globalThis.Date = FakeDate;
const HTML = read('tools/session-plan/index.html');
const dom = new JSDOM(HTML.replace(/<script[^>]*src="[^"]*"[^>]*><\/script>/g, ''), { runScripts: 'outside-only', url: 'https://seagod99.github.io/tools/session-plan/', pretendToBeVisual: true });
const { window } = dom, doc = window.document, LS = window.localStorage, got = [];
Object.assign(globalThis, { window, document: doc, localStorage: LS, location: window.location });
const every = []; globalThis.setInterval = (f, ms) => { every.push([f, ms]); return 0; };
globalThis.fetch = window.fetch = async (u) => { const p = String(u).replace(/^(\.\.\/)+/, ''); got.push(p); return { ok: true, json: async () => JSON.parse(read(p)), text: async () => read(p) }; };
window.eval(read('assets/js/patch-gate.js')); globalThis.PatchGate = window.PatchGate;
window.eval(read('assets/js/ics.js'));
const { nextWindows } = await import('../assets/js/window-calc.js');
const EZ = await import('../assets/js/eorzea-weather.js');
const { loadTargets } = await import('../assets/js/my-targets.js');
const FISH = JSON.parse(read('data/fishes.json')).data, SPOT = new Map(JSON.parse(read('data/fishing-spots.json')).data.map((s) => [s.id, s]));

/* ③ 遇得到幾天：和笨方法比 */
let ALL;
{
  LS.setItem('ffxiv_fishing_owned', JSON.stringify([8752, 7948]));
  LS.setItem('ffxiv_fishing_targets', JSON.stringify([24993]));
  const its = await loadTargets({ explog: false, openFish: true });
  push('③ 連沒標記的限時魚一起給，自己標的分得出來', its.length > 350 && its.filter((i) => i.mine).map((i) => i.key).join() === 'fish:24993', its.length + ' 種');
  push('  已經釣到的不給', !its.some((i) => i.key === 'fish:7948'));
  const few = await loadTargets({ explog: false });
  push('  沒要求的話（「現在能做什麼」、浮動小窗）照舊只給標記過的', few.length === 1 && few[0].key === 'fish:24993', few.map((i) => i.key).join());
  LS.clear();
  ALL = await loadTargets({ explog: false, openFish: true });
  const cfg = P.cleanCfg(null), ses = P.sessionsOf(cfg, NOW), wins = ALL.map((it) => ({ it, wins: nextWindows(it.spec, NOW, { max: 5000, horizon: 950 }) }));
  const rows = P.analyse(wins, ses, NOW, 10);
  const pick = [...rows.filter((r) => r.n <= P.RARE).slice(0, 26), ...rows.filter((r) => r.n > P.RARE).filter((_, i) => i % 40 === 0)];
  let bad = [], seen = 0;
  const F = new Map(FISH.map((f) => [f.itemId, f]));
  for (const r of pick) {
    const f = F.get(+r.it.key.slice(5)), map = SPOT.get(f.spotId)?.coords?.mapId, wk = EZ.weatherKeys(f.weatherSet), pk = EZ.weatherKeys(f.previousWeatherSet);
    const on = (t) => {                                               // 規則直接照資料寫：ET 幾點、現在的天氣、前一段的天氣
      const h = (t * (3600 / 175) / 3600000) % 24, inH = f.startHour === f.endHour ? true : f.startHour < f.endHour ? h >= f.startHour && h < f.endHour : h >= f.startHour || h < f.endHour;
      return inH && (!wk.length || wk.includes(EZ.getWeatherAt(map, t))) && (!pk.length || pk.includes(EZ.getWeatherAt(map, t - 1400000)));
    };
    for (const x of ses) {
      let run = 0; const lens = [];
      for (let t = Math.max(x.s, NOW) + 5000; t < x.e; t += 10000) { if (on(t)) run += 10000; else if (run) { lens.push(run); run = 0; } }
      if (run) lens.push(run);
      const mine = (r.days[x.id] || []).map((o) => o.b - o.a), big = lens.filter((l) => l >= 11 * MIN), short = lens.filter((l) => l < 9 * MIN);
      seen += mine.length;
      // 夠長的每一段都要在；列出來的每一段笨方法也看得到、長度差不到 20 秒
      if (big.some((l) => !mine.some((m) => Math.abs(m - l) <= 20000)) || mine.some((m) => !lens.some((l) => Math.abs(m - l) <= 20000))) bad.push(f.name + ' ' + x.id + ' ' + lens.map((l) => l / 1000) + '｜' + mine.map((l) => l / 1000) + (short.length ? '' : ''));
    }
  }
  push(`  ${pick.length} 種魚 × 14 天，和每 10 秒看一次天氣的結果相同（${seen} 段）`, pick.length > 30 && seen > 100 && !bad.length, bad.slice(0, 5).join('\n     '));
  const w = [{ ws: 0, we: 23 * MIN }], S = (s, e) => ({ s: s * MIN, e: e * MIN });
  push('  剛上線就只剩 3 分鐘、下線前才開 3 分鐘的不算', !P.opensIn(w, S(20, 200), 0, 10).length && !P.opensIn(w, S(-60, 3), -60 * MIN, 10).length && P.opensIn(w, S(13, 200), 0, 10).length === 1);
  push('  窗本來就短的，整個窗都在才算', P.opensIn([{ ws: 0, we: 1.5 * MIN }], S(-5, 60), -5 * MIN, 10).length === 1 && !P.opensIn([{ ws: 0, we: 1.5 * MIN }], S(0.5, 60), 0, 10).length);
  push('  正在等的那一個，剩 4 分鐘時還在表上', P.opensIn(w, S(-60, 200), 19 * MIN, 10)[0]?.a === 19 * MIN && !P.opensIn(w, S(-60, 200), 22.5 * MIN, 10).length);

  /* ④ 順序 */
  let clash = 0, outside = 0, twice = 0, could = 0, lost = 0, n = 0;
  for (const stay of P.STAYS) {
    const rs = P.analyse(wins, ses, NOW, stay);
    for (const x of ses) for (const cap of [1, 3, 8]) {
      const L = rs.filter((r) => r.n && r.n <= cap && r.days[x.id]), g = P.schedule(L, x.id, stay); n++;
      for (let i = 1; i < g.rows.length; i++) if (g.rows[i].at < g.rows[i - 1].end) clash++;
      for (const p of g.rows) if (p.at < p.o.a || p.end > p.o.b || p.end - p.at < Math.min(stay * MIN, p.o.b - p.o.a) - 1) outside++;
      if (new Set([...g.rows.map((p) => p.r), ...g.left]).size !== L.length || g.rows.length + g.left.length !== L.length) twice++;
      for (const r of g.left) for (const o of r.days[x.id]) {           // 說排不下的，真的每一段空檔都塞不進去
        const need = Math.min(stay * MIN, o.b - o.a); let t = o.a; for (const p of g.rows) if (t < p.end && t + need > p.at) t = p.end;
        if (t + need <= o.b) could++;
      }
      const solo = P.schedule(L.filter((r) => r.n === 1), x.id, stay).rows.length; if (g.rows.filter((p) => p.r.n === 1).length < solo) lost++;
    }
  }
  push(`④ 排好的彼此不撞、都在開窗時間內、每個只排一次（${n} 種情況）`, !clash && !outside && !twice, [clash, outside, twice].join());
  push('  說「排不下」的，真的沒有空檔放得下', could === 0, could + ' 個其實放得下');
  push('  只有這天遇得到的，不會被常遇得到的擠掉', lost === 0, lost + ' 次');
  const o = (a, b) => ({ ws: a * MIN, we: b * MIN, a: a * MIN, b: b * MIN }), mk = (key, n2, ...os) => ({ it: { key }, n: n2, days: { d: os } });
  const g1 = P.schedule([mk('common', 9, o(0, 12), o(60, 72)), mk('rare', 1, o(5, 17))], 'd', 10);
  push('  少見的先挑，常見的改到後面那一窗', g1.rows.map((p) => p.r.it.key + p.at / MIN).join() === 'rare5,common60', g1.rows.map((p) => p.r.it.key + p.at / MIN).join());
  const g2 = P.schedule([mk('a', 1, o(0, 30)), mk('b', 2, o(0, 11))], 'd', 10);
  push('  放不下的補排一輪：換個先後兩個都排得進去', g2.rows.map((p) => p.r.it.key + p.at / MIN).join() === 'b0,a10' && !g2.left.length, JSON.stringify(g2.rows.map((p) => p.r.it.key + p.at / MIN)));
  const g3 = P.schedule([{ it: { key: 'x' }, n: 9, days: { d: [{ ws: -9 * MIN, we: 3 * MIN, a: 0, b: 3 * MIN }, o(30, 42)] } }], 'd', 10);
  push('  快關了的不挑，挑後面完整的', g3.rows[0].at === 30 * MIN, g3.rows[0].at / MIN);
}

/* ⑤ 頁面：什麼都沒標記過的人 */
const $ = (s) => doc.querySelector(s), $$ = (s) => [...doc.querySelectorAll(s)];
const change = async (el, v) => { if (typeof v === 'boolean') el.checked = v; else el.value = v; el.dispatchEvent(new window.Event('change', { bubbles: true })); await tick(10); };
const click = async (el) => { el.click(); await tick(10); };
const until = async (f) => { for (let i = 0; i < 150 && !f(); i++) await tick(20); return f(); };
const cfgOf = () => JSON.parse(LS.getItem('ffxiv_session_plan'));
const names = () => $$('#plan .p .nm').map((a) => a.textContent);
const files = []; window.URL.createObjectURL = (b) => { files.push(b); return 'blob:x'; }; window.URL.revokeObjectURL = () => {};
window.HTMLAnchorElement.prototype.click = function () { if (this.download) files.at(-1).file = this.download; };
const textOf = (b) => new Promise((r) => { const f = new window.FileReader(); f.onload = () => r(f.result); f.readAsText(b); });
LS.clear(); LS.setItem('ffxiv_session_plan', '{"wk":[1200,'); got.length = 0;
await import('../tools/session-plan/session-plan.js');
await until(() => $('#plan .p'));
{
  push('⑤ 設定壞掉照樣開得起來', $$('.day').length === 14 && $('#dayName').textContent === '12/29（二）20:00 到 隔天 00:00', $('#dayName').textContent);
  push('  沒標記過任何東西：預設列還沒釣到的少見魚', $('[data-c="rare"]').checked && $$('#plan .p').length > 0 && $$('#plan .p .kd').every((k) => /還沒釣到/.test(k.textContent)), names().join('、'));
  push('  探索筆記沒勾就不載', !got.includes('data/exploration-log.json'));
  push('  順序照時間、時間都在上線時段裡', (() => { const t = $$('#plan .p .t').map((x) => x.textContent); return t.every((x) => x === '現在' || /^2[0-3]:[0-5]\d$/.test(x)) && t.join() === [...t].sort((a, b) => (a === '現在' ? -1 : b === '現在' ? 1 : a < b ? -1 : 1)).join(); })(), $$('#plan .p .t').map((x) => x.textContent).join());
  push('  餌和魚識要先釣的都是小卡連結', $$('#plan .p a[href*="tools/market/?item="]').length > 0 && ALL.filter((i) => i.pre && i.pre.length).length > 10 && ALL.every((i) => (i.pre || []).every(([id, nm, c]) => id > 0 && /[一-鿿]/.test(nm) && c > 0)));
  push('  魚名連到釣魚頁那一條', $$('#plan .p .nm').every((a) => /tools\/fishing\/\?id=\d+$/.test(a.href)));
  push('  少見的清單：遇得到的照日期、遇不到的寫最近一次', $$('#rare .rl').length === 2 && $$('#rare .nv + .rl .ocs').every((x) => /最近一次/.test(x.textContent)), $$('#rare h2').map((h) => h.textContent).join('｜'));
  const total = +/（(\d+)）/.exec($('#rare h2').textContent)[1];
  push('  先列 20 個，按了全部列出來', $$('#rare .rl')[0].children.length === 20 && total > 20, total);
  await click($('[data-act="all"]'));
  push('  ', $$('#rare .rl')[0].children.length === total && !$('[data-act="all"]') && doc.activeElement.classList.contains('nm'));
  const days = $$('.day .n').map((x) => +x.textContent || 0), byDay = new Array(14).fill(0);
  $$('#rare .rl')[0].querySelectorAll('li').forEach((li) => new Set([...li.querySelectorAll('.oc')].map((a) => a.textContent.split('（')[0])).forEach((d) => { const i = $$('.day').findIndex((b) => { const m = /(\d+) 月 (\d+) 日/.exec(b.getAttribute('aria-label')); return m[1] + '/' + m[2] === d; }); if (i >= 0) byDay[i]++; }));
  push('  日期下面的數字＝少見清單裡那天有幾個', days.join() === byDay.join() && days.some((x) => x > 5), days.join() + ' ｜ ' + byDay.join());
}
/* ⑥ 行事曆 */
{
  await click($('[data-act="ics"]'));
  const t = await textOf(files.at(-1)), ev = t.split('BEGIN:VEVENT').slice(1), un = t.replace(/\r\n /g, '');
  push('⑥ 行事曆檔的筆數＝這天排的筆數', ev.length === $$('#plan .p').length && files.at(-1).file === 'FF14 12-29 行程.ics', ev.length + ' ' + files.at(-1).file);
  const st = [...un.matchAll(/DTSTART:(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/g)].map((m) => P.clock(RealDate.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]))), shown = $$('#plan .p .t').map((x) => x.textContent);
  push('  開始時間＝畫面上寫的', st.length > 0 && st.every((x, i) => shown[i] === '現在' || shown[i] === x), st.join() + '｜' + shown.join());
  push('  標題是那條魚，附地點和回到本站的網址', [...un.matchAll(/SUMMARY:FF14 釣魚：(.+)/g)].map((m) => m[1].trim()).join() === names().join() && /LOCATION:.+X:/.test(un) && /https:\/\/seagod99\.github\.io\/tools\/fishing\/\?id=/.test(un));
  push('  每行不超過 75 個位元組、用 CRLF、折行沒切壞字', t.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75) && !/[^\r]\n/.test(t) && !t.includes('�') && t.endsWith('END:VCALENDAR\r\n'));
  const u = [...t.matchAll(/UID:(\S+)/g)].map((m) => m[1]);
  push('  每筆的編號不重複，而且重匯一次相同', new Set(u).size === u.length && (await (async () => { await click($('[data-act="ics"]')); return [...(await textOf(files.at(-1))).matchAll(/UID:(\S+)/g)].map((m) => m[1]).join() === u.join(); })()));
  await click($('[data-act="icsRare"]'));
  push('  少見的全部存：筆數＝畫面上的時間數', (await textOf(files.at(-1))).split('BEGIN:VEVENT').length - 1 === $$('#rare .rl')[0].querySelectorAll('.oc').length);
  const bad = $$('#rare .oc').filter((a) => { const q = new URL(a.href).searchParams, m = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z\/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/.exec(q.get('dates')); if (!m) return true; const s = RealDate.UTC(m[1], m[2] - 1, m[3], m[4], m[5], m[6]), e = RealDate.UTC(m[7], m[8] - 1, m[9], m[10], m[11], m[12]); return a.textContent !== P.dateText(s) + P.clock(s) + '–' + P.clock(e) || e <= s || a.target !== '_blank' || !/noopener/.test(a.rel); });
  push('  Google 日曆連結的時間＝畫面上寫的', $$('#rare .oc').length > 40 && !bad.length, bad.slice(0, 3).map((a) => a.textContent + ' ' + a.href).join('\n'));
  const x = window.SGT_ics.text([{ uid: 'a', start: 0, end: 1000, title: '🎣'.repeat(40) + ';,\\', desc: 'a\nb', before: 120 }, { uid: 'b', start: 0, end: 1, title: 't', desc: '', before: 10 }], 'X', 0);
  push('  特殊字元跳脫、emoji 不會切一半、提醒寫法', !x.includes('�') && x.replace(/\r\n /g, '').includes('🎣'.repeat(40) + '\\;\\,\\\\') && x.includes('DESCRIPTION:a\\nb') && x.includes('TRIGGER:-PT2H') && x.includes('TRIGGER:-PT10M'));
}
/* ⑦ 操作 */
{
  const first = names()[0], key = $('#plan .x').dataset.skip;
  await click($('#plan .x'));
  push('⑦ 按 ✕：這天不排它，別天不受影響', !names().includes(first) && $('.cut').textContent.includes(first) && cfgOf().skip['2026-12-29'].join() === key && Object.keys(cfgOf().skip).length === 1);
  await click($('[data-act="unskip"]'));
  push('  放回來', names()[0] === first && !$('.cut') && !cfgOf().skip['2026-12-29']);
  await click($$('.day')[4]);
  push('  換一天：標題、清單都換', $('#dayName').textContent.startsWith('1/2（六）14:00') && $$('.day')[4].getAttribute('aria-pressed') === 'true' && $$('.day[aria-pressed="true"]').length === 1);
  await click($('[data-act="edit"]')); push('  改這天的時間：游標跳到選單', doc.activeElement.dataset.t === 'day:0');
  await change($('[data-t="day:0"]'), '1200');
  push('  只改這一天，存起來', cfgOf().day['2027-01-02'].join() === '1200,0' && cfgOf().we.join() === '840,0' && $('#dayName').textContent.startsWith('1/2（六）20:00') && $$('#plan .p .t').every((t) => /^2[0-3]:|^隔天/.test(t.textContent)));
  await change($('[data-t="day:0"]'), '');
  push('  設成不上線', cfgOf().day['2027-01-02'] === null && /這天不上線/.test($('#plan').textContent) && $('#acts').hidden && $$('.day')[4].classList.contains('off') && !$('[data-t="day:1"]'));
  await click($('[data-act="unday"]'));
  push('  改回平常的時間', !('2027-01-02' in cfgOf().day) && $('#dayName').textContent.startsWith('1/2（六）14:00'));
  await change($('[data-t="wk:1"]'), '120'); await click($$('.day')[0]);
  push('  下線時間改到凌晨兩點，標題寫隔天', cfgOf().wk.join() === '1200,120' && $('#dayName').textContent === '12/29（二）20:00 到 隔天 02:00');
  const expect = (stay) => { const now = Date.now(), ses = P.sessionsOf(P.cleanCfg(cfgOf()), now), rs = P.analyse(ALL.map((it) => ({ it, wins: nextWindows(it.spec, now, { max: 5000, horizon: 950 }) })), ses, now, stay); return P.schedule(rs.filter((x) => x.n <= P.RARE), ses[0].id, stay).rows.map((p) => p.r.it.name + (p.at <= now + MIN ? '現在' : P.clock(p.at, ses[0]))).join(); };
  const shown = () => $$('#plan .p').map((p) => p.querySelector('.nm').textContent + p.querySelector('.t').textContent).join(), at10 = shown();
  await change($('[data-s="stay"]'), '30');
  push('  每個抓的分鐘數改了就重排，畫面＝算出來的', at10 === expect(10) && cfgOf().stay === 30 && shown() === expect(30) && at10.length > 10, at10 + '\n     ' + expect(10));
  await change($('[data-s="stay"]'), '10');
  let copied = ''; window.SGT_copy = (t) => { copied = t; return Promise.resolve(true); };
  await click($('[data-act="copy"]'));
  push('  複製的文字：標題＋每一項，順序相同', copied.startsWith('【12/29（二）20:00 到 隔天 02:00】') && names().every((n, i, a) => copied.indexOf(n) >= 0 && (!i || copied.indexOf('　' + n) > copied.indexOf('　' + a[i - 1]))) && !/undefined|null|</.test(copied), copied.slice(0, 160));
}
/* ⑧ 有標記的人 */
{
  LS.clear(); LS.setItem('ffxiv_gathering_tracked', '[1014,1015]'); LS.setItem('ffxiv_weather_watch', JSON.stringify([{ zone: 15, w: ['clearSkies'] }])); LS.setItem('ffxiv_exploration_log_done', '[]');
  got.length = 0; window.dispatchEvent(new window.StorageEvent('storage', { key: null })); await until(() => $$('#plan .kd').some((k) => /追蹤節點/.test(k.textContent)));
  push('⑧ 有標記過東西的人：預設只排自己標的，不載魚的資料', !$('[data-c="rare"]').checked && $$('#plan .kd').every((k) => /追蹤節點|天氣目標/.test(k.textContent)) && !got.includes('data/fishes.json'), $$('#plan .kd').map((k) => k.textContent).join());
  await change($('[data-c="log"]'), true); await until(() => got.includes('data/exploration-log.json') && $$('#plan .kd').some((k) => /探索筆記/.test(k.textContent)));
  push('  勾了探索筆記才載、才排', $$('#plan .kd, #plan .lf').some((k) => /探索筆記|處未完成/.test(k.textContent)) && cfgOf().log === true);
  await change($('[data-c="mine"]'), false); await change($('[data-c="log"]'), false);
  push('  全部不勾：說要去哪裡標記', /沒有東西可以排/.test($('#plan').textContent) && $('#acts').hidden && $$('#plan .empty a').length === 4);
  await change($('[data-c="mine"]'), true);
  const f0 = names().length; LS.setItem('ffxiv_gathering_tracked', '[]'); window.dispatchEvent(new window.StorageEvent('storage', { key: 'ffxiv_gathering_tracked' })); await until(() => names().length < f0);
  push('  別的分頁取消追蹤，這裡跟著少', names().length < f0, f0 + ' → ' + names().length);
}
/* ⑨ 時間往前走 */
{
  const min = every.find((e) => e[1] === MIN); shift += 4 * 3600000 + 40 * MIN;        // 週三 00:45
  LS.clear(); LS.setItem('ffxiv_session_plan', JSON.stringify({ wk: [1200, 120], day: { '2026-12-01': [0, 60] }, skip: { '2026-12-01': ['x'] } })); window.dispatchEvent(new window.StorageEvent('storage', { key: null }));
  await until(() => $$('#plan .kd').some((k) => /還沒釣到/.test(k.textContent)) || /沒有會開/.test($('#plan').textContent)); min[0]();
  push('⑨ 過了午夜：昨晚那段還在最前面、還是選著它', $$('.day').length === 15 && $('#dayName').textContent.startsWith('12/29（二）') && $$('.day')[0].getAttribute('aria-pressed') === 'true', $('#dayName').textContent);
  push('  午夜之後的時間寫「隔天」', $$('#plan .p .t').every((t) => t.textContent === '現在' || /^隔天 0[01]:/.test(t.textContent)), $$('#plan .p .t').map((t) => t.textContent).join());
  await change($('[data-s="stay"]'), '5');
  push('  存檔時把過去的日子清掉', !cfgOf().day['2026-12-01'] && !cfgOf().skip['2026-12-01']);
  shift += 90 * MIN; min[0]();
  push('  那一段結束，換成今天', $$('.day').length === 14 && $('#dayName').textContent.startsWith('12/30（三）'), $('#dayName').textContent);
  const set = window.Storage.prototype.setItem; window.Storage.prototype.setItem = () => { throw new Error('quota'); };
  await change($('[data-s="stay"]'), '20'); window.Storage.prototype.setItem = set;
  push('  存不進去要講', /存不進去/.test($('#msg').textContent), $('#msg').textContent);
}
/* ⑩ 只有一份 */
{
  const walk = (d) => readdirSync(join(ROOT, d)).flatMap((f) => { const p = d + '/' + f; return statSync(join(ROOT, p)).isDirectory() ? (/配裝圖片|node_modules|data$/.test(f) ? [] : walk(p)) : /\.(js|html)$/.test(f) ? [p] : []; });
  const dup = ['assets/js', 'tools', 'collections', 'minions'].flatMap(walk).filter((p) => /BEGIN:V(CALENDAR|EVENT)/.test(read(p)));
  push('⑩ 產生行事曆檔的程式全站只有 ics.js', dup.join() === 'assets/js/ics.js', dup.join());
  push('  園藝頁有載它、也真的用它', /assets\/js\/ics\.js/.test(read('tools/gardening/index.html')) && /SGT_ics\.save\(/.test(read('tools/gardening/gardening.js')));
  const src = read('tools/session-plan/session-plan.js') + read('tools/session-plan/plan.js');
  push('  時間窗、天氣、目標都用共用的那一份', !/getWeatherAt|175|EORZEA/.test(src) && /my-targets\.js/.test(src) && /window-calc\.js/.test(src));
  push('  登記：nav、首頁；設定不跟著角色切換', /tools\/session-plan\//.test(read('assets/js/nav.js')) && /href="tools\/session-plan\/"[^>]*data-added=/.test(read('index.html')) && /ffxiv_session_plan:/.test(read('assets/js/profiles.js')));
}

let fail = 0;
for (const [n, ok, d] of results) { if (!ok) fail++; if (n.trim() || !ok) console.log((ok ? '✓ ' : '✗ ') + n + (d !== '' && !ok ? '\n     ' + d : '')); }
console.log(`\n${results.length - fail}/${results.length} 通過`);
process.exit(fail ? 1 : 0);
