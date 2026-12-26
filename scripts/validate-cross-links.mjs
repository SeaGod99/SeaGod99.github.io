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
import { JSDOM, VirtualConsole } from "jsdom";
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
push("  補上這張地圖的其他頁，不連回自己", same(texts(), ["小地名與傳送點", "狩獵目標", "FATE", "天氣"]), texts().join("、"));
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

// ── ③ 目的頁真的讀那個參數 ────────────────────────────
const srcOf = (dir) => readdirSync(join(ROOT, dir)).filter((f) => /\.(js|html)$/.test(f)).map((f) => read(dir + f)).join("\n");
const bad = [];
for (const u of [...CL.MAP.map((x) => x[3](4)), ...CL.ITEM.map((x) => x[3](1, "名")), "tools/blue-quests/?st=all&q=x", "tools/job-quests/?j=PLD", "tools/unlock-index/?id=sys%3Ax"]) {
  const [dir, qs] = u.split("?");
  if (!existsSync(join(ROOT, dir, "index.html"))) { bad.push(dir + " 不存在"); continue; }
  const s = srcOf(dir);
  for (const k of new URLSearchParams(qs).keys()) if (!new RegExp(`(?:get|has|g|P\\.get|r)\\(['"]${k}['"]\\)`).test(s)) bad.push(`${dir} 沒有讀 ?${k}=`);
}
push("③ 每一種連結的參數，目的頁都真的讀", !bad.length, bad.join("；"));

// ── ④ 頁面有接上 ─────────────────────────────────────
const USE = { zone: "map", places: "map", hunts: "map", fates: "map", "npc-shops": "map", weather: "map", "aether-currents": "map", market: "item", "look-alikes": "item", furniture: "item", "quest-finder": "quest" };
const off = Object.entries(USE).filter(([p, k]) => { const s = srcOf(`tools/${p}/`); return !s.includes(`data-xl="${k}"`) || !s.includes("../../assets/js/cross-links.js"); }).map((x) => x[0]);
push(`④ ${Object.keys(USE).length} 頁都放了連結區，也載了元件`, !off.length, off.join("、"));

// ── ⑤ 例行清單 → 工具頁 ───────────────────────────────
push("⑤ 例行清單對應的頁都存在", PAGES.every(([, p]) => existsSync(join(ROOT, p.split("?")[0], "index.html"))), `${PAGES.length} 條`);
push("  內建建議裡站上有工具的都連得到", ["隨機任務獎勵", "仙人微彩", "部族每日任務", "天書奇談"].every((n) => PRESETS.some((p) => p.name === n) && pageOf(n)) && pageOf("洗衣服") === "" && pageOf("時尚品鑑") === "tools/fashion-report/");

for (const [n, ok, d] of results) console.log(`${ok ? "✓" : "✗"} ${n}${d ? (ok ? `（${d}）` : `：${d}`) : ""}`);
const fail = results.filter((r) => !r[1]).length;
console.log(`\n${results.length - fail}/${results.length} 通過`);
process.exit(fail ? 1 : 0);
