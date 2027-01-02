/**
 * 跨頁帶入職業等級與數值（assets/js/my-jobs.js）的回歸
 *
 *   node scripts/validate-my-jobs.mjs
 *
 * 照每一頁 HTML 真正的 <script> 順序載入，拿「上一頁留下來的存檔」開下一頁——鍵或單位對不上，只有真的走過去才看得出來。
 * 最重要的三件事：
 *   在別頁試別的等級，不會改到記錄（改記錄一定要按鈕）；網址帶的等級優先；沒填過的人和以前一模一樣。
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const cache = new Map(), R = (f) => { if (!cache.has(f)) cache.set(f, readFileSync(join(ROOT, f), "utf8")); return cache.get(f); };
const parsed = new Map(), J = (f) => { if (!parsed.has(f)) parsed.set(f, JSON.parse(R(f))); return parsed.get(f); };
let JSDOM, VirtualConsole;
try { ({ JSDOM, VirtualConsole } = await import("./lib/jsdom.mjs")); } catch { console.log("⚠ 沒裝 jsdom（npm i jsdom --no-save），這支略過"); process.exit(0); }

let bad = 0, n = 0;
const push = (t, ok, d) => { n++; if (!ok) bad++; console.log((ok ? "✓ " : "✗ ") + t + (d ? "　" + d : "")); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PAGES = ["leveling-gear", "leves", "gear-finder", "action-codex", "gear-calc", "crafting-sim", "fates", "roulettes", "gathering-bonus", "food", "crafting-log", "tome-plan", "solo-duties", "hotbar", "crafter-leveling", "cosmic-tools"];
const SKIP = /theme\.js|cross-links\.js|toast\.js|map-modal/;       // 跟這裡無關、或 jsdom 沒有的東西
async function visit(page, qs = "", ls = {}) {
  const html = R(`tools/${page}/index.html`), errs = [], toasts = [], vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/scrollTo|Not implemented/.test(String(e.message))) errs.push(String(e.detail && e.detail.stack || e.message)); });
  const dom = new JSDOM(html.replace(/<link[^>]*>/g, "").replace(/<script[\s\S]*?<\/script>/g, ""), { url: `https://x.test/tools/${page}/${qs}`, runScripts: "outside-only", virtualConsole: vc });
  const w = dom.window, $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)];
  Object.entries(ls).forEach(([k, v]) => w.localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v)));
  w.fetch = async (u) => { const t = "data/" + String(u).split("/data/")[1]; return { ok: true, status: 200, json: async () => structuredClone(J(t)), text: async () => R(t) }; };
  w.scrollTo = () => {}; w.matchMedia = w.matchMedia || (() => ({ matches: false, addEventListener() {}, addListener() {} }));
  w.Toast = { show: (t) => toasts.push(t), action: (t) => toasts.push(t) };
  w.Element.prototype.scrollIntoView = () => {};
  for (const [, attr, body] of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
    const src = (/src="([^"]+)"/.exec(attr) || [])[1];
    if (src && (SKIP.test(src) || /^https?:/.test(src))) continue;
    if (/type="(module|application)/.test(attr)) continue;
    w.eval(src ? R(join("tools", page, src).replace(/\\/g, "/")) : body);
  }
  await sleep(page === "crafting-sim" ? 150 : 70);
  const fire = (el, ev) => el.dispatchEvent(new w.Event(ev, { bubbles: true }));
  return { w, $, $$, errs, toasts, get: (k) => JSON.parse(w.localStorage.getItem(k) || "null"), raw: (k) => w.localStorage.getItem(k),
    set: async (s, v) => { const el = $(s); el.value = v; fire(el, "input"); fire(el, "change"); await sleep(25); },
    click: async (s) => { (typeof s === "string" ? $(s) : s).click(); await sleep(25); },
    all: () => Object.fromEntries(Array.from({ length: w.localStorage.length }, (_, i) => w.localStorage.key(i)).map((k) => [k, w.localStorage.getItem(k)])) };
}
const JQ = "ffxiv_job_quests", SIM = "ffxiv_craftsim_stats", GA = "ffxiv_gather_stats", FO = "ffxiv_food_stats";

// ── ① 共用模組 ─────────────────────────────────────
{
  const p = await visit("tome-plan"), M = p.w.MyJobs, T = p.w.OfficialTerms, jq = J("data/job-quests.json").jobs;
  push("基礎職業的對應和職業任務頁的資料相同", jq.every((j) => M.base(j.a) === j.lv) && jq.map((j) => j.a).sort().join() === M.FIGHT.slice().sort().join(), jq.filter((j) => M.base(j.a) !== j.lv).map((j) => j.a).join());
  push("製作採集職的順序＝職業 id 8–18", M.CRAFT.concat(M.GATHER).every((a, i) => T.jobs[a].id === i + 8));
  const def = new Function("return " + /var DEFAULT_STATS = (\{[^}]*\})/.exec(R("tools/crafting-sim/crafting-sim.js"))[1])();
  push("「沒填過」的預設值和製作模擬器相同", Object.keys(M.DEF).every((k) => M.DEF[k] === def[k]));
  const src = PAGES.map((x) => [x, [...R(`tools/${x}/index.html`).matchAll(/<script([^>]*)>/g)].map((m) => (/src="([^"]+)"/.exec(m[1]) || [, "inline"])[1])]);
  const wrong = src.filter(([x, l]) => { const a = l.findIndex((s) => /my-jobs\.js/.test(s)), own = l.findIndex((s) => s === x + ".js" || s === "inline"); return a < 0 || own < a || (x !== "crafting-log" && l.findIndex((s) => /official-terms/.test(s)) > a); });
  push(PAGES.length + " 頁都載了，而且在自己的程式之前", !wrong.length, wrong.map((x) => x[0]).join());
  const touch = PAGES.filter((x) => { const s = R(`tools/${x}/index.html`) + (x === "leves" || x === "leveling-gear" || x === "action-codex" ? "" : R(`tools/${x}/${x}.js`)); return /ffxiv_job_quests/.test(s); });
  push("  沒有人繞過它自己去讀寫那份等級", !touch.length, touch.join());
}

// ── ② 沒填過的人：和以前一樣 ───────────────────────────
{
  const lg = await visit("leveling-gear"), lv = await visit("leves"), fa = await visit("fates"), ro = await visit("roulettes"), gf = await visit("gear-finder"), gb = await visit("gathering-bonus"), gc = await visit("gear-calc"), fd = await visit("food", "?u=craft&s=70");
  push("沒填過：練級裝備 Lv70、理符 Lv50、配裝計算 Lv100、採集點 91–100", lg.$("#lvIn").value === "70" && lv.$("#lvIn").value === "50" && gc.$("#lv").value === "100" && gb.$('#tiers [aria-pressed="true"]').dataset.v === "100");
  push("  FATE、隨機任務沒有職業選單，裝備查詢、料理沒有多出東西", fa.$("#jobBox").hidden && ro.$("#jobBox").hidden && gf.$("#mine").hidden && gb.$("#bring").hidden && !fd.$("#fromSel"));
  push("  打開頁面不會寫進等級", [lg, lv, fa, ro, gf, gb, gc, fd].every((p) => p.raw(JQ) === null));
  push("  沒有程式錯誤", ![lg, lv, fa, ro, gf, gb, gc, fd].some((p) => p.errs.length), [lg, lv, fa, ro, gf, gb, gc, fd].flatMap((p) => p.errs).join().slice(0, 200));
}

// ── ③ 戰鬥職業：在職業任務頁填，其他頁帶入 ─────────────────
let LS1;
{
  const a = await visit("job-quests"); await a.set('#lv [data-lv="MRD"]', "72"); await a.set('#lv [data-lv="GLA"]', "55"); LS1 = a.all();
  const p = await visit("leveling-gear", "", LS1);
  push("練級裝備：開等級最高的戰士 Lv72", p.$("#jobSel").value === "WAR" && p.$("#lvIn").value === "72" && /戰士 Lv72 是你記錄的等級/.test(p.$("#mine").textContent), p.$("#mine").textContent);
  await p.set("#lvIn", "80");
  push("  試別的等級不會改到記錄", p.get(JQ).lv.MRD === 72 && p.$$("#mine button").length === 2);
  await p.click('#mine [data-mj="go"]');
  push("  「改看」換回記錄的等級", p.$("#lvIn").value === "72");
  await p.set("#jobSel", "PLD");
  push("  換職業，等級跟著換；記得最近用的職業", p.$("#lvIn").value === "55" && p.get(JQ).rec[0] === "PLD");
  await p.set("#lvIn", "56"); await p.click('#mine [data-mj="set"]');
  push("  按了「改記成」才改，別的欄位都在", JSON.stringify(p.get(JQ).lv) === '{"MRD":72,"GLA":56}' && /56/.test(p.toasts.join()) && p.w.document.activeElement.id === "mine");
  const q = await visit("leveling-gear", "?job=WAR&lv=40", p.all());
  push("  網址的職業和等級優先", q.$("#jobSel").value === "WAR" && q.$("#lvIn").value === "40" && /是 Lv72/.test(q.$("#mine").textContent));
  const b = await visit("job-quests", "", p.all());
  push("職業任務頁看得到改過的等級", b.$('#lv [data-lv="GLA"]').value === "56");
  await b.set('#lv [data-lv="LNC"]', "20");
  push("  它存檔時留著最近用的職業", b.get(JQ).rec[0] === "PLD" && b.get(JQ).lv.LNC === 20);
  const c = await visit("job-quests", "", Object.assign(p.all(), { [JQ]: { lv: { CRP: 60, GLA: 5 }, at: {}, rec: ["CRP"] } })); await c.set('#lv [data-lv="GLA"]', "");
  push("  也留著製作職的等級", JSON.stringify(c.get(JQ).lv) === '{"CRP":60}');
  LS1 = b.all();
  const y = await visit("leveling-gear", "", { [JQ]: { lv: { LNC: 20 } } });
  push("30 級以前開基礎職業", y.$("#jobSel").value === "LNC" && y.$("#lvIn").value === "20", y.$("#jobSel").value);
}
{
  const p = await visit("fates", "", LS1), opt = p.$$("#jobIn option").map((o) => o.textContent);
  push("FATE：跟著最近用的騎士 Lv56", !p.$("#jobBox").hidden && p.$("#jobIn").value === "PLD" && p.$("#lvIn").value === "56" && !/lv=/.test(p.w.location.search), opt.join("、"));
  push("  沒到 30 級的寫基礎職業的名字", opt.includes("槍術士 Lv20") && !opt.some((t) => /龍騎士/.test(t)));
  await p.set("#jobIn", "WAR");
  push("  換成戰士就是 Lv72", p.$("#lvIn").value === "72" && p.get(JQ).rec[0] === "WAR" && p.raw("ffxiv_fates_lv") === null);
  const r = await visit("roulettes", "", p.all());
  push("隨機任務：同一個職業", r.$("#jobIn").value === "WAR" && r.$("#lvIn").value === "72");
  await p.set("#lvIn", "58");
  push("  手填就不跟了，記錄不動", p.$("#jobIn").value === "" && p.raw("ffxiv_fates_lv") === "58" && p.get(JQ).lv.MRD === 72 && /lv=58/.test(p.w.location.search));
  const q = await visit("fates", "", p.all());
  push("  下次來還是手填的", q.$("#lvIn").value === "58" && q.$("#jobIn").value === "");
  await q.set("#lvIn", "");
  const s = await visit("fates", "", q.all());
  push("  故意清空的，下次不會又自動填回來", s.$("#lvIn").value === "" && s.$("#jobIn").value === "0");
  await s.set("#jobIn", "WAR");
  push("  選職業就又跟著", s.$("#lvIn").value === "72" && s.raw("ffxiv_fates_lv") === null);
  await s.set("#jobIn", "0");
  push("  選「不看等級」就全部列出來", s.$("#lvIn").value === "" && s.raw("ffxiv_fates_lv") === "0" && s.$$(".tile").length === new Set(J("data/fates.json").data.map((r) => r[5])).size);
  await s.set("#jobIn", "WAR");
  const u = await visit("fates", "?lv=33", LS1);
  push("  網址的等級優先", u.$("#lvIn").value === "33" && u.$("#jobIn").value === "");
  push("  沒有程式錯誤", ![p, q, r, s, u].some((x) => x.errs.length));
  // 別的分頁升級了
  s.w.localStorage.setItem(JQ, JSON.stringify({ lv: { MRD: 73 }, rec: ["WAR"] })); s.w.dispatchEvent(new s.w.StorageEvent("storage", { key: JQ })); await sleep(20);
  push("  別的分頁改了等級，這裡跟著變", s.$("#lvIn").value === "73" && s.$("#jobIn").value === "WAR");
}
{
  const p = await visit("gear-finder", "", LS1);
  push("裝備查詢：還沒選職業，給最近用的那一個", /看我的騎士 Lv56 穿得上的/.test(p.$("#mine").textContent));
  await p.click("#mine button");
  push("  按了就選好職業、只列穿得上的", p.$("#job").value === "PLD" && p.$("#lv1").value === "56" && /lv=-56/.test(p.w.location.search));
  await p.set("#job", "WAR");
  push("  換職業，上限跟著換", p.$("#lv1").value === "72");
  await p.set("#job", "DRK");
  push("  沒記錄的職業就不限", p.$("#lv1").value === "" && p.$("#mine").hidden);
  const c = await visit("action-codex", "?k=path&job=" + encodeURIComponent("戰士"), LS1), line = c.$(".nowlv");
  const lvOf = (el) => +/Lv(\d+)/.exec(el.querySelector(".pl").textContent)[1];
  push("技能辭典：解鎖時程在 Lv72 之後畫線", !!line && lvOf(line.nextElementSibling) > 72 && lvOf(line.previousElementSibling) <= 72, line && line.textContent);
  const d = await visit("action-codex", "?k=path&job=" + encodeURIComponent("武士"), LS1);
  push("  沒記錄的職業不畫", !d.$(".nowlv") && !p.errs.length && !c.errs.length);
  const t = await visit("tome-plan", "", LS1); await t.set("#job", "MNK");
  push("神典石：選的職業會記成最近用的", t.get(JQ).rec[0] === "MNK");
}

// ── ④ 製作採集職的等級 ─────────────────────────────────
let LS2;
{
  const a = await visit("crafting-sim"); await a.set("#statsJob", "9"); await a.set("#statLevel", "64"); await a.set("#statCraftsmanship", "1500");
  push("製作模擬器：填鍛造師 Lv64，記進共用的等級", a.get(JQ).lv.BSM === 64 && a.get(SIM).jobs[9].level === 64 && !a.errs.length, a.errs.join().slice(0, 200));
  LS2 = a.all();
  const p = await visit("leves", "", LS2);
  push("製作理符：開鍛造師 Lv64", p.$("#jobSel").value === "鍛造師" && p.$("#lvIn").value === "64", p.$("#jobSel").value + p.$("#lvIn").value);
  await p.set("#lvIn", "30");
  push("  試 Lv30 不會動到模擬器", p.get(SIM).jobs[9].level === 64 && p.get(JQ).lv.BSM === 64);
  await p.set("#jobSel", "木工師");
  push("  沒記錄過的職業留著畫面上的等級", p.$("#lvIn").value === "30" && /記住木工師 Lv30/.test(p.$("#mine").textContent));
  await p.click('#mine [data-mj="set"]');
  const s = await visit("crafting-sim", "", p.all());
  push("  記住之後，模擬器的木工師也是 Lv30，數值沒動", s.$("#statsJob").value === "9" && s.get(SIM).jobs[8].level === 30 && s.get(SIM).jobs[8].craftsmanship === 4200 && s.get(SIM).jobs[9].craftsmanship === 1500);
  await p.set("#jobSel", "鍛造師"); await p.set("#lvIn", "65"); await p.click('#mine [data-mj="set"]');
  push("  兩份存檔一起改", p.get(SIM).jobs[9].level === 65 && p.get(JQ).lv.BSM === 65);
  s.w.localStorage.setItem(SIM, p.raw(SIM)); s.w.dispatchEvent(new s.w.StorageEvent("storage", { key: SIM })); await sleep(30);
  push("  模擬器開著的分頁也跟上，不會把它蓋回去", s.$("#statLevel").value === "65" && s.get(SIM).jobs[9].level === 65);
  const f = await visit("leves", "?job=" + encodeURIComponent("木工師") + "&lv=88", p.all());
  f.w.localStorage.setItem(JQ, JSON.stringify({ lv: { CRP: 31 } })); f.w.localStorage.removeItem(SIM); f.w.dispatchEvent(new f.w.StorageEvent("storage", { key: JQ }));
  push("  別的分頁改了記錄，那一行跟著變，填好的等級不動", /木工師是 Lv31/.test(f.$("#mine").textContent) && f.$("#lvIn").value === "88", f.$("#mine").textContent);
  push("  網址優先", f.$("#jobSel").value === "木工師" && f.$("#lvIn").value === "88");
  const g = await visit("leves", "", { [JQ]: { lv: { ALC: 41 } } }), h = await visit("crafting-sim", "", { [JQ]: { lv: { ALC: 41 } } });
  push("  模擬器沒存過：兩頁都從記錄的等級開始", g.$("#jobSel").value === "鍊金術師" && g.$("#lvIn").value === "41" && h.$("#statsJob").value === "14" && h.$("#statLevel").value === "41");
  const k = await visit("crafting-sim"), kk = await visit("leves", "", k.all());
  push("  只是打開過模擬器（全是預設值）不算填過", kk.$("#lvIn").value === "50" && kk.w.MyJobs.known(kk.w.MyJobs.CRAFT).length === 0);
  const old = await visit("leves", "", { [SIM]: { level: 70, craftsmanship: 2000, control: 1900, cp: 400 } }); await old.set("#lvIn", "71"); await old.click('#mine [data-mj="set"]');
  push("  舊格式（八職共用一組）讀得到，改一職不動別職", old.get(SIM).jobs[8].level === 71 && old.get(SIM).jobs[9].level === 70 && old.get(SIM).jobs[15].craftsmanship === 2000);
  const cl = await visit("crafting-log", "", LS2);
  push("製作筆記：第一次來開最近用的鍛造師", cl.$('#jobs [aria-pressed="true"]').dataset.job === "9", cl.$('#jobs [aria-pressed="true"]').textContent);
  const gc = await visit("gear-calc", "", LS2);
  push("配裝計算：第一次來開鍛造師 Lv64，還沒存", gc.$("#lv").value === "64" && /j=1|鍛造師/.test(gc.$('#jobs [aria-pressed="true"]').textContent) && gc.raw("ffxiv_gearcalc") === null);
}
{
  const p = await visit("gathering-bonus", "", { [JQ]: { lv: { MIN: 72, BTN: 58 } } }), on = () => p.$('#tiers [aria-pressed="true"]').dataset.v;
  push("採集點加成：照採掘師 Lv72 列 71–80", on() === "80" && /採掘師 Lv72/.test(p.$("#bring").textContent));
  await p.click('#jobs [data-v="1"]');
  push("  只看園藝師就照園藝師的等級", on() === "60");
  await p.click('#tiers [data-v="100"]'); await p.click('#jobs [data-v="0"]');
  push("  自己挑過等級段就不再跟", on() === "100" && p.$("#bring").hidden);
  const again = await visit("gathering-bonus", p.w.location.search, p.all());
  push("  重新整理也留著自己挑的", again.$('#tiers [aria-pressed="true"]').dataset.v === "100", p.w.location.search);
  const q = await visit("gathering-bonus", "?lv=90", { [JQ]: { lv: { MIN: 72 } } });
  push("  網址優先", q.$('#tiers [aria-pressed="true"]').dataset.v === "90");
}

// ── ⑤ 數值 ─────────────────────────────────────────
{
  const sim = { v: 3, lastJob: 14, jobs: { 8: { level: 100, craftsmanship: 4200, control: 4000, cp: 600 }, 14: { level: 100, craftsmanship: 5100, control: 4800, cp: 650 }, 15: { level: 100, craftsmanship: 4000, control: 3900, cp: 610 } } };
  const p = await visit("food", "?u=craft&s=70,11", { [SIM]: sim });
  push("料理：作業精度、CP 用製作模擬器的鍊金術師", p.$("#v70").value === "5100" && p.$("#v11").value === "650" && p.$("#fromSel").value === "ALC");
  push("  沒填過的職業不列", p.$$("#fromSel option").map((o) => o.value).join() === "own,ALC,CUL");
  await p.set("#fromSel", "CUL");
  push("  換一個職業，數值跟著換", p.$("#v70").value === "4000" && p.get(FO).craft === "CUL");
  await p.set("#v70", "4321");
  push("  改了一格就變自己填，另外兩格留著", p.$("#fromSel").value === "own" && JSON.stringify([70, 71, 11].map((k) => p.get(FO)[k])) === "[4321,3900,610]" && p.get(SIM).jobs[15].craftsmanship === 4000);
  const q = await visit("food", "?u=craft&s=70", p.all());
  push("  下次來還是自己填的", q.$("#v70").value === "4321" && q.$("#fromSel").value === "own");
  const o = await visit("food", "?u=craft&s=70", { [SIM]: sim, [FO]: { 70: 999 } });
  push("  以前就手填過的不會被換掉", o.$("#v70").value === "999" && o.$("#fromSel").value === "own");
  const FD = o.w.FoodData, x = J("data/foods.json").data.find((i) => i.k === "food" && i.b.some((b) => b[0] === 70)); const b70 = x.b.find((b) => b[0] === 70);
  push("  加成是用帶來的數值算的", (await visit("food", "?u=craft&s=70", { [SIM]: sim })).$("#list").textContent.includes("+" + Math.max(...J("data/foods.json").data.filter((i) => i.k === "food").flatMap((i) => i.b.filter((b) => b[0] === 70).map((b) => FD.actual(b, FD.useHq(i, true), 5100))))), String(b70));
  const s = await visit("crafting-sim", "", { [FO]: { 70: 5000, 71: 4900, 11: 640 } });
  push("製作模擬器還沒填：可以把料理頁填的帶過來", !s.$("#statsBring").hidden && /作業 5000、加工 4900、CP 640/.test(s.$("#statsBring").textContent));
  await s.click("#statsBring button");
  push("  按了才帶、帶完就收起來", s.$("#statCraftsmanship").value === "5000" && s.get(SIM).jobs[s.$("#statsJob").value].cp === 640 && s.$("#statsBring").hidden && !s.errs.length);
}
{
  const g = await visit("gear-calc", "?j=8", { [JQ]: { lv: { MIN: 100 } } }); await g.click("#best"); const food = g.$$("#food option")[1].value; await g.set("#food", food); await g.click("#send");
  const st = g.get(GA), p = await visit("food", "?u=gather&s=72,10", g.all()), b = await visit("gathering-bonus", "", g.all());
  push("配裝計算存的採集數值：採集點用吃過的，料理用沒吃的", +b.$("#in-g").value === st.g && +p.$("#v72").value === st.raw.g && +p.$("#v10").value === (st.raw.gp || 0) && st.raw.g <= st.g && (st.raw.g !== st.g || st.raw.p !== st.p || st.raw.gp !== st.gp), JSON.stringify(st));
  push("  有沒吃的數值就不用提醒", !p.$("#valHint") && p.$("#fromSel").value === "page");
  await b.set("#in-g", "3333");
  const q = await visit("food", "?u=gather&s=72", b.all());
  push("  在採集點加成手改過：料理用那個數字，並提醒可能已經吃過", !b.get(GA).raw && q.$("#v72").value === "3333" && /會多算/.test(q.$("#valHint").textContent));
  const c = await visit("gathering-bonus", "", { [FO]: { 72: 4000, 10: 900 } });
  push("採集點加成還沒填：可以把料理頁填的帶過來", /獲得力 4,000、GP 900/.test(c.$("#bring").textContent) && c.raw(GA) === null);
  await c.click("#bring button");
  push("  按了才帶", c.$("#in-g").value === "4000" && c.get(GA).gp === 900 && c.$("#bring").hidden);
}

// ── ⑥ 存檔壞掉 ─────────────────────────────────────
{
  const p = await visit("leveling-gear", "", { [JQ]: "{壞" });
  await p.click('#mine [data-mj="set"]'); await p.set("#jobSel", "WAR");
  push("存檔讀不出來：照常能用、不覆蓋、講出來", p.raw(JQ) === "{壞" && p.toasts.some((t) => /沒有記下來/.test(t)) && !p.errs.length && p.$("#jobSel").value === "WAR");
  const q = await visit("leves", "", { [SIM]: "{壞", [JQ]: { lv: { CRP: 40 } } }); await q.set("#lvIn", "41"); await q.click('#mine [data-mj="set"]');
  push("  模擬器那份壞掉：等級照記，壞的那份不動", q.raw(SIM) === "{壞" && q.get(JQ).lv.CRP === 41);
  const w = await visit("fates", "", { [JQ]: '{"lv":{"MRD":"abc","GLA":-3,"LNC":999},"rec":"x"}' });
  push("  奇怪的等級當沒填、超過上限就取上限", w.$$("#jobIn option").map((o) => o.textContent).join() === "龍騎士 Lv100,自己填,不看等級" && !w.errs.length, w.$$("#jobIn option").map((o) => o.textContent).join());
}

console.log(`\n${n - bad}/${n} 通過`);
process.exit(bad ? 1 : 0);
