/* 文字指令辭典（/tools/text-commands/）。資料：data/text-commands.json（scripts/build-text-commands.mjs）
   網址：?q=關鍵字 ?c=分類序號（p＝代名詞） ?id=指令 id（展開那一個） */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function fold(s) { return window.SGT_fold ? window.SGT_fold(s) : String(s == null ? '' : s).toLowerCase(); }

  var DB = null, HAY = [], EMOTE = -1, open = {}, state = { q: '', c: '', id: 0 };
  var FLAG = { 1: '巨集用', 2: '只能在對話欄輸入', 3: '已無法使用' };
  var KIND = ['可以指定的對象', '場上標記的對象', '會換成文字的', '等待'];

  /* ── 說明：⟦⟧ 是可以輸入的字，>> 開頭是小標，範例裡以 / 開頭的行可以複製 ── */
  function rich(s) { return esc(s).replace(/⟦/g, '<b>').replace(/⟧/g, '</b>'); }
  function body(r) {
    var text = r[5] === '*' ? DB.std : r[5], out = [], ex = false;
    text.split('\n').forEach(function (l) {
      if (!l) return;
      if (/^>>/.test(l)) { ex = /範例|示例/.test(l); out.push('<h4>' + rich(l.slice(2).replace(/[：:]$/, '')) + '</h4>'); return; }
      if (ex && l.charAt(0) === '/') { out.push('<p class="ex"><code>' + esc(l) + '</code>' + copyBtn(l.trim()) + '</p>'); return; }
      out.push('<p' + (/^⟦[^⟧]*⟧$/.test(l) ? ' class="sy"' : /^　/.test(l) ? ' class="in"' : '') + '>' + rich(l.replace(/^　+/, '')) + '</p>');
    });
    return out.join('');
  }
  function copyBtn(t) { return '<button type="button" class="cp" data-copy="' + esc(t) + '" aria-label="複製 ' + esc(t) + '">複製</button>'; }

  function row(r) {
    var n = r[2], on = !!open[r[0]], more = !!r[5] || !!r[7];
    var name = '<code class="zh">' + esc(n[0]) + '</code>' + (n[1] && n[1] !== n[0] ? ' <code class="sh">' + esc(n[1]) + '</code>' : '') +
      r[3].split(/\s+/).filter(Boolean).map(function (a) { return ' <span class="arg">' + esc(a) + '</span>'; }).join('');
    var en = [n[2], n[3]].filter(function (x, i, a) { return x && x !== n[0] && a.indexOf(x) === i; }).map(function (x) { return '<code>' + esc(x) + '</code>'; }).join(' ');
    return '<li class="cmd' + (on ? ' on' : '') + (r[6] === 3 ? ' off' : '') + '" data-id="' + r[0] + '"><div class="hd">' +
      (more ? '<button type="button" class="tg" aria-expanded="' + on + '">' : '<div class="tg">') +
        '<span class="nm">' + name + (r[6] ? ' <span class="fl f' + r[6] + '">' + FLAG[r[6]] + '</span>' : '') + '</span>' +
        '<span class="en">' + en + '</span><span class="sm">' + esc(r[4]) + '</span>' +
      (more ? '</button>' : '</div>') + (r[6] === 3 ? '' : copyBtn(n[0])) + '</div>' +
      (on ? '<div class="bd">' + body(r) + (r[7] ? '<p class="lk"><a href="../../collections/emotes/?id=' + encodeURIComponent('id:' + r[7]) + '">表情收藏：怎麼取得</a></p>' : '') + '</div>' : '') + '</li>';
  }

  function pronouns(q) {
    return DB.pronouns.map(function (list, i) {
      var l = list.filter(function (p) { return !q || fold(p.join(' ')).indexOf(q) >= 0; });
      return l.length ? '<h3>' + KIND[i] + '</h3><ul class="prs">' + l.map(function (p) {
        return '<li><code class="zh">' + esc(p[0]) + '</code>' + (p[1] !== p[0] ? '<code>' + esc(p[1]) + '</code>' : '<span></span>') + copyBtn(p[2] ? p[1] : p[0]) + (p[2] ? '<small>' + esc(p[2]) + '</small>' : '') + '</li>';
      }).join('') + '</ul>' : '';
    }).join('');
  }

  /* 名字對得上的排在只有說明提到的前面 */
  function find(q) {
    var words = q.split(/\s+/).filter(Boolean), bare = q.replace(/^\//, '');
    return DB.data.map(function (r, i) {
      if (!words.every(function (w) { return HAY[i][1].indexOf(w) >= 0; })) return null;
      var names = HAY[i][0], s = names.indexOf('/' + bare) >= 0 ? 0 : names.some(function (n) { return n.indexOf('/' + bare) === 0; }) ? 1 : names.some(function (n) { return n.indexOf(bare) >= 0; }) ? 2 : 3;
      return [s, i, r];
    }).filter(Boolean).sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }).map(function (x) { return x[2]; });
  }

  function render() {
    var q = fold(state.q).trim(), html = '', n = 0;
    $('cats').querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.c === state.c)); });
    if (state.c === 'p') { html = pronouns(q); n = DB.pronouns.reduce(function (a, l) { return a + l.length; }, 0); }
    else {
      var inCat = function (r) { return state.c === '' || r[1] === +state.c; };
      if (q) {
        var hit = find(q).filter(inCat); n = hit.length;
        html = hit.length ? '<ul class="cmds">' + hit.map(row).join('') + '</ul>' : '';
        if (state.c === '') html += pronouns(q);
      } else DB.cats.forEach(function (c, i) {
        if (state.c === '' ? i === EMOTE : i !== +state.c) return;                       // 表情有 266 個，沒選它時不攤開
        var l = DB.data.filter(function (r) { return r[1] === i; }); n += l.length;
        html += (state.c === '' ? '<h3>' + esc(c) + '</h3>' : '') + '<ul class="cmds">' + l.map(row).join('') + '</ul>';
      });
    }
    $('out').innerHTML = html || '<p class="empty">沒有符合「' + esc(state.q) + '」的指令。</p>';
    $('stat').textContent = q ? '找到 ' + n + ' 個' : state.c === 'p' ? n + ' 組' : n + ' 個指令' + (state.c === '' ? '，另有 ' + DB.data.filter(function (r) { return r[1] === EMOTE; }).length + ' 個表情動作' : '');
  }
  function sync() {
    var p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    if (state.c !== '') p.set('c', state.c);
    if (state.id) p.set('id', state.id);
    var s = p.toString(); history.replaceState(null, '', location.pathname + (s ? '?' + s : ''));
  }

  /* ── 複製 ───────────────────────────────── */
  function copied(btn, ok) {
    if (!ok) { if (window.Toast) window.Toast.show('瀏覽器不讓網頁複製，請自己選取：' + btn.dataset.copy); return; }
    btn.textContent = '✓ 已複製'; btn.classList.add('ok');
    clearTimeout(btn._t); btn._t = setTimeout(function () { btn.textContent = '複製'; btn.classList.remove('ok'); }, 1400);
  }
  function copy(btn) {
    var t = btn.dataset.copy;
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(function () { copied(btn, true); }, function () { copied(btn, false); });
    else copied(btn, false);
  }

  $('out').addEventListener('click', function (e) {
    var c = e.target.closest('.cp'); if (c) { copy(c); return; }
    var b = e.target.closest('button.tg'); if (!b) return;
    var li = b.closest('.cmd'), id = +li.dataset.id; open[id] = !open[id];
    if (!open[id]) delete open[id];
    state.id = open[id] ? id : 0;
    li.outerHTML = row(DB.data.filter(function (r) { return r[0] === id; })[0]);
    var nb = $('out').querySelector('[data-id="' + id + '"] .tg'); if (nb) nb.focus();
    sync();
  });
  $('cats').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    state.c = b.dataset.c; state.id = 0; render(); sync();
  });
  var t = 0;
  $('q').addEventListener('input', function () { clearTimeout(t); var el = this; t = setTimeout(function () { state.q = el.value.trim(); state.id = 0; render(); sync(); }, 120); });
  $('q').addEventListener('keydown', function (e) { if (e.key === 'Escape' && this.value) { this.value = ''; state.q = ''; render(); sync(); } });

  fetch('../../data/text-commands.json').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) {
    DB = d; EMOTE = d.cats.length - 1;
    HAY = d.data.map(function (r) {
      var names = r[2].filter(Boolean).map(fold);
      return [names, names.join(' ') + ' ' + fold(r[3] + ' ' + r[4] + ' ' + d.cats[r[1]] + ' ' + (r[5] === '*' ? '' : r[5].replace(/[⟦⟧]/g, '')))];
    });
    var p = new URLSearchParams(location.search), c = p.get('c');
    state.q = (p.get('q') || '').trim();
    state.c = c === 'p' || (c && d.cats[+c]) ? c : '';
    var one = d.data.filter(function (r) { return r[0] === +p.get('id'); })[0];
    if (one) { state.id = one[0]; open[one[0]] = true; if (!state.q && state.c !== String(one[1])) state.c = String(one[1]); }
    $('q').value = state.q;
    $('cats').innerHTML = [['', '全部']].concat(d.cats.map(function (n, i) { return [String(i), n]; }), [['p', '代名詞']]).map(function (x) {
      return '<button type="button" class="chip" data-c="' + x[0] + '">' + esc(x[1]) + '</button>';
    }).join('');
    render();
    if (one) { var el = $('out').querySelector('[data-id="' + one[0] + '"]'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' }); }
  }).catch(function () { $('out').innerHTML = '<p class="empty">資料讀不到，請重新整理。</p>'; });
})();
