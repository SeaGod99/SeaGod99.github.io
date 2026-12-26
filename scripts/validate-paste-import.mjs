// 貼清單匯入回歸 — 改完 market.js 的 `parsePasteLines`／`importPasted` 必跑。
//
// 這條路徑有三個會安靜出錯的地方：
//   ① **數量解析吃掉名稱的一部分。** 數量前面一定要有分隔符——
//      少了這個要求的話「物品 12345」會被拆成名稱「物品 12」＋數量 345
//      （數量的樣式只吃得下三位數，剩下的黏回名稱裡），而且畫面上看不出來。
//   ② **查不到的行沒有逐行列出來。** 只說「有 N 件查不到」的話使用者不知道是哪幾行，
//      無從判斷是打錯字、台服未開放、還是本站沒收。
//   ③ **`lookupMany()` 回的是台服名不是 itemId。** 直接當 id 用會整批查無，
//      而且不報錯（同 §4.82 那個 Map 誤用的類型）。
//
// 另外釘住一個決定：**不解析 xivgear／Etro 的連結**。
// 兩邊的 API 都回 `ACAO: *`，技術上讀得到，但拿不到真的 gearset 去驗證欄位結構，
// 照猜寫的解析器會在對方改格式時安靜地匯入錯的裝備。
//
// 執行（repo 根目錄）：node scripts/validate-paste-import.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..').split('\\').join('/');
const results = [];
const push = (n, ok, d) => results.push([n, ok, d]);

const JS = readFileSync(join(ROOT, 'tools/market/market.js'), 'utf8');
const HTML = readFileSync(join(ROOT, 'tools/market/index.html'), 'utf8');

// ── ① 數量解析：把函式原封不動取出來跑 ──────────────────
{
  /* 從 market.js 直接挖出 `parsePasteLines` 執行，不在測試裡重寫一份——
     重寫的話改了 market.js 這支還會過（同 validate-sw-update 的做法）。 */
  const m = JS.match(/function parsePasteLines\(text\) \{[\s\S]*?\n  \}/);
  push('market.js 有 parsePasteLines()', !!m, m ? '取出成功' : '找不到');
  if (m) {
    const parse = new Function('return ' + m[0].replace(/^\s+/, ''))();
    const cases = [
      ['紫水晶', [['紫水晶', 1]], '沒有數量就是 1'],
      ['紫水晶 3', [['紫水晶', 3]], '名稱後面空白加數量'],
      ['紫水晶 ×3', [['紫水晶', 3]], '×N'],
      ['紫水晶 x3', [['紫水晶', 3]], 'xN'],
      ['紫水晶×3', [['紫水晶', 3]], '×N 沒有空白'],
      ['3 紫水晶', [['紫水晶', 3]], '數量在前'],
      ['- 紫水晶 2', [['紫水晶', 2]], '條列符號'],
      ['Chondrite Ingot 2', [['Chondrite Ingot', 2]], '英文名'],
      ['オリハルコン合金', [['オリハルコン合金', 1]], '日文名'],
      ['紫水晶 (HQ)', [['紫水晶', 1]], 'HQ 標記拿掉'],
      ['', [], '空行略過'],
      ['   ', [], '全空白略過'],
    ];
    for (const [input, want, why] of cases) {
      const got = parse(input).map((r) => [r.name, r.qty]);
      push(`  「${input || '(空)'}」→ ${JSON.stringify(want)}`,
        JSON.stringify(got) === JSON.stringify(want), why + '　實得 ' + JSON.stringify(got));
    }

    /* **名稱本身是純數字時不可以被當成數量而變成空的。**
       「777」這種行雖然不是物品，但不該產生一筆 name 為空的項目。 */
    const numOnly = parse('777');
    push('  純數字的行不會產生空名稱',
      numOnly.every((r) => r.name && r.name.length > 0), JSON.stringify(numOnly));

    const multi = parse('紫水晶 3\nChondrite Ingot 2\n\nオリハルコン合金');
    push('  多行一次解析', multi.length === 3, multi.map((r) => r.name + '×' + r.qty).join('、'));

    /* **數量前面一定要有分隔符**（空白或 ×／x／*）。
       少了這個要求的話「物品 12345」會被拆成名稱「物品 12」＋數量 345——
       因為數量的樣式只吃得下三位數，剩下的兩位就黏回名稱裡了，畫面上看不出來。 */
    const long = parse('物品 12345');
    push('  四位數以上不當成數量（名稱不可以被切斷）',
      long.length === 1 && long[0].name === '物品 12345' && long[0].qty === 1,
      JSON.stringify(long));
  }
}

// ── ② 查不到的要逐行列出來 ─────────────────────────────
{
  push('查不到的行會逐行列出來（不是只報數量）',
    JS.indexOf("'查不到 ' + bad.length + ' 行：'") >= 0 || /查不到 ' \+ bad\.length/.test(JS), '');
  push('  列出來的名稱有轉義（使用者貼的字）', JS.indexOf('esc(bad.slice') >= 0, '');
  push('  超過 8 行時用「等」收尾（不要洗掉整個提示區）',
    JS.indexOf('bad.length > 8') >= 0, '');
}

// ── ③ lookupMany 回的是名字不是 id ─────────────────────
{
  push('用 lookupMany 的 tw 再換成 itemId（不是直接當 id 用）',
    JS.indexOf('byName.get(ItemNames.normalizeName(hit.tw))') >= 0, '');
  push('  查名表沒中時退回用原字串對物品表（直接貼繁中名的情況）',
    JS.indexOf('byName.get(ItemNames.normalizeName(r.name))') >= 0, '');
  push('  正規化走 ItemNames.normalizeName（不自己再寫一份，§4.63）',
    JS.indexOf('function normalizeName') < 0, '');
  push('  itemId 用 == null 判斷（0 不是合法 id，但別用 falsy 擋掉）',
    JS.indexOf('if (id == null)') >= 0, '');
}

// ── 清單上限與合併 ─────────────────────────────────────
{
  push('滿了會講出來而不是靜默丟掉', JS.indexOf('清單已滿（上限 ') >= 0, '');
  push('  併入既有項目時分開計數（使用者才知道發生什麼）',
    JS.indexOf('併入既有 ') >= 0, '');
  const fn = (n) => JS.match(new RegExp('function ' + n + '\\([^)]*\\) \\{[\\s\\S]*?\\n  \\}'))?.[0];
  const MAX = +JS.match(/var MAX_CRAFT_ITEMS = (\d+);/)[1], src = ['putCraft', 'addToCraft', 'addManyToCraft'].map(fn);
  push('  上限 100 件', MAX === 100, String(MAX));
  const box = new Function('MAX_CRAFT_ITEMS', `var craft = [], n = { render: 0, save: 0, warn: 0 };
    function saveDraft() { n.save++; } function updateCraftCount() {} function renderCraft() { n.render++; } function notify() { n.warn++; }
    ${src.join('\n')}
    return { many: addManyToCraft, one: addToCraft, n: n, craft: function () { return craft; } };`)(MAX);
  const r1 = box.many(Array.from({ length: 60 }, (_, i) => ({ itemId: i + 1, qty: 2 })));
  push('  貼 60 件只重算一次（逐件加會打 60 輪市價查詢）', r1.added === 60 && box.n.render === 1 && box.n.save === 1, JSON.stringify(box.n));
  const r2 = box.many([{ itemId: 1, qty: 3 }, ...Array.from({ length: 50 }, (_, i) => ({ itemId: i + 101, qty: 1 }))]);
  push('  超過上限：同一件照樣併、其餘的件數講得出來', r2.merged === 1 && r2.added === 40 && r2.left === 10 && box.craft().length === 100 && box.craft()[0].qty === 5, JSON.stringify(r2));
  const r3 = box.many([{ itemId: 999, qty: 1 }]);
  push('  一件都加不進去就不重算', r3.left === 1 && box.n.render === 2, JSON.stringify(box.n));
  box.one(998, 1); push('  單件加入時滿了會跳提示', box.n.warn === 1 && box.craft().length === 100);
  push('  貼清單與別頁帶來的清單都走同一個入口', (JS.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '').match(/addManyToCraft\(/g) || []).length === 3 && !/forEach\([\s\S]{0,200}addToCraft\(/.test(fn('importPasted')));
}

// ── 名稱翻譯「全部帶去市場查價」→ 這裡的貼清單框（12-26）──────
{
  /* 兩頁各切出真正的那一段接起來跑：存檔鍵、換行分隔、分頁參數只要有一邊改掉，
     使用者看到的就是「按了過去，框是空的」，兩邊都不會報錯。 */
  const NT = readFileSync(join(ROOT, 'tools/name-translator/index.html'), 'utf8');
  const send = NT.match(/\$\('marketBtn'\)\.addEventListener\('click', (function \(\) \{[\s\S]*?\n  \})\);/);
  const recv = JS.match(/try \{\s*var brought = [\s\S]*?catch \(e\) \{[^\n]*\}/);
  const parseSrc = JS.match(/function parsePasteLines\(text\) \{[\s\S]*?\n  \}/);
  push('名稱翻譯與市場頁兩端的交接都還在', !!send && !!recv && !!parseSrc);
  if (send && recv && parseSrc) {
    const go = (rows, full) => {
      const box = new Map(), loc = { href: '' };
      const ss = { getItem: (k) => (box.has(k) ? box.get(k) : null), removeItem: (k) => box.delete(k),
        setItem: (k, v) => { if (full) throw new Error('quota'); box.set(k, String(v)); } };
      new Function('kind', 'last', 'sessionStorage', 'location', 'return ' + send[1])(() => 'item', rows, ss, loc)();
      const els = { '#pasteText': { value: '' }, '#pasteBox': { open: false }, '#pasteHint': { textContent: '' } };
      const land = new Function('sessionStorage', '$', parseSrc[0] + ';' + recv[0]);
      land(ss, (q) => els[q]);
      return { href: loc.href, text: els['#pasteText'].value, open: els['#pasteBox'].open, hint: els['#pasteHint'].textContent, left: box.size };
    };
    const three = go([{ tw: '剛力之龍藥' }, { tw: null }, { tw: ['貴族之書', '別的同名'] }]);
    push('  好幾件：整份帶到、查不到的不帶、框自己打開', three.href === '../market/?tab=craft' && three.text === '剛力之龍藥\n貴族之書' && three.open && /2 件/.test(three.hint), JSON.stringify(three));
    push('  用過就清掉（重新整理不會再冒出來）', three.left === 0);
    const one = go([{ tw: '貴族之書' }]);
    push('  只有一件就直接搜，不碰貼清單框', one.href === '../market/?q=' + encodeURIComponent('貴族之書') && !one.text && !one.open, JSON.stringify(one));
    const quota = go([{ tw: '甲' }, { tw: '乙' }], true);
    push('  存不進去時退回搜第一件，不會沒反應', quota.href === '../market/?q=' + encodeURIComponent('甲'), JSON.stringify(quota));
  }
}

// ── 不解析外站連結這個決定要留在原始碼與畫面上 ──────────
{
  push('原始碼寫下「為什麼不解析 xivgear／Etro 的連結」',
    JS.indexOf('為什麼不解析 xivgear') >= 0 && JS.indexOf('安靜地匯入錯的裝備') >= 0, '');
  push('  頁面也對使用者講明', HTML.indexOf('不解析配裝網站的連結') >= 0, '');
  /* 只在註解裡提到那兩個站是可以的，但**程式碼裡不該真的去打它們**。
     先把區塊註解拿掉再掃（§4.90：掃程式碼的斷言要先拿掉註解）。 */
  const CODE = JS.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/[^\n]*/gm, '');
  push('  沒有真的去打那兩個站',
    CODE.indexOf('xivgear.app') < 0 && CODE.indexOf('etro.gg') < 0, '');
}

// ── 版面與載入 ─────────────────────────────────────────
{
  push('有貼清單的輸入區',
    HTML.indexOf('id="pasteText"') >= 0 && HTML.indexOf('id="pasteBtn"') >= 0, '');
  push('  預設收起來（<details>，不佔掉製作清單的位置）',
    HTML.indexOf('<details class="paste-box"') >= 0 &&
    !/<details class="paste-box"[^>]*\bopen\b/.test(HTML), '');
  push('  summary 有 44px 命中區',
    /\.paste-box > summary \{[^}]*min-height: 44px/.test(HTML), '');
  push('  頁面載了 item-names.js', HTML.indexOf('assets/js/item-names.js') >= 0, '');
  /* 單頁專屬的顏色寫在該頁自己的 style，但**不可以另開一份 :root 色票**（§3.6）。 */
  push('  沒有在貼清單的樣式附近開 :root 色票（§3.6）',
    !/\.paste-box[\s\S]{0,400}:root/.test(HTML), '');
  push('  Ctrl／Cmd+Enter 可送出（貼完手還在輸入框裡）',
    JS.indexOf("e.key === 'Enter'") >= 0 && JS.indexOf('e.ctrlKey || e.metaKey') >= 0, '');
}

let fail = 0;
for (const [n, ok, d] of results) { console.log(`${ok ? '✓' : '✗'} ${n}  ${d ?? ''}`); if (!ok) fail++; }
console.log(fail ? `\n${fail} 項失敗（共 ${results.length}）` : `\n全部通過（${results.length} 項）`);
process.exit(fail ? 1 : 0);
