// 「頁跟頁互相連」回歸 — 改完 assets/js/cross-links.js、scripts/build-cross-links.mjs、任何一頁的網址參數，或重建那些頁的資料後必跑。
//
// 會壞在哪：① 對照表過期（重建了傢俱卻沒重跑 build-cross-links），連結安靜地少掉或連到查不到的東西
//          ② 建置端與前端的位元順序不一致，「傢俱圖鑑」連到 NPC 服裝 ③ 目的頁改了參數名，點過去變成首頁
// 真的打開目的頁看得到東西，用 check-interactions.mjs 之外的一次性抽查做過（12-26，120 條）；這裡驗的是規則。
//
// 執行：node scripts/validate-cross-links.mjs

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM, VirtualConsole } from "./lib/jsdom.mjs";
import { ITEM_BITS, MAP_BITS, buildLinks, enc } from "./build-cross-links.mjs";
import { PAGES, pageOf, PRESETS } from "../tools/now/reset-clock.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), ".."), read = (f) => readFileSync(join(ROOT, f), "utf8"), J = (f) => JSON.parse(read("data/" + f));
const results = [], push = (n, ok, d = "") => results.push([n, !!ok, d]);

// ── ① 對照表沒有過期 ─────────────────────────────────
const now = buildLinks(), file = { map: J("links-map.json"), item: J("links-item.json"), quest: J("links-quest.json") };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), how = "漏跑 node scripts/build-cross-links.mjs --apply";
push("① 地圖對照表＝各頁現在的資料", same(enc(now.maps), file.map.d), same(enc(now.maps), file.map.d) ? `${now.maps.size} 張` : how);
push("  物品對照表＝各頁現在的資料", same(enc(now.items), file.item.d), same(enc(now.items), file.item.d) ? `${now.items.size} 件` : how);
push("  任務對照表＝各頁現在的資料", same(now.quests, file.quest.data), same(now.quests, file.quest.data) ? `${Object.keys(now.quests).length} 個` : how);

// ── ② 前端元件 ───────────────────────────────────────
const dom = new JSDOM('<!DOCTYPE html><head></head><body><div id="a"></div></body>', { url: "https://seagod99.github.io/tools/zone/", runScripts: "outside-only", virtualConsole: new VirtualConsole() });
const w = dom.window, fetched = [];
w.fetch = (u) => { const f = String(u).split("/data/")[1]; fetched.push(f); return Promise.resolve({ ok: true, json: () => Promise.resolve(J(f)) }); };
Object.defineProperty(w.document, "currentScript", { value: { src: "https://seagod99.github.io/assets/js/cross-links.js" }, configurable: true });
w.eval(read("assets/js/cross-links.js"));
const tick = (n = 30) => new Promise((r) => setTimeout(r, n)), CL = w.CrossLinks, host = w.document.getElementById("a");
push("② 位元順序與建置端一致", same(CL.MAP.map((x) => x[0]), MAP_BITS) && same(CL.ITEM.map((x) => x[0]), ITEM_BITS));
push("  畫面上沒有要連的東西就不載對照表", !fetched.length);

host.innerHTML = '<nav class="xl" data-xl="map" data-id="4" data-here="zone shops"></nav>'; await tick();
const nav = host.querySelector("nav"), texts = () => [...host.querySelectorAll("nav.xl a")].map((a) => a.textContent.replace(/^\S+\s/, ""));
push("  補上這張地圖的其他頁，不連回自己", same(texts(), ["小地名與傳送點", "狩獵目標", "FATE", "天氣", "怪物"]), texts().join("、"));
push("  只載了用到的那一份", same(fetched, ["links-map.json"]), fetched.join());
push("  連結從網站根目錄算（哪一層的頁都對）", [...nav.querySelectorAll("a")].every((a) => a.getAttribute("href").startsWith("https://seagod99.github.io/tools/")));
nav.setAttribute("data-id", "2"); await tick();
push("  只換 data-id 也會跟著換", !texts().includes("狩獵目標") && texts().includes("小地名與傳送點"), texts().join("、"));
nav.setAttribute("data-id", "999999"); await tick();
push("  沒有任何一頁有的時候整條收起來", nav.hidden && !nav.innerHTML);
host.innerHTML = '<nav class="xl" data-xl="item" data-id="46253" data-name="椒麻鰻魚 &amp; 測試"></nav>'; await tick();
push("  名稱要編碼", /n=%E6%A4%92%E9%BA%BB%E9%B0%BB%E9%AD%9A%20%26%20/.test(host.innerHTML), host.querySelector("a")?.getAttribute("href").slice(-40));
host.innerHTML = '<nav class="xl" data-xl="quest" data-id="65713" data-name="如何加入劍術士行會"></nav>'; await tick();
push("  任務：藍色任務、職業任務、解鎖了什麼", same(texts(), ["藍色任務清單", "職業任務進度", "解鎖了什麼"]), texts().join("、"));
host.innerHTML = '<nav class="xl" data-xl="quest" data-id="67300" data-name="x"></nav>'; await tick();
push("  任務：支線故事裡的某一集連到那條故事", texts().includes("在哪條支線故事裡") && /side-stories\/\?id=67300$/.test([...host.querySelectorAll("a")].find((a) => /支線/.test(a.textContent))?.getAttribute("href") || ""), texts().join("、"));

// 清單每一列用的精簡版
host.innerHTML = '<div class="xl xl-s" data-xl="item" data-id="47163" data-here="gear" data-name="金拇指手鋸"></div>'; await tick();
const row = host.firstElementChild;
push("  精簡版：字短、沒有圖示、不是導覽區（一頁幾十列）", [...row.querySelectorAll("a")].map((a) => a.textContent).includes("放進配裝") && !row.querySelector("span") && row.getAttribute("role") === "group" && row.getAttribute("aria-label") === "金拇指手鋸在其他頁", row.textContent);
host.innerHTML = '<nav class="xl" data-xl="job" data-id="" data-here="gear"></nav>'; await tick();
push("  還沒選職業時收起來", host.firstElementChild.hidden);

// ── ③ 「這個職業」：每一條都要是目的頁真的有的職業 ───────────
{
  const lvIdx = J("leveling-gear/_index.json").jobs, codex = new Set(J("action-codex/_index.json").jobs.map((j) => j.name)), names = new Map(lvIdx.map((j) => [j.job, j.name]));
  const T = {}; new Function("window", read("assets/js/official-terms.js"))(T);
  // 頁面用的是共用的職業分組；只列戰鬥職業的頁自己切前幾組
  const pick = (f) => { const cut = /jobGroups\.slice\((\d), (\d)\)/.exec(read(f)); return new Set(T.OfficialTerms.jobGroups.slice(...(cut ? [+cut[1], +cut[2]] : [0])).flatMap((g) => g[1])); };
  const ok = {
    "tools/leveling-gear/": (p) => names.has(p.get("job")), "tools/gear-finder/": ((s) => (p) => s.has(p.get("j")))(pick("tools/gear-finder/gear-finder.js")),
    "tools/tome-plan/": ((s) => (p) => s.has(p.get("j")))(pick("tools/tome-plan/tome-plan.js")), "tools/job-quests/": ((s) => (p) => s.has(p.get("j")))(new Set(J("job-quests.json").jobs.map((j) => j.a))),
    "tools/action-codex/": (p) => codex.has(p.get("job")), "tools/crafting-log/": ((s) => (p) => s.has(+p.get("job")))(new Set(J("crafting-log/_index.json").jobs.map((j) => +(j.id ?? j[0])))),
    "tools/leves/": ((s) => (p) => s.has(p.get("job")))(new Set(J("craft-leves.json").data.map((l) => l.job))), "tools/crafter-leveling/": (p) => /^(CRP|BSM|ARM|GSM|LTW|WVR|ALC|CUL)$/.test(p.get("job")) && +p.get("lv") > 0, "tools/cosmic-tools/": ((s) => (p) => s.has(p.get("job")))(new Set(J("cosmic-tools.json").jobs.map((j) => j[0]))), "tools/gathering-bonus/": (p) => /^[01]$/.test(p.get("j")) && /^(50|60|70|80|90|100)$/.test(p.get("lv")), "tools/gear-calc/": (p) => +p.get("j") >= 0 && +p.get("j") <= 10,
    "tools/hotbar/": ((s) => (p) => s.has(p.get("job")))(new Set(Object.keys(J("hotbar.json").jobs))),
  };
  const wrong = [], count = {};
  for (const { job, name } of lvIdx) { const l = CL.linksOf("job", job, name, "", "73"); count[job] = l.length; for (const [, , u] of l) { const [dir, qs] = u.split("?"); if (!ok[dir] || !ok[dir](new URLSearchParams(qs))) wrong.push(job + " " + u); } }
  push("③ 43 個職業的每一條連結，目的頁都認得", !wrong.length && lvIdx.every((j) => count[j.job] >= 1), wrong.slice(0, 4).join("；") || `騎士 ${count.PLD}、木工師 ${count.CRP}、採掘師 ${count.MIN}、漁師 ${count.FSH} 條`);
  const to = (job, dir) => CL.linksOf("job", job, names.get(job), "", "").map((x) => x[2]).find((u) => u.startsWith(dir)) || "";
  const calc = read("tools/gear-calc/gear-calc.js").match(/var JOBS = \[([^\]]+)\]/)[1].replace(/'/g, "").split(", "), abbr = read("tools/gear-calc/gear-calc.js").match(/var ABBR = \[([^\]]+)\]/)[1].replace(/'/g, "").split(", ");
  push("  配裝計算的職業序對得上名稱", abbr.length === 11 && abbr.every((a, i) => names.get(a) === calc[i] && to(a, "tools/gear-calc/").endsWith("?j=" + i)), calc.join("、"));
  push("  基礎職業連到轉職後的；50 級前不提神典石", to("GLA", "tools/gear-finder/").endsWith("j=PLD") && to("ACN", "tools/job-quests/").endsWith("j=SMN") && !CL.linksOf("job", "PLD", "騎士", "", "30").some((x) => /tome-plan/.test(x[2])));
}

// ── ④ 目的頁真的讀那個參數 ────────────────────────────
const srcOf = (dir) => readdirSync(join(ROOT, dir)).filter((f) => /\.(js|html)$/.test(f)).map((f) => read(dir + f)).join("\n");
const bad = [];
for (const u of [...CL.MAP.map((x) => x[3](4)), ...CL.ITEM.map((x) => x[3](1, "名")), ...CL.JOB.flatMap((x) => ["PLD", "CRP", "MIN"].map((a) => x[3](a, "名", "80"))).filter(Boolean), "tools/blue-quests/?st=all&q=x", "tools/side-stories/?id=67298", "tools/job-quests/?j=PLD", "tools/unlock-index/?id=sys%3Ax"]) {
  const [dir, qs] = u.split("?");
  if (!existsSync(join(ROOT, dir, "index.html"))) { bad.push(dir + " 不存在"); continue; }
  const s = srcOf(dir);
  for (const k of new URLSearchParams(qs).keys()) if (!new RegExp(`(?:get|has|g|P\\.get|r)\\(['"]${k}['"]\\)`).test(s)) bad.push(`${dir} 沒有讀 ?${k}=`);
}
push("④ 每一種連結的參數，目的頁都真的讀", !bad.length, bad.join("；"));

// ── ⑤ 頁面有接上 ─────────────────────────────────────
const USE = { zone: "map", places: "map", hunts: "map", fates: "map", "npc-shops": "map", weather: "map", "aether-currents": "map", market: "item", "look-alikes": "item", furniture: "item", "gear-finder": "item", "leveling-gear": "item", "tome-plan": "item", "gear-calc": "item", "npc-outfits": "item", "weapon-gallery": "item", "house-gallery": "item", bestiary: "map", "photo-time": "map", "quest-finder": "quest" };
const off = Object.entries(USE).filter(([p, k]) => { const s = srcOf(`tools/${p}/`); return !s.includes(`data-xl="${k}"`) || !s.includes("../../assets/js/cross-links.js"); }).map((x) => x[0]);
push(`⑤ ${Object.keys(USE).length} 頁都放了連結區，也載了元件`, !off.length, off.join("、"));

push("  四個裝備頁、兩個製作練級頁都有「這個職業」", ["gear-finder", "leveling-gear", "tome-plan", "gear-calc", "crafter-leveling", "leves"].every((p) => /data-xl="job"/.test(srcOf(`tools/${p}/`))));

// ── ⑥ 例行清單 → 工具頁 ───────────────────────────────
push("⑥ 例行清單對應的頁都存在", PAGES.every(([, p]) => existsSync(join(ROOT, p.split("?")[0], "index.html"))), `${PAGES.length} 條`);
push("  內建建議裡站上有工具的都連得到", ["隨機任務獎勵", "仙人微彩", "部族每日任務", "天書奇談"].every((n) => PRESETS.some((p) => p.name === n) && pageOf(n)) && pageOf("洗衣服") === "" && pageOf("時尚品鑑") === "tools/fashion-report/");

for (const [n, ok, d] of results) console.log(`${ok ? "✓" : "✗"} ${n}${d ? (ok ? `（${d}）` : `：${d}`) : ""}`);
const fail = results.filter((r) => !r[1]).length;
console.log(`\n${results.length - fail}/${results.length} 通過`);
process.exit(fail ? 1 : 0);
