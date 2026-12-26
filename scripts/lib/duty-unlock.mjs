// duty-unlock.mjs — 「這個副本是哪個任務開的」（單一來源）
//
// 台服客戶端 Quest 有兩個地方講得出來：
//   ① InstanceContent{Unlock}：直接寫解鎖哪個副本，但只有 40 多個副本有值
//   ② Script{Instruction}[n] = INSTANCEDUNGEON<k>，同一格的 Script{Arg}[n] 就是副本（InstanceContent）id。
//      指到某個副本的任務常常不只一個（後來的任務會叫你回去打），所以要挑：
//      提到的副本最少 → 等級最低 → 與副本同名 → id 最小
// 2026-12-26 拿 consolegameswiki 的 Dungeons／Trials／Raids 三頁核對：兩邊都有的 185 個，
// 只有「影之國」一開始選錯（同條件的另一個任務 id 比較小，所以才有「與副本同名」那一條）。
// 極、絕那些找吟遊詩人開的副本兩個地方都沒有寫 → 回 null，頁面不猜。
//
// 用法：const unlockOf = await loadDutyUnlock({ offline }); unlockOf(cfcRow) → { id, name, lv } | null
//   同一個任務依職業或軍團拆成好幾份時（復甦的上古武器 ×10、行會特令 ×3），id 給 0、name 去掉括號。
//   prefer：同名的任務有好幾列時優先選這個集合裡的（傳主線任務的 id，主線進度才對得上）。

import { loadTcSheet } from "./tc-datamining.mjs";

export async function loadDutyUnlock({ offline = false, prefer = new Set() } = {}) {
  const quests = await loadTcSheet("Quest", { offline, require: ["Name", "InstanceContent{Unlock}", "Script{Instruction}[0]", "Script{Arg}[0]", "ClassJobLevel[0]"] });
  const direct = new Map(), script = new Map(), refs = new Map();
  const add = (m, k, q) => (m.get(k) || m.set(k, []).get(k)).push(q);
  for (const q of quests) {
    if (!q.Name) continue;
    const seen = new Set();
    for (let i = 0; i < 50; i++) {
      if (!/^INSTANCEDUNGEON/.test(q[`Script{Instruction}[${i}]`] || "")) continue;
      const c = +q[`Script{Arg}[${i}]`];
      if (c) seen.add(c);
    }
    refs.set(q.id, seen.size);
    seen.forEach((c) => add(script, c, q));
    if (+q["InstanceContent{Unlock}"]) add(direct, +q["InstanceContent{Unlock}"], q);
  }
  const clean = (s) => s.replace(/[\uE000-\uF8FF]/g, "").trim();      // 任務名前面的圖示是私用區字元
  const lv = (q) => +q["ClassJobLevel[0]"];
  return (cfc) => {
    if (cfc.ContentLinkType !== "1") return null;
    const c = +cfc.Content, list = (direct.get(c) || script.get(c) || []).slice();
    if (!list.length) return null;
    const rank = (q) => [direct.has(c) ? 0 : refs.get(q.id), lv(q), clean(q.Name) === cfc.Name ? 0 : 1];
    list.sort((a, b) => { const x = rank(a), y = rank(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || a.id - b.id; });
    const top = list[0], base = clean(top.Name).replace(/（[^（）]*）$/, "");
    // 括號裡不同＝依職業或軍團拆開；整個名字都一樣的（挑戰沙斯塔夏之人有兩列）取主線在用的那一列
    const split = list.some((q) => clean(q.Name) !== clean(top.Name) && clean(q.Name).replace(/（[^（）]*）$/, "") === base && lv(q) === lv(top));
    const same = list.filter((q) => clean(q.Name) === clean(top.Name) && lv(q) === lv(top)), known = same.find((q) => prefer.has(q.id));
    const id = split ? 0 : known ? known.id : same.length > 1 ? 0 : top.id;      // 三個城邦各一份的「行會特令」也是 0
    return { id, name: split ? base : clean(top.Name), lv: lv(top) };
  };
}
