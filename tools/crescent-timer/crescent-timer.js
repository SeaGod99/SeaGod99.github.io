/* crescent-timer.js — 新月島計時板（/tools/crescent-timer/）的畫面。時間怎麼算在 trip.js，小窗在 assets/js/pop-window.js，鬧鐘在 et-alarm.js。
 *
 * 存檔 ffxiv_crescent_trip＝{ v, in:進島時刻, pot:{s,at}, buff:上增益的時刻, ce:{id:打完的時刻}, n:{ce,fate,pot}, base:進島時的[銀幣,金幣], hist:[…], al:[要提醒的種類] }。
 * 按「離島」把銀幣金幣寫進「還要打幾場」的存檔（calc.js 的 setHave）。
 * 遭遇戰的順序固定，不照時間排——邊打邊看的清單不可以一直洗牌。
 */
import { PIP, popWindow } from '../../assets/js/pop-window.js';
import { FATE, GIVE, GOLD, SILVER, read as readPlan, setHave } from '../crescent-plan/calc.js';
import { BUFF, FIRST, KINDS, LS, STAY, STAY_WARN, atMinute, ceAgain, clean, clock, events, left, pots } from './trip.js';

const M = 60e3, SIDE = { n: '北甕', s: '南甕' };
const $ = (id) => document.getElementById(id), esc = (s) => window.SGT_esc(s), toast = (t, k) => window.Toast && window.Toast.show(t, k);
const xy = (x, y) => '(' + x.toFixed(1) + ', ' + y.toFixed(1) + ')';
let D = null, S = null, bad = false, past = [], saying = false;

const alarm = window.ETAlarm.create({ scope: 'crescent', onFire: (e) => ({ title: '新月島：' + e.title, body: e.body, tag: 'crescent-' + e.key }) });
const pop = popWindow({
  name: 'sgt_crescent', title: '新月島計時板 | 水神的工具箱',
  css: ['../../assets/css/tokens.css', '../../assets/css/theme.css', '../overlay/widget.css'].map((h) => new URL(h, import.meta.url).href),
  tick: () => tick(), opened: () => { tick(); popState(); }, closed: () => popState(),
});

// ── 存檔 ──
function load() {
  let o = null; bad = false;
  try { const t = localStorage.getItem(LS); if (t) { o = JSON.parse(t); if (!o || typeof o !== 'object' || Array.isArray(o)) bad = true; } } catch (e) { bad = true; }
  S = clean(bad ? null : o, D, Date.now()); $('bad').hidden = !bad;
}
function save() { if (bad) return; try { localStorage.setItem(LS, JSON.stringify(Object.assign({ v: 1 }, S))); } catch (e) { toast('存不進去，瀏覽器的空間可能滿了。', 'err'); } }
/** 每次動過就先把眼前的都登記成「響過了」，不然剛按完就被自己吵 */
function act(fn) { past.push(JSON.stringify(S)); if (past.length > 40) past.shift(); fn(); done(); }
function done() { save(); ring(true); paint(); }
function ring(prime) { const now = Date.now(); alarm.check(now, events(S, D, now).map((e) => ({ key: e.key, item: e, openTs: e.at, secsUntilOpen: (e.at - now) / 1000 })), !!prime); }

// ── 每秒動的 ──
function big(id, t, off, hot) { const e = $(id); if (e.textContent !== t) e.textContent = t; e.className = 'big' + (off ? ' off' : hot ? ' hot' : ''); }
function put(id, t) { const e = $(id); if (e.textContent !== t) e.textContent = t; }
function tick() {
  if (!S) return;
  const now = Date.now(), end = S.in + STAY, p = pots(S.pot, now), bu = S.buff ? S.buff + BUFF - now : 0;
  if (S.in) { big('stT', now < end ? left(end - now) : '時間到了', now >= end, end - now < STAY_WARN); put('stS', clock(S.in) + ' 進島，' + clock(end) + ' 到'); } else { big('stT', '還沒進島', true); put('stS', '最多 180 分鐘'); }
  put('h2', '下一個撒嬌甕' + (p ? '：' + SIDE[p.next.s] : ''));
  if (p) { const q = D.potAt[p.next.s]; big('poT', left(p.next.at - now), false, p.next.at - now < 3 * M); put('poS', clock(p.next.at) + ' 在 ' + xy(q[1], q[2]) + (p.last ? '。上一個是 ' + clock(p.last.at) + ' 的' + SIDE[p.last.s] : '')); }
  else { big('poT', '還不知道', true); put('poS', '看到其中一個就按，之後每 30 分鐘南北輪流'); }
  if (bu > 0) { big('buT', left(bu), false, bu < 3 * M); put('buS', clock(S.buff + BUFF) + ' 結束'); } else { big('buT', S.buff ? '沒了' : '沒有', true); put('buS', '祈禱、架招、愛之歌要在知見水晶旁邊用，30 分鐘'); }
  document.querySelectorAll('#ce [data-st]').forEach((e) => {
    const c = D.ce.find((x) => x[0] === +e.dataset.st), t = S.ce[c[0]], at = t && ceAgain(c, t), s = !t ? '' : at > now ? '大約 ' + clock(at) + ' 之後，還有 ' + left(at - now) : '可能又出現了（' + clock(t) + ' 打過）';
    if (e.textContent !== s) { e.textContent = s; e.className = 'st' + (t && at <= now ? ' up' : ''); }
  });
  if (pop.root) { const h = mini(now); if (pop.root.innerHTML !== h) pop.root.innerHTML = h; pop.win.document.documentElement.dataset.theme = document.documentElement.dataset.theme || 'dark'; }
  ring();
}
/** 小窗：甕、增益、停留，再加快要再出現的遭遇戰 */
function mini(now) {
  const p = pots(S.pot, now), l = [], row = (cls, n, t, sub) => l.push('<li class="' + cls + '"><span class="w-nm">' + esc(n) + '</span><b class="w-t">' + esc(t) + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</li>');
  if (p) { const d = p.next.at - now, q = D.potAt[p.next.s]; row(d < 3 * M ? 'soon' : 'closed', SIDE[p.next.s], left(d), q[0] + ' ' + xy(q[1], q[2])); }
  const bu = S.buff + BUFF - now; if (S.buff) row(bu > 0 ? 'open' : 'soon', '增益', bu > 0 ? left(bu) : '沒了');
  if (S.in) { const st = S.in + STAY - now; row(st < STAY_WARN ? 'soon' : 'closed', '停留時間', left(st)); }
  D.ce.filter((c) => S.ce[c[0]]).map((c) => [ceAgain(c, S.ce[c[0]]), c]).sort((a, b) => a[0] - b[0]).filter((x) => x[0] - now < 20 * M).slice(0, 4).forEach(([at, c]) => row(at <= now ? 'open' : 'closed', c[1], at <= now ? '可能出現了' : left(at - now), xy(c[2], c[3]) + (c[4] ? '，先打 ' + c[4][0] : '')));
  return '<section class="w-tg"><ul>' + l.join('') + '</ul>' + (l.length ? '' : '<p class="w-more">在計時板按了之後，這裡會開始倒數</p>') + '</section>';
}

// ── 按了才動的 ──
const CNT = [['ce', '遭遇戰'], ['fate', 'F.A.T.E.'], ['pot', '跟到的甕']];
function paint() {
  const f = document.activeElement, fk = f && f.dataset && (f.dataset.n ? '[data-n="' + f.dataset.n + '"][data-d="' + f.dataset.d + '"]' : f.dataset.al ? '[data-al="' + f.dataset.al + '"]' : '');
  document.querySelector('[data-a="in"]').hidden = !!S.in; document.querySelector('[data-a="bye"]').hidden = !S.in; $('stFix').hidden = !S.in; if (!S.in) saying = false; $('bye').hidden = !saying;
  $('cnt').innerHTML = CNT.map(([k, n]) => '<li><span>' + n + '</span><button type="button" class="sq" data-n="' + k + '" data-d="-1" aria-label="' + n + '少算一個"' + (S.n[k] ? '' : ' disabled') + '>−</button><b>' + S.n[k] + '</b><button type="button" class="sq" data-n="' + k + '" data-d="1" aria-label="' + n + '多算一個">＋</button></li>').join('');
  const g = (readPlan().o || {}).give || {}, sum = S.n.ce * (g.s || GIVE.s) + S.n.fate * FATE.s;
  put('cntS', sum ? '遭遇戰和 F.A.T.E. 大約給了 ' + sum.toLocaleString() + ' 銀幣' : '遭遇戰按「打完了」會自己加');
  $('al').innerHTML = KINDS.map(([k, n]) => '<button type="button" class="chip" data-al="' + k + '" aria-pressed="' + S.al.includes(k) + '">' + n + '</button>').join('');
  $('al').hidden = $('lead').hidden = !alarm.cfg.on; $('bell').setAttribute('aria-pressed', String(alarm.cfg.on)); $('lead').value = String(alarm.cfg.lead);
  $('undo').disabled = !past.length;
  const h = S.hist.slice().reverse(); $('histBox').hidden = !h.length; $('histT').textContent = '前幾趟（' + h.length + '）';
  $('hist').innerHTML = h.map((x) => { const d = new Date(x.in); return '<li>' + (d.getMonth() + 1) + '/' + d.getDate() + ' ' + clock(x.in) + '～' + clock(x.out) + '：遭遇戰 ' + x.n.ce + '、F.A.T.E. ' + x.n.fate + '、甕 ' + x.n.pot + (x.got ? '；銀幣 +' + x.got[0].toLocaleString() + '、金幣 +' + x.got[1].toLocaleString() : '') + '</li>'; }).join('');
  const k = fk && document.querySelector(fk); if (k && !k.disabled) k.focus({ preventScroll: true });
  tick();
}
function popState() { $('pop').textContent = pop.win ? '關掉小窗' : PIP ? '開成浮動小窗' : '開成小視窗'; $('pop').setAttribute('aria-pressed', String(!!pop.win)); }
function askNotify() { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {}); }
const have = () => { const r = readPlan(); return r.o && r.o.have ? [r.o.have[SILVER] || 0, r.o.have[GOLD] || 0] : null; };

const DO = {
  in: () => act(() => { S.in = Date.now(); S.base = have(); }),
  fix: () => { const m = Math.round(+$('stMin').value); if (!(m >= 1 && m <= 180)) { toast('填 1 到 180', 'err'); return; } act(() => { S.in = Date.now() - (180 - m) * M; }); $('stMin').value = ''; toast('改好了', 'ok'); },
  fresh: () => { act(() => { S.pot = { s: 'n', at: (S.in || Date.now()) + FIRST }; }); toast('第一個北甕大約 ' + clock(S.pot.at), 'ok'); },
  pmin: () => { const m = Math.round(+$('pmin').value); if ($('pmin').value === '' || !(m >= 0 && m <= 59)) { toast('填 0 到 59', 'err'); return; } act(() => { S.pot = { s: $('pside').value, at: atMinute(m, Date.now()) }; }); },
  buff: () => act(() => { S.buff = Date.now(); }),
  undo: () => { if (past.length) { S = JSON.parse(past.pop()); done(); } },
  bell: () => { alarm.cfg.on = !alarm.cfg.on; alarm.cfg.sound = true; alarm.save(); if (alarm.cfg.on) { askNotify(); alarm.chime(); } ring(true); paint(); },
  pop: () => { $('msg').textContent = ''; pop.open([300, 250]).then((t) => { $('msg').textContent = t; }); },
  bye: () => { saying = true; const h = have(); $('byS').value = ''; $('byG').value = ''; $('byS').placeholder = h ? '原本 ' + h[0] : ''; $('byG').placeholder = h ? '原本 ' + h[1] : ''; $('bye').hidden = false; $('byS').focus(); },
  nobye: () => { saying = false; $('bye').hidden = true; document.querySelector('[data-a="bye"]').focus(); },
  save: () => {
    const v = [$('byS').value, $('byG').value].map((x) => x === '' ? null : Math.max(0, Math.min(9999, Math.floor(+x) || 0))), full = v[0] != null && v[1] != null;
    const got = full && S.base ? [v[0] - S.base[0], v[1] - S.base[1]] : null, patch = {}; if (v[0] != null) patch[SILVER] = v[0]; if (v[1] != null) patch[GOLD] = v[1];
    if (Object.keys(patch).length && !setHave(patch)) toast('「還要打幾場」的存檔寫不進去，銀幣金幣沒有更新。', 'err');
    act(() => { S.hist.push({ in: S.in, out: Math.min(Date.now(), S.in + STAY), n: S.n, got: got && got.every((x) => x >= 0) ? got : null }); S.hist = S.hist.slice(-30); reset(); });      // 變少＝在島上花掉了，不能當成賺到的
    toast('存好了', 'ok'); document.querySelector('[data-a="in"]').focus();
  },
  drop: () => { act(reset); toast('清掉了，按「復原」可以拿回來'); document.querySelector('[data-a="in"]').focus(); },
  clearhist: () => act(() => { S.hist = []; }),
};
function reset() { S.in = 0; S.pot = null; S.buff = 0; S.ce = {}; S.n = { ce: 0, fate: 0, pot: 0 }; S.base = null; saying = false; }

document.querySelector('.wrap').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b || !S) return;
  const d = b.dataset;
  if (d.a) DO[d.a]();
  else if (d.pot) act(() => { S.pot = { s: d.pot, at: Date.now() }; });
  else if (d.n) act(() => { S.n[d.n] = Math.max(0, S.n[d.n] + +d.d); });
  else if (d.al) act(() => { S.al = S.al.includes(d.al) ? S.al.filter((k) => k !== d.al) : S.al.concat(d.al); });
  else if (d.ce) { act(() => { S.ce[d.ce] = Date.now(); S.n.ce++; }); b.textContent = '✓ 記好了'; setTimeout(() => { b.textContent = '打完了'; }, 1500); }
});
$('lead').addEventListener('change', () => { alarm.cfg.lead = +$('lead').value; alarm.save(); ring(true); });
['stMin', 'pmin'].forEach((id) => $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') DO[id === 'stMin' ? 'fix' : 'pmin'](); }));

fetch('../../data/crescent.json').then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then((d) => {
  D = d;
  $('ce').innerHTML = D.ce.map((c) => '<li><div class="nm">' + esc(c[1]) + '<small>' + xy(c[2], c[3]) + (c[4] ? '　先打 Lv' + c[4][1] + ' ' + esc(c[4][0]) + ' (' + c[4][2] + ', ' + c[4][3] + ')' : '　時間到自己出現') + '</small><p class="st" data-st="' + c[0] + '"></p></div><button type="button" class="btn" data-ce="' + c[0] + '" aria-label="' + esc(c[1]) + ' 打完了">打完了</button></li>').join('');
  load(); popState(); ring(true); paint();
  setInterval(() => { if (!pop.win || !document.hidden) tick(); }, 1000);                  // 小窗開著、主頁在背景時由小窗自己的計時器叫
  const again = () => { past = []; load(); ring(true); paint(); };
  window.addEventListener('storage', (e) => { if (e.key === LS || e.key === null) again(); });
  window.addEventListener('pageshow', (e) => { if (e.persisted) again(); });
}).catch((e) => { $('ce').innerHTML = '<li class="empty">載入失敗：' + esc(e.message) + '。重新整理再試一次。</li>'; });
