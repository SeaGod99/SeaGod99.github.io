// wiki-gallery.mjs — 從 consolegameswiki 的圖集頁拿照片（武器圖鑑、房屋實景圖鑑共用）
//
// 那邊沒有寫照片的授權條款，所以用到的頁面都要標出處並連回原圖集；改版面時不可以拿掉。
// 快取在 out_data/cache/<呼叫端給的目錄>/，帶 offline 只讀快取、refresh 重抓。

import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const WIKI = "https://ffxiv.consolegameswiki.com";
const UA = { headers: { "user-agent": "Mozilla/5.0" } };
export const unesc = (s) => s.replace(/&#0?39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
/** 道具名比對用的鍵：圖說和客戶端的大小寫常常不同 */
export const key = (s) => String(s).trim().toLowerCase();
export const delta = (a) => a.map((x, i) => x - (i ? a[i - 1] : 0));
export const undelta = (a) => { let at = 0; return a.map((d) => (at += d)); };

export async function api(params) {
  const r = await fetch(`${WIKI}/mediawiki/api.php?${new URLSearchParams({ format: "json", ...params })}`, UA);
  if (!r.ok) throw new Error(`wiki API ${r.status}：${JSON.stringify(params).slice(0, 120)}`);
  return r.json();
}

/** 一頁圖集 → { title, pics: [[英文道具名, 原圖路徑]], links: [頁面上連到的名稱] } */
export async function galleryPage(title, { cache, offline = false, refresh = false }) {
  const f = join(cache, title.replace(/[^\w-]+/g, "_") + ".json");
  if (offline && !existsSync(f)) throw new Error(`沒有「${title}」的快取，先不帶 --offline 跑一次`);
  if (offline || (existsSync(f) && !refresh)) return JSON.parse(readFileSync(f, "utf8"));
  const html = (await api({ action: "parse", prop: "text", page: title })).parse?.text?.["*"];
  if (!html) throw new Error(`抓不到「${title}」`);
  const pics = [], links = [];
  for (const b of html.split('<li class="gallerybox"').slice(1)) {
    const src = b.match(/<img [^>]*src="([^"]+)"/)?.[1], name = b.match(/gallerytext">[\s\S]*?title="([^"]+)"/)?.[1] ?? b.match(/<img alt="([^"]+)"/)?.[1];
    if (src && name) pics.push([unesc(name), unesc(src).replace("/thumb/", "/").replace(/\/\d+px-[^/]+$/, "")]);
  }
  for (const m of html.matchAll(/<a href="\/wiki\/[^"]+" title="([^"]+)"/g)) links.push(unesc(m[1]));
  const d = { title, pics, links: [...new Set(links)] };
  mkdirSync(cache, { recursive: true }); writeFileSync(f, JSON.stringify(d));
  await new Promise((s) => setTimeout(s, 250));
  return d;
}

/**
 * 下載還沒有的照片，存成 <out>/<物品 id>.avif。
 * @param url     Map(id → 原圖路徑)
 * @param resize  sharp 的 resize 參數，例：[600, 600, { fit: "cover" }]
 * @returns { need, extra }  還缺哪些、沒人用的檔（dry-run 時只數不抓）
 */
export async function savePhotos({ url, out, resize, quality = 50, atOnce = 5, download }) {
  const have = new Set(existsSync(out) ? readdirSync(out).map((f) => parseInt(f, 10)) : []);
  const need = [...url.keys()].filter((i) => !have.has(i)), extra = [...have].filter((i) => !url.has(i));
  console.log(`照片 ${url.size} 張，還沒下載 ${need.length} 張${extra.length ? `；沒人用的 ${extra.length} 張：${extra.slice(0, 10).join("、")}` : ""}`);
  if (!download) return { need, extra };
  for (const i of extra) unlinkSync(join(out, i + ".avif"));     // 都是這支產的，清單上沒有就沒人讀
  if (!need.length) return { need, extra };
  const sharp = (await import("sharp")).default, bad = [], todo = [...need]; let done = 0;
  mkdirSync(out, { recursive: true });
  await Promise.all(Array.from({ length: atOnce }, async () => {
    while (todo.length) {
      const id = todo.shift();
      try {
        const u = url.get(id), r = await fetch(u.startsWith("http") ? u : WIKI + u, UA);
        if (!r.ok) throw new Error(r.status);
        writeFileSync(join(out, id + ".avif"), await sharp(Buffer.from(await r.arrayBuffer())).resize(...resize).flatten({ background: "#6d6d6d" }).avif({ quality, effort: 4 }).toBuffer());
        if (++done % 500 === 0) console.log(`  下載 ${done}`);
      } catch (e) { bad.push(`${id} ${url.get(id)} ${e.message}`); }
    }
  }));
  if (bad.length) throw new Error(`${bad.length} 張下載失敗（重跑會接著抓）：\n  ${bad.slice(0, 10).join("\n  ")}`);
  return { need, extra };
}
