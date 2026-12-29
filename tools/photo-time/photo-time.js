// photo-time.js — 截圖時間與天氣（/tools/photo-time/）
//
// 截圖只在瀏覽器裡讀檔名和修改時間、當場預覽，不上傳也不存。讀檔名的規則在 when.js。
// 天氣走 assets/js/eorzea-weather.js，「下次什麼時候」走 window-calc.js 的 nextWindows()，不自己算。
//
// 網址：t=拍攝時間（秒）、m=地圖、w=前後差幾分鐘（30／60／120，預設 60）、any=1（天氣不同也可以）。
// 存檔：ffxiv_photo_map＝上次選的地圖。
import { initWeatherTables, getMapsData, getWeatherAt, getWeatherTable, weatherRunStart, wi, fmtET, etHourAt, WEATHER_PERIOD, ET_HOUR_MS } from '../../assets/js/eorzea-weather.js';
import { nextWindows, fmtEtHour } from '../../assets/js/window-calc.js';
import { fromFile } from './when.js';

const LS = 'ffxiv_photo_map', SHOW = 10, FAR = 6200;        // 往後看 6,200 個天氣週期＝100 天
const FIELD = [414, 467, 484, 515, 606, 665, 967, 584, 1003], TWICE = [70, 73, 74];     // 要進副本的大地圖；同名城市的另一張圖
const $ = (id) => document.getElementById(id), esc = (s) => window.SGT_esc(s), DAY = '日一二三四五六', two = (n) => String(n).padStart(2, '0');
let MAPS = [], byId = new Map(), wins = [], shotUrl = '';
const S = { t: 0, m: 0, w: 60, any: false, src: '' };

const date = (ms) => { const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()}（${DAY[d.getDay()]}）`; };
const clock = (ms) => { const d = new Date(ms); return two(d.getHours()) + ':' + two(d.getMinutes()); };
const full = (ms) => { const d = new Date(ms); return `${d.getFullYear()}/${date(ms)} ${clock(ms)}:${two(d.getSeconds())}`; };
const input = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${clock(ms)}:${two(d.getSeconds())}`; };
const span = (ms) => { const m = Math.max(1, Math.round(ms / 60000)); return m < 60 ? m + ' 分鐘' : m < 1440 ? Math.floor(m / 60) + ' 小時' + (m % 60 ? ' ' + m % 60 + ' 分' : '') : Math.floor(m / 1440) + ' 天' + (m % 1440 >= 60 ? ' ' + Math.floor(m % 1440 / 60) + ' 小時' : ''); };
const wx = (k) => wi(k).icon + ' ' + wi(k).name;
const group = (m) => FIELD.includes(m.id) ? '特殊場景' : parseFloat(m.patch) < 3 ? m.region : window.OfficialTerms.expansionLabel(m.patch) || m.region;

function read() {
  const p = new URLSearchParams(location.search), t = +p.get('t') * 1000, w = +p.get('w');
  S.t = t >= Date.UTC(2013, 7, 1) && t < 4e12 ? t : 0;
  S.m = byId.has(+p.get('m')) ? +p.get('m') : 0;
  S.w = [30, 60, 120].includes(w) ? w : 60; S.any = p.get('any') === '1';
  if (!S.m) { let m = 0; try { m = +localStorage.getItem(LS); } catch (e) { /* 讀不到就從頭選 */ } if (byId.has(m)) S.m = m; }
}
const url = () => window.SGT_query({ t: S.t ? Math.round(S.t / 1000) : '', m: S.t && S.m || '', w: S.w === 60 ? '' : S.w, any: S.any });

// ── 結果 ──
function spec() {
  const h = etHourAt(S.t) + (S.t % ET_HOUR_MS) / ET_HOUR_MS, tol = S.w / 60, wrap = (x) => Math.round(((x % 24 + 24) % 24) * 60) / 60;
  return { startHour: wrap(h - tol), endHour: wrap(h + tol) || 24, ...(S.any ? {} : { weather: { mapId: S.m, keys: [getWeatherAt(S.m, S.t)] } }) };
}
const event = (x) => ({ uid: `photo-${S.m}-${Math.round(S.t / 1000)}-${x.ws}`, start: x.ws, end: x.we, before: 10, where: byId.get(S.m).name,
  title: `FF14 拍照：${byId.get(S.m).name} ${fmtET(S.t)}${S.any ? '' : ' ' + wi(getWeatherAt(S.m, S.t)).name}`, desc: `和 ${full(S.t)} 那張截圖一樣的時間${S.any ? '' : '和天氣'}\n${location.href}` });
function nextHtml(now) {
  const s = spec(), m = byId.get(S.m).name, key = getWeatherAt(S.m, S.t);
  wins = nextWindows(s, now, { max: SHOW, horizon: FAR });
  return `<h2>下次什麼時候再拍得到</h2>
    <div class="bar"><label class="ck">艾歐澤亞時間 <select class="in" id="tol">${[30, 60, 120].map((w) => `<option value="${w}"${w === S.w ? ' selected' : ''}>前後差 ${w < 60 ? w + ' 分' : w / 60 + ' 小時'}以內</option>`).join('')}</select></label>
      <label class="ck"><input type="checkbox" id="same"${S.any ? '' : ' checked'}> 天氣也要是${esc(wi(key).name)}</label></div>
    <p class="tg">${esc(m)}　ET ${fmtEtHour(Math.round(s.startHour * 60) / 60)}–${fmtEtHour(Math.round(s.endHour * 60) / 60)}${S.any ? '' : '　' + esc(wx(key))}</p>` +
    (wins.length ? `<ol class="nx">${wins.map((x, i) => `<li><b>${date(x.ws)}${clock(x.ws)}–${clock(x.we)}</b><span>${span(x.we - x.ws)}</span><span class="${x.active ? 'on' : 'dim'}">${x.active ? '現在就是，剩 ' + span(x.we - now) : span(x.ws - now) + '後'}</span><a class="btn" target="_blank" rel="noopener" href="${esc(window.SGT_ics.google(event(x)))}">加到 Google 日曆</a></li>`).join('')}</ol>
      <button type="button" class="btn" id="ics">這 ${wins.length} 次全部存成行事曆檔</button><span id="said" role="status"></span>` : `<p class="empty">接下來 100 天都沒有。把時間放寬，或不管天氣再看一次。</p>`);
}
function result() {
  const box = $('out'), now = Date.now(); $('clearWx').hidden = !S.t;
  $('src').textContent = S.src; $('at').value = S.t ? input(S.t) : ''; $('map').value = S.m || '';
  $('xl').innerHTML = S.t && S.m ? `<nav class="xl" data-xl="map" data-id="${S.m}" data-here="photo" data-name="${esc(byId.get(S.m).name)}"></nav>` : '';
  if (!S.t) { box.innerHTML = ''; $('next').innerHTML = ''; return; }
  if (!S.m) { box.innerHTML = `<p class="big">${fmtET(S.t)}</p><p class="tg">選是在哪張地圖拍的，就看得到天氣。</p>`; $('next').innerHTML = ''; return; }
  const key = getWeatherAt(S.m, S.t), only = new Set(getWeatherTable(S.m).map((x) => x[1])).size === 1, from = weatherRunStart(S.m, [key], null, S.t);
  let to = Math.floor(S.t / WEATHER_PERIOD) * WEATHER_PERIOD + WEATHER_PERIOD; while (getWeatherAt(S.m, to) === key && to - S.t < 40 * WEATHER_PERIOD) to += WEATHER_PERIOD;
  const before = getWeatherAt(S.m, from - 1), after = getWeatherAt(S.m, to);
  box.innerHTML = `<p class="big">${fmtET(S.t)}<span>${esc(wx(key))}</span></p>
    <p class="tg">${only ? `這張地圖永遠是${esc(wi(key).name)}。` : `這段${esc(wi(key).name)}從 ${date(from)}${clock(from)} 到 ${clock(to)}，前面是${esc(wi(before).name)}，後面是${esc(wi(after).name)}。`}</p>`;
  $('next').innerHTML = nextHtml(now);
}
/** 不記得在哪拍的：那一刻每張地圖的天氣 */
function others() {
  if (!$('clearWx').open || !S.t) return;
  const by = new Map(); for (const m of MAPS) { const k = getWeatherAt(m.id, S.t); (by.get(k) || by.set(k, []).get(k)).push(m); }
  $('all').innerHTML = [...by].sort((a, b) => b[1].length - a[1].length).map(([k, l]) => `<div class="wxr"><b>${esc(wx(k))}</b><div>${l.map((m) => `<button type="button" class="btn" data-m="${m.id}" aria-pressed="${m.id === S.m}">${esc(m.name)}</button>`).join('')}</div></div>`).join('');
}
function draw() { result(); others(); url(); }

// ── 截圖 ──
function take(file) {
  if (!file) return;
  const r = fromFile(file);
  if (shotUrl) URL.revokeObjectURL(shotUrl);
  shotUrl = URL.createObjectURL(file); $('shot').src = shotUrl; $('shot').hidden = false; $('drop').classList.add('has');
  S.src = r.from === 'name' ? '從檔名讀到的時間。' : r.from === 'file' ? '檔名裡沒有時間，用的是檔案的修改時間。圖要是下載來的，這會是下載的時間，請自己改。' : '這張圖沒有帶拍攝時間，請在下面填。';
  S.t = r.ms || 0; draw(); if (!r.ms) $('at').focus();
}
function setMap(m) { S.m = byId.has(m) ? m : 0; try { if (S.m) localStorage.setItem(LS, S.m); } catch (e) { /* 只是下次要再選一次 */ } draw(); }

$('shot').addEventListener('error', () => { $('shot').hidden = true; });
$('file').addEventListener('change', (e) => { take(e.target.files[0]); e.target.value = ''; });
document.addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); $('drop').classList.add('over'); } });
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('drop').classList.remove('over'); });
document.addEventListener('drop', (e) => { $('drop').classList.remove('over'); const f = [...(e.dataTransfer?.files || [])].find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); take(f); } });
document.addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); take(f); } });
$('at').addEventListener('change', (e) => { const t = new Date(e.target.value).getTime(); S.t = t >= Date.UTC(2013, 7, 1) && t < 4e12 ? t : 0; S.src = e.target.value && !S.t ? '這個時間遊戲還沒開。' : ''; draw(); });
$('nowBtn').addEventListener('click', () => { S.t = Math.floor(Date.now() / 1000) * 1000; S.src = ''; draw(); });
$('map').addEventListener('change', (e) => setMap(+e.target.value));
$('next').addEventListener('change', (e) => { if (e.target.id === 'tol') S.w = +e.target.value; else S.any = !e.target.checked; const id = e.target.id; draw(); $(id).focus(); });
$('next').addEventListener('click', (e) => { if (e.target.id === 'ics') { const n = window.SGT_ics.save(wins.map(event), `FF14 拍照 ${byId.get(S.m).name}`, 'Photo'); $('said').textContent = `存了 ${n} 筆，每筆提前 10 分鐘提醒。`; } });
$('clearWx').addEventListener('toggle', others);
$('all').addEventListener('click', (e) => { const b = e.target.closest('[data-m]'); if (b) { setMap(+b.dataset.m); $('all').querySelector(`[data-m="${b.dataset.m}"]`).focus(); } });
window.addEventListener('popstate', () => { read(); draw(); });

initWeatherTables('../../data/maps.json').then(() => {
  MAPS = getMapsData().filter((m) => getWeatherTable(m.id) && !TWICE.includes(m.id) && (['city', 'field', 'housing'].includes(m.type) || FIELD.includes(m.id)));
  MAPS.sort((a, b) => FIELD.includes(a.id) - FIELD.includes(b.id) || (parseFloat(a.patch) < 3 ? 2 : Math.floor(parseFloat(a.patch))) - (parseFloat(b.patch) < 3 ? 2 : Math.floor(parseFloat(b.patch))));
  byId = new Map(MAPS.map((m) => [m.id, m]));
  const g = new Map(); for (const m of MAPS) { const k = group(m); (g.get(k) || g.set(k, []).get(k)).push(m); }
  $('map').innerHTML = '<option value="">選地圖</option>' + [...g].map(([k, l]) => `<optgroup label="${esc(k)}">${l.map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</optgroup>`).join('');
  read(); draw(); $('load').hidden = true; $('main').hidden = false;
}).catch((e) => { $('load').textContent = '載入失敗：' + e.message + '。重新整理再試一次。'; });
