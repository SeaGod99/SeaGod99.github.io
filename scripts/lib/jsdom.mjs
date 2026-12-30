// jsdom.mjs — 回歸用的 JSDOM：每個視窗都先有 theme.js 的全站小工具（SGT_esc、SGT_fold、SGT_copy、SGT_item…）
//
// 真的頁面在 <head> 就同步載 theme.js，頁面程式直接用這幾個；回歸是自己挑檔案載的，漏了會整頁掛掉。
// 只取 kit:start～kit:end 那一段：整支載進來會多長出主題鈕、頂列與 PWA 標籤，影響別的檢查。
// 用法和 jsdom 相同：`const { JSDOM, VirtualConsole } = await import('./lib/jsdom.mjs')`
import { readFileSync } from "node:fs";

const { JSDOM: Base, VirtualConsole, CookieJar, ResourceLoader } = await import("jsdom");
const THEME = readFileSync(new URL("../../assets/js/theme.js", import.meta.url), "utf8");
export const KIT = /\/\* kit:start \*\/([\s\S]*?)\/\* kit:end \*\//.exec(THEME)[1];

export class JSDOM extends Base {
  constructor(html, opts = {}) {
    super(html, { ...opts, beforeParse(w) {
      if (opts.runScripts) w.eval(KIT);
      else new Function('window', 'navigator', 'document', 'history', 'location', 'URLSearchParams', KIT)(w, w.navigator, w.document, w.history, w.location, w.URLSearchParams);
      // 頁面是 ES module、由回歸在 node 裡直接 import 的（route.js、zone.js…）：模組裡的 window 是 node 的全域
      const g = (globalThis.window ??= {});
      if (g !== w) for (const k of ['SGT_esc', 'SGT_fold', 'SGT_match', 'SGT_copy', 'SGT_icon', 'SGT_query', 'SGT_item', 'SGT_quest', 'SGT_ref']) g[k] = w[k];
      opts.beforeParse?.(w);
    } });
  }
}
export { VirtualConsole, CookieJar, ResourceLoader };
