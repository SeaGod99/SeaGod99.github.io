// build-site-index.mjs — 產生 data/site-index.json（全站搜尋面板的索引）
//
// 解決的問題：站上有 30 個工具，命令面板（Ctrl/⌘K）只搜得到「工具名稱」。
// 使用者想找的其實常常是**一個東西**——「星極房裡的那隻寵物叫什麼」「拂曉這張卡在哪」——
// 而他不會知道那屬於哪個工具頁。
//
// 索引收什麼：**「站內有專屬頁面、且該頁可以用 ?id= 直接捲到」的東西**。
//   坐騎／寵物／樂譜／鳥鞍／髮型／表情／幻卡／青魔法／探索筆記／討伐目標 → 收藏頁 ?id=<keyOf>
//   魚 → 釣魚頁（它自己的 keyOf 是純 itemId）
//   副本 → 接 /tools/duty-codex/，`?id=duty:<名稱>`（該頁把它當篩選，不是捲動錨點）
//
// 索引**不收**一般物品（45,548 筆）：那會讓索引膨脹十倍，而且市場查價頁本來就能搜。
// 前端在搜尋結果最後固定附一條「🔎 到市場查價搜『…』」保底，涵蓋所有沒進索引的東西。
//
// `?id=` 的值是**各收藏頁 keyOf 的輸出**，各頁格式不同（多數 'id:<id>'，寵物頁是純數字）。
// 這裡照各頁的實際設定產生，不統一格式——那是各頁的存檔鍵，改它會動到使用者進度（§2.5）。
// 規約見 docs/deep-links.md。
//
// 執行（repo 根目錄）：
//   node scripts/build-site-index.mjs            # dry-run
//   node scripts/build-site-index.mjs --apply

import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { isTw, isTranslated } from "./lib/tw-text.mjs";
import { isOddOfficial } from "./lib/official-odd-names.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data");
const apply = process.argv.includes("--apply");

// 每一類：[顯示標籤, 資料檔, 目的地路徑, 取名與 keyOf 的函式]
// keyOf 的寫法必須與該收藏頁的設定一致——對不上的話 ?id= 會安靜地捲不到東西。
const SOURCES = [
  ["坐騎", "mounts", "collections/mounts/", (x) => ["id:" + x.id, x.name]],
  ["寵物", "minions", "minions/", (x) => [String(x.id), x.name], { latin: true }],   // 純數字：沿用舊存檔格式
  ["樂譜", "orchestrion", "collections/orchestrion/", (x) => ["id:" + x.id, x.name], { latin: true }],
  ["鳥鞍", "barding", "collections/barding/", (x) => ["id:" + x.id, x.name]],
  ["時尚配飾", "ornaments", "collections/ornaments/", (x) => ["id:" + x.id, x.name]],
  ["臉部配件", "facewear", "collections/ornaments/", (x) => ["glasses:" + x.id, x.name]],   // 併在時尚配飾頁；keyOf 前綴同該頁（色版名走 aliases）
  ["髮型", "hairstyles", "collections/hairstyles/", (x) => ["id:" + x.id, x.name]],
  ["表情", "emotes", "collections/emotes/", (x) => ["id:" + x.id, x.name]],
  ["幻卡", "triple-triad", "collections/triple-triad/", (x) => ["id:" + x.id, x.name], { latin: true }],
  ["青魔法", "blue-magic", "collections/blue-magic/", (x) => ["id:" + x.id, x.name]],
  ["探索筆記", "exploration-log", "collections/exploration-log/", (x) => ["id:" + x.id, x.name]],
  ["魚", "fishes", "tools/fishing/", (x) => [String(x.itemId), x.name]],
  // 副本圖鑑的 ?id= 是 `duty:<名稱>`，語意與解鎖索引的 `sys:`／`job:` 同一套（docs/deep-links.md §2.1）。
  // 它不像追蹤頁那樣「捲到某張卡」，而是把該頁篩到只剩那一個副本——520 張卡捲過去不如直接篩。
  ["副本", "dungeons", "tools/duty-codex/", (x) => ["duty:" + x.id, x.name]],   // 10-03 起用 dungeons.json 的 id（5 組同名，用名稱會篩出好幾張）
];

/* { latin: true }：台服官方名本來就是拉丁字的（樂譜「Answers」「Heavensward」114 首、幻卡「2B」「9S」11 張、
   寵物「Nano Lord」「2B」2 隻——都與台服客戶端逐字相同，頁面也照樣顯示）。isTw() 要求有漢字，會把它們當成
   「沒有台服名」擋掉，面板就搜不到頁面上明明有的東西。這幾類改用 isTranslated()（只擋假名與內部佔位列），
   與各頁的 include() 一致；坐騎、鳥鞍不放行——它們的頁面把「名稱＝英文名」當成未翻譯（2026-10-11）。 */

// 排在**整份索引最後**的類別（在討伐目標／文書／系統解鎖／職業行會之後）。
// 面板目前只取「索引順序的前 40 筆」、不依相關度排序（第二輪路線圖 cmd-palette-ranking），
// 成就 3,349 筆若排在前面，短字查詢會被成就佔滿——例如搜「騎士」，名字含騎士的成就
// 會把職業行會那一筆擠出前 40。面板改成依相關度排序之前，大類別一律放這裡。
const TAIL_SOURCES = [
  ["成就", "achievements", "collections/achievements/", (x) => ["id:" + x.id, x.name]],
];

async function main() {
  const types = [];
  const rows = [];
  const report = [];

  // 與前端 assets/js/patch-gate.js 的 released() 同一套比對（"7.4" 補成 7.40 再比）。
  // 頁面用它擋掉台服還沒開放的條目，索引若不擋，面板會列出一筆點進去卻捲不到的東西。
  const gamePatch = JSON.parse(await readFile(join(DATA, "_meta.json"), "utf8")).gamePatch;
  const pnum = (p) => { const m = p == null ? null : String(p).match(/^(\d+)\.(\d+)/); return m ? parseFloat(`${m[1]}.${m[2].padEnd(2, "0")}`) : null; };
  const released = (p) => { const v = pnum(p), g = pnum(gamePatch); return v == null || g == null || v <= g; };

  async function addSource([label, file, path, fn, opt = {}]) {
    const db = JSON.parse(await readFile(join(DATA, `${file}.json`), "utf8"));
    const ti = types.length;
    types.push({ label, path, patch: file });
    let n = 0, noTw = 0, gated = 0, aliased = 0;
    for (const e of db.data) {
      const [key, name] = fn(e);
      // 無台服繁中名＝台服未開放，本來就不該被搜到（鐵則）
      if (!name || !(isTw(name) || (opt.latin && isTranslated(name)))) { noTw++; continue; }
      if (!released(e.patch)) { gated++; continue; }
      /* 第 4 欄 aliases（2026-10-11）：社群站舊譯名、上一版的官方名（patch-collection-names-client.mjs 收的）。
         面板比對名稱時也比它，顯示的仍是現名——搜「白風」找得到「純白微風」。 */
      const al = (e.aliases || []).filter((a) => isTw(a) && a !== name);
      if (al.length) { aliased++; rows.push([name, ti, key ?? null, al]); }
      else rows.push(key == null ? [name, ti] : [name, ti, key]);
      n++;
    }
    report.push(`${label} ${n}${noTw ? `（略過無台服名 ${noTw}）` : ""}${gated ? `（略過版本 > ${gamePatch} ${gated}）` : ""}${aliased ? `（含別名 ${aliased}）` : ""}`);
  }
  for (const s of SOURCES) await addSource(s);

  // 討伐目標（資料是「12 組 × 條目 × 目標」的巢狀，同一隻怪跨職業重複，依 baseId 去重）
  {
    const db = JSON.parse(await readFile(join(DATA, "hunting-log.json"), "utf8"));
    const ti = types.length;
    types.push({ label: "討伐目標", path: "collections/hunting-log/" });
    const seen = new Map();
    for (const g of db.data) for (const e of g.entries) for (const t of e.targets) {
      if (!seen.has(t.baseId)) seen.set(t.baseId, t.name);
    }
    for (const [id, name] of seen) rows.push([name, ti, String(id)]);
    report.push(`討伐目標 ${seen.size}`);
  }

  /* 文書（relic-note.json）。使用者想搜的是「火天文書」——那是道具名，
     所以名稱就是索引鍵。key 用 `book:<書名>`，語意同副本圖鑑的 `duty:`：
     不捲到某一列，而是把頁面切到那一本。 */
  {
    const db = JSON.parse(await readFile(join(DATA, "relic-note.json"), "utf8"));
    const ti = types.length;
    types.push({ label: "文書", path: "tools/relic-note/" });
    for (const b of db.data) rows.push([b.name, ti, "book:" + b.name]);
    report.push(`文書 ${db.data.length}`);
  }

  // 系統解鎖與職業行會（system-unlocks.json 的兩個陣列）
  // 使用者想搜的是「金碟怎麼開」「機工士在哪轉職」，而不是工具名，所以名稱才是索引鍵。
  // key 用 sys:<key> / job:<縮寫>，對應 tools/unlock-index/ 的 data-key。
  {
    const db = JSON.parse(await readFile(join(DATA, "system-unlocks.json"), "utf8"));
    const tiSys = types.length;
    types.push({ label: "系統解鎖", path: "tools/unlock-index/" });
    for (const s of db.data) rows.push([s.name, tiSys, "sys:" + s.key, ...(s.aliases ? [s.aliases] : [])]);   // 第 4 欄＝舊名，搜得到但不顯示
    const tiJob = types.length;
    types.push({ label: "職業行會", path: "tools/unlock-index/" });
    for (const j of db.jobs) rows.push([j.name, tiJob, "job:" + j.abbr]);
    report.push(`系統解鎖 ${db.data.length}、職業行會 ${db.jobs.length}`);
  }

  /* 貨幣／部族／部隊工房／商店 NPC（2026-11-24，第五輪 ②）：打「雙色寶石」「喬納森」「庫洛獎狀」原本什麼都搜不到。
     這幾頁的深連結參數不是 ?id=（貨幣頁 ?c=、部族頁 ?tribe=、NPC 商店目錄 ?m=&q=），所以類別帶 `qs: true`：
     key 本身就是**查詢字串**（未編碼），面板用 URLSearchParams 編碼後接在 `?` 後面（assets/js/nav.js 的 entryToRow）——目標頁一個都不用改。
     部隊工房本來就吃 ?id=<itemId>，照一般類別。 */
  {
    /* key 存**未編碼**的 `m=3&q=喬納森`，面板用 URLSearchParams 編碼後才接到網址（nav.js entryToRow）。
       存編碼過的會讓 448 個 NPC 名每個中文字變成 9 個字元，索引 gzip 多 6KB。代價是值裡不能有 & = + % #
       （URLSearchParams 解析時有特殊意義）——出現就中止，別讓面板安靜地連錯。 */
    const qs = (o) => Object.entries(o).map(([k, v]) => {
      if (/[&=+%#]/.test(String(v))) { console.error(`✗ 深連結的值含 & = + % #：${k}=${v}`); process.exit(1); }
      return `${k}=${v}`;
    }).join("&");
    // 貨幣：與貨幣變現頁同一道篩選（過版本閘門、兌換品至少 3 件），不然面板列得出、頁面卻選不到
    const cs = JSON.parse(await readFile(join(DATA, "currency-shop.json"), "utf8")).data;
    let ti = types.length, n = 0;
    types.push({ label: "貨幣", path: "tools/gc-exchange/", qs: true });
    for (const c of cs) { if (!isTw(c.name) || !released(c.patch) || (c.items || []).length < 3) continue; rows.push([c.name, ti, qs({ c: c.id })]); n++; }
    report.push(`貨幣 ${n}`);
    // 部族：部族頁 ?tribe=<BeastTribe id>
    const bt = JSON.parse(await readFile(join(DATA, "beast-tribes.json"), "utf8")).data;
    ti = types.length;
    types.push({ label: "部族", path: "tools/beast-tribes/", qs: true });
    for (const t of bt) if (isTw(t.name)) rows.push([t.name, ti, qs({ tribe: t.id })]);
    report.push(`部族 ${bt.filter((t) => isTw(t.name)).length}`);
    // 部隊工房：?id=<成品 itemId>
    const fw = JSON.parse(await readFile(join(DATA, "fc-workshop.json"), "utf8")).data;
    ti = types.length;
    types.push({ label: "部隊工房", path: "tools/fc-workshop/" });
    for (const d of fw) if (isTw(d.name)) rows.push([d.name, ti, String(d.itemId)]);
    report.push(`部隊工房 ${fw.filter((d) => isTw(d.name)).length}`);
    /* 商店 NPC：?m=<mapId>&q=<NPC 名>。面板以「名稱＋類別」去重，同名不同圖的（五個住宅區的酒保商人、
       三國的季節活動 NPC）會只剩第一個——名稱帶地圖。同名同圖的多個 NPC id 併成一筆（目錄頁用 q 篩出來的就是它們全部）。
       NPC 名用寬鬆版 isTranslated()：台服有拉丁字的官方 NPC 名（奧密克戎族的「N-1499」）。 */
    const si = JSON.parse(await readFile(join(DATA, "npc-shops", "_index.json"), "utf8"));
    ti = types.length;
    types.push({ label: "商店 NPC", path: "tools/npc-shops/", qs: true });
    const seenNpc = new Set();
    for (const m of si.maps) {
      const sh = JSON.parse(await readFile(join(DATA, "npc-shops", `${m.mapId}.json`), "utf8"));
      for (const npc of sh.npcs) {
        const k = npc.n + "@" + m.mapId;
        if (seenNpc.has(k) || !isTranslated(npc.n)) continue;
        seenNpc.add(k);
        rows.push([`${npc.n}（${sh.map}）`, ti, qs({ m: m.mapId, q: npc.n })]);
      }
    }
    report.push(`商店 NPC ${seenNpc.size}`);

    /* 技能（2026-11-30，第六輪 ②）：打「戰嚎」「以太變異」原本只搜得到工具名。技能辭典吃 ?q=（比對名稱與說明），
       同名技能（不同職業、PvE／PvP 兩版）併成一筆，點過去 ?q= 篩出來的就是它們全部；該頁會把名稱完全相同的排最前面。
       **只有 PvP 版的名字要帶 pvp=pvp**——辭典預設只看 PvE，不帶的話點過去是 0 筆（59 個名字）。 */
    const acts = JSON.parse(await readFile(join(DATA, "action-codex", "actions.json"), "utf8")).data;
    const actPvp = new Map();   // 名稱 → { pve, pvp }
    for (const a of acts) {
      if (!isTranslated(a.name)) continue;
      const v = actPvp.get(a.name) || actPvp.set(a.name, { pve: false, pvp: false }).get(a.name);
      v[a.pvp ? "pvp" : "pve"] = true;
    }
    ti = types.length;
    types.push({ label: "技能", path: "tools/action-codex/", qs: true });
    for (const [name, v] of actPvp) rows.push([name, ti, v.pve ? qs({ q: name }) : qs({ q: name, pvp: "pvp" })]);
    report.push(`技能 ${actPvp.size}（只有 PvP 版 ${[...actPvp.values()].filter((v) => !v.pve).length}）`);

    /* 天氣地區：天氣頁 ?zone=<mapId>。mapId 取自**天氣頁原始碼的 GROUPS**（那頁只認得那份清單，不在裡面的圖會被忽略），
       名稱取 maps.json 的官方地名，兩邊逐筆比對，不一致就中止——別讓面板顯示一個名字、點過去是另一張圖。 */
    const wHtml = await readFile(join(ROOT, "tools", "weather", "index.html"), "utf8");
    const gStart = wHtml.indexOf("const GROUPS = {");
    const gBody = gStart < 0 ? "" : wHtml.slice(gStart, wHtml.indexOf("\n};", gStart));
    const zones = [...gBody.matchAll(/\{\s*mapId:\s*(\d+),\s*name:\s*'([^']+)'/g)].map((m) => [+m[1], m[2]]);
    if (zones.length < 60) { console.error(`✗ 天氣頁的 GROUPS 只解析出 ${zones.length} 張圖，寫法可能變了`); process.exit(1); }
    const maps = new Map(JSON.parse(await readFile(join(DATA, "maps.json"), "utf8")).data.map((m) => [m.id, m.name]));
    const badZone = zones.filter(([id, n]) => maps.get(id) !== n);
    if (badZone.length) { console.error(`✗ 天氣頁的地名與 maps.json 不一致：${badZone.map(([id, n]) => `${id} ${n}≠${maps.get(id)}`).join("、")}`); process.exit(1); }
    ti = types.length;
    types.push({ label: "天氣", path: "tools/weather/", qs: true });
    for (const [id, name] of zones) rows.push([name, ti, qs({ zone: id })]);
    report.push(`天氣地區 ${zones.length}`);

    /* 地圖待辦（2026-12-26）：?m=<mapId>。哪些圖有東西可列由那頁自己的 buildZones() 決定，這裡直接呼叫它，
       不另抄規則——抄了就會連到「沒有這張圖」而退回清單。同名的圖（烏爾達哈來生回廊 14／73）只收編號小的。 */
    {
      const { buildZones } = await import("../tools/zone/zone-data.js");
      const db = async (f) => JSON.parse(await readFile(join(DATA, f + ".json"), "utf8"));
      const gi = await db("items-gathering");
      const z = buildZones({
        maps: (await db("maps")).data, aether: (await db("aether-currents")).zones, explog: (await db("exploration-log")).data,
        hunting: (await db("hunting-log")).data, triad: (await db("triple-triad")).data, nodes: (await db("gathering")).data,
        gatherItems: gi.data || gi, fishes: (await db("fishes")).data, spots: (await db("fishing-spots")).data, released,
      }).zones;
      ti = types.length;
      types.push({ label: "地圖待辦", path: "tools/zone/", qs: true });
      const seen = new Set();
      for (const { map } of z) if (!seen.has(map.name)) { seen.add(map.name); rows.push([map.name, ti, qs({ m: map.id })]); }
      if (seen.size < 70) { console.error(`✗ 地圖待辦只收到 ${seen.size} 張圖，資料可能壞了`); process.exit(1); }
      report.push(`地圖待辦 ${seen.size}`);
    }

    /* 狩獵目標（2026-12-26）：每隻精英連到牠那張圖、只看牠那個階級的出現點 */
    {
      const { data: hz } = JSON.parse(await readFile(join(DATA, "hunts.json"), "utf8"));
      ti = types.length;
      types.push({ label: "狩獵目標", path: "tools/hunts/", qs: true });
      let n = 0;
      for (const z of hz) for (const [name, r] of z.marks) { rows.push([name, ti, qs({ m: z.m, r })]); n++; }
      if (n < 190) { console.error(`✗ 狩獵目標只收到 ${n} 隻，資料可能壞了`); process.exit(1); }
      report.push(`狩獵目標 ${n}`);
    }

    /* 無人島動物（2026-12-14，第八輪 ②）：12-13 起動物可以 ⭐ 追蹤、有出現提醒，但打「黃金背魔鳥」搜不到。
       深連結＝無人島頁的 ?t=an&an=<動物名>（「現在能做什麼」連過去也是這條；那頁把名字填進搜尋框，
       名稱完全相同的排第一）。名字取台服客戶端 BNpcName（build-island.mjs），社群舊名放第 4 欄當別名——
       搜「綿羊」找得到「迷途羔羊」，同收藏頁。 */
    const ia = JSON.parse(await readFile(join(DATA, "island-animals.json"), "utf8")).data;
    ti = types.length;
    types.push({ label: "無人島動物", path: "tools/island/", qs: true });
    let nIa = 0, alIa = 0;
    for (const a of ia) {
      if (!isTw(a.name)) continue;
      const al = (a.aliases || []).filter((x) => isTw(x) && x !== a.name);
      const key = qs({ t: "an", an: a.name });
      if (al.length) { rows.push([a.name, ti, key, al]); alIa++; } else rows.push([a.name, ti, key]);
      nIa++;
    }
    if (nIa < 40) { console.error(`✗ 無人島動物只收到 ${nIa} 隻（應為 43），island-animals.json 可能壞了`); process.exit(1); }
    report.push(`無人島動物 ${nIa}（含別名 ${alIa}）`);
  }

  for (const s of TAIL_SOURCES) await addSource(s);

  /* 任務（data/quests/_index.json，2026-10-03）：5,130 筆，與成就同屬「大類別」，放最後。
     key 是任務 id，對應 tools/quest-finder/ 的 ?id=。同名任務 70 組，以 id 區分不會篩錯。 */
  {
    const qi = JSON.parse(await readFile(join(DATA, "quests", "_index.json"), "utf8"));
    const ti = types.length;
    types.push({ label: "任務", path: "tools/quest-finder/" });
    let n = 0;
    // 官方原文本來就不是漢字的任務（「…●…」「…Hello, World…」，lib/official-odd-names.mjs 逐筆登記）也收——任務查詢頁有它們
    for (const r of qi.data) { if (!isTw(r[1]) && !isOddOfficial("quest", r[0])) continue; rows.push([r[1], ti, String(r[0])]); n++; }
    report.push(`任務 ${n}`);
  }

  const out = {
    schema: "site-index",
    updated: new Date().toISOString().slice(0, 10),
    source: "各收藏／工具資料檔；key 為該頁 keyOf 的輸出（見 docs/deep-links.md）",
    note: "不收一般物品（45,548 筆）——前端固定附「到市場查價搜」保底",
    count: rows.length,
    types,
    data: rows,
  };
  const json = JSON.stringify(out);
  console.log(report.join("、"));
  console.log(`\n合計 ${rows.length} 筆／${(json.length / 1024).toFixed(0)}KB／gzip ${(gzipSync(json).length / 1024).toFixed(1)}KB`);
  console.log(`相異名稱 ${new Set(rows.map((r) => r[0])).size}`);

  if (gzipSync(json).length > 200 * 1024) {
    console.error("\n✗ gzip 超過 200KB——面板是全站載入的，索引不能再大了。先砍類別再說。");
    process.exit(1);
  }

  if (!apply) { console.log("\n（dry-run，未寫入；加 --apply 才寫）"); return; }
  await writeFile(join(DATA, "site-index.json"), json);
  console.log(`\n✓ data/site-index.json`);
  console.log("  接著跑：node scripts/validate-data.mjs && node scripts/sync-meta.mjs --apply");
}

main().catch((e) => { console.error(e); process.exit(1); });
