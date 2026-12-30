// build-zh-fold.mjs — 產生 assets/js/zh-fold.js：搜尋框打簡體字也找得到（只用來比對，不用來顯示）
//
// 站上的名稱一律是台服官方字，搜尋拿使用者打的字直接比對，所以從簡中攻略複製過來的名稱以前一筆都找不到。
// 實測 47,068 件物品：把簡體字一個一個對回繁體之後，約八成五的簡中名和台服名完全相同。
//
// ⚠ 這**不是**拿簡轉繁來當名稱（那是鐵則禁止的）：對照表只套在搜尋的比對上，畫面印的永遠是資料裡的官方名。
//
// 四張表：
//   V    官方名偶爾也用的異體字（胄→冑）：寫在 theme.js 的 SGT_fold 裡，這支只負責核對。
//   S→T  「只有簡體才這樣寫」的字（龙→龍）。繁體文字裡不會出現，套在繁體的名稱上等於什麼都沒做。
//   A→B  繁體也有這個字、但意思不同的（斗→鬥、后→後）。只有同一串裡已經出現簡體字時才換，
//        不然打「北斗」會變成「北鬥」。
//   P    一個簡體字對到好幾個繁體字、要看整個詞的（发型→髮型、发光→發光）。
// 只收站上名稱真的用得到的字。
//
// 執行（repo 根目錄）：node scripts/build-zh-fold.mjs            # dry-run，印覆蓋率
//                     node scripts/build-zh-fold.mjs --apply    # 寫入 assets/js/zh-fold.js，之後要跑 bump-sw-version
import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { decode } from "@msgpack/msgpack";
import * as OpenCC from "opencc-js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), ".."), DATA = join(ROOT, "data"), OUT = join(ROOT, "assets/js/zh-fold.js");
const t2s = OpenCC.Converter({ from: "t", to: "cn" });

// 繁體也有、意思不同的字（人工列：判準是「台服官方名真的用到這個字的本義」，例：斗篷、王后、范・巴艾薩、控制）
const DISTINCT = new Set("制斗余准伙御杰干后郁采挽系于范梁凌折");

// 一個簡體字對到好幾個繁體字的：看整個詞才知道是哪一個（從物品的簡中名對不到台服名的裡面，挑次數多的）。
// 兩邊寫法相同的（皇后、斗篷）是「不要換」：同一串裡有別的簡體字時，單字表會把后換成後、斗換成鬥。
const PHRASE = `制敌制敵 项链項鍊 精准精準 复制複製 复合複合 奖杯獎盃 发型髮型 发夹髮夾 头发頭髮 理发理髮 发饰髮飾 发带髮帶 发簪髮簪 发箍髮箍 假发假髮 长发長髮 短发短髮 萝卜蘿蔔
  奇迹奇蹟 面包麵包 幸存倖存 台灯檯燈 宽松寬鬆 须鲸鬚鯨 龙须龍鬚 胡须鬍鬚 武斗武鬥 格斗格鬥 决斗決鬥 角斗角鬥 游牧遊牧 游末遊末 游戏遊戲 游侠遊俠 皇后皇后 王后王后 天后天后 太后太后 斗篷斗篷 北斗北斗 漏斗漏斗`.split(/\s+/);
const FORCE = { 炼: "煉", 复: "復" };                 // 單獨出現時的首選（次數最多的那個常常只出現在某一個詞裡）

// 台服官方名用到的字與次數
const OFFICIAL = ["items-lite", "places", "quests/_index", "action-codex/actions", "npc-outfits", "fates", "achievements", "msq", "official-terms", "monsters", "maps", "mounts", "minions", "triple-triad", "orchestrion", "dungeons", "text-commands", "furniture"];
const freq = new Map();
for (const f of OFFICIAL) for (const c of await readFile(join(DATA, f + ".json"), "utf8")) if (c >= "\u3400" && c <= "\u9fff") freq.set(c, (freq.get(c) || 0) + 1);

const best = new Map();                               // 簡體字 → [最常見的繁體字, 次數]
for (const [c, n] of freq) { const s = t2s(c); if (s !== c && [...s].length === 1 && n > (best.get(s)?.[1] || 0)) best.set(s, [c, n]); }
let S = "", T = "", A = "", B = "", V = "";
for (const [s, [c, n]] of [...best].sort((x, y) => (x[0] < y[0] ? -1 : 1))) {
  if (n <= (freq.get(s) || 0)) continue;              // 官方名本來就比較常寫成這樣（岩、台、布、面、里）：不動
  if (FORCE[s]) { S += s; T += FORCE[s]; }
  else if (DISTINCT.has(s)) { A += s; B += c; }
  else if (freq.has(s)) V += s + c;                   // 官方名偶爾也用的異體字（甲胄／甲冑）
  else { S += s; T += c; }
}
/* V 寫在 theme.js 裡、一開始就有：有些頁載入時就先把名稱摺好存起來，這幾個字要是等 zh-fold.js 載好才摺，
   存起來的那份就和查詢對不上，照官方名逐字打反而找不到。 */
const theme = await readFile(join(ROOT, "assets/js/theme.js"), "utf8");
if (!theme.includes(`'${V}'`)) { console.error(`✗ theme.js 的異體字表要換成（SGT_fold 上面的 V）：\n'${V}'`); process.exit(1); }

const js = `/* zh-fold.js — 搜尋框打簡體字也找得到。由 scripts/build-zh-fold.mjs 產生，不要手改。
   theme.js 在使用者點進輸入框時才載它；載好之後 window.SGT_fold 會多做一步「簡體字對回繁體」。
   只用在搜尋的比對，**畫面上的名稱一律用資料裡的官方名**，不要拿這張表去轉換要顯示的字。 */
(function () {
  'use strict';
  var S = '${S}',
      T = '${T}',
      A = '${A}', B = '${B}',          // 繁體也有的字：同一串裡出現過簡體字才換
      P = '${PHRASE.join(" ")}'.split(' ');   // 要看整個詞的（前半簡體、後半繁體）
  var m = {}, a = {}, i, base = window.SGT_fold;
  for (i = 0; i < S.length; i++) m[S[i]] = T[i];
  for (i = 0; i < A.length; i++) a[A[i]] = B[i];
  var ph = P.map(function (p) { var k = p.slice(0, p.length / 2); a[k] = p.slice(p.length / 2); return k; });
  var one = new RegExp(ph.filter(function (k) { return a[k] !== k; }).join('|') + '|[' + S + ']'), re = new RegExp(ph.join('|') + '|[' + S + A + ']', 'g');
  window.SGT_fold = function (s) {
    s = base(s);
    return one.test(s) ? s.replace(re, function (c) { return m[c] || a[c]; }) : s;
  };
})();
`;
// ── 覆蓋率（拿真的簡中名驗）
const win = {};
new Function("window", "navigator", "document", "history", "location", "URLSearchParams", /\/\* kit:start \*\/([\s\S]*?)\/\* kit:end \*\//.exec(theme)[1])(win, {}, {}, {}, {}, URLSearchParams);
new Function("window", js)(win);
const report = async (label, cnPath, twRows) => {
  if (!existsSync(join(ROOT, cnPath))) return console.log(`${label}：沒有 ${cnPath}，略過覆蓋率`);
  const cn = decode(await readFile(join(ROOT, cnPath))); let n = 0, ok = 0, same = 0; const miss = [];
  for (const [id, tw] of twRows) { const c = cn[id]?.zh; if (!c) continue; n++; if (c === tw) same++; if (win.SGT_fold(c) === win.SGT_fold(tw)) ok++; else miss.push(c + "／" + tw); }
  console.log(`${label}：${n} 個，打簡中名找得到的 ${(same / n * 100).toFixed(1)}% → ${(ok / n * 100).toFixed(1)}%`);
  console.log("  對不到的例子：" + miss.filter((_, i) => i % Math.ceil(miss.length / 8) === 0).join("、"));
};
const items = JSON.parse(await readFile(join(DATA, "items-lite.json"), "utf8")).data;
await report("物品", "out_data/cn-items.msgpack", items);
const before = {}; new Function("window", "navigator", "document", "history", "location", "URLSearchParams", /\/\* kit:start \*\/([\s\S]*?)\/\* kit:end \*\//.exec(theme)[1])(before, {}, {}, {}, {}, URLSearchParams);
const hurt = items.filter(([, n]) => win.SGT_fold(n) !== before.SGT_fold(n));
if (hurt.length) { console.error(`✗ 載了 zh-fold.js 之後，${hurt.length} 個台服名的摺法會變：${hurt.slice(0, 8).map((x) => x[1]).join("、")}`); process.exit(1); }
console.log(`內建的異體字 ${V.length / 2}、只有簡體的字 ${S.length}、兩邊都有的字 ${A.length}（${[...A].map((c, i) => c + B[i]).join(" ")}）；${(js.length / 1024).toFixed(1)}K 字元、${(Buffer.byteLength(js) / 1024).toFixed(1)}KB`);
if (!process.argv.includes("--apply")) { console.log("dry-run；加 --apply 寫入"); process.exit(0); }
await writeFile(OUT, js); console.log("✓ 寫入 assets/js/zh-fold.js");
