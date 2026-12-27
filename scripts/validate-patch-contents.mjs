// 改版內容一覽回歸 — 改完 tools/patch-contents/、build-patch-contents.mjs，或重建 items／各收藏庫／dungeons／fishes／achievements／recipes 後必跑。
//
// 需要 jsdom：npm i jsdom --no-save
// 執行（repo 根目錄）：node scripts/validate-patch-contents.mjs

import { JSDOM, VirtualConsole } from "./lib/jsdom.mjs";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { pnum } from "./lib/tw-releases.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const R = (f) => readFileSync(join(ROOT, f), "utf8");
const J = (f) => JSON.parse(R("data/" + f));
const results = [];
const push = (n, ok, d = "") => results.push([n, ok, d]);
const IX = J("patch-contents/_index.json"), GP = J("_meta.json").gamePatch, V = (v) => J(`patch-contents/${v}.json`), same = (a, b) => pnum(a) === pnum(b);

// ── ① 資料 ────────────────────────────────────────
{
  push("最新的是台服現在的版本、沒有更新的（漏跑會紅）", IX.patch === GP && IX.versions[0][0] === GP && IX.versions.every((x) => pnum(x[0]) <= pnum(GP)), IX.versions.slice(0, 3).map((x) => x[0]).join());
  push("一個版本一個檔", readdirSync(join(ROOT, "data/patch-contents")).length === IX.versions.length + 1);
  const files = IX.versions.map((x) => [x, V(x[0])]);
  push("索引的件數＝檔案裡的件數", files.every(([[, n], d]) => (n.duty || 0) === d.duty.length && Object.entries(d.shelf).every(([k, l]) => n[k] === l.length) && Object.entries(d.item).every(([g, b]) => n[g] === Object.values(b).reduce((s, l) => s + l.length, 0))));
  // 拿來源重算，逐版比
  for (const [k, db, name] of [["mounts", "mounts", "坐騎"], ["minions", "minions", "寵物"], ["orchestrion", "orchestrion", "樂譜"], ["achievements", "achievements", "成就"], ["fishes", "fishes", "魚"]]) {
    const src = J(db + ".json").data.filter((e) => e.patch != null && pnum(e.patch) <= pnum(GP)), bad = IX.versions.filter(([v, n]) => (n[k] || 0) !== src.filter((e) => same(e.patch, v)).length);
    push("  " + name + "逐版件數＝資料庫", !bad.length, bad.slice(0, 3).map((x) => x[0]).join() || src.length + " 個");
  }
  const items = J("items.json").data.filter((i) => i.patch && pnum(i.patch) <= pnum(GP)), seen = new Map();
  files.forEach(([[v], d]) => Object.values(d.item).forEach((b) => Object.values(b).forEach((l) => l.forEach((x) => seen.set(x[0], v)))));
  push("道具都列在自己的版本、不重複", items.every((i) => !seen.has(i.id) || same(seen.get(i.id), i.patch)) && [...seen.keys()].length === files.reduce((s, [, d]) => s + Object.values(d.item).reduce((t, b) => t + Object.values(b).flat().length, 0), 0), seen.size + " 件");
  // 沒列進道具的，要嘛是收藏品的解鎖道具，要嘛沒台服名
  const own = J("collection-items.json"), ownIds = new Set(Object.keys(own.items || own.data || {}).map(Number)), fish = new Set(J("fishes.json").data.map((f) => f.itemId)), lost = items.filter((i) => !seen.has(i.id) && !ownIds.has(i.id) && !fish.has(i.id) && /[一-鿿]/.test(i.name) && i.category !== "停止流通道具");
  push("  沒漏掉的", lost.length === 0, lost.slice(0, 5).map((i) => i.name + i.patch).join("、"));
  const src = { "blue-magic": "collections/blue-magic/index.html", fishes: "tools/fishing/index.html", achievements: "collections/achievements/index.html" };
  push("收藏的存檔鍵與各頁原始碼相同", Object.entries(src).every(([k, f]) => R(f).includes(`'${IX.shelves[k][2]}'`)), Object.keys(src).map((k) => IX.shelves[k][2]).join("、"));
}

// ── ② 頁面 ────────────────────────────────────────
const HTML = R("tools/patch-contents/index.html").replace(/<script[^>]*src=[^>]*><\/script>/g, "").replace(/<link[^>]*>/g, "");
async function open(ls = {}, qs = "", fail = () => false) {
  const vc = new VirtualConsole(), errs = [];
  vc.on("jsdomError", (e) => errs.push(String(e.detail || e.message)));
  const dom = new JSDOM(HTML, { url: "https://x.test/tools/patch-contents/" + qs, runScripts: "outside-only", virtualConsole: vc }), w = dom.window;
  for (const [k, v] of Object.entries(ls)) w.localStorage.setItem(k, v);
  w.fetch = async (u) => (fail(u) ? { ok: false, status: 404 } : { ok: true, json: async () => J(u.split("/data/")[1]) });
  w.eval(R("assets/js/official-terms.js")); w.eval(R("assets/js/collection-owned.js")); w.eval(R("tools/patch-contents/patch-contents.js"));
  const $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)], wait = () => new Promise((r) => setTimeout(r, 40));
  await wait();
  return { w, $, $$, errs, wait, sec: (k) => w.document.getElementById("s-" + k), out: () => $("#out").textContent };
}
{
  const m = V(GP).shelf.minions, p = await open({ ffxiv_minions_owned: `[${m[0][2]}]` });
  push("開頁就是最新版", !p.errs.length && p.$('#pick [aria-pressed="true"]').textContent === GP && p.w.location.search === "", p.errs[0] || "");
  push("  寵物的進度認得（那頁存的是數字）", new RegExp(`你有 1`).test(p.sec("minions").textContent) && p.sec("minions").querySelectorAll(".on").length === 1);
  p.$("#miss").checked = true; p.$("#miss").dispatchEvent(new p.w.Event("change"));
  push("  只列還沒有的", p.sec("minions").querySelectorAll("li").length === m.length - 1 && p.w.location.search === "?miss=1");
  push("  版本清單照資料片分組", p.$$("#ver optgroup").length >= 6 && p.$$("#ver optgroup").every((o) => /[一-鿿]/.test(o.label)), p.$$("#ver optgroup").map((o) => o.label).join("、"));
  const d = p.$('[data-d^="武器|"]'); push("裝備先收著，展開才畫", d.querySelectorAll("li").length === 0); d.open = true; await p.wait();
  push("  展開的件數＝標的件數", d.querySelectorAll("li").length === parseInt(d.querySelector("summary span").textContent), d.querySelector("summary").textContent);
  p.$("#ver").value = "7.25"; p.$("#ver").dispatchEvent(new p.w.Event("change", { bubbles: true })); await p.wait();
  push("換版本", /v=7\.25/.test(p.w.location.search) && p.sec("duty").querySelectorAll("li").length === V("7.25").duty.length);
}
{
  const full = V(GP).shelf.mounts, p = await open({ ffxiv_mounts_owned: JSON.stringify(full.map((e) => e[2])) }, "?miss=1");
  push("整類都有了：講出來", /這一版的都有了/.test(p.sec("mounts").textContent));
  const q = await open({}, "?v=9.9"); push("網址亂打：退回最新版", !q.errs.length && q.$('#pick [aria-pressed="true"]').textContent === GP);
  const r = await open({}, "?v=2.0", (u) => /2\.0\.json/.test(u)); push("那一版讀不到要講出來", /讀不到/.test(r.out()));
  const s = await open({}, "?v=2.0"), n = V("2.0").shelf.achievements.length; push("太多的先列一部分", s.sec("achievements").querySelectorAll("li").length === 60 && s.sec("achievements").querySelector("[data-all]").textContent.includes(n));
  s.sec("achievements").querySelector("[data-all]").click(); push("  全部列出", s.sec("achievements").querySelectorAll("li").length === n);
  push("nav.js 與首頁都登記", /tools\/patch-contents\//.test(R("assets/js/nav.js")) && /href="tools\/patch-contents\/"[^>]*data-added="\d{4}-\d\d-\d\d"/.test(R("index.html")));
}

let fail = 0;
for (const [n, ok, d] of results) { if (!ok) fail++; console.log(`${ok ? "✓" : "✗"} ${n}${d ? "　" + d : ""}`); }
console.log(`\n${results.length - fail}/${results.length} 通過`);
process.exit(fail ? 1 : 0);
