/* ics.js — 行事曆檔（.ics）與 Google 日曆連結的單一來源（2026-12-27）
 *
 * 原本只有園藝頁會匯出，寫在 gardening.js 裡；上線行程表也要，就抽出來共用。純前端產檔，不連網。
 *
 *   SGT_ics.save(events, '檔名', '哪一頁')      存成 .ics；沒有事件就不存，回傳存了幾筆
 *   SGT_ics.text(events, '哪一頁', now)         只要文字（回歸用）
 *   SGT_ics.google(event)                       一筆 → 「加到 Google 日曆」的網址
 *
 *   event = { uid, start, end, title, desc, where?, before? }
 *     start／end 是毫秒；before 是提前幾分鐘提醒，不給就不提醒。
 *     uid 要固定（同一件事重匯一次是更新，不是多一筆），網域由這裡補。
 */
(function () {
  'use strict';
  function time(ms) { return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); }
  function esc(s) { return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
  /* RFC 5545 一行最多 75 個 UTF-8 位元組，中文一字 3 個，20 個字就要折。照整個字切（emoji 是兩個 char 一個字），不然會變亂碼。 */
  function fold(line) {
    var out = [], cur = '', len = 0;
    Array.from(line).forEach(function (ch) {
      var c = ch.codePointAt(0), b = c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
      if (len + b > 73) { out.push(cur); cur = ' '; len = 1; }
      cur += ch; len += b;
    });
    out.push(cur);
    return out.join('\r\n');
  }
  function text(events, from, now) {
    var stamp = time(now || Date.now());
    var L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SeaGod Toolbox//' + (from || 'Toolbox') + '//ZH-TW', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
    events.forEach(function (e) {
      L.push('BEGIN:VEVENT', 'UID:' + e.uid + '@seagod99.github.io', 'DTSTAMP:' + stamp, 'DTSTART:' + time(e.start), 'DTEND:' + time(e.end));
      L.push(fold('SUMMARY:' + esc(e.title)));
      if (e.where) L.push(fold('LOCATION:' + esc(e.where)));
      L.push(fold('DESCRIPTION:' + esc(e.desc)));
      if (e.before != null) L.push('BEGIN:VALARM', 'TRIGGER:-PT' + (e.before % 60 ? e.before + 'M' : e.before / 60 + 'H'), 'ACTION:DISPLAY', fold('DESCRIPTION:' + esc(e.title)), 'END:VALARM');
      L.push('END:VEVENT');
    });
    L.push('END:VCALENDAR');
    return L.join('\r\n') + '\r\n';
  }
  function save(events, file, from) {
    if (!events.length) return 0;
    var url = URL.createObjectURL(new Blob([text(events, from)], { type: 'text/calendar;charset=utf-8' })), a = document.createElement('a');
    a.href = url; a.download = file.replace(/[\\/:*?"<>|]/g, '') + '.ics';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    return events.length;
  }
  function google(e) {
    var q = new URLSearchParams({ action: 'TEMPLATE', text: e.title, dates: time(e.start) + '/' + time(e.end), details: e.desc || '' });
    if (e.where) q.set('location', e.where);
    return 'https://calendar.google.com/calendar/render?' + q;
  }
  window.SGT_ics = { text: text, save: save, google: google };
})();
