// 戰鬥職業任務回歸 — 改完 tools/job-quests/、data/job-quests.json 或 build-job-quests.mjs 必跑。
//
// 需要 jsdom：npm i jsdom --no-save
// 執行（repo 根目錄）：node scripts/validate-job-quests.mjs

import { JSDOM, VirtualConsole } from "./lib/jsdom.mjs";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const R = (f) => readFileSync(join(ROOT, f), "utf8");
const J = (f) => JSON.parse(R("data/" + f));
const results = [];
const push = (n, ok, d = "") => results.push([n, ok, d]);
const DB = J("job-quests.json"), MSQ = J("msq.json").data, QI = J("quests/_index.json"), site = new Map(QI.data.map((r) => [r[0], r])), LS = "ffxiv_job_quests";
const L = (k) => DB.lines.find((l) => l.k === k), end = (k) => L(k).q[L(k).q.length - 1].id;

// ── ① 資料 ────────────────────────────────────────
{
  // 學到的技能，抄自 consolegameswiki 各職業的任務表：[線, 等級, 台服技能名]
  const T = [["PLD", 70, "武裝戍衛"], ["PLD", 60, "王權劍"], ["PLD", 40, "日珥斬"], ["PLD", 50, "神聖領域"]];
  push("技能接在對的等級", T.every(([k, lv, s]) => L(k).q.some((q) => q.lv === lv && (q.s || []).includes(s))));
  push("版本與 _meta 相同（漏跑會紅）", DB.patch === J("_meta.json").gamePatch, DB.patch);
  push("22 個職業、9 個基礎職業都有自己的線", DB.jobs.length === 22 && DB.lines.filter((l) => l.t === "job").length === 22 && DB.lines.filter((l) => l.t === "base").length === 9);
  const all = DB.lines.flatMap((l) => l.q), ids = all.flatMap((q) => [q.id, ...(q.alt || [])]);
  push("沒有重複的任務，名稱等級與任務查詢頁相同", new Set(ids).size === ids.length && all.every((q) => site.get(q.id)?.[1].includes(q.n) && site.get(q.id)[2] === q.lv), all.length + " 個");
  const miss = QI.data.filter((r) => r[4] >= 0 && /職能|^(劍術|格鬥|斧術|槍術|弓術|幻術|咒術|巴術|雙劍|騎|武|戰|龍騎|黑魔道|白魔道|召喚|忍|暗黑騎|赤魔道|青魔道|絕槍戰|毒蛇劍|機工)(士|者|僧)任務$|^(學者|舞者|賢者|奪魂者|占星術師|繪靈法師|吟遊詩人)任務$/.test(QI.genres[r[4]]) && !ids.includes(r[0]) && !/^復甦的上古武器/.test(r[1]));
  push("  任務查詢頁有的職業／職能任務都收了", !miss.length, miss.slice(0, 5).map((r) => r[1]).join("、"));
  const pos = new Map(MSQ.map((q, i) => [q.id, i]));
  push("主線條件都查得到、接取點的地圖小地名頁都有", all.every((q) => !q.m || pos.has(q.m)) && DB.places.every((p) => J("places.json").maps[p.split("|")[0]]), DB.places.filter((p) => !J("places.json").maps[p.split("|")[0]]).join());
  // consolegameswiki Role_Quests：「unlocked by completing … and all previous role quests in …」
  push("職能劇情任務要那個資料片的職能任務全部做完", ["漆黑之章", "曉月之章", "黃金之章"].every((x, i) => L("職能劇情任務：" + x).q[i === 2 ? 1 : 0].p.length === DB.lines.filter((l) => l.t === "role" && l.x === x).length));
  push("  要求的別條線任務都在", all.every((q) => (q.p || []).every((p) => ids.includes(p))));
}

// ── ② 頁面 ────────────────────────────────────────
const HTML = R("tools/job-quests/index.html").replace(/<script[^>]*src=[^>]*><\/script>/g, "").replace(/<link[^>]*>/g, "");
async function open(ls = {}, qs = "") {
  const vc = new VirtualConsole(), errs = [], toasts = [];
  vc.on("jsdomError", (e) => errs.push(String(e.detail || e.message)));
  const dom = new JSDOM(HTML, { url: "https://x.test/tools/job-quests/" + qs, runScripts: "outside-only", virtualConsole: vc }), w = dom.window;
  for (const [k, v] of Object.entries(ls)) w.localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v));
  w.fetch = async (u) => ({ ok: true, json: async () => J(u.split("/data/")[1]) });
  w.Toast = { show: (t) => toasts.push(t), action: (t, o) => toasts.push(o) };
  w.eval(R("tools/job-quests/job-quests.js"));
  const $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)];
  for (let i = 0; i < 80 && $("#main").hidden; i++) await new Promise((r) => setTimeout(r, 10));
  return { w, $, $$, errs, toasts, out: () => $("#out").textContent, save: () => JSON.parse(w.localStorage.getItem(LS)),
    card: (n) => $$(".ln").find((x) => x.querySelector("h3").textContent === n), row: (n) => $$(".rs li").find((x) => x.textContent.includes(n)),
    lv: (k, v) => { const e = $(`[data-lv="${k}"]`); e.value = v; e.dispatchEvent(new w.Event("input", { bubbles: true })); },
    line: (k, n) => { const e = $$("select").find((x) => x.dataset.line === k); e.value = n; e.dispatchEvent(new w.Event("change", { bubbles: true })); } };
}
{
  const p = await open();
  push("開頁沒填等級：請人先填、不寫存檔", !p.errs.length && /填上職業等級/.test(p.out()) && p.$$("[data-lv]").length === 22 && !p.save(), p.errs[0] || "");
  p.lv("GLA", 72);
  push("填騎士 72：從劍術士開始、加入行會的不列", /最強劍術士之路/.test(p.card("劍術士任務")?.textContent) && !/如何加入/.test(p.card("劍術士任務").querySelector(".nx").textContent), p.card("劍術士任務")?.querySelector(".qn").textContent);
  push("  騎士任務卡在劍術士任務", /要先做完「納爾札爾雙劍」（劍術士任務）/.test(p.row("騎士任務").textContent));
  p.line("GLA", L("GLA").q.length);
  push("  劍術士選全部做完 → 騎士可以接了、列出漏學的技能", /自由騎士的誓約/.test(p.card("騎士任務")?.textContent) && /還沒學到的技能.*武裝戍衛/.test(p.card("騎士任務").textContent) && p.save().at.GLA === end("GLA"));
  p.line("PLD", L("PLD").q.findIndex((q) => q.n === "決賽風波") + 1);
  p.card("騎士任務").querySelector("[data-next]").click();
  push("  Lv70 做完 → 下一個 Lv80 等級還沒到", /下一個 Lv80「堅守之物」/.test(p.row("騎士任務").textContent));
  p.toasts.at(-1).onClick(); push("  復原", /為了更強/.test(p.card("騎士任務").textContent));
  push("  防護職能任務（70）出現", /臉有傷疤的男人/.test(p.card("防護職能任務：漆黑之章")?.textContent));
}
{
  const p = await open({ [LS]: { lv: { ACN: 60 }, at: {} } });
  push("召喚士和學者同一個等級", p.$$('[data-lv="ACN"]').length === 2 && p.$$('[data-lv="ACN"]').every((i) => i.value === "60"));
  const q = await open({ [LS]: { lv: { GLA: 100 }, at: { PLD: end("PLD") } } });
  push("騎士全部做完 → 劍術士和防護職能（漆黑）一定做過", /9／9/.test(q.row("劍術士任務")?.textContent) && /6／6/.test(q.row("防護職能任務：漆黑之章")?.textContent) && !q.save().at.GLA);
  q.line("GLA", 0); push("  往回改要講為什麼改不動", q.toasts.some((t) => /一定做到/.test(t)));
  const r = await open({ [LS]: { lv: { GLA: 100 }, at: {} }, ffxiv_blue_quests: [end("防護職能任務：曉月之章")] });
  push("藍色任務清單勾過的職能任務算做過", /6／6/.test(r.row("防護職能任務：曉月之章")?.textContent));
  const m = await open({ [LS]: { lv: { GLA: 100 }, at: {} }, ffxiv_msq_at: "68089" });
  push("設了主線進度：主線沒到的不列成可以接", /主線要先做到「暗之戰士」/.test(m.row("防護職能任務：漆黑之章")?.textContent));
  const roles = DB.lines.filter((l) => l.t === "role" && l.x === "漆黑之章"), at = Object.fromEntries(roles.slice(1).map((l) => [l.k, end(l.k)]));
  const s = await open({ [LS]: { lv: { GLA: 100 }, at } }); push("職能劇情：差一條就不行，講得出差哪條", /要先做完「你曾說過的話」（防護職能任務：漆黑之章）/.test(s.row("職能劇情任務：漆黑之章")?.textContent));
  s.line(roles[0].k, 6); push("  補上就能接", /影之英雄譚/.test(s.card("職能劇情任務：漆黑之章")?.textContent));
}
{
  const p = await open({ [LS]: "{壞掉" }); p.lv("GLA", 50);
  push("存檔壞掉：不覆蓋、講出來", p.w.localStorage.getItem(LS) === "{壞掉" && p.toasts.length >= 2);
  const q = await open(); q.$("#max").click(); push("全部填滿級：青魔道士 80", q.$('[data-lv="BLU"]').value === "80" && q.$('[data-lv="PCT"]').value === "100");
  q.$('[data-j="heal"]').click(); push("  只看治療", q.w.location.search === "?j=heal" && !q.card("劍術士任務") && !!q.card("占星術師任務") && !!q.card("治療職能任務：漆黑之章"));
  push("  不能用青魔道士做職能任務", !L("防護職能任務：漆黑之章").j.includes("BLU") && DB.lines.filter((l) => l.t === "role").every((l) => !l.j.includes("BLU")));
  const r = await open({}, "?j=亂打"); push("網址亂打也開得起來", !r.errs.length && r.$$("[data-lv]").length === 22);
  push("nav.js 與首頁都登記", /tools\/job-quests\//.test(R("assets/js/nav.js")) && /href="tools\/job-quests\/"[^>]*data-added="\d{4}-\d\d-\d\d"/.test(R("index.html")));
}

let fail = 0;
for (const [n, ok, d] of results) { if (!ok) fail++; console.log(`${ok ? "✓" : "✗"} ${n}${d ? "　" + d : ""}`); }
console.log(`\n${results.length - fail}/${results.length} 通過`);
process.exit(fail ? 1 : 0);
