/* code.js — 揪團刷收藏的「進度代碼」：把哪些收藏已經有了壓成一百多個字，貼到聊天室就能給別人
 *
 * 格式：'SGF1' ＋ base64url( 版本 1 ｜ 日期 ｜ 格數 n ｜ 有在記的種類 ｜ n 個位元 ｜ 名字長度 ｜ 名字 ｜ 檢查碼 2 bytes )
 *   · 日期＝2026-01-01 起第幾天；數字都用變動長度（一個 byte 放 7 位元）
 *   · 第 i 個位元＝data/group-farm.json 的 cells[i] 有沒有。**那份的順序只能往後加**（見 build-group-farm.mjs）
 *   · 格數要寫進去：網站之後多了新收藏，舊代碼裡沒有那幾格，不能當成對方還沒有
 *   · 有在記的種類：有人從來沒用過幻卡頁，不代表他 159 張都缺
 *   · 檢查碼：聊天室很容易複製漏字，漏了要講得出來，不能解出一份錯的
 *
 * 貼進來的東西是別人給的：長度、名字都要限制，解不開就回 null，不丟例外。
 */
export const PREFIX = 'SGF1';
export const NAME_MAX = 12, CELLS_MAX = 4000;
const DAY0 = Date.UTC(2026, 0, 1), DAY = 86400000;

export const cleanName = (s) => [...String(s == null ? '' : s).normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim()].slice(0, NAME_MAX).join('');
const sum = (b, n) => { let x = 1, y = 0; for (let i = 0; i < n; i++) { x = (x + b[i]) % 251; y = (y + x) % 251; } return [x, y]; };

/** @param p { name, now?, n, mask, has(i) } */
export function encode(p) {
  const out = [1], num = (v) => { while (v > 127) { out.push((v & 127) | 128); v = Math.floor(v / 128); } out.push(v); };
  num(Math.max(0, Math.floor(((p.now || Date.now()) - DAY0) / DAY)));
  num(p.n); num(p.mask);
  for (let i = 0; i < p.n; i += 8) { let b = 0; for (let k = 0; k < 8 && i + k < p.n; k++) if (p.has(i + k)) b |= 1 << k; out.push(b); }
  const nm = new TextEncoder().encode(cleanName(p.name));
  out.push(nm.length, ...nm);
  out.push(...sum(out, out.length));
  return PREFIX + btoa(String.fromCharCode(...out)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** @returns { code, name, at（毫秒）, n, mask, has(i) } | null */
export function decode(code) {
  try {
    if (typeof code !== 'string' || !code.startsWith(PREFIX) || code.length > 1200) return null;
    const b = Uint8Array.from(atob(code.slice(PREFIX.length).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const end = b.length - 2; if (end < 6 || b[0] !== 1) return null;
    const [x, y] = sum(b, end); if (b[end] !== x || b[end + 1] !== y) return null;
    let i = 1; const num = () => { let v = 0, m = 1, c; do { if (i >= end || m > 2 ** 28) throw 0; c = b[i++]; v += (c & 127) * m; m *= 128; } while (c > 127); return v; };
    const day = num(), n = num(), mask = num(), at = i; i += Math.ceil(n / 8);
    if (!n || n > CELLS_MAX || i >= end || i + 1 + b[i] !== end) return null;
    return { code, name: cleanName(new TextDecoder().decode(b.slice(i + 1, end))), at: DAY0 + day * DAY, n, mask, has: (k) => k < n && !!(b[at + (k >> 3)] >> (k & 7) & 1) };
  } catch (e) { return null; }
}

/** 從一段文字裡把代碼都找出來（整段聊天、連結都可以）。@returns { ok: [解開的…], bad: 解不開的個數 } */
export function find(text) {
  const ok = [], seen = new Set(); let bad = 0;
  for (const m of String(text == null ? '' : text).slice(0, 100000).match(/SGF1[\w-]*/g) || []) {
    if (seen.has(m)) continue; seen.add(m);
    const d = decode(m); if (d) ok.push(d); else bad++;
  }
  return { ok, bad };
}
