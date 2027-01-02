// build-crescent.mjs — 產生 data/crescent.json（蜃景幻界新月島：找寶、計時板、還要打幾場三頁共用；找寶頁的優雷卡幸福兔也在這份）
//
// ── 資料來源 ────────────────────────────────────────────────────────
//   寶箱、撒嬌甕寶箱、蘿蔔的位置   EurekaTrackerAutoPopper（Infi，MIT 授權）的 OccultChests.cs——玩家實際開到的位置；
//                                 遊戲資料表裡沒有（在地圖的 LGB 裡）。那份是程式碼，這裡只當文字解析、不執行
//   優雷卡幸福兔的寶箱位置         同一個 repo 的 BunnyChests.cs（2027-01-02 和另一份玩家標的優雷卡地圖逐點比過，150 個裡 117 個差不到 0.4 格、
//                                 其餘多半不到 1 格，是那份人工標得比較粗）。每張圖的兩隻兔子各有各的範圍，靠檔案裡的註解 high level 分開
//   緊急遭遇戰的位置與觸發怪       consolegameswiki，寫在下面的 CE（2026-12-31 另外和 occult.xivtc.com 逐場核對過，相同）；名稱是台服客戶端
//   輔助職業每級要的經驗           台服客戶端 MKDGrowDataSJob（列號＝職業.等級，值＝從這一級升下一級）
//   價錢、裝備怎麼升               data/npc-shops/967.json（台服客戶端的商店）
//   傳送點                         data/places.json；甕的位置 data/fates.json
// 「一場給多少」「多久再出現」不在遊戲資料裡，寫在前端並註明是國際服玩家整理的，不進這份檔。
//
// 座標一律是遊戲地圖上的座標（這張圖比例 100：世界座標 / 50 + 21.5）。距離（碼）＝座標差 × 50。
//
// **換台服版本後、npc-shops／places／fates／items 與各收藏庫重建後要重跑**。台服開放北部時要再補一份北部的（同一個位置檔裡已經有）。
//
// 執行（repo 根目錄）：node scripts/build-crescent.mjs [--apply] [--offline]，之後接 sync-meta.mjs --apply

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { loadTcSheet } from "./lib/tc-datamining.mjs";
import { isTw } from "./lib/tw-text.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), ".."), MAP = 967;
const argv = process.argv.slice(2), offline = argv.includes("--offline"), die = (m) => { console.error("✗ 中止：" + m); process.exit(1); };
const J = (f) => JSON.parse(readFileSync(join(ROOT, "data", f), "utf8"));
const SRC = "https://raw.githubusercontent.com/Infiziert90/EurekaTrackerAutoPopper/HEAD/EurekaTrackerAutoPopper/";
const FILES = { occult: ["OccultChests.cs", "occult-chests.cs.txt"], bunny: ["BunnyChests.cs", "bunny-chests.cs.txt"] };

// [DynamicEvent id, x, y, 觸發它的怪 [BNpcName id, 知見等級, x, y]｜null＝時間到自己出現]
const CE = [
  [33, 27.4, 35.9, [13879, 15, 27, 34]], [34, 30.5, 28.6, null], [35, 33.9, 37.5, null], [36, 35.1, 32.2, null], [37, 14.5, 37.5, [13875, 20, 13, 35]],
  [38, 13, 22.8, null], [39, 5.5, 26.4, [13895, 13, 7, 25]], [40, 35, 16.1, null], [41, 19.1, 4.5, [13913, 7, 17, 9]], [42, 34, 20, [13876, 5, 36, 20]],
  [43, 14.5, 9.2, null], [44, 30.5, 14.1, [13884, 1, 33, 7]], [45, 22.9, 10.5, null], [46, 38.8, 24.9, null], [47, 10.1, 18.2, null],
];
// 輔助職業的拿法：商店賣的由價目表推，其餘在這裡（MKDSupportJob id → 任務 id｜掉碎晶的遭遇戰 id）
const BY_QUEST = { 1: 1, 3: 1, 6: 1 }, BY_CE = { 4: 34, 2: 35, 11: 42 };

// 優雷卡：mapId → [上游用的 TerritoryType id, 兩隻（豐水一隻）幸福兔的 F.A.T.E. id 由低到高, 各有幾個藏寶的地方]
const BUNNY = { 467: [763, [1367, 1368], [31, 29]], 484: [795, [1407, 1408], [30, 30]], 515: [827, [1425], [30]] };

// ── 位置 ──────────────────────────────────────────
const text = {};
for (const k in FILES) {
  const cache = join(ROOT, "out_data", "cache", FILES[k][1]);
  if (!offline || !existsSync(cache)) {
    if (offline) die("--offline 但找不到 " + cache);
    try { const r = await fetch(SRC + FILES[k][0]); if (!r.ok) throw new Error("HTTP " + r.status); writeFileSync(cache, await r.text()); }
    catch (e) { if (!existsSync(cache)) throw e; console.log(`  ⚠ ${FILES[k][0]} 抓不到（${e.message}），改用快取`); }
  }
  text[k] = readFileSync(cache, "utf8").split(/\r?\n/);
}
const at = (v) => Math.round((v / 50 + 21.5) * 10) / 10, P = {};
{ let sec = "", terr = "";
  for (const l of text.occult) {
    const a = /public static readonly .*? (\w+) =/.exec(l), t = /Territory\.(SouthHorn|NorthHorn)\s*,/.exec(l), v = /new(?: Vector3)?\((-?[\d.]+)f?, *(-?[\d.]+)f?, *(-?[\d.]+)f?\)(.*)/.exec(l);
    if (a) sec = a[1]; if (t) terr = t[1];
    if (v && terr === "SouthHorn") (P[sec] ??= []).push([at(+v[1]), at(+v[3]), /Silver/.test(v[4]) ? 1 : 0]);
  } }
const xy = (k, n) => { const l = P[k] || []; if (l.length < n) die(`${k} 只解出 ${l.length} 個位置（原本 ${n} 個），上游的格式可能改了`);
  if (l.some((p) => p[0] < 1 || p[0] > 42 || p[1] < 1 || p[1] > 42)) die(k + " 有位置跑到地圖外面"); return l; };
const uniq = (l) => l.filter((p, i) => l.findIndex((q) => q[0] === p[0] && q[1] === p[1]) === i).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
const chests = uniq(xy("TreasurePosition", 68)), pots = { n: uniq(xy("PotNorthPosition", 30)), s: uniq(xy("PotSouthPosition", 30)), x: uniq(xy("RerollPosition", 20)) };
for (const k in pots) pots[k] = pots[k].map((p) => p.slice(0, 2));
const carrots = uniq(xy("BunnyPosition", 25)).map((p) => p.slice(0, 2));

const fates = J("fates.json").data.filter((f) => f[5] === MAP), pot = (n) => { const f = fates.find((x) => x[1] === n); if (!f) die("fates.json 沒有「" + n + "」"); return [f[1], ...f[6][0].map((v) => Math.round(v * 10) / 10)]; };
const tp = (J("places.json").maps[MAP] || []).filter((p) => p[4] === "內部乙太之光").map((p) => [p[0], p[2], p[3]]).sort((a, b) => b[1] - a[1]);
if (tp.length !== 5) die("傳送點應該 5 個，places.json 有 " + tp.length + " 個");

// ── 優雷卡幸福兔 ───────────────────────────────────
// 豐水的地圖有位移（客戶端 Map 的 Offset{Y}＝475），世界座標要先加上去；恆冰、湧火是 0
const bunny = {}, maps = J("maps.json").data;
for (const id in BUNNY) {
  const [terr, fid, want] = BUNNY[id], m = maps.find((x) => x.id === +id), g = [[], []]; let on = false, hi = 0;
  if (!m || m.sizeFactor !== 100) die("maps.json 的 " + id + " 比例不是 100");
  for (const l of text.bunny) {
    const t = /\{ (\d+), \[/.exec(l), v = /^\s*new\((-?[\d.]+)f, *(-?[\d.]+)f, *(-?[\d.]+)f\)/.exec(l);
    if (t) { on = +t[1] === terr; hi = 0; } if (/high level/.test(l)) hi = 1;
    if (on && v) g[hi].push([at(+v[1] + m.offsetX), at(+v[3] + m.offsetY)]);
  }
  if (g.map((l) => l.length).filter(Boolean).join() !== want.join()) die(`${m.name} 的藏寶地變成 ${g.map((l) => l.length)} 個（原本 ${want}），上游的格式可能改了`);
  if (g.flat().some((p) => p.some((v) => v < 1 || v > 42))) die(m.name + " 有位置跑到地圖外面");
  bunny[id] = fid.map((f, i) => { const x = J("fates.json").data.find((r) => r[0] === f && r[5] === +id); if (!x || !/幸福兔/.test(x[1])) die("fates.json 的 " + f + " 不是幸福兔"); return [x[1], x[3], ...x[6][0].map((v) => Math.round(v * 10) / 10), uniq(g[i])]; });
}

// ── 遭遇戰與輔助職業 ───────────────────────────────
const load = (n) => loadTcSheet(n, { offline, keepUnnamed: true });
const [logs, events, mobs, jobRows, grow, itemRows] = await Promise.all([load("LogMessage"), load("DynamicEvent"), load("BNpcName"), load("MKDSupportJob"), load("MKDGrowDataSJob"), loadTcSheet("Item", { offline, require: ["StackSize", "Name"] })]);
const tw = (n, what) => { if (!n || !isTw(n)) die(what + " 沒有台服名：" + n); return n; };
// 找寶頁兩邊共用同一組按鈕，前提是遊戲說的那四句話逐字相同
{ const say = new Map(logs.map((r) => [+r.id, r.Text])); for (let i = 0; i < 4; i++) if (!say.get(9003 + i) || say.get(9003 + i) !== say.get(10986 + i)) die("優雷卡和新月島的提示句不一樣了（LogMessage " + (9003 + i) + "）"); }
const ev = new Map(events.map((e) => [+e.id, e])), mob = new Map(mobs.map((m) => [+m.id, m.Singular]));
const ce = CE.map(([id, x, y, m]) => [id, tw(ev.get(id)?.Name, "遭遇戰 " + id), x, y, m && [tw(mob.get(m[0]), "怪物 " + m[0]), ...m.slice(1)]]);
const fresh = events.filter((e) => +e.id > 32 && e.Name && !CE.some((c) => c[0] === +e.id) && +e.EventType !== 4);
if (fresh.length) die("客戶端有沒登記的遭遇戰：" + fresh.map((e) => e.id + e.Name).join("、"));

const shop = J(`npc-shops/${MAP}.json`), site = new Map(J("items.json").data.map((x) => [x.id, x])), stack = new Map(itemRows.map((r) => [+r.id, +r.StackSize]));
const trades = shop.npcs.flatMap((n) => n.s.flatMap((s) => s.tr.map((t) => ({ shop: s.n || "", c: t.c, g: t.g }))));
const SILVER = 45043, GOLD = 45044, STONE = 47868, MAIN = [SILVER, GOLD, STONE], item = {};
const use = (id) => { const x = site.get(id); item[id] ??= [tw(x?.name, "道具 " + id), +(/(\d{6})\.png/.exec(x.icon) || [0, 0])[1]]; return id; };
const buy = (re) => { const t = trades.find((t) => t.g.length === 1 && t.c.length === 1 && MAIN.includes(t.c[0][0]) && re.test(shop.nm[t.g[0][0]] || "")); return t && [t.c[0][0], t.c[0][1], use(t.g[0][0])]; };

const exp = {}; for (const r of grow) { const [j, l] = String(r.id).split("."); if (+r._c0) (exp[+j] ??= [])[+(l || 0) - 1] = +r._c0; }
const jobs = jobRows.filter((j) => +j.id > 0).map((j) => {
  const id = +j.id, e = exp[id], n = tw(j._c0, "輔助職業 " + id), short = n.replace(/^輔助/, ""), b = buy(new RegExp("^靈魂碎晶：" + short + "$"));
  if (!e || e.includes(undefined) || Object.keys(e).length !== e.length) die(n + " 的經驗表不連續");
  const how = [b, BY_QUEST[id], BY_CE[id]].filter(Boolean); if (how.length !== 1) die(n + " 的拿法要剛好一種，現在有 " + how.length + " 種");
  return [id, n, e, b ? ["buy", ...b] : BY_CE[id] ? ["ce", BY_CE[id]] : ["quest"]];
});

// ── 島內裝備：本體 → +1 → +2 ───────────────────────
const look = J("look-alikes.json"), cls = new Map(); { let id = 0; look.id.forEach((d, i) => { id += d; cls.set(id, look.classes[look.class[i]]); }); }
const up = (id) => trades.find((t) => t.c[0][0] === id && t.g.length === 1), by = new Map(), kinds = new Set();
for (const t of trades.filter((t) => t.c.length === 1 && t.c[0][0] === SILVER && up(t.g[0][0]))) {
  const a = t.g[0][0], u1 = up(a), b = u1.g[0][0], u2 = up(b); if (!u2) die(shop.nm[a] + " 沒有第二段強化");
  kinds.add(JSON.stringify([[t.c[0]], u1.c.slice(1), u2.c.slice(1)]));
  const c = cls.get(a); if (!c) die("look-alikes 沒有 " + shop.nm[a]);
  const name = [...by.values()].find((s) => s.c === c) || by.set(a, { c, l: [] }).get(a); name.l.push([a, b, u2.g[0][0]].map(use));
}
if (kinds.size !== 1) die("每件裝備的強化材料不一樣了，前端的算法要改：" + [...kinds].join(" "));
const sets = [...by.values()].map((s) => { const n = s.l.map((p) => item[p[0]][0]); let k = 0; while (n.every((x) => x[k] && x[k] === n[0][k])) k++; if (s.l.length !== 5) die(n[0] + " 那一套不是 5 件"); return [n[0].slice(0, k), s.c[0], s.c[1], s.l]; });
const step = JSON.parse([...kinds][0]), price = {};
for (const id of new Set(step.slice(1).flat().map((x) => x[0]))) { use(id); const t = trades.find((t) => t.c.length === 1 && MAIN.includes(t.c[0][0]) && t.g[0][0] === id); if (t) price[id] = [t.c[0][0], t.c[0][1]]; }

// ── 其他換得到的（消耗品、魔晶石、上面算過的不列）─────
const skip = new Set([...Object.keys(price).map(Number), ...jobs.filter((j) => j[3][0] === "buy").map((j) => j[3][3]), ...sets.flatMap((s) => s[3].flat())]);
const goods = trades.filter((t) => t.c.length === 1 && MAIN.includes(t.c[0][0]) && t.g.length === 1 && !skip.has(t.g[0][0]) && !/魔晶石|魔法棱晶|^輔助道具|魔恢復藥/.test(shop.nm[t.g[0][0]]))
  .map((t) => [t.c[0][0], t.c[0][1], use(t.g[0][0]), ...(shop.own?.[t.g[0][0]] ? [shop.own[t.g[0][0]]] : [])]);
MAIN.forEach(use);

const out = {
  schema: "crescent", patch: J("_meta.json").gamePatch, updated: new Date().toISOString().slice(0, 10),
  source: "位置：EurekaTrackerAutoPopper（MIT）；遭遇戰位置與觸發怪：consolegameswiki；經驗、價格、名稱：台服客戶端",
  note: "座標＝遊戲地圖座標；chests: [x, y, 1＝銀箱]；pots: n 北甕／s 南甕／x 第二個寶箱；ce: [id, 名稱, x, y, 觸發怪 [名稱, 知見等級, x, y]｜null]；jobs: [id, 名稱, 每級經驗, 拿法]；sets: [套名, 職業名, 職業縮寫, [[本體, +1, +2]×5]]；step: 三段各要什麼；price: 材料單價 [貨幣, 價錢]；goods: [貨幣, 價錢, 道具, [收藏頁, 鍵]?]；bunny: 優雷卡 mapId → [F.A.T.E. 名稱, 元素等級, x, y, 藏寶的地方 [x, y]…]，等級低的在前",
  count: chests.length, map: [MAP, J("maps.json").data.find((m) => m.id === MAP).image.local], bunny, tp, potAt: { n: pot("幸福的魔法甕"), s: pot("瑟瑟發抖的魔法甕") },
  chests, pots, carrots, ce, jobs, cur: MAIN.map((id) => [id, stack.get(id)]), sets, step, price, goods, item, sk: shop.sk, lb: shop.lb,
};
const s = JSON.stringify(out);
console.log(`寶箱 ${chests.length}（銀 ${chests.filter((c) => c[2]).length}）、甕 ${pots.n.length}＋${pots.s.length}＋${pots.x.length}、蘿蔔 ${carrots.length}、傳送點 ${tp.length}；優雷卡 ${Object.values(bunny).map((l) => l.map((f) => f[4].length).join("＋")).join("、")}`);
console.log(`遭遇戰 ${ce.length}（要先打怪 ${ce.filter((c) => c[4]).length}）、輔助職業 ${jobs.length}（全滿 ${jobs.reduce((t, j) => t + j[2].reduce((a, b) => a + b, 0), 0)}）、裝備 ${sets.length} 套、其他兌換品 ${goods.length}（收藏 ${goods.filter((g) => g[3]).length}）`);
console.log(jobs.map((j) => `${j[1]} ${j[2].length + 1}級 ${j[3][0]}`).join("、")); console.log(sets.map((x) => x[0] + "（" + x[1] + "）").join("、"));
console.log(`${(s.length / 1024).toFixed(1)}KB（gzip ${(gzipSync(s).length / 1024).toFixed(1)}KB）`);
if (argv.includes("--apply")) { writeFileSync(join(ROOT, "data", "crescent.json"), s + "\n"); console.log("✓ 已寫入 data/crescent.json"); } else console.log("（dry-run，加 --apply 寫入）");
