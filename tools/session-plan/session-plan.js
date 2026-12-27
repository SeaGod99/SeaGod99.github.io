/* session-plan.js — 上線行程表的畫面與存檔
 *
 * 目標從哪裡來、時間窗怎麼寫：assets/js/my-targets.js（和「現在能做什麼」、浮動小窗同一份）。
 * 什麼時候開：assets/js/window-calc.js。哪幾天遇得到、照什麼順序：plan.js。行事曆檔：assets/js/ics.js。
 */
import { mountEtBar } from '../../assets/js/et-bar.js';
import { KEYS, loadTargets } from '../../assets/js/my-targets.js';
import { nextWindows } from '../../assets/js/window-calc.js';
import { WEATHER_PERIOD } from '../../assets/js/eorzea-weather.js';
import { MIN, RARE, STAYS, WD, analyse, cleanCfg, clock, dateText, gapText, minText, schedule, sessionsOf } from './plan.js';

const LS = 'ffxiv_session_plan';
const FAR = 6000;              // 兩週內遇不到的，往後找多少個天氣時段（約 97 天）
const TOP = 20;                // 少見的先列幾個
const $ = (id) => document.getElementById(id);
const esc = function (s) { return window.SGT_esc(s); };
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
const marked = () => [KEYS.fish, KEYS.node, KEYS.weather, KEYS.island].some((k) => { const v = read(k); return Array.isArray(v) && v.length; });

const far = new Map();         // 兩週內遇不到的 → 最近一次（往後找三個月很慢，記著）
let cfg = cleanCfg(read(LS)), items = null, calcTo = 0, ses = [], rows = [], sel = null, edit = false, all = false, failed = false;
// 沒選過的話：各頁都沒標記過東西的人先看少見的魚，有標記的人先看自己標的
const rareOn = () => (cfg.rare == null ? !marked() : cfg.rare);

mountEtBar('#etBar', { metric: 'weather' });

function save() {
  const today = sessionsOf(cfg, Date.now())[0].id;                                  // 過去的日子單獨改過的時間、不排的就不留了
  for (const o of [cfg.day, cfg.skip]) for (const k of Object.keys(o)) if (k < today) delete o[k];
  try { localStorage.setItem(LS, JSON.stringify(cfg)); $('msg').textContent = ''; } catch (e) { $('msg').textContent = '存不進去（瀏覽器的儲存空間滿了或被擋），這次還是照你選的排。'; }
}

// ── 算 ──
function calc(now) {
  ses = sessionsOf(cfg, now);
  if (!ses.some((x) => x.id === sel)) sel = (ses.find((x) => x.live) || ses[0]).id;
  if (!items) return;
  const to = Math.max(now, ...ses.map((x) => x.e));
  if (to > calcTo) {
    calcTo = to + 864e5;                                                            // 多算一天，過了午夜不必馬上重算
    const horizon = Math.ceil((calcTo - now) / WEATHER_PERIOD) + 1;
    for (const x of items) x.wins = nextWindows(x.it.spec, now, { max: 5000, horizon });
  }
  rows = analyse(items, ses, now, cfg.stay);
}
const want = (r) => (r.it.key.startsWith('log:') ? cfg.log : r.it.mine === false ? rareOn() && r.n <= RARE : cfg.mine);
const skipped = (id) => new Set(cfg.skip[id] || []);
const planOf = (id) => { const no = skipped(id); return schedule(rows.filter((r) => want(r) && !no.has(r.it.key)), id, cfg.stay); };
const cur = () => ses.find((x) => x.id === sel);

// ── 畫面：設定 ──
const timeOpts = (v, after) => Array.from({ length: 48 }, (_, i) => i * 30).map((m) => `<option value="${m}"${m === v ? ' selected' : ''}>${after != null && m <= after ? '隔天 ' : ''}${minText(m)}</option>`).join('');
const spanHtml = (k, label, v) => `<span class="sp"><span class="sl">${label}</span><select class="in" data-t="${k}:0" aria-label="${label}幾點上線"><option value="">不上線</option>${timeOpts(v && v[0])}</select>` +
  (v ? `<span>到</span><select class="in" data-t="${k}:1" aria-label="${label}幾點下線">${timeOpts(v[1], v[0])}</select>` : '') + '</span>';
function form() {
  $('hours').innerHTML = spanHtml('wk', '週一到週五', cfg.wk) + spanHtml('we', '週六、週日', cfg.we);
  const ck = (id, t, on) => `<label class="ck"><input type="checkbox" data-c="${id}"${on ? ' checked' : ''}><span>${t}</span></label>`;
  $('src').innerHTML = ck('mine', '我在各頁標記的', cfg.mine) + ck('rare', '還沒釣到的少見魚', rareOn()) + ck('log', '還沒完成的探索筆記', cfg.log) +
    `<label class="fl">每個抓<select class="in" data-s="stay">${STAYS.map((n) => `<option value="${n}"${n === cfg.stay ? ' selected' : ''}>${n} 分鐘</option>`).join('')}</select></label>`;
}

// ── 畫面：哪一天 ──
function strip() {
  $('days').innerHTML = ses.map((x, i) => {
    const no = skipped(x.id), n = x.live ? rows.filter((r) => r.days[x.id] && r.n <= RARE && want(r) && !no.has(r.it.key)).length : 0;
    const what = !x.span ? '不上線' : !x.live ? '已經過了' : n ? n + ' 個少見的' : '';
    return `<button type="button" class="day${x.live ? '' : ' off'}" data-d="${x.id}" data-f="d:${x.id}" aria-pressed="${x.id === sel}" aria-label="${x.m} 月 ${x.d} 日 週${WD[x.dow]}${what ? '，' + what : ''}">` +
      `<span class="wd${x.dow % 6 ? '' : ' hol'}">${WD[x.dow]}</span><b${i === 0 || x.d === 1 ? ' class="mo">' + x.m + '/' : '>'}${x.d}</b><span class="n">${n || (x.span && x.live ? '' : '—')}</span></button>`;
  }).join('');
}
const spanText = (x) => (x.span ? minText(x.span[0]) + ' 到 ' + (x.span[1] <= x.span[0] ? '隔天 ' : '') + minText(x.span[1]) : '不上線');
function head() {
  const x = cur();
  $('dayName').textContent = `${x.m}/${x.d}（${WD[x.dow]}）${spanText(x)}`;
  $('dayEdit').innerHTML = edit ? spanHtml('day', '這天', x.span) + (x.own ? '<button type="button" class="btn" data-act="unday">改回平常的時間</button>' : '')
    : '<button type="button" class="btn" data-act="edit">改這天的時間</button>';
}

// ── 畫面：那一天的順序 ──
const at = (it) => [it.at, it.xy].filter(Boolean).join(' ');
const link = (it) => `<a class="nm" href="${esc(it.href)}">${esc(it.name)}</a>`;
const kind = (it) => `<span class="kd">${esc(it.kind)}</span>`;
function prep(it, html) {
  const nm = html ? window.SGT_item : (id, n) => n, out = [];
  if (it.pre && it.pre.length) out.push('先釣 ' + it.pre.map(([id, n, c]) => nm(id, n) + ' ×' + c).join('、') + ' 觸發魚識');
  if (it.bait && it.bait.length) out.push('餌：' + it.bait.map((b) => b.map(([id, n]) => nm(id, n)).join('／')).join(' → '));
  return out;
}
const seen = (r) => (r.n === 1 ? '兩週內只有這天遇得到' : r.n <= RARE ? `兩週內 ${r.n} 天遇得到` : '');
function plan(now) {
  const x = cur(), box = $('plan'), can = $('acts');
  can.hidden = true;
  if (failed) { box.innerHTML = '<p class="empty">資料載不下來，請檢查網路後重新整理。</p>'; return; }
  if (!items) { box.innerHTML = '<p class="empty">載入中…</p>'; return; }
  if (!x.span) { box.innerHTML = '<p class="empty">這天不上線。</p>'; return; }
  if (!x.live) { box.innerHTML = '<p class="empty">這段時間已經過了。</p>'; return; }
  const { rows: list, left } = planOf(sel), no = skipped(sel), cut = rows.filter((r) => no.has(r.it.key) && want(r) && r.days[sel]);
  let html = '', t = Math.max(x.s, now);
  if (list.length) {
    can.hidden = false;
    html += '<ol class="pl">' + list.map(({ r, o, at: go, end }) => {
      const gap = go - t, more = r.days[sel].filter((y) => y !== o).map((y) => clock(y.a, x)); t = Math.max(t, end);
      return (gap >= 15 * MIN ? `<li class="gap">空 ${gapText(gap)}</li>` : '') +
        `<li class="p"><div class="t">${go <= now + MIN ? '現在' : clock(go, x)}</div><div class="b"><p class="l1">${link(r.it)}${kind(r.it)}${r.n <= RARE ? `<span class="ra">${seen(r)}</span>` : ''}</p>` +
        `<p>開到 ${clock(o.b, x)}${o.b < o.we ? '（你下線時還開著）' : ''}${more.length ? `，另外 ${more.slice(0, 4).join('、')}${more.length > 4 ? ' 等 ' + more.length + ' 次' : ''} 也會開` : ''}</p>` +
        (at(r.it) ? `<p>${esc(at(r.it))}</p>` : '') + (r.it.cond ? `<p class="dim">${esc(r.it.cond)}</p>` : '') + prep(r.it, true).map((s) => `<p class="dim">${s}</p>`).join('') +
        `</div><button type="button" class="x" data-skip="${esc(r.it.key)}" data-f="x:${esc(r.it.key)}" aria-label="這天不排${esc(r.it.name)}">✕</button></li>`;
    }).join('') + '</ol>';
  } else html += `<p class="empty">${rows.some(want) ? '這段時間沒有會開的。' : '沒有東西可以排。到<a href="../fishing/">釣魚</a>、<a href="../gathering/">限時採集</a>、<a href="../weather/">天氣</a>、<a href="../island/?t=an">無人島</a>頁標記想等的，或勾上面的「還沒釣到的少見魚」。'}</p>`;
  if (left.length) html += `<h3>時間撞在一起，排不下（${left.length}）</h3><ul class="lf">` + left.slice(0, TOP).map((r) => `<li>${link(r.it)}<span class="dim">${r.days[sel].slice(0, 4).map((o) => clock(o.a, x) + '–' + clock(o.b, null)).join('、')}</span></li>`).join('') + '</ul>' + (left.length > TOP ? `<p class="dim">還有 ${left.length - TOP} 個沒列出來。</p>` : '');
  if (cut.length) html += `<p class="cut">這天不排：${cut.map((r) => esc(r.it.name)).join('、')}<button type="button" class="btn" data-act="unskip" data-f="unskip">放回來</button></p>`;
  box.innerHTML = html;
}

// ── 畫面：少見的 ──
const KIND = { fish: '釣魚', node: '採集', island: '無人島', wx: '天氣', log: '探索筆記' };
/** 行事曆的一筆。from～to 是要記的時間，窗本身的起點當編號——同一窗重匯一次是更新，不是多一筆 */
const event = (it, from, to, ws) => ({ uid: 'session-' + it.key + '-' + ws, start: from, end: to, title: `FF14 ${KIND[it.key.split(':')[0]]}：${it.name}`, where: at(it), before: 10,
  desc: [it.cond, ...prep(it, false), new URL(it.href, location.href).href].filter(Boolean).join('\n') });
const pill = (r, o) => `<a class="oc" target="_blank" rel="noopener" href="${esc(window.SGT_ics.google(event(r.it, o.a, o.b, o.ws)))}">${dateText(o.a)}${clock(o.a)}–${clock(o.b)}</a>`;
const rareRows = () => rows.filter((r) => r.n > 0 && r.n <= RARE && want(r)).map((r) => ({ r, os: ses.flatMap((x) => r.days[x.id] || []) })).sort((a, b) => a.os[0].a - b.os[0].a);
function rare(now) {
  if (!items) { $('rare').innerHTML = ''; return; }
  const hit = rareRows(), never = [], lost = [];
  for (const r of rows) {
    if (r.n || !want(r)) continue;
    let w = r.wins.find((y) => y.we - now >= MIN);
    if (!w) {
      w = far.get(r.it.key);
      if (w === undefined || (w && w.we < now)) far.set(r.it.key, w = nextWindows(r.it.spec, now, { max: 1, horizon: FAR })[0] || null);
    }
    if (w) never.push({ r, w }); else lost.push(r);
  }
  never.sort((a, b) => a.w.ws - b.w.ws);
  const line = (r, tail) => `<li><p class="l1">${link(r.it)}${kind(r.it)}</p>${at(r.it) ? `<p>${esc(at(r.it))}</p>` : ''}${r.it.cond ? `<p class="dim">${esc(r.it.cond)}</p>` : ''}${tail}</li>`;
  let html = '';
  if (hit.length) {
    const list = all ? hit : hit.slice(0, TOP);
    html += `<div class="rh"><h2>兩週內最多遇得到 ${RARE} 天的（${hit.length}）</h2><button type="button" class="btn" data-act="icsRare" data-f="icsRare">全部存成行事曆檔</button></div><p class="hint">點時間加到 Google 日曆。</p>` +
      `<ul class="rl">${list.map(({ r, os }) => line(r, `<p class="ocs">${os.map((o) => pill(r, o)).join('')}</p>`)).join('')}</ul>` +
      (hit.length > list.length ? `<button type="button" class="btn" data-act="all" data-f="all">再列 ${hit.length - list.length} 個</button>` : '');
  }
  if (never.length) html += `<h2 class="nv">你上線的時間都不會開的（${never.length}）</h2><ul class="rl">${never.map(({ r, w }) => line(r, `<p class="ocs"><span class="dim">最近一次</span>${pill(r, { ws: w.ws, we: w.we, a: Math.max(w.ws, now), b: w.we })}</p>`)).join('')}</ul>`;
  if (lost.length) html += `<h2 class="nv">算不出時間的（${lost.length}）</h2><p class="hint">查不到那張地圖的天氣，或三個月內都不會開：${lost.map((r) => link(r.it)).join('、')}</p>`;
  $('rare').innerHTML = html || `<p class="empty">${rows.some(want) ? `要排的這些，兩週內都有 ${RARE + 1} 天以上遇得到。` : ''}</p>`;
}

function draw(part) {
  const f = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.f : null, now = Date.now(), was = sel;
  calc(now); strip();
  if (part !== 'tick' || sel !== was) { if (sel !== was) edit = false; head(); }       // 平常每分鐘不重畫這一塊，選單才不會自己收起來；選著的那天結束了就要換
  plan(now); rare(now);
  if (f && document.activeElement !== document.body) return;
  const el = f && [...document.querySelectorAll('[data-f]')].find((x) => x.dataset.f === f); if (el) el.focus({ preventScroll: true });
}
const wait = (t) => { $('wait').textContent = t; };
let turn = 0;
async function reload() {
  const my = ++turn;
  try {
    const l = await loadTargets({ explog: cfg.log, openFish: rareOn() });
    if (my !== turn) return;                                                        // 連點兩下時，慢回來的那次不算
    items = l.map((it) => ({ it, wins: [] })); calcTo = 0; failed = false; far.clear(); wait('');
  } catch (e) { if (my !== turn) return; failed = !items; wait(items ? '資料載不下來，請檢查網路後重新整理。' : ''); }
  draw();
}

// ── 操作 ──
document.addEventListener('change', (e) => {
  const t = e.target, d = t.dataset;
  if (d.t) {
    const [k, i] = d.t.split(':'), now = k === 'day' ? cur().span : cfg[k];
    const v = t.value === '' ? null : now ? now.map((n, j) => (j === +i ? +t.value : n)) : [+t.value, 0];
    if (k === 'day') cfg.day[sel] = v; else cfg[k] = v;
    save(); form(); draw();
    const el = document.querySelector(`[data-t="${d.t}"]`); if (el) el.focus();
  } else if (d.s === 'stay') { cfg.stay = +t.value; save(); draw(); }
  else if (d.c) { cfg[d.c] = t.checked; save(); draw(); if (d.c !== 'mine' && t.checked) { wait('載入中…'); reload(); } }
});
document.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const d = b.dataset, x = cur();
  if (d.d) { sel = d.d; edit = false; draw(); return; }
  if (d.skip) { cfg.skip[sel] = [...skipped(sel), d.skip]; save(); draw(); const n = document.querySelector('#plan .x, #plan [data-act]'); if (n) n.focus({ preventScroll: true }); return; }
  switch (d.act) {
    case 'edit': edit = true; head(); { const s = $('dayEdit').querySelector('select'); if (s) s.focus(); } break;
    case 'unday': delete cfg.day[sel]; edit = false; save(); draw(); { const s = $('dayEdit').querySelector('button'); if (s) s.focus(); } break;
    case 'unskip': delete cfg.skip[sel]; save(); draw(); break;
    case 'all': all = true; draw(); { const a = document.querySelectorAll('#rare .rl')[0].children[TOP].querySelector('a'); if (a) a.focus({ preventScroll: true }); } break;
    case 'copy': window.SGT_copy(planText(x)).then((ok) => { if (ok) tell('已複製。'); }); break;
    case 'ics': { const n = window.SGT_ics.save(planOf(sel).rows.map(({ r, o, at: go }) => event(r.it, go, o.b, o.ws)), `FF14 ${x.m}-${x.d} 行程`, 'Session'); tell(`存了 ${n} 筆，每筆提前 10 分鐘提醒。`); break; }
    case 'icsRare': { const n = window.SGT_ics.save(rareRows().flatMap(({ r, os }) => os.map((o) => event(r.it, o.a, o.b, o.ws))), 'FF14 少見的', 'Session'); tell(`存了 ${n} 筆，每筆提前 10 分鐘提醒。`); break; }
    default:
  }
});
function tell(t) { if (window.Toast && window.Toast.show) window.Toast.show(t); else $('msg').textContent = t; }
function planText(x) {
  const now = Date.now();
  return [`【${x.m}/${x.d}（${WD[x.dow]}）${spanText(x)}】`].concat(planOf(sel).rows.map(({ r, o, at: go }) => {
    const pre = prep(r.it, false);
    return `${go <= now + MIN ? '現在' : clock(go, x)}　${r.it.name}${at(r.it) ? `（${at(r.it)}）` : ''}　開到 ${clock(o.b, x)}${pre.length ? '\n　　' + pre.join('；') : ''}`;
  })).join('\n');
}

form(); draw(); reload();
setInterval(() => { if (!document.hidden) draw('tick'); }, MIN);
document.addEventListener('visibilitychange', () => { if (!document.hidden) draw('tick'); });
// 別的分頁標記了東西、釣到了魚：重載。這頁自己的設定也可能是別的分頁改的
window.addEventListener('storage', (e) => {
  if (e.key === null || e.key === LS) { cfg = cleanCfg(read(LS)); form(); }
  if (e.key === null || e.key === LS || Object.values(KEYS).includes(e.key)) reload();
});
window.addEventListener('pageshow', (e) => { if (e.persisted) { cfg = cleanCfg(read(LS)); form(); reload(); } });
