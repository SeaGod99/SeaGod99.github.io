// build-weapon-photos.mjs — 產生 data/weapon-photos.json 與 assets/weapons/<物品 id>.avif（給 /tools/weapon-gallery/）
//
// ── 照片哪來的 ──────────────────────────────────────────────────────
// consolegameswiki 每一種武器有一頁圖集（Gladiator's Arm Gallery…），一件武器一張、同一個假人同一個背景。
// 圖說是英文道具名，用 out_data/en-items.msgpack 換成 id，再接到 data/look-alikes.json 的「外觀」（模型編號相同＝同一種外觀）。
// **一種外觀只存一張**：青銅劍和過期青銅劍長得一樣，不必存兩次。檔名是那張照片拍的那一件的物品 id。
// 那邊沒有寫授權條款，所以頁面上每一頁都標出處並連回原圖集——改版面時不可以拿掉。
//
// ── 系列 ────────────────────────────────────────────────────────────
// 同一個 wiki 另有「聖靈武器」「義軍武器」這類依系列分的圖集，拿來當篩選。名稱是台服官方的：
// 武器強化系列取自客戶端 AchievementCategory（下面 SERIES 的第三欄是 row id，對不上就中止），
// 極、絕取自副本圖鑑頁的類型標籤。
//
// 執行（repo 根目錄）：
//   node scripts/build-weapon-photos.mjs             # dry-run：缺幾張、對不到哪些
//   node scripts/build-weapon-photos.mjs --apply     # 下載缺的照片（已有的不重抓）並寫入
//   node scripts/build-weapon-photos.mjs --offline   # 只用快取重算清單，不下載
//   node scripts/build-weapon-photos.mjs --refresh   # 重抓圖集頁（**換台服版本後要加**，不然新武器會被當成沒有照片）
// **look-alikes 重建後要重跑**；跑完接 sync-meta.mjs --apply、build-cross-links.mjs --apply。

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { decode } from "@msgpack/msgpack";
import { loadTcSheet } from "./lib/tc-datamining.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const T = (f) => readFileSync(join(ROOT, f), "utf8"), J = (f) => JSON.parse(T("data/" + f));
const has = (a) => process.argv.includes(a), apply = has("--apply"), offline = has("--offline");
const die = (m) => { console.error("✗ " + m); process.exit(1); };

const WIKI = "https://ffxiv.consolegameswiki.com", CACHE = join(ROOT, "out_data/cache/weapon-photos"), OUT = join(ROOT, "assets/weapons");
const SIZE = 600, QUALITY = 50, AT_ONCE = 5;

/** 武器種類（look-alikes 的 cats）→ wiki 的圖集頁。副工具那邊沒有圖集，不收。「魔導書」在遊戲裡是同一類，那邊把召喚士與學者分成兩頁。 */
const PAGES = {
  單手劍: "Gladiator's Arm Gallery", 大斧: "Marauder's Arm Gallery", 雙手劍: "Dark Knight's Arm Gallery", 槍刃: "Gunbreaker's Arm Gallery",
  雙手幻杖: "Two-handed Conjurer's Arm Gallery", 單手幻杖: "One-handed Conjurer's Arm Gallery", "魔導書（學者專用）": "Scholar's Arm Gallery", 天球儀: "Astrologian's Arm Gallery", 賢具: "Sage's Arm Gallery",
  格鬥武器: "Pugilist's Arm Gallery", 長槍: "Lancer's Arm Gallery", 雙劍: "Rogue's Arm Gallery", 武士刀: "Samurai's Arm Gallery", 雙手鐮刀: "Reaper's Arm Gallery", 二刀流武器: "Viper's Arm Gallery",
  弓: "Archer's Arm Gallery", 火槍: "Machinist's Arm Gallery", 投擲武器: "Dancer's Arm Gallery",
  雙手咒杖: "Two-handed Thaumaturge's Arm Gallery", 單手咒杖: "One-handed Thaumaturge's Arm Gallery", 魔導書: ["Arcanist's Grimoire Gallery", "Scholar's Arm Gallery"], 刺劍: "Red Mage's Arm Gallery", 筆: "Pictomancer's Arm Gallery", 青魔杖: "Blue Mage's Arm Gallery",
  盾: "Shield Gallery",
  "木工工具（主工具）": "Carpenter's Primary Tool Gallery", "鍛造工具（主工具）": "Blacksmith's Primary Tool Gallery", "甲冑工具（主工具）": "Armorer's Primary Tool Gallery", "金工工具（主工具）": "Goldsmith's Primary Tool Gallery",
  "皮革工具（主工具）": "Leatherworker's Primary Tool Gallery", "裁縫工具（主工具）": "Weaver's Primary Tool Gallery", "鍊金工具（主工具）": "Alchemist's Primary Tool Gallery", "烹調工具（主工具）": "Culinarian's Primary Tool Gallery",
  "採掘工具（主工具）": "Miner's Primary Tool Gallery", "園藝工具（主工具）": "Botanist's Primary Tool Gallery", "捕魚用具（主工具）": "Fisher's Primary Tool Gallery",
};
/** [名稱, wiki 頁, AchievementCategory 的 row id（一個名稱對一個；沒有的是副本類型）] */
const SERIES = [
  ["上古武器・黃道武器", "Zodiac Weapon Gallery", [62, 63]], ["聖靈武器", "Anima Weapon Gallery", [64]], ["禁地兵裝", "Eurekan Weapon Gallery", [66]],
  ["義軍武器", "Resistance Weapon Gallery", [68]], ["曼德維爾武器", "Manderville Weapon Gallery", [75]], ["幻影武器", "Phantom Weapon Gallery", [81]],
  ["討伐殲滅戰・極", "Extreme Trial Glamour Weapons Gallery", null], ["絕殲滅戰", "Ultimate Raid Weapons", null],
  ["天鋼工具", "Skysteel Tool Gallery", [70]], ["莫雯卓越工具", "Splendorous Tool Gallery", [78]], ["宇宙工具", "Cosmic Tool Gallery", [82]],
];

// ── wiki 圖集頁 ───────────────────────────────────
const unesc = (s) => s.replace(/&#0?39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
const key = (s) => String(s).trim().toLowerCase();
async function page(title) {
  const f = join(CACHE, title.replace(/[^\w-]+/g, "_") + ".json");
  if (offline && !existsSync(f)) die(`沒有「${title}」的快取，先不帶 --offline 跑一次`);
  if (offline || (existsSync(f) && !has("--refresh"))) return JSON.parse(readFileSync(f, "utf8"));
  const r = await fetch(`${WIKI}/mediawiki/api.php?action=parse&format=json&prop=text&page=${encodeURIComponent(title)}`, { headers: { "user-agent": "Mozilla/5.0" } });
  const html = r.ok && (await r.json()).parse?.text?.["*"];
  if (!html) die(`抓不到「${title}」（${r.status}）`);
  const pics = [], links = [];
  for (const b of html.split('<li class="gallerybox"').slice(1)) {
    const src = b.match(/<img [^>]*src="([^"]+)"/)?.[1], name = b.match(/gallerytext">[\s\S]*?title="([^"]+)"/)?.[1] ?? b.match(/<img alt="([^"]+)"/)?.[1];
    if (src && name) pics.push([unesc(name), unesc(src).replace("/thumb/", "/").replace(/\/\d+px-[^/]+$/, "")]);
  }
  for (const m of html.matchAll(/<a href="\/wiki\/[^"]+" title="([^"]+)"/g)) links.push(unesc(m[1]));
  const d = { title, pics, links: [...new Set(links)] };
  mkdirSync(CACHE, { recursive: true }); writeFileSync(f, JSON.stringify(d));
  await new Promise((s) => setTimeout(s, 250));
  return d;
}

// ── 對上台服的外觀 ─────────────────────────────────
const win = {}; new Function("window", T("tools/look-alikes/look-data.js"))(win);
const LOOK = J("look-alikes.json"), { shapes } = win.LookData.unpack(LOOK);
const en = decode(readFileSync(join(ROOT, "out_data/en-items.msgpack")));
const enName = (id) => key(en[id]?.en ?? "");
const gone = Object.keys(PAGES).filter((c) => !LOOK.cats.includes(c));
if (gone.length) die("look-alikes 沒有這些武器種類：" + gone.join("、"));
const lost = LOOK.cats.filter((c) => !PAGES[c] && !/防具$|^(耳飾|項鍊|手鐲|戒指)$|副工具）$/.test(c));
if (lost.length) die("新的武器種類沒有圖集：" + lost.join("、"));

const terms = new Map((await loadTcSheet("AchievementCategory", { offline, require: ["Name"] })).map((r) => [r.id, r.Name]));
const duty = T("tools/duty-codex/index.html");
for (const [n, , ids] of SERIES) if (ids ? ids.map((i) => terms.get(i)).join("・") !== n : !duty.includes(`'${n}'`)) die(`系列名「${n}」和台服的不同`);

const file = join(ROOT, "data/weapon-photos.json"), old = new Set();
if (existsSync(file)) { let at = 0; J("weapon-photos.json").id.forEach((d) => old.add((at += d))); }

const url = new Map(), byName = new Map(), none = [], stat = [];      // url：照片 id → 原圖；byName：英文名 → 照片 id
for (const [cat, titles] of Object.entries(PAGES)) {
  const pics = new Map();
  for (const t of [titles].flat()) for (const [n, u] of (await page(t)).pics) pics.set(key(n), u);
  let looks = 0, hit = 0;
  for (const s of shapes) if (s.cat === cat) for (const look of s.looks) {
    looks++;
    const can = look.filter((x) => pics.has(enName(x.id))), pick = can.find((x) => old.has(x.id)) ?? can[0];   // 已經有檔的就沿用，不換檔名
    if (!pick) { none.push(`${look[0].name}（${cat}）`); continue; }
    hit++; url.set(pick.id, pics.get(enName(pick.id)));
    for (const x of look) byName.set(enName(x.id), pick.id);
  }
  stat.push(`${cat} ${hit}/${looks}`);
}
const ids = [...url.keys()].sort((a, b) => a - b), delta = (a) => a.map((x, i) => x - (i ? a[i - 1] : 0));
const series = [];
for (const [n, title] of SERIES) {
  const p = await page(title), names = p.pics.length ? p.pics.map((x) => x[0]) : p.links;
  const got = [...new Set(names.map((x) => byName.get(key(x))).filter(Boolean))].sort((a, b) => a - b);
  if (!got.length) die(`系列「${n}」一件都沒對到`);
  series.push({ n, id: delta(got) }); stat.push(`${n} ${got.length}`);
}
console.log(stat.join("、"));
console.log(`沒有照片的 ${none.length} 種：${none.join("、")}`);
if (none.length > ids.length * 0.03) die("沒有照片的超過 3%，圖集頁可能改版了");

// ── 下載 ──────────────────────────────────────────
const have = new Set(existsSync(OUT) ? readdirSync(OUT).map((f) => parseInt(f, 10)) : []);
const need = ids.filter((i) => !have.has(i)), extra = [...have].filter((i) => !url.has(i));
console.log(`照片 ${ids.length} 張，還沒下載 ${need.length} 張${extra.length ? `；沒人用的 ${extra.length} 張：${extra.slice(0, 10).join("、")}` : ""}`);
if (apply && !offline && need.length) {
  const sharp = (await import("sharp")).default, bad = []; let done = 0;
  mkdirSync(OUT, { recursive: true });
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (need.length) {
      const id = need.shift();
      try {
        const r = await fetch(WIKI + url.get(id), { headers: { "user-agent": "Mozilla/5.0" } });
        if (!r.ok) throw new Error(r.status);
        writeFileSync(join(OUT, id + ".avif"), await sharp(Buffer.from(await r.arrayBuffer())).resize(SIZE, SIZE, { fit: "cover" }).avif({ quality: QUALITY, effort: 4 }).toBuffer());
        if (++done % 500 === 0) console.log(`  下載 ${done}`);
      } catch (e) { bad.push(`${id} ${url.get(id)} ${e.message}`); }
    }
  }));
  if (bad.length) die(`${bad.length} 張下載失敗（重跑會接著抓）：\n  ${bad.slice(0, 10).join("\n  ")}`);
}

const out = {
  schema: "weapon-photos", patch: LOOK.patch, updated: new Date().toISOString().slice(0, 10),
  source: "照片與系列分類：Final Fantasy XIV Online Wiki（ffxiv.consolegameswiki.com）的武器圖集；系列名稱：台服客戶端 AchievementCategory",
  note: "id、series[].id 是差分陣列，還原後是物品 id＝assets/weapons/<id>.avif。一種外觀一張，同外觀的其他件用 look-alikes.json 展開。pages＝武器種類 → 照片出處的圖集頁",
  count: ids.length, pages: Object.fromEntries(Object.entries(PAGES).map(([c, t]) => [c, [t].flat()])), id: delta(ids), series,
};
if (apply) { writeFileSync(file, JSON.stringify(out)); console.log("✓ 已寫入 data/weapon-photos.json"); } else console.log("（dry-run；加 --apply 才下載與寫入）");
