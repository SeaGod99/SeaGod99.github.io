/* my-jobs.js — 我的職業等級與數值：在一頁填過，別頁直接帶入（2026-12-26）
 *
 * 需要先載 official-terms.js（職業名）；有 toast.js 就會用。全域 window.MyJobs。
 *
 * ── 存在哪裡 ────────────────────────────────────────────────
 * 不另開存檔，用既有的那幾份，所以沒有「兩份哪份才對」的問題：
 *   等級    ffxiv_job_quests.lv[基礎職業]（職業任務頁一直在用的那份，騎士和劍術士同一個等級）；採掘師、園藝師、漁師也記在這裡
 *           製作職另有 ffxiv_craftsim_stats.jobs[8…15].level：模擬器存過那一職就以它為準，改等級時兩邊一起改
 *   最近用的職業  ffxiv_job_quests.rec（新的在前）
 *   製作數值  ffxiv_craftsim_stats（沒吃料理的）
 *   採集數值  ffxiv_gather_stats＝{g,p,gp}（採集當下的總數，可能吃過料理）；raw＝同一套沒吃料理的，知道才有
 *
 * ── 規矩 ────────────────────────────────────────────────────
 *   帶入是自動的，改記錄一定要使用者按鈕：在理符頁把等級改成 60 只是想看看，不可以害製作模擬器也變成 60 級。
 *   網址裡的參數 > 這一頁自己存過的 > 這裡帶來的。
 *   存檔讀不出來就不寫，回傳 false，由畫面講出來。
 */
(function () {
  'use strict';
  var LS = 'ffxiv_job_quests', SIM = 'ffxiv_craftsim_stats', GATHER = 'ffxiv_gather_stats', FOOD = 'ffxiv_food_stats';
  var FIGHT = 'PLD WAR DRK GNB WHM SCH AST SGE MNK DRG NIN SAM RPR VPR BRD MCH DNC BLM SMN RDM PCT BLU'.split(' ');
  var CRAFT = 'CRP BSM ARM GSM LTW WVR ALC CUL'.split(' '), GATH = 'MIN BTN FSH'.split(' ');       // 順序＝職業 id 8–15、16–18
  var BASE = { PLD: 'GLA', WAR: 'MRD', WHM: 'CNJ', MNK: 'PGL', DRG: 'LNC', NIN: 'ROG', BRD: 'ARC', BLM: 'THM', SMN: 'ACN', SCH: 'ACN' };
  var GROWN = {}; Object.keys(BASE).forEach(function (a) { GROWN[BASE[a]] = 1; });                 // 之後會換職的基礎職業
  var DEF = { level: 100, craftsmanship: 4200, control: 4000, cp: 600 };                          // 製作模擬器的預設值：和它一樣＝沒填過

  function has(o) { return o && typeof o === 'object' && !Array.isArray(o); }
  function read(key) {
    var raw, o;
    try { raw = localStorage.getItem(key); } catch (e) { return { bad: true }; }
    if (!raw) return {};
    try { o = JSON.parse(raw); } catch (e) { return { bad: true }; }
    return has(o) ? { o: o } : { bad: true };
  }
  function write(key, o) { try { localStorage.setItem(key, JSON.stringify(o)); return true; } catch (e) { return false; } }
  function pos(v) { v = Math.floor(Number(v)); return v > 0 && v < 100000 ? v : 0; }
  function base(a) { return BASE[a] || a; }
  function clamp(v, a) { return Math.min(pos(v), a === 'BLU' ? 80 : 100); }
  function name(a) { return window.OfficialTerms && window.OfficialTerms.jobName(a) || a; }

  /** 製作模擬器存的那一職（舊格式是八職共用一組） */
  function sim(a) {
    var i = CRAFT.indexOf(a), o = i >= 0 && read(SIM).o, s = o && (has(o.jobs) ? o.jobs[i + 8] : o.level != null ? o : null);
    return has(s) ? s : null;
  }
  function filled(s) { return ['craftsmanship', 'control', 'cp'].some(function (k) { return pos(s[k]) && pos(s[k]) !== DEF[k]; }); }

  /** 記錄的等級，沒有就是 0 */
  function level(a) {
    var o = read(LS).o, mine = o && has(o.lv) ? clamp(o.lv[base(a)], a) : 0, s = sim(a);
    return s && (mine || filled(s) || pos(s.level) !== DEF.level) ? clamp(s.level, a) || mine : mine;
  }
  function setLevel(a, v) {
    var r = read(LS), o = r.o || {}, i = CRAFT.indexOf(a);
    v = clamp(v, a); if (r.bad || !v) return false;
    if (!has(o.lv)) o.lv = {};
    o.lv[base(a)] = v;
    if (!write(LS, o)) return false;
    var q = i >= 0 && read(SIM).o;
    if (!q) return true;
    if (!has(q.jobs) && q.level != null) { var flat = q; q = { v: 3, jobs: {} }; for (var j = 8; j < 16; j++) q.jobs[j] = Object.assign({}, flat); }
    if (has(q.jobs) && has(q.jobs[i + 8])) { q.jobs[i + 8].level = v; return write(SIM, q); }
    return true;
  }
  /** 使用者在某頁選了這個職業 */
  function use(a) {
    var r = read(LS), o = r.o || {}; if (r.bad || !a) return;
    var l = Array.isArray(o.rec) ? o.rec : []; if (l[0] === a) return;
    o.rec = [a].concat(l.filter(function (x) { return x !== a; })).slice(0, 12);
    write(LS, o);
  }
  /** 這一頁收的職業裡，最近用的那個；都沒用過就挑記錄的等級最高的；再沒有就是 '' */
  function last(list) {
    var o = read(LS).o, rec = (o && Array.isArray(o.rec) ? o.rec : []).slice(), s = read(SIM).o, hit = '';
    if (s && CRAFT[s.lastJob - 8] && level(CRAFT[s.lastJob - 8])) rec.push(CRAFT[s.lastJob - 8]);
    rec.some(function (a) {
      hit = list.indexOf(a) >= 0 ? a : list.filter(function (x) { return base(x) === base(a) && (BASE[x] || BASE[a]); })[0] || '';
      return hit;
    });
    return hit || known(list).sort(function (x, y) { return y.lv - x.lv; }).map(function (x) { return x.lv < 30 && list.indexOf(base(x.a)) >= 0 ? base(x.a) : x.a; })[0] || '';
  }
  /** 清單裡有等級的。30 級換職：還沒到的叫基礎職業的名字，到了的不列基礎職業 */
  function known(list) {
    return list.map(function (a) { var lv = level(a); return { a: a, lv: lv, name: name(lv < 30 ? base(a) : a) }; }).filter(function (x, i, l) {
      if (!x.lv) return false;
      return x.lv < 30 ? l.findIndex(function (y) { return y.name === x.name; }) === i : !GROWN[x.a];
    });
  }

  /** 製作職沒吃料理的數值；沒填過是 null */
  function craft(a) { var s = sim(a); return s && filled(s) ? { craftsmanship: pos(s.craftsmanship), control: pos(s.control), cp: pos(s.cp) } : null; }
  /** 採集數值；raw＝沒吃料理的（知道才有） */
  function gather() {
    var o = read(GATHER).o, f = function (x) { return has(x) && (pos(x.g) || pos(x.p) || pos(x.gp)) ? { g: pos(x.g), p: pos(x.p), gp: pos(x.gp) } : null; }, t = f(o);
    if (t) t.raw = f(o.raw);
    return t;
  }
  /** 料理頁手填的（沒吃料理的數值），鍵是屬性 id；ids 裡一個都沒填就是 null */
  function food(ids) {
    var o = read(FOOD).o, r = {}, n = 0;
    ids.forEach(function (p) { r[p] = o ? pos(o[p]) : 0; if (r[p]) n++; });
    return n ? r : null;
  }

  // ── 畫面 ───────────────────────────────────────────
  var styled = false;
  function style() {
    if (styled) return; styled = true;
    var st = document.createElement('style');
    st.textContent = '.mj{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;margin:8px 0;min-height:32px;font-size:.8rem;line-height:1.5;color:var(--text-dim)}.mj[hidden]{display:none}.mj:focus{outline:none}' +
      '.mj button{min-height:32px;padding:0 12px;font:inherit;color:var(--text);background:var(--bg-surface);border:1px solid var(--border);border-radius:16px;cursor:pointer}' +
      '.mj button:hover,.mj button:focus-visible{border-color:var(--gold);color:var(--gold)}.mj button:focus-visible{outline:2px solid var(--gold);outline-offset:2px}' +
      '.mj a{color:var(--gold)}@media (pointer:coarse){.mj{min-height:44px}.mj button{min-height:44px;border-radius:22px;padding:0 16px}.mj a{display:inline-flex;align-items:center;min-height:44px}}';
    document.head.appendChild(st);
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function toast(t, bad) { if (window.Toast) window.Toast.show(t, bad ? 'err' : undefined); }

  var notes = [];
  /** 別的分頁改了等級、或按上一頁回來：那一行跟著更新 */
  function watch(el) {
    if (notes.indexOf(el) >= 0) return;
    notes.push(el); if (notes.length > 1) return;
    var again = function () { notes.forEach(function (x) { note(x, x._mj[0], x._mj[1], x._mj[2]); }); };
    window.addEventListener('storage', function (e) { if (!e.key || e.key === LS || e.key === SIM) again(); });
    window.addEventListener('pageshow', function (e) { if (e.persisted) again(); });
  }
  /**
   * 等級欄位下面那一行：現在的等級和記錄的一不一樣，一鍵換過去或記下來。
   * el＝空的元素、a＝職業縮寫、lv＝畫面上的等級（0＝沒填）、go(lv)＝把畫面改成這個等級
   */
  function note(el, a, lv, go) {
    style(); el.classList.add('mj'); el.tabIndex = -1; watch(el); el._mj = [a, lv, go];
    var mine = a ? level(a) : 0, n = esc(name(a)); lv = a ? clamp(lv, a) : 0;
    el.hidden = !mine && !lv;
    el.innerHTML = mine && mine === lv ? '<span>' + n + ' Lv' + mine + ' 是你記錄的等級</span>'
      : mine ? '<span>你記錄的' + n + '是 Lv' + mine + '</span><button type="button" data-mj="go">改看 Lv' + mine + '</button>' + (lv ? '<button type="button" data-mj="set">改記成 Lv' + lv + '</button>' : '')
        : lv ? '<button type="button" data-mj="set">記住' + n + ' Lv' + lv + '</button><span>別頁也會自動帶入</span>' : '';
    el.onclick = function (e) {
      var b = e.target.closest('[data-mj]'); if (!b) return;
      if (b.dataset.mj === 'go') go(mine);
      else if (setLevel(a, lv)) { toast('記住了：' + name(a) + ' Lv' + lv); note(el, a, lv, go); }
      else { toast('存檔讀不出來或存不進去，沒有記下來。', true); return; }
      el.focus({ preventScroll: true });                    // 按的那顆鈕不見了，焦點留在這一行
    };
  }

  /**
   * 「用哪個職業的等級」：只問一個等級的頁（FATE、隨機任務）共用。
   * o.input＝等級欄位、o.box＝包著 <select> 的元素、o.own＝這一頁手填等級的存檔鍵、o.change(lv)＝等級換了
   * 存檔鍵有值＝手填的（'0'＝故意不填）；沒有這個鍵＝跟著選的職業，那個職業升級了這裡也跟著變。
   */
  function follow(o) {
    var sel = o.box.querySelector('select'), cur = '', me = {};
    function keep(v) { try { if (v == null) localStorage.removeItem(o.own); else localStorage.setItem(o.own, String(v)); } catch (e) { /* 只是下次不記得 */ } }
    function draw(lv) {
      var l = known(FIGHT);
      o.box.hidden = !l.length;
      sel.innerHTML = l.map(function (x) { return '<option value="' + x.a + '">' + esc(x.name) + ' Lv' + x.lv + '</option>'; }).join('') + '<option value="">自己填</option><option value="0">不看等級</option>';
      sel.value = cur || (lv ? '' : '0');
      if (o.input !== document.activeElement) o.input.value = lv || '';
      return lv;
    }
    /** 進站、上一頁、別的分頁改過時叫；url＝網址帶的等級，沒帶給 null */
    me.read = function (url) {
      var v = null; try { v = localStorage.getItem(o.own); } catch (e) { /* 當成沒填 */ }
      var a = v == null ? last(known(FIGHT).map(function (x) { return x.a; })) : '', lv = url != null ? clamp(url) : v != null ? clamp(v) : a ? level(a) : 0;
      cur = a && level(a) === lv ? a : '';
      return draw(lv);
    };
    /** 使用者改了等級欄位 */
    me.typed = function () { var lv = clamp(o.input.value); cur = ''; sel.value = lv ? '' : '0'; keep(lv || (known(FIGHT).length ? 0 : null)); return lv; };
    me.on = function () { return cur; };
    sel.addEventListener('change', function () {
      var v = sel.value; cur = v === '0' ? '' : v;
      if (cur) { keep(null); use(cur); o.change(draw(level(cur))); return; }
      var lv = v === '0' ? 0 : clamp(o.input.value);
      if (v === '0') o.input.value = ''; else o.input.focus();
      keep(lv); o.change(lv);
    });
    var again = function () { if (cur || o.box.hidden) o.change(me.read(null)); };
    window.addEventListener('storage', function (e) { if (!e.key || e.key === LS) again(); });
    window.addEventListener('pageshow', function (e) { if (e.persisted) again(); });
    return me;
  }

  window.MyJobs = { FIGHT: FIGHT, CRAFT: CRAFT, GATHER: GATH, DEF: DEF, KEYS: [LS, SIM, GATHER, FOOD], base: base, name: name, level: level, setLevel: setLevel, use: use, last: last, known: known,
    craft: craft, gather: gather, food: food, note: note, follow: follow, style: style };
})();
