/* Shared enhancements for ai-computer-quiz.
   Dark-mode toggle, PWA, spaced repetition (SRS), mastery panel,
   shuffle, listening wrong-question sync, lazy self-hosted buddy model.
   Loaded after each page's own script; page globals are read defensively. */
(function () {
  'use strict';
  var DAY = 86400000;
  var INTERVALS = [1, 3, 7, 14, 30];
  var SRS_KEY = 'quizSRSV1';

  if (typeof window.escapeHtml !== 'function') {
    window.escapeHtml = function (s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
    };
  }
  var esc = window.escapeHtml;
  var prefix = location.pathname.indexOf('/admin/') >= 0 ? '../' : '';
  var page = (location.pathname.split('/').pop() || 'index.html');
  var isAdminPage = page === 'admin.html' || location.pathname.indexOf('/admin/') >= 0;

  /* ---------- dark mode toggle (top nav removed: Lingo-style layout) ---------- */
  function initDarkToggle() {
    if (document.getElementById('darkToggle')) return;
    var slot = document.querySelector('.topbar-actions');
    if (!slot) return; /* pages without a top bar simply skip the toggle */
    var btn = document.createElement('button');
    btn.type = 'button'; btn.id = 'darkToggle';
    btn.setAttribute('aria-label', '切换深色模式');
    slot.appendChild(btn);
    function apply(dark) {
      document.documentElement.classList.toggle('dark', dark);
      btn.textContent = dark ? '☀️ 浅色' : '🌙 深色';
      try { localStorage.setItem('quizDarkMode', dark ? '1' : '0'); } catch (e) {}
    }
    var saved = null;
    try { saved = localStorage.getItem('quizDarkMode'); } catch (e) {}
    apply(saved === '1' || (saved === null && window.matchMedia &&
      window.matchMedia('(prefers-color-scheme: dark)').matches));
    btn.addEventListener('click', function () {
      apply(!document.documentElement.classList.contains('dark'));
    });
  }

  /* ---------- PWA ---------- */
  function initPWA() {
    if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
      navigator.serviceWorker.register(prefix + 'sw.js').catch(function () {});
    }
  }

  /* ---------- spaced repetition store ---------- */
  function loadSRS() {
    try { return JSON.parse(localStorage.getItem(SRS_KEY) || '{}'); } catch (e) { return {}; }
  }
  function saveSRS(s) { try { localStorage.setItem(SRS_KEY, JSON.stringify(s)); } catch (e) {} }
  function schedule(key, label) {
    var s = loadSRS();
    if (!s[key]) {
      s[key] = { label: label, step: 0, due: Date.now() + INTERVALS[0] * DAY, addedAt: Date.now() };
      saveSRS(s);
    } else if (label && !s[key].label) { s[key].label = label; saveSRS(s); }
  }
  function review(key, remembered) {
    var s = loadSRS(); if (!s[key]) return;
    if (remembered) {
      s[key].step = Math.min(s[key].step + 1, INTERVALS.length - 1);
    } else { s[key].step = 0; }
    s[key].due = Date.now() + INTERVALS[s[key].step] * DAY;
    s[key].lastReview = Date.now();
    saveSRS(s); renderPanel();
  }
  window.quizSRS = { schedule: schedule, review: review, load: loadSRS };

  function englishLabel(k) {
    var parts = k.split(':'), type = parts[0], idx = +parts[1];
    if (type === 't' && typeof TRANSLATIONS !== 'undefined' && TRANSLATIONS[idx]) {
      return '翻译 · ' + TRANSLATIONS[idx].group + ' · 第' + (idx + 1) + '题：' + TRANSLATIONS[idx].zh;
    }
    if (type === 'c' && typeof CLOZE !== 'undefined' && CLOZE[idx]) {
      return '完形 · ' + CLOZE[idx].title;
    }
    return k;
  }
  function syncEnglishWrong() {
    try {
      var st = JSON.parse(localStorage.getItem('englishQuizStateV1') || '{}');
      (st.wrong || []).forEach(function (k) { schedule(k, englishLabel(k)); });
    } catch (e) {}
  }
  function syncListeningWrong() {
    if (typeof DATA === 'undefined') return;
    try {
      var st = JSON.parse(localStorage.getItem('englishListeningStateV1') || '{}');
      DATA.forEach(function (sec) {
        var rec = st['unit' + sec.unit + '_' + sec.part.toLowerCase()];
        if (!rec || !rec.answers) return;
        sec.questions.forEach(function (q, i) {
          if (rec.answers[i] !== undefined && rec.answers[i] !== q.answer) {
            schedule('l:' + sec.unit + '-' + sec.part + '-' + i,
              '听力 · Unit ' + sec.unit + ' ' + sec.part + ' 第' + (i + 1) + '题：' + q.q);
          }
        });
      });
    } catch (e) {}
  }

  /* ---------- mastery + SRS panel ---------- */
  function masteryRows() {
    var rows = [];
    try {
      var st = JSON.parse(localStorage.getItem('englishQuizStateV1') || '{}');
      var done = st.done || {};
      if (typeof TRANSLATIONS !== 'undefined') {
        var groups = {};
        TRANSLATIONS.forEach(function (q, i) {
          groups[q.group] = groups[q.group] || { total: 0, done: 0 };
          groups[q.group].total++;
          if (done['t:' + i]) groups[q.group].done++;
        });
        Object.keys(groups).forEach(function (g) {
          rows.push({ name: '翻译 · ' + g, done: groups[g].done, total: groups[g].total });
        });
      }
      if (typeof CLOZE !== 'undefined') {
        CLOZE.forEach(function (q, i) {
          rows.push({ name: '完形 · Unit ' + q.unit, done: done['c:' + i] ? 1 : 0, total: 1 });
        });
      }
    } catch (e) {}
    if (typeof DATA !== 'undefined') {
      try {
        var ls = JSON.parse(localStorage.getItem('englishListeningStateV1') || '{}');
        DATA.forEach(function (sec) {
          var rec = ls['unit' + sec.unit + '_' + sec.part.toLowerCase()];
          rows.push({
            name: '听力 · Unit ' + sec.unit + ' ' + sec.part,
            done: rec ? rec.score : 0, total: sec.questions.length
          });
        });
      } catch (e) {}
    }
    return rows;
  }

  var panel = null;
  function renderPanel() {
    if (!panel) return;
    syncEnglishWrong(); syncListeningWrong();
    var srs = loadSRS(), now = Date.now();
    var due = Object.keys(srs).filter(function (k) { return srs[k].due <= now; });
    var upcoming = Object.keys(srs).length - due.length;
    var rows = masteryRows();
    var html = '<h2>📈 掌握度与间隔复习</h2>';
    html += '<h3>今日待复习（' + due.length + '）' +
      (upcoming ? ' · 已排期 ' + upcoming + ' 题' : '') + '</h3>';
    if (!due.length) {
      html += '<div class="enhance-empty">今天没有到期的错题。答错的题会自动按 1 / 3 / 7 / 14 / 30 天排期。</div>';
    } else {
      html += due.map(function (k) {
        return '<div class="srs-item"><span class="grow">' + esc(srs[k].label || k) + '</span>' +
          '<button type="button" class="enhance-btn primary" data-srs-ok="' + esc(k) + '">记得了</button>' +
          '<button type="button" class="enhance-btn" data-srs-no="' + esc(k) + '">忘了</button></div>';
      }).join('');
    }
    if (rows.length) {
      html += '<h3>掌握度</h3>' + rows.map(function (r) {
        var pct = r.total ? Math.round(r.done / r.total * 100) : 0;
        return '<div class="mastery-row"><span class="name">' + esc(r.name) + '</span>' +
          '<span class="mastery-bar"><i style="width:' + pct + '%"></i></span>' +
          '<span>' + r.done + '/' + r.total + '</span></div>';
      }).join('');
    }
    panel.innerHTML = html;
    panel.querySelectorAll('[data-srs-ok]').forEach(function (b) {
      b.addEventListener('click', function () { review(b.getAttribute('data-srs-ok'), true); });
    });
    panel.querySelectorAll('[data-srs-no]').forEach(function (b) {
      b.addEventListener('click', function () { review(b.getAttribute('data-srs-no'), false); });
    });
  }
  function initPanel() {
    if (page !== 'english.html' && page !== 'listening.html') return;
    panel = document.createElement('section');
    panel.className = 'enhance-panel';
    panel.setAttribute('aria-label', '掌握度与间隔复习');
    var slot = document.getElementById('homePanelSlot');
    if (slot) slot.appendChild(panel); else document.body.appendChild(panel);
    renderPanel();
    /* refresh after grading/submission, but only if data changed:
       rebuilding the panel on every click caused visible jank */
    var panelSig = '';
    document.addEventListener('click', function () {
      setTimeout(function () {
        var sig = '';
        try {
          sig = (localStorage.getItem('englishQuizStateV1') || '') +
                (localStorage.getItem('englishListeningStateV1') || '') +
                (localStorage.getItem(SRS_KEY) || '');
        } catch (e) {}
        if (sig !== panelSig) { panelSig = sig; renderPanel(); }
      }, 350);
    });
  }

  /* ---------- listening: loop + skip, wrong sync on finish ---------- */
  function initListening() {
    var audio = document.getElementById('audio');
    if (!audio) return;
    function skip(delta) {
      var dur = audio.duration || 0;
      audio.currentTime = Math.max(0, Math.min(dur || audio.currentTime + delta,
        audio.currentTime + delta));
    }
    var back = document.getElementById('skipBack');
    var fwd = document.getElementById('skipFwd');
    var loop = document.getElementById('loopBtn');
    if (back) back.addEventListener('click', function () { skip(-5); });
    if (fwd) fwd.addEventListener('click', function () { skip(5); });
    if (loop) {
      loop.setAttribute('aria-pressed', String(!!audio.loop));
      loop.addEventListener('click', function () {
        audio.loop = !audio.loop;
        loop.setAttribute('aria-pressed', String(audio.loop));
        loop.classList.toggle('primary', audio.loop);
      });
    }
    if (!back && !fwd && !loop) {
      /* fallback for pages without in-markup controls: inject into the
         player itself (audio lives inside .player now) */
      var player = audio.closest('.player') || document.querySelector('.player');
      if (player && !player.querySelector('.loop-btn')) {
        var row = document.createElement('div');
        row.className = 'player-row';
        var mk = function (label, fn, cls) {
          var b = document.createElement('button');
          b.type = 'button'; b.className = 'enhance-btn ' + (cls || '');
          b.textContent = label; b.addEventListener('click', fn);
          row.appendChild(b); return b;
        };
        mk('⏪ 5秒', function () { skip(-5); });
        mk('5秒 ⏩', function () { skip(5); });
        var lp = mk('🔁 循环精听', function () {
          audio.loop = !audio.loop;
          lp.setAttribute('aria-pressed', String(audio.loop));
        }, 'loop-btn');
        lp.setAttribute('aria-pressed', 'false');
        player.appendChild(row);
      }
    }
    if (typeof window.finish === 'function' && !window.finish.__srsWrapped) {
      var orig = window.finish;
      window.finish = function () {
        var r = orig.apply(this, arguments);
        setTimeout(function () { syncListeningWrong(); renderPanel(); }, 50);
        return r;
      };
      window.finish.__srsWrapped = true;
    }
  }

  /* ---------- desktop pet: rigged Rilakkuma, draggable, animated ----------
     Home: peeks from the right screen edge (half hidden).
     Translation: stands on top of the question panel.
     Cloze / listening / others: stands at the right screen edge.
     Drag anywhere; click = random idle action; long-press = shy/tilt.
     Idle actions randomize with per-action cooldowns; long inactivity
     triggers yawn/stretch/sleep. Answer results react via __petReact. */
  function initBuddy() {
    if (page !== 'english.html' && page !== 'listening.html') return;
    if (document.getElementById('petDock')) return;
    var dock = document.createElement('div');
    dock.id = 'petDock';
    dock.setAttribute('role', 'button');
    dock.setAttribute('aria-label', '学习伙伴小熊，可拖动，点击互动');
    dock.innerHTML = '<div id="petBubble" aria-live="polite"></div>' +
      '<div id="petFallback">🐻</div><div id="petHit"></div>';
    var mv = document.createElement('model-viewer');
    mv.id = 'petModel';
    mv.setAttribute('alt', 'Rilakkuma 学习伙伴');
    mv.setAttribute('camera-orbit', '0deg 84deg 11m');
    mv.setAttribute('field-of-view', '28deg');
    mv.setAttribute('interaction-prompt', 'none');
    mv.setAttribute('shadow-intensity', '0');
    mv.setAttribute('exposure', '1.15');
    mv.setAttribute('loading', 'lazy');
    mv.setAttribute('animation-crossfade-duration', '0.28');
    dock.appendChild(mv);
    document.body.appendChild(dock);
    var bubble = dock.querySelector('#petBubble');
    var fallbackSrc = 'https://raw.githubusercontent.com/RepubIique/repubiique.github.io/8f39530ba0022afff99a6cf5f97e6cd88a6d5ea5/public/rilakkuma/scene.gltf';

    var view = page === 'listening.html' ? 'listening'
      : ((location.hash || '').replace('#', '') || 'home');
    var manual = false;           /* user dragged the pet in this view */
    var ready = false, busy = false, currentAnim = '';
    var lastActionAt = {}, lastInteract = Date.now(), idleTimer = null, bubbleTimer = null;

    var IDLE_ACTIONS = ['Blink', 'LookAround', 'HeadTilt', 'EarWiggle', 'HugBelly',
      'Offer', 'Stretch', 'Yawn', 'SitSwing', 'ReadBook', 'PlaySelf', 'Wave'];
    var CLICK_ACTIONS = ['Wave', 'Offer', 'HeadTilt', 'EarWiggle', 'HugBelly',
      'Heart', 'PlaySelf', 'Blink', 'LookAround', 'CheerUp'];
    var PHRASES = {
      Offer: '给你一串糖葫芦 🍡', Wave: '嗨，我在这儿陪你！', Heart: '喜欢你认真刷题的样子',
      Yawn: '有点困了……你也休息一下眼睛吧', Stretch: '伸个懒腰，继续加油！',
      ReadBook: '我也陪你看一会儿书', HugBelly: '抱抱肚子，慢慢来',
      LookAround: '你在找哪道题呀？', PlaySelf: '嘿嘿，自己玩一会儿',
      HeadTilt: '嗯？这道题在想什么呢', EarWiggle: '耳朵痒痒的',
      Blink: '', SitSwing: '晃晃腿，陪你刷题', CheerUp: '加油加油！',
      Happy: '答对啦，太棒了！', Clap: '啪啪啪，好厉害！', Cheer: '欢呼！',
      Spin: '转圈庆祝！', Trophy: '奖杯是你的！', Comfort: '没关系，错题也是进步',
      Think: '我们一起再想想', Nod: '嗯嗯，就是这样', Sad: '别难过，我陪着你',
      Shy: '被你发现啦……', Peek: '偷瞄一下你在学什么'
    };

    function say(text, ms) {
      if (!text) return;
      bubble.textContent = text;
      bubble.classList.add('show');
      clearTimeout(bubbleTimer);
      bubbleTimer = setTimeout(function () { bubble.classList.remove('show'); }, ms || 2600);
    }
    function hasAnim(name) {
      return ready && mv.availableAnimations && mv.availableAnimations.indexOf(name) >= 0;
    }
    function play(name, loop) {
      if (!hasAnim(name)) return false;
      currentAnim = name;
      try {
        mv.animationName = name;
        mv.currentTime = 0;
        mv.play({ repetitions: loop ? Infinity : 1 });
      } catch (e) { return false; }
      return true;
    }
    function toIdle() {
      busy = false;
      if (!document.hidden) play('Idle', true);
      scheduleIdle();
    }
    function act(name, phrase) {
      if (!hasAnim(name)) return false;
      busy = true;
      lastActionAt[name] = Date.now();
      if (play(name, false)) {
        say(phrase != null ? phrase : PHRASES[name]);
        return true;
      }
      busy = false;
      return false;
    }
    function pick(list, cooldownMs) {
      var now = Date.now();
      var pool = list.filter(function (n) {
        return hasAnim(n) && now - (lastActionAt[n] || 0) > cooldownMs;
      });
      if (!pool.length) pool = list.filter(hasAnim);
      return pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
    }
    function scheduleIdle() {
      clearTimeout(idleTimer);
      if (!ready) return;
      var wait = 6500 + Math.random() * 7500;
      idleTimer = setTimeout(function () {
        if (document.hidden || busy) { scheduleIdle(); return; }
        var idleFor = Date.now() - lastInteract;
        if (idleFor > 180000) { act(pick(['Sleep', 'Yawn', 'LieRest'], 60000)); return; }
        if (idleFor > 75000) { act(pick(['Yawn', 'Stretch', 'SitSwing'], 45000)); return; }
        var next = pick(IDLE_ACTIONS, 30000);
        if (next) act(next); else scheduleIdle();
      }, wait);
    }
    mv.addEventListener('finished', function () { if (busy) toIdle(); });
    document.addEventListener('visibilitychange', function () {
      if (!ready) return;
      if (document.hidden) { try { mv.pause(); } catch (e) {} }
      else if (!busy) play('Idle', true);
    });
    ['pointerdown', 'keydown'].forEach(function (ev) {
      document.addEventListener(ev, function () { lastInteract = Date.now(); }, true);
    });

    /* answer reactions, called from english.html / listening.html */
    window.__petReact = function (ratio, streak) {
      lastInteract = Date.now();
      if (!ready) return;
      if (ratio >= 0.999 && streak >= 10) act('Cheer');
      else if (ratio >= 0.999 && streak >= 5) act('Trophy');
      else if (ratio >= 0.999 && streak >= 3) act('Spin');
      else if (ratio >= 0.7) act(pick(['Happy', 'Clap', 'CheerUp', 'EarWiggle'], 15000));
      else if (ratio > 0) act(pick(['Comfort', 'Nod', 'CheerUp'], 15000));
      else act(pick(['Comfort', 'Think', 'Sad'], 15000));
    };
    window.__petAct = function (name) { act(name); };

    /* ---------- positioning ---------- */
    function place() {
      if (manual) return;
      dock.classList.toggle('stage', view === 'pet');
      mv.setAttribute('camera-orbit', view === 'pet' ? '0deg 84deg 6.2m' : '0deg 84deg 11m');
      var w = dock.offsetWidth || 220, h = dock.offsetHeight || 272;
      var vw = window.innerWidth, vh = window.innerHeight;
      if (view === 'pet') {
        var stage = document.getElementById('petStage');
        dock.classList.remove('peek-right'); dock.classList.remove('peek-left');
        if (stage) {
          var sr = stage.getBoundingClientRect();
          if (!sr.width) { setTimeout(place, 120); return; }
          dock.style.left = Math.round(sr.left + sr.width / 2 - w / 2) + 'px';
          dock.style.top = Math.round(sr.top + sr.height / 2 - h / 2) + 'px';
        }
        return;
      }
      dock.classList.toggle('peek-right', view === 'home');
      if (view === 'home') dock.classList.remove('peek-left');
      if (view === 'home') {
        dock.style.left = Math.round(vw - w / 2) + 'px';
        dock.style.top = Math.round(vh * 0.30) + 'px';
      } else if (view === 'translation') {
        var panel = document.getElementById('translationView');
        if (panel) {
          var r = panel.getBoundingClientRect();
          dock.style.left = Math.round(Math.max(-w * 0.2, Math.min(vw - w * 0.8, r.right - w / 2 - 54))) + 'px';
          dock.style.top = Math.round(r.top - h / 2 - 40) + 'px';
        }
      } else {
        dock.style.left = Math.round(vw - w / 2 - 48) + 'px';
        dock.style.top = Math.round(vh * 0.38) + 'px';
      }
    }
    var placeQueued = false;
    function queuePlace() {
      if (placeQueued) return;
      placeQueued = true;
      requestAnimationFrame(function () { placeQueued = false; place(); });
    }
    window.addEventListener('resize', queuePlace);
    window.addEventListener('scroll', queuePlace, { passive: true });
    document.addEventListener('quiz-view', function (e) {
      view = e.detail || 'home';
      manual = false;
      queuePlace();
      setTimeout(place, 380);
      if (view === 'home' && ready && !busy) act('Peek');
    });
    window.addEventListener('hashchange', function () {
      if (page === 'english.html') {
        view = (location.hash || '').replace('#', '') || 'home';
        manual = false;
        queuePlace();
      }
    });

    /* ---------- drag + click + long-press ---------- */
    var drag = null, longTimer = null, longFired = false;
    var hit = dock.querySelector('#petHit');
    hit.addEventListener('pointerdown', function (e) {
      lastInteract = Date.now();
      if (view === 'pet') { /* display page: centered, no dragging */
        drag = { x: e.clientX, y: e.clientY, left: dock.offsetLeft, top: dock.offsetTop, moved: false, locked: true };
        longFired = false;
        hit.setPointerCapture(e.pointerId);
        e.preventDefault();
        return;
      }
      drag = { x: e.clientX, y: e.clientY, left: dock.offsetLeft, top: dock.offsetTop, moved: false };
      longFired = false;
      hit.setPointerCapture(e.pointerId);
      longTimer = setTimeout(function () {
        if (drag && !drag.moved) { longFired = true; act(pick(['Shy', 'HeadTilt', 'FaceRub'], 20000)); }
      }, 550);
      e.preventDefault();
    });
    hit.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (drag.locked) return;
      if (!drag.moved && Math.hypot(dx, dy) > 7) {
        drag.moved = true;
        clearTimeout(longTimer);
        dock.classList.add('dragging');
        dock.classList.remove('peek-right'); dock.classList.remove('peek-left');
      }
      if (drag.moved) {
        manual = true;
        var w = dock.offsetWidth, h = dock.offsetHeight;
        dock.style.left = Math.max(-w * 0.72, Math.min(window.innerWidth - w * 0.28, drag.left + dx)) + 'px';
        dock.style.top = Math.max(0, Math.min(window.innerHeight - h * 0.5, drag.top + dy)) + 'px';
      }
    });
    function endDrag() {
      clearTimeout(longTimer);
      if (!drag) return;
      var wasDrag = drag.moved;
      drag = null;
      dock.classList.remove('dragging');
      if (wasDrag) {
        var w2 = dock.offsetWidth, center = dock.offsetLeft + w2 / 2, vw2 = window.innerWidth;
        if (center < 26) {
          dock.style.left = Math.round(-w2 / 2) + 'px';
          dock.classList.add('peek-left'); dock.classList.remove('peek-right');
          act('Peek', '我趴在这边偷瞄你 👀');
        } else if (center > vw2 - 26) {
          dock.style.left = Math.round(vw2 - w2 / 2) + 'px';
          dock.classList.add('peek-right'); dock.classList.remove('peek-left');
          act('Peek', '我趴在这边偷瞄你 👀');
        } else {
          dock.classList.remove('peek-left'); dock.classList.remove('peek-right');
          act(pick(['EarWiggle', 'HeadTilt', 'HugBelly'], 10000), '这里也不错，我就待这儿啦');
        }
      }
      else if (!longFired) {
        var next = pick(CLICK_ACTIONS, 25000);
        if (next) act(next);
      }
    }
    hit.addEventListener('pointerup', endDrag);
    hit.addEventListener('pointercancel', endDrag);
    hit.addEventListener('dblclick', function () { manual = false; place(); act('Peek'); });

    /* ---------- model loading (lazy, self-hosted first) ---------- */
    function setSrc(src) { if (src && mv.getAttribute('src') !== src) mv.setAttribute('src', src); }
    function loadLibrary() {
      if (window.customElements && customElements.get('model-viewer')) return Promise.resolve();
      return new Promise(function (resolve, reject) {
        var sc = document.createElement('script');
        sc.type = 'module';
        sc.src = 'https://unpkg.com/@google/model-viewer@4.0.0/dist/model-viewer.min.js';
        sc.integrity = 'sha384-sr9b4Ux0WhAUGclJ0ym0FSY2zSOMmNSn0bP/SA0e6bNCrpn/5W3QL8mm+LdlQMKw';
        sc.crossOrigin = 'anonymous';
        sc.onload = resolve; sc.onerror = reject;
        document.head.appendChild(sc);
      });
    }
    mv.addEventListener('load', function () {
      ready = true;
      dock.classList.add('loaded');
      place();
      if (view === 'home') act('Peek');
      else toIdle();
    });
    function load() {
      var conn = navigator.connection;
      if (conn && (conn.saveData || /2g/.test(conn.effectiveType || ''))) return;
      loadLibrary().then(function () {
        return fetch(prefix + 'assets/rilakkuma/rilakkuma.glb', { method: 'HEAD' });
      }).then(function (r) {
        if (r.ok) { setSrc(prefix + 'assets/rilakkuma/rilakkuma.glb'); return null; }
        return fetch(prefix + 'assets/rilakkuma/rilakkuma.glb.b64?v=15');
      }).then(function (r) { return r && r.ok ? r.text() : null; })
      .then(function (b64) {
        if (!b64) { if (!mv.getAttribute('src')) setSrc(fallbackSrc); return null; }
        return fetch('data:model/gltf-binary;base64,' + b64.replace(/\s+/g, ''))
          .then(function (r) { return r.blob(); });
      }).then(function (blob) {
        if (blob) setSrc(URL.createObjectURL(blob));
      }).catch(function () { if (!mv.getAttribute('src')) setSrc(fallbackSrc); });
    }
    place();
    if ('requestIdleCallback' in window) requestIdleCallback(load, { timeout: 3000 });
    else setTimeout(load, 1200);
  }

  /* ---------- accessibility touch-ups ---------- */
  function initA11y() {
    document.querySelectorAll('button').forEach(function (b) {
      var t = (b.textContent || '').trim();
      if (!b.getAttribute('aria-label') && (t === '☆' || t === '★')) {
        b.setAttribute('aria-label', '收藏本题');
      }
      if (!b.getAttribute('aria-label') && t === '▶') b.setAttribute('aria-label', '播放');
    });
  }

  
  /* ---------- unified account gate + visible sync status ----------
     One account for PC / iOS / Android: index, english and listening share
     the same token and the same Cloudflare document. Listening + SRS sync
     with GET-merge-PUT so other modules' keys are never overwritten, and
     are pulled back down when this device's storage was evicted (iOS). */
  var API = 'https://quiz-live-presence.miraitowa-tech-quiz.workers.dev';
  var TOKEN_KEYS = ['quizAccountSessionV1', 'englishAccountSessionV1'];
  var SYNC_AT_KEY = 'quizLastCloudSyncAt';
  var syncBar = null, syncBusy = false, userInteracted = false, lastSyncSig = null;
  document.addEventListener('pointerdown', function () { userInteracted = true; }, true);

  function storedToken() {
    var t = '';
    TOKEN_KEYS.forEach(function (k) { try { t = t || localStorage.getItem(k) || ''; } catch (e) {} });
    return t;
  }
  function unifiedToken() {
    var t = storedToken();
    if (t) TOKEN_KEYS.forEach(function (k) { try { localStorage.setItem(k, t); } catch (e) {} });
    return t;
  }
  function saveToken(t) {
    TOKEN_KEYS.forEach(function (k) { try { localStorage.setItem(k, t); } catch (e) {} });
  }
  function fmtTime(ts) {
    var d = new Date(ts);
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  function isIOS() { return /iPad|iPhone|iPod/.test(navigator.userAgent || ''); }
  function isStandalone() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      navigator.standalone === true;
  }

  function renderSyncBar(state) {
    if (!syncBar) return;
    var token = storedToken();
    var last = 0;
    try { last = +localStorage.getItem(SYNC_AT_KEY) || 0; } catch (e) {}
    var text, cls = 'sync-bar', btn = '';
    if (!token) {
      cls += ' warn';
      text = '⚠️ 未登录：记录只存在本机，iOS / 微信里可能被清除';
      btn = '<button type="button" class="enhance-btn primary" data-sync-login>登录同步</button>';
    } else if (!navigator.onLine) {
      cls += ' warn';
      text = '📴 离线中：记录先存本机，联网后自动同步' + (last ? '（上次同步 ' + fmtTime(last) + '）' : '');
    } else if (state === 'syncing') {
      text = '☁️ 正在同步到云端…';
    } else if (state === 'failed') {
      cls += ' warn';
      text = '⚠️ 云端暂未同步，记录仍在本机';
      btn = '<button type="button" class="enhance-btn" data-sync-retry>重试</button>';
    } else {
      cls += ' ok';
      text = '☁️ 已登录 · 云端同步开启' + (last ? ' · 上次同步 ' + fmtTime(last) : '');
    }
    if (isIOS() && !isStandalone()) {
      text += ' · iOS 建议用 Safari 打开并「添加到主屏幕」';
    }
    syncBar.className = cls;
    syncBar.innerHTML = '<span class="grow">' + esc(text) + '</span>' + btn;
    var lb = syncBar.querySelector('[data-sync-login]');
    if (lb) lb.addEventListener('click', function () { showAccountGate(true); });
    var rb = syncBar.querySelector('[data-sync-retry]');
    if (rb) rb.addEventListener('click', function () { cloudSyncExtra(); });
  }
  function initSyncBar() {
    if (page === 'admin.html') return;
    syncBar = document.createElement('div');
    syncBar.setAttribute('role', 'status');
    var topbar = document.querySelector('.topbar');
    if (topbar && topbar.parentNode) topbar.parentNode.insertBefore(syncBar, topbar.nextSibling);
    else document.body.insertBefore(syncBar, document.body.firstChild);
    renderSyncBar();
    window.addEventListener('online', function () { renderSyncBar(); cloudSyncExtra(); });
    window.addEventListener('offline', function () { renderSyncBar(); });
    window.addEventListener('storage', function () { renderSyncBar(); });
  }

  var AUTH_ERRORS = {
    invalid_input: '用户名或密码格式不符合要求（密码至少 10 位）。',
    username_taken: '用户名已被注册。',
    invalid_credentials: '用户名或密码错误。',
    invalid_recovery: '用户名或恢复码错误。',
    unauthorized: '登录状态已失效，请重新登录。'
  };
  function showAccountGate(force) {
    if (page !== 'english.html' && page !== 'listening.html') {
      location.href = prefix + 'index.html';
      return;
    }
    if (document.querySelector('.account-gate')) return;
    var gate = document.createElement('div');
    gate.className = 'account-gate';
    gate.innerHTML =
      '<div class="account-card" role="dialog" aria-modal="true" aria-label="账号登录">' +
      '<h2>登录后，记录跟着账号走</h2>' +
      '<p>PC、iOS、安卓共用同一账号。答题、错题、听力成绩和复习排期都会同步到云端，' +
      '换设备或本机记录被清除后，重新登录即可恢复。</p>' +
      '<div class="account-modes">' +
      '<button type="button" data-mode="login" class="enhance-btn primary">登录</button>' +
      '<button type="button" data-mode="register" class="enhance-btn">注册</button>' +
      '<button type="button" data-mode="recover" class="enhance-btn">恢复账号</button></div>' +
      '<input data-f="username" autocomplete="username" placeholder="用户名（2–20 位）">' +
      '<input data-f="password" type="password" autocomplete="current-password" placeholder="密码（至少 10 位）">' +
      '<input data-f="recovery" class="hidden" placeholder="32 位恢复码">' +
      '<input data-f="newPassword" class="hidden" type="password" autocomplete="new-password" placeholder="新密码（至少 10 位）">' +
      '<div class="account-error" data-f="error"></div>' +
      '<div class="account-recovery hidden" data-f="recoveryOut"></div>' +
      '<button type="button" class="enhance-btn primary account-submit" data-f="submit">登录</button>' +
      '<button type="button" class="account-guest" data-f="guest">先以游客模式使用（记录可能丢失）</button>' +
      '</div>';
    document.body.appendChild(gate);
    var mode = 'login';
    var q = function (n) { return gate.querySelector('[data-f="' + n + '"]'); };
    function setMode(m) {
      mode = m;
      gate.querySelectorAll('[data-mode]').forEach(function (b) {
        b.classList.toggle('primary', b.getAttribute('data-mode') === m);
      });
      q('password').classList.toggle('hidden', m === 'recover');
      q('recovery').classList.toggle('hidden', m !== 'recover');
      q('newPassword').classList.toggle('hidden', m !== 'recover');
      q('password').setAttribute('autocomplete', m === 'register' ? 'new-password' : 'current-password');
      q('submit').textContent = m === 'login' ? '登录' : m === 'register' ? '注册并创建账号' : '验证恢复码';
      q('error').textContent = '';
    }
    gate.querySelectorAll('[data-mode]').forEach(function (b) {
      b.addEventListener('click', function () { setMode(b.getAttribute('data-mode')); });
    });
    q('guest').addEventListener('click', function () {
      try { sessionStorage.setItem('quizGuestMode', '1'); } catch (e) {}
      gate.remove(); renderSyncBar();
    });
    q('submit').addEventListener('click', function () {
      var username = q('username').value.trim();
      var body = { username: username };
      if (mode === 'recover') {
        body.recoveryCode = q('recovery').value.trim();
        body.newPassword = q('newPassword').value;
      } else { body.password = q('password').value; }
      q('submit').disabled = true;
      q('error').textContent = '正在连接账号服务…';
      fetch(API + '/auth/' + mode, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        credentials: 'omit', body: JSON.stringify(body)
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (d) {
          if (!r.ok) throw new Error(d.error || ('HTTP ' + r.status));
          return d;
        });
      }).then(function (d) {
        if (!d.token) throw new Error('账号服务未返回登录状态');
        saveToken(d.token);
        try { sessionStorage.removeItem('quizGuestMode'); } catch (e) {}
        if (d.recoveryCode) {
          q('recoveryOut').textContent = '请立即保存恢复码（仅本次显示）：' + d.recoveryCode;
          q('recoveryOut').classList.remove('hidden');
          q('error').textContent = '账号已创建/恢复。保存恢复码后点下面按钮进入。';
          q('submit').textContent = '我已保存，进入题库';
          q('submit').disabled = false;
          q('submit').onclick = function () { location.reload(); };
          q('guest').classList.add('hidden');
        } else {
          /* reload so the page merges cloud + guest records itself */
          location.reload();
        }
      }).catch(function (e) {
        q('error').textContent = AUTH_ERRORS[e.message] || e.message || '连接失败，请重试';
        q('submit').disabled = false;
      });
    });
    if (force) { /* opened from sync bar */ }
    setTimeout(function () { q('username').focus(); }, 50);
  }
  function initAccountGate() {
    if (page !== 'english.html' && page !== 'listening.html') return;
    if (storedToken()) return;
    var guest = false;
    try { guest = sessionStorage.getItem('quizGuestMode') === '1'; } catch (e) {}
    if (!guest) showAccountGate(false);
  }

  /* merge helpers: never let an older device snapshot erase newer records */
  function parseObj(v) {
    try { var o = JSON.parse(v || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; }
    catch (e) { return {}; }
  }
  function mergeListening(local, remote) {
    var out = {}, keys = {};
    Object.keys(local).forEach(function (k) { keys[k] = 1; });
    Object.keys(remote).forEach(function (k) { keys[k] = 1; });
    Object.keys(keys).forEach(function (k) {
      var l = local[k], r = remote[k];
      if (!l) { out[k] = r; return; }
      if (!r) { out[k] = l; return; }
      out[k] = String(r.completedAt || '') > String(l.completedAt || '') ? r : l;
    });
    return out;
  }
  function mergeSRS(local, remote) {
    var out = {}, keys = {};
    Object.keys(local).forEach(function (k) { keys[k] = 1; });
    Object.keys(remote).forEach(function (k) { keys[k] = 1; });
    Object.keys(keys).forEach(function (k) {
      var l = local[k], r = remote[k];
      if (!l) { out[k] = r; return; }
      if (!r) { out[k] = l; return; }
      var lt = Math.max(+l.lastReview || 0, +l.addedAt || 0);
      var rt = Math.max(+r.lastReview || 0, +r.addedAt || 0);
      out[k] = rt > lt ? r : l;
    });
    return out;
  }

  function extraSig() {
    try {
      return (localStorage.getItem('englishListeningStateV1') || '') + '|' +
             (localStorage.getItem(SRS_KEY) || '');
    } catch (e) { return ''; }
  }
  function cloudSyncExtra(force) {
    /* every click used to trigger a full GET /data; skip if unchanged */
    if (!force && lastSyncSig !== null && extraSig() === lastSyncSig) {
      renderSyncBar('synced');
      return Promise.resolve(true);
    }
    var token = unifiedToken();
    if (!token) { renderSyncBar(); return Promise.resolve(false); }
    if (!navigator.onLine) { renderSyncBar(); return Promise.resolve(false); }
    if (syncBusy) return Promise.resolve(false);
    syncBusy = true;
    renderSyncBar('syncing');
    var headers = { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token };
    return fetch(API + '/data', { headers: headers, cache: 'no-store', credentials: 'omit' })
      .then(function (r) {
        if (r.status === 401) {
          TOKEN_KEYS.forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} });
          throw new Error('unauthorized');
        }
        return r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status));
      })
      .then(function (remote) {
        var data = (remote && remote.data) || {};
        var hub = parseObj(data.aiLearningHubNativeV1);
        var localListening = '', localSRS = '';
        try { localListening = localStorage.getItem('englishListeningStateV1') || ''; } catch (e) {}
        try { localSRS = localStorage.getItem(SRS_KEY) || ''; } catch (e) {}
        var mergedListening = mergeListening(parseObj(localListening), parseObj(hub.englishListeningStateV1));
        var mergedSRS = mergeSRS(parseObj(localSRS), parseObj(hub.quizSRSV1));
        var listeningStr = JSON.stringify(mergedListening);
        var srsStr = JSON.stringify(mergedSRS);
        var pulledListening = listeningStr !== (localListening || '{}') &&
          Object.keys(mergedListening).length > 0;
        try {
          if (Object.keys(mergedListening).length) localStorage.setItem('englishListeningStateV1', listeningStr);
          if (Object.keys(mergedSRS).length) localStorage.setItem(SRS_KEY, srsStr);
        } catch (e) {}
        var changed = false;
        if (Object.keys(mergedListening).length && hub.englishListeningStateV1 !== listeningStr) {
          hub.englishListeningStateV1 = listeningStr; changed = true;
        }
        if (Object.keys(mergedSRS).length && hub.quizSRSV1 !== srsStr) {
          hub.quizSRSV1 = srsStr; changed = true;
        }
        function done(ok) {
          if (ok) {
            lastSyncSig = extraSig();
            try { localStorage.setItem(SYNC_AT_KEY, String(Date.now())); } catch (e) {}
          }
          renderSyncBar(ok ? 'synced' : 'failed');
          renderPanel();
          /* listening page rendered from pre-pull state; refresh once,
             only before the user starts answering */
          if (ok && pulledListening && page === 'listening.html' && !userInteracted) {
            var guard = '';
            try { guard = sessionStorage.getItem('quizListeningPullReload') || ''; } catch (e) {}
            if (guard !== listeningStr.length + ':' + Object.keys(mergedListening).length) {
              try {
                sessionStorage.setItem('quizListeningPullReload',
                  listeningStr.length + ':' + Object.keys(mergedListening).length);
              } catch (e) {}
              location.reload();
            }
          }
          return ok;
        }
        if (!changed) return done(true);
        data.aiLearningHubNativeV1 = JSON.stringify(hub);
        return fetch(API + '/data', {
          method: 'PUT', headers: headers, keepalive: true, credentials: 'omit',
          body: JSON.stringify({ data: data })
        }).then(function (r) { return done(r.ok); });
      })
      .catch(function () { renderSyncBar(storedToken() ? 'failed' : undefined); return false; })
      .then(function (ok) { syncBusy = false; return ok; });
  }
  function initCloudSync() {
    var hadEnglish = '', hadIndex = '';
    try { hadEnglish = localStorage.getItem('englishAccountSessionV1') || ''; } catch (e) {}
    try { hadIndex = localStorage.getItem('quizAccountSessionV1') || ''; } catch (e) {}
    var token = unifiedToken();
    /* Page scripts read their own token key before this file loads. If the
       token only existed under the other page's key, reload once so this
       page boots logged-in and merges cloud records. Guarded per token. */
    if (token && ((page === 'english.html' && !hadEnglish) ||
                  (page === 'index.html' && !hadIndex))) {
      var guardKey = 'quizTokenUnifyReload';
      var guard = '';
      try { guard = sessionStorage.getItem(guardKey) || ''; } catch (e) {}
      if (guard !== token.slice(-12)) {
        try { sessionStorage.setItem(guardKey, token.slice(-12)); } catch (e) {}
        location.reload();
        return;
      }
    }
    initSyncBar();
    initAccountGate();
    cloudSyncExtra(true);
    window.addEventListener('online', function () { cloudSyncExtra(true); });
    window.addEventListener('pagehide', function () { cloudSyncExtra(true); });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') cloudSyncExtra(true);
    });
    var clickTimer = null;
    document.addEventListener('click', function () {
      if (clickTimer) clearTimeout(clickTimer);
      clickTimer = setTimeout(cloudSyncExtra, 800);
    });
    /* ask browser to keep storage (helps iOS/Android eviction) */
    if (navigator.storage && navigator.storage.persist) {
      navigator.storage.persist().catch(function () {});
    }
  }

  function init() { if (isAdminPage) return; initDarkToggle(); initPWA(); initPanel(); initListening(); initBuddy(); initA11y(); initCloudSync(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
