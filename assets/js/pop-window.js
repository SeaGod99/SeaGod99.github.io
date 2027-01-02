/* pop-window.js — 永遠在最上層的小窗（2027-01-02 從浮動小窗抽出來，新月島計時板也用）
 *
 * 用瀏覽器的 Document Picture-in-Picture；沒有這個功能的瀏覽器改開一般的小視窗。兩種都是「主頁把內容放進另一個 document」。
 *
 *   const pop = popWindow({ name, title, css: [絕對網址…], tick, opened, closed });
 *   await pop.open([寬, 高])   已經開著就關掉。開不起來回傳要給使用者看的那句話，開成了回 ''
 *   pop.root                   小窗裡放內容的 <div class="w">；沒開著是 null
 *   tick()                     每秒叫一次。closed(box)：關掉時叫；自己拉過大小的話 box＝[寬, 高]，沒有就是 null
 *
 * ⚠ 計時器要掛在**小窗自己的 window** 上：主分頁退到背景 5 分鐘後，瀏覽器會把它的 setInterval 降到一分鐘一次，
 *   倒數就會一跳一跳的；小窗自己一直看得見，掛在它上面的不會被降。
 */
export const PIP = 'documentPictureInPicture' in window;

export function popWindow(o) {
  let pop = null;
  function mount(win, want) {
    const d = win.document, root = d.createElement('div');
    d.head.replaceChildren(); d.body.replaceChildren();                                // 一般小視窗可能是上次留下來的同一個
    d.title = o.title;
    d.documentElement.lang = 'zh-TW'; d.documentElement.className = 'w-doc'; d.documentElement.dataset.theme = document.documentElement.dataset.theme || 'dark';
    for (const href of o.css) { const l = d.createElement('link'); l.rel = 'stylesheet'; l.href = href; d.head.append(l); }
    root.className = 'w'; d.body.append(root);
    pop = { win, root, got: null };
    win.setInterval(() => o.tick(), 1000);
    // 瀏覽器不一定照要求的大小開（螢幕小、邊框）。要跟「開好的樣子」比才知道有沒有被拉過——跟要求的比，小窗會一次比一次小
    win.setTimeout(() => { if (pop && pop.win === win) pop.got = [win.innerWidth, win.innerHeight]; }, 700);
    win.addEventListener('pagehide', () => {
      if (!pop || pop.win !== win) return;
      const got = pop.got, end = [win.innerWidth, win.innerHeight];
      const box = got && end.some((n, i) => Math.abs(n - got[i]) > 8) ? end.map((n, i) => n + want[i] - got[i]) : null;
      pop = null; o.closed(box);
    });
    o.opened();
  }
  // 主頁離開時小窗一起收掉（一般小視窗不會自己關，會留下一個停住的時鐘）
  window.addEventListener('pagehide', () => { if (pop) pop.win.close(); });
  return {
    get root() { return pop && pop.root; },
    get win() { return pop && pop.win; },
    async open([width, height]) {
      if (pop) { pop.win.close(); return ''; }
      try {
        const win = PIP ? await window.documentPictureInPicture.requestWindow({ width, height }) : window.open('', o.name, `popup,width=${width},height=${height}`);
        if (!win) return '小視窗被瀏覽器擋下來了，請在網址列允許這個網站開彈出視窗，再按一次。';
        mount(win, [width, height]); return '';
      } catch (e) { return '開不起來：' + (e && e.message || e); }
    },
  };
}
