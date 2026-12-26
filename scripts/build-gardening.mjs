// 產生 data/gardening.json — 園藝的「種什麼、怎麼配、什麼時候收、花要什麼顏色」資料庫。
//
// 為什麼要這支（2026-08-12 補寫）：
// `data/gardening.json` 原本**沒有任何腳本產它**——違反知識庫 §4.19（每個 kind 都要有腳本
// 產生，否則重跑 build 會安靜洗掉手工資料，或反過來讓錯誤永遠留在檔裡沒人敢碰）。
// 補寫時順手發現三個實際的錯：
//   ① 向日葵的種子寫成 `4817 葵花籽`（食材、2.0），正解是 `43962 向日葵種子`（栽培用品、7.0）。
//      **上游 Teamcraft 就是錯的**，因為兩者英文都叫 Sunflower Seeds。見 SEED_OVERRIDE。
//   ② 野洋蔥(4777) 帶著 3 組上游沒有的配方，內容與庫爾札斯胡蘿蔔(4778) 一字不差，
//      是先前人工複製留下的。改成一律以上游為準，本檔不再手工加配方。
//   ③ 24 種花每種只收 1 個顏色（原色），但遊戲裡每種有 9 色、各是獨立道具（共 216 件），
//      而顏色是**施油粕**決定的。缺這塊等於整個花卉玩法查不到。
//
// 資料來源：
//   配方／時數      ← ffxiv-teamcraft/libs/data/src/lib/json/seeds.json（唯一連外，會快取）
//   繁中名／圖示／分類 ← data/items.json（台服官方物品名，權威）
//   英文名          ← out_data/en-items.msgpack（給人複製去查國際服攻略）
//   種子取得管道     ← scripts/lib/game-sources.mjs（與染劑／時尚品鑑同一套規則）
//   作物用途         ← data/recipes.json（哪些配方吃這個作物）
//   遊戲機制常數     ← 社群來源，出處與原文記在 docs/gardening-rules.md
//
// ⚠️ 台服未開放的條目**照收不誤**，name 留 `#<id>` 佔位——這是 gardening 既有慣例，
//    `patch-tw-names.mjs` 靠它在升版後補名。過濾是前端的事（`e.name` 非佔位 + PatchGate）。
// ⚠️ 本檔直接寫 **minified**（既有檔就是一行），所以 `minify-data.mjs` 對它是 no-op。
//    要看改了什麼請看本腳本印出的摘要，不要指望 git diff。
//
// 執行：
//   node scripts/build-gardening.mjs              # dry-run，只印摘要與差異
//   node scripts/build-gardening.mjs --apply      # 寫入 data/gardening.json
//   node scripts/build-gardening.mjs --offline    # 不連網，用 out_data/cache 的 seeds.json

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { decode } from "@msgpack/msgpack";
import { loadIndexes, resolveSources, describeSource } from "./lib/game-sources.mjs";
import { jobNameById } from "./lib/official-terms.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const D = (f) => join(ROOT, "data", f);
const O = (f) => join(ROOT, "out_data", f);
const CACHE_DIR = join(ROOT, "out_data", "cache");
const SEEDS_CACHE = join(CACHE_DIR, "tc-seeds.json");
const OUT = D("gardening.json");
const SEEDS_URL =
  "https://raw.githubusercontent.com/ffxiv-teamcraft/ffxiv-teamcraft/staging/libs/data/src/lib/json/seeds.json";

const APPLY = process.argv.includes("--apply");
const OFFLINE = process.argv.includes("--offline");

/* ── 上游修正表 ───────────────────────────────────────────────────────────
   Teamcraft 的 seeds.json 把「紅色向日葵」的種子指到 4817 葵花籽。葵花籽是 2.0 的**食材**，
   不是栽培用品；7.0 隨向日葵一起加的 43962 向日葵種子才是真的種子（其餘 23 種花也都是
   「種子 id ＝ 原色花 id − 1」的排法，43962 → 43963 完全吻合）。英文兩者同名 Sunflower
   Seeds，上游應是名稱對映時撞到舊道具。改這裡就好，不要去改 data/gardening.json。 */
const SEED_OVERRIDE = { 43963: 43962 };

/* 上游 2026-11 起少了兩種作物（巫茄、血紅奇異果），但種子還在遊戲裡、也採得到。
   照上游少掉之前的內容補回來；上游自己補上時以上游為準。 */
const UPSTREAM_MISSING = {
  4788: { seedItemId: 7722, duration: 120, crossBreeds: [{ baseSeed: 17547, adjacentSeed: 7722 }, { baseSeed: 7722, adjacentSeed: 8174 }, { baseSeed: 8182, adjacentSeed: 7722 }] },
  4814: { seedItemId: 7730, duration: 120, crossBreeds: [{ baseSeed: 7730, adjacentSeed: 17547 }, { baseSeed: 17547, adjacentSeed: 7723 }, { baseSeed: 17547, adjacentSeed: 7743 }] },
};

/* ── 花色 ────────────────────────────────────────────────────────────────
   機制：施油粕染色，不是配種也不是土壤。每現實小時 1 次、只對未成熟的花有效、
   與施放順序無關；花自己的原色在染色過程中視為無色。三色全施＝隨機出稀有色或退回原色。
   出處見 docs/gardening-rules.md。 */
const POMACE = [
  { key: "crimson", id: 14011, short: "紅", hex: "#c0392b" },
  { key: "cerulean", id: 14012, short: "藍", hex: "#2c72b8" },
  { key: "golden", id: 14013, short: "黃", hex: "#c99a1e" },
];

/** 顏色 → 需要的油粕。rng＝三色全施後隨機（也可能退回原色）。 */
const COLOR_RECIPE = {
  紅色: { pomace: ["crimson"], rng: false },
  藍色: { pomace: ["cerulean"], rng: false },
  黃色: { pomace: ["golden"], rng: false },
  紫色: { pomace: ["crimson", "cerulean"], rng: false },
  橙色: { pomace: ["crimson", "golden"], rng: false },
  綠色: { pomace: ["cerulean", "golden"], rng: false },
  白色: { pomace: ["crimson", "cerulean", "golden"], rng: true },
  黑色: { pomace: ["crimson", "cerulean", "golden"], rng: true },
  混色: { pomace: ["crimson", "cerulean", "golden"], rng: true },
  粉色: { pomace: ["crimson", "cerulean", "golden"], rng: true }, // 櫻花的第 9 色用「粉色」不是「混色」
};
/** 花色在遊戲道具表裡的固定排序（種子 id + 1..9 就是這個順序）。 */
const COLOR_ORDER = ["紅色", "藍色", "黃色", "綠色", "橙色", "紫色", "白色", "黑色", "混色", "粉色"];
/** 前端色塊用。純顯示，不是遊戲數值。 */
const COLOR_HEX = {
  紅色: "#d0453b", 藍色: "#3d7fc4", 黃色: "#d8b13a", 綠色: "#4e9d5b", 橙色: "#e08a3c",
  紫色: "#9163c4", 白色: "#e8e6e1", 黑色: "#3a3a42", 混色: "linear", 粉色: "#e58fae",
};

/* ── 土壤 ──────────────────────────────────────────────────────────────── */
const SOILS = [
  { family: "薩納蘭土壤", base: 7764, effect: "提高配種機率", useFor: "cross" },
  { family: "黑衣森林土壤", base: 7761, effect: "提高收穫量（作物與種子）", useFor: "yield" },
  { family: "拉諾西亞土壤", base: 7758, effect: "提高 HQ 率——6.0 移除採集品 HQ 後已無實質作用", useFor: "hq" },
];
const PLAIN_SOIL = 16026; // 園藝土壤：無任何加成

/* ── 花圃／花盆 ───────────────────────────────────────────────────────────
   格位排列：**所有園圃都是一個 R×C 矩形的「外圈」**，編號從左上角開始順時針繞。

   高級園圃（8 格）＝ 3×3 的外圈、**中央沒有格子**——這點有圖可考：
   ffxivgardening 的 5x3-poor-man.png 標題直接寫「Empty Deluxe Garden Patch (8 bed patch)」，
   圖上就是 3×3 而中央那格拿來放 STEP 標籤。編號可從 diagram-minion-party.png 的步驟文字反推：
     「plant two Mandrake seeds in the beds **adjacent to** the Coerthan Tea plant; in beds **#2 and #8**」
       → #1 左上，它的鄰居是 #2（上中）與 #8（左中）
     「Plant the Krakka Root seeds adjacent to both Mandrake plants - beds **#5 and #7**」→ 兩個下角
     「Sow ... in the empty bed, **between** the Krakka Root plants; bed **#6**」→ #6 在兩下角中間＝下中
   三處互相吻合 ⇒ 1 2 3 ／ 8 · 4 ／ 7 6 5。

   圓形（4）與方形（6）**沒有找到圖**，但 2×2 與 3×2 的外圈剛好就是 4 格與 6 格
   （這兩種矩形沒有內部格，外圈＝全部），與已證實的 3×3 是同一條規律。前端會標明這件事。 */
const PATCHES = [
  { id: 7128, beds: 4, cols: 2, rows: 2, verified: false },
  { id: 7129, beds: 6, cols: 3, rows: 2, verified: false },
  { id: 7130, beds: 8, cols: 3, rows: 3, verified: true },
];
const POTS = [6488, 6489, 14055, 14056, 14057];

/* ── 作物大類。晶草(碎晶)自成一類，其餘依 items.json 的分類歸「花卉／作物」。 */
const CRYSTAL_IDS = new Set([2, 3, 4, 5, 6, 7]);

/* ── 「這東西拿來幹嘛」的例外表 ───────────────────────────────────────────
   絕大多數作物的用途是資料算得出來的：`usedIn`（被幾個配方吃掉）與 `parentOf`
   （是幾種作物的配種父本）。但有兩樣**既不是製作素材、也不是配種父本**，
   而它們正好是整個園藝最多人在找的東西——沒有這行字，頁面會把它們顯示成「沒用途」。
   社群來源，出處記在 docs/gardening-rules.md，不要憑印象改。 */
const USE_NOTE = {
  8166: "陸行鳥夥伴突破等級上限：rank 10 起每餵 1 顆 +1 級，到 rank 20 共需 10 顆",
  8165: "餵食陸行鳥夥伴累積經驗值（訓練用）",
};

// ──────────────────────────────────────────────────────────────────────────

async function loadSeeds() {
  if (OFFLINE) {
    if (!existsSync(SEEDS_CACHE)) throw new Error(`--offline 但沒有快取：${SEEDS_CACHE}`);
    return JSON.parse(readFileSync(SEEDS_CACHE, "utf8"));
  }
  const res = await fetch(SEEDS_URL);
  if (!res.ok) throw new Error(`Teamcraft seeds.json HTTP ${res.status}`);
  const json = await res.json();
  if (!existsSync(CACHE_DIR)) mkdirSync(CACHE_DIR, { recursive: true });
  writeFileSync(SEEDS_CACHE, JSON.stringify(json), "utf8");
  return json;
}

const ix = loadIndexes();
const enItems = decode(readFileSync(O("en-items.msgpack")));
const meta = JSON.parse(readFileSync(D("_meta.json"), "utf8"));
const gamePatch = meta.gamePatch;
if (!gamePatch) throw new Error("data/_meta.json 沒有 gamePatch——不猜版本（版本號只寫在 _meta.json）");
const recipes = JSON.parse(readFileSync(D("recipes.json"), "utf8")).data;
const minions = JSON.parse(readFileSync(D("minions.json"), "utf8")).data;
const seeds = await loadSeeds();

/* 有 6 個園藝產物其實是**寵物**（洋蔥王子、茄子騎士…），其中幾隻只能靠園藝拿。
   這是「為什麼要種這個」最強的答案之一，但光看 items.json 只知道 category 是「寵物」。
   對回 minions.json 才拿得到收藏頁的 id 與「是不是只有園藝這條路」。 */
const minionByName = new Map(minions.map((m) => [m.name, m]));
function minionOf(name) {
  const m = minionByName.get(name);
  if (!m) return null;
  const src = m.sources || [];
  return {
    id: m.id,
    // 除了「園藝獲得」之外還有別條路嗎？沒有＝非種不可
    gardeningOnly: src.length > 0 && src.every((s) => String(s.type).includes("園藝")),
  };
}

const nameOf = (id) => ix.byId.get(id)?.name ?? `#${id}`;
const iconOf = (id) => ix.byId.get(id)?.icon ?? null;
const enOf = (id) => enItems[id]?.en ?? null;
const patchOf = (id) => ix.byId.get(id)?.patch ?? null;

/** 這個作物被哪些配方吃掉（前端的「拿來做什麼」）。 */
const usedInIndex = new Map();
for (const r of recipes) {
  for (const g of r.ingredients || []) {
    if (!usedInIndex.has(g.itemId)) usedInIndex.set(g.itemId, new Set());
    usedInIndex.get(g.itemId).add(r.itemId);
  }
}
function usedIn(productId) {
  const set = usedInIndex.get(productId);
  if (!set || !set.size) return null;
  const top = [...set]
    .map((id) => ({ id, name: ix.byId.get(id)?.name ?? null }))
    .filter((x) => x.name)
    .slice(0, 4);
  return { count: set.size, top };
}

/* 採集點種類 → 職業與地形。對照見 data/SCHEMA.md：0=礦脈 1=岩脈（採掘師）／2=良材 3=草場（園藝師）。
   職業名＝台服官方職業名（data/official-terms.json＝台服客戶端 ClassJob；站主 2026-10-10 拍板，舊名刻木匠…捕魚人只留作別名）。
   `resolveSources` 只回「採集」兩個字，但種子有沒有標等級差很多——沒有等級的「採集」等於沒說。 */
const GATHER_KIND = {
  0: [jobNameById(16), "礦脈"], 1: [jobNameById(16), "岩脈"],
  2: [jobNameById(17), "良材"], 3: [jobNameById(17), "草場"],
};
/** 把 obtainable-methods 的採集細節接回來（職業／等級／地形）。 */
function gatherDetail(seedId) {
  const m = (ix.obtain[String(seedId)] || []).find((x) => x.type === "gathering");
  if (!m) return null;
  const [job, terrain] = GATHER_KIND[m.gatheringType] ?? [null, null];
  if (!job) return m.level ? `採集 Lv.${m.level}` : null;
  return `${job} Lv.${m.level ?? "?"}（${terrain}）`;
}

/** 種子怎麼拿到。市場板單獨標記——它「永遠有」，會把「這東西只能配種」的事實蓋掉。 */
function seedSourceOf(seedId) {
  const all = resolveSources(seedId, ix).filter((s) => s.released !== false);
  const direct = all.filter((s) => s.type !== "market");
  return {
    sources: shortSources(seedId, direct), // 最多 3 筆，前端只顯示最上面 1～2 筆
    marketable: all.some((s) => s.type === "market"),
    // true＝除了市場板與配種之外沒別的管道，也就是「真的得自己配」
    crossOnly: direct.length === 0,
  };
}

/** 把 resolveSources 的結果壓成前端要的樣子。 */
function shortSources(id, list) {
  return list.slice(0, 3).map((s) => ({
    type: s.type,
    text: s.type === "gather" ? (gatherDetail(id) ?? describeSource(s)) : describeSource(s),
    gate: s.gate ? s.gate.label : null,
    npc: s.npcs?.[0] ? `${s.npcs[0].name}（${s.npcs[0].map} X:${s.npcs[0].x} Y:${s.npcs[0].y}）` : null,
  }));
}

/** 收成物**自己**能不能直接買／採。有的話「根本不必種」——跟種子的管道一樣是省時提示。
    例：野洋蔥、拉諾西亞萵苣、低地葡萄 NPC 商店就有，種它只是為了量產或順便拿種子。

    ⚠ 只收**可重複取得**的管道。薩維奈圓蔥有一筆 `quest`（任務獎勵），那是一次性的，
    拿它當「不必種」會直接騙人——那顆洋蔥你這輩子只拿得到一次，之後還是得種。
    同理排除副本掉落／寶箱這種看運氣的。 */
function productSourceOf(productId) {
  const direct = resolveSources(productId, ix).filter((s) =>
    s.released !== false && s.type !== "market" &&
    !(s.gate && (s.gate.kind === "once" || s.gate.kind === "rng")));
  return direct.length ? shortSources(productId, direct) : null;
}

/* ── 花卉：找出同種的 9 個顏色 ───────────────────────────────────────────
   不能用「種子 id + 1..9」——櫻花的幼苗(17546) 和花色(17048–17056) 不連號。
   改用名稱：原色花名去掉顏色前綴＝品種名，再回 items.json 撈同名的各色（分類必為「雜貨」）。 */
const COLOR_RX = new RegExp(`^(${COLOR_ORDER.join("|")})`);
function flowerColorsOf(productId) {
  const nm = ix.byId.get(productId)?.name;
  if (!nm) return null;
  const m = nm.match(COLOR_RX);
  if (!m) return null;
  const species = nm.slice(m[1].length);
  if (!species) return null;
  const found = [];
  for (const c of COLOR_ORDER) {
    const it = ix.items.data.find((i) => i.name === c + species && i.category === "雜貨");
    if (it) found.push({ color: c, item: it });
  }
  if (found.length !== 9) return null; // 湊不滿 9 色就不是花卉，寧可不收
  return { species, defaultColor: m[1], list: found };
}

// ──────────────────────────────────────────────────────────────────────────
// 組資料

// 台服還沒開放的，物品表裡沒有版本；沿用檔案裡原本標好的（patch-backfill 補的）
const prevPatch = new Map(existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")).data.map((e) => [e.productId, e.patch]) : []);
const entries = [];
for (const [pid, t] of Object.entries({ ...UPSTREAM_MISSING, ...seeds })) {
  const productId = Number(pid);
  const seedId = SEED_OVERRIDE[productId] ?? t.seedItemId;
  const fl = flowerColorsOf(productId);

  entries.push({
    productId,
    name: nameOf(productId),
    nameEn: enOf(productId),
    icon: iconOf(productId),
    kind: CRYSTAL_IDS.has(productId) ? "crystal" : fl ? "flower" : "crop",
    category: ix.byId.get(productId)?.category ?? null,
    seedId,
    seedName: nameOf(seedId),
    seedNameEn: enOf(seedId),
    seedIcon: iconOf(seedId),
    seed: seedSourceOf(seedId),
    duration: t.duration,
    crossBreeds: (t.crossBreeds || []).map((c) => ({
      baseSeedId: c.baseSeed,
      baseSeedName: nameOf(c.baseSeed),
      adjacentSeedId: c.adjacentSeed,
      adjacentSeedName: nameOf(c.adjacentSeed),
    })),
    flower: fl
      ? {
          species: fl.species,
          defaultColor: fl.defaultColor,
          colors: fl.list.map(({ color, item }) => {
            const isDefault = color === fl.defaultColor;
            const rec = COLOR_RECIPE[color] ?? { pomace: [], rng: false };
            return {
              color,
              id: item.id,
              name: item.name,
              icon: item.icon,
              hex: COLOR_HEX[color] ?? null,
              pomace: isDefault ? [] : rec.pomace,
              rng: isDefault ? false : rec.rng,
              isDefault,
            };
          }),
        }
      : null,
    usedIn: usedIn(productId),
    productSources: productSourceOf(productId),
    minion: minionOf(nameOf(productId)),
    useNote: USE_NOTE[productId] ?? null,
    patch: patchOf(productId) ?? t.patch ?? prevPatch.get(productId) ?? null,
  });
}
entries.sort((a, b) => a.productId - b.productId);

/* 「這個種子是誰的父本」——對那些既不是製作素材也不是寵物的作物來說，這就是它的用途。
   48 小時那批（塞爾法特爾沙果、瓦爾醋栗…）存在的意義幾乎只有當配種夥伴。
   只存 productId，名稱由前端從自己的索引取，免得同一份名字在檔案裡放兩次。 */
for (const e of entries) {
  const of = new Set();
  for (const other of entries) {
    for (const c of other.crossBreeds) {
      if (c.baseSeedId === e.seedId || c.adjacentSeedId === e.seedId) of.add(other.productId);
    }
  }
  of.delete(e.productId);
  e.parentOf = of.size ? [...of].sort((a, b) => a - b) : null;
}

/* 同一組（本株×鄰株）可能配出不只一種東西——遊戲是隨機挑一個。標出來，
   否則使用者會以為配方是確定的，等了 5 天才發現拿到另一種。
   注意：其中好幾組的「另一個結果」就是本株自己的作物，也就是「這次沒配到」。 */
const comboIndex = new Map();
for (const e of entries) {
  for (const c of e.crossBreeds) {
    const k = `${c.baseSeedId}x${c.adjacentSeedId}`;
    if (!comboIndex.has(k)) comboIndex.set(k, []);
    comboIndex.get(k).push(e.productId);
  }
}
for (const e of entries) {
  for (const c of e.crossBreeds) {
    const others = comboIndex.get(`${c.baseSeedId}x${c.adjacentSeedId}`).filter((id) => id !== e.productId);
    if (others.length) c.alsoYields = others.map((id) => ({ id, name: nameOf(id) }));
  }
}

/** 消耗品（油粕／土壤）哪裡買。只寫最上面一筆——使用者要的是「去哪弄」不是完整清單。 */
const buyText = (id) => {
  const s = resolveSources(id, ix).filter((x) => x.released !== false && x.type !== "market")[0];
  if (!s) return ix.byId.get(id)?.marketable ? "市場板" : null;
  return s.type === "gather" ? (gatherDetail(id) ?? describeSource(s)) : describeSource(s);
};

const rules = {
  // 花色：施油粕，不是配種。順序無關、每現實小時 1 次、只對未成熟的花有效。
  pomace: POMACE.map((p) => ({ ...p, id: p.id, name: nameOf(p.id), icon: iconOf(p.id), buy: buyText(p.id) })),
  colorOrder: COLOR_ORDER.slice(0, 9),
  colorHex: COLOR_HEX,
  pomacePerHour: 1,
  // 土壤
  soils: SOILS.map((s) => ({
    family: s.family,
    effect: s.effect,
    useFor: s.useFor,
    grades: [0, 1, 2].map((k) => ({ grade: k + 1, id: s.base + k, name: nameOf(s.base + k), buy: buyText(s.base + k) })),
  })),
  plainSoil: { id: PLAIN_SOIL, name: nameOf(PLAIN_SOIL), effect: "無任何加成", buy: buyText(PLAIN_SOIL) },
  // 配種機制
  crossbreed: {
    decidedAt: "planting",          // 種下的瞬間就判定，不是收成時
    adjacencyOrder: ["右", "下", "上", "左"], // 取第一個能配的鄰床
    yields: "seed",                 // 收成時額外掉「目標種子」，本株田仍長本株自己的作物
    needsNonEmptyNeighbour: true,   // 旁邊是空床就不會配種
    potsCanCross: false,            // 花盆不能配種
    // cols/rows ＝ 外圈所在的矩形；編號自左上角順時針。verified ＝ 排列有圖可考
    patches: PATCHES.map((p) => ({
      id: p.id, name: nameOf(p.id), beds: p.beds, cols: p.cols, rows: p.rows, verified: p.verified,
    })),
    pots: POTS.map((id) => ({ id, name: nameOf(id) })),
  },
  // 照料
  care: { wiltHours: 48, witherHours: 24, fertilizerPercentPerUse: 1, safeAfterRipe: true },
};

const out = {
  schema: "gardening",
  patch: gamePatch,
  updated: new Date().toISOString().slice(0, 10),
  source:
    "ffxiv-teamcraft/seeds.json（配方與時數）；data/items.json（台服官方物品名／圖示／分類）；" +
    "out_data/en-items.msgpack（英文名）；scripts/lib/game-sources.mjs（種子取得管道）；" +
    "data/recipes.json（用途）；遊戲機制常數見 docs/gardening-rules.md",
  count: entries.length,
  rules,
  data: entries,
};

// ── 摘要 ──────────────────────────────────────────────────────────────────
const prev = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : null;
const flowers = entries.filter((e) => e.flower);
const noTwName = entries.filter((e) => /^#\d+$/.test(e.name));
const ambiguous = [...comboIndex.values()].filter((v) => v.length > 1).length;
const crossOnly = entries.filter((e) => e.seed.crossOnly);

console.log(`園藝資料　台服版本 ${gamePatch}`);
console.log(`  作物條目      ${entries.length}（花卉 ${flowers.length}／晶草 ${entries.filter((e) => e.kind === "crystal").length}／其餘 ${entries.filter((e) => e.kind === "crop").length}）`);
console.log(`  花色道具      ${flowers.reduce((n, e) => n + e.flower.colors.length, 0)} 件（${flowers.length} 種 × 9 色）`);
console.log(`  配種組合      ${comboIndex.size}（其中 ${ambiguous} 組會隨機產出多種結果）`);
console.log(`  只能配種取得   ${crossOnly.length} 種種子（除市場板外沒有別的管道）`);
console.log(`  寵物            ${entries.filter((e) => e.minion).length} 隻（其中 ${entries.filter((e) => e.minion?.gardeningOnly).length} 隻只能靠園藝）`);
console.log(`  產物本身可直接取得 ${entries.filter((e) => e.productSources).length} 種（種它只是為了量產／拿種子）`);
{
  const noUse = entries.filter((e) => !e.usedIn && !e.parentOf && !e.minion && !e.useNote && e.kind !== "flower");
  console.log(`  說不出用途的     ${noUse.length}${noUse.length ? `（${noUse.map((e) => e.name).join("、")}）` : ""}`);
}
console.log(`  無台服名      ${noTwName.length}${noTwName.length ? `（${noTwName.map((e) => e.productId).join("、")}，前端會擋掉）` : ""}`);
if (prev) {
  const prevIds = new Set((prev.data || []).map((e) => e.productId));
  const added = entries.filter((e) => !prevIds.has(e.productId));
  const removed = (prev.data || []).filter((e) => !entries.some((x) => x.productId === e.productId));
  if (added.length) console.log(`  新增          ${added.map((e) => `${e.productId} ${e.name}`).join("、")}`);
  if (removed.length) console.log(`  移除          ${removed.map((e) => `${e.productId} ${e.name}`).join("、")}`);
  const norm = (l) => (l || []).map((c) => `${c.baseSeedId}x${c.adjacentSeedId}`).sort().join(",");
  for (const e of entries) {
    const p = (prev.data || []).find((x) => x.productId === e.productId);
    if (!p) continue;
    if (norm(p.crossBreeds) !== norm(e.crossBreeds)) console.log(`  配方變更      ${e.productId} ${e.name}：「${norm(p.crossBreeds) || "（無）"}」→「${norm(e.crossBreeds) || "（無）"}」`);
    if (p.seedId !== e.seedId) console.log(`  種子變更      ${e.productId} ${e.name}：${p.seedId} ${p.seedName} → ${e.seedId} ${e.seedName}`);
    if (p.duration !== e.duration) console.log(`  時數變更      ${e.productId} ${e.name}：${p.duration}h → ${e.duration}h`);
  }
}

const json = JSON.stringify(out) + "\n";
console.log(`\n  輸出大小      ${(Buffer.byteLength(json) / 1024).toFixed(1)} KB（原 ${prev ? (Buffer.byteLength(readFileSync(OUT, "utf8")) / 1024).toFixed(1) : "—"} KB）`);
if (!APPLY) {
  console.log("\n  dry-run，未寫入。加 --apply 才寫 data/gardening.json");
} else {
  writeFileSync(OUT, json, "utf8");
  console.log(`\n  ✓ 已寫入 ${OUT}`);
}
