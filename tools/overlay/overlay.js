/* overlay.js — 浮動小窗的設定頁：開窗、存設定、每秒更新
 *
 * 小窗用瀏覽器的 Document Picture-in-Picture（永遠在最上層）。沒有這個功能的瀏覽器可以改開一般的小視窗，
 * 兩種都是「主頁把內容放進另一個 document」，畫的是同一份 widgetHtml()。
 *
 * ⚠ 計時器要掛在**小窗自己的 window** 上：主分頁退到背景 5 分鐘後，瀏覽器會把它的 setInterval 降到一分鐘一次，
 *   倒數就會一跳一跳的；小窗自己一直看得見，掛在它上面的不會被降。
 */
import { mountEtBar } from '../../assets/js/et-bar.js';
import { KEYS, loadTargets } from '../../assets/js/my-targets.js';
import { getMapsData, getWeatherTable } from '../../assets/js/eorzea-weather.js';
import { readRoutine, STORAGE_KEY as ROUTINE_KEY } from '../now/reset-clock.js';
import { KINDS, LEADS, ROWS, SIZES, WX_MAX, cleanCfg, kindOf, rowsOf, widgetHtml } from './widget.js';

const LS = 'ffxiv_overlay';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const readCfg = () => { try { return cleanCfg(JSON.parse(localStorage.getItem(LS) || 'null')); } catch (e) { return cleanCfg(null); } };

let cfg = readCfg(), items = [], ready = false, routine = readRoutine(localStorage), mapName = new Map(), pop = null;
const alarm = window.ETAlarm.create({ scope: 'overlay', onFire: () => null });      // 只出聲；要看的東西已經在小窗上了

mountEtBar('#etBar', { metric: 'weather', link: false });

function save() {
  try { localStorage.setItem(LS, JSON.stringify(cfg)); } catch (e) { say('設定存不進去（瀏覽器的儲存空間滿了或被擋），這次還是照你選的顯示。'); }
}
function say(t) { $('msg').textContent = t; }

// ── 畫面 ──
const shown = () => items.filter((it) => !cfg.off.includes(kindOf(it)));
function paint(prime) {
  const now = Date.now(), list = shown(), rows = rowsOf(list, now);
  const html = ready ? widgetHtml({ cfg, rows, total: list.length, mapName, routine }, now) : '<p class="w-more">載入中…</p>';
  for (const el of [$('demo'), pop && pop.root]) if (el) { el.dataset.size = cfg.size; el.innerHTML = html; }
  if (pop) pop.win.document.documentElement.dataset.theme = document.documentElement.dataset.theme || 'dark';
  // 只有小窗開著才出聲。第一次登記不響，否則一打開就被本來就開著的窗吵一輪
  if (pop && cfg.targets) alarm.check(now, rows.map((r) => ({ key: r.it.key, item: r.it, openTs: r.openTs })), !!prime);
}

// ── 開小窗 ──
const PIP = 'documentPictureInPicture' in window;
function mountIn(win, want) {
  const d = win.document, root = d.createElement('div');
  d.head.replaceChildren(); d.body.replaceChildren();                                // 一般小視窗可能是上次留下來的同一個
  d.title = '浮動小窗 | 水神的工具箱';
  d.documentElement.lang = 'zh-TW'; d.documentElement.className = 'w-doc';
  for (const href of ['../../assets/css/tokens.css', '../../assets/css/theme.css', 'widget.css']) {
    const l = d.createElement('link'); l.rel = 'stylesheet'; l.href = new URL(href, import.meta.url).href; d.head.append(l);
  }
  root.className = 'w'; d.body.append(root);
  pop = { win, root, got: null };
  win.setInterval(() => paint(), 1000);
  // 瀏覽器不一定照要求的大小開（螢幕小、邊框）。要跟「開好的樣子」比才知道有沒有被拉過——跟要求的比，小窗會一次比一次小
  win.setTimeout(() => { if (pop && pop.win === win) pop.got = [win.innerWidth, win.innerHeight]; }, 700);
  win.addEventListener('pagehide', () => {                                         // 自己拉過大小就記住，下次照開
    if (!pop || pop.win !== win) return;
    const got = pop.got, end = [win.innerWidth, win.innerHeight];
    if (got && end.some((n, i) => Math.abs(n - got[i]) > 8)) { cfg.box = cleanCfg({ box: end.map((n, i) => n + want[i] - got[i]) }).box; save(); form(); }
    pop = null; alarm.reset(); state();
  });
  alarm.reset(); paint(true); state();
}
function size() {
  if (cfg.box) return cfg.box;
  const w = SIZES.find((s) => s[0] === cfg.size)[3], el = $('demo');
  el.style.width = w + 'px';                                                       // 預覽比小窗寬，要用小窗的寬度量才知道會折成幾行
  const h = Math.ceil(el.scrollHeight) + 12;
  el.style.width = '';
  return [w, Math.min(720, Math.max(150, h))];
}
async function open(plain) {
  if (pop) { pop.win.close(); return; }
  const [width, height] = size();
  say('');
  try {
    const win = plain ? window.open('', 'sgt_overlay', `popup,width=${width},height=${height}`) : await window.documentPictureInPicture.requestWindow({ width, height });
    if (!win) { say('小視窗被瀏覽器擋下來了，請在網址列允許這個網站開彈出視窗，再按一次。'); return; }
    mountIn(win, [width, height]);
  } catch (e) { say('開不起來：' + (e && e.message || e)); }
}
function state() {
  const on = !!pop;
  $('go').textContent = on ? '關掉小窗' : PIP ? '開啟浮動小窗' : '開成一般小視窗';
  $('go').setAttribute('aria-pressed', String(on));
  $('keep').hidden = !on;
}
$('go').addEventListener('click', () => open(!PIP));
$('nopip').hidden = PIP;

// ── 設定 ──
const box = (id, label, on, hint) => `<label class="ck"><input type="checkbox" data-c="${id}"${on ? ' checked' : ''}><span>${label}${hint ? `<small>${hint}</small>` : ''}</span></label>`;
const sel = (id, label, list, cur) => `<label class="fl">${label}<select class="in" data-s="${id}">${list.map(([v, t]) => `<option value="${v}"${String(v) === String(cur) ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
function form() {
  const count = {}; items.forEach((it) => { count[kindOf(it)] = (count[kindOf(it)] || 0) + 1; });
  $('f1').innerHTML = box('clock', '艾歐澤亞時間', cfg.clock, '換天氣的倒數也在這一行') + (cfg.clock ? box('real', '現實時間', cfg.real) : '') + box('reset', '每日、每週重置', cfg.reset, '例行清單還沒打勾的也會列出來');
  $('f2').innerHTML = box('targets', '我標記的目標', cfg.targets) + (cfg.targets ? '<div class="sub">' +
    KINDS.map(([k, n]) => box('k:' + k, n, !cfg.off.includes(k), k === 'log' && cfg.off.includes('log') ? '' : `${count[k] || 0} ${k === 'log' ? '個時段' : '個'}`)).join('') + '</div>' +
    `<div class="row">${sel('rows', '最多列幾個', ROWS.map((n) => [n, n + ' 個']), cfg.rows)}${sel('snd', '提示音', [['', '不用']].concat(LEADS.map(([v, t]) => [v, t])), alarm.cfg.on ? alarm.cfg.lead : '')}</div>` +
    '<p class="hint">提示音只在小窗開著時會響。釣魚、採集頁的鬧鐘也開著的話會響兩次。</p>' : '');
  $('f3').innerHTML = (cfg.wx.length ? '<ul class="wxs">' + cfg.wx.map((id) => `<li>${esc(mapName.get(id) || '地圖 ' + id)}<button type="button" data-del="${id}" aria-label="拿掉${esc(mapName.get(id) || '')}">✕</button></li>`).join('') + '</ul>' : '') +
    (cfg.wx.length < WX_MAX ? `<label class="fl">加一張地圖<select class="in" id="addWx"><option value="">選地圖…</option>${wxOptions()}</select></label>` : `<p class="hint">最多 ${WX_MAX} 張。</p>`);
  $('f4').innerHTML = '<div class="chips" role="group" aria-label="字的大小">' + SIZES.map(([k, n]) => `<button type="button" class="chip" data-size="${k}" aria-pressed="${cfg.size === k}">${n}</button>`).join('') + '</div>' +
    (cfg.box ? `<p class="hint">小窗會照你上次拉的大小開（${cfg.box[0]} × ${cfg.box[1]}）。<button type="button" class="lk" id="unbox">改回自動</button></p>` : '');
}
function wxOptions() {
  const by = new Map(), gp = wxOptions.gp;
  for (const m of getMapsData() || []) {
    if (!m.name || cfg.wx.includes(m.id) || !getWeatherTable(m.id) || (gp && !window.PatchGate.released(m.patch, gp))) continue;
    const r = m.region && /[一-鿿]/.test(m.region) ? m.region : '其他';
    (by.get(r) || by.set(r, new Map()).get(r)).set(m.name, m.id);                    // 同名的地圖天氣相同，留一張
  }
  return [...by].map(([r, l]) => `<optgroup label="${esc(r)}">${[...l].map(([n, id]) => `<option value="${id}">${esc(n)}</option>`).join('')}</optgroup>`).join('');
}
const redo = (focus) => { save(); form(); paint(true); if (focus) { const e = document.querySelector(focus); if (e) e.focus(); } };
$('set').addEventListener('change', (e) => {
  const t = e.target, c = t.dataset.c, s = t.dataset.s;
  if (c && c.startsWith('k:')) {
    const k = c.slice(2); cfg.off = cfg.off.filter((x) => x !== k); if (!t.checked) cfg.off.push(k);
    if (k === 'log' && t.checked) { save(); reload().then(() => redo(`[data-c="${c}"]`)); return; }     // 探索筆記平常不載，打開才去拿
  } else if (c) cfg[c] = t.checked;
  else if (s === 'rows') cfg.rows = +t.value;
  else if (s === 'snd') { alarm.cfg.on = t.value !== ''; alarm.cfg.sound = true; if (alarm.cfg.on) { alarm.cfg.lead = +t.value; alarm.chime(); } alarm.save(); alarm.reset(); }
  else if (t.id === 'addWx') { if (t.value) cfg.wx.push(+t.value); redo('#addWx'); return; }
  redo(c ? `[data-c="${c}"]` : s ? `[data-s="${s}"]` : '');
});
$('set').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.del) { cfg.wx = cfg.wx.filter((x) => x !== +b.dataset.del); redo('#addWx'); }
  else if (b.dataset.size) { cfg.size = b.dataset.size; cfg.box = null; redo(`[data-size="${cfg.size}"].chip`); }
  else if (b.id === 'unbox') { cfg.box = null; redo('[data-size].chip'); }
});

// ── 資料 ──
async function reload() {
  const l = await loadTargets({ explog: !cfg.off.includes('log') });
  items = l; mapName = new Map((getMapsData() || []).map((m) => [m.id, m.name]));
}
fetch('../../data/_meta.json').then((r) => r.json()).then((m) => { wxOptions.gp = m.gamePatch; }).catch(() => {}).then(reload).then(() => { ready = true; form(); paint(true); })
  .catch((e) => { $('demo').innerHTML = `<p class="w-more">資料載入失敗：${esc(e.message)}</p>`; });
form(); state(); paint(true);
setInterval(() => { if (!pop || !document.hidden) paint(); }, 1000);

// 主頁離開時小窗一起收掉（一般小視窗不會自己關，會留下一個停住的時鐘）
window.addEventListener('pagehide', () => { if (pop) pop.win.close(); });
// 在別的分頁標記、打勾 → 小窗跟著變
window.addEventListener('storage', (e) => {
  if (e.key === ROUTINE_KEY || e.key === null) { routine = readRoutine(localStorage); paint(); }
  if (e.key === null || Object.values(KEYS).includes(e.key)) reload().then(() => { form(); paint(true); }).catch(() => {});
});
window.addEventListener('pageshow', (e) => { if (e.persisted) { routine = readRoutine(localStorage); reload().then(() => { form(); paint(true); }).catch(() => {}); } });
