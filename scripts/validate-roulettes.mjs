// 隨機任務查詢回歸 — 改完 tools/roulettes/、data/roulettes.json、build-roulettes.mjs 或 lib/duty-unlock.mjs 必跑。
//
// 最重要的三件：
// ① 解鎖任務挑得對：指到同一個副本的任務常有好幾個（後來的任務會叫你回去打），挑錯了照樣是個正常的任務名。
// ② 主線進度推出來的「已解鎖」含「做到的那一個」，不寫進使用者的存檔。
// ③ 存檔壞掉時不可以覆蓋。
//
// 需要 jsdom：npm i jsdom --no-save
// 執行（repo 根目錄）：node scripts/validate-roulettes.mjs

import { JSDOM, VirtualConsole } from "./lib/jsdom.mjs";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const R = (f) => readFileSync(join(ROOT, f), "utf8");
const J = (f) => JSON.parse(R("data/" + f));
const results = [];
const push = (n, ok, d = "") => results.push([n, ok, d]);

const DB = J("roulettes.json"), MSQ = J("msq.json").data, pos = new Map(MSQ.map((q, i) => [q.id, i]));
const of = (n) => DB.roulettes.find((r) => r.name.endsWith("：" + n));
const duty = (n) => Object.entries(DB.duties).find(([, d]) => d[0] === n);

// ── ① 資料 ────────────────────────────────────────
{
  const site = new Map(J("dungeons.json").data.map((d) => [d.id, d]));
  push("十種隨機任務都在，池子裡的副本都查得到", DB.roulettes.length === 10 && DB.roulettes.every((r) => r.pool.length > 1 && r.pool.every((id) => DB.duties[id])));
  const stale = Object.entries(DB.duties).filter(([id, d]) => site.get(+id)?.name !== d[0] || site.get(+id).levelReq !== d[1]);
  push("  副本名與等級＝dungeons.json（漏跑會紅）", !stale.length && DB.patch === J("_meta.json").gamePatch, Object.keys(DB.duties).length + " 個 " + stale.slice(0, 3).map((x) => x[1][0]).join("、"));
  // consolegameswiki 的 Duty Roulette（2026-12-26 核對）
  const T = { 高難度: [0, 60, 40], 拾級迷宮: [100, 120, 0], 練級: [0, 100, 20], 討伐殲滅戰: [0, 60, 15], 主線任務: [350, 100, 50], 行會令: [0, 0, 0], 團隊任務: [120, 120, 50], 大型任務: [80, 60, 20], 指導者: [0, 30, 10], "100級": [0, 100, 15] };
  push("神典石數量與獨立來源相同", Object.entries(T).every(([n, t]) => of(n).tome.join() === t.join()) && DB.tomes.every((t) => /^亞拉戈.+神典石$/.test(t)), DB.tomes.join("、"));
  push("  要全部解鎖的正好是高難度、100級、指導者", DB.roulettes.filter((r) => r.need === "all").map((r) => r.name.split("：")[1]).sort().join() === ["高難度", "100級", "指導者"].sort().join());

  // 解鎖任務：挑幾個「不只一個任務指到它」的，正解取自 wiki 的 Unlock 欄
  const Q = { 影之國: "影之國", 毒霧洞窟黃金谷: "黃金之谷", 山中戰線澤梅爾要塞: "調查澤梅爾要塞", 邪教駐地無限城古堡: "古堡惡靈", 腐壞遺跡無限城市街古跡: "腐朽魔都", 幻龍殘骸密約之塔: "前往密約之塔", "水晶塔 古代人迷宮": "古代人迷宮", "真 伊弗利特殲滅戰": "火神伊弗利特重現世間", 聖教中樞伊修加爾德教皇廳: "為了盟友", 騷亂坑道銅鈴銅山: "逝於銅鈴銅山" };
  const wrong = Object.entries(Q).filter(([d, q]) => duty(d)?.[1][4] !== q);
  push("解鎖任務挑得對（好幾個任務都提到它的那些）", !wrong.length, wrong.map(([d, q]) => `${d} 應該是 ${q}，現在 ${duty(d)?.[1][4]}`).join("；"));
  const qi = new Map(J("quests/_index.json").data.map((q) => [q[0], q[1]])), clean = (s) => s.replace(/[\uE000-\uF8FF]/g, "").trim();
  const bad = Object.values(DB.duties).filter((d) => d[3] && clean(qi.get(d[3]) || "") !== d[4]);
  push("  任務連結都對得到任務查詢頁的同一個任務", !bad.length, bad.slice(0, 3).map((d) => d[0] + "→" + d[4]).join("、"));
  push("  名稱裡沒有遊戲圖示的私用區字元", !/[\uE000-\uF8FF]/.test(JSON.stringify(DB)));
  const none = Object.values(DB.duties).filter((d) => d.length < 5).map((d) => d[0]);
  push("  沒有解鎖任務的只剩極級討伐與行會令", none.length < 40 && none.every((n) => /^極 |^終極之戰$|！$/.test(n)), none.length + " 個");
}

// ── ② 頁面 ────────────────────────────────────────
const HTML = R("tools/roulettes/index.html").replace(/<script[^>]*src=[^>]*><\/script>/g, "").replace(/<link[^>]*>/g, "");
async function open(qs = "", ls = {}) {
  const vc = new VirtualConsole(), errs = [], got = [], toasts = [];
  vc.on("jsdomError", (e) => errs.push(String(e.detail || e.message)));
  const dom = new JSDOM(HTML, { url: "https://x.test/tools/roulettes/" + qs, runScripts: "outside-only", virtualConsole: vc });
  const w = dom.window;
  Object.entries(ls).forEach(([k, v]) => w.localStorage.setItem(k, v));
  w.fetch = async (u) => { got.push(u); return { ok: true, json: async () => JSON.parse(R("data/" + u.split("/data/")[1])) }; };
  w.Toast = { show: (t) => toasts.push(t) };
  w.eval(R("assets/js/official-terms.js")); w.eval(R("assets/js/my-jobs.js"));
  w.eval(R("tools/roulettes/roulettes.js"));
  await new Promise((r) => setTimeout(r, 120));
  const $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)];
  return { w, $, $$, errs, got, toasts, st: (n) => $(`[data-r="${of(n).id}"] .st`).textContent, saved: () => w.localStorage.getItem("ffxiv_duty_unlocked") };
}
{
  const p = await open();
  push("開頁沒有錯誤，十張卡、第一種攤開", !p.errs.length && p.$$(".card").length === 10 && p.$$(".du").length === DB.roulettes[0].pool.length, p.errs[0] || "");
  push("  沒勾過任何副本時不說「不能排」，只說有幾個", p.st("拾級迷宮") === of("拾級迷宮").pool.length + " 個副本" && !/不能排/.test(p.$("#cards").textContent));
  push("  沒用過主線進度就不載主線資料", !p.got.some((u) => u.includes("msq.json")));
  p.$(`[data-r="${of("高難度").id}"]`).click();
  const ids = of("高難度").pool;
  p.$(`[data-id="${ids[0]}"] input`).click();
  push("要全部解鎖的：勾一個，講出還差幾個", p.st("高難度") === `還差 ${ids.length - 1} 個沒解鎖，不能排` && p.saved() === JSON.stringify([ids[0]]), p.st("高難度") + " " + p.saved());
  p.$("#allBtn").click();
  push("  全部勾完就說會抽到幾個", p.st("高難度") === `會抽到 ${ids.length} 個` && JSON.parse(p.saved()).length === ids.length);
  const mp = of("指導者").pool;
  push("  同一個副本在別種隨機任務裡也算", p.st("指導者").startsWith(`還差 ${mp.filter((i) => !ids.includes(i)).length} 個`), p.st("指導者"));
  push("  一個都沒解鎖的不寫「會抽到 0 個」", p.st("大型任務") === "一個都還沒解鎖");
  p.$("#leftBtn").click();
  push("  只看沒解鎖的：都解鎖了就講明", p.$("#out").textContent.includes("全部都解鎖了") && p.w.location.search.includes("left=1"));
}
{
  // 主線做到「開啟某副本的任務」那一個：剛好算開了
  const [id, d] = Object.entries(DB.duties).filter(([, x]) => pos.has(x[3])).sort((a, b) => pos.get(a[1][3]) - pos.get(b[1][3]))[20];
  const want = Object.entries(DB.duties).filter(([, x]) => pos.has(x[3]) && pos.get(x[3]) <= pos.get(d[3])).map(([i]) => +i);
  const r = DB.roulettes.find((x) => x.pool.includes(+id)), p = await open("?r=" + r.id, { ffxiv_msq_at: String(d[3]) });
  push("主線進度推得出已開的副本（含做到的那一個）", p.$(`[data-id="${id}"] input`).checked && p.$(`[data-id="${id}"] input`).disabled && p.$("#msq").textContent.includes(want.length + " 個副本"), d[0] + "：" + p.$("#msq").textContent);
  push("  還沒做到的沒有被勾起來", p.$$(".du").filter((e) => e.querySelector("input").checked).every((e) => want.includes(+e.dataset.id)));
  push("  推出來的不寫進存檔", p.saved() === null);
  const before = MSQ[pos.get(d[3]) - 1].id, q = await open("?r=" + r.id, { ffxiv_msq_at: String(before) });
  push("  做到前一個任務時還沒開", !q.$(`[data-id="${id}"] input`).checked);
}
{
  const r = of("拾級迷宮"), low = r.pool.filter((i) => DB.duties[i][1] <= 60), p = await open("?r=" + r.id, { ffxiv_duty_unlocked: JSON.stringify(r.pool), ffxiv_roulette_lv: "60" });
  push("填了等級：打不到的不算進會抽到的", p.st("拾級迷宮") === `會抽到 ${low.length} 個` && p.$$(".du.high").length === r.pool.length - low.length, p.st("拾級迷宮"));
  push("  等級不夠的隨機任務講出要幾級", p.st("高難度") === "Lv100 才能排");
}
{
  const p = await open("?r=999&left=x", { ffxiv_duty_unlocked: "{壞掉" });
  push("存檔壞掉：照常顯示、講出來", !p.errs.length && p.$$(".card").length === 10 && p.toasts.length === 1, p.toasts[0]);
  p.$(".du input").click();
  push("  勾選不會覆蓋壞掉的存檔", p.saved() === "{壞掉" && p.toasts.length === 2);
}
{
  push("nav.js 與首頁都登記", /tools\/roulettes\//.test(R("assets/js/nav.js")) && /href="tools\/roulettes\/"[^>]*data-added="\d{4}-\d\d-\d\d"/.test(R("index.html")));
  push("讀的主線存檔鍵是主線頁真的在寫的", /var LS = 'ffxiv_msq_at'/.test(R("tools/msq/index.html")) && /LS_MSQ = 'ffxiv_msq_at'/.test(R("tools/roulettes/roulettes.js")));
  const qf = R("tools/quest-finder/index.html");
  push("連過去的頁認得這些參數", /p\.get\('id'\)/.test(qf) && /p\.get\('q'\)/.test(qf) && /'duty:'/.test(R("tools/duty-codex/index.html")));
}

let fail = 0;
for (const [n, ok, d] of results) { if (!ok) fail++; console.log(`${ok ? "✓" : "✗"} ${n}${d ? "　" + d : ""}`); }
console.log(`\n${results.length - fail}/${results.length} 通過`);
process.exit(fail ? 1 : 0);
