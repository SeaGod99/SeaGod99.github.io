// NPC 服裝查詢回歸 — 改完 tools/npc-outfits/、data/npc-outfits.json、build-npc-outfits.mjs 或 look-data.js 必跑。
//
// 最容易安靜出錯的是欄位錯一格（客戶端兩張表的欄名從 Visor 之後就錯開），錯了照樣有一堆裝備名：
// ① 以 NPC 命名的裝備，那個 NPC 身上要真的有（帕帕力莫 5 件、尤里安傑 3 件）
// ② 本機有客戶端快取時，14 個 NPC 的模型編號對 Garland Tools 獨立算的值
//
// 需要 jsdom：npm i jsdom --no-save
// 執行（repo 根目錄）：node scripts/validate-npc-outfits.mjs

import { JSDOM, VirtualConsole } from "./lib/jsdom.mjs";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const R = (f) => readFileSync(join(ROOT, f), "utf8");
const J = (f) => JSON.parse(R("data/" + f));
const results = [];
const push = (n, ok, d = "") => results.push([n, ok, d]);
const DB = J("npc-outfits.json"), items = new Map(J("items.json").data.map((i) => [i.id, i])), GP = J("_meta.json").gamePatch;
const w0 = {}; new Function("window", R("tools/look-alikes/look-data.js"))(w0);
const LD = w0.LookData.unpack(J("look-alikes.json"));
const npc = (n) => DB.npcs.find((x) => x[0] === n);
const pieces = (f) => { const o = []; for (let i = 0; i < f[3].length; i += 3) o.push([...DB.models[f[3][i]], f[3][i + 1], f[3][i + 2]]); return o; };

// ── ① 資料 ────────────────────────────────────────
{
  const wears = (n) => new Set(npc(n)[2].flatMap(pieces).filter((p) => p[1] === 0).flatMap((p) => LD.byId[p[2]].look.map((x) => x.name)));
  const P = ["帕帕力莫長袍", "帕帕力莫單片眼鏡", "帕帕力莫手鎧", "帕帕力莫束膝褲", "帕帕力莫狩獵靴"], U = ["尤里安傑手箍", "尤里安傑緊身褲", "尤里安傑戰靴"];
  push("以 NPC 命名的裝備，本人真的在穿", P.every((x) => wears("帕帕力莫").has(x)) && U.every((x) => wears("尤里安傑").has(x)));
  const f = npc("艾倫維爾")[2].map((x) => pieces(x).map((p) => items.get(p[2])?.name).join("、"));
  push("  艾倫維爾整套拾穗人", f.includes("拾穗人外套、拾穗人工作手套、拾穗人馬褲、拾穗人長靴"), f[1]);
  push("版本與 _meta 相同、沒有比台服新的（漏跑會紅）", DB.patch === GP && DB.patches.every((p) => !p || parseFloat(p) <= parseFloat(GP)), DB.patches.slice(-3).join());
  const bad = DB.models.filter((m) => m[1] < 2 && (!LD.byId[m[2]] || !items.has(m[2])));
  push("每一種模型的代表都在同外觀資料裡", !bad.length && DB.models.length > 4000, DB.models.length + " 種 " + bad.slice(0, 3).join(" "));
  const slot = { 頭: [3], 手: [5], 腿: [7, 18], 腳: [8], 耳: [9], 頸: [10], 腕: [11], 指: [12] }, KIND = { 頭: "頭部防具", 手: "手部防具", 腿: "腿部防具", 腳: "腳部防具", 耳: "耳飾", 頸: "項鍊", 腕: "手鐲", 指: "戒指", 身: "身體防具" };
  const wrong = DB.models.filter((m) => m[1] < 2 && KIND[DB.slots[m[0]]] && LD.byId[m[2]].shape.cat !== KIND[DB.slots[m[0]]]);
  push("  部位都對", !wrong.length && !!slot, wrong.slice(0, 3).map((m) => DB.slots[m[0]] + LD.byId[m[2]].name).join("、"));
  push("主要角色、地圖、染色、種族都查得到", DB.main.every(npc) && DB.npcs.every((n) => n[2].every((f) => DB.races[f[1] >> 1] && f[2].every((x, i) => i % 3 || DB.maps[x]) && pieces(f).every((p) => p.slice(-2).every((d) => !d || DB.stains[d])))));

  const C = join(ROOT, "out_data/cache/tc-datamining/");
  if (["ENpcBase", "NpcEquip", "Item"].every((x) => existsSync(C + x + ".csv"))) {
    const { loadTcSheet } = await import("./lib/tc-datamining.mjs"), T = (n) => loadTcSheet(n, { offline: true, keepUnnamed: true });
    const [B, Q, I, N] = await Promise.all(["ENpcBase", "NpcEquip", "Item", "ENpcResident"].map(T));
    // [NPC id, 頭, 身, 手, 腿, 腳]＝套號-花色，抄自 garlandtools.org 2026-12-26（當天抽 62 個全部相同）
    const G = [[1003976, "", "34-5", "", "28-50", "10-1"], [1000134, "19-11", "14-34", "11-64", "3-25", "9-153"], [1002645, "23-1", "10-24", "9-98", "6-103", "9-149"], [1006308, "23-2", "6-239", "9-100", "6-103", "9-149"], [1005410, "", "15-45", "3-77", "3-52", "3-77"],
      [1007748, "21-82", "6-13", "", "6-62", "21-1"], [1008797, "45-4", "45-4", "45-4", "1-57", "45-4"], [1006803, "46-1", "30-23", "3-6", "2-62", "35-34"], [1010286, "20-28", "38-23", "38-79", "38-52", "38-106"], [1014411, "", "20-41", "20-41", "1-1", "120-5"], [1011527, "65-1", "24-1", "24-1", "87-1", "87-1"]];
    const model = new Map(I.map((i) => [+i.id, i["Model{Main}"].split(",").map((x) => +x.trim()).slice(0, 2).join("-")])), res = [];
    for (const g of G) {
      const name = N.find((x) => +x.id === g[0]).Singular.trim();
      const ok = npc(name)?.[2].some((f) => { const by = pieces(f); return [0, 1, 2, 3, 4].every((s) => { const p = by.find((x) => x[0] === s); return !g[s + 1] ? !p : p && (p[1] !== 0 || model.get(p[2]) === g[s + 1]); }); });
      if (!ok) res.push(name);
    }
    push("對 Garland Tools：模型編號相同", !res.length && B.length > 50000 && Q.length > 2900, res.join("、") || G.length + " 個 NPC");
  }
}

// ── ② 頁面 ────────────────────────────────────────
const HTML = R("tools/npc-outfits/index.html").replace(/<script[^>]*src=[^>]*><\/script>/g, "").replace(/<link[^>]*>/g, "");
async function open(qs = "", market = async (s, ids) => ({ items: Object.fromEntries(ids.map((i) => [i, { nq: { minListing: { dc: { price: 100 } } } }])) })) {
  const vc = new VirtualConsole(), errs = [];
  vc.on("jsdomError", (e) => errs.push(String(e.detail || e.message)));
  const dom = new JSDOM(HTML, { url: "https://x.test/tools/npc-outfits/" + qs, runScripts: "outside-only", virtualConsole: vc }), w = dom.window;
  w.scrollTo = () => {};
  w.fetch = async (u) => ({ ok: true, json: async () => J(u.split("/data/")[1]) });
  w.eval(R("assets/js/universalis.js")); Object.assign(w.Universalis, { fetchAggregated: market });
  w.eval(R("tools/look-alikes/look-data.js")); w.eval(R("tools/npc-outfits/npc-outfits.js"));
  const $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)];
  for (let i = 0; i < 100 && $("#main").hidden; i++) await new Promise((r) => setTimeout(r, 20));
  return { w, $, $$, errs, out: () => $("#out").textContent, wait: () => new Promise((r) => setTimeout(r, 30)), set: (s, v, ev) => { const e = $(s); if (e.type === "checkbox") e.checked = v; else e.value = v; e.dispatchEvent(new w.Event(ev, { bubbles: true })); } };
}
const E = encodeURIComponent;
{
  const p = await open();
  push("開頁列主要角色，全是專用裝的講明", !p.errs.length && p.$$(".ls li").length === DB.main.length && p.$$('[data-n="水晶公"] .ic')[0].textContent.includes("NPC 專用"), p.errs[0] || "");
  p.$('[data-n="塔塔露"]').click();
  push("點角色：列出每一套、新的在前、網址可分享", p.$$(".fit").length === 12 && /全部列出（共 \d+ 套）/.test(p.out()) && p.w.location.search === "?n=" + E("塔塔露") && p.$(".fit header b").textContent === "6.28 版", p.w.location.search);
  p.$("#moreFit").click(); push("  全部列出", p.$$(".fit").length === npc("塔塔露")[2].length);
  push("  染色有名字和色塊", /鐵鏽紅/.test(p.out()) && p.$(".dy i").style.background !== "");
  p.$("#price").click(); push("  查市價時鈕會停用", p.$("#price").disabled); await p.wait();
  const s = p.$(".fit .sum").textContent.match(/買得到 (\d+) 件，合計 ([\d,]+) G/);
  push("  市價合計＝件數 × 單價", s && +s[2].replace(",", "") === s[1] * 100, s && s[0]);
  p.$("#back").click(); push("  回主要角色", p.$$(".ls li").length === DB.main.length && p.w.location.search === "");
}
{
  const p = await open("?q=" + E("拾穗人外套"));
  push("用裝備名搜：列出有人穿的裝備", p.$$("[data-item]").length >= 1 && /個 NPC/.test(p.$("[data-item]").textContent), p.$("[data-item]")?.textContent);
  p.$("[data-item]").click();
  push("  點下去列出誰在穿", /誰在穿 拾穗人外套/.test(p.out()) && p.$$(".ls li").some((x) => /艾倫維爾|拾穗人/.test(x.textContent)) && /\?item=\d+/.test(p.w.location.search));
  p.set("#q", "沒有這個人", "input"); push("  搜不到講得出來", /沒有名稱含「沒有這個人」/.test(p.out()));
}
{
  const p = await open("?m=25&full=1"); const n = p.$$(".ls li").length;
  push("地圖＋整套拿得到", n > 5 && /摩杜納/.test(p.$("h2").textContent) && p.$("#full").checked);
  p.set("#full", false, "change"); push("  拿掉條件會變多", +p.$("h2 span").textContent.replace(/\D/g, "") > n);
  const q = await open("?n=" + E("沒有") + "&item=abc&m=99999"); push("網址亂打：退回主要角色", !q.errs.length && q.$$(".ls li").length === DB.main.length);
  const r = await open("?n=" + E("塔塔露"), async () => null); r.$("#price").click(); await r.wait(); push("查價失敗要講出來", /連不上/.test(r.out()));
  push("講明只是長得一樣", /不代表 NPC 真的穿那一件/.test(R("tools/npc-outfits/index.html")));
  push("nav.js 與首頁都登記、同外觀頁連過來", /tools\/npc-outfits\//.test(R("assets/js/nav.js")) && /href="tools\/npc-outfits\/"[^>]*data-added="\d{4}-\d\d-\d\d"/.test(R("index.html")) && /data-xl="item"/.test(R("tools/look-alikes/look-alikes.js")) && /npc-outfits\/\?item=/.test(R("assets/js/cross-links.js")));
}

let fail = 0;
for (const [n, ok, d] of results) { if (!ok) fail++; console.log(`${ok ? "✓" : "✗"} ${n}${d ? "　" + d : ""}`); }
console.log(`\n${results.length - fail}/${results.length} 通過`);
process.exit(fail ? 1 : 0);
