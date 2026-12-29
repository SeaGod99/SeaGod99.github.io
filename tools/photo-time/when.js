// when.js — 從截圖的檔名讀出拍攝時間（純函式，回歸直接 import）
//
// 檔名裡的時間都是那台電腦的當地時間。認得的寫法：
//   ffxiv_31072021_164028_968.png          遊戲自己存的（日月年）
//   20231220213305_1.jpg                   Steam、PS5（年月日時分秒連在一起）
//   ffxiv_dx11 2023-12-20 21-33-05.png     ReShade
//   Final Fantasy XIV 2023.12.20 - 21.33.05.07.png   NVIDIA
//   Screenshot 2023-12-20 213305.png       Windows 剪取工具
//   FINAL FANTASY XIV 2023_12_20 下午 09_33_05.png／… 2023-12-20 at 9.33.05 PM.png   遊戲列、Mac
// 八位數字的日期分得出是年月日還是日月年：遊戲 2013 年才開，兩種讀法不會同時成立。

const BORN = Date.UTC(2013, 7, 1);

function make(y, mo, d, h, mi, s, now) {
  const t = new Date(y, mo - 1, d, h, mi, s);
  if (t.getFullYear() !== y || t.getMonth() !== mo - 1 || t.getDate() !== d || h > 23 || mi > 59 || s > 59) return null;
  return t.getTime() >= BORN && t.getTime() < now + 864e5 ? t.getTime() : null;
}

/** 檔名 → 毫秒；讀不出來回 null */
export function fromName(name, now = Date.now()) {
  const n = String(name || '').replace(/\.[a-z0-9]{2,5}$/i, '');
  let m = /(?:^|\D)(\d{8})[_\-. T]?([0-2]\d)([0-5]\d)([0-5]\d)/.exec(n);
  if (m) {
    const [, a, h, mi, s] = m, r = [h, mi, s].map(Number);
    const t = make(+a.slice(0, 4), +a.slice(4, 6), +a.slice(6), ...r, now) ?? make(+a.slice(4), +a.slice(2, 4), +a.slice(0, 2), ...r, now);
    if (t != null) return t;
  }
  m = /(20\d\d)\D(\d{1,2})\D(\d{1,2})(?!\d)\D{1,8}?(?:(\d{1,2})[^\d](\d{1,2})[^\d](\d{1,2})|(\d\d)(\d\d)(\d\d))(?!\d)/.exec(n);
  if (!m) return null;
  const half = /下午|晚上|PM/i.test(n.slice(m.index)) ? 12 : /上午|凌晨|AM\b/i.test(n.slice(m.index)) ? 0 : null;
  let h = +(m[4] ?? m[7]); if (half != null && h <= 12) h = h % 12 + half;
  return make(+m[1], +m[2], +m[3], h, +(m[5] ?? m[8]), +(m[6] ?? m[9]), now);
}

/** 一個檔 → { ms, from }：from＝'name' 檔名、'file' 檔案的修改時間、'' 都沒有（貼上的、剛存下來的） */
export function fromFile(file, now = Date.now()) {
  const ms = fromName(file.name, now);
  if (ms != null) return { ms, from: 'name' };
  const at = file.lastModified;
  return at >= BORN && now - at > 120000 ? { ms: at, from: 'file' } : { ms: null, from: '' };
}
