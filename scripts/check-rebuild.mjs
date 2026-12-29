// check-rebuild.mjs — 站上的資料有沒有過期：把建置腳本在暫存區全部重跑一次，跟現有的 data/ 比
//
// 為什麼要這支：資料庫互相吃，升版或改了上游之後很容易漏跑其中一支，而漏跑**不會報錯**，畫面上只是安靜地少東西。
// 2026-12-26 用它一次抓到三件：收藏品清單停在 7.25（少 191 件）、魚的料理用途少了 7.3 的料理、一筆成就推論。
//
// 做法：data／scripts／out_data 等複製到系統暫存資料夾，在那裡離線重建（不碰 repo、不連網），逐檔比對內容。
// updated／patch／source／note 這幾個檔頭欄位不算差異。約 1 分鐘。
//
//   node scripts/check-rebuild.mjs            # 有差異 exit 1，列出是哪些檔、差在哪
//   node scripts/check-rebuild.mjs --keep     # 不刪暫存資料夾（路徑會印出來），要細看時用
//   node scripts/check-rebuild.mjs --only foods,fates
//
// 有差異時：對那份資料重跑它的建置腳本（--apply），再依 CLAUDE.md 的順序跑後續的補丁。

import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, rmdirSync, symlinkSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const only = arg("--only")?.split(","), keep = process.argv.includes("--keep"), JOBS = 5;

/** 不在這裡重跑的：要連網抓、每週更新、不產資料，或重建後一定要接補丁（只重跑它必然不同） */
const SKIP = new Set([
  "fashion-report", "fashion-themes", "fashion-fillers", "dyes", "pages-artifact", "pwa-icons", "tw-items-msgpack", "items", "npcs", "recipes", "equip", "island",
  "barding", "blue-magic", "craft-sim", "dungeons", "emotes", "fishing", "gathering", "gc-shop", "minions", "monsters", "mounts", "mounts-desc", "ornaments", "squadron", "triple-triad-all",
  "site-index",   // 吃全部資料，由 validate-data 驗
]);
/** 確認過、不是過期的差異：路徑開頭 → 理由 */
const KNOWN = {
  "term-names/": "「幻 朱雀征魂戰」上游輪替時清掉了，站上刻意留著（patch-dungeon-add-missing）",
};
const HEAD = /^\.(updated|generated|patch|source|note)$/;

const box = mkdtempSync(join(tmpdir(), "sgt-rebuild-"));
try {
  for (const d of ["data", "scripts", "out_data", "assets", "tools", "collections", "minions", "index.html", "package.json", "sw.js"]) {
    cpSync(join(ROOT, d), join(box, d), { recursive: true, filter: (s) => !/[\\/]tools[\\/]glamour|[\\/]assets[\\/](dungeons|img|emotes|barding|blue-magic|weapons|housing)([\\/]|$)/.test(s) });
  }
  for (const f of ["curated_outfits.js", "mirapri_outfits.js"]) cpSync(join(ROOT, "tools/glamour", f), join(box, "tools/glamour", f));   // build-cross-links 讀這兩份
  symlinkSync(join(ROOT, "node_modules"), join(box, "node_modules"), "junction");

  const names = readdirSync(join(ROOT, "scripts")).map((f) => /^build-(.+)\.mjs$/.exec(f)?.[1]).filter((n) => n && !SKIP.has(n) && (!only || only.includes(n)));
  const failed = [];
  const run = (n) => new Promise((done) => {
    const src = readFileSync(join(ROOT, "scripts", `build-${n}.mjs`), "utf8");
    const p = spawn(process.execPath, [join("scripts", `build-${n}.mjs`), ...(src.includes("--offline") ? ["--offline"] : []), ...(src.includes("--apply") ? ["--apply"] : [])], { cwd: box, windowsHide: true });
    let out = ""; const timer = setTimeout(() => p.kill(), 120000);
    p.stdout.on("data", (b) => { out += b; }); p.stderr.on("data", (b) => { out += b; });
    p.on("close", (code) => { clearTimeout(timer); if (code) failed.push([n, (out.match(/.*(?:Error|✗).*/) || [out.trim().split("\n").pop()])[0].slice(0, 200)]); done(); });
  });
  const queue = [...names];
  await Promise.all(Array.from({ length: JOBS }, async () => { while (queue.length) await run(queue.shift()); }));
  // 同時跑的時候可能讀到別支寫到一半的檔：失敗的單獨再跑一次才算數
  for (const [n] of failed.splice(0)) await run(n);

  const files = [];
  (function walk(d) { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith(".json")) files.push(relative(join(ROOT, "data"), p).replace(/\\/g, "/")); } })(join(ROOT, "data"));
  let bad = 0, known = 0;
  for (const f of files) {
    const q = join(box, "data", f), a = readFileSync(join(ROOT, "data", f), "utf8");
    if (!existsSync(q)) { bad++; console.log(`◆ ${f}：重建後沒有這個檔`); continue; }
    const b = readFileSync(q, "utf8");
    if (a === b) continue;
    let n = 0; const ex = [];
    (function diff(x, y, k) {
      if (x === y) return;
      if (x && y && typeof x === "object" && typeof y === "object" && Array.isArray(x) === Array.isArray(y) && !(Array.isArray(x) && x.length !== y.length)) {
        for (const z of new Set([...Object.keys(x), ...Object.keys(y)])) diff(x[z], y[z], `${k}.${z}`);
        return;
      }
      if (HEAD.test(k)) return;
      if (++n <= 3) ex.push(`${k}  ${(JSON.stringify(x) ?? "（沒有）").slice(0, 120)} → ${(JSON.stringify(y) ?? "（沒有）").slice(0, 120)}`);
    })(JSON.parse(a), JSON.parse(b), "");
    if (!n) continue;
    const why = Object.entries(KNOWN).find(([p]) => f.startsWith(p));
    if (why) { known++; console.log(`・ ${f}：${why[1]}`); continue; }
    bad++; console.log(`◆ ${f}：${n} 處不同\n    ${ex.join("\n    ")}`);
  }
  for (const [n, why] of failed) console.log(`✗ build-${n} 跑不起來：${why}`);
  console.log(`\n重建 ${names.length} 支、比對 ${files.length} 個檔：${bad ? `${bad} 個和站上不同` : "全部相同"}${known ? `（另有 ${known} 個是已知的）` : ""}`);
  if (bad || failed.length) process.exitCode = 1;
} finally {
  if (keep) console.log(`暫存資料夾：${box}`);
  else {
    // node_modules 是連到 repo 的捷徑：先只拿掉捷徑本身，確定它不在了才刪整個暫存資料夾，免得順著刪到真的那一份
    const link = join(box, "node_modules");
    if (existsSync(link)) rmdirSync(link);
    if (existsSync(link)) console.log(`暫存資料夾沒刪（捷徑拿不掉）：${box}`); else rmSync(box, { recursive: true, force: true });
  }
}
