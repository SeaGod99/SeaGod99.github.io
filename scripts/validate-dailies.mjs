// validate-dailies.mjs — 天書奇談、仙人微彩、幻巧拼圖、藏寶圖四頁的回歸（jsdom）
//
// 2026-12-26 前這四頁都沒有回歸。查證時天書奇談的規則整段是錯的（把「幾條線」寫成「幾次洗牌」），
// 藏寶圖漏了 7.3 的 G18——兩個都不會報錯，只有對照台服客戶端才看得出來。
//
//   node scripts/validate-dailies.mjs

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadTcSheet } from "./lib/tc-datamining.mjs";

let JSDOM, VirtualConsole;
try { ({ JSDOM, VirtualConsole } = await import("./lib/jsdom.mjs")); }
catch { console.error("需要 jsdom：npm i jsdom --no-save"); process.exit(2); }

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8"), rj = (p) => JSON.parse(read(p));
const results = [], push = (n, ok, d = "") => results.push([n, !!ok, d]);
const near = (a, b, e = 1e-9) => Math.abs(a - b) < e;
const sheet = async (n) => { try { return await loadTcSheet(n, { offline: true, keepUnnamed: true }); } catch { return null; } };   // CI 沒有快取

function open(path, { url = `https://x.test/${path}`, expose = "" } = {}) {
  const errors = [], vc = new VirtualConsole(); vc.on("jsdomError", (e) => errors.push(String(e.message || e)));
  let html = read(path).replace(/<script src="[^"]*"><\/script>/g, "");
  if (expose) html = html.replace(/<\/script>\s*<\/body>/, `\n;window.__t = { ${expose} };\n</script>\n</body>`);
  const dom = new JSDOM(html, { runScripts: "dangerously", url, virtualConsole: vc, pretendToBeVisual: true });
  return { win: dom.window, doc: dom.window.document, errors };
}

/* ① 天書奇談 */
{
  const { doc, errors, win } = open("tools/wondrous-tails/index.html", { expose: "distOf, atLeast, FRESH, linesIn, MASKS" });
  push("① 天書奇談：沒有錯誤、16 格", !errors.length && doc.querySelectorAll(".cell").length === 16, errors[0]);
  const T = win.__t;
  // 暴力解：65,536 種裡剛好 9 個的，自己數線
  const lines = []; for (let i = 0; i < 4; i++) { lines.push([0, 1, 2, 3].map((k) => i * 4 + k)); lines.push([0, 1, 2, 3].map((k) => k * 4 + i)); } lines.push([0, 5, 10, 15], [3, 6, 9, 12]);
  const bits = (m) => { let n = 0; for (; m; m &= m - 1) n++; return n; };
  const brute = (base) => { const hit = [0, 0, 0, 0]; let t = 0; for (let m = 0; m < 65536; m++) if ((m & base) === base && bits(m) === 9) { hit[lines.filter((l) => l.every((i) => m >> i & 1)).length]++; t++; } return hit.map((x) => x / t); };
  push("  10 條線、9 個印花最多 3 條", T.MASKS.length === 10 && brute(0).length === 4);
  const cases = [0, 0b1, 0b1111, 0b1000010000100001, 0b11101110111, 0b1010010110100101, 0b111000001110001];
  push("  機率＝暴力解（7 種盤面）", cases.every((m) => { const a = T.distOf(m), b = brute(m); return a.every((x, i) => near(x, b[i])); }));
  push("  重新貼的機率＝從空白貼滿（1 條以上 58.5%、2 條 10.6%、3 條 0.2%）", near(T.atLeast(T.FRESH, 1), 6688 / 11440) && near(T.atLeast(T.FRESH, 2), 1208 / 11440) && near(T.atLeast(T.FRESH, 3), 24 / 11440));
  const cells = [...doc.querySelectorAll(".cell")], tap = (...is) => is.forEach((i) => cells[i].click()), tip = () => doc.getElementById("suggestion").textContent, cols = () => doc.querySelectorAll(".odds thead th").length;
  tap(0, 5); push("  2 個印花：還不能重新貼，表格不出現那一欄", /還不能重新貼/.test(tip()) && cols() === 2);
  tap(10); push("  3 個連在斜線上：不要重新貼", /不要重新貼/.test(tip()) && cols() === 3, tip().slice(0, 40));
  tap(0, 5, 10); tap(0, 2, 5, 7, 8, 9, 15); push("  7 個散開：說這是最後一次機會", /最後一次能重新貼/.test(tip()) && cols() === 3, tip().slice(0, 60));
  tap(1); push("  8 個：已經不能重新貼", /已經不能重新貼/.test(tip()) && cols() === 2);
  tap(3); tap(4); push("  貼滿 9 個就不能再貼（第 10 個點不下去）", doc.getElementById("stampCount").textContent === "9" && cells[4].getAttribute("aria-pressed") === "false" && cells[4].getAttribute("aria-disabled") === "true");
  doc.getElementById("clearBtn").click(); push("  全部清掉", doc.getElementById("stampCount").textContent === "0");
  const text = doc.body.textContent;
  push("  用台服的詞：印花／故事線／奇想點／重新貼；不再出現「洗牌」「蓋印」", /印花/.test(text) && /故事線/.test(text) && /奇想點/.test(text) && !/洗牌|蓋印/.test(text));
  const addon = await sheet("Addon");
  if (addon) {
    const A = new Map(addon.map((r) => [r.id, String(r.Text || "")]));
    push("  規則逐字核對客戶端：3～7 個印花、重新貼 2 點、再想想 1 點、獎勵到 3 條", /只有已貼上3～7個印花時可用/.test(A.get(5630)) && /消耗2奇想點：重新貼/.test(A.get(5629)) && /消耗1奇想點：再想想/.test(A.get(5627)) && /貼出3條故事線/.test(A.get(5613)));
  }
}

/* ② 仙人微彩 */
{
  const { errors, win, doc } = open("tools/cactpot/index.html", { expose: "PAYOUT, LINES_MINI, computeLineEV, cells, updateMini" });
  const T = win.__t;
  push("② 仙人微彩：沒有錯誤，賠率表 6～24 共 19 種", !errors.length && Object.keys(T.PAYOUT).length === 19 && T.PAYOUT[6] === 10000 && T.PAYOUT[24] === 3600, errors[0]);
  // 期望值＝把沒翻開的數字全排列一次的平均
  const known = { 0: 1, 4: 2, 7: 9 }; for (const [i, v] of Object.entries(known)) T.cells[i] = v;
  const rest = [3, 4, 5, 6, 7, 8], free = [1, 2, 3, 5, 6, 8], sum = Array(8).fill(0); let n = 0;
  (function perm(a, left) { if (!left.length) { const c = Array(9); for (const [i, v] of Object.entries(known)) c[i] = v; a.forEach((v, k) => { c[free[k]] = v; }); T.LINES_MINI.forEach((l, i) => { sum[i] += T.PAYOUT[l.reduce((s, x) => s + c[x], 0)]; }); n++; return; } left.forEach((v, k) => perm([...a, v], [...left.slice(0, k), ...left.slice(k + 1)])); })([], rest);
  push("  八條線的期望值＝暴力全排列", sum.every((s, i) => near(s / n, T.computeLineEV(i), 1e-6)));
  T.updateMini();
  const best = sum.map((s, i) => [s, i]).sort((a, b) => b[0] - a[0])[0][1], names = ["橫 1", "橫 2", "橫 3", "縱 1", "縱 2", "縱 3", "斜 ↘", "斜 ↗"];
  push("  建議的那一條＝期望值最高的", doc.getElementById("bestSuggestion").textContent.includes(names[best]), names[best]);
}

/* ③ 幻巧拼圖 */
{
  const html = read("tools/faux-hollows/index.html"), DB = JSON.parse(/const FAUX_DB = (\[.*?\]);\r?\n/s.exec(html)[1]);
  const rect = (tl, w, h) => { const o = []; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o.push(tl + y * 6 + x); return (tl % 6) + w > 6 || tl + (h - 1) * 6 > 35 ? null : o; };
  let pats = 0; const bad = [];
  for (const b of DB) for (const [ch, sw, wide, fox] of b.p) {
    pats++; const c = rect(ch, 2, 2), s = rect(sw, wide ? 3 : 2, wide ? 2 : 3), all = c && s ? [...b.b, ...c, ...s] : null;
    if (!all || new Set(all).size !== 15 || fox.length !== 4 || fox.some((f) => all.includes(f))) bad.push(b.id);
  }
  push("③ 幻巧拼圖：16 種盤形、252 種擺法，雙劍 6 格／箱 4 格／封鎖 5 格互不重疊、不出界", DB.length === 16 && pats === 252 && !bad.length, bad.join());
  const { doc, errors } = open("tools/faux-hollows/index.html");
  const click = (i) => doc.querySelector(`#board [data-i="${i}"]`).click();
  const locked = () => doc.getElementById("sidePanel").classList.contains("show");
  let marked = 0; for (const i of DB[0].b) { if (locked()) break; click(i); marked++; }
  const got = [...doc.querySelectorAll("#board .blocked, #board .autoblk")].map((e) => +e.dataset.i).sort((x, y) => x - y);
  push("  標出封鎖格就鎖定盤形，其餘自動補滿", !errors.length && locked() && marked < 5 && got.join() === [...DB[0].b].sort((x, y) => x - y).join(), errors[0] || `標 ${marked} 格`);
  push("  每一格都是按得到、念得出內容的按鈕", doc.querySelectorAll('#board button.cell[aria-label^="第 "]').length === 36);
  { const free = [...doc.querySelectorAll("#board .cell")].find((e) => /狐狸/.test(e.getAttribute("aria-label"))), i = free.dataset.i;
    free.focus(); free.click(); const inMenu = !!doc.activeElement.closest("#popMenu");
    doc.querySelector('#popMenu [data-act="empty"]').click();
    push("  鍵盤：選單開了焦點進選單，選完回到同一格", inMenu && doc.activeElement.dataset.i === i && doc.activeElement.classList.contains("empty")); }
  const desc = await sheet("DescriptionString"), text = doc.body.textContent.replace(/\s+/g, "");
  push("  名稱與葉數：幻巧拼圖、雙劍 15／寶箱 35／禮箱 25／宗長 100；不再寫「無名島」", /幻巧拼圖助手/.test(text) && /雙劍15、寶箱35或禮箱25、宗長（狐狸）100/.test(text) && !/無名島|幻巧戰/.test(text));
  if (desc) { const t = desc.map((r) => Object.values(r).join(" ")).find((x) => /雙劍：/.test(x)) || ""; push("  葉數和台服遊戲內說明相同", /雙劍：15個/.test(t) && /寶箱：35個/.test(t) && /禮箱：25個/.test(t) && /宗長：100個/.test(t)); }
}

/* ④ 藏寶圖 */
{
  const T = rj("data/treasure-maps.json").data, items = new Map(rj("data/items.json").data.map((x) => [x.id, x])), maps = new Map(rj("data/maps.json").data.map((m) => [m.id, m])), frags = rj("data/treasure-fragments.json").data;
  push("④ 藏寶圖：名稱＝物品名、每個地點都在有底圖的地圖上", T.every((g) => items.get(g.id)?.name === g.name && g.locations.every((l) => maps.get(l.mapId)?.image?.local)), `${T.length} 種`);
  push("  G1～G18 連號、G18 有傳送魔紋、G5 是 8 人圖但沒有", Array.from({ length: 18 }, (_, i) => `G${i + 1}`).every((n) => T.some((g) => g.grade === n)) && T.find((g) => g.grade === "G18").portal === 1 && !T.find((g) => g.grade === "G5").portal);
  push("  圖示網址走 xivapi.com/i（v2 那台沒有這個路徑，整頁圖示空白了很久沒人發現）", /'https:\/\/xivapi\.com' \+ g\.icon/.test(read("tools/treasure-maps/index.html")) && T.every((g) => /^\/i\/\d{6}\/\d{6}\.png$/.test(g.icon)));
  push("  碎圖的序號都指得到地點", Object.entries(frags).every(([id, m]) => { const g = T.find((x) => x.id === +id); return g && Object.keys(m).every((k) => g.locations[+k]); }));
  const [rank, spot] = [await sheet("TreasureHuntRank"), await sheet("TreasureSpot")];
  if (rank && spot) {
    const have = new Set(T.flatMap((g) => [g.id, ...(g.aliases || []).map((a) => a.id)]));
    const lack = rank.filter((r) => +r.ItemName && items.get(+r.ItemName)?.name && !have.has(+r.ItemName) && spot.some((s) => Math.floor(s.id) === r.id && +s.Location));
    push("  客戶端有的寶圖一種都不漏（7.3 的 G18 漏過）", !lack.length, lack.map((r) => items.get(+r.ItemName).name).join("、"));
  }
}

for (const [n, ok, d] of results) console.log(`${ok ? "✓" : "✗"} ${n}${d && !ok ? `：${d}` : ok && d ? `（${d}）` : ""}`);
const bad = results.filter((r) => !r[1]).length;
console.log(`\n${results.length - bad}/${results.length} 通過`);
process.exit(bad ? 1 : 0);
