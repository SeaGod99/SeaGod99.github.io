// 文字指令辭典 → data/text-commands.json（給 /tools/text-commands/）
//
// 來源全是台服客戶端：TextCommand（指令、簡寫、官方說明）、TextCommandParam（<目標> 這類代名詞的中英對照）、
// Emote（哪些指令是表情動作）。說明是遊戲裡輸入「/? 指令名」看到的那一份，不自己寫。
//
// 分類是人工的（CATS）：客戶端沒有可用的分類欄。不是表情又沒列進 CATS 的指令會中止——
// 升版多了新指令時會停在這裡，不會安靜漏掉。
//
//   node scripts/build-text-commands.mjs             # dry-run
//   node scripts/build-text-commands.mjs --apply
//   node scripts/build-text-commands.mjs --offline   # 只用快取

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadTcSheet } from "./lib/tc-datamining.mjs";
import { isTranslated } from "./lib/tw-text.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const APPLY = process.argv.includes("--apply"), offline = process.argv.includes("--offline");
const J = (f) => JSON.parse(readFileSync(join(ROOT, "data", f), "utf8"));

const CATS = {
  聊天頻道: "say yell shout tell reply party alliance freecompany linkshell linkshell1 linkshell2 linkshell3 linkshell4 linkshell5 linkshell6 linkshell7 linkshell8 cwlinkshell cwlinkshell1 cwlinkshell2 cwlinkshell3 cwlinkshell4 cwlinkshell5 cwlinkshell6 cwlinkshell7 cwlinkshell8 pvpteam beginner echo emote quickchat dice random cleartellhistory",
  小隊與好友: "join decline invite kick leader leave partycmd partysort readycheck ready notready countdown check trade follow meldrequest friendlist blacklist search duelswitch beginnerchannel beginnerchannelinvitation beginnerchannelleave",
  在線狀態: "busy away lookingforparty lookingformeld roleplaying beginnerstatus returnerstatusoff searchcomment",
  選取與標記: "target targetpc targetnpc targetenemy battletarget assist facetarget nexttarget previoustarget targetlasttarget targetlastenemy lockon focustarget targetself marking waymark autotarget autotargetpriority autolockon autofacetarget groundclick rclickpc rclickbattlenpc rclickminion",
  技能與戰鬥: "action generalaction pvpaction blueaction petaction companionaction additionalaction addpvpaction battlemode recast statusoff levelsync generaldutykey bluespellbook magiaright magialeft magiaattack magiadefense magiaauto recordready return",
  巨集: "wait macroicon macrolock macroerror macrocancel macros",
  快速鍵: "hotbar crosshotbar pvphotbar pvpcrosshotbar crosshotbartype crosshotbardisplay",
  外觀與坐騎寵物: "mount ridepillion minion fashion facewear vieraears title displayhead displayarms autosheathe legacymark petmirage egiglamour petsize bahamutsize automove facecamera grouppose idlingcamera",
  物品與其他: "gearset itemsort itemsearch alarm playtime instance ?",
  介面與顯示: "hud hudlayout hudreset uireset uiscale chatlog clearlog nameplatedisp battleeffect targetring targetline linkline actionerror recasterror emotelog jobhudmode tiltcamera visualalerts colorfiltering graphicpresets",
  音量: "mastervolume bgm soundeffects voice systemsounds ambientsounds soundeffectsself soundeffectsparty soundeffectsother systemsoundsspeaker performsounds mountbgm",
  打開視窗: "record pvpteamcmd saddlebag cwlinkshellcmd fellowship fellowshipfinder collection newgame+ fashionguide officialsite patchnote portrait adventurerplate mutelist termfilter facewearlist character journal dutyfinder armourychest huntinglog craftinglog gatheringlog fishinglog achievements map teleport actionlist timers recommended inventory freecompanycmd linkshellcmd emotelist activehelp characterconfig systemconfig keybind logout shutdown fishguide housing minionguide mountguide partyfinder pvpprofile companion keyitem challengelog sightseeinglog goldsaucer currency aethercurrent logcolor playguide raidfinder orchestrion contactlist mountspeed",
};
const EMOTE = "表情動作";
const catOf = new Map(Object.entries(CATS).flatMap(([c, s]) => s.split(" ").map((n) => ["/" + n, c])));

const o = { offline };
const [sheet, emotes, params] = await Promise.all([loadTcSheet("TextCommand", o), loadTcSheet("Emote", o), loadTcSheet("TextCommandParam", { ...o, keepUnnamed: true })]);

// ── 說明裡的標記 ───────────────────────────────────
// 十字快速鍵那幾行的按鈕圖示：同一行的縮寫就是答案（LDL＝L2＋十字鍵左、RAU＝R2＋右側按鈕上），逐行核對
const PAD = { 14: "L2", 15: "R2", 1: "↑", 2: "↓", 3: "←", 4: "→", 8: "○", 9: "×", 10: "□", 11: "△" };
const ABBR = { L2: "L", R2: "R", "←": "DL", "↑": "DU", "→": "DR", "↓": "DD", "□": "AL", "△": "AU", "○": "AR", "×": "AD" };
function clean(d) {
  let s = d.replace(/\r\n/g, "\n")
    .replace(/<If\([^>]*\)+>([\s\S]*?)<Else\/>([\s\S]*?)<\/If>/g, "$2")                                   // 依平台不同的兩種寫法，取一般的那一種
    .replace(/<UIForeground>F201\w+<\/UIForeground><UIGlow>F201\w+<\/UIGlow>/g, "⟦").replace(/<UIGlow>01<\/UIGlow><UIForeground>01<\/UIForeground>/g, "⟧")
    .replace(/(?:<CommandIcon\(\d+\)\/>|<Gui\(16\)\/>)\//g, "")                                          // 「手把圖示/鍵盤按鍵」只留鍵盤那一半
    .replace(/<Gui\((\d+)\)\/>/g, (m, n) => PAD[n] || m);
  for (const m of s.matchAll(/([LR]2)＋(\S) … ([LR])([DA][LURD])/g)) if (ABBR[m[1]] !== m[3] || ABBR[m[2]] !== m[4]) throw new Error("按鈕圖示對錯：" + m[0]);
  s = s.split("\n").map((l) => l.replace(/^[ ]+|[ ]+$/g, "")).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const left = s.match(/<\/?[A-Z][^>]*>/);
  if (left) throw new Error("沒清掉的標記：" + left[0]);
  return s;
}

const site = J("emotes.json").data, gate = +J("_meta.json").gamePatch;
const open = new Set(site.filter((e) => e.patch && +e.patch <= gate && e.name).map((e) => e.id));
const emoteOf = new Map();                                                                                // 指令 id → 表情 id（同一個指令有好幾列時取第一個）
for (const e of emotes) { const t = +e.TextCommand; if (t && !emoteOf.has(t)) emoteOf.set(t, e.id); }

const STD = ">>指令\n⟦動作(motion)⟧\n只做動作。\n⟦無指令⟧\n做出動作並顯示文字提示。";
const rows = [], skipped = [], seen = new Set(), lost = [];
for (const x of sheet) {
  if (!x.Command) continue;
  if (x.Command.startsWith("//") || !isTranslated(x.Description)) { skipped.push(x.Command); continue; }   // 官方活動用的主機指令，說明是日文
  if (seen.has(x.Command)) continue;                                                                      // 軍禮有四列（通用＋三個軍團）
  seen.add(x.Command);
  const zh = x.Alias || x.Command, em = emoteOf.get(x.id), cat = catOf.get(x.Command) || (em || x.Command === "/gcsalute" ? EMOTE : null);
  if (!cat) { lost.push(x.Command + " " + zh); continue; }
  if (em && !open.has(em) && cat === EMOTE) { skipped.push(x.Command); continue; }
  const L = clean(x.Description).split("\n");
  let head = L.shift().replace(x.Command, x.Command === zh ? "$&" : "");
  if (!head.startsWith(zh)) throw new Error(`${x.Command} 的說明第一行不是它自己：${head}`);
  head = head.slice(zh.length).replace(/^\([^)]*\)/, "").trim();                                            // 剩下的是要接什麼：「技能名 代名詞」
  if (/^\//.test(L[0] || "") && L[0].includes(x.Command)) L.shift();
  while (L.length && !L[0]) L.shift();
  // 摘要：第一行一般文字（>> 開頭的是小標）
  const sum = /^(>>|⟦)/.test(L[0] || ">>") ? "" : L.shift();
  let body = L.join("\n").trim();
  if (cat === EMOTE && body.replace(/^[　]+/gm, "") === STD) body = "*";                                    // 260 個表情共用同一段
  const names = [zh, x.ShortAlias, x.Command, x.ShortCommand].map((s) => s || "");
  const flag = /巨集專用指令|巨集管理專用/.test(sum) ? 1 : /只能在對話欄中輸入/.test(sum) ? 2 : /現在已無法使用/.test(sum + body) ? 3 : 0;
  rows.push([x.id, Object.keys(CATS).concat(EMOTE).indexOf(cat), names, head, sum, body, flag, cat === EMOTE && em && open.has(em) ? em : 0]);
}
if (lost.length) { console.error("✗ 這些指令還沒分類（補進 CATS）：\n  " + lost.join("\n  ")); process.exit(1); }
const missing = [...catOf.keys()].filter((c) => !seen.has(c));
if (missing.length) { console.error("✗ CATS 裡有客戶端沒有的指令：" + missing.join(" ")); process.exit(1); }

// ── 代名詞：TextCommandParam 是「英文、中文」兩兩一組 ─────────────────
const P = new Map(params.map((p) => [p.id, p.Param]));
const pairs = [];
for (const [id, en] of P) {
  if (id % 2 || !/^<[a-z]+\d*>$/.test(en || "")) continue;
  const zh = P.get(id + 1);
  if (!/^<.+>$/.test(zh || "")) throw new Error(`代名詞 ${en} 沒有對應的中文`);
  pairs.push([id, en, zh]);
}
const must = { "<t>": "<目標>", "<me>": "<自己>", "<f>": "<焦點目標>", "<tt>": "<目標的目標>", "<mo>": "<滑鼠>" };
for (const [en, zh] of Object.entries(must)) if (pairs.find((p) => p[1] === en)?.[2] !== zh) throw new Error(`代名詞 ${en} 應該是 ${zh}`);
const kind = (en) => /^<(attack|bind|stop|square|circle|cross|triangle|plus)\d*>$/.test(en) ? 1 : /^<(t|tt|f|lt|la|a|mo|me|c|p|r|lastst|le|e)>$/.test(en) ? 0 : 2;
const pronouns = [0, 1, 2].map((k) => pairs.filter((p) => kind(p[1]) === k && p[1] !== "<wait>").map(([, en, zh]) => [zh, en]));
// 表裡沒有的兩種：編號代名詞（官方說明的範例就用 <2>：「小隊列表中的2號」）與帶秒數的 <wait.3>。[中文, 英文, 補充]，有補充的複製英文那一格
if (!sheet.some((x) => /選中 <2>/.test(x.Description) && /小隊列表中的2號/.test(x.Description))) throw new Error("官方說明不再提到 <2>，編號代名詞要重查");
pronouns[0].unshift(["<1>～<8>", "<1>", "小隊列表中的第幾位，<1> 是自己"]);
pronouns.push([["<等待>", "<wait.3>", "接在指令後面，等 3 秒再跑下一行"]]);

const cats = Object.keys(CATS).concat(EMOTE);
const byCat = cats.map((c, i) => [c, rows.filter((r) => r[1] === i).length]);
console.log(`指令 ${rows.length} 個；略過 ${skipped.length}：${skipped.join(" ")}`);
console.log(byCat.map(([c, n]) => `  ${c} ${n}`).join("\n"));
console.log(`代名詞 ${pairs.length} 組：對象 ${pronouns[0].length}、標記 ${pronouns[1].length}、會換成文字的 ${pronouns[2].length}`);
console.log(`表情連到收藏頁的 ${rows.filter((r) => r[7]).length}；沒有摘要的 ${rows.filter((r) => !r[4]).map((r) => r[2][0]).join(" ")}`);
console.log(`只能寫在巨集的 ${rows.filter((r) => r[6] === 1).map((r) => r[2][0]).join(" ")}；只能在對話欄 ${rows.filter((r) => r[6] === 2).map((r) => r[2][0]).join(" ")}；已無法使用 ${rows.filter((r) => r[6] === 3).map((r) => r[2][0]).join(" ")}`);
if (rows.length < 480 || pairs.length < 50) { console.error("✗ 數量不對，中止"); process.exit(1); }

const out = {
  patch: J("_meta.json").gamePatch,
  note: "台服客戶端 TextCommand／TextCommandParam。data：[id, 分類, [中文, 中文簡寫, 英文, 英文簡寫], 後面接什麼, 摘要, 說明（⟦⟧＝可以輸入的字；* ＝表情共用的那段）, 旗標（1 巨集用・2 只能在對話欄輸入・3 已無法使用）, 表情 id]",
  cats, std: STD, pronouns, data: rows,
};
const s = JSON.stringify(out);
console.log(`${(s.length / 1024).toFixed(0)}K 字元`);
if (!APPLY) { console.log("（dry-run；加 --apply 寫入）"); process.exit(0); }
writeFileSync(join(ROOT, "data", "text-commands.json"), s);
console.log("✓ 寫入 data/text-commands.json");
