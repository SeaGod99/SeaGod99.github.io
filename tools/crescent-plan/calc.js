// calc.js — 新月島還要打幾場的算法與存檔格式（/tools/crescent-plan/；計時板離島時也寫這份的 have）。不碰畫面，validate-crescent.mjs 核對。
//
// 價錢、每級經驗都來自 data/crescent.json（台服客戶端）。「一場給多少」遊戲資料裡沒有，GIVE 是國際服 7.3 玩家整理的，畫面上可以自己改。
// 存檔 ffxiv_crescent_plan＝{ v, have:{道具 id: 個數}, jobs:{輔助職業 id:[等級 0＝還沒拿到, 要不要練滿]}, gear:{那一套頭部的道具 id:[目標, [五件現在的階段]]},
//   want:{'貨幣:道具': 幾個}, give:{s, x} }。階段：0 沒有、1 本體、2 +1、3 +2。
export const LS = 'ffxiv_crescent_plan', SILVER = 45043, GOLD = 45044, STONE = 47868, RARE = 47866;
export const GIVE = { s: 200, x: 480 }, POT = { s: [100, 300, 1000], g: [160, 480, 1600] }, FATE = { s: 30, x: 80 };
const obj = (o) => o && typeof o === 'object' && !Array.isArray(o) ? o : {};
const num = (v, max) => { v = Math.floor(Number(v)); return v > 0 ? Math.min(v, max) : 0; };

/** → { o } 讀到的存檔｜{} 沒存過｜{ bad:true } 讀不出來（這時候不可以寫，會蓋掉原本的） */
export function read() {
  try { const t = localStorage.getItem(LS); if (!t) return {}; const o = JSON.parse(t); return o && typeof o === 'object' && !Array.isArray(o) ? { o } : { bad: true }; } catch (e) { return { bad: true }; }
}
export function setHave(patch) {
  const r = read(); if (r.bad) return false;
  const o = r.o || { v: 1 }; o.have = Object.assign({}, obj(o.have), patch);
  try { localStorage.setItem(LS, JSON.stringify(o)); return true; } catch (e) { return false; }
}
export function clean(raw, D) {
  const r = obj(raw), S = { have: {}, jobs: {}, gear: {}, want: {}, give: { s: num(obj(r.give).s, 9999) || GIVE.s, x: num(obj(r.give).x, 99999) || GIVE.x } };
  for (const id of D.cur.map((c) => c[0]).concat(D.step.flat().map((m) => m[0]))) { const n = num(obj(r.have)[id], 99999); if (n) S.have[id] = n; }
  for (const j of D.jobs) { const v = obj(r.jobs)[j[0]]; if (Array.isArray(v)) S.jobs[j[0]] = [num(v[0], j[2].length + 1), v[1] ? 1 : 0]; }
  for (const s of D.sets) { const k = s[3][0][0], v = obj(r.gear)[k]; if (Array.isArray(v) && Array.isArray(v[1])) S.gear[k] = [num(v[0], 3), s[3].map((_, i) => num(v[1][i], 3))]; }
  for (const g of D.goods) { const k = g[0] + ':' + g[2], n = num(obj(r.want)[k], 99); if (n) S.want[k] = n; }
  return S;
}

/** 這個輔助職業從 lv 練到滿還要多少經驗（lv 0＝還沒拿到，拿到就是 1 級） */
export const jobXp = (job, lv) => job[2].slice(Math.max(lv, 1) - 1).reduce((a, b) => a + b, 0);

/**
 * owned(貨幣:道具)＝收藏圖鑑裡已經有的，不再算進去。
 * → { xp, cur:{貨幣:{gear, job, goods, need, have, short}}, mat:{材料:{need, have, short}}, runs:{s, x, n}, any }
 *   材料先扣掉身上有的，買得到的換成貨幣；沒有賣的（妖金絲）留在 mat。runs＝遭遇戰場數，銀幣和經驗是同一場一起拿的，所以取大的。
 */
export function need(D, S, owned) {
  const cur = {}, mat = {}, pay = (c, n, why) => { cur[c][why] += n; cur[c].need += n; }; let xp = 0, any = false;
  for (const [c] of D.cur) cur[c] = { gear: 0, job: 0, goods: 0, need: 0, have: S.have[c] || 0, short: 0 };
  for (const j of D.jobs) {
    const v = S.jobs[j[0]]; if (!v || !v[1]) continue; any = true;
    xp += jobXp(j, v[0]); if (!v[0] && j[3][0] === 'buy') pay(j[3][1], j[3][2], 'job');
  }
  for (const s of D.sets) {
    const v = S.gear[s[3][0][0]]; if (!v || !v[0]) continue; any = true;
    v[1].forEach((at) => { for (let k = at; k < v[0]; k++) for (const [id, n] of D.step[k]) { if (cur[id]) pay(id, n, 'gear'); else mat[id] = (mat[id] || 0) + n; } });
  }
  for (const id in mat) {
    const m = mat[id] = { need: mat[id], have: S.have[id] || 0, short: 0 }; m.short = Math.max(0, m.need - m.have);
    if (D.price[id]) pay(D.price[id][0], D.price[id][1] * m.short, 'gear');
  }
  for (const g of D.goods) { const k = g[0] + ':' + g[2], n = S.want[k]; if (!n || owned(k)) continue; any = true; pay(g[0], g[1] * n, 'goods'); }
  for (const c in cur) cur[c].short = Math.max(0, cur[c].need - cur[c].have);
  const s = Math.ceil(cur[SILVER].short / S.give.s), x = Math.ceil(xp / S.give.x);
  return { xp, cur, mat, any, runs: { s, x, n: Math.max(s, x) } };
}
