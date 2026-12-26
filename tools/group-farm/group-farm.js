/* group-farm.js — 揪團刷收藏
 *
 * 自己的進度讀各收藏頁的存檔（collection-owned.js），別人的從代碼來（code.js）。沒有伺服器，誰的進度都不會自動更新。
 * 每一格對每個人有四種狀態：有／缺／這個人沒在記這種收藏／代碼比網站舊、裡面沒有這一格。**只有「缺」算進統計**。
 */
import { cleanName, encode, find, decode } from './code.js';

const LS = 'ffxiv_group_farm', MAX = 23, PAGE = 25, OLD_DAYS = 30;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let D = null, shown = PAGE, broken = false, S = load(), inbox = [];

// ── 存檔 { v, name, codes: [代碼…], off: [不在這次隊伍的名字…], hide: [不看的種類序號…], type, sort, all, bound } ──
function load() {
  const d = { v: 1, name: '', codes: [], off: [], hide: [7], type: '', sort: 'n', all: false, bound: false };
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(LS) || 'null'); } catch (e) { broken = true; return d; }
  if (raw == null) return d;
  if (typeof raw !== 'object' || Array.isArray(raw)) { broken = true; return d; }
  const list = (x, f) => (Array.isArray(x) ? x.filter(f) : null);
  d.name = cleanName(raw.name);
  d.codes = (list(raw.codes, (c) => decode(c)) || []).slice(0, MAX);
  d.off = list(raw.off, (x) => typeof x === 'string') || [];
  d.hide = list(raw.hide, Number.isInteger) || d.hide;
  if (typeof raw.type === 'string') d.type = raw.type;
  if (raw.sort === 'lv') d.sort = 'lv';
  d.all = raw.all === true; d.bound = raw.bound === true;
  return d;
}
function save() {
  if (broken) { say(LOST); return LOST; }
  try { localStorage.setItem(LS, JSON.stringify(S)); return ''; } catch (e) { const t = '存不進去（瀏覽器的儲存空間滿了或被擋），重新整理之後會不見。'; say(t); return t; }
}
const LOST = '這一頁的存檔讀不出來，為了不蓋掉它，這次加的人不會留下來。';
const say = (t) => { $('msg').textContent = t; };

// ── 每個人 ──
const me = () => {
  const own = window.CollectionOwned.snapshot(); let mask = 0;
  D.kinds.forEach((k, i) => { if (own.set(k[2]).size) mask |= 1 << i; });
  return { me: true, name: '我', mask, n: D.cells.length, has: (i) => own.has(D.kinds[D.cells[i][0]][2], D.cells[i][1]) };
};
let anon = 0;
const friends = () => { anon = 0; return S.codes.map((c) => { const f = decode(c); f.name = f.name || '沒寫名字 ' + ++anon; return f; }); };
const people = () => [me(), ...friends()];
const inTeam = (p) => !S.off.includes(p.me ? '' : p.name);
/** 1＝有、0＝缺、-1＝沒在記或代碼裡沒有這一格 */
const state = (p, i) => (i >= p.n || !(p.mask >> D.cells[i][0] & 1) ? -1 : p.has(i) ? 1 : 0);

// ── 加人 ──
function add(list) {
  const done = [], mine = [], old = []; let full = 0;
  for (const f of list) {
    if (f.name && f.name === S.name) { mine.push(f.name); continue; }                      // 整組的連結裡會有自己
    const i = S.codes.findIndex((c) => { const x = decode(c); return f.name ? x.name === f.name : c === f.code; });
    if (i >= 0 && decode(S.codes[i]).at > f.at) { old.push(f.name); continue; }
    if (i >= 0) S.codes[i] = f.code; else if (S.codes.length >= MAX) { full++; continue; } else S.codes.push(f.code);
    done.push((f.name || '沒寫名字的') + (i >= 0 ? '（更新）' : ''));
  }
  const err = save(); shown = PAGE; render();
  return [done.length ? '加好了：' + done.join('、') : '', mine.length ? '略過你自己的' : '', old.length ? old.join('、') + ' 的比較舊，留著原本的' : '', full ? `最多 ${MAX} 個人，${full} 個沒加` : '', err].filter(Boolean).join('。');
}

// ── 畫面 ──
const day = (t) => { const d = new Date(t); return (d.getUTCMonth() + 1) + '/' + d.getUTCDate(); };
function peopleHtml(ps) {
  const tot = D.kinds.map((k, i) => D.cells.filter((c, j) => c[0] === i && used.has(j)).length);
  return '<table class="pt"><thead><tr><th scope="col">這次有誰</th>' + D.kinds.map((k, i) => `<th scope="col" class="n">${k[0]}<small>${tot[i]}</small></th>`).join('') + '<th scope="col"><span class="vh">拿掉</span></th></tr></thead><tbody>' + ps.map((p, r) => {
    const days = p.me ? 0 : Math.floor((Date.now() - p.at) / 86400000);
    return `<tr${inTeam(p) ? '' : ' class="out"'}><th scope="row"><label><input type="checkbox" data-in="${r}"${inTeam(p) ? ' checked' : ''}><span>${esc(p.name)}<small>${p.me ? '這台裝置的進度' : days > OLD_DAYS ? day(p.at) + '，' + days + ' 天前的' : day(p.at) + ' 的進度'}</small></span></label></th>` +
      D.kinds.map((k, i) => { const on = p.mask >> i & 1; let h = 0; if (on) D.cells.forEach((c, j) => { if (c[0] === i && used.has(j) && state(p, j) === 1) h++; }); return `<td class="n" data-l="${k[0]}">${on ? h : p.me ? `<a href="../../${k[1]}">沒在記</a>` : '<span class="dim">沒在記</span>'}</td>`; }).join('') +
      `<td class="x">${p.me ? '' : `<button type="button" data-del="${r - 1}" aria-label="拿掉 ${esc(p.name)}">✕</button>`}</td></tr>`;
  }).join('') + '</tbody></table>';
}
let used = new Set();
function rank(ps) {
  const out = [];
  for (const d of D.duties) {
    if (S.type !== '' && D.types[d[2]] !== S.type) continue;
    const who = new Set(), rows = []; let sum = 0, done = 0;
    for (const i of d[5]) {
      const c = D.cells[i]; if (S.hide.includes(c[0]) || (S.bound && c[3])) continue;
      const lack = ps.filter((p) => state(p, i) === 0), know = ps.filter((p) => state(p, i) >= 0);
      if (!lack.length) { if (know.length) done++; continue; }
      if (S.all && lack.length < know.length) continue;
      lack.forEach((p) => who.add(p)); sum += lack.length; rows.push([i, lack, know.length]);
    }
    if (rows.length) out.push({ d, rows: rows.sort((a, b) => b[1].length - a[1].length || a[0] - b[0]), who: who.size, sum, done });
  }
  return out.sort(S.sort === 'lv' ? (a, b) => b.d[3] - a.d[3] || b.who - a.who || b.sum - a.sum : (a, b) => b.who - a.who || b.sum - a.sum || b.d[3] - a.d[3]);
}
function render() {
  if (!D) return;
  const all = people(), ps = all.filter(inTeam), solo = ps.length === 1;
  $('who').innerHTML = peopleHtml(all);
  $('copyAll').hidden = !S.codes.length;
  $('kinds').innerHTML = D.kinds.map((k, i) => `<button type="button" class="chip" data-k="${i}" aria-pressed="${!S.hide.includes(i)}">${k[0]}</button>`).join('');
  $('type').innerHTML = '<option value="">所有副本</option>' + D.types.map((t) => `<option${S.type === t ? ' selected' : ''}>${esc(t)}</option>`).join('');
  $('sort').value = S.sort; $('all').checked = S.all; $('bound').checked = S.bound;
  $('all').closest('label').hidden = solo || !ps.length;
  if (!ps.length) { $('sum').textContent = ''; $('out').innerHTML = '<p class="empty">上面至少勾一個人。</p>'; return; }
  if (!ps.some((p) => p.mask)) {
    $('sum').textContent = '';
    $('out').innerHTML = '<p class="empty">還沒有收藏進度。先到收藏頁把已經有的勾起來，這裡才算得出還缺什麼：' + D.kinds.map((k) => `<a href="../../${k[1]}">${k[0]}</a>`).join('、') + '。</p>'; return;
  }
  const list = rank(ps);
  $('sum').textContent = list.length ? `${list.length} 個副本` : '';
  $('out').innerHTML = list.length ? '<ol class="ds">' + list.slice(0, shown).map(({ d, rows, who, done }) => `<li class="d"><div class="dh"><h3><a href="../duty-codex/?id=duty:${d[0]}">${esc(d[1])}</a></h3><span class="ty">${esc(D.types[d[2]])}　Lv${d[3]}</span>` +
      (solo ? `<b class="w">缺 ${rows.length} 件</b>` : `<b class="w${who === ps.length ? ' full' : ''}">${who === ps.length ? '每個人都有缺' : who + '／' + ps.length + ' 人有缺'}</b>`) + '</div><ul>' +
      rows.map(([i, lack, know]) => { const c = D.cells[i], k = D.kinds[c[0]]; return `<li><span class="k">${k[0]}</span><span class="nm"><a href="../../${k[1]}?id=${encodeURIComponent(c[1])}">${esc(c[2])}</a>${c[3] ? '<small>可交易</small>' : ''}</span>` + (solo ? '' : `<span class="lk">${lack.length === know && know === ps.length ? '大家都缺' : '缺：' + lack.map((p) => esc(p.name)).join('、')}</span>`) + '</li>'; }).join('') +
      `</ul>${done ? `<p class="ok">另外 ${done} 件${solo ? '你' : '大家'}都有了</p>` : ''}</li>`).join('') + '</ol>' + (list.length > shown ? `<button type="button" class="chip more" id="more">再列 ${Math.min(PAGE, list.length - shown)} 個（還有 ${list.length - shown} 個）</button>` : '')
    : `<p class="empty">${S.all ? '沒有大家都缺的。' : '選的種類裡，副本拿得到的都有了。'}</p>`;
}

// ── 分享 ──
const myCode = () => encode({ ...me(), name: S.name });
const link = (codes) => location.origin + location.pathname + '#c=' + codes.join(',');
async function copy(btn, text) {
  const ok = await window.SGT_copy(text), t = btn.dataset.t || (btn.dataset.t = btn.textContent);
  btn.textContent = ok ? '✓ 複製了' : '沒複製到'; setTimeout(() => { btn.textContent = t; }, 1600);
}
const named = () => { if (S.name) return true; say('先填一個名字，朋友才知道是誰的。'); $('name').focus(); return false; };

function wire() {
  $('name').value = S.name;
  $('name').addEventListener('change', () => { S.name = cleanName($('name').value); $('name').value = S.name; say(''); save(); });
  $('copyCode').addEventListener('click', (e) => { if (named()) copy(e.currentTarget, myCode()); });
  $('copyLink').addEventListener('click', (e) => { if (named()) copy(e.currentTarget, link([myCode()])); });
  $('copyAll').addEventListener('click', (e) => { if (named()) copy(e.currentTarget, link([myCode(), ...S.codes])); });
  const paste = () => {
    const { ok, bad } = find($('paste').value);
    if (!ok.length) { say(bad ? '這個代碼不完整，可能複製時漏了字，請對方再給一次。' : $('paste').value.trim() ? '裡面沒有找到代碼。代碼是 SGF1 開頭的一長串。' : '先把朋友的代碼貼進來。'); return; }
    say(add(ok) + (bad ? `。有 ${bad} 個不完整，沒有加` : '')); $('paste').value = '';
  };
  $('add').addEventListener('click', paste);
  $('who').addEventListener('change', (e) => {
    const r = e.target.dataset.in; if (r == null) return;
    const p = people()[+r], n = p.me ? '' : p.name;
    S.off = S.off.filter((x) => x !== n); if (!e.target.checked) S.off.push(n);
    save(); shown = PAGE; render(); $('who').querySelector(`[data-in="${r}"]`).focus();
  });
  $('who').addEventListener('click', (e) => {
    const b = e.target.closest('[data-del]'); if (!b) return;
    const code = S.codes[+b.dataset.del], f = friends()[+b.dataset.del], at = +b.dataset.del;
    S.codes.splice(at, 1); S.off = S.off.filter((x) => x !== f.name); save(); render(); say('');
    window.Toast && window.Toast.action(`拿掉了 ${f.name}`, { label: '復原', key: 'gf-del', onClick: () => { S.codes.splice(at, 0, code); save(); render(); } });
  });
  $('kinds').addEventListener('click', (e) => {
    const b = e.target.closest('[data-k]'); if (!b) return; const k = +b.dataset.k;
    S.hide = S.hide.includes(k) ? S.hide.filter((x) => x !== k) : [...S.hide, k];
    save(); shown = PAGE; render(); $('kinds').querySelector(`[data-k="${k}"]`).focus();
  });
  $('type').addEventListener('change', (e) => { S.type = e.target.value; save(); shown = PAGE; render(); });
  $('sort').addEventListener('change', (e) => { S.sort = e.target.value; save(); shown = PAGE; render(); });
  $('all').addEventListener('change', (e) => { S.all = e.target.checked; save(); shown = PAGE; render(); });
  $('bound').addEventListener('change', (e) => { S.bound = e.target.checked; save(); shown = PAGE; render(); });
  $('out').addEventListener('click', (e) => { if (e.target.id !== 'more') return; const n = shown; shown += PAGE; render(); const a = $('out').querySelectorAll('.d h3 a')[n]; if (a) a.focus(); });
  // 打開別人給的連結：先問過再加，不直接改存檔
  $('yes').addEventListener('click', () => { say(add(inbox)); shut(); });
  $('no').addEventListener('click', shut);
  window.addEventListener('hashchange', fromHash);
  const own = new Set(D.kinds.map((k) => k[2]));
  window.addEventListener('storage', (e) => { if (e.key === LS || e.key === null) { broken = false; S = load(); $('name').value = S.name; } if (e.key === null || e.key === LS || own.has(e.key)) render(); });
  window.addEventListener('pageshow', (e) => { if (e.persisted) render(); });
}
function shut() { inbox = []; $('inbox').hidden = true; if (location.hash) history.replaceState(null, '', location.pathname + location.search); }
function fromHash() {
  const h = location.hash; if (!/^#c=/.test(h)) return;
  let t = ''; try { t = decodeURIComponent(h.slice(3)); } catch (e) { t = h.slice(3); }
  const { ok, bad } = find(t); inbox = ok.filter((f) => !f.name || f.name !== S.name).slice(0, MAX);
  if (!inbox.length) { say(bad ? '這個連結裡的代碼不完整，請對方再給一次。' : ok.length ? '這個連結是你自己的進度。' : ''); shut(); return; }
  $('inboxT').textContent = `連結裡有 ${inbox.length} 個人的收藏進度：${inbox.map((f) => f.name || '沒寫名字的').join('、')}`;
  $('inbox').hidden = false;
}

fetch('../../data/group-farm.json').then((r) => r.json()).then((j) => {
  D = j; used = new Set(D.duties.flatMap((d) => d[5]));
  if (broken) say(LOST);
  wire(); render(); fromHash();
}).catch((e) => { $('out').innerHTML = `<p class="empty">資料載入失敗：${esc(e.message)}</p>`; });
