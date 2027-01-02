/* crescent-plan.js — 新月島還要打幾場（/tools/crescent-plan/）的畫面。算法與存檔格式在 calc.js。
 * 收藏品有沒有讀各收藏頁自己的進度（collection-owned.js），這裡不另外記。計時板離島時會改這份存檔的 have，所以 storage／pageshow 要跟上。
 */
import { LS, GOLD, POT, RARE, SILVER, STONE, clean, jobXp, need, read } from './calc.js';
import { LS as TRIP, average } from '../crescent-timer/trip.js';

const $ = (id) => document.getElementById(id), esc = (s) => window.SGT_esc(s), toast = (t, k) => window.Toast && window.Toast.show(t, k), n0 = (v) => v.toLocaleString();
const STAGE = ['沒有', '本體', '+1', '+2'], PART = ['頭部', '身體', '手部', '腿部', '腳部'], CAT = [['gear', '裝備'], ['job', '輔助職業'], ['goods', '兌換品']];
let D = null, S = null, bad = false;

const ic = (id, w) => '<img src="' + window.SGT_icon(D.item[id][1]) + '" alt="" width="' + w + '" height="' + w + '" loading="lazy">', name = (id) => D.item[id][0];
const opts = (l, cur) => l.map(([v, t]) => '<option value="' + v + '"' + (v === cur ? ' selected' : '') + '>' + t + '</option>').join('');
const GOODS = () => new Map(D.goods.map((g) => [g[0] + ':' + g[2], g]));
function ownedIn() { const snap = window.CollectionOwned.snapshot(), m = GOODS(); return (k) => { const g = m.get(k); return !!(g && g[3] && snap.has(D.sk[g[3][0]], g[3][1])); }; }

function load() { const r = read(); bad = !!r.bad; S = clean(r.o, D); $('bad').hidden = !bad; }
function save() { if (bad) return; try { localStorage.setItem(LS, JSON.stringify(Object.assign({ v: 1 }, S))); } catch (e) { toast('存不進去，瀏覽器的空間可能滿了。', 'err'); } }
/** 內容沒變就不重畫：圖示不會閃，正在打字的格子也不會被換掉 */
const last = {}; const put = (id, h) => { if (last[id] !== h) { last[id] = h; $(id).innerHTML = h; } };
const act = (fn) => { fn(); save(); paint(); };

// ── 左邊 ──
const box = (id, max) => '<label>' + ic(id, 24) + esc(name(id)) + '<input class="in" type="number" inputmode="numeric" min="0" max="' + max + '" data-have="' + id + '" value="' + (S.have[id] || '') + '" placeholder="0"></label>';
function from(j) {
  const h = j[3];
  return h[0] === 'buy' ? name(h[1]) + ' ' + n0(h[2]) + ' 換的' : h[0] === 'ce' ? '打「' + D.ce.find((c) => c[0] === h[1])[1] + '」掉的' : '做新月島的任務';
}
function pick() {
  const own = ownedIn(), f = document.activeElement, fk = f && f.dataset && Object.keys(f.dataset)[0], fs = fk && '[data-' + fk + '="' + f.dataset[fk] + '"]';
  put('have', D.cur.map((c) => box(c[0], c[1])).join(''));
  put('jobs', D.jobs.map((j) => {
    const v = S.jobs[j[0]] || [0, 0], top = j[2].length + 1, xp = jobXp(j, v[0]);
    return '<li><div class="nm"><span>' + esc(j[1]) + '</span><small>' + (v[0] >= top ? '練滿了' : v[0] ? '還要 ' + n0(xp) + ' 經驗' : '練滿要 ' + n0(xp) + ' 經驗。拿法：' + esc(from(j))) + '</small></div><select class="in" data-lv="' + j[0] + '" aria-label="' + esc(j[1]) + ' 現在幾級">' + opts([[0, '還沒拿到']].concat(j[2].map((_, i) => [i + 1, 'Lv ' + (i + 1)]), [[top, 'Lv ' + top + ' 滿']]), v[0]) + '</select>' +
      (v[0] >= top ? '<span class="got">✓ 滿級</span>' : '<button type="button" class="chip" data-job="' + j[0] + '" aria-pressed="' + !!v[1] + '" aria-label="' + esc(j[1]) + ' 要練滿">練滿</button>') + '</li>';
  }).join(''));
  let hi = 0;
  put('sets', D.sets.map((s) => {
    const k = s[3][0][0], v = S.gear[k] || [0, [0, 0, 0, 0, 0]]; hi = Math.max(hi, v[0]);
    return '<li><div class="nm">' + esc(s[0]) + '<small>' + esc(s[1]) + '</small></div><select class="in" data-set="' + k + '" aria-label="' + esc(s[0]) + ' 要換到哪裡">' + opts([[0, '不換'], [1, '換本體'], [2, '升到 +1'], [3, '升到 +2']], v[0]) + '</select>' +
      (v[0] ? '<div class="five">' + s[3].map((p, i) => '<div><span>' + window.SGT_item(p[v[0] - 1], name(p[0]).replace(s[0], '') || PART[i]) + '</span><select class="in" data-pc="' + k + ':' + i + '" aria-label="' + esc(name(p[0])) + ' 現在有沒有">' + opts(STAGE.map((t, x) => [x, t]), v[1][i]) + '</select></div>').join('') + '</div>' : '') + '</li>';
  }).join(''));
  $('mats').hidden = hi < 2; put('mats', hi < 2 ? '' : '<p class="sub" style="width:100%">已經有的材料</p>' + D.step.slice(1, hi).flat().map((m) => box(m[0], 999)).join(''));
  const by = {}; D.goods.forEach((g) => (by[g[0]] = by[g[0]] || []).push(g));
  put('goods', D.cur.map(([c]) => '<h3>' + ic(c, 22) + esc(name(c)) + '</h3><ul class="ls">' + (by[c] || []).map((g) => {
    const k = c + ':' + g[2], has = own(k), w = S.want[k] || 0, link = g[3] && '<a href="../../' + g[3][0] + '?id=' + encodeURIComponent(window.CollectionOwned.firstKey(g[3][1])) + '">' + esc(D.lb[g[3][0]]) + '</a>';
    return '<li>' + ic(g[2], 32) + '<div class="nm">' + window.SGT_item(g[2], name(g[2])) + (link ? '<small>' + link + '</small>' : '') + '</div><span class="pr">' + n0(g[1]) + '</span><div class="act">' +
      (has ? '<span class="got">✓ 已經有</span>' : (w && !g[3] ? '<input class="in" type="number" inputmode="numeric" min="1" max="99" data-qty="' + k + '" value="' + w + '" aria-label="' + esc(name(g[2])) + ' 要幾個">' : '') + '<button type="button" class="chip" data-want="' + k + '" aria-pressed="' + !!w + '" aria-label="要換 ' + esc(name(g[2])) + '">要換</button>') + '</div></li>';
  }).join('') + '</ul>').join(''));
  const to = fs && document.querySelector(fs); if (to) to.focus({ preventScroll: true });
}

// ── 右邊 ──
function trips() { try { const o = JSON.parse(localStorage.getItem(TRIP) || 'null'); return average(o && Array.isArray(o.hist) ? o.hist : []); } catch (e) { return null; } }
function plan() {
  const r = need(D, S, ownedIn()), a = trips(), sil = r.cur[SILVER], gol = r.cur[GOLD], st = r.cur[STONE], n = r.runs.n, all = [sil, gol, st].every((c) => !c.short) && !r.xp && !(r.mat[RARE] && r.mat[RARE].short);
  $('runs').innerHTML = !r.any ? '—' : n ? n0(n) + '<small>場遭遇戰</small>' : all ? '不用了' : '0<small>場遭遇戰</small>';
  $('why').innerHTML = !r.any ? '挑想要的就會算。' : [
    r.runs.x && r.runs.s ? '輔助職業經驗 ' + n0(r.xp) + ' 要 ' + n0(r.runs.x) + ' 場，銀幣要 ' + n0(r.runs.s) + ' 場。同一場兩種一起拿，所以看多的那個。' : r.runs.x ? '輔助職業經驗還要 ' + n0(r.xp) + '。' : r.runs.s ? '照銀幣算的。' : all ? '挑的都夠了。' : '銀幣和經驗都夠了，剩下的不靠遭遇戰。',
    n && a && a.ce >= 1 ? '照你計時板的紀錄，一趟平均 ' + Math.round(a.ce) + ' 場，大約 ' + n0(Math.ceil(n / a.ce)) + ' 趟。' : ''].join('');
  const rows = D.cur.map(([c, max]) => {
    const x = r.cur[c]; if (!x.need) return '';
    const t = CAT.filter(([k]) => x[k]).map(([k, l]) => l + ' ' + n0(x[k])), times = Math.ceil(x.need / max);
    const how = !x.short ? '' : c === GOLD ? '撒嬌甕的箱子有（銅 ' + POT.g[0] + '、銀 ' + POT.g[1] + '、金 ' + n0(POT.g[2]) + '），連鎖打怪也有' + (a && a.gold > 0 ? '。照你的紀錄大約 ' + n0(Math.ceil(x.short / a.gold)) + ' 小時' : '') : c === STONE ? '打力之塔才有' : '';
    return '<li><div class="t">' + ic(c, 22) + esc(name(c)) + (x.short ? '<b>還差 ' + n0(x.short) + '</b>' : '<b class="ok">✓ 夠了</b>') + '</div><p>要 ' + n0(x.need) + (t.length > 1 ? '（' + t.join('、') + '）' : '') + '，有 ' + n0(x.have) + (times > 1 ? '。身上最多帶 ' + n0(max) + '，要分 ' + times + ' 次換' : '') + (how ? '。' + how : '') + '</p></li>';
  });
  const m = r.mat[RARE]; if (m) rows.push('<li><div class="t">' + ic(RARE, 22) + window.SGT_item(RARE, name(RARE)) + (m.short ? '<b>還差 ' + m.short + '</b>' : '<b class="ok">✓ 夠了</b>') + '</div><p>要 ' + m.need + '，有 ' + m.have + (m.short ? '。沒有賣，寶箱開得到，看運氣' : '') + '</p></li>');
  const no = D.jobs.filter((j) => { const v = S.jobs[j[0]]; return v && v[1] && !v[0] && j[3][0] === 'ce'; });
  if (no.length) rows.push('<li><b>要打遭遇戰才拿得到的輔助職業</b><p>' + no.map((j) => esc(j[1] + '：' + from(j))).join('<br>') + '</p></li>');
  put('cur', rows.join(''));
  $('jumpT').textContent = !r.any ? '還沒挑' : (n ? '大約 ' + n0(n) + ' 場' : all ? '都夠了' : '不靠遭遇戰') + (sil.short ? '　銀幣差 ' + n0(sil.short) : gol.short ? '　金幣差 ' + n0(gol.short) : '');
  if (document.activeElement !== $('gs')) $('gs').value = S.give.s; if (document.activeElement !== $('gx')) $('gx').value = S.give.x;
}
function paint() { pick(); plan(); }

/** 從別頁的物品連過來（?id=）：捲到那一件並標出來。不替人挑——連過來看看的人不一定要換 */
function jump(id) {
  const set = D.sets.find((s) => s[3].some((p) => p.includes(id))), g = D.goods.find((x) => x[2] === id), el = id && document.querySelector(set ? '[data-set="' + set[3][0][0] + '"]' : g ? '[data-want="' + g[0] + ':' + id + '"]' : 'x');
  const li = el ? el.closest('li') : g && [...document.querySelectorAll('#goods li')].find((l) => l.querySelector('a[href$="item=' + id + '"]')); if (!li) return;     // 已經有的那幾件沒有「要換」鈕
  li.classList.add('hit'); li.scrollIntoView({ block: 'center' });
}

// ── 操作 ──
const job = (id) => S.jobs[id] = S.jobs[id] || [0, 0];
document.querySelector('.wrap').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b || !S) return; const d = b.dataset;
  if (d.job) act(() => { const j = job(d.job); j[1] = j[1] ? 0 : 1; });
  else if (d.all) act(() => { D.jobs.forEach((j) => { job(j[0])[1] = +d.all; }); });
  else if (d.want) act(() => { if (S.want[d.want]) delete S.want[d.want]; else S.want[d.want] = 1; });
  else if (d.col) { const own = ownedIn(); let n = 0; act(() => { D.goods.forEach((g) => { const k = g[0] + ':' + g[2]; if (g[3] && !own(k) && !S.want[k]) { S.want[k] = 1; n++; } }); }); toast(n ? '加了 ' + n + ' 件' : '換得到的收藏品都有了，或都挑了'); }
});
document.querySelector('.wrap').addEventListener('change', (e) => {
  const t = e.target, d = t.dataset, v = Math.max(0, Math.floor(+t.value) || 0); if (!S) return;
  if (d.have) act(() => { const n = Math.min(v, +t.max); if (n) S.have[d.have] = n; else delete S.have[d.have]; });
  else if (d.lv) act(() => { job(d.lv)[0] = v; });
  else if (d.set) act(() => { S.gear[d.set] = [v, (S.gear[d.set] || [0, [0, 0, 0, 0, 0]])[1]]; });
  else if (d.pc) act(() => { const [k, i] = d.pc.split(':'); S.gear[k][1][i] = v; });
  else if (d.qty) act(() => { S.want[d.qty] = Math.min(99, Math.max(1, v)); });
  else if (t.id === 'gs' || t.id === 'gx') { const k = t.id === 'gs' ? 's' : 'x'; if (v) act(() => { S.give[k] = Math.min(v, +t.max); }); else { toast('要大於 0', 'err'); plan(); } }
});

fetch('../../data/crescent.json').then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then((d) => {
  D = d; const again = () => { load(); paint(); }; again(); jump(+new URLSearchParams(location.search).get('id'));
  window.addEventListener('storage', (e) => { if (!e.key || e.key === LS || e.key === TRIP || Object.values(D.sk).includes(e.key)) again(); });
  window.addEventListener('pageshow', (e) => { if (e.persisted) again(); });
}).catch((e) => { $('goods').innerHTML = '<p class="empty">載入失敗：' + esc(e.message) + '。重新整理再試一次。</p>'; });
