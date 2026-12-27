// 文字指令辭典回歸 — 改完 tools/text-commands/、data/text-commands.json 或 build-text-commands.mjs 必跑。
//
// 最重要的是「說明洗乾淨、而且沒有洗掉東西」：客戶端原文夾著顏色碼、手把圖示、依平台不同的兩種寫法，
// 洗壞了畫面上看起來仍是一段正常的中文。
//
// 需要 jsdom：npm i jsdom --no-save
// 執行（repo 根目錄）：node scripts/validate-text-commands.mjs

import { JSDOM, VirtualConsole } from "./lib/jsdom.mjs";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCsv } from "./lib/tc-datamining.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const R = (f) => readFileSync(join(ROOT, f), "utf8");
const J = (f) => JSON.parse(R("data/" + f));
const results = [];
const push = (n, ok, d = "") => results.push([n, ok, d]);
const DB = J("text-commands.json"), D = DB.data, EMOTE = DB.cats.length - 1;
const cmd = (en) => D.find((r) => r[2][2] === en);

// ── ① 資料 ────────────────────────────────────────
{
  push("指令 480 個以上、每一類都有東西", D.length >= 480 && DB.cats.every((c, i) => D.some((r) => r[1] === i)) && DB.patch === J("_meta.json").gamePatch, D.length + " 個／" + DB.cats.length + " 類");
  const s = JSON.stringify(DB);
  push("  沒有殘留的標記、顏色碼、日文", !/F201|<\/?(If|Else|UI|Gui|Command)|[\u3041-\u3096\u30A1-\u30FA]/.test(s));
  push("  ⟦⟧ 成對", D.every((r) => (r[5].match(/⟦/g) || []).length === (r[5].match(/⟧/g) || []).length));
  push("  每個指令都有摘要、都以 / 開頭、英文指令不重複", D.every((r) => r[4] && r[2][0][0] === "/" && r[2][2][0] === "/") && new Set(D.map((r) => r[2][2])).size === D.length);
  const eq = (en, zh, short) => cmd(en)?.[2][0] === zh && (!short || cmd(en)[2].includes(short));
  push("  幾個常用的對得上", eq("/wait", "/等待") && eq("/action", "/技能", "/ac") && eq("/gearset", "/套裝", "/gs") && eq("/marking", "/標記", "/mk") && eq("/echo", "/默語"));
  push("  巨集專用／只能在對話欄輸入／已無法使用有標", cmd("/wait")[6] === 1 && cmd("/macrolock")[6] === 1 && cmd("/macrocancel")[6] === 2 && cmd("/itemsearch")[6] === 2 && cmd("/additionalaction")[6] === 3);
  push("  依平台不同的說明只留一種", cmd("/chatlog")[5].includes("⟦字體(fontsize) 訊息欄編號 數值⟧") && !cmd("/chatlog")[5].includes("⟦字體(fontsize) 數值⟧"));
  push("  十字快速鍵的按鈕換成看得懂的字", cmd("/crosshotbar")[5].includes("L2＋← … LDL(LD1)") && cmd("/crosshotbar")[5].includes("R2＋△ … RAU(RA2)"));
  const P = new Map(DB.pronouns.flat().map((p) => [p[1], p[0]]));
  push("代名詞中英對照", P.get("<t>") === "<目標>" && P.get("<me>") === "<自己>" && P.get("<mo>") === "<滑鼠>" && P.get("<hpp>") === "<剩餘HP>" && P.has("<wait.3>") && !P.has("<wait>"), P.size + " 組");
  const em = new Map(J("emotes.json").data.map((e) => [e.id, e])), gate = +DB.patch;
  const link = D.filter((r) => r[7]);
  push("表情連過去的都是台服已開放的，名稱或指令相同", link.length > 250 && link.every((r) => { const e = em.get(r[7]); return e && +e.patch <= gate && r[1] === EMOTE && ("/" + e.name === r[2][0] || [r[2][2], r[2][3]].includes(e.command)); }),
    link.length + " 個 " + link.filter((r) => { const e = em.get(r[7]); return !e || ("/" + e.name !== r[2][0] && ![r[2][2], r[2][3]].includes(e.command)); }).map((r) => r[2][2]).join("、"));
  const f = join(ROOT, "out_data", "cache", "tc-datamining", "TextCommand.csv");
  if (existsSync(f)) {
    // 逐個指令：原文去掉標記後的每一個中文字都還在（平台二選一、手把圖示除外）
    const rows = parseCsv(readFileSync(f, "utf8")), head = rows.findIndex((r) => r.includes("Command")), at = (n) => rows[head].indexOf(n);
    const src = new Map(rows.slice(head + 1).map((r) => [+r[0], r]));
    const han = (s) => s.replace(/[^\u4e00-\u9fff]/g, ""), bad = [];
    for (const r of D) {
      const x = src.get(r[0]); if (!x || /<If\(/.test(x[at("Description")])) continue;
      const o = x[at("Description")].replace(/<UI\w+>[^<]*<\/UI\w+>/g, "").replace(/^([^\r\n(]*)\([^)\r\n]*\)/, "$1");      // 第一行括號裡是簡寫，另外存
      const a = han(o), b = han(x[at("Alias")] + r[3] + r[4] + (r[5] === "*" ? DB.std : r[5]));
      if (a !== b) bad.push(r[2][2]);
    }
    push("  逐個核對客戶端原文：一個字都沒少", !bad.length, bad.length + " 個不同 " + bad.slice(0, 8).join(" "));
  } else push("  （沒有客戶端快取，略過逐字核對）", true);
}

// ── ② 頁面 ────────────────────────────────────────
const HTML = R("tools/text-commands/index.html").replace(/<script[^>]*src=[^>]*><\/script>/g, "").replace(/<link[^>]*>/g, "");
async function open(qs = "", clip = true) {
  const vc = new VirtualConsole(), errs = [], got = [], toasts = [];
  vc.on("jsdomError", (e) => errs.push(String(e.detail || e.message)));
  const w = new JSDOM(HTML, { url: "https://x.test/tools/text-commands/" + qs, runScripts: "outside-only", virtualConsole: vc }).window;
  w.fetch = async (u) => ({ ok: true, json: async () => J(u.split("/data/")[1]) });
  w.Toast = { show: (t) => toasts.push(t) };
  if (clip) Object.defineProperty(w.navigator, "clipboard", { value: { writeText: async (t) => { got.push(t); } } });
  w.eval(R("tools/text-commands/text-commands.js"));
  await new Promise((r) => setTimeout(r, 60));
  const $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)];
  const type = async (s) => { $("#q").value = s; $("#q").dispatchEvent(new w.Event("input")); await new Promise((r) => setTimeout(r, 160)); };
  return { w, $, $$, errs, got, toasts, type, wait: () => new Promise((r) => setTimeout(r, 20)) };
}
{
  const p = await open(), nonEmote = D.filter((r) => r[1] !== EMOTE).length;
  push("開頁沒有錯誤，表情以外的全部列出來", !p.errs.length && p.$$(".cmd").length === nonEmote && p.$("#stat").textContent.includes("另有 " + (D.length - nonEmote)), p.$("#stat").textContent + (p.errs[0] || ""));
  await p.type("/ac");
  push("打簡寫，那個指令排第一", p.$(".cmd .en").textContent.includes("/action"));
  await p.type("場地標記");
  push("  打中文也是", p.$(".cmd .zh").textContent === "/場地標記");
  await p.type("wait");
  push("  打 wait：指令與代名詞都找得到", p.$(".cmd .zh").textContent === "/等待" && p.$(".prs").textContent.includes("<wait.3>"));
  await p.type("跳舞");
  const cp = p.$(".cmd .cp"), name = p.$(".cmd .zh").textContent; cp.click(); await p.wait();
  push("複製的就是那一列的指令", p.got[0] === name && cp.textContent === "✓ 已複製", p.got[0]);
  await p.type("這個不存在");
  push("  找不到時講出來", p.$("#out").textContent.includes("沒有符合") && p.w.location.search.includes("q="));
}
{
  const id = cmd("/itemsort")[0], p = await open("?id=" + id);
  push("?id= 展開那一個並切到它的分類", p.$(`[data-id="${id}"] .bd`) && p.$$(".cmd").length === D.filter((r) => r[1] === cmd("/itemsort")[1]).length);
  const ex = p.$$(".ex code").map((e) => e.textContent);
  push("  範例裡的指令可以單獨複製", ex.includes("/道具整理 實行 主手") && p.$$(".ex .cp").length === ex.length, ex.length + " 行");
  p.$(`[data-id="${id}"] .tg`).click();
  push("  再按一次收起來、網址拿掉 id", !p.$(".bd") && !p.w.location.search.includes("id="));
  const dead = D.find((r) => r[6] === 3)[0], q = await open("?id=" + dead);
  push("  已無法使用的不給複製", !q.$(`[data-id="${dead}"] .cp`) && q.$(`[data-id="${dead}"]`).textContent.includes("已無法使用"));
}
{
  const p = await open("?c=p");
  push("代名詞分類", p.$$(".prs li").length === DB.pronouns.flat().length && !p.$(".cmd"));
  const li = p.$$(".prs li").find((l) => l.textContent.includes("<目標>")); li.querySelector(".cp").click(); await p.wait();
  push("  < > 有跳脫、複製的是原字", p.got[0] === "<目標>");
  const q = await open("?c=99", false), asked = []; q.w.prompt = (m, t) => { asked.push(m, t); }; q.w.document.execCommand = () => false; q.$(".cp").click(); await q.wait();
  push("不能用剪貼簿時跳出可以自己按 Ctrl+C 的視窗，不打 ✓", /Ctrl\+C/.test(asked[0]) && asked[1] === q.$(".cp").dataset.copy && q.$(".cp").textContent === "複製" && q.$('.chip[aria-pressed="true"]').dataset.c === "");
  const e = D.find((r) => r[7]), r = await open("?id=" + e[0]);
  push("表情連到收藏頁的那一格", r.$(".lk a").getAttribute("href") === "../../collections/emotes/?id=" + encodeURIComponent("id:" + e[7]));
}
push("nav.js 與首頁都登記", /tools\/text-commands\//.test(R("assets/js/nav.js")) && /href="tools\/text-commands\/"[^>]*data-added="\d{4}-\d\d-\d\d"/.test(R("index.html")));

let fail = 0;
for (const [n, ok, d] of results) { if (!ok) fail++; console.log(`${ok ? "✓" : "✗"} ${n}${d ? "　" + d : ""}`); }
console.log(`\n${results.length - fail}/${results.length} 通過`);
process.exit(fail ? 1 : 0);
