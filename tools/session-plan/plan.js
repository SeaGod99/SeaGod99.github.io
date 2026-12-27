/* plan.js — 上線行程表的算法：哪幾天上線、每個目標遇得到幾天、那一天照什麼順序去
 *
 * 不碰畫面、不讀存檔。時間窗由 assets/js/window-calc.js 算好傳進來（真實時間毫秒），這裡只拿它和「你上線的時段」比。
 *
 *   sessionsOf(cfg, now)               接下來 14 天各從幾點到幾點
 *   analyse(items, sessions, now, stay)  每個目標在哪幾天遇得到（wins 是它的時間窗）
 *   schedule(rows, sesId, stay)        那一天的順序：越少遇到的越先排，放不下的另外列
 */
export const DAYS = 14;
export const RARE = 3;                      // 14 天裡遇得到的天數在這以內＝少見
export const STAYS = [5, 10, 15, 20, 30];
export const MIN = 60000;
const LEAST = MIN;                          // 剩不到一分鐘的就當成結束了（最短的窗只有 87.5 秒，不能設更長）
export const WD = ['日', '一', '二', '三', '四', '五', '六'];

const isMin = (n) => Number.isInteger(n) && n >= 0 && n < 1440 && n % 30 === 0;
/** 一段上線時間 [開始, 結束]（當天第幾分鐘；結束不比開始晚＝到隔天）；null＝不上線 */
const span = (v, d) => (v === null ? null : Array.isArray(v) && v.length === 2 && v.every(isMin) ? [v[0], v[1]] : d);

export function cleanCfg(c) {
  c = c && typeof c === 'object' && !Array.isArray(c) ? c : {};
  const o = { wk: span(c.wk, [1200, 0]), we: span(c.we, [840, 0]), stay: STAYS.includes(c.stay) ? c.stay : 10,
    mine: c.mine !== false, rare: typeof c.rare === 'boolean' ? c.rare : null, log: c.log === true, day: {}, skip: {} };
  for (const [k, v] of Object.entries(c.day || {})) if (/^\d{4}-\d\d-\d\d$/.test(k)) { const s = span(v, undefined); if (s !== undefined) o.day[k] = s; }
  for (const [k, v] of Object.entries(c.skip || {})) if (/^\d{4}-\d\d-\d\d$/.test(k) && Array.isArray(v)) { const l = [...new Set(v.filter((x) => typeof x === 'string'))]; if (l.length) o.skip[k] = l; }
  return o;
}
const idOf = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

/** 接下來 14 天。昨晚跨過午夜、現在還沒結束的那一段也算（排在最前面）。 */
export function sessionsOf(cfg, now) {
  const t = new Date(now), out = [];
  for (let i = -1; i < DAYS; i++) {
    const d = new Date(t.getFullYear(), t.getMonth(), t.getDate() + i), id = idOf(d), dow = d.getDay();
    const own = id in cfg.day, sp = own ? cfg.day[id] : dow === 0 || dow === 6 ? cfg.we : cfg.wk;
    // 用日期建構子算，不用「加幾毫秒」：有日光節約時間的地方一天不一定是 24 小時
    const at = (m, plus) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + plus, 0, m).getTime();
    const s = sp ? at(sp[0], 0) : 0, e = sp ? at(sp[1], sp[1] <= sp[0] ? 1 : 0) : 0, live = !!sp && e - now >= LEAST;
    if (i < 0 && !live) continue;
    out.push({ id, m: d.getMonth() + 1, d: d.getDate(), dow, span: sp, own, s, e, live });
  }
  return out;
}

/**
 * 時間窗和一段上線時間重疊的部分（a～b）。
 * 重疊的時間要夠抓 stay 分鐘才算（窗本來就比較短的，要整個窗）——剛上線就只剩 3 分鐘的不算遇得到。
 * 「夠不夠」只看上線時段，不看現在幾點：不然正在等的那一個，剩下的時間一少就會從表上不見。
 */
export function opensIn(wins, ses, now, stay) {
  const out = [];
  for (const w of wins) {
    if (w.ws >= ses.e) break;
    const s = Math.max(w.ws, ses.s), a = Math.max(s, now), b = Math.min(w.we, ses.e);
    if (b - s >= Math.min(stay * MIN, w.we - w.ws) && b - a >= LEAST) out.push({ ws: w.ws, we: w.we, a, b });
  }
  return out;
}

/** items：[{ it, wins }] → 每個加上 days（{ 日期: 重疊的段 }）與 n（14 天裡遇得到幾天） */
export function analyse(items, sessions, now, stay) {
  const live = sessions.filter((x) => x.live);
  return items.map(({ it, wins }) => {
    const days = {}; let n = 0;
    for (const x of live) { const o = opensIn(wins, x, now, stay); if (o.length) { days[x.id] = o; n++; } }
    return { it, wins, days, n };
  });
}

/**
 * 那一天照什麼順序去。
 * 越少遇得到的越先挑時間（同樣少的，這天開越少次的先），每個挑「還空著、而且最早」的一段；一個目標只排一次。
 * 窗比 stay 短的就用整個窗；快關了、只剩一點的，後面還有完整的可以挑就不挑它。
 * 排完再補一輪：放不下的改成第一個挑，如果原本排好的一個都沒少，就照新的。
 * @returns { rows: [{ r, o, at, end }]（照時間）, left: [r] }
 */
export function schedule(list, sesId, stay) {
  const long = stay * MIN, need = (o) => Math.min(long, o.b - o.a), full = (o) => need(o) >= Math.min(long, o.we - o.ws);
  const first = (o, rows) => {                                                      // rows 照時間排，撞到就往後挪
    let at = o.a;
    for (const p of rows) if (at < p.end && at + need(o) > p.at) at = p.end;
    return at + need(o) <= o.b ? at : null;
  };
  const place = (order) => {
    const rows = [], left = [];
    for (const r of order) {
      const os = r.days[sesId];
      let hit = null;
      for (const o of [...os.filter(full), ...os.filter((x) => !full(x)).sort((x, y) => need(y) - need(x))]) {
        const at = first(o, rows);
        if (at != null) { hit = { r, o, at, end: at + need(o) }; break; }
      }
      if (!hit) { left.push(r); continue; }
      const i = rows.findIndex((p) => p.at > hit.at);
      rows.splice(i < 0 ? rows.length : i, 0, hit);
    }
    return { rows, left };
  };
  const mine = (r) => (r.it.mine === false ? 1 : 0);
  let order = list.filter((r) => r.days[sesId]).sort((x, y) => (x.n - y.n) || (x.days[sesId].length - y.days[sesId].length) || (mine(x) - mine(y)) ||
    (x.days[sesId][0].a - y.days[sesId][0].a) || (x.it.key < y.it.key ? -1 : 1));
  let best = place(order);
  for (const r of best.left.slice(0, 40)) {
    const next = [r, ...order.filter((x) => x !== r)], got = place(next);
    if (got.rows.length > best.rows.length && best.rows.every((p) => !got.left.includes(p.r))) { best = got; order = next; }
  }
  return best;
}

const hm = (ms) => { const d = new Date(ms); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
/** 20:14；過了午夜的寫「隔天 01:20」（ses 不給就不寫） */
export function clock(ms, ses) { return (ses && new Date(ms).getDate() !== ses.d ? '隔天 ' : '') + hm(ms); }
export function dateText(ms) { const d = new Date(ms); return (d.getMonth() + 1) + '/' + d.getDate() + '（' + WD[d.getDay()] + '）'; }
export const minText = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
export function gapText(ms) { const m = Math.round(ms / MIN), h = Math.floor(m / 60); return h ? h + ' 小時' + (m % 60 ? ' ' + (m % 60) + ' 分' : '') : m + ' 分鐘'; }
