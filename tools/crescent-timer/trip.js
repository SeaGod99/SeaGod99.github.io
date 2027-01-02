// trip.js — 新月島計時板的時間算法（/tools/crescent-timer/）。純函式，時刻一律毫秒；不碰畫面，validate-crescent.mjs 核對。
//
// 台服客戶端寫的：停留 180 分鐘、知見水晶的增益 30 分鐘（祈禱、架招、愛之歌的技能說明）。
// 國際服玩家整理的：撒嬌甕每 30 分鐘一次、南北輪流，新分線第一個是進去約 10 分鐘後的北甕；
//   遭遇戰時間到自己出現的要隔 2 小時、要先打怪的隔 1 小時。所以畫面寫「大約幾點之後」，不寫「幾點出現」。
const M = 60e3;
export const LS = 'ffxiv_crescent_trip';
export const STAY = 180 * M, POT = 30 * M, FIRST = 10 * M, BUFF = 30 * M, AGAIN = { self: 120 * M, mob: 60 * M }, STAY_WARN = 10 * M;
export const KINDS = [['pot', '撒嬌甕'], ['ce', '遭遇戰'], ['buff', '增益'], ['stay', '停留時間']];
const other = (s) => s === 'n' ? 's' : 'n', ts = (v, now) => Number.isFinite(v) && v > now - 864e5 && v < now + 864e5 ? v : 0, int = (v) => Number.isInteger(v) && v > 0 ? Math.min(v, 999) : 0;

/** 存檔 → 狀態。超過一天的時刻一律當作沒有（忘了按離島，隔天再開不該看到昨天的倒數） */
export function clean(raw, D, now) {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}, n = r.n || {}, S = { in: ts(r.in, now), pot: null, buff: ts(r.buff, now), ce: {}, n: { ce: int(n.ce), fate: int(n.fate), pot: int(n.pot) }, base: null, hist: [], al: KINDS.map((k) => k[0]).filter((k) => k !== 'ce') };
  if (r.pot && (r.pot.s === 'n' || r.pot.s === 's') && ts(r.pot.at, now)) S.pot = { s: r.pot.s, at: r.pot.at };
  for (const c of D.ce) { const t = ts((r.ce || {})[c[0]], now); if (t) S.ce[c[0]] = t; }
  if (r.in && !S.in) { S.n = { ce: 0, fate: 0, pot: 0 }; S.pot = null; S.ce = {}; S.buff = 0; }
  if (S.in && Array.isArray(r.base) && r.base.length === 2 && r.base.every((v) => v >= 0)) S.base = r.base;
  S.hist = (Array.isArray(r.hist) ? r.hist : []).filter((h) => h && h.in > 0 && h.out >= h.in && h.n).slice(-30);
  if (Array.isArray(r.al)) S.al = KINDS.map((k) => k[0]).filter((k) => r.al.includes(k));
  return S;
}

/** 已知某一次（s 在 at 出現）→ 上一個與下一個。at 在未來＝還沒有任何一次 */
export function pots(p, now) {
  if (!p) return null;
  const k = Math.floor((now - p.at) / POT), side = (i) => i % 2 ? other(p.s) : p.s;
  return { last: k >= 0 ? { s: side(k), at: p.at + k * POT } : null, next: k >= 0 ? { s: side(k + 1), at: p.at + (k + 1) * POT } : { s: p.s, at: p.at } };
}
/** 「北甕在每小時的第 15 分」→ 最近一次的時刻 */
export function atMinute(min, now) { const d = new Date(now); d.setMinutes(min, 0, 0); return d.getTime() > now ? d.getTime() - 60 * M : d.getTime(); }
export const ceAgain = (c, t) => t + (c[4] ? AGAIN.mob : AGAIN.self);

/** 會叫人的時刻：[{key, kind, at, title, body}]。剛過去的那一個也要留著——只給「下一個」的話，倒數到 0 的那一秒它就不在清單裡了，永遠不會響 */
export function events(S, D, now) {
  const out = [], p = pots(S.pot, now), pos = (x) => '(' + x[1].toFixed(1) + ', ' + x[2].toFixed(1) + ')';
  for (const q of p ? [p.last, p.next] : []) if (q) out.push({ key: 'pot:' + q.at, kind: 'pot', at: q.at, title: (q.s === 'n' ? '北甕' : '南甕') + '出現了', body: D.potAt[q.s][0] + ' ' + pos(D.potAt[q.s]) });
  for (const c of D.ce) if (S.ce[c[0]]) { const t = ceAgain(c, S.ce[c[0]]); out.push({ key: 'ce:' + c[0] + ':' + t, kind: 'ce', at: t, title: c[1] + ' 可能又出現了', body: '(' + c[2].toFixed(1) + ', ' + c[3].toFixed(1) + ')' + (c[4] ? '，要先打 ' + c[4][0] : '') }); }
  if (S.buff) out.push({ key: 'buff:' + S.buff, kind: 'buff', at: S.buff + BUFF, title: '增益沒了', body: '回知見水晶旁邊再上一次' });
  if (S.in) out.push({ key: 'stay:' + S.in, kind: 'stay', at: S.in + STAY - STAY_WARN, title: '停留時間剩 10 分鐘', body: '時間到就會離開新月島' });
  return out.filter((e) => S.al.includes(e.kind));
}

/** 過去幾趟平均一小時、一趟各多少；got＝[銀幣, 金幣]，只算有填的那幾趟 */
export function average(hist) {
  const h = hist.filter((x) => x.out - x.in >= 10 * M); if (!h.length) return null;
  const hours = (l) => l.reduce((a, x) => a + (x.out - x.in), 0) / 36e5, g = h.filter((x) => Array.isArray(x.got));
  return { trips: h.length, ce: h.reduce((a, x) => a + x.n.ce, 0) / h.length, hour: hours(h) / h.length, silver: g.length ? g.reduce((a, x) => a + x.got[0], 0) / hours(g) : 0, gold: g.length ? g.reduce((a, x) => a + x.got[1], 0) / hours(g) : 0 };
}

const p2 = (n) => String(n).padStart(2, '0');
export const clock = (t) => { const d = new Date(t); return p2(d.getHours()) + ':' + p2(d.getMinutes()); };
export const left = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h ? h + ':' + p2(m) + ':' + p2(s % 60) : m + ':' + p2(s % 60); };
