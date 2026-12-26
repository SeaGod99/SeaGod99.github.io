// route.js — 製作清單的「自採路線」：把整份清單拆到底，算出要去哪幾張圖、每張圖拿什麼。
//
// 前半是純函式（node 可直接測），後半是畫面字串。事件與「✓ 已有」的進度都在 market.js，
// 這裡只負責算與畫——存量只有一份（ffxiv_market_got），三個檢視看到的是同一個數字。
//
// 挑法（1,346 種採集物有 1,253 種只在一張圖，所以多半沒得挑；有得挑的才輪到這些規則）：
//   ① 每種材料先決定「怎麼拿」：NPC 有賣的就買（可關掉）→ 採集 → NPC → 釣魚 → 打怪
//   ② 同一種材料有隨時能採的點就不排限時的；不是隱藏素材的點優先
//   ③ 只有一張圖能拿的材料決定了非去不可的圖，其餘的先塞進這些圖，塞不下才加圖
// ⚠ 地圖與站點的順序是固定的（地圖編號 → 種類 → 編號），而且**不看「還缺幾個」**：
//   這是一邊跑一邊勾的清單，勾掉一項不可以讓其他列換位置或換地圖（知識庫 §3.19）。

import { nextWindows, statusOf, etMinuteOf, fmtEtHour } from '../../assets/js/window-calc.js';

const KINDS = ['gather', 'fish', 'mob', 'npc'];
const isTimed = (n) => !!(n.spawns && n.spawns.length && n.duration);

/**
 * 整份清單拆到底。與 market.js 的 optimal() 同一套扣存量的走法，差別是這裡一律自己做、不比價。
 * @param craft   [{ itemId, qty }]
 * @param recipes Map(itemId → { yield, ingredients: [{ itemId, qty }] })
 * @param stock   { itemId: 已有數量 }
 * @param skip    (itemId) → true＝不列（省略水晶）
 * @returns { base, mid }  各是 [{ id, qty, need }]；qty＝總共要幾個、need＝扣掉已有還差幾個
 */
export function expandAll(craft, recipes, stock, skip = () => false, maxDepth = 12) {
  const pool = new Map(Object.entries(stock || {}).map(([k, v]) => [Number(k), Math.floor(Number(v))]).filter(([, v]) => v > 0));
  const base = new Map(), mid = new Map();
  const walk = (id, qty, seen, depth) => {
    const have = Math.min(pool.get(id) || 0, qty);
    if (have) pool.set(id, pool.get(id) - have);
    const need = qty - have, r = recipes.get(id);
    const leaf = !r || seen.has(id) || depth >= maxDepth;
    const bag = leaf ? base : mid;
    if (leaf || depth > 0) {
      const e = bag.get(id) || { id, qty: 0, need: 0 };
      e.qty += qty; e.need += need; bag.set(id, e);
    }
    if (leaf || !need) return;
    const batches = Math.ceil(need / (r.yield || 1)), s2 = new Set(seen).add(id);
    for (const g of r.ingredients) if (!skip(g.itemId)) walk(g.itemId, batches * g.qty, s2, depth + 1);
  };
  for (const c of craft) walk(c.itemId, c.qty, new Set(), 0);
  const list = (m) => [...m.values()].sort((a, b) => a.id - b.id);
  return { base: list(base), mid: list(mid) };
}

/**
 * @param d { nodes, spots, vendor(id), mobs(id), maps: Map, released(patch) }
 * @returns candidates(id) → 這種材料可以去哪幾站拿（同一種「怎麼拿」的全部候選）
 */
export function makeCandidates(d, { npcFirst = true } = {}) {
  const ok = (id) => { const m = d.maps.get(id); return !!(m && m.name); };
  const byItem = new Map(), fishAt = new Map();
  for (const n of d.nodes) {
    if (!n.coords || !ok(n.coords.mapId) || !d.released(n.patch)) continue;
    for (const [ids, hidden] of [[n.items, 0], [n.hiddenItems, 1]]) for (const id of ids || []) {
      if (!byItem.has(id)) byItem.set(id, []);
      byItem.get(id).push({ kind: 'gather', key: 'ga:' + n.id, no: n.id, mapId: n.coords.mapId, x: n.coords.x, y: n.coords.y, node: n, hidden: !!hidden });
    }
  }
  for (const s of d.spots || []) {
    if (!s.coords || !ok(s.coords.mapId)) continue;
    for (const id of s.fishes || []) {
      if (!fishAt.has(id)) fishAt.set(id, []);
      fishAt.get(id).push({ kind: 'fish', key: 'fi:' + s.id, no: s.id, mapId: s.coords.mapId, x: s.coords.x, y: s.coords.y, name: s.name });
    }
  }
  const npcOf = (id) => {
    const v = d.vendor(id);
    return v && v.n && ok(v.mi) ? [{ kind: 'npc', key: `npc:${v.mi}:${v.n}:${v.x},${v.y}`, no: 0, mapId: v.mi, x: v.x, y: v.y, name: v.n }] : [];
  };
  return (id) => {
    const npc = npcOf(id);
    if (npcFirst && npc.length) return npc;
    const ga = byItem.get(id) || [];
    if (ga.length) {
      const rank = (c) => (c.hidden ? 2 : 0) + (isTimed(c.node) ? 1 : 0);
      const best = Math.min(...ga.map(rank));
      return ga.filter((c) => rank(c) === best);
    }
    if (npc.length) return npc;
    if (fishAt.has(id)) return fishAt.get(id);
    return (d.mobs(id) || []).filter((m) => ok(m.map)).map((m) => ({ kind: 'mob', key: `mob:${m.map}:${m.mob}`, no: 0, mapId: m.map, x: m.x, y: m.y, name: m.d }));
  };
}

/** @returns { zones: [{ mapId, stops: [{ …候選, no, items: [{ id, qty, need }] }] }], rest: [沒有固定地點的] } */
export function buildRoute(base, candidates) {
  const opts = new Map(), rest = [];
  for (const b of base) { const c = candidates(b.id); if (c.length) opts.set(b.id, c); else rest.push(b); }
  const mapsOf = (id) => new Set(opts.get(id).map((c) => c.mapId));

  // 要去哪些圖
  const go = new Set();
  let left = [];
  for (const id of opts.keys()) { const m = mapsOf(id); if (m.size === 1) go.add([...m][0]); else left.push(id); }
  left = left.filter((id) => ![...mapsOf(id)].some((m) => go.has(m)));
  while (left.length) {
    const hit = new Map();
    for (const id of left) for (const m of mapsOf(id)) hit.set(m, (hit.get(m) || 0) + 1);
    const best = [...hit].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
    go.add(best);
    left = left.filter((id) => !mapsOf(id).has(best));
  }

  // 每種材料在哪一站拿：一站能拿最多種的先
  const stops = new Map();
  let todo = [...opts.keys()];
  while (todo.length) {
    const hit = new Map();
    for (const id of todo) for (const c of opts.get(id)) if (go.has(c.mapId)) {
      if (!hit.has(c.key)) hit.set(c.key, { c, ids: [] });
      hit.get(c.key).ids.push(id);
    }
    const best = [...hit.values()].sort((a, b) => b.ids.length - a.ids.length || a.c.mapId - b.c.mapId || a.c.no - b.c.no || (a.c.key < b.c.key ? -1 : 1))[0];
    stops.set(best.c.key, best);
    todo = todo.filter((id) => !best.ids.includes(id));
  }

  const byId = new Map(base.map((b) => [b.id, b])), zones = new Map();
  for (const { c, ids } of stops.values()) {
    if (!zones.has(c.mapId)) zones.set(c.mapId, { mapId: c.mapId, stops: [] });
    zones.get(c.mapId).stops.push({
      ...c, timed: c.kind === 'gather' && isTimed(c.node),
      items: ids.sort((a, b) => a - b).map((id) => ({ ...byId.get(id), hidden: !!opts.get(id).find((o) => o.key === c.key).hidden })),
    });
  }
  const list = [...zones.values()].sort((a, b) => a.mapId - b.mapId);
  // 同一張圖：採集的先、同職業排在一起（少換職業）
  const job = (s) => (s.node ? s.node.job : '');
  for (const z of list) z.stops.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || (job(a) < job(b) ? -1 : job(a) > job(b) ? 1 : 0) || a.no - b.no || (a.key < b.key ? -1 : 1));
  return { zones: list, rest };
}

// ── 畫面 ──────────────────────────────────────────────────────────────
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (n) => Number(n).toLocaleString('en-US');
const xy = (s) => (s.x == null || s.y == null ? '' : 'X ' + Number(s.x).toFixed(1) + '　Y ' + Number(s.y).toFixed(1));
const wait = (secs) => { const m = Math.max(1, Math.floor(secs / 60)), h = Math.floor(m / 60); return h ? h + ' 小時 ' + (m % 60) + ' 分' : m + ' 分'; };
export const stopName = (s) => s.kind === 'gather' ? `${s.node.job} Lv${s.node.level} ${s.node.typeName || '採集點'}`
  : s.kind === 'npc' ? `向 ${s.name} 購買` : s.kind === 'fish' ? `釣魚 ${s.name}` : `打倒 ${s.name}`;
const ICON = { gather: '⛏️', npc: '🏪', fish: '🎣', mob: '⚔️' };
const etText = (n) => 'ET ' + n.spawns.map((h) => String(h).padStart(2, '0') + ':00').join('／') + ' 起 ' + n.duration / 60 + ' 小時';

/**
 * @param r   buildRoute() 的結果
 * @param mid expandAll() 的 mid
 * @param c   { item(id) → { name, icon }, map(id), vendor(id), stockOf(id), sourceText(id), craftText(id), tracked: Set }
 */
export function routeHtml(r, mid, c) {
  const got = (e, name) => '<span class="got-cell"><input type="number" inputmode="numeric" class="got-input" data-got="' + e.id + '" min="0" max="' + e.qty + '" value="' + c.stockOf(e.id) +
    '" aria-label="' + esc(name) + ' 手上已有的數量"><button type="button" class="got-all" data-gotall="' + e.id + '" data-need="' + e.need + '" aria-pressed="' + (e.need ? 'false' : 'true') +
    '" aria-label="' + esc(name) + ' 已經有了">✓</button></span>';
  const row = (e, extra) => {
    const it = c.item(e.id);
    return '<li class="rt-item' + (e.need ? '' : ' done') + '"><img class="plan-ic" src="' + esc(it.icon) + '" alt="" loading="lazy" onerror="this.style.visibility=\'hidden\'">' +
      '<span class="rt-main"><span class="plan-node" data-node="' + e.id + '" role="button" tabindex="0">' + esc(it.name) + '</span>' +
      '<button type="button" class="copy-name" data-copy="' + esc(it.name) + '" title="複製名稱" aria-label="複製名稱：' + esc(it.name) + '">⧉</button>' +
      ' <b class="rt-qty">×' + num(e.need || e.qty) + '</b>' + (e.need && e.need !== e.qty ? ' <span class="plan-of">/ ' + num(e.qty) + '</span>' : '') +
      (extra ? '<span class="rt-sub">' + extra + '</span>' : '') + '</span>' + got(e, it.name) + '</li>';
  };
  const stopHtml = (s) => {
    const live = s.timed ? '<span class="rt-time">' + etText(s.node) + '</span><span class="rt-live" data-live="' + s.node.id + '"></span>' : '';
    const on = s.timed && c.tracked.has(s.node.id);
    return '<div class="rt-stop"><div class="rt-at"><span class="rt-name"><span aria-hidden="true">' + ICON[s.kind] + '</span> ' + esc(stopName(s)) + '</span>' + live +
      '<span class="rt-acts">' +
      (s.timed ? '<button type="button" class="btn" data-rt="track" data-id="' + s.node.id + '" aria-pressed="' + on + '">' + (on ? '★ 追蹤中' : '☆ 追蹤') + '</button>' : '') +
      (xy(s) ? '<button type="button" class="btn rt-xy" data-rt="map" data-key="' + esc(s.key) + '" aria-label="在地圖上看 ' + esc(stopName(s)) + '">🗺️ ' + xy(s) + '</button>' : '') + '</span></div>' +
      '<ul class="rt-items">' + s.items.map((e) => {
        const v = c.vendor(e.id);
        return row(e, s.kind === 'npc' ? '每個 ' + num(v.p) + ' 金幣' + (e.need > 1 ? '，共 ' + num(v.p * e.need) : '')
          : [e.hidden ? '隱藏素材' : '', s.kind === 'fish' ? '<a href="../fishing/?id=' + e.id + '">時段與魚餌</a>' : '', v ? 'NPC 也有賣，每個 ' + num(v.p) + ' 金幣' : ''].filter(Boolean).join('　'));
      }).join('') + '</ul></div>';
  };

  const all = r.zones.flatMap((z) => z.stops.flatMap((s) => s.items.map((e) => ({ ...e, kind: s.kind }))));
  const n = (k) => all.filter((e) => e.kind === k).length;
  const gil = all.filter((e) => e.kind === 'npc').reduce((t, e) => t + e.need * c.vendor(e.id).p, 0);
  const total = all.length + r.rest.length, done = all.concat(r.rest).filter((e) => !e.need).length;
  const parts = [n('gather') ? '採集 ' + n('gather') + ' 種' : '', n('fish') ? '釣魚 ' + n('fish') + ' 種' : '', n('mob') ? '打怪 ' + n('mob') + ' 種' : '',
    n('npc') ? '向 NPC 買 ' + n('npc') + ' 種' + (gil ? '（' + num(gil) + ' 金幣）' : '') : '', r.rest.length ? '其他管道 ' + r.rest.length + ' 種' : ''].filter(Boolean);

  return '<div class="summary-card rt">' +
    '<div class="got-progress"><div class="got-line"><span>已備齊 <b>' + done + '</b> / ' + total + ' 種</span><span>' + r.zones.length + ' 張地圖：' + parts.join('、') + '</span></div>' +
    '<div class="got-bar"><div class="got-bar-fill' + (done === total ? ' full' : '') + '" style="width:' + (total ? Math.round(100 * done / total) : 0) + '%"></div></div></div>' +
    (r.zones.length ? '<div class="rt-tools"><button type="button" class="btn" data-rt="copy">⧉ 複製路線</button></div>' : '') +
    '<div class="rt-grid">' + r.zones.map((z) => {
      const m = c.map(z.mapId);
      return '<section class="rt-map"><h3>' + esc(m.name) + (m.region && m.region !== m.name ? ' <span>' + esc(m.region) + '</span>' : '') +
        (m.type === 'field' ? '<a href="../zone/?m=' + m.id + '">地圖待辦</a>' : '') + '</h3>' + z.stops.map(stopHtml).join('') + '</section>';
    }).join('') + '</div>' +
    (r.rest.length ? '<section class="rt-map"><h3>其他管道 <span>沒有固定的採集點、怪物或 NPC 直售</span></h3><ul class="rt-items">' +
      r.rest.map((e) => row(e, esc(c.sourceText(e.id)))).join('') + '</ul></section>' : '') +
    (mid.length ? '<details class="rt-mid"><summary>中間物 ' + mid.length + ' 種</summary><p class="note">手上有現成的就標已有，它的材料會從路線裡扣掉。</p><ul class="rt-items">' +
      mid.map((e) => { const v = c.vendor(e.id); return row(e, [esc(c.craftText(e.id)), v ? 'NPC 有賣，每個 ' + num(v.p) + ' 金幣' : ''].filter(Boolean).join('　')); }).join('') + '</ul></details>' : '') +
    '</div>';
}

/** 純文字路線：只列還缺的 */
export function routeText(r, c) {
  const line = (items) => items.filter((e) => e.need).map((e) => c.item(e.id).name + ' ×' + e.need).join('、');
  const out = [];
  for (const z of r.zones) {
    const rows = z.stops.map((s) => [s, line(s.items)]).filter(([, t]) => t);
    if (rows.length) out.push('【' + c.map(z.mapId).name + '】', ...rows.map(([s, t]) => '　' + stopName(s) + (xy(s) ? '（' + xy(s).replace('　', ' ') + '）' : '') + (s.timed ? ' ' + etText(s.node) : '') + '：' + t));
  }
  const rest = line(r.rest);
  if (rest) out.push('【其他管道】', '　' + rest);
  return out.join('\n');
}

// ── 追蹤限時採集：寫的是「限時採集節點查詢」頁自己的清單（鍵是節點的**數字** id），鬧鐘與「現在能做什麼」都吃它
export const TRACK_KEY = 'ffxiv_gathering_tracked';
const readTracked = (win) => { const a = JSON.parse(win.localStorage.getItem(TRACK_KEY) || '[]'); if (!Array.isArray(a)) throw new Error('格式不對'); return new Set(a); };
export function trackedSet(win) { try { return readTracked(win); } catch (e) { return new Set(); } }
/** 重讀 → 只動一格 → 存回。存檔壞掉或存不進去回 null（呼叫端要講出來），不覆蓋 */
export function toggleTrack(win, nodeId) {
  try {
    const s = readTracked(win), on = !s.has(nodeId);
    if (on) s.add(nodeId); else s.delete(nodeId);
    win.localStorage.setItem(TRACK_KEY, JSON.stringify([...s]));
    return on;
  } catch (e) { return null; }
}

/** 路線裡的按鈕。env = { win, copy(text), notify(msg, kind), openMap(opts) } */
export function handle(btn, r, c, env) {
  const act = btn.dataset.rt;
  if (act === 'copy') {
    const t = routeText(r, c);
    if (t) env.copy(t);
    return env.notify(t ? '已複製路線（只列還缺的）' : '材料都備齊了，沒有東西要拿', 'ok');
  }
  if (act === 'map') {
    const s = r.zones.flatMap((z) => z.stops).find((x) => x.key === btn.dataset.key);
    if (s) env.openMap({ mapId: s.mapId, x: s.x, y: s.y, title: stopName(s), sub: c.map(s.mapId).name + '　' + s.items.map((e) => c.item(e.id).name).join('、'), flagText: '/coord ' + Number(s.x).toFixed(1) + ' ' + Number(s.y).toFixed(1) + ' ' + c.map(s.mapId).name });
    return;
  }
  if (act === 'track') {
    const on = toggleTrack(env.win, Number(btn.dataset.id));
    if (on == null) return env.notify('追蹤清單存不進去，請到限時採集頁確認', 'err');
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.textContent = on ? '★ 追蹤中' : '☆ 追蹤';
    env.notify(on ? '已加入限時採集的追蹤清單' : '已取消追蹤', 'ok');
  }
}

/** 就地更新限時採集的倒數（不重畫，正在打數量的輸入框不會被洗掉） */
export function tick(host, r, now = Date.now()) {
  const nodes = new Map(r.zones.flatMap((z) => z.stops).filter((s) => s.timed).map((s) => [String(s.node.id), s.node]));
  host.querySelectorAll('[data-live]').forEach((el) => {
    const n = nodes.get(el.dataset.live);
    if (!n) return;
    const st = statusOf(nextWindows({ spawns: n.spawns, duration: n.duration }, now, { max: 2 }), now);
    const open = st.state === 'open';
    const t = open ? '現在可以，剩 ' + wait(st.secsLeft) : wait(st.secsLeft) + '後（ET ' + fmtEtHour(etMinuteOf(st.window.ws + 500) / 60).padStart(5, '0') + '）';
    if (el.textContent !== t) el.textContent = t;
    el.classList.toggle('open', open);
  });
}
