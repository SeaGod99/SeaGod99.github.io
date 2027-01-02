// plan.js — 宇宙工具還要做幾個任務的算法與存檔格式（/tools/cosmic-tools/）。不碰畫面，validate-cosmic-tools.mjs 核對。
//
// 規則（出處見知識庫 §4.164）：
//   研究資料是累計的，升階不會扣；每一階有上限，超過的就浪費掉；上限是 0 的那幾種，在這一階還拿不到。
//   銀星拿 4 倍、金星 5 倍，再乘上分析效率的加成，小數捨去。加成看「整個計畫做完幾把」，每個職業都吃得到。
//   連續任務要把前面幾個都拿到金星才會出現，所以整串算一份、花掉的次數也是整串。
//
// 存檔 ffxiv_cosmic_tools＝{ v, at:{職業: 現在第幾階 1～14，沒有＝1}, off:{職業: 1＝不打算做}, have:{職業:[五種研究資料]}, star:[六種難度：0 不做、1 普通、2 銀星、3 金星],
//   planet:0 都做｜1 渴望灣｜2 行星法恩娜, when:1＝限時段或天氣的也算, job }
export const LS = 'ffxiv_cosmic_tools', KIND = ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ'], RANK = ['D階', 'C階', 'B階', 'A階', 'A階高難', 'A階高難+'], LV = [10, 50, 90, 100, 100, 100];
const obj = (o) => o && typeof o === 'object' && !Array.isArray(o) ? o : {};
const num = (v, max) => { v = Math.floor(Number(v)); return v > 0 ? Math.min(v, max) : 0; };

/** → { o } 讀到的存檔｜{} 沒存過｜{ bad:true } 讀不出來（這時候不可以寫，會蓋掉原本的） */
export function read() {
  try { const t = localStorage.getItem(LS); if (!t) return {}; const o = JSON.parse(t); return o && typeof o === 'object' && !Array.isArray(o) ? { o } : { bad: true }; } catch (e) { return { bad: true }; }
}
export function clean(raw, D) {
  const r = obj(raw), S = { at: {}, off: {}, have: {}, star: [3, 3, 3, 3, 0, 0], planet: num(r.planet, 2), when: r.when ? 1 : 0, job: '' };
  for (const [a] of D.jobs) {
    const at = num(obj(r.at)[a], 14); if (at > 1) S.at[a] = at; if (obj(r.off)[a]) S.off[a] = 1;
    const h = obj(r.have)[a]; if (Array.isArray(h)) S.have[a] = D.kinds.map((k, i) => num(h[i], 9999));
    if (r.job === a) S.job = a;
  }
  if (Array.isArray(r.star) && r.star.length === 6) S.star = r.star.map((v) => num(v, 3));
  return S;
}

/** 現在第幾階。第一把接了任務就有、不用資料，所以還沒開始的也當成第 1 階 */
export const stage = (S, a) => S.at[a] || 1;
/** 手上的資料：沒填的至少有「升到現在這一階」要的量（不然升不上來），也不會超過這一階的上限 */
export function held(D, S, a) {
  const at = stage(S, a), h = S.have[a] || [];
  return D.kinds.map((k, i) => Math.max(k.req[at - 1], Math.min(h[i] || 0, k.cap[at - 1])));
}
/** 做第 target 階的時候有幾 % 加成 */
export const planOf = (D, target) => D.tiers.findIndex(([a, b]) => target >= a && target <= b);
export function bonusOf(D, S, target) {
  const top = D.tiers.find(([a, b]) => target >= a && target <= b)[1], n = D.jobs.filter(([a]) => stage(S, a) >= top).length;
  return { top, n, pct: D.bonus[Math.min(n, 5)] };
}

/** 選到的難度裡，第 j 個職業接得到的任務：{ m:最後那一個, ids:整串, c:要做幾個, q:[五種資料，已乘星級、還沒乘加成的每一個任務] } */
export function choices(D, S, j, level) {
  const by = D._by || (D._by = new Map(D.missions.map((m) => [m[0], m]))), out = [], can = (m) => S.star[m[2] - 1] && !(level && level < LV[m[2] - 1]) && !(S.planet && (S.planet === 2) !== (m[0] > D.moon)) && !(m[3] && !S.when);
  for (const m of D.missions) {
    if (!m[6].some((x) => x[0] === j) || !can(m)) continue;
    const line = [m]; let ok = true;
    for (let p = by.get(m[4]); p; p = by.get(p[4])) { if (!can(p) || S.star[p[2] - 1] !== 3) ok = false; line.unshift(p); }
    if (!ok) continue;
    out.push({ m, ids: line.map((x) => x[0]), c: line.length, q: line.map((x) => { const r = [0, 0, 0, 0, 0], k = D.star[S.star[x[2] - 1] - 1]; for (const [jj, t, n] of x[6]) if (jj === j) r[t] += n * k; return r; }) });
  }
  return out;
}
/** 這一份實際拿到多少。open＝這一階收得下哪幾種 */
export const gain = (u, pct, open) => [0, 1, 2, 3, 4].map((k) => open[k] ? u.q.reduce((s, r) => s + Math.floor(r[k] * (100 + pct) / 100 + 1e-9), 0) : 0);

/**
 * 最少要幾個：找 x ≥ 0 讓 Σ g·x ≥ need、Σ c·x 最小（g 已經剪到不超過 need）。
 * 先解對偶（max need·y，g·y ≤ c），只有五個變數；y 就是每種資料一點值幾個任務，拿來排划算度，也拿來當整數解的下界。
 * → { n, take:[[u 的序, 幾次]…], y, lp, sure:這是不是證明過的最少 }；湊不到回 { miss:[哪幾種] }
 */
export function solve(list, need, limit = 4000) {
  const dim = [0, 1, 2, 3, 4].filter((k) => need[k] > 0);
  if (!dim.length) return { n: 0, take: [], y: [0, 0, 0, 0, 0], lp: 0, sure: true };
  const miss = dim.filter((k) => !list.some((u) => u.g[k] > 0)); if (miss.length) return { miss };
  let L = list.map((u, i) => ({ i, c: u.c, g: dim.map((k) => Math.min(u.g[k], need[k])) })).filter((u) => u.g.some(Boolean));
  L = L.filter((u, a) => !L.some((v, b) => b !== a && v.c <= u.c && v.g.every((x, k) => x >= u.g[k]) && (b < a || v.c < u.c || v.g.some((x, k) => x > u.g[k]))));   // 每一項都不如別人的不用看
  const R = dim.map((k) => need[k]), w = dim.length, h = L.length;
  // 單形法：變數 y（w 個）＋每條限制一個鬆弛變數
  const T = L.map((u, r) => [...u.g, ...Array.from({ length: h }, (_, c) => +(c === r)), u.c]), z = [...R.map((v) => -v), ...Array(h).fill(0), 0], base = L.map((_, r) => w + r);
  for (let it = 0; it < 500; it++) {
    let col = -1; for (let c = 0; c < w + h; c++) if (z[c] < -1e-9) { if (it > 60) { col = c; break; } if (col < 0 || z[c] < z[col]) col = c; }       // 轉太久改用 Bland 規則，避免打轉
    if (col < 0) break;
    let row = -1, best = Infinity; for (let r = 0; r < h; r++) if (T[r][col] > 1e-9) { const q = T[r][w + h] / T[r][col]; if (q < best - 1e-12 || (q < best + 1e-12 && base[r] < base[row])) { best = q; row = r; } }
    const p = T[row][col]; for (let c = 0; c <= w + h; c++) T[row][c] /= p;
    for (let r = 0; r < h; r++) if (r !== row && T[r][col]) { const f = T[r][col]; for (let c = 0; c <= w + h; c++) T[r][c] -= f * T[row][c]; }
    const f = z[col]; for (let c = 0; c <= w + h; c++) z[c] -= f * T[row][c];
    base[row] = col;
  }
  const y = Array(w).fill(0); base.forEach((b, r) => { if (b < w) y[b] = T[r][w + h]; });
  const lp = z[w + h], yy = [0, 0, 0, 0, 0]; dim.forEach((k, i) => { yy[k] = y[i]; });
  // 整數解：lp 是還要幾個的下界。先照小數解去掉零頭、剩下的補滿；補不滿才整個找一遍；再不行就加一個。每種都進位一定湊得到，所以一定會停
  const val = (u) => u.g.reduce((s, v, k) => s + v * y[k], 0) / u.c, sum = (u) => u.g.reduce((s, v) => s + v, 0);
  const O = L.map((u, r) => ({ ...u, x: z[w + r], e: val(u) })).sort((p, q) => q.e - p.e || sum(q) - sum(p)), cost = (l) => O.reduce((s, u, i) => s + u.c * l[i], 0);
  const up = O.map((u) => Math.ceil(u.x - 1e-7)); let sure = true;
  const tryFrom = (cnt, N) => {
    let nodes = 0; const dead = new Set(), rest = R.map((v, k) => Math.max(0, v - O.reduce((s, u, i) => s + u.g[k] * cnt[i], 0)));
    const go = (from, rem, left) => {
      if (rem.every((v) => v <= 0)) return true;
      if (++nodes > limit || rem.reduce((s, v, k) => s + v * y[k], 0) > left + 1e-7) return false;
      const key = from + '|' + left + '|' + rem.join(); if (dead.has(key)) return false;
      for (let i = from; i < O.length && nodes <= limit; i++) { if (O[i].c > left) continue; cnt[i]++; if (go(i, rem.map((v, k) => Math.max(0, v - O[i].g[k])), left - O[i].c)) return true; cnt[i]--; }
      dead.add(key); return false;
    };
    const left = N - cost(cnt); return left >= 0 && go(0, rest, left) ? cnt : nodes > limit ? null : false;
  };
  for (let N = Math.max(1, Math.ceil(lp - 1e-7)); ; N++) {
    let hit = cost(up) <= N ? up : null;
    for (let d = 0; d < 3 && !hit; d++) hit = tryFrom(O.map((u) => Math.max(0, Math.floor(u.x + 1e-7) - d)), N);
    if (!hit) { hit = tryFrom(O.map(() => 0), N); if (hit === null) sure = false; }
    if (hit) return { n: cost(hit), take: O.map((u, i) => [u.i, hit[i]]).filter((x) => x[1]), y: yy, lp, sure };
  }
}

/**
 * 從現在做到第 goal 階，一階一階算。多拿的帶到下一階（不超過上限）。
 * opt：level＝職業等級（0＝不管）。難度有等級限制：現在這一階照這個等級，後面幾階工具要求的等級更高就照工具的、pct＝指定加成、from＝[第幾階, 手上的資料]、pick＝把接得到的任務換掉（plain）
 * → { n, steps:[{ to, pct, need, n, y, gains, list, take:[[choice, 幾次, 一份拿多少]…] }], cur, miss, at }
 */
export function route(D, S, a, goal, opt = {}) {
  const j = D.jobs.findIndex((x) => x[0] === a), steps = [], made = {}; let [at, cur] = opt.from || [stage(S, a), held(D, S, a)], n = 0;
  for (; at < goal; at++) {
    const lv = !opt.level ? 0 : steps.length ? Math.max(opt.level, D.lv[at - 1]) : opt.level, tier = LV.filter((v) => !lv || lv >= v).length;
    const list = made[tier] || (made[tier] = (opt.pick || ((l) => l))(choices(D, S, j, lv)));
    const pct = opt.pct != null ? opt.pct : bonusOf(D, S, at + 1).pct, open = D.kinds.map((k) => k.cap[at - 1] > 0), need = D.kinds.map((k, i) => Math.max(0, k.req[at] - cur[i]));
    const gains = list.map((u) => gain(u, pct, open)), r = solve(list.map((u, i) => ({ c: u.c, g: gains[i] })), need);
    if (r.miss) return { n, steps, miss: r.miss, at: at + 1, list, need, pct, gains };
    steps.push({ to: at + 1, pct, need, n: r.n, y: r.y, lp: r.lp, sure: r.sure, gains, list, take: r.take.map(([i, c]) => [list[i], c, gains[i]]) });
    for (const [i, c] of r.take) cur = cur.map((v, k) => v + gains[i][k] * c);
    cur = cur.map((v, k) => Math.min(v, D.kinds[k].cap[at])); n += r.n;               // 做完就去升階，所以用下一階的上限收
  }
  return { n, steps, cur };
}
/** 不挑任務（同一種難度、同一顆星球的平均），當成「看到什麼做什麼」的估計 */
export const plain = (D) => (list) => {
  const by = new Map();
  for (const u of list) { if (u.c > 1 || u.m[3]) continue; const k = u.m[2] + (u.m[0] > D.moon ? 'b' : 'a'); if (!by.has(k)) by.set(k, []); by.get(k).push(u); }
  return [...by.values()].map((l) => ({ m: l[0].m, ids: [], c: 1, q: [[0, 1, 2, 3, 4].map((t) => l.reduce((s, u) => s + u.q[0][t], 0) / l.length)] }));
};

/**
 * 好幾把都要做到 top（9＝初級計畫、14＝中級計畫）：一把一把做完，少的先做。
 * 做完的越多加成越高，所以大的留到加成高的時候最省（排序不等式）。
 * → { n, flat: 每把輪流做、吃不到新加成的次數, order:[{ a, n, pct }], miss:[做不完的職業] }
 */
export function queue(D, S, top, levelOf = () => 0) {
  const p = D.tiers.findIndex((t) => t[1] === top), from = D.tiers[p][0] - 1, done = bonusOf(D, S, top).n, miss = [], memo = {};
  const cost = (a, pct) => { const k = a + pct; return memo[k] || (memo[k] = route(D, S, a, top, { pct, level: levelOf(a), from: stage(S, a) >= Math.max(from, 1) ? null : [from, D.kinds.map((x) => x.req[from - 1])] })); };
  const now = bonusOf(D, S, top).pct, left = D.jobs.map(([a]) => a).filter((a) => !S.off[a] && stage(S, a) < top).filter((a) => { if (!cost(a, now).miss) return true; miss.push(a); return false; });
  left.sort((a, b) => cost(a, now).n - cost(b, now).n);
  const order = left.map((a, i) => { const pct = D.bonus[Math.min(done + i, 5)]; return { a, pct, n: cost(a, pct).n }; });
  return { n: order.reduce((s, o) => s + o.n, 0), flat: left.reduce((s, a) => s + cost(a, now).n, 0), order, miss };
}
