// 收藏頁寫死的兌換價對齊台服：「誰：貨幣 ×N」的貨幣名與數量，跟台服客戶端那間店實際收的不同就改過來
//
// 收藏頁的 sources[].detail 是文字，來自 ffxiv-collection-tc 與 Teamcraft（國際服），台服改版或客戶端改譯都不會自動跟上。
// 2026-12-26 量到 38 筆不符，例：表情「立正」寫「黑渦團軍票 ×2」，實際是 40,000；樂譜還寫著「巧手白票」，台服早就改收紫票。
//
// 規則（只改確定的）：
//   · 用道具 id 找台服哪些店賣它（lib/shops.mjs，內容是客戶端的），detail 裡有寫 NPC 的就只看那位 NPC 開的店
//   · detail 的每一組「名稱 ×N」都對得到其中一種代價 → 沒問題，不動
//   · 對不到、而那些店的代價只有一種、種類數也一樣 → 換成那一種
//   · 對不到又有好幾種代價 → 列出來，不猜
//   · 台服沒有任何店賣它 → 列出來；確認過的寫進 NOT_SOLD，拿掉那一筆來源
// 冪等。重建收藏資料或換台服版本後重跑。
// 執行（repo 根目錄）：node scripts/patch-collection-prices.mjs [--apply] [--offline]

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadShops } from "./lib/shops.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const APPLY = process.argv.includes("--apply"), offline = process.argv.includes("--offline");
const FILES = ["mounts", "minions", "emotes", "ornaments", "barding", "orchestrion", "hairstyles"];
/** 國際服之後的版本才放進兌換店、台服的店裡沒有的（道具 id → 為什麼）。台服開賣後這裡會報出來，拿掉那一行就好 */
const NOT_SOLD = { 40373: "紅電氣石武器：國際服後來放進「戰利水晶（其他）」，台服 7.3 的那間店沒有" };

const S = await loadShops({ root: ROOT, offline });
const nm = (id) => (id === 1 ? "金幣" : S.itemById.get(id)?.name || null);
const PAIR = /([^\s｜／/×,，、：:（）()＋+·]+(?:：[^\s｜／/×,，、（）()＋+·]+)?)( · | ?)([×x]) ?([\d,]+)/g;
const pairsOf = (d) => [...d.matchAll(PAIR)].map((m) => ({ raw: m[0], name: m[1].replace(/^.*：/, ""), full: m[1], sep: m[2], x: m[3], n: +m[4].replace(/,/g, "") }));

let changed = 0, ok = 0; const open = [];
for (const f of FILES) {
  const path = join(ROOT, "data", f + ".json"), db = JSON.parse(readFileSync(path, "utf8")), log = [];
  for (const e of db.data) for (const s of [...(e.sources || [])]) {
    if (!/兌換|商店|購買/.test(s.type || "") || !e.itemId) continue;
    const d = String(s.detail || ""), P = pairsOf(d);
    if (!P.length) continue;
    const all = (S.byItem.get(e.itemId) || []).filter((x) => x.trade.cost.length);
    if (!all.length) {
      if (NOT_SOLD[e.itemId]) { e.sources.splice(e.sources.indexOf(s), 1); log.push(`${e.name}：拿掉「${d}」`); } else open.push(`${f} ${e.name}：台服沒有店賣｜${d}`);
      continue;
    }
    if (NOT_SOLD[e.itemId]) open.push(`${f} ${e.name}：NOT_SOLD 過時了，台服已經有店賣`);
    const mine = all.filter((x) => x.shop.npcs.some((n) => d.includes(n.name))), T = mine.length ? mine : all;
    const costs = [...new Map(T.map((x) => [x.trade.cost.map((c) => c.itemId + "x" + c.amount).join(), x.trade.cost])).values()];
    const match = costs.some((c) => P.every((p) => c.some((q) => q.amount === p.n && nm(q.itemId) === p.name)));
    if (match && !P.some((p) => p.sep === " · ")) { ok++; continue; }
    // 同一個數量、貨幣名對得上一部分的（「金幣」「金碟幣」這種簡稱）當作相符
    const loose = costs.some((c) => c.length === P.length && P.every((p, i) => c[i].amount === p.n && nm(c[i].itemId)?.includes(p.name)));
    if (loose && !P.some((p) => p.sep === " · ")) { ok++; continue; }
    const c = costs.length === 1 ? costs[0] : null;
    if (!c || c.length !== P.length || c.some((q) => !nm(q.itemId))) { open.push(`${f} ${e.name}：${d}｜台服 ${costs.slice(0, 4).map((q) => q.map((z) => nm(z.itemId) + "×" + z.amount).join("＋")).join(" 或 ")}`); continue; }
    let t = d;
    P.forEach((p, i) => { const tw = p.full.includes("：") ? p.full.slice(0, p.full.lastIndexOf("：") + 1) : ""; t = t.replace(p.raw, () => tw + nm(c[i].itemId) + " " + p.x + (p.x === "×" ? c[i].amount.toLocaleString("en-US") : c[i].amount)); });
    if (t !== d) { log.push(`${e.name}：${d} → ${t}`); s.detail = t; } else ok++;
  }
  if (log.length) { changed += log.length; console.log(`${f}  改 ${log.length} 筆`); log.slice(0, 60).forEach((l) => console.log("    " + l)); }
  if (log.length && APPLY) { db.updated = new Date().toISOString().slice(0, 10); writeFileSync(path, JSON.stringify(db)); }
}
console.log(`相符 ${ok} 筆，${APPLY ? "已改" : "要改"} ${changed} 筆`);
if (open.length) console.log(`沒有把握、不動的 ${open.length} 筆：\n  ` + open.join("\n  "));
if (!APPLY && changed) console.log("（dry-run，加 --apply 寫入）");
