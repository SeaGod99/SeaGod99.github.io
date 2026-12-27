// source-items.mjs — 收藏來源的字裡寫到哪一件道具（代價、箱子）。規則只有這一份：
// patch-collection-source-items.mjs 與 build-facewear.mjs 用它寫資料，validate-tracker-pages.mjs 用它核對。

const SKIP = /^(商城|副本|NPC(牌組|對戰)|任務|成就$)/;

/** 物品庫 → 名稱對 id（同名的不只一件就不收） */
export function itemNames(items) {
  const m = new Map();
  for (const x of items) if (x.name && x.name.length > 1) m.set(x.name, m.has(x.name) ? 0 : x.id);
  return m;
}
/** 這筆來源寫到的道具；沒有就 null */
export function itemOf(entry, s, names) {
  if (!s.detail || (SKIP.test(s.type) && !/ ×\d/.test(s.detail))) return null;
  // 先試整段：道具名自己就可能帶括號或冒號（「特殊配給貨箱（紅蓮）」「破破爛爛的樂譜：第二樂章」）
  for (const part of [s.detail, ...String(s.detail).split(/[、＋+：｜]|（|）| \/ /)]) {
    const n = part.trim().replace(/^需 /, "").replace(/\s*[×x]\s*[\d,]+$/, ""), id = names.get(n);
    if (id && id !== entry.itemId) return [id, n];
  }
  return null;
}
