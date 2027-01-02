// cosmic-tools.js — 宇宙工具還要做幾個任務（/tools/cosmic-tools/）的畫面。規則、算法與存檔格式在 plan.js，資料是 data/cosmic-tools.json。
// 網址：job=職業縮寫、id=某一把工具的道具 id（只切到那個職業，不改手上是哪一把）。等級跟著全站的職業等級（my-jobs.js），這裡改了要按「記住」才會寫回去。
import { KIND, LS, LV, RANK, bonusOf, clean, held, plain, queue, read, route, stage } from './plan.js';

const $ = (id) => document.getElementById(id), esc = (s) => window.SGT_esc(s), n0 = (v) => Math.round(v).toLocaleString(), MJ = window.MyJobs, T = window.OfficialTerms, ALL = MJ.CRAFT.concat(MJ.GATHER), LAST = 14;
const opts = (l, cur) => l.map(([v, t]) => '<option value="' + v + '"' + (v === cur ? ' selected' : '') + '>' + esc(t) + '</option>').join('');
let D = null, S = null, bad = false, full = false, lv = 0;

const jobOf = (a) => D.jobs.find((j) => j[0] === a), tool = (a, n) => jobOf(a)[2][n - 1];
/** 第 n 階的短名：v0.4、宇宙手鋸 */
const short = (a, n) => { const s = D.names[tool(a, n)][0]; return (/v\d\.\d$/.exec(s) || [s])[0]; };
const link = (a, n) => window.SGT_item(tool(a, n), D.names[tool(a, n)][0]);
/** 正在看的職業用畫面上的等級，其他的用記錄的；沒記錄就不管等級 */
const levelOf = (a) => a === S.job ? lv : MJ.level(a);

function load() { const r = read(); bad = !!r.bad; const job = S && S.job; S = clean(r.o, D); $('bad').hidden = !bad; S.job = job || S.job; }
function save() { if (bad) return; try { localStorage.setItem(LS, JSON.stringify(Object.assign({ v: 1 }, S))); } catch (e) { window.Toast.show('存不進去，瀏覽器的空間可能滿了。', 'err'); } }
/** 內容沒變就不重畫：正在用的欄位不會被換掉 */
const last = {}; const put = (id, h) => { if (last[id] !== h) { last[id] = h; $(id).innerHTML = h; } $(id).removeAttribute('data-fill'); };

// ── 一個任務 ──
const cond = (w) => !w ? '' : typeof w === 'string' ? '「' + esc(w) + '」天氣' : ' ET ' + w[0] + '～' + w[1] + ' 時';
function about(u) {
  const m = u.m, by = D._by, job = D.jobs.findIndex((j) => j[0] === S.job), mate = m[6].find((x) => x[0] !== job), l = [D.planets[m[0] > D.moon ? 1 : 0]];
  const w = u.ids.map((id) => cond(by.get(id)[3])).filter(Boolean); if (w.length) l.push('只在' + [...new Set(w)].join('、') + '出現');
  if (mate) l.push('要和' + T.jobName(D.jobs[mate[0]][0]) + '一起');
  if (u.c > 1) l.push('連續 ' + u.c + ' 個：' + u.ids.map((id) => esc(by.get(id)[1])).join(' → '));
  return '<span class="tag">' + RANK[Math.min(m[2], 4) - 1] + '</span>' + esc(m[1]) + '<small>' + l.join('，') + '</small>';
}
const gives = (g, need) => '<span class="g">' + g.map((v, k) => v ? '<span' + (need[k] > 0 ? ' class="on"' : '') + '><i>' + KIND[k] + '</i>+' + v + '</span>' : '').join('') + '</span>';

// ── 上面：選職業、填現在的狀況 ──
function form() {
  const a = S.job, at = stage(S, a), name = jobOf(a)[1], cur = held(D, S, a);
  put('jobs', ALL.map((x) => '<button type="button" data-job="' + x + '" aria-pressed="' + (x === a) + '">' + T.jobName(x) + '<small>' + esc(short(x, stage(S, x))) + '</small></button>').join(''));
  put('at', opts(jobOf(a)[2].map((id, i) => [i + 1, D.names[id][0]]), at)); $('at').value = at;
  put('have', at === LAST ? '' : D.kinds.map((k, i) => k.cap[at - 1] ? '<label class="f">' + esc(name) + KIND[i] + '<input class="in num" type="number" inputmode="numeric" min="0" max="' + k.cap[at - 1] + '" data-have="' + i + '" value="' + cur[i] + '"><small>要 ' + n0(k.req[at]) + '，上限 ' + n0(k.cap[at - 1]) + '</small></label>' : '').join(''));
  document.querySelectorAll('[data-have]').forEach((el) => { if (el !== document.activeElement) el.value = cur[el.dataset.have]; });
  put('star', RANK.map((r, i) => '<label class="f">' + r + '<select class="in" data-star="' + i + '">' + opts([[3, '金星'], [2, '銀星'], [1, '普通'], [0, '不做']], S.star[i]) + '</select></label>').join(''));
  put('planet', opts([[0, '兩顆都做'], [1, D.planets[0]], [2, D.planets[1]]], S.planet)); $('when').checked = !!S.when;
  MJ.note($('mine'), a, lv, (v) => { lv = v; $('lv').value = v; paint(); });
}

// ── 下一階 ──
const lack = (r) => KIND.filter((_, k) => r.miss.includes(k)).join('、');
/** 湊不到的原因：等級還做不了、還是難度／星球沒選 */
function why(r, a) {
  const low = lv && S.star.some((s, i) => s && lv < LV[i]), any = route(D, Object.assign({}, S, { star: [3, 3, 3, 3, 0, 0], planet: 0 }), a, r.at, { level: lv });
  return '<p class="line"><b>現在選的任務拿不到 ' + esc(jobOf(a)[1]) + lack(r) + '。</b>' + (any.miss && low ? 'Lv' + lv + ' 還接不到給這種資料的任務，' + RANK.filter((_, i) => i < 4 && lv < LV[i]).map((x) => x + '要 Lv' + LV[RANK.indexOf(x)]).join('、') + '。' : '把上面的難度或星球多選一些。') + '</p>';
}
function next(r1, goals) {
  const a = S.job, at = stage(S, a);
  if (at === LAST) { put('next', '<h2 class="tt">' + img(a, LAST, 32) + link(a, LAST) + '</h2><p class="big">做完了</p><p class="line">這是目前最高的一階。</p>'); return; }
  const p = route(D, S, a, at + 1, { level: lv, pick: plain(D) }), s = r1.steps[0], b = bonusOf(D, S, at + 1), free = s && !s.n, more = b.n < 5 && [1, 3, 5].find((x) => x > b.n);
  let h = '<h2 class="tt">' + img(a, at + 1, 32) + '<span>升到 ' + link(a, at + 1) + '</span></h2>';
  if (!s) h += why(r1, a);
  else {
    h += '<p class="big">' + (free ? '資料夠了' : '還要 ' + s.n + ' 個任務<small>' + (p.miss ? '' : '不挑任務大約 ' + n0(p.n) + ' 個') + '</small>') + '</p>' + (free ? '<p class="line">去找研究威換新的。</p>' :
      '<p class="line">還差 ' + s.need.map((v, k) => v ? KIND[k] + ' <b>' + n0(v) + '</b>' : '').filter(Boolean).join('、') + '。這樣做最快：</p><ol id="take">' + s.take.map(([u, c, g]) => '<li><span class="x">×' + c + '</span><div class="nm">' + about(u) + '</div>' + gives(g, s.need) + '</li>').join('') + '</ol>');
    if (!free) { const one = only(a, at); if (one) h += '<p class="line">只做一種難度的話：' + one + '。越難的給越多，也越花時間。</p>'; }
  }
  if (goals.some((x) => x[0] > at + 1)) h += '<p class="line">' + goals.filter((x) => x[0] > at + 1).map(([n, r, q]) => '做到 <b>' + link(a, n) + '</b> ' + (r.miss ? '，到 ' + esc(short(a, r.at)) + ' 就拿不到 ' + lack(r) + ' 了' : '還要 <b>' + n0(r.n) + '</b> 個' + (q.miss ? '' : '（不挑約 ' + n0(q.n) + ' 個）'))).join('；') + '。</p>';
  h += '<p class="line">分析效率現在 <b>+' + b.pct + '%</b>' + (b.n ? '（做完 ' + b.n + ' 把' + esc(top(b.top)) + '）' : '') + (more ? '。再做完 ' + (more - b.n) + ' 把' + esc(top(b.top)) + '，所有職業變 +' + D.bonus[more] + '%' : '') + '。</p>';
  put('next', h + '<p style="margin-top:0.7rem"><button type="button" class="btn" id="up">已經升到 ' + esc(short(a, at + 1)) + '</button></p>');
}
const top = (n) => n === 9 ? '「宇宙」工具' : '「太空」工具';
const img = (a, n, w) => '<img src="' + window.SGT_icon(D.names[tool(a, n)][1]) + '" alt="" width="' + w + '" height="' + w + '">';
/** 只做一種難度各要幾個 */
function only(a, at) {
  const l = [0, 1, 2, 3, 4, 5].filter((i) => S.star[i] && !(lv && lv < LV[i])); if (l.length < 2) return '';
  const r = l.map((i) => [RANK[i], route(D, Object.assign({}, S, { star: S.star.map((v, k) => k === i ? v : 0) }), a, at + 1, { level: lv })]), no = r.filter((x) => x[1].miss).map((x) => x[0]);
  return no.length === l.length ? '' : r.filter((x) => !x[1].miss).map((x) => x[0] + ' <b>' + x[1].n + '</b> 個').join('、') + (no.length ? '（' + no.join('、') + '湊不齊）' : '');
}

// ── 哪幾個划算 ──
function rank(r1) {
  const s = r1.steps[0]; $('rank').hidden = !s || !s.n; if ($('rank').hidden) { put('rank', ''); return; }
  const seen = s.list.map((u, i) => ({ u, g: s.gains[i], e: s.gains[i].reduce((t, v, k) => t + Math.min(v, s.need[k] || 0) * s.y[k], 0) / u.c })).filter((x) => x.e > 0.005).sort((x, y) => y.e - x.e || x.u.m[2] - y.u.m[2] || x.u.m[0] - y.u.m[0]);
  const show = full ? seen : seen.slice(0, 12);
  put('rank', '<h2>任務板上接哪個划算</h2><p class="sub">照升這一階的幫助排，100% 是最好的。灰字是這一階已經夠的資料。</p><table class="rows-m"><thead><tr><th>任務</th><th>一次拿到</th><th>划算度</th></tr></thead><tbody>' + show.map((x) => '<tr><td class="rm-n"><div class="nm">' + about(x.u) + '</div></td><td data-l="一次拿到">' + gives(x.g, s.need) + '</td><td class="rm-m">' + Math.round(x.e * 100) + '%</td></tr>').join('') + '</tbody></table>' +
    (seen.length > 12 ? '<button type="button" class="btn" id="more" aria-expanded="' + full + '">' + (full ? '只看前 12 個' : '看全部 ' + seen.length + ' 個') + '</button>' : ''));
}

// ── 11 把一起看 ──
function all() {
  const q = D.tiers.map((t) => queue(D, S, t[1], levelOf)), cell = (a, i) => { const n = D.tiers[i][1], o = q[i].order.find((x) => x.a === a); return stage(S, a) >= n ? '<span class="ok">✓ 做完</span>' : S.off[a] ? '—' : o ? n0(o.n) + ' 個' : '拿不到資料'; };
  const line = (r, i) => !r.order.length ? '' : '<p class="line">' + ['初級計畫，做到「宇宙」工具', '中級計畫，做到「太空」工具'][i] + '：一把一把做完大約 <b>' + n0(r.n) + '</b> 個' + (r.flat > r.n ? '，每把輪流做要 ' + n0(r.flat) + ' 個' : '') + '。' + (r.order.length > 1 ? '順序：' + groups(r.order) + '。' : '') + (r.miss.length ? '（' + r.miss.map((a) => T.jobName(a)).join('、') + '現在選的任務拿不到資料，沒算）' : '') + '</p>';
  put('all', '<h2>11 把一起看</h2><div class="order"><p class="sub">每做完 1、3、5 把，所有職業的分析效率變成 +50%、+100%、+150%。所以先專心做完一把再做下一把，少的先做。下面的個數都是照這個順序、輪到那一把的時候算的。</p>' + q.map(line).join('') + '</div>' +
    '<table class="rows-m"><thead><tr><th>職業</th><th>手上這把</th><th>初級計畫還要</th><th>中級計畫還要</th><th>要不要做</th></tr></thead><tbody>' + ALL.map((a) => '<tr' + (S.off[a] ? ' class="off"' : '') + '><td class="rm-n">' + T.jobName(a) + '</td><td class="sel" data-l="手上這把"><select class="in" data-stage="' + a + '" aria-label="' + T.jobName(a) + ' 手上這把">' + opts(jobOf(a)[2].map((_, i) => [i + 1, short(a, i + 1)]), stage(S, a)) + '</select></td><td class="n" data-l="初級計畫還要">' + cell(a, 0) + '</td><td class="n" data-l="中級計畫還要">' + cell(a, 1) + '</td><td data-l="要不要做"><label class="chk"><input type="checkbox" data-off="' + a + '"' + (S.off[a] ? '' : ' checked') + ' aria-label="要做' + T.jobName(a) + '的"></label></td></tr>').join('') + '</tbody></table>');
}
/** 幾個一樣多的職業寫在一起 */
function groups(l) { const g = []; l.forEach((o) => { const p = g[g.length - 1]; if (p && p.k === o.n + '|' + o.pct) p.a.push(o.a); else g.push({ k: o.n + '|' + o.pct, a: [o.a] }); }); return g.map((x) => x.a.map((a) => T.jobName(a)).join('、')).join(' → '); }

function paint() {
  const a = S.job, at = stage(S, a), goals = at < LAST ? D.tiers.map((t) => t[1]).filter((n) => n > at) : [];
  form();
  const r1 = at < LAST ? route(D, S, a, at + 1, { level: lv }) : { steps: [] };
  next(r1, goals.map((n) => [n, route(D, S, a, n, { level: lv }), route(D, S, a, n, { level: lv, pick: plain(D) })])); rank(r1); all();
  const jl = $('jobLinks'); jl.setAttribute('data-name', T.jobName(a)); jl.setAttribute('data-lv', lv || ''); jl.setAttribute('data-id', a);
}
/** 換職業：等級跟著換成記錄的 */
function pick(a, mine) { S.job = a; lv = MJ.level(a); $('lv').value = lv || ''; full = false; if (mine) { MJ.use(a); save(); } window.SGT_query({ job: a }); paint(); }
const act = (fn) => { fn(); save(); paint(); };
function setStage(a, n) { if (n > 1) S.at[a] = n; else delete S.at[a]; }

document.querySelector('.wrap').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b || !S) return;
  if (b.dataset.job) { const a = b.dataset.job; pick(a, true); document.querySelector('[data-job="' + a + '"]').focus({ preventScroll: true }); }
  else if (b.id === 'up') {
    act(() => { const a = S.job, at = stage(S, a); S.have[a] = D.kinds.map((k, i) => Math.max(held(D, S, a)[i], k.req[at])); setStage(a, at + 1); });
    window.Toast.show('改成 ' + D.names[tool(S.job, stage(S, S.job))][0] + ' 了'); ($('up') || $('at')).focus({ preventScroll: true });
  } else if (b.id === 'more') { full = !full; paint(); $('more').focus({ preventScroll: true }); }
  else if (b.dataset.at) map();
});
document.querySelector('.wrap').addEventListener('change', (e) => {
  const t = e.target, d = t.dataset, v = Math.max(0, Math.floor(+t.value) || 0); if (!S) return;
  if (t.id === 'at') act(() => setStage(S.job, v));
  else if (d.stage) { act(() => setStage(d.stage, v)); document.querySelector('[data-stage="' + d.stage + '"]').focus({ preventScroll: true }); }
  else if (d.off) { act(() => { if (t.checked) delete S.off[d.off]; else S.off[d.off] = 1; }); document.querySelector('[data-off="' + d.off + '"]').focus({ preventScroll: true }); }
  else if (d.star) act(() => { S.star[d.star] = v; });
  else if (t.id === 'planet') act(() => { S.planet = v; });
  else if (t.id === 'when') act(() => { S.when = t.checked ? 1 : 0; });
  else if (d.have) {
    const i = +d.have, a = S.job; act(() => { const h = held(D, S, a); h[i] = v; S.have[a] = h; });
    const real = held(D, S, a)[i]; t.value = real; if (real !== v) window.Toast.show(v < real ? '這一把至少要 ' + real + ' 才換得到' : '這一階最多存 ' + real);
  }
});
$('lv').addEventListener('input', () => { lv = Math.min(100, Math.max(0, Math.floor(+$('lv').value) || 0)); if (S) paint(); });

// ── 研究威在哪 ──
let mapReady = null;
function map() {
  const n = D.npc;
  if (!mapReady) mapReady = Promise.all([import('../../assets/js/map-modal.js'), fetch('../../data/maps.json').then((r) => r.json())]).then(([m, x]) => { m.initMapModal({ mapsData: x.data, base: '../..' }); return m; });
  mapReady.then((m) => m.openMapModal({ mapId: n[2], x: n[3], y: n[4], title: n[0], sub: D.planets[0] + '　' + n[1], flagText: '/coord ' + n[3].toFixed(1) + ' ' + n[4].toFixed(1) + ' ' + D.planets[0] })).catch(() => { mapReady = null; window.Toast.show('地圖載入失敗，再按一次試試。', 'err'); });
}

const keys = [{ keys: 'j', label: '切到下一個職業', run() { if (S) pick(ALL[(ALL.indexOf(S.job) + 1) % ALL.length], true); } }];
if (window.SGT_SHORTCUTS) window.SGT_SHORTCUTS.register(keys); else (window.SGT_SHORTCUTS_PENDING = window.SGT_SHORTCUTS_PENDING || []).push(keys);

fetch('../../data/cosmic-tools.json').then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then((d) => {
  D = d; load();
  const q = new URLSearchParams(location.search), own = D.jobs.find((j) => j[2].includes(+q.get('id')));
  pick(own ? own[0] : ALL.includes(q.get('job')) ? q.get('job') : S.job || MJ.last(ALL) || ALL[0]);
  const n = D.npc; $('npc').innerHTML = '資料夠了就去找 ' + esc(n[0]) + '（' + esc(n[1]) + '）換：<button type="button" class="at" data-at="1">' + D.planets[0] + ' X' + n[3].toFixed(1) + ' Y' + n[4].toFixed(1) + '</button>，' + D.planets[1] + ' X27.9 Y13.4。';
  const again = () => { load(); lv = MJ.level(S.job) || lv; $('lv').value = lv || ''; paint(); };
  window.addEventListener('storage', (e) => { if (!e.key || e.key === LS || MJ.KEYS.includes(e.key)) again(); });
  window.addEventListener('pageshow', (e) => { if (e.persisted) again(); });
}).catch((e) => { put('next', '<p class="line">載入失敗：' + esc(e.message) + '。重新整理再試一次。</p>'); put('rank', ''); put('all', ''); });
