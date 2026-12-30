// 支線故事清單回歸 — 改完 tools/side-stories/、data/side-stories.json、build-side-stories.mjs 或 lib/side-story-intros.mjs 必跑。
//
// 最重要的四件：
// ① 每條故事的第一集真的是第一集、順序照前置（前置沒列進來的要說得出來），主線與季節活動不混進來。
// ② 勾一集＝只存那一集，前面的是推算的；取消＝退回前一集。藍色任務清單共用同一份存檔，兩邊要互相認得。
// ③ 存檔壞掉不覆蓋。
// ④ 介紹每條都有，而且是自己寫的一兩句話。
//
// 需要 jsdom：npm i jsdom --no-save
// 執行（repo 根目錄）：node scripts/validate-side-stories.mjs

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM, VirtualConsole } from "./lib/jsdom.mjs";
import { INTROS } from "./lib/side-story-intros.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const R = (f) => readFileSync(join(ROOT, f), "utf8"), cache = {}, J = (f) => (cache[f] ??= JSON.parse(R("data/" + f)));
let bad = 0, total = 0;
const push = (t, ok, d = "") => { total++; if (!ok) bad++; console.log((ok ? "✓ " : "✗ ") + t + (d ? "　" + d : "")); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), clean = (s) => s.replace(/[\uE000-\uF8FF]/g, "").trim(), arr = (x) => [].concat(x);

const DB = J("side-stories.json"), MSQ = J("msq.json").data, pos = new Map(MSQ.map((q, i) => [q.id, i]));
const QI = J("quests/_index.json"), site = new Map(QI.data.map((r) => [r[0], r])), det = new Map();
for (const x of QI.exps) for (const [k, v] of Object.entries(J(`quests/${x.id}.json`).data)) det.set(+k, v);
const eps = DB.data.flatMap((s) => s.e.map((e, i) => ({ s, e, i }))), at = new Map(eps.flatMap((x) => arr(x.e.i).map((id) => [id, x]))), ST = new Map(DB.data.map((s) => [s.id, s]));

// ── ① 資料 ────────────────────────────────────────
push("147 條左右、每條三集以上，都是台服這一版的", DB.data.length > 130 && DB.count === DB.data.length && DB.data.every((s) => s.e.length >= 3) && DB.patch === J("_meta.json").gamePatch, `${DB.data.length} 條、${eps.length} 集`);
{
  const wrong = eps.flatMap(({ e }) => arr(e.i).filter((id) => { const q = site.get(id); return !q || !clean(q[1]).startsWith(e.n) || q[2] !== e.lv; }).map(() => e.n));
  push("  每一集都在任務查詢頁，名稱與等級相同（漏跑會紅）", !wrong.length, wrong.slice(0, 4).join("、"));
  push("  主線不混進來、一個任務只在一條故事裡", !eps.some(({ e }) => arr(e.i).some((i) => pos.has(i))) && at.size === eps.reduce((n, x) => n + arr(x.e.i).length, 0));
  const where = eps.filter(({ e }) => { const [id] = arr(e.i), a = det.get(id)?.a; return !!a !== !!e.at || a && (e.at[1] !== a[1] || e.at[2] !== a[2]); });
  push("  接取點的座標和任務查詢頁相同", !where.length, where.slice(0, 3).map((x) => x.e.n).join("、"));
  // 前置：任務查詢頁寫的每一個，都要在「上一集／p／a／r／主線」裡找得到
  const lost = [];
  for (const { s, e, i } of eps) for (const id of arr(e.i)) for (const p of det.get(id)?.p || []) {
    const t = at.get(p), inner = e.p || (i ? [i - 1] : []);
    if (pos.has(p) || !site.has(p)) continue;
    const ok = t ? (t.s === s ? t.i === i || inner.includes(t.i) : (e.a || []).some(([k, n]) => k === t.s.id && n >= t.i + 1)) : (e.r || []).some((r) => r[0] === p) || s.e.some((x) => clean(site.get(p)[1]).startsWith(x.n));
    if (!ok) lost.push(e.n + " ← " + site.get(p)[1]);
  }
  push("前置一個都沒漏：同一條的、別條的、不在任何故事裡的", !lost.length, lost.slice(0, 4).join("；"));
  push("  前置都排在前面（照順序看不會卡住）", eps.every(({ e, i }) => (e.p || []).every((p) => p < i)));
  const loop = []; for (const s of DB.data) { const seen = new Set(), todo = [s.id]; while (todo.length) { for (const e of ST.get(todo.pop()).e) for (const [k] of e.a || []) { if (k === s.id) loop.push(s.n); else if (!seen.has(k)) { seen.add(k); todo.push(k); } } } }
  push("  兩條故事不會互相要求先看對方", !loop.length && eps.every(({ e }) => (e.a || []).every(([k, n]) => ST.has(k) && n >= 1 && n <= ST.get(k).e.length)), loop.join("、"));
  // 主線條件：藍色任務清單是另一支腳本算的
  const blue = new Map(J("blue-quests.json").data.map((o) => [o.id, o])), miss = eps.filter(({ s, e, i }) => arr(e.i).length === 1 && blue.has(e.i) && blue.get(e.i).m && !s.e.slice(0, i + 1).some((x) => x.m && pos.get(x.m) >= pos.get(blue.get(e.i).m))), n = eps.filter(({ e }) => blue.get(e.i)?.m).length;
  push("主線做到哪才能看：和藍色任務清單算的一樣", !miss.length && n > 200, miss.slice(0, 3).map((x) => x.e.n).join("、") || n + " 集");
  push("  故事的等級不低於它要的主線", DB.data.every((s) => s.lv >= (s.e[0].m ? MSQ[pos.get(s.e[0].m)].lv : 0)));
}
{
  // 收藏：鍵要是那本收藏頁真的有的格
  const file = { "ffxiv_minions_owned": ["minions.json", (x) => x.id], "ffxiv_mounts_owned": ["mounts.json"], "ffxiv_emotes_owned": ["emotes.json"], "ffxiv_orchestrion_owned": ["orchestrion.json"] }, won = DB.data.flatMap((s) => (s.w || []).map((w) => [s, w]));
  const wrong = won.filter(([, w]) => { const f = file[DB.cols[w[0]].sk]; if (!f) return false; const ids = J(f[0]).data; return !arr(w[1]).every((k) => ids.some((x) => String(x.id) === String(k).replace(/^\w+:/, "") || String(x.itemId) === String(k).replace(/^\w+:/, ""))); });
  push("會拿到的收藏：每一個都對得到收藏頁的格", won.length > 40 && !wrong.length && DB.cols.every((c) => existsSync(join(ROOT, c.p, "index.html")) && R(c.p + "index.html").includes("'" + c.sk + "'")), wrong.slice(0, 3).map(([, w]) => w[2]).join("、") || won.length + " 個、" + DB.cols.length + " 本");
  push("  那件東西真的是這條故事的任務給的", won.every(([s, w]) => DB.cols[w[0]].lb === "表情" || s.e.some((e) => arr(e.i).some((i) => (det.get(i)?.r || []).some((r) => r[1].endsWith(w[2]))))));
}
{
  const t = DB.data.map((s) => s.it || ""), no = DB.data.filter((s) => !s.it);
  push("④ 每條都有介紹，長度 18～75 字、句子寫完、不重複", !no.length && t.every((x) => x.length >= 18 && x.length <= 75 && /[。？]$/.test(x)) && new Set(t).size === t.length && Object.keys(INTROS).length === DB.data.length, no.map((s) => s.n).join("、") || t.filter((x) => x.length < 18 || x.length > 75).join("／") || `最短 ${Math.min(...t.map((x) => x.length))}、最長 ${Math.max(...t.map((x) => x.length))} 字`);
  push("  介紹不寫半形標點、沒有遊戲圖示的私用區字元", !t.some((x) => /[,;!?]/.test(x)) && !/[\uE000-\uF8FF]/.test(JSON.stringify(DB)));
}

// ── ② 頁面 ────────────────────────────────────────
const HTML = R("tools/side-stories/index.html").replace(/<script[^>]*src=[^>]*><\/script>/g, "").replace(/<link[^>]*>/g, "");
const LS = "ffxiv_blue_quests", END = String(MSQ.at(-1).id);
async function open(qs = "", ls = {}) {
  const vc = new VirtualConsole(), errs = [], toasts = [];
  vc.on("jsdomError", (e) => { if (!/scroll/.test(String(e.message))) errs.push(String(e.detail || e.message)); });
  const w = new JSDOM(HTML, { url: "https://x.test/tools/side-stories/" + qs, runScripts: "outside-only", virtualConsole: vc }).window;
  Object.entries(ls).forEach(([k, v]) => w.localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v)));
  w.fetch = async (u) => ({ ok: true, json: async () => J(u.split("/data/")[1]) });
  w.Toast = { show: (t) => toasts.push(t), action: (t, o) => toasts.push([t, o]) };
  w.Element.prototype.scrollIntoView = () => {}; w.scrollBy = () => {};
  w.eval(R("assets/js/zh-fold.js")); w.eval(R("assets/js/collection-owned.js")); w.eval(R("tools/side-stories/side-stories.js"));
  await sleep(40);
  const $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)];
  const p = { w, $, $$, errs, toasts, n: (s) => +$(`[data-st="${s}"] b`).textContent, on: (g) => $(`#${g} [aria-pressed="true"]`), saved: () => JSON.parse(w.localStorage.getItem(LS) || "null"),
    type: (t) => { $("#q").value = t; $("#q").dispatchEvent(new w.Event("input")); }, box: (id, i) => $(`#s${id} .e[data-i="${i}"] input`), ticks: (id) => $$(`#s${id} .e input`).map((x) => +x.checked).join("") };
  return p;
}
{
  const p = await open();
  push("沒設主線進度：看全部，並請人去設", !p.errs.length && p.on("states").dataset.st === "all" && /先告訴這一頁主線做到哪/.test(p.$("#msq").textContent) && p.n("all") === DB.data.length && p.$$(".s").length === 40, p.errs[0] || "");
  push("  打開不會寫進存檔；四種狀態加起來＝全部", p.saved() === null && ["now", "ing", "later", "done"].reduce((s, k) => s + p.n(k), 0) === DB.data.length);
  p.$("#more").click();
  push("  再顯示 40 條", p.$$(".s").length === 80);
  const e = await open("", { ffxiv_msq_at: END }), chain = DB.data.filter((s) => s.e[0].a);
  push("主線全破：還不能看的只剩要先看別條的", e.on("states").dataset.st === "now" && e.n("later") === chain.length, e.n("later") + " 條");
  const mid = MSQ.filter((q) => q.genre === 3).at(-1).id, a = await open("?st=later", { ffxiv_msq_at: String(mid) }), want = DB.data.filter((s) => s.e[0].m && pos.get(s.e[0].m) > pos.get(mid) || s.e[0].a);
  push("做到蒼天：還不能看的＝主線在那之後的", a.n("later") === want.length && a.$$(".s .cond").some((x) => /主線做完/.test(x.textContent)), a.n("later") + " 條");
}
{
  const s = DB.data.find((x) => x.e.length >= 6 && x.e.length < 12 && x.e.every((e) => !e.p && !e.a && !e.m && !Array.isArray(e.i))) || DB.data.find((x) => x.e.length >= 6 && x.e.slice(1).every((e) => !e.p && !e.a && !Array.isArray(e.i)) && !x.e[0].a);
  const p = await open("?id=" + s.e[3].i, { ffxiv_msq_at: END }), N = s.e.length;
  push("網址帶的是中間某一集的任務：打開那條故事", p.$(`#s${s.id} .eps`) && p.ticks(s.id).length === N && p.w.location.search.includes("id=" + s.id), s.n);
  p.box(s.id, 3).click();
  push("勾第 4 集：前面三集一起算看過，只存那一集", p.ticks(s.id) === "1111".padEnd(N, "0") && p.saved().join() === String(s.e[3].i), p.ticks(s.id));
  push("  說看到第 4 集、數量跟著變", /看到第 4 集，共/.test(p.$(`#s${s.id} .side`).textContent) && p.n("ing") === 1);
  p.box(s.id, 2).click();
  push("  取消第 3 集：退回到第 2 集，前面的還在", p.ticks(s.id) === "11".padEnd(N, "0") && p.saved().join() === String(s.e[1].i), p.ticks(s.id));
  p.box(s.id, 0).click();
  push("  取消第 1 集：整條沒看過", !p.ticks(s.id).includes("1") && p.saved().length === 0);
  p.$(`#s${s.id} [data-all]`).click();
  push("整條都看過了：全部勾起來、進看完了", !p.ticks(s.id).includes("0") && p.n("done") === 1 && !p.$(`#s${s.id} [data-all]`));
  p.toasts.at(-1)[1].onClick();
  push("  復原", p.saved().length === 0 && p.n("done") === 0);
  // 藍色任務清單共用同一份
  const b = R("tools/blue-quests/blue-quests.js");
  push("和藍色任務清單同一份存檔、同一種格式（數字）", b.includes("'" + LS + "'") && p.w.localStorage.getItem(LS) === "[]");
  p.w.localStorage.setItem(LS, JSON.stringify([s.e[1].i, 1])); p.w.dispatchEvent(new p.w.StorageEvent("storage", { key: LS }));
  push("  勾了之後狀態變了，打開的那條還留在清單裡，換一個狀態才拿掉", p.on("states").dataset.st === "now" && p.$(`#s${s.id} .eps`) !== null);
  push("  那邊勾了，這裡跟著變；不認得的任務留著不動", p.ticks(s.id) === "11".padEnd(N, "0") && (p.box(s.id, 2).click(), p.saved().includes(1)));
  const el = p.$("#s" + s.id); p.w.dispatchEvent(new p.w.StorageEvent("storage", { key: LS }));
  push("  什麼都沒變就不重畫（從任務詳情按上一頁回來，還在原來的位置）", p.$("#s" + s.id) === el);
}
{
  // 看過後面那條，前面那條一定也看過；在這裡不能取消
  const x = eps.find(({ e, i }) => e.a && i === 0), [k, n] = x.e.a[0], p = await open("?st=all&id=" + k, { ffxiv_msq_at: END, [LS]: [arr(x.e.i)[0]] }), box = p.box(k, n - 1);
  push("看過要先看別條的故事：那一條推成看過，而且不能在這裡取消", box.checked && box.disabled && /從別的紀錄推得/.test(box.closest(".e").textContent), x.s.n + " → " + ST.get(k).n);
  const q = await open("?st=later&id=" + x.s.id, { ffxiv_msq_at: END });
  q.$(`#s${x.s.id} [data-go]`).click();
  push("  還沒看：說得出先看哪一條，點了就過去", q.$(`#s${k} .eps`) !== null && q.$$(".eps").length === 1, ST.get(k).n);
  // 任一個就好的前置，不知道做了哪一個，不能推
  const y = eps.find(({ e }) => e.any && e.p?.length > 1);
  if (y) { const r = await open("?id=" + y.s.id, { ffxiv_msq_at: END, [LS]: [arr(y.e.i)[0]] }); push("  「任一個就好」的前置不推", y.e.p.every((i) => !r.box(y.s.id, i).checked), y.e.n); }
  const d = eps.find(({ e, i }) => i > 0 && (e.u || []).some((u) => u[0] === "duty")), dz = d.e.u.find((u) => u[0] === "duty"), r = await open("?st=all&id=" + d.s.id, { ffxiv_msq_at: END, ffxiv_duty_unlocked: [dz[2]] });
  push("隨機任務頁勾過的副本：開它的那一集算看過，不寫進存檔", r.box(d.s.id, d.i).checked && r.saved() === null, dz[1]);
}
{
  const p = await open("?st=x&k=y&s=z&id=abc", { [LS]: "{壞掉", ffxiv_msq_at: END });
  push("③ 存檔與網址壞掉：照常顯示、講出來", !p.errs.length && p.$$(".s").length > 0 && p.toasts.length === 1, p.toasts[0]);
  p.$(".s [data-open]").click(); p.$(".e input").click();
  push("  勾選不會覆蓋壞掉的存檔，畫面也退回沒勾", p.w.localStorage.getItem(LS) === "{壞掉" && p.toasts.length === 2 && !p.$(".e input").checked);
}
{
  const s = DB.data.find((x) => x.w?.length && !Array.isArray(x.w[0][1])), w = s.w[0], c = DB.cols[w[0]], num = /^\d+$/.test(w[1]);
  const p = await open("?st=all&miss=1", { ffxiv_msq_at: END }), n = p.n("all");
  push("只看有我還沒拿到的收藏", n === DB.data.filter((x) => x.w).length && p.$("#miss").getAttribute("aria-pressed") === "true", n + " 條");
  const own = {}; for (const x of s.w) (own[DB.cols[x[0]].sk] ??= []).push(num ? +arr(x[1])[0] : arr(x[1])[0]);
  const q = await open("?st=all&miss=1", { ffxiv_msq_at: END, ...own }), all = await open("?st=all&id=" + s.id, { ffxiv_msq_at: END, ...own });
  push("  這條的都有了就不列，展開看得到「已有」", q.n("all") === n - 1 && /✓ 已有/.test(all.$(`#s${s.id} .won`).textContent), s.n + "：" + c.lb + " " + w[2]);
}
{
  const p = await open("?st=all", { ffxiv_msq_at: END }), names = () => p.$$(".s h3").map((x) => x.textContent), s = ST.get(67298);
  p.type("多米尼亚克"); push("搜尋人名、打簡體也找得到", names().includes(s.n), names().join("、"));
  p.type(s.e[5].n); push("  搜尋某一集的名稱，找到它在哪條故事", names().includes(s.n));
  p.type("沒有這種故事"); push("  找不到就說找不到", /找不到符合的故事/.test(p.$("#out").textContent) && p.w.location.search.includes("q="));
  p.type("");
  p.$('[data-k="relic"]').click(); push("種類、排序", p.$$(".s").length === DB.data.filter((x) => x.k === "relic").length && p.w.location.search.includes("k=relic"));
  p.$('[data-k=""]').click(); p.$("#sort").value = "long"; p.$("#sort").dispatchEvent(new p.w.Event("change"));
  const len = p.$$(".s").map((x) => ST.get(+x.dataset.id).e.length); push("  集數多的在前", len.length === 40 && len.every((v, i) => !i || v <= len[i - 1]) && len[0] === Math.max(...DB.data.map((x) => x.e.length)), len.slice(0, 5).join("、"));
  const seen = new Set(); let twice = false, prev = 0; for (let i = 0; i < 12; i++) { p.$("#pick").click(); const id = +p.$(".eps").closest(".s").dataset.id; if (id === prev) twice = true; prev = id; seen.add(id); }
  push("隨便挑一條：每次都打開一條可以開始的、不會連續同一條", !twice && seen.size > 3 && p.$$(".eps").length === 1);
}
{
  const js = R("tools/side-stories/side-stories.js");
  push("讀的存檔鍵是那三頁真的在寫的", /var LS = 'ffxiv_msq_at'/.test(R("tools/msq/index.html")) && /var LS = 'ffxiv_duty_unlocked'/.test(R("tools/roulettes/roulettes.js")) && /storageKey: 'ffxiv_aether_currents_unlocked'/.test(R("tools/aether-currents/index.html")) && ["ffxiv_msq_at", "ffxiv_duty_unlocked", "ffxiv_aether_currents_unlocked"].every((k) => js.includes(k)));
  push("nav.js 與首頁都登記", /tools\/side-stories\//.test(R("assets/js/nav.js")) && /href="tools\/side-stories\/"[^>]*data-added="\d{4}-\d\d-\d\d"/.test(R("index.html")));
  push("  頁面上寫的條數＝資料", [R("tools/side-stories/index.html"), R("index.html")].every((t) => (t.match(/(\d+) 條故事/g) || []).every((x) => parseInt(x) === DB.data.length)) && /\d+ 條故事/.test(R("index.html")), DB.data.length + " 條");
}
console.log(`\n${total - bad}/${total} 通過`);
process.exit(bad ? 1 : 0);
