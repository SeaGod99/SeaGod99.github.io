// build-containers.mjs — 產生 data/containers.json（箱子內容查詢，給 /tools/containers/）
//
// 內容：out_data/obtainable-methods.msgpack 的 treasure（「這件物品開哪些箱子會有」）反過來＝「這個箱子開得出什麼」。
//   那份是玩家回報整理的，**沒有機率**，也不保證完整，所以頁面只列清單，不算期望值。
// 名稱：data/items.json（台服沒有名字的不收）。收藏標示：scripts/lib/collection-owners.mjs。
//
// 執行（repo 根目錄）：
//   node scripts/build-containers.mjs            # dry-run
//   node scripts/build-containers.mjs --apply    # 寫入
//   node scripts/build-containers.mjs --offline  # 只用快取
// items.json、obtainable-methods、各收藏庫重建後要重跑。

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { decode } from "@msgpack/msgpack";
import { isTw } from "./lib/tw-text.mjs";
import { isReleased, loadCollectionOwners } from "./lib/collection-owners.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const J = (f) => JSON.parse(readFileSync(join(ROOT, "data", f), "utf8"));
const argv = process.argv.slice(2), offline = argv.includes("--offline");
const die = (m) => { console.error("✗ " + m); process.exit(1); };

const items = new Map(J("items.json").data.filter((x) => x.name && isTw(x.name)).map((x) => [x.id, x]));
const patch = J("_meta.json").gamePatch, owner = await loadCollectionOwners({ root: ROOT, offline });
const om = decode(readFileSync(join(ROOT, "out_data/obtainable-methods.msgpack")));

// 種類只看箱子的名字；順序就是畫面上的順序，先中先贏
const KINDS = [
  ["map", "藏寶圖", /地圖/], ["triad", "九宮幻卡包", /九宮幻卡/], ["maze", "深層迷宮的寶藏", /^(銅飾|鐵飾|銀飾|金飾|白銀|黃金|白金|銀輝|金輝|鉑輝)寶藏$/],
  ["field", "優雷卡・博茲雅", /上鎖的?寶箱|上鎖的寶箱|文理碎晶|失傳碎晶/], ["gift", "配給貨箱・禮物箱", /配給貨箱|禮物箱|僱員的寶箱/],
  ["gear", "裝備箱", /裝備箱|武器箱|飾品箱|工具箱|騎士武具|劍術士武具|防具$/],
];
// 上游把別的關係也記成 treasure 的：不是箱子（材料變成另一種材料、方向記反的）、或只記到其中一件的（冒險錄其實給一整套）
const NOT_BOX = (x) => !(x.category === "雜貨" || /碎晶$/.test(x.name)) || /冒險錄/.test(x.name);

const inside = new Map();
for (const [id, list] of Object.entries(om)) for (const e of list) if (e.type === "treasure") for (const b of e.data) if (items.has(b) && items.has(+id) && !NOT_BOX(items.get(b))) (inside.get(b) || inside.set(b, new Set()).get(b)).add(+id);
if (inside.size < 450) die("箱子只有 " + inside.size + " 種，上游格式可能變了");

const lost = [...inside.keys()].filter((b) => !KINDS.some((k) => k[2].test(items.get(b).name)));
if (lost.length) die("這些箱子不知道是哪一種，補進 KINDS：" + lost.map((b) => items.get(b).name).join("、"));

const cols = [], own = {}, names = {}, mk = [];
const use = (id) => {
  if (names[id]) return;
  const x = items.get(id), o = owner.get(id);
  names[id] = x.name;
  if (x.marketable) mk.push(id);
  if (o && isReleased(o.patch, patch) && o.ownKey != null) {
    let c = cols.findIndex((y) => y[2] === o.storageKey);
    if (c < 0) c = cols.push([o.label, o.path, o.storageKey]) - 1;
    own[id] = [c, o.ownKey];
  }
};
const boxes = [...inside].map(([b, set]) => {
  use(b); set.forEach(use);
  return [b, KINDS.findIndex((k) => k[2].test(items.get(b).name)), [...set].sort((x, y) => (own[y] ? 1 : 0) - (own[x] ? 1 : 0) || x - y)];
}).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
const out = {
  schema: "containers", patch, updated: new Date().toISOString().slice(0, 10),
  source: "obtainable-methods 的 treasure（玩家回報整理）反查；名稱 items.json；收藏對應 collection-owners",
  note: "boxes: [箱子 id, kinds 的索引, [內容物 id…（收藏品在前）]]；沒有機率、不保證完整。own[物品 id]＝[cols 的索引, 收藏頁的鍵]；cols: [名稱, 路徑, 存檔 key]；mk＝可以上市場板的物品",
  count: boxes.length, kinds: KINDS.map((k) => [k[0], k[1]]), cols, own, names, mk: mk.sort((a, b) => a - b), boxes,
};
KINDS.forEach((k, i) => { const l = boxes.filter((b) => b[1] === i); console.log(`  ${k[1]} ${l.length}：${l.slice(0, 4).map((b) => names[b[0]]).join("、")}`); });
console.log(`箱子 ${boxes.length}，物品 ${Object.keys(names).length}，收藏品 ${Object.keys(own).length}（${cols.map((c) => c[0]).join("、")}），可上市 ${mk.length}`);
const s = JSON.stringify(out); console.log(`${(s.length / 1024).toFixed(0)} KB，gzip ${(gzipSync(s).length / 1024).toFixed(0)} KB`);
if (!argv.includes("--apply")) console.log("（dry-run，加 --apply 才寫入）");
else { writeFileSync(join(ROOT, "data/containers.json"), s); console.log("✓ 寫入 data/containers.json"); }
