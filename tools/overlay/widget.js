/* widget.js — 浮動小窗的內容（2026-12-26）
 *
 * 只負責「把現在的時刻變成一段 HTML」，不碰視窗、不碰存檔——主頁的預覽和浮動小窗畫的是同一份。
 * 時間窗一律走 assets/js/window-calc.js、天氣走 eorzea-weather.js、重置時間走 tools/now/reset-clock.js，這裡不重算。
 */
import { nextWindows, statusOf } from '../../assets/js/window-calc.js';
import { WEATHER_PERIOD, WEATHER_INFO, getWeatherAt } from '../../assets/js/eorzea-weather.js';
import { etParts, etPhase } from '../../assets/js/et-bar.js';
import { nextReset, isDone } from '../now/reset-clock.js';

export const SOON_SECS = 15 * 60;       // 與「現在能做什麼」同一個門檻
export const WX_MAX = 4;
export const KINDS = [['fish', '目標魚'], ['node', '採集點'], ['wx', '天氣目標'], ['island', '無人島動物'], ['log', '還沒做的探索筆記']];
export const ROWS = [3, 5, 8, 12];
export const LEADS = [[0, '開窗的時候'], [60, '開窗前 1 分鐘'], [180, '開窗前 3 分鐘'], [300, '開窗前 5 分鐘']];
export const SIZES = [['s', '小', 13, 270], ['m', '中', 15, 310], ['l', '大', 18, 370]];
const DEF = { clock: true, real: true, wx: [], targets: true, off: ['log'], rows: 5, reset: true, size: 'm' };

/** 存檔 → 設定；缺的、不認得的一律用預設值（只是顯示設定，壞掉就當沒設過） */
export function cleanCfg(raw) {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}, c = {};
  for (const k of ['clock', 'real', 'targets', 'reset']) c[k] = typeof r[k] === 'boolean' ? r[k] : DEF[k];
  c.wx = (Array.isArray(r.wx) ? r.wx : []).map(Number).filter((x, i, a) => x > 0 && a.indexOf(x) === i).slice(0, WX_MAX);
  c.off = (Array.isArray(r.off) ? r.off : DEF.off).filter((k) => KINDS.some((x) => x[0] === k));
  c.rows = ROWS.includes(r.rows) ? r.rows : DEF.rows;
  c.size = SIZES.some((s) => s[0] === r.size) ? r.size : DEF.size;
  c.box = Array.isArray(r.box) && r.box.length === 2 && r.box.every((n) => n >= 150 && n <= 2000) ? r.box.map(Math.round) : null;   // 上次自己拉的大小
  return c;
}

export const kindOf = (it) => it.key.slice(0, it.key.indexOf(':'));

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const p2 = (n) => String(n).padStart(2, '0');

/** 秒 → 「3:07」「2 小時 13 分」「1 天 4 小時」。短的用分:秒，一眼看得完 */
export function fmtLeft(secs) {
  const s = Math.max(0, Math.floor(secs));
  if (s < 3600) return Math.floor(s / 60) + ':' + p2(s % 60);
  if (s < 86400) return Math.floor(s / 3600) + ' 小時 ' + Math.floor(s % 3600 / 60) + ' 分';
  return Math.floor(s / 86400) + ' 天 ' + Math.floor(s % 86400 / 3600) + ' 小時';
}

/**
 * 每一項現在的狀態，開著的在前、其餘依還要等多久。
 * 小窗會開一整晚，所以每一項的時間窗算好就記在 it._win，過了才重算——不是每秒把 700 個天氣時段掃一遍。
 */
export function rowsOf(items, now) {
  const out = [];
  for (const it of items) {
    if (!it._win || now >= it._win.we || now < it._at) { it._win = nextWindows(it.spec, now, { max: 1, horizon: it.horizon || 700 })[0] || null; it._at = now; }
    if (!it._win) continue;                                         // 算不出時間窗的，「現在能做什麼」頁會講
    const st = statusOf([it._win], now, SOON_SECS);
    out.push({ it, state: st.state, secs: st.secsLeft, openTs: it._win.ws });
  }
  const rank = { open: 0, soon: 1, closed: 1 };
  return out.sort((a, b) => rank[a.state] - rank[b.state] || (a.it.prio || 0) - (b.it.prio || 0) || a.secs - b.secs);
}

/** @param s { cfg, rows, total, mapName: Map, routine } ；total＝有開的種類裡一共標了幾個（0 才說「還沒標記」） */
export function widgetHtml(s, now) {
  const c = s.cfg, o = [];
  if (c.clock) {
    const { h, m } = etParts(now), d = new Date(now);
    o.push(`<section class="w-ck"><p class="w-et"><b>${p2(h)}:${p2(m)}</b><span>${esc(etPhase(h))}</span></p>` +
      `<p class="w-sub">${c.real ? `<span>現實 ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}</span>` : ''}` +
      `<span>換天氣 ${fmtLeft((WEATHER_PERIOD - now % WEATHER_PERIOD) / 1000)}</span></p></section>`);
  }
  const wx = c.wx.filter((id) => s.mapName.has(id) && getWeatherAt(id, now));
  if (wx.length) {
    const one = (k) => { const w = WEATHER_INFO[k]; return w ? `<i aria-hidden="true">${w.icon}</i>${esc(w.name)}` : esc(k); };
    o.push('<section class="w-wx"><h2>天氣</h2><ul>' + wx.map((id) => `<li><span class="w-nm">${esc(s.mapName.get(id))}</span>` +
      `<span class="w-w"><b>${one(getWeatherAt(id, now))}</b><em>接著 ${one(getWeatherAt(id, now + WEATHER_PERIOD))}</em></span></li>`).join('') + '</ul></section>');
  }
  if (c.targets) {
    const show = s.rows.slice(0, c.rows), more = s.rows.length - show.length;
    o.push('<section class="w-tg"><h2>目標</h2>' + (show.length ? '<ul>' + show.map((r) => {
      const t = r.state === 'open' ? '剩 ' + fmtLeft(r.secs) : fmtLeft(r.secs) + ' 後';
      return `<li class="${r.state}"><span class="w-nm">${esc(r.it.name)}</span><b class="w-t">${t}</b>` +
        `<small>${r.state === 'open' ? '<em>開著</em>' : ''}${esc([r.it.at, r.it.xy].filter(Boolean).join('　'))}</small></li>`;
    }).join('') + '</ul>' + (more > 0 ? `<p class="w-more">還有 ${more} 個</p>` : '')
      : `<p class="w-more">${s.total ? '標記的目標都算不出時間窗' : '還沒有標記限時的目標'}</p>`) + '</section>');
  }
  if (c.reset) {
    const left = s.routine.items.filter((it) => !isDone(it, s.routine.done, now)).map((it) => it.name);
    o.push(`<section class="w-rs"><h2>重置</h2><p class="w-sub"><span>每日 ${fmtLeft((nextReset('d', now) - now) / 1000)}</span><span>每週 ${fmtLeft((nextReset('w', now) - now) / 1000)}</span></p>` +
      (left.length ? `<p class="w-more">還沒做：${esc(left.join('、'))}</p>` : '') + '</section>');
  }
  return o.join('') || '<p class="w-more">至少選一樣要顯示的東西。</p>';
}
