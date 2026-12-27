// 神典石兌換計畫回歸 — 改完 tools/tome-plan/、build-tome-plan.mjs、tools/now/reset-clock.js，或重建 items／look-alikes／npcs／roulettes／dungeons 後必跑。
//
// 需要 jsdom：npm i jsdom --no-save
// 執行（repo 根目錄）：node scripts/validate-tome-plan.mjs

import { JSDOM, VirtualConsole } from "./lib/jsdom.mjs";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { nextReset, lastReset } from "../tools/now/reset-clock.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const R = (f) => readFileSync(join(ROOT, f), "utf8");
const J = (f) => JSON.parse(R("data/" + f));
const results = [];
const push = (n, ok, d = "") => results.push([n, ok, d]);
const D = J("tome-plan.json"), LS = "ffxiv_tome_plan";
const key = (g) => D.shops[g[0]][0] + "-" + g[3][0][0], byKey = new Map(D.goods.map((g) => [key(g), g])), find = (name) => [...byKey].find(([, g]) => D.item[g[3][0][0]][0] === name);

// ── ① 資料 ────────────────────────────────────────
{
  push("三種神典石，只有數理每週有上限 450", D.patch === J("_meta.json").gamePatch && D.tomes.map((t) => t[1].slice(3, 5)).join() === "詩學,天道,數理" && D.tomes.map((t) => t[3]).join() === "0,0,450" && D.tomes.every((t) => t[4] === 2000));
  // 店名寫了是哪一種的，代號要解得一樣（Teamcraft 那份就是這裡錯）
  const named = D.goods.filter((g) => /^亞拉戈..神典石/.test(D.shops[g[0]][1]));
  push("店名寫的神典石＝解出來的", named.length > 700 && named.every((g) => D.shops[g[0]][1].startsWith(D.tomes[g[1]][1])), named.length + " 種");
  push("  750 的裝備付數理、720 的付天道、660 的付詩學", ["王國傳奇禦敵胸甲", "綠咬鵑禦敵戰鎧", "改良型信條禦敵胸甲"].every((n, i) => { const g = find(n)?.[1]; return g && g[1] === 2 - i; }));
  const ph = find("新月礦石")[1];
  push("  幻影武器素材付天道 500", ph[1] === 1 && ph[2] === 500);
  push("鍵不重複、每一筆都有名字與賣的人", byKey.size === D.goods.length && D.goods.every((g) => [...g[3], ...(g[4] || [])].every((x) => D.item[x[0]] && x[1] > 0) && D.shops[g[0]][2].length && D.shops[g[0]][2].every((w) => w[0] && w[2] && w[3] > 0 && w[4] > 0)), D.shops.length + " 間店");
  push("工匠票據的店沒有混進來", !D.shops.some((s) => /票/.test(s[1])));
  const site = new Map(J("items.json").data.map((x) => [x.id, x.name]));
  push("名稱與物品庫一致", Object.entries(D.item).every(([id, x]) => site.get(+id) === x[0]));
  const RL = J("roulettes.json"), bad = [];
  for (const r of D.roulettes) { const src = RL.roulettes.find((x) => x.id === r[0]); r[4].forEach((v, k) => { const own = src.pool.map((id) => D.duty[id]?.[1][k] || 0); if (v[0] !== src.tome[k] + Math.min(...own) || v[1] !== src.tome[k] + Math.max(...own)) bad.push(r[1]); }); }
  push("隨機任務＝加成＋副本本身", !bad.length && D.roulettes.find((r) => r[1] === "高難度")[4][2].join() === "90,90", bad.join());
}

// ── ② 算式 ────────────────────────────────────────
const HTML = R("tools/tome-plan/index.html").replace(/<script[^>]*src=[^>]*><\/script>/g, "").replace(/<link[^>]*>/g, "");
async function open(ls = {}, qs = "", fail = false) {
  const vc = new VirtualConsole(), errs = [], toast = [];
  vc.on("jsdomError", (e) => errs.push(String(e.detail || e.message)));
  const dom = new JSDOM(HTML, { url: "https://x.test/tools/tome-plan/" + qs, runScripts: "outside-only", virtualConsole: vc }), w = dom.window;
  for (const [k, v] of Object.entries(ls)) w.localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v));
  w.fetch = async (u) => (fail ? { ok: false, status: 404 } : { ok: true, json: async () => J(u.split("/data/")[1]) });
  w.Toast = { show: (t) => toast.push(t) };
  w.eval(R("assets/js/official-terms.js"));
  w.eval(R("assets/js/my-jobs.js"));
  w.eval(R("tools/tome-plan/tome-plan.js"));
  const $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)], wait = (t = 20) => new Promise((r) => setTimeout(r, t));
  await wait(40);
  const type = (el, v) => { el.value = v; el.dispatchEvent(new w.Event("change", { bubbles: true })); };
  return { w, $, $$, errs, toast, wait, type, saved: () => JSON.parse(w.localStorage.getItem(LS)), order: () => $$("#plan ol li").map((l) => l.querySelector(".wt span").firstChild.textContent.trim() + "|" + l.querySelector(".wk").textContent), say: (t) => $(`[data-tome="${t}"] .say`)?.textContent };
}
{
  const { w } = await open(), P = w.TomePlan;
  /** 對照組：一天一天拿、一有錢就照順序換 */
  const slow = (buys, have, week, got, max) => { const at = []; let bal = have, i = 0, wk = 0, left = Math.max(0, week - got); while (i < buys.length && wk < 520) { while (i < buys.length && bal >= buys[i]) { bal -= buys[i++]; at.push(wk); } if (i >= buys.length) break; if (left > 0 && bal < max) { bal++; left--; } else { wk++; left = week; } } return at; };
  let bad = 0, n = 0; const price = [375, 495, 500, 825];
  for (let s = 1; n < 400; n++) { const rnd = (m) => (s = (s * 1103515245 + 12345) % 2147483648) % m, buys = Array.from({ length: 1 + rnd(9) }, () => price[rnd(4)]), have = rnd(2001), got = rnd(451); if (P.plan(buys, have, 450, got, 2000).at.join() !== slow(buys, have, 450, got, 2000).join()) bad++; }
  push("第幾週換得到＝一點一點拿的對照組", bad === 0, n + " 組");
  push("  身上已經滿了：先換再拿", P.plan([825, 825, 825], 2000, 450, 0, 2000).at.join() === "0,0,1" && P.plan([495], 495, 450, 450, 2000).at.join() === "0");
  let ok = true; for (let t = Date.UTC(2026, 11, 20); t < Date.UTC(2027, 1, 5); t += 5 * 3600000 + 1234567) if (P.weekStart(t) !== lastReset("w", t) || P.weekStart(t) + 7 * 86400000 !== nextReset("w", t)) ok = false;
  push("每週重置和「現在能做什麼」同一個時刻（週二 16:00）", ok);
}

// ── ③ 頁面 ────────────────────────────────────────
{
  const [helm] = find("王國傳奇禦敵頭盔"), [body] = find("王國傳奇禦敵胸甲"), [sword] = find("王國傳奇之劍"), [ore] = find("新月礦石"), add = (p, k) => p.$(`[data-add="${k}"]`).click();
  const p = await open();
  push("開頁：數理、還沒有計畫", !p.errs.length && p.$('[data-t="2"]').getAttribute("aria-pressed") === "true" && /挑想換的東西/.test(p.$("#plan").textContent), p.errs[0] || "");
  p.type(p.$("#job"), "PLD");
  push("依職業：每個部位各一件", p.$$("#goods li").length === 10 && p.$$("#goods li .sub:first-of-type").length > 0 && p.saved().j === "PLD", p.$$("#goods li").length + " 種");
  add(p, helm); add(p, body); add(p, sword);
  push("加進計畫", p.saved().want.length === 3 && /共 1,820/.test(p.$('[data-tome="2"] h3').textContent) && p.$(`[data-add="${helm}"]`).getAttribute("aria-pressed") === "true");
  p.type(p.$('[data-have="48"]'), "200");
  push("  填身上有的：第幾週換哪件", p.order().join() === "王國傳奇禦敵頭盔|這週,王國傳奇禦敵胸甲|第 3 週,王國傳奇之劍 ＋ 王國傳奇重盾|第 4 週" && /還差 1,620/.test(p.say(2)), p.order().join("、"));
  p.type(p.$("[data-got]"), "450");
  push("  這週已經拿滿：往後延", p.order()[0].endsWith("第 2 週") && p.saved().got.w === lastReset("w", Date.now()));
  p.$(`[data-up="${sword}"]`).click();
  push("  往前排", p.saved().want.map((x) => x[0]).join() === [helm, sword, body].join() && p.order()[1].startsWith("王國傳奇之劍"));
  push("  武器另外要的道具", /貳型通用規格神典石 ×1/.test(p.$("#plan").textContent));
  p.$('[data-rl="5"]').click();
  push("每天打什麼：勾了就算", p.saved().rl.join() === "5" && /每天至少 90，拿滿 450 要 5 天/.test(p.$("#earn .sum").textContent), p.$("#earn .sum").textContent);
  p.$('[data-t="1"]').click();
  add(p, ore); p.$(`[data-plus="${ore}"]`).click(); p.$(`[data-plus="${ore}"]`).click();
  push("另一種神典石分開算、可以多個", /還差 1,500/.test(p.say(1)) && p.saved().want.find((x) => x[0] === ore)[1] === 3 && /約 \d+ 天/.test(p.say(1)), p.say(1));
  p.$(`[data-less="${helm}"]`).click();
  push("  拿掉", !p.saved().want.some((x) => x[0] === helm) && !p.order().join().includes("頭盔"));
  const q = await open({ [LS]: p.saved() });
  push("重開還在", q.order().join() === p.order().join() && q.$("#job").value === "PLD");
}
{
  const [helm] = find("王國傳奇禦敵頭盔"), ws = lastReset("w", Date.now());
  const p = await open({ [LS]: { v: 1, have: { 48: 99999 }, got: { w: ws - 7 * 86400000, n: 450 }, want: [["1-1", 1], [helm, 1]], rl: [], j: "XXX" } });
  push("上週拿的不算這週、超過上限的收回來", p.$("[data-got]").value === "0" && p.$('[data-have="48"]').value === "2000" && p.$("#job").value === "");
  push("以前存的店沒有了：講出來，按了才拿掉", /有 1 件是以前存的/.test(p.$("#plan").textContent)); p.$("#drop").click(); push("  拿掉以後", p.saved().want.length === 1);
  const b = await open({ [LS]: "{壞掉" }); b.$("[data-add]").click();
  push("存檔壞掉不覆蓋、講出來", b.w.localStorage.getItem(LS) === "{壞掉" && b.toast.length === 1 && /讀不出來/.test(b.$("#plan").textContent));
  const c = await open({}, "?t=1&j=WHM&q=%E6%94%B9%E8%89%AF%E5%9E%8B%E4%BF%A1%E6%A2%9D"), n = c.$$("#goods details[open]").length;
  push("網址帶條件：詩學＋白魔＋名稱", c.$$("#goods li").length > 5 && c.$$("#goods .nm > a").every((a) => /改良型信條|改良型/.test(a.textContent)) && n > 0, c.$$("#goods li").length + " 種");
  c.$("#q").value = ""; c.$("#q").dispatchEvent(new c.w.Event("input")); await c.wait(200);
  push("  清掉搜尋：店收回去", c.$$("#goods details").length > 30 && c.$$("#goods details[open]").length === 0, c.$$("#goods details").length + " 間");
  c.$("#goods summary").click(); push("  點開一間", c.$$("#goods details[open]").length === 1 && c.$$("#goods details[open] li").length > 0);
  push("  強化舊裝備的店分開列", /拿裝備去強化/.test(c.$("#goods").textContent) && /另外要/.test((c.$$("#goods details").find((d) => /強化信條/.test(d.textContent)).querySelector("summary").click(), c.$("#goods").textContent)));
  const x = await open({}, "?t=9&j=abc"); push("網址亂打：當沒帶", !x.errs.length && x.w.location.search === "");
  const e = await open({}, "", true); push("載入失敗要講出來", /載入失敗/.test(e.$("#load").textContent));
  push("nav.js 與首頁都登記", /tools\/tome-plan\//.test(R("assets/js/nav.js")) && /href="tools\/tome-plan\/"[^>]*data-added="\d{4}-\d\d-\d\d"/.test(R("index.html")));
}

let fail = 0;
for (const [n, ok, d] of results) { if (!ok) fail++; console.log(`${ok ? "✓" : "✗"} ${n}${d ? "　" + d : ""}`); }
console.log(`\n${results.length - fail}/${results.length} 通過`);
process.exit(fail ? 1 : 0);
