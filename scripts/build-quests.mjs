// build-quests.mjs — 任務查詢（/tools/quest-finder/）的資料層：data/quests/
//
// 回答的問題：「這個任務在哪接、幾級、前面卡著什麼、給什麼？」——用台服任務名查。
// 第二輪路線圖 `quest-finder`。
//
// 輸出兩層（同 item-sources 的思路：先載小的、點開才載細節）：
//   data/quests/_index.json   搜尋用：[id, 名稱, 等級, 資料片序, 手帳章節序, 區域序, 旗標]（5,132 筆）
//   data/quests/<資料片>.json  細節：接取 NPC＋座標、前置任務、物品報酬、金幣
//
// 資料來源（全部是台服官方字串，查不到就留空、前端整行不顯示）：
//   ⚠ 2026-10-10 起名稱類一律**台服客戶端解包優先**（scripts/lib/tc-datamining.mjs）、Teamcraft 後備——
//   Teamcraft 的台服語系檔停在 7.2，7.25 的 49 個新任務（輝鱗族、新月島、幻影武器、希爾迪布蘭德…）它沒有，
//   舊任務也有 30 個用字已被官方改掉（英雄挽歌→英雄輓歌）、39 個中點不同。站主 10-10 拍板以客戶端為準。
//   任務名     台服客戶端 Quest.Name（去掉私用區的任務圖示字元）→ out_data/tw-quests.json
//              （**兩邊都沒有台服名的任務整筆不收**＝台服未開放；台服客戶端只含台服已開放的內容）
//   交付物品   台服客戶端 Quest 的 Script{Instruction}＝RITEMn 的參數（物品 id，601 個任務）。**沒有數量欄**，
//              所以只列物品；物品名取 data/items.json 的台服名，查不到的（任務專用的 EventItem）不列。
//   章節的編號   台服客戶端 Quest.JournalGenre（**不可以用 XIVAPI 的**：全球版重編過，見 §4.122）
//   等級／區域／前置／接取 NPC／接取點   XIVAPI v2 Quest（快取 out_data/cache/quests-v2.json，
//              build-system-unlocks.mjs 建的）＋ Level（快取 out_data/cache/levels-all.json）
//   報酬       XIVAPI v2 Quest 的 Reward／OptionalItemReward（快取 out_data/cache/quest-finder-rewards.json）。
//              **只收 sheet 是 Item 的**——Reward 是多型欄位，可能指向別張表，照 id 去查 items.json
//              會對到毫不相干的物品（同 §4.10 的坑）。物品名一律取 data/items.json 的台服名。
//   章節名     台服客戶端 JournalGenre.Name → tw-locales 的 journalGenre
//   區域名     台服客戶端 PlaceName → out_data/places.msgpack 的 twPlaces（Quest.PlaceName）
//   NPC 名     台服客戶端 ENpcResident.Singular → data/npcs.json → out_data/npcs.msgpack 的 twNpcs
//   座標       data/maps.json（Level 的 X/Z 換算，公式同 build-system-unlocks.mjs）
//   資料片名   data/official-terms.json（台服客戶端 ExVersion 的官方名；10-10 前取 dungeons.json 的舊寫法）
//
// 同名任務 70 組（各城市各一份之類的）：**一律以 id 為鍵**，前端列表會把區域印出來讓人分得開。
//
// 執行（repo 根目錄）：
//   node scripts/build-quests.mjs             # dry-run，印覆蓋率與大小
//   node scripts/build-quests.mjs --apply     # 寫入 data/quests/
//   node scripts/build-quests.mjs --offline   # 報酬快取不在就中止，不連網

import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { decode } from "@msgpack/msgpack";
import { xiv } from "./lib/xivapi.mjs";
import { loadTwLocales, twName } from "./lib/tw-locales.mjs";
import { isTw, isTranslated } from "./lib/tw-text.mjs";
import { loadTcSheet } from "./lib/tc-datamining.mjs";
import { isOddOfficial } from "./lib/official-odd-names.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data");
const OUT = join(ROOT, "out_data");
const CACHE = join(OUT, "cache");
const DEST = join(DATA, "quests");
const argv = process.argv.slice(2);
const apply = argv.includes("--apply");
const offline = argv.includes("--offline");
const today = new Date().toISOString().slice(0, 10);
const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));

async function main() {
  const twQuests = readJson(join(OUT, "tw-quests.json"));
  const qcache = join(CACHE, "quests-v2.json");
  if (!existsSync(qcache)) throw new Error(`找不到 ${qcache}——先跑 node scripts/build-system-unlocks.mjs（它會建這份快取）`);
  const quests = readJson(qcache);
  const levels = new Map(readJson(join(CACHE, "levels-all.json")).map((r) => [r.id, r.f]));
  const rewardRows = await xiv.sheet(
    "Quest",
    "Reward[].Name,ItemCountReward,OptionalItemReward[].Name,OptionalItemCountReward,GilReward",
    { cache: join(CACHE, "quest-finder-rewards.json"), offline, label: "Quest 報酬：" },
  );
  const rewardById = new Map(rewardRows.map((r) => [r.id, r.f]));

  const items = new Map(readJson(join(DATA, "items.json")).data.map((x) => [x.id, x]));
  const npcs = new Map(readJson(join(DATA, "npcs.json")).data.map((n) => [n.id, n]));
  const npcMsg = decode(readFileSync(join(OUT, "npcs.msgpack")));
  const places = decode(readFileSync(join(OUT, "places.msgpack")));
  const maps = new Map(readJson(join(DATA, "maps.json")).data.map((m) => [m.id, m]));
  const tw = await loadTwLocales();
  const msqIds = new Set(readJson(join(DATA, "msq.json")).data.map((x) => x.id));
  // 資料片名：台服官方（data/official-terms.json，由 build-official-terms.mjs 從客戶端 ExVersion 產生）
  const expName = new Map(readJson(join(DATA, "official-terms.json")).expansions.map((e) => [e.ex, e.name]));

  // 台服客戶端（名稱優先來源）
  const clean = (s) => String(s || "").replace(/[\uE000-\uF8FF]/g, "").trim();
  const tcQuest = new Map((await loadTcSheet("Quest", { offline })).map((r) => [r.id, r]));
  /* 名稱走 lib/client-names.mjs 的 clientNameMap()：客戶端解包落後時（2026-11-17，台服 7.3）已疊上 Teamcraft 那一版的
     新條目與官方改譯（任務 +29、改譯 3；NPC +457；地名 +79）。tcQuest 留著讀交付物品那些非名稱欄位。 */
  const { clientNameMap, officialDots } = await import("./lib/client-names.mjs");
  const cQuest = await clientNameMap("quest", { offline });
  const tcNpc = await clientNameMap("npc", { offline });
  const tcPlace = await clientNameMap("place", { offline });
  const tcGenre = new Map((await loadTcSheet("JournalGenre", { offline })).map((r) => [r.id, clean(r.Name)]));
  const pick = (...c) => c.find((x) => x && isTw(x)) || null;
  // 任務名另外認 scripts/lib/official-odd-names.mjs 的特例（「●明●●極限●星球」「Hello, World」是正式主線任務）
  const questName = (id) => pick(cQuest.get(id), twQuests[id]?.tw)
    || (isOddOfficial("quest", id) ? cQuest.get(id) || clean(tcQuest.get(id)?.Name) || twQuests[id]?.tw || null : null);
  const npcName = (id) => (id ? pick(tcNpc.get(id), npcs.get(id)?.name, twName(npcMsg.twNpcs, id)) : null);
  const placeName = (id) => (id ? pick(tcPlace.get(id), twName(places.twPlaces, id)) : null);
  // 分類名的後備（Teamcraft tw-journal-genre）帶著「·」——台服 7.3 的「支線任務：安穆・艾蘭」客戶端還沒有，就從那邊來（2026-11-17）
  const genreName = (id) => (id ? officialDots(pick(tcGenre.get(id), twName(tw.journalGenre, id))) : null);
  // 交付物品：Script{Instruction}[i] 是 RITEMn 時，Script{Arg}[i] 是物品 id
  const INSTR = Array.from({ length: 50 }, (_, i) => [`Script{Instruction}[${i}]`, `Script{Arg}[${i}]`]);
  const turnInOf = (id) => {
    const r = tcQuest.get(id);
    if (!r) return [];
    const out = [];
    for (const [ik, ak] of INSTR) if (/^RITEM\d*$/.test(r[ik] || "")) { const it = Number(r[ak]); if (it && !out.includes(it)) out.push(it); }
    return out;
  };
  let nameFromClient = 0, nameFromTc = 0, turnInQuests = 0, turnInDropped = 0;
  const itemName = (id) => {
    const n = items.get(id)?.name;
    return n && isTranslated(n) && n !== "Gil" ? n : null;
  };
  function coordsOf(levelId) {
    const lv = levels.get(levelId);
    if (!lv) return null;
    const m = maps.get(lv["Map@as(raw)"]);
    if (!m) return null;                                    // 副本／室內的實例地圖：沒有底圖，算不出座標
    const c = (m.sizeFactor ?? 100) / 100;
    const conv = (w, o) => Math.round(((41 / c) * ((w + o) * c + 1024) / 2048 + 1) * 10) / 10;
    return { mapId: m.id, mapName: m.name, x: conv(lv.X, m.offsetX ?? 0), y: conv(lv.Z, m.offsetY ?? 0) };
  }

  // 字串表（索引裡存序號，前端一次展開）
  const table = () => { const list = [], pos = new Map(); return { list, idx(s) { if (s == null) return -1; if (!pos.has(s)) { pos.set(s, list.length); list.push(s); } return pos.get(s); } }; };
  const genres = table(), placesT = table(), exps = [];
  const expIdx = new Map();

  const cover = { total: 0, lv: 0, place: 0, npc: 0, at: 0, prev: 0, rwQuests: 0, rwItems: 0, rwItemsTw: 0, otherSheet: 0, gil: 0 };
  const index = [];
  const shards = new Map();      // 資料片序 → { npcs: table, maps: table, data: {} }
  const dupNames = new Map();

  for (const q of quests) {
    const name = questName(q.id);
    if (!name) continue;
    if (name === cQuest.get(q.id)) nameFromClient++; else nameFromTc++;
    const f = q.f;
    cover.total++;
    dupNames.set(name, (dupNames.get(name) || 0) + 1);

    const lv = f.ClassJobLevel?.[0] || null;
    if (lv) cover.lv++;
    const ex = f["Expansion@as(raw)"] ?? 0;
    if (!expIdx.has(ex)) { expIdx.set(ex, exps.length); exps.push({ id: ex, name: expName.get(ex) || null, n: 0 }); }
    const ei = expIdx.get(ex);
    exps[ei].n++;
    // 章節編號只能用客戶端自己的：全球版改版時會重編 JournalGenre（7.4 起多半差 2），拿 XIVAPI 的編號查台服名，
    // 4,073 個任務會對到別的章節，而且每個看起來都是正常的章節名（2026-10-03～12-26 就是這樣）。
    const genre = genreName(+(tcQuest.get(q.id)?.JournalGenre || 0));
    const place = placeName(f["PlaceName@as(raw)"]);
    if (place) cover.place++;
    const flags = msqIds.has(q.id) ? 1 : 0;
    index.push([q.id, name, lv || 0, ei, genres.idx(genre || null), placesT.idx(place || null), flags]);

    // ── 細節 ──
    if (!shards.has(ei)) shards.set(ei, { npcs: table(), maps: table(), data: {} });
    const sh = shards.get(ei);
    const det = {};
    const issuer = npcName(f["IssuerStart@as(raw)"]);
    if (issuer) { cover.npc++; det.n = sh.npcs.idx(issuer); }
    const at = issuer ? coordsOf(f["IssuerLocation@as(raw)"]) : null;    // 沒有 NPC 名就不給座標（只剩一個點，說不出是誰）
    if (at) { cover.at++; det.a = [sh.maps.idx(at.mapId + "|" + at.mapName), at.x, at.y]; }
    const prev = (f["PreviousQuest@as(raw)"] || []).filter((p) => p && questName(p));   // 與收錄條件同一道守門，否則連結點了是空的
    if (prev.length) { cover.prev++; det.p = prev; }
    const rw = rewardById.get(q.id);
    if (rw) {
      const take = (refs, counts) => {
        const out = [];
        (refs || []).forEach((r, i) => {
          if (!r || !r.row_id) return;
          if (r.sheet !== "Item") { cover.otherSheet++; return; }
          cover.rwItems++;
          const nm = itemName(r.row_id);
          if (!nm) return;
          cover.rwItemsTw++;
          const it = items.get(r.row_id);
          out.push([r.row_id, nm, (counts && counts[i]) || 1, it && it.marketable ? 1 : 0]);
        });
        return out;
      };
      const r1 = take(rw.Reward, rw.ItemCountReward);
      const r2 = take(rw.OptionalItemReward, rw.OptionalItemCountReward);
      if (r1.length) det.r = r1;
      if (r2.length) det.o = r2;
      if (r1.length || r2.length) cover.rwQuests++;
      if (rw.GilReward > 0) { det.g = rw.GilReward; cover.gil++; }
    }
    // 需交付物品（只列物品、不列數量——資料裡沒有數量欄，不猜）
    const turnIn = [];
    for (const it of turnInOf(q.id)) {
      const nm = itemName(it);
      if (!nm) { turnInDropped++; continue; }
      turnIn.push([it, nm, items.get(it)?.marketable ? 1 : 0]);
    }
    if (turnIn.length) { det.t = turnIn; turnInQuests++; }
    if (Object.keys(det).length) sh.data[q.id] = det;
  }

  // ── 閘門 ──
  const fatal = [];
  if (cover.total < 5000) fatal.push(`有台服名的任務只有 ${cover.total} 筆（預期 5,000 以上），tw-quests 或快取可能壞了`);
  const noExp = exps.filter((e) => !e.name);
  if (noExp.length) fatal.push(`資料片 ${noExp.map((e) => e.id).join(",")} 在 dungeons.json 查不到名稱`);
  for (const s of [...genres.list, ...placesT.list]) if (s != null && !isTw(s)) fatal.push(`字串沒過台服守門：${s}`);

  const pct = (n) => (n / cover.total * 100).toFixed(1) + "%";
  console.log(`\n台服任務 ${cover.total} 筆（Quest 全表 ${quests.length}）`);
  console.log(`  等級        ${cover.lv}（${pct(cover.lv)}）`);
  console.log(`  區域        ${cover.place}（${pct(cover.place)}）`);
  console.log(`  接取 NPC    ${cover.npc}（${pct(cover.npc)}）`);
  console.log(`  NPC＋座標   ${cover.at}（${pct(cover.at)}）——沒有的整行不顯示`);
  console.log(`  前置任務    ${cover.prev}（${pct(cover.prev)}）`);
  console.log(`  物品報酬    ${cover.rwQuests} 個任務；物品 ${cover.rwItems} 件中 ${cover.rwItemsTw} 件有台服名（${(cover.rwItemsTw / cover.rwItems * 100).toFixed(1)}%）；非 Item 表的報酬 ${cover.otherSheet} 筆略過`);
  console.log(`  金幣報酬    ${cover.gil}`);
  console.log(`  同名任務    ${[...dupNames.values()].filter((n) => n > 1).length} 組（以 id 為鍵）`);
  console.log(`  資料片      ${exps.map((e) => `${e.name} ${e.n}`).join("、")}`);
  console.log(`  任務名來源  台服客戶端 ${nameFromClient}、Teamcraft 後備 ${nameFromTc}`);
  console.log(`  需交付物品  ${turnInQuests} 個任務（物品查不到台服名而不列 ${turnInDropped} 件）`);

  // ── 輸出 ──
  const files = {};
  files["_index.json"] = {
    schema: "quests-index", updated: today,
    source: "台服客戶端解包 Quest／ENpcResident／PlaceName／JournalGenre（優先）＋ out_data/tw-quests.json、tw-locales、places.msgpack（後備）＋ XIVAPI v2 Quest／Level；資料片名取自 data/official-terms.json",
    note: "data: [id, 名稱, 等級, 資料片序, 章節序(-1=無), 區域序(-1=無), 旗標(1=主線)]。細節依資料片分片，檔名 = 資料片的 id（exps[].id）。同名任務以 id 區分。",
    count: index.length,
    exps: exps.map((e) => ({ id: e.id, name: e.name, n: e.n })),
    genres: genres.list, places: placesT.list,
    data: index,
  };
  for (const [ei, sh] of shards) {
    files[exps[ei].id + ".json"] = {
      schema: "quests-detail", exp: exps[ei].id,
      note: "data[id]: n=接取 NPC 序、a=[地圖序, x, y]、p=前置任務 id、r=物品報酬、o=可選報酬（[物品 id, 名稱, 數量, 可交易]）、g=金幣。maps 的值是 \"mapId|地圖名\"。",
      npcs: sh.npcs.list, maps: sh.maps.list, data: sh.data,
    };
  }
  let raw = 0, gz = 0;
  for (const [f, v] of Object.entries(files)) {
    const s = JSON.stringify(v);
    raw += s.length; gz += gzipSync(s).length;
    console.log(`  ${f.padEnd(12)} ${(s.length / 1024).toFixed(0).padStart(5)} KB　gzip ${(gzipSync(s).length / 1024).toFixed(0).padStart(4)} KB`);
  }
  console.log(`  合計 ${(raw / 1024).toFixed(0)} KB　gzip ${(gz / 1024).toFixed(0)} KB`);

  if (fatal.length) { console.error("\n✗ 中止："); fatal.forEach((x) => console.error("   " + x)); process.exit(1); }
  if (!apply) { console.log("\ndry-run（加 --apply 寫入 data/quests/）"); return; }
  mkdirSync(DEST, { recursive: true });
  for (const f of readdirSync(DEST)) if (!(f in files)) rmSync(join(DEST, f));
  for (const [f, v] of Object.entries(files)) writeFileSync(join(DEST, f), JSON.stringify(v));
  console.log(`\n已寫入 data/quests/（${Object.keys(files).length} 檔）`);
}

main().catch((e) => { console.error(e); process.exit(1); });
