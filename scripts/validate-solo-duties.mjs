// 一個人能打的副本回歸 — 改完 tools/solo-duties/、data/solo-duties.json、build-solo-duties.mjs 或 lib/duty-unlock.mjs 必跑。
//
// 最重要的三件：
// ① 能和 NPC 打的是哪些：官網手冊逐條列的支援名單當獨立對照（DawnContent 有 74 列，其中 4 個還不能打，只數列數會多算）。
// ② 「還有幾個要找真人」照主線位置算：主線任務開的副本，做到那個任務時還沒打。
// ③ 主線進度只讀不寫；試別的等級不改到記錄。
//
// 需要 jsdom：npm i jsdom --no-save
// 執行（repo 根目錄）：node scripts/validate-solo-duties.mjs

import { JSDOM, VirtualConsole } from "./lib/jsdom.mjs";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const R = (f) => readFileSync(join(ROOT, f), "utf8"), J = (f) => JSON.parse(R("data/" + f));
const results = [], push = (n, ok, d = "") => results.push([n, !!ok, d]);
const D = J("solo-duties.json"), MSQ = J("msq.json").data, pos = new Map(MSQ.map((q, i) => [q.id, i]));
const get = (n) => D.data.find((r) => r[1] === n), npc = (r) => r[7] & 1;

// ── ① 資料 ────────────────────────────────────────
{
  const site = new Map(J("dungeons.json").data.map((d) => [d.id, d]));
  push("副本名稱和等級跟副本庫相同", D.data.every((r) => site.get(r[0])?.name === r[1] && site.get(r[0]).levelReq === r[3]));
  // 官網遊玩手冊「劇情輔助器」頁（2026-12-26 抄錄）：新生到紅蓮逐條的支援狀態。換版本時以更新筆記補
  const YES = "天然要害沙斯塔夏溶洞、地下靈殿塔姆・塔拉墓園、封鎖坑道銅鈴銅山、伊弗利特討伐戰、監獄廢墟托托・拉克千獄、名門府邸靜語莊園、休養勝地布雷福洛克斯野營地、泰坦討伐戰、對龍城塞石衛塔、迦樓羅討伐戰、神兵要塞帝國南方堡、最終決戰天幕魔導城、究極武器破壞作戰、凜冽洞天披雪大冰壁、幻龍殘骸密約之塔、魔獸領域日影地修練所、古代遺跡喀恩埋沒聖堂、流沙迷宮樵鳴洞、天山絕頂索姆阿爾靈峰、邪龍王座龍巢神殿、聖教中樞伊修加爾德教皇廳、學識寶庫迦巴勒幻想圖書館、星海空間顛倒塔、天龍宮殿憶罪宮、險峻峽谷塞爾法特爾溪谷、堅牢鐵壁巴埃薩長城、漂流海域賽蓮海、試煉行路巴兒達木霸道、解放決戰多瑪王城、巨砲要塞帝國白山堡、紅蓮決戰阿拉米格、沉沒神殿斯卡拉遺跡、死亡大地終末焦土、國境防線基姆利特暗區".split("、");
  const SOON = "山中戰線澤梅爾要塞、毒霧洞窟黃金谷、冰雪廢堡暮衛塔、海底宮殿紫水宮".split("、");
  const miss = YES.filter((n) => !get(n) || !npc(get(n)));
  push(`官網寫「已支援」的 ${YES.length} 個（新生到紅蓮）都標了`, !miss.length, miss.join("、"));
  const old = D.data.filter((r) => r[5] <= 2 && npc(r) && !YES.includes(r[1])).map((r) => r[1]);
  push("  反過來，新生到紅蓮標了的，官網都有寫", old.length === 1 && /魔科學研究所/.test(old[0]), old.join("、"));
  push("官網寫「預計支援」的 4 個沒有算進去", D.data.filter((r) => r[7] & 8).map((r) => r[1]).sort().join() === SOON.slice().sort().join() && SOON.every((n) => !npc(get(n))));
  push(`一共 ${D.data.filter(npc).length} 個能和 NPC 打（迷宮 ${D.data.filter((r) => npc(r) && !r[2]).length}、討伐戰 ${D.data.filter((r) => npc(r) && r[2] === 1).length}）`, D.patch !== "7.3" || D.data.filter(npc).length === 70);
  push("  親信戰友正好是 71 級以後能和 NPC 打的迷宮", D.data.every((r) => !!(r[7] & 2) === !!(npc(r) && !r[2] && r[3] > 70)));
  push("冒險者分隊 15 個，都是 60 級以下的迷宮", D.data.filter((r) => r[7] & 4).length === 15 && D.data.filter((r) => r[7] & 4).every((r) => !r[2] && r[3] <= 60));
  push("隊友至少 3 個，名字和職業都查得到", D.data.filter(npc).every((r) => r[10].length >= 3 && r[10].every((w) => D.names[w[0]] && D.jobs[w[1]])));
  const T = R("assets/js/official-terms.js");
  push("  職業都是官方名", D.jobs.every((j) => T.includes(j)));
  push("主線會遇到的都有在主線裡的位置", D.data.filter((r) => r[9]).every((r) => pos.has(r[9][0])));
  push("  主線任務開的都進了清單", D.data.every((r) => !r[8] || !pos.has(r[8][0]) || r[9]));
  push("  主線上的迷宮全部可以和 NPC 打", D.data.filter((r) => r[9] && !r[2]).every(npc));
  const M = new Map(J("roulettes.json").duties ? Object.entries(J("roulettes.json").duties) : []);
  push("  解鎖任務和隨機任務查詢頁相同", D.data.filter((r) => r[8] && M.has(String(r[0]))).every((r) => M.get(String(r[0]))[3] === r[8][0]));
  push("極級討伐戰、季節活動的副本不在裡面", !D.data.some((r) => /^極 |^活動挑戰|^(究極幻想|蒼天幻想|終極之戰)/.test(r[1])));
}

// ── ② 頁面 ────────────────────────────────────────
const HTML = R("tools/solo-duties/index.html");
async function open(qs = "", ls = {}, fail = "") {
  const vc = new VirtualConsole(), errs = [], got = [];
  vc.on("jsdomError", (e) => errs.push(String(e.detail && e.detail.stack || e.message)));
  const dom = new JSDOM(HTML.replace(/<script[^>]*src=[^>]*><\/script>/g, "").replace(/<link[^>]*>/g, ""), { url: "https://x.test/tools/solo-duties/" + qs, runScripts: "outside-only", virtualConsole: vc }), w = dom.window;
  Object.entries(ls).forEach(([k, v]) => w.localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v)));
  w.fetch = async (u) => { const f = u.split("/data/")[1]; got.push(f); return fail === f ? { ok: false, status: 404 } : { ok: true, json: async () => J(f) }; };
  w.Toast = { show() {} };
  for (const f of ["assets/js/official-terms.js", "assets/js/my-jobs.js", "tools/solo-duties/solo-duties.js"]) w.eval(R(f));
  await new Promise((r) => setTimeout(r, 60));
  const $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)];
  return { w, $, $$, errs, got, names: () => $$(".du .nm a").map((a) => a.textContent), sum: () => $("#sum").textContent, raw: (k) => w.localStorage.getItem(k),
    row: (n) => $$(".du").find((e) => e.querySelector(".nm a").textContent === n) };
}
const story = D.data.filter((r) => r[9]), step = (r) => pos.get(r[9][0]) + [0, -0.5, 0.5][r[9][1]];
{
  const p = await open();
  push("沒記過主線：從頭列，說一共幾個、幾個要找真人", !p.errs.length && p.names().length === story.length && p.sum().includes(`會遇到 ${story.length} 個副本，${story.filter((r) => !npc(r)).length} 個要找真人`) && !!p.$('#sum a[href="../msq/"]'), p.errs[0] || p.sum());
  const want = story.slice().sort((a, b) => step(a) - step(b)).map((r) => r[1]);
  push("  照主線的順序排", p.names().join() === want.join());
  push("  真 伊弗利特、泰坦、迦樓羅排在要求先打過的任務之前", want.indexOf("真 迦樓羅殲滅戰") < want.indexOf(story.find((r) => step(r) > step(get("真 迦樓羅殲滅戰")))[1]) && /之前要先打過/.test(p.row("真 迦樓羅殲滅戰").textContent));
  push("  水晶塔講明要先打完這個系列", /要先打完這個系列才能繼續/.test(p.row("水晶塔 暗之世界").textContent) && /要找真人/.test(p.row("水晶塔 暗之世界").textContent));
  p.$("#fReal").click();
  push("  只看要找真人的，網址跟著變", p.names().length === story.filter((r) => !npc(r)).length && p.w.location.search === "?f=real" && p.$$(".tg.ok").length === 0);
  p.$("#fNpc").click(); p.$("#f0").click();
  push("  切回來網址就乾淨", p.w.location.search === "" && p.names().length === story.length);
  const r = p.row("天然要害沙斯塔夏溶洞");
  push("隊友收著，展開看得到名字和職業", r.querySelector("details") && !r.querySelector("details").open && /隊友 \d+ 人/.test(r.querySelector("summary").textContent) && r.querySelectorAll("details small, details p").length > 0, r.querySelector("details").textContent);
  push("副本連到副本圖鑑、任務連到任務查詢", r.querySelector(".nm a").getAttribute("href") === "../duty-codex/?id=duty:" + get("天然要害沙斯塔夏溶洞")[0] && /^\.\.\/quest-finder\/\?id=\d+$/.test(r.querySelector(".qu a").getAttribute("href")) && /開放任務：/.test(r.textContent));
  push("  打開頁面不會寫進任何存檔", p.w.localStorage.length === 0);
}
{
  // 做到「開某個副本」的那個任務：副本還沒打，要留在清單裡；做到下一個任務就收起來
  const d = story.filter((r) => !r[9][1]).sort((a, b) => step(a) - step(b))[40], at = d[9][0], next = MSQ[pos.get(at) + 1].id;
  const p = await open("", { ffxiv_msq_at: String(at) }), left = story.filter((r) => step(r) >= pos.get(at));
  push("記了主線：做到開副本的那個任務，副本還在清單裡", p.names().includes(d[1]) && p.names().length === left.length && p.sum().includes("後面還有 " + left.length + " 個副本"), p.sum());
  push("  還差幾個要找真人算得對", p.sum().includes(left.filter((r) => !npc(r)).length + " 個要找真人"));
  p.$("#oldBtn").click();
  push("  做過的可以再列出來，焦點留著", p.names().length === story.length && p.w.location.search === "?old=1" && p.w.document.activeElement.id === "oldBtn");
  push("  主線進度沒有被改", p.raw("ffxiv_msq_at") === String(at));
  const q = await open("", { ffxiv_msq_at: String(next) });
  push("  做到下一個任務就不列了", !q.names().includes(d[1]) && q.names().length === left.length - story.filter((r) => step(r) === pos.get(at)).length);
  q.w.localStorage.setItem("ffxiv_msq_at", String(at)); q.w.dispatchEvent(new q.w.StorageEvent("storage", { key: "ffxiv_msq_at" })); await new Promise((r) => setTimeout(r, 20));
  push("  別的分頁改了進度，這裡跟上", q.names().includes(d[1]));
  const e = await open("", { ffxiv_msq_at: String(MSQ[MSQ.length - 1].id) });
  push("  主線追完了就說後面沒有副本", /後面沒有副本了/.test(e.sum()) && !e.errs.length && !/個要找真人|都可以和/.test(e.sum()), e.sum());
}
{
  const all = D.data.filter((r) => r[2] < 2), p = await open("?s=all");
  push("所有迷宮和討伐戰：等級高的在前", p.names().length === all.length && p.$$(".du .lv")[0].textContent.startsWith("Lv100") && p.sum().includes(all.filter((r) => r[7] & 5).length + " 個可以自己打") && !p.$("#lvBox").hidden, p.sum());
  p.$("#fReal").click();
  push("  只有冒險者分隊能帶的，不算要找真人", !p.names().includes("騷亂坑道銅鈴銅山") && p.names().includes(D.data.find((r) => !r[2] && !(r[7] & 5))[1]) && p.w.location.search === "?s=all&f=real");
  const b = await open("?s=all", { ffxiv_job_quests: { lv: { MRD: 72, GLA: 55 }, at: {} } });
  push("  帶入記錄的等級：戰士 Lv72", b.$("#lvIn").value === "72" && b.$("#jobIn").value === "WAR" && b.names().length === all.filter((r) => r[3] <= 72).length, b.$("#lvIn").value);
  b.$("#lvIn").value = "50"; b.$("#lvIn").dispatchEvent(new b.w.Event("input", { bubbles: true }));
  push("  試別的等級不改到記錄", b.names().length === all.filter((r) => r[3] <= 50).length && JSON.parse(b.raw("ffxiv_job_quests")).lv.MRD === 72 && b.raw("ffxiv_solo_lv") === "50");
  const c = await open("?s=all", { ffxiv_solo_lv: "10" });
  push("  等級太低講得出來", /第一個迷宮要 Lv15/.test(c.$("#out").textContent));
}
{
  const p = await open("?s=x&f=x&old=x", { ffxiv_msq_at: "壞掉", ffxiv_solo_lv: "{" });
  push("網址和存檔亂寫也照常顯示", !p.errs.length && p.names().length === story.length && p.raw("ffxiv_msq_at") === "壞掉", p.errs[0] || "");
  const q = await open("", {}, "solo-duties.json");
  push("載入失敗講得出來", /載入失敗/.test(q.$("#out").textContent));
}
// ── ③ 登記與連過去的地方 ────────────────────────────────
{
  push("nav.js 與首頁都登記", /tools\/solo-duties\//.test(R("assets/js/nav.js")) && /href="tools\/solo-duties\/"[^>]*data-added="\d{4}-\d\d-\d\d"/.test(R("index.html")));
  push("讀的主線存檔鍵是主線頁真的在寫的", /var LS = 'ffxiv_msq_at'/.test(R("tools/msq/index.html")) && /LS_MSQ = 'ffxiv_msq_at'/.test(R("tools/solo-duties/solo-duties.js")));
  push("連過去的頁認得這些參數", /p\.get\('id'\)/.test(R("tools/quest-finder/index.html")) && /'duty:'/.test(R("tools/duty-codex/index.html")));
}

const bad = results.filter((r) => !r[1]);
results.forEach(([n, ok, d]) => console.log((ok ? "✓ " : "✗ ") + n + (d && !ok ? "　" + d : "")));
console.log(bad.length ? `\n✗ ${bad.length} / ${results.length} 項沒過` : `\n全部通過（${results.length} 項）`);
process.exit(bad.length ? 1 : 0);
