// look-data.js — 把 data/look-alikes.json 的欄式資料切回「造型 → 外觀 → 裝備」。
// 寫入端是 scripts/build-look-alikes.mjs，兩邊的順序與旗標要一致（validate-look-alikes.mjs 逐件核對）。
(function () {
  'use strict';
  var LIMIT = ['', '限男性', '限女性', '限特定種族'];

  /** → { shapes: [{cat, looks: [[裝備…]…]}], byId: {id: 裝備} }；裝備帶 shape（造型）與 look（外觀） */
  function unpack(db) {
    var names = db.name.split('\n'), at = 0, id = 0, icon = 0, byId = {};
    var classes = db.classes.map(function (c) { return { label: c[0], jobs: c[1].split(',') }; });
    var shapes = db.shapes.map(function (s) {
      var shape = { cat: db.cats[s[0]], looks: [], n: 0 };
      s.slice(1).forEach(function (len) {
        var look = [];
        for (var i = 0; i < len; i++, at++) {
          id += db.id[at]; icon += db.icon[at];
          var f = db.flags[at];
          var x = {
            id: id, name: names[at], icon: icon, lv: db.level[at], il: db.ilvl[at], cls: classes[db.class[at]],
            mk: !!(f & 1), dye: (f >> 1) & 3, limit: LIMIT[(f >> 3) & 3], shape: shape, look: look
          };
          look.push(x); byId[id] = x; shape.n++;
        }
        shape.looks.push(look);
      });
      return shape;
    });
    return { shapes: shapes, byId: byId };
  }

  function iconUrl(n) {
    var s = ('000000' + n).slice(-6);
    return 'https://xivapi.com/i/' + s.slice(0, 3) + '000/' + s + '.png';
  }

  window.LookData = { unpack: unpack, iconUrl: iconUrl };
})();
