// check-interactions.mjs — 每一頁把看得到的鈕、下拉選單、搜尋框都動過一遍，看有沒有溢出或程式錯誤
//
// validate-pages.mjs 只量「剛打開」的畫面；很多東西要操作之後才壞（12-26：幻巧拼圖標了一格就把手機畫面撐寬 60px，
// 一直沒人發現）。同一種鈕（class 相同）只按前 --per 個，不然清單頁會按到天荒地老。
// 唯讀：用全新的瀏覽器設定檔，confirm 一律回「取消」，外部網站全部擋掉（所以查不到價是正常的，那種錯誤不算）。
//
// 執行（repo 根目錄；約 1 分鐘）：
//   MSYS_NO_PATHCONV=1 node scripts/check-interactions.mjs
//   … --page market   只跑某頁　　--width 1280　換寬度（預設 360）　　--tabs 6　同時開幾個分頁　　--slot 1　兩種寬度要同時跑時各給一個　　--per 2
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile, stat, mkdtemp, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, extname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), ".."), argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const WIDTH = +arg("--width", 360), TABS = +arg("--tabs", 6), PER = +arg("--per", 2), ONLY = arg("--page", ""), SLOT = +arg("--slot", 0), PORT = 8921 + SLOT, CDP = 9341 + SLOT;
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".avif": "image/avif", ".woff2": "font/woff2" };
const server = createServer(async (q, r) => {
  let p = decodeURIComponent(q.url.split("?")[0]); if (p.endsWith("/")) p += "index.html";
  try { const f = join(ROOT, p); if ((await stat(f)).isDirectory()) throw 0; const b = await readFile(f); r.writeHead(200, { "Content-Type": MIME[extname(f)] || "application/octet-stream" }); r.end(b); } catch { r.writeHead(404).end(); }
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));

const nav = await readFile(join(ROOT, "assets/js/nav.js"), "utf8");
const TOOLS = new Function(nav.match(/var TOOLS = \[[\s\S]*?\n {2}\];/)[0] + "; return TOOLS;")();
const pages = ["/", ...TOOLS.filter((t) => t.p).map((t) => "/" + t.p)].filter((p) => p.includes(ONLY));

const edge = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe"].find(existsSync);
if (!edge) { console.error("找不到 Edge"); process.exit(2); }
const prof = await mkdtemp(join(tmpdir(), "sgt-act-"));
const proc = spawn(edge, ["--headless=new", "--disable-gpu", `--remote-debugging-port=${CDP}`, `--user-data-dir=${prof}`, "--no-first-run", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "about:blank"], { stdio: "ignore" });
const sleep = (n) => new Promise((r) => setTimeout(r, n));
for (let i = 0; i < 80; i++) { try { await fetch(`http://127.0.0.1:${CDP}/json/version`); break; } catch { await sleep(250); } }

// 頁面裡跑的那一段。window.__act 記做到第幾個——按到會換頁的鈕時，重新載入後從下一個接著做
const WALK = (from, per) => `(async () => {
  const wait = (n) => new Promise((r) => setTimeout(r, n)), de = document.documentElement, out = [];
  window.confirm = () => false; window.alert = () => {}; window.prompt = () => null; window.print = () => {}; window.open = () => null;
  const name = (e) => (e.getAttribute('aria-label') || e.textContent || e.id || e.className || '').toString().trim().replace(/\\s+/g, ' ').slice(0, 24);
  const widest = () => { let w = null, m = de.clientWidth + 1; for (const e of document.querySelectorAll('body *')) { const r = e.getBoundingClientRect(); if (r.width && r.right > m && getComputedStyle(e).position !== 'fixed') { m = r.right; w = e; } } return w ? w.tagName.toLowerCase() + '.' + String(w.className.baseVal ?? w.className).split(' ')[0] : ''; };
  let base = de.scrollWidth - de.clientWidth, n = 0;
  if (base > 0 && !${from}) out.push(['剛打開', base, widest()]);
  const seen = {}, did = new Set(), skip = /匯入|匯出|下載|安裝|綁定|備份|列印/;
  const next = () => [...document.querySelectorAll('main button, .container button, button, summary, [role=tab], [role=button], select, input[type=search], input[type=text], input[type=checkbox]')].find((e) => {
    if (did.has(e) || !e.getClientRects().length || e.disabled || e.closest('.sgt-theme, #sgt-theme-switch, .theme-switch, [data-theme-switch]')) return false;
    const k = e.tagName + '|' + String(e.className).replace(/\\b(on|active|open|is-\\w+|sel\\w*)\\b/g, '').trim() + '|' + (e.className ? '' : (e.id || (e.parentElement && e.parentElement.className)));
    if (skip.test(name(e)) || (seen[k] || 0) >= ${per}) return false;
    e.__k = k; return true;
  });
  const step = async (e, what, f) => {
    n++; if (n <= ${from}) return;
    sessionStorage.setItem('__act', n + '|' + what);
    f(); await wait(110);
    const o = de.scrollWidth - de.clientWidth;
    if (o > base) { out.push([what, o, widest()]); base = o; } else if (o < base) base = Math.max(0, o);
  };
  for (let i = 0; i < 90; i++) {
    const e = next(); if (!e) break;
    did.add(e); seen[e.__k] = (seen[e.__k] || 0) + 1;
    if (e.tagName === 'SELECT') {
      const orig = e.value, opts = [...e.options].map((x) => x.value), pick = [...new Set([opts[1], opts[opts.length - 1], orig])].filter((x) => x !== undefined);
      for (const v of pick) await step(e, '選單「' + name({ getAttribute: (a) => e.getAttribute(a), id: e.id, className: e.className, textContent: '' }) + '」', () => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); });
    } else if (e.tagName === 'INPUT' && e.type !== 'checkbox') {
      const orig = e.value;
      for (const v of ['水', '沒有這種東西的長長長長長長長長長長長長長長名字', orig]) await step(e, '輸入「' + v.slice(0, 6) + '」', () => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); });
      await wait(250);
    } else await step(e, name(e), () => e.click());
  }
  await wait(300);
  const o = de.scrollWidth - de.clientWidth; if (o > base) out.push(['最後', o, widest()]);
  sessionStorage.setItem('__act', 'done');
  return JSON.stringify({ n, out });
})()`;

const report = [], queue = [...pages]; let clicks = 0;
async function tab() {
  const t = await (await fetch(`http://127.0.0.1:${CDP}/json/new?about:blank`, { method: "PUT" })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  let id = 0, errs = []; const pend = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) { pend.get(d.id)?.(d); pend.delete(d.id); }
    else if (d.method === "Runtime.exceptionThrown") errs.push((d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).split("\n").slice(0, 2).join(" "));
    else if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") errs.push(d.params.args.map((a) => a.value || a.description || "").join(" "));
    else if (d.method === "Page.javascriptDialogOpening") cmd("Page.handleJavaScriptDialog", { accept: false });
  };
  const cmd = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (e) => { const r = await Promise.race([cmd("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true, userGesture: true }), sleep(45000).then(() => ({ error: { message: "逾時" } }))]); return r.error ? { fail: r.error.message } : r.result?.exceptionDetails ? { fail: r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text } : { v: r.result?.result?.value }; };
  await cmd("Page.enable"); await cmd("Runtime.enable"); await cmd("Network.enable");
  await cmd("Network.setBlockedURLs", { urls: ["*xivapi.com*", "*universalis.app*", "*github*", "*fonts.g*"] });
  await cmd("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: 800, deviceScaleFactor: 1, mobile: false });
  while (queue.length) {
    const p = queue.shift(), bad = [], moved = []; let from = 0, tries = 0; errs = [];
    for (; tries < 12; tries++) {
      await cmd("Page.navigate", { url: `http://127.0.0.1:${PORT}${p}` });
      for (let i = 0; i < 40; i++) { await sleep(150); if ((await ev("document.readyState")).v === "complete") break; }
      await sleep(1200);
      const r = await ev(WALK(from, PER));
      if (r.v) { const o = JSON.parse(r.v); clicks += o.n; bad.push(...o.out); break; }
      // 按到會換頁的鈕：頁面沒了。從紀錄的下一個接著做
      await sleep(500);
      const at = (await ev("sessionStorage.getItem('__act')")).v || "";
      const [i, what] = [parseInt(at, 10), at.split("|")[1]];
      if (!i || i <= from) { bad.push(["巡到一半停住：" + (r.fail || ""), 0, what || ""]); break; }
      moved.push(what); from = i;
    }
    const real = [...new Set(errs)].filter((e) => !/Failed to fetch|NetworkError|net::ERR|Universalis|universalis|XIVAPI|AbortError/.test(e));
    report.push([p, bad, real, moved]);
  }
  ws.close();
}
const t0 = Date.now();
try { await Promise.all(Array.from({ length: Math.min(TABS, pages.length) }, tab)); }
finally {
  try { const v = await (await fetch(`http://127.0.0.1:${CDP}/json/version`)).json(); const w = new WebSocket(v.webSocketDebuggerUrl); await new Promise((r) => (w.onopen = r)); w.send(JSON.stringify({ id: 1, method: "Browser.close" })); await sleep(600); } catch { proc.kill(); }
  server.close(); await rm(prof, { recursive: true, force: true }).catch(() => {});
}
let n = 0;
for (const [p, bad, errs, moved] of report.sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
  if (!bad.length && !errs.length) continue;
  n++; console.log(`✗ ${p}`);
  for (const [w, o, el] of bad) console.log(`    ${o ? `溢出 ${o}px` : "⚠"}　按了：${w}　→ ${el}`);
  for (const e of errs) console.log(`    錯誤　${e.slice(0, 220)}`);
  if (moved.length && argv.includes("--verbose")) console.log(`    （換頁的鈕：${moved.join("、")}）`);
}
console.log(`\n${WIDTH}px：${report.length} 頁、約 ${clicks} 次操作，${n ? `${n} 頁有問題` : "沒有溢出也沒有程式錯誤"}（${((Date.now() - t0) / 1000).toFixed(0)} 秒）`);
process.exit(n ? 1 : 0);
