window.__petGreetLock = { allow: false };
/* 打招呼带用户名：登录用户用账号名，游客叫「朋友」。
   气泡走 textContent 本就安全，这里再清洗一遍防注入。 */
window.__petGreetName = function () {
  try {
    var un = '';
    var keys = ['englishUsernameV1', 'quizUsernameV1', 'accountUsername'];
    for (var i = 0; i < keys.length && !un; i++) un = (localStorage.getItem(keys[i]) || '').trim();
    if (!un) {
      var pn = document.getElementById('profileName');
      var t = pn ? (pn.textContent || '').trim() : '';
      if (t && t.indexOf('未登录') !== 0) un = t;
    }
    un = un.replace(/[<>&"'`「」\r\n]/g, '').slice(0, 20);
    if (un) return un;
  } catch (e) {}
  return '朋友';
};
setTimeout(function () { window.__petGreetLock = null; }, 14000);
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
      var hadController = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.register(prefix + 'sw.js').catch(function () {});
      /* when an updated SW takes over, reload once so stale cached
         assets (old model-viewer lib) cannot stick on iOS */
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (!hadController) return;
        try {
          if (sessionStorage.getItem('quizSwReloaded')) return;
          sessionStorage.setItem('quizSwReloaded', '1');
        } catch (e) {}
        location.reload();
      });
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
        if (!rec || rec.cleared || !rec.answers) return;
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
            done: (rec && !rec.cleared) ? rec.score : 0, total: sec.questions.length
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
      }, 700);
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
      '<div id="petAnger" aria-hidden="true">💢</div>' +
      '<div id="petNoseBubble" aria-hidden="true"></div>' +
      '<div id="petFallback">🐻</div><div id="petHit"></div>';
    /* v152.1: plush video bear (41 actions) replaces the GLB model-viewer.
       Original GLB assets stay in the repo for rollback. Videos are stored
       as .mp4.b64 text (same trick as rilakkuma.glb.b64) and decoded to
       Blob URLs on demand; cream background is flood-fill keyed out so
       the bear is transparent over any page colour. */
    var mv = document.createElement('canvas');
    mv.id = 'petModel'; mv.width = 270; mv.height = 360;
    mv.setAttribute('role', 'img');
    mv.setAttribute('aria-label', '轻松熊学习伙伴');
    dock.appendChild(mv);
    var petVideo = document.createElement('video');
    petVideo.muted = true; petVideo.playsInline = true;
    petVideo.setAttribute('playsinline', ''); petVideo.setAttribute('webkit-playsinline', '');
    petVideo.style.display = 'none';
    dock.appendChild(petVideo);
    var BEAR_ACTIONS = {
      Idle:'idle', Wave:'wave', Happy:'happy', Heart:'heart', Trophy:'trophy',
      Comfort:'comfort', Think:'think', SleepSit:'sleepsit', Yawn:'yawn',
      Stretch:'stretch', HeadTilt:'headtilt', Shy:'shy', EarWiggle:'earwiggle',
      HugBelly:'hugbelly', Clap:'clap', Cheer:'cheer', Sad:'sad',
      CheerUp:'cheerup', Spin:'spin', Peek:'peek', Tantrum:'tantrum',
      PlaySelf:'playself', ReadBook:'readbook', SitSwing:'sitswing',
      LookAround:'lookaround', Offer:'offer', Nod:'nod', ShakeHead:'shakehead',
      Blink:'blink', FaceRub:'facerub', Surprise:'surprise', Stomp:'stomp',
      Confused:'confused', Proud:'proud', RaiseHand:'raisehand', Point:'point',
      WriteNote:'writenote', Shrug:'shrug', Sleep:'sleep',
      WakeUp:'wakeup', LieRest:'lierest'
    };
    var bearBlobCache = {}, bearLoadSeq = 0;
    function bearVideoURL(file) {
      if (bearBlobCache[file]) return Promise.resolve(bearBlobCache[file]);
      return fetch(prefix + 'assets/bear-video/' + file + '.mp4.b64?v=152.2.31')
        .then(function (r) { if (!r.ok) throw new Error('bear-' + r.status); return r.text(); })
        .then(function (b64) {
          var bin = atob(b64.replace(/\s+/g, ''));
          var bytes = new Uint8Array(bin.length);
          for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          var url = URL.createObjectURL(new Blob([bytes], { type: 'video/mp4' }));
          bearBlobCache[file] = url; return url;
        });
    }
    /* flood-fill background removal: only background connected to the
       edges becomes transparent, so the cream belly/muzzle stays. */
    (function bearKeyLoop() {
      var W = 270, H = 360;
      var off = document.createElement('canvas'); off.width = W; off.height = H;
      var octx = off.getContext('2d', { willReadFrequently: true });
      var ctx = mv.getContext('2d');
      var seen = new Uint8Array(W * H), stack = new Int32Array(W * H);
      function frame() {
        if (petVideo.readyState >= 2 && !document.hidden) {
          octx.drawImage(petVideo, 0, 0, W, H);
          var img = octx.getImageData(0, 0, W, H), d = img.data;
          var br = 0, bg = 0, bb = 0, corners = [0, (W - 1) * 4, (H - 1) * W * 4, ((H - 1) * W + W - 1) * 4];
          for (var ci = 0; ci < 4; ci++) { br += d[corners[ci]] / 4; bg += d[corners[ci] + 1] / 4; bb += d[corners[ci] + 2] / 4; }
          var THR = 120;
          function dist(i) { return Math.abs(d[i] - br) + Math.abs(d[i + 1] - bg) + Math.abs(d[i + 2] - bb); }
          seen.fill(0); var sp = 0;
          function seed(p) { if (!seen[p] && dist(p * 4) < THR) { seen[p] = 1; stack[sp++] = p; } }
          var x, y;
          for (x = 0; x < W; x++) { seed(x); seed((H - 1) * W + x); }
          for (y = 0; y < H; y++) { seed(y * W); seed(y * W + W - 1); }
          while (sp > 0) {
            var p = stack[--sp], px = p % W, py = (p / W) | 0, dd = dist(p * 4);
            d[p * 4 + 3] = dd < THR - 35 ? 0 : Math.round(255 * (dd - (THR - 35)) / 35);
            if (px > 0) seed(p - 1); if (px < W - 1) seed(p + 1);
            if (py > 0) seed(p - W); if (py < H - 1) seed(p + W);
          }
          ctx.clearRect(0, 0, W, H); ctx.putImageData(img, 0, 0);
        }
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    })();
    document.body.appendChild(dock);
    var bubble = dock.querySelector('#petBubble');
    var anger = dock.querySelector('#petAnger');
    var angerTimer = null;
    var noseBubble = dock.querySelector('#petNoseBubble');
    var fallbackSrc = null; /* new model is self-hosted only; emoji fallback on error */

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
      Shy: '被你发现啦……', Peek: '偷瞄一下你在学什么', Tantrum: '哼！耳朵都气掉了！', Stomp: '气得跺脚，耳朵都扔了！', SleepSit: ''
    };

    /* 气泡整体 clamp 在视口内：按气泡实际宽高算，靠边自动翻转一侧，
       左右上下各留 8px，拖动/滚动跟随时同样不溢出 */
    function placeBubble() {
      if (dock.classList.contains('stage')) {
        bubble.style.position = ''; bubble.style.left = '';
        bubble.style.right = ''; bubble.style.top = '';
        return;
      }
      var r = dock.getBoundingClientRect();
      bubble.style.position = 'fixed'; bubble.style.right = 'auto';
      var bw = bubble.offsetWidth || 200, bh = bubble.offsetHeight || 54;
      var cx = r.left + r.width / 2;
      var left = cx > window.innerWidth / 2 ? r.left - bw - 6 : r.right + 6;
      left = Math.max(8, Math.min(window.innerWidth - bw - 8, left));
      var top = Math.max(8, Math.min(window.innerHeight - bh - 8, r.top - 46));
      bubble.style.left = Math.round(left) + 'px';
      bubble.style.top = Math.round(top) + 'px';
    }
    window.__petPlaceBubble = placeBubble;
    function say(text, ms) {
      if (!text) return;
      if (window.__petGreetLock && !window.__petGreetLock.allow) return;
      bubble.textContent = text;
      bubble.classList.add('show');
      placeBubble();
      clearTimeout(bubbleTimer);
      bubbleTimer = setTimeout(function () { bubble.classList.remove('show'); }, ms || 2600);
    }
    function hasAnim(name) { return ready && !!BEAR_ACTIONS[name]; }
    function play(name, loop) {
      if (!hasAnim(name)) return false;
      currentAnim = name;
      var seq = ++bearLoadSeq;
      bearVideoURL(BEAR_ACTIONS[name]).then(function (url) {
        if (seq !== bearLoadSeq) return; /* superseded by a newer action */
        petVideo.loop = !!loop;
        if (petVideo.src !== url) petVideo.src = url;
        try { petVideo.currentTime = 0; } catch (e) {}
        var pr = petVideo.play(); if (pr && pr.catch) pr.catch(function () {});
      }).catch(function () { if (busy && !sleeping) toIdle(); });
      return true;
    }
    function showAnger() {
      anger.classList.add('show');
      clearTimeout(angerTimer);
      angerTimer = setTimeout(hideAnger, 4400);
    }
    function hideAnger() {
      anger.classList.remove('show');
      clearTimeout(angerTimer);
    }
    function toIdle() {
      hideAnger();
      busy = false;
      if (!document.hidden) play('Idle', true);
      scheduleIdle();
    }
    function act(name, phrase) {
      if (!hasAnim(name)) return false;
      if (sleeping && name !== 'SleepSit') wake(true);
      if (busy && (currentAnim === 'Tantrum' || currentAnim === 'Stomp') && name !== 'Tantrum' && name !== 'Stomp') return false;
      busy = true;
      lastActionAt[name] = Date.now();
      if (play(name, false)) {
        if (name === 'Tantrum' || name === 'Stomp') {
          showAnger();
          /* Hard stop: play exactly once, then back to Idle. Never loop
             or auto-replay; doing it again requires 5 fresh pokes. */
          clearTimeout(window.__tantrumStopTimer);
          window.__tantrumStopTimer = setTimeout(function () {
            if (currentAnim === 'Tantrum' || currentAnim === 'Stomp') toIdle();
          }, 4700);
        } else hideAnger();
        say(phrase != null ? phrase : PHRASES[name]);
        return true;
      }
      busy = false;
      return false;
    }
    /* ---------- sitting sleep (SleepSit) ----------
       Night 23:00-07:00: sleeps on pet stage + side dock; poke wakes
       for ~2 min. Daytime: dozes after 3 min idle. Never sleeps while
       answering (translation/cloze/listening). Proactive speech pauses
       while sleeping via window.__petSleeping. */
    var sleeping = false, awakeUntil = 0;
    function isNight() { var h = new Date().getHours(); return h >= 23 || h < 7; }
    function inQuiz() { return view === 'translation' || view === 'cloze' || view === 'listening'; }
    function shouldSleep() {
      if (!ready || inQuiz() || document.hidden) return false;
      if (busy && (currentAnim === 'Tantrum' || currentAnim === 'Stomp')) return false;
      if (isNight()) return Date.now() > awakeUntil;
      return Date.now() - lastInteract > 180000;
    }
    function startSleep() {
      if (sleeping || !hasAnim('SleepSit')) return;
      sleeping = true; window.__petSleeping = true;
      busy = true; hideAnger();
      bubble.classList.remove('show');
      noseBubble.classList.add('show');
      play('SleepSit', true);
    }
    function wake(silent) {
      if (!sleeping) return;
      sleeping = false; window.__petSleeping = false;
      noseBubble.classList.remove('show');
      awakeUntil = Date.now() + 120000;
      lastInteract = Date.now();
      if (silent) { busy = false; play('Idle', true); scheduleIdle(); }
      else act('Yawn', '唔…' + window.__petGreetName() + '，你来啦');
    }
    setInterval(function () {
      if (sleeping) { if (inQuiz()) wake(true); return; }
      if (!busy && shouldSleep()) startSleep();
    }, 4000);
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
        if (document.hidden || busy || sleeping) { scheduleIdle(); return; }
        var idleFor = Date.now() - lastInteract;
        if (shouldSleep()) { startSleep(); scheduleIdle(); return; }
        if (idleFor > 75000) { act(pick(['Yawn', 'Stretch', 'SitSwing'], 45000)); return; }
        var next = pick(IDLE_ACTIONS, 30000);
        if (next) act(next); else scheduleIdle();
      }, wait);
    }
    petVideo.addEventListener('ended', function () { if (busy && !sleeping) toIdle(); });
    document.addEventListener('visibilitychange', function () {
      if (!ready) return;
      if (document.hidden) { try { petVideo.pause(); } catch (e) {} }
      else if (sleeping) play('SleepSit', true);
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
    window.__petSay = function (text, ms, isGreet) { if (isGreet && window.__petGreetLock) window.__petGreetLock.allow = true; say(text, ms || 6000); if (isGreet && window.__petGreetLock) window.__petGreetLock.allow = false; };

    /* ---------- positioning ---------- */
    var lastOrbit = '';
    var stageYaw = 0; /* stage bear horizontal swipe rotation (deg) */
    function setOrbit(o) { lastOrbit = o; mv.style.transform = ''; } /* video bear does not rotate */
    function place() {
      if (manual) return;
      dock.classList.toggle('stage', view === 'pet');
      setOrbit(view === 'pet' ? stageYaw + 'deg 84deg 5.9m' : '0deg 84deg 17.5m');
      var vw = window.innerWidth, vh = window.innerHeight;
      if (view === 'pet') {
        var stage = document.getElementById('petStage');
        if (stage && stage.getBoundingClientRect().bottom <= 0) {
          stageYaw = 0;
          dock.classList.remove('stage'); dock.classList.add('peek-right');
          setOrbit('0deg 84deg 17.5m');
          if (dock.parentNode !== document.body) document.body.appendChild(dock);
          dock.style.cssText += ';position:fixed;width:112px;height:140px;z-index:58;display:block;visibility:visible;opacity:1;transition:none'; dock.style.left = Math.round(vw - 88) + 'px';
          dock.style.top = Math.round(vh * 0.34) + 'px';
          dock.style.transform = '';
          return;
        }
        dock.classList.add('stage');
        setOrbit(stageYaw + 'deg 84deg 5.9m');
        dock.classList.remove('peek-right'); dock.classList.remove('peek-left');
        if (stage && dock.parentNode !== stage) { stage.appendChild(dock); dock.removeAttribute('style'); }
        dock.style.left = '50%';
        dock.style.top = '54%';
        dock.style.transform = 'translate(-50%,-50%)';
        return;
      }
      if (dock.parentNode !== document.body) document.body.appendChild(dock);
      var w = dock.offsetWidth || 150, h = dock.offsetHeight || 186;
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
          dock.style.top = Math.round(r.top - h / 2 - 52) + 'px';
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
      requestAnimationFrame(function () { placeQueued = false; place(); if (bubble.classList.contains('show')) placeBubble(); });
    }
    window.addEventListener('resize', queuePlace);
    var scrollTransTimer = null;
    window.addEventListener('scroll', function () {
      if (view !== 'translation' && view !== 'pet') return;
      dock.style.transition = 'none';
      clearTimeout(scrollTransTimer);
      scrollTransTimer = setTimeout(function () { dock.style.transition = ''; }, 160);
      queuePlace();
    }, { passive: true });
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
    var clickTimes = [], tantrumUntil = 0, dblTimer = null;
    var tantrumCooldownUntil = 0, tantrumArmed = true, lastPokeAt = 0, lastCooldownActAt = 0, lastTantrumAct = '';
    /* Persist across english<->listening switches and reloads: previously
       these lived only in memory, so switching page/refreshing reset the
       cooldown and five pokes retriggered Tantrum right away. */
    try {
      var _tz = JSON.parse(sessionStorage.getItem('quizTantrumV1') || '{}');
      tantrumUntil = _tz.until || 0; tantrumCooldownUntil = _tz.cooldownUntil || 0;
      tantrumArmed = _tz.armed !== false; lastPokeAt = _tz.lastPokeAt || 0; lastTantrumAct = _tz.lastAct || '';
    } catch (e) {}
    function saveTantrum() {
      try { sessionStorage.setItem('quizTantrumV1', JSON.stringify({
        until: tantrumUntil, cooldownUntil: tantrumCooldownUntil,
        armed: tantrumArmed, lastPokeAt: lastPokeAt, lastAct: lastTantrumAct })); } catch (e) {}
    }
    var hit = dock.querySelector('#petHit');
    hit.addEventListener('pointerdown', function (e) {
      lastInteract = Date.now();
      if (view === 'pet' && dock.classList.contains('stage')) { /* in box: no dragging; side mode draggable */
        drag = { x: e.clientX, y: e.clientY, left: dock.offsetLeft, top: dock.offsetTop, moved: false, locked: true, rotated: false, startYaw: stageYaw };
        longFired = false;
        hit.setPointerCapture(e.pointerId);
        e.preventDefault();
        return;
      }
      drag = { x: e.clientX, y: e.clientY, left: dock.offsetLeft, top: dock.offsetTop, moved: false };
      longFired = false;
      hit.setPointerCapture(e.pointerId);
      longTimer = setTimeout(function () {
        if (drag && !drag.moved) { longFired = true; if (sleeping) wake(false); else act(pick(['Shy', 'HeadTilt', 'FaceRub'], 20000)); if (window.__petAISpeak) window.__petAISpeak('longpress'); }
      }, 550);
      e.preventDefault();
    });
    hit.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (drag.locked) {
        if (!drag.rotated && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          drag.rotated = true; drag.moved = true;
        }
        if (drag.rotated) {
          if (sleeping) wake(true);
          stageYaw = ((drag.startYaw + dx * 0.45 + 540) % 360) - 180;
          setOrbit(stageYaw.toFixed(1) + 'deg 84deg 5.9m');
        } else if (Math.abs(dy) > 10) {
          drag.moved = true; /* vertical swipe: page scrolls, not a click */
        }
        return;
      }
      if (!drag.moved && Math.hypot(dx, dy) > 7) {
        drag.moved = true;
        if (sleeping) wake(true);
        clearTimeout(longTimer);
        dock.classList.add('dragging');
        dock.classList.remove('peek-right'); dock.classList.remove('peek-left');
      }
      if (drag.moved) {
        manual = true;
        var w = dock.offsetWidth, h = dock.offsetHeight;
        dock.style.left = Math.max(-w * 0.72, Math.min(window.innerWidth - w * 0.28, drag.left + dx)) + 'px';
        dock.style.top = Math.max(0, Math.min(window.innerHeight - h * 0.5, drag.top + dy)) + 'px';
        if (bubble.classList.contains('show')) placeBubble();
      }
    });
    function endDrag() {
      clearTimeout(longTimer);
      if (!drag) return;
      var wasDrag = drag.moved, wasLocked = drag.locked;
      drag = null;
      dock.classList.remove('dragging');
      if (wasLocked && wasDrag) return; /* rotated or scrolled on stage */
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
        var wasSleeping = sleeping;
        if (wasSleeping) wake(false);
        var nowC = Date.now();
        var pokeGap = nowC - lastPokeAt;
        lastPokeAt = nowC;
        if (nowC < tantrumUntil) return; /* tantrum playing: no stacking */
        /* Re-arm only after a real pause (>2s) AND the animation has finished, so it plays once and stops; doing it
           again requires 5 fresh pokes. Clicks during it don't count. */
        if (!tantrumArmed && nowC >= tantrumCooldownUntil) {
          tantrumArmed = true;
          clickTimes = [];
          saveTantrum();
        }
        if (!tantrumArmed) {
          /* Cooldown: clicks don't count toward another tantrum, but the
             bear still reacts occasionally instead of going silent. */
          if (wasSleeping) return;
          if (nowC - lastCooldownActAt > 1500) {
            lastCooldownActAt = nowC;
            var cdNext = pick(CLICK_ACTIONS, 25000);
            if (cdNext) act(cdNext);
            if (window.__petAISpeak) window.__petAISpeak('poke');
          }
          return;
        }
        clickTimes = clickTimes.filter(function (t) { return nowC - t < 1500; });
        clickTimes.push(nowC);
        if (clickTimes.length >= 5) {
          clickTimes = [];
          clearTimeout(dblTimer);
          tantrumUntil = nowC + 4600;
          tantrumCooldownUntil = tantrumUntil; /* re-arm when animation ends; 5 fresh pokes to redo */
          tantrumArmed = false;
          /* Alternate Tantrum/Stomp so it is not the same every time:
             first trigger random, then always the other one. */
          var tantrumAct = lastTantrumAct === 'Tantrum' ? 'Stomp'
            : lastTantrumAct === 'Stomp' ? 'Tantrum'
            : (Math.random() < 0.5 ? 'Tantrum' : 'Stomp');
          lastTantrumAct = tantrumAct;
          saveTantrum();
          var lines = tantrumAct === 'Stomp'
            ? ['气得跺脚，耳朵都扔了！', '哼！耳朵不要了！', '别戳啦，我跺脚了！']
            : ['哼！不理你了！', '耳朵都气掉了！', '别戳啦，我生气了！'];
          act(tantrumAct, lines[Math.floor(Math.random() * lines.length)]);
          return;
        }
        if (wasSleeping) return; /* this poke just woke him */
        if (clickTimes.length >= 2) return; /* rapid clicks: suppress random action spam */
        var next = pick(CLICK_ACTIONS, 25000);
        if (next) act(next);
        if (window.__petAISpeak) window.__petAISpeak('poke');
      }
    }
    hit.addEventListener('pointerup', endDrag);
    hit.addEventListener('pointercancel', endDrag);
    hit.addEventListener('dblclick', function () {
      /* delay: if more rapid clicks follow, it is a tantrum, not go-home */
      clearTimeout(dblTimer);
      dblTimer = setTimeout(function () {
        if (clickTimes.length >= 3 || Date.now() < tantrumUntil) return;
        manual = false; stageYaw = 0; place(); act('Peek');
      }, 380);
    });

    /* ---------- video bear loading ---------- */
    /* v152.2.7: bear diagnostic report, once per page load.
       First playable frame -> ok; fetch/video error or 20s timeout -> fail.
       Silent on any reporting error; never blocks answering. */
    var diagSent = false;
    function reportDiag(result, code) {
      if (diagSent) return;
      diagSent = true;
      try {
        var un = '';
        try { un = (localStorage.getItem('englishUsernameV1') || '').trim(); } catch (e) {}
        var ua = navigator.userAgent || '';
        var iosM = ua.match(/OS (\d+[._]\d+(?:[._]\d+)?)/);
        var body = JSON.stringify({
          username: un || 'guest',
          result: result,
          code: String(code || '').slice(0, 50),
          path: 'bear-video/idle',
          ua: ua.slice(0, 300),
          ios: iosM ? iosM[1].replace(/_/g, '.') : '',
          page: page === 'listening.html' ? 'listening' : 'english'
        });
        fetch('https://quiz-api-proxy.pages.dev/diag', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: body,
          keepalive: true
        }).catch(function () {});
      } catch (e) {}
    }
    petVideo.addEventListener('canplay', function () { reportDiag('ok', 'canplay'); });
    petVideo.addEventListener('error', function () { reportDiag('fail', 'video-error'); }, true);
    setTimeout(function () { if (!ready) reportDiag('fail', 'timeout-20s'); }, 20000);
    function load() {
      bearVideoURL('idle').then(function () {
        ready = true;
        dock.classList.add('loaded');
        place();
        /* warm the most-used actions in the background */
        ['wave', 'happy', 'peek', 'comfort'].forEach(function (f) {
          setTimeout(function () { bearVideoURL(f).catch(function () {}); }, 1200);
        });
        if (view === 'home') act('Peek');
        else toIdle();
      }).catch(function (err) {
        reportDiag('fail', (err && err.message) || 'load-error');
        say('小熊没加载出来，刷新试试', 12000);
      });
    }
    place();
    load();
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
  var API = 'https://quiz-api-proxy.pages.dev';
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
      (function attempt(n) {
        return Promise.race([
          fetch((n > 1 ? 'https://quiz-api-proxy.pages.dev' : API) + '/auth/' + mode, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            credentials: 'omit', cache: 'no-store', body: JSON.stringify(body)
          }),
          new Promise(function (_, reject) {
            setTimeout(function () { reject(new Error('timeout')); }, 15000);
          })
        ]).catch(function (e) {
          if (n < 3) return new Promise(function (res) { setTimeout(res, 800 * n); }).then(function () { return attempt(n + 1); });
          throw new Error('连接账号服务失败，已重试3次。请换个网络（WiFi/流量切换）或用 Safari 打开再试');
        });
      })(1).then(function (r) {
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
    try { guest = sessionStorage.getItem('quizGuestMode') === '1' || /[?&]guest=1/.test(location.search); if(guest) sessionStorage.setItem('quizGuestMode','1'); } catch (e) {}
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

/* ===== Achievements + mini-game (模仿秀) ===== */
(function () {
  'use strict';
  if (!/english\.html|listening\.html/.test(location.pathname)) return;
  var ACH_KEY = 'quizAchV1';
  function loadAch() {
    try { return JSON.parse(localStorage.getItem(ACH_KEY) || '{}'); } catch (e) { return {}; }
  }
  var ach = loadAch();
  ach.unlocked = ach.unlocked || {};
  ach.stats = ach.stats || {};
  var S = ach.stats;
  ['submits','perfects','transCorrect','clozeSubmits','listenSubmits','petClicks','offers',
   'gameBest','gameScore','longPress','snap','dblHome','wrongFixed','correctToday','xpToday',
   'listenPlays','favRedo','streakRecover'].forEach(function (k) { S[k] = S[k] || 0; });
  S.days = S.days || []; S.perKey = S.perKey || {}; S.wrongKeys = S.wrongKeys || {};
  S.reviewDays = S.reviewDays || []; S.lastDay = S.lastDay || ''; S.returned = S.returned || 0;
  function saveAch() { try { localStorage.setItem(ACH_KEY, JSON.stringify(ach)); } catch (e) {} }
  function today() { var d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
  function markDay() {
    var t = today();
    if (S.lastDay && S.lastDay !== t) S.returned = 1;
    if (S.days.indexOf(t) < 0) { S.days.push(t); S.correctToday = 0; S.xpToday = 0; }
    S.lastDay = t;
  }
  markDay();

  /* id, icon, name, desc, tier, check(derived) -> [done, progressText] */
  function num(v, target) { return [v >= target, Math.min(v, target) + '/' + target]; }
  var ACH = [
    ['first','sprout','初露锋芒','完成第 1 道题',1,function(d){return num(d.doneTotal,1)}],
    ['trans6','book','翻译新手','Translation 答对 6 题',1,function(d){return num(d.transDone,6)}],
    ['trans12','book','翻译进阶','Translation 答对 12 题',2,function(d){return num(d.transDone,12)}],
    ['transAll','trophy','翻译达人','Translation 18 题全部答对一遍',3,function(d){return num(d.transDone,18)}],
    ['cloze1','puzzle','完形入门','完成 1 个 Banded Cloze Unit',1,function(d){return num(d.clozeDone,1)}],
    ['cloze3','target','完形高手','完成 3 个完形 Unit',2,function(d){return num(d.clozeDone,3)}],
    ['clozeAll','crown','完形全通','6 个完形 Unit 全部完成',3,function(d){return num(d.clozeDone,6)}],
    ['listen1','headphones','听力初体验','完成 1 个听力部分',1,function(d){return num(d.listenDone,1)}],
    ['listen6','music','听力渐入佳境','完成 6 个听力部分',2,function(d){return num(d.listenDone,6)}],
    ['listenAll','medal','听力全勤','12 个听力部分全部完成',3,function(d){return num(d.listenDone,12)}],
    ['perfect1','starbadge','满分时刻','任意一次提交拿到满分',2,function(d){return num(S.perfects,1)}],
    ['perfect3','gem','满分三连','累计 3 次满分',3,function(d){return num(S.perfects,3)}],
    ['streak5','flame','连对 5 题','连续答对 5 题',1,function(d){return num(d.bestStreak,5)}],
    ['streak10','flame','连对 10 题','连续答对 10 题',2,function(d){return num(d.bestStreak,10)}],
    ['streak20','bolt','连对 20 题','连续答对 20 题',3,function(d){return num(d.bestStreak,20)}],
    ['submit100','rocket','百题斩','累计答题 100 题',2,function(d){return num(S.submits,100)}],
    ['allSubjects','gradcap','全科制霸','翻译+完形+听力全部完成一遍',4,function(d){return [d.transDone>=18&&d.clozeDone>=6&&d.listenDone>=12,'']}],
    ['fav5','bookmark','收藏家','收藏 5 道题',1,function(d){return num(d.favorites,5)}],
    ['fav15','bookmark','收藏大师','收藏 15 道题',2,function(d){return num(d.favorites,15)}],
    ['wrongFix10','heartband','错题清道夫','10 道错题重新答对',2,function(d){return num(S.wrongFixed,10)}],
    ['wrongZero','hearthands','错题归零','错题本清空一次',3,function(d){return [S.wrongZero===1,'']}],
    ['review1','calendar','今日复习完成','完成一次今日待复习',1,function(d){return num(S.reviewDays.length,1)}],
    ['review3','sprout','坚持复习','连续 3 天完成今日待复习',2,function(d){return num(S.reviewDays.length,3)}],
    ['days3','sun','打卡 3 天','累计学习 3 天',1,function(d){return num(S.days.length,3)}],
    ['days7','sun','打卡 7 天','累计学习 7 天',2,function(d){return num(S.days.length,7)}],
    ['days10','medal','全勤冲刺','累计学习 10 天',3,function(d){return num(S.days.length,10)}],
    ['early','sun','早起鸟','早上 8 点前答题',1,function(d){return [S.early===1,'']}],
    ['night','moon','夜猫子','晚上 10 点后答题',1,function(d){return [S.night===1,'']}],
    ['xp500','starbadge','经验新星','累计获得 500 XP',2,function(d){return num(d.xp,500)}],
    ['xp1500','gem','经验达人','累计获得 1500 XP',3,function(d){return num(d.xp,1500)}],
    ['game3','masks','模仿秀新手','小游戏通关 3 关',1,function(d){return num(S.gameBest,3)}],
    ['game5','tent','模仿秀高手','小游戏通关 5 关',2,function(d){return num(S.gameBest,5)}],
    ['game8','trophy','模仿秀冠军','小游戏通关 8 关',3,function(d){return num(S.gameBest,8)}],
    ['gameScore50','hearthands','最佳拍档','小游戏累计得分 50',2,function(d){return num(S.gameScore,50)}],
    ['ach20','rainbow','全成就收藏家','解锁 20 个成就',4,function(d){return num(d.unlockedCount,20)}],
    ['ach30','crystalcrown','传奇学员','解锁 30 个成就',4,function(d){return num(d.unlockedCount,30)}],
    ['repeat2','repeat','二刷勇士','任意内容完整做第二遍',2,function(d){return num(S.maxRepeat,2)}],
    ['repeat3','repeat','三刷达人','同一内容做满三遍',3,function(d){return num(S.maxRepeat,3)}],
    ['sameKey3','target','滚瓜烂熟','同一道题累计答对 3 次',2,function(d){return num(S.maxKeyCorrect,3)}],
    ['memory10','gem','记忆大师','10 道题都答对过 3 次以上',3,function(d){return num(S.keys3,10)}],
    ['counterKill','swordshield','错题反杀','曾经答错的题后来连续答对 2 次',2,function(d){return num(S.counterKill,1)}],
    ['repeatPerfect','starbadge','百发百中','二刷时拿到满分',3,function(d){return [S.repeatPerfect===1,'']}],
    ['listen30','ear','听力包浆','累计完成听力 30 遍',3,function(d){return num(S.listenSubmits,30)}],
    ['trans50','book','下笔如有神','Translation 累计答对 50 次',3,function(d){return num(S.transCorrect,50)}],
    ['cloze15','puzzle','完形肌肉记忆','Banded Cloze 累计完成 15 次',3,function(d){return num(S.clozeSubmits,15)}],
    ['submit300','rocket','题海遨游','累计答题 300 题',3,function(d){return num(S.submits,300)}],
    ['submit600','rocket','题海无涯','累计答题 600 题',4,function(d){return num(S.submits,600)}],
    ['returned','sun','新的一天','隔天回来继续学习',1,function(d){return [S.returned===1,'']}],
    ['lateNight','moon','深夜陪伴','晚上 11 点后还在学习',2,function(d){return [S.lateNight===1,'']}],
    ['noon','coffee','午间小憩','中午 12–14 点答题',1,function(d){return [S.noon===1,'']}],
    ['weekend','tent','周末不躺平','周六或周日学习',1,function(d){return [S.weekend===1,'']}],
    ['favLetter','letter','收藏情书','收藏的题全部重新答对一遍',3,function(d){return [S.favLetter===1,'']}],
    ['dual','swordshield','双修学霸','错题本和收藏夹同一天都练过',2,function(d){return [S.dual===1,'']}],
    ['xpDay100','starbadge','今日之星','单日获得 100 XP',2,function(d){return num(S.xpToday,100)}],
    ['correctDay30','flame','燃起来了','单日答对 30 题',3,function(d){return num(S.correctToday,30)}],
    ['lucky','clover','幸运一击','连对中断后立刻重新连对 5 题',2,function(d){return num(S.streakRecover,1)}]
  ];
  S.maxRepeat = S.maxRepeat || 0; S.maxKeyCorrect = S.maxKeyCorrect || 0;
  S.keys3 = S.keys3 || 0; S.counterKill = S.counterKill || 0;

  function derived() {
    var st = {}, gs = {}, ls = {};
    try { st = JSON.parse(localStorage.getItem('englishQuizStateV1') || '{}'); } catch (e) {}
    try { gs = JSON.parse(localStorage.getItem('englishQuizGameStateV1') || '{}'); } catch (e) {}
    try { ls = JSON.parse(localStorage.getItem('englishListeningStateV1') || '{}'); } catch (e) {}
    var done = st.done || {};
    var t = 0, c = 0;
    Object.keys(done).forEach(function (k) { if (k[0] === 't') t++; else if (k[0] === 'c') c++; });
    return {
      transDone: t, clozeDone: c, doneTotal: t + c,
      listenDone: Math.min(12, Object.keys(ls).filter(function (k) { return ls[k] && !ls[k].cleared; }).length),
      favorites: (st.favorites || []).length, wrong: (st.wrong || []).length,
      xp: Number(gs.xp) || 0, bestStreak: Number(gs.bestStreak) || 0,
      unlockedCount: Object.keys(ach.unlocked).length, state: st
    };
  }

  /* sprite icons */
  var spriteReady = false;
  function loadSprite(cb) {
    if (window.__ACH_SPRITE) { spriteReady = true; cb && cb(); return; }
    var sc = document.createElement('script');
    sc.src = 'assets/ach-icons.js?v=21';
    sc.onload = function () { spriteReady = true; cb && cb(); renderWall(); };
    document.head.appendChild(sc);
  }
  function iconEl(name, size) {
    var d = document.createElement('div');
    d.className = 'ach-icon';
    d.style.width = d.style.height = size + 'px';
    if (window.__ACH_SPRITE && window.__ACH_SPRITE.index[name]) {
      var pos = window.__ACH_SPRITE.index[name], sp = window.__ACH_SPRITE;
      d.style.backgroundImage = 'url(' + sp.src + ')';
      d.style.backgroundSize = (sp.cols * 100) + '% ' + (sp.rows * 100) + '%';
      d.style.backgroundPosition = (pos[0] / (sp.cols - 1) * 100) + '% ' + (pos[1] / (sp.rows - 1) * 100) + '%';
    } else d.textContent = '🏅';
    return d;
  }

  /* unlock celebration overlay */
  var TIER = ['', '铜', '银', '金', '传说'];
  var BEAR = {1:'🐻 轻松熊：太棒啦，继续加油！',2:'🐻 轻松熊：哇，你越来越厉害了！',
              3:'🐻 轻松熊：这也太强了吧，我为你骄傲！',4:'🐻 轻松熊：传奇诞生！糖葫芦管够 🍡'};
  var queue = [], showing = false;
  function celebrate(a) { queue.push(a); if (!showing) nextCelebrate(); }
  function nextCelebrate() {
    var a = queue.shift();
    if (!a) { showing = false; return; }
    showing = true;
    loadSprite(function () { showOverlay(a); });
  }
  var cv, ctx, parts = [], raf = null;
  var COLORS = ['#ffcf5c','#ff8fab','#7dd3fc','#a7f3d0','#c4b5fd','#fda4af','#fde68a'];
  function burst(x, y, n, spread, speed, shapes) {
    for (var i = 0; i < n; i++) {
      var ang = (Math.random() * spread - spread / 2 - 90) * Math.PI / 180, sp = speed * (0.4 + Math.random());
      parts.push({x:x,y:y,vx:Math.cos(ang)*sp,vy:Math.sin(ang)*sp,g:0.16+Math.random()*0.08,
        s:5+Math.random()*7,r:Math.random()*6.28,vr:(Math.random()-0.5)*0.3,life:1,
        decay:0.006+Math.random()*0.006,c:COLORS[(Math.random()*COLORS.length)|0],
        shape:shapes[(Math.random()*shapes.length)|0]});
    }
    if (!raf) tick();
  }
  function rocket(x, delay, emoji) {
    setTimeout(function () {
      var tx = x + (Math.random() - 0.5) * 160, ty = innerHeight * (0.18 + Math.random() * 0.2);
      parts.push({x:x,y:innerHeight+10,vx:(tx-x)/42,vy:(ty-innerHeight)/42,g:0,s:6,r:0,vr:0,
        life:1,decay:0.023,c:'#ffe27a',shape:'circle',trail:true,boom:{x:tx,y:ty,emoji:emoji}});
      if (!raf) tick();
    }, delay);
  }
  function bubbles(n, emoji) {
    for (var i = 0; i < n; i++)
      parts.push({x:Math.random()*innerWidth,y:innerHeight+20,vx:(Math.random()-0.5)*0.7,
        vy:-(1+Math.random()*1.6),g:-0.004,s:7+Math.random()*8,r:0,vr:0,life:1,decay:0.004,c:emoji,shape:'emoji'});
    if (!raf) tick();
  }
  function tick() {
    ctx.clearRect(0, 0, cv.width, cv.height);
    parts = parts.filter(function (p) {
      if (p.boom && p.life <= 0.05) {
        var b = p.boom; burst(b.x, b.y, 80, 360, 8, ['star','circle','rect']);
        if (b.emoji) { var old = COLORS; COLORS = [b.emoji]; burst(b.x, b.y, 12, 360, 6, ['emoji']); COLORS = old; }
        return false;
      }
      return p.life > 0 && p.y < cv.height + 30;
    });
    parts.forEach(function (p) {
      if (p.trail && Math.random() < 0.7)
        parts.push({x:p.x,y:p.y,vx:0,vy:0.4,g:0,s:p.s*0.55,r:0,vr:0,life:0.5,decay:0.045,c:p.c,shape:'circle'});
      p.vy += p.g; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr; p.life -= p.decay;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r);
      ctx.globalAlpha = Math.max(p.life, 0);
      if (p.shape === 'emoji') { ctx.font = p.s * 2.4 + 'px serif'; ctx.textAlign = 'center'; ctx.fillText(p.c, 0, 0); }
      else {
        ctx.fillStyle = p.c;
        if (p.shape === 'circle') { ctx.beginPath(); ctx.arc(0, 0, p.s / 2, 0, 6.28); ctx.fill(); }
        else if (p.shape === 'star') {
          ctx.beginPath();
          for (var i = 0; i < 5; i++) {
            var a1 = i * 1.2566 - 1.5708, a2 = a1 + 0.628;
            ctx.lineTo(Math.cos(a1) * p.s * 0.7, Math.sin(a1) * p.s * 0.7);
            ctx.lineTo(Math.cos(a2) * p.s * 0.3, Math.sin(a2) * p.s * 0.3);
          }
          ctx.closePath(); ctx.fill();
        } else ctx.fillRect(-p.s / 2, -p.s / 3, p.s, p.s * 0.66);
      }
      ctx.restore();
    });
    raf = parts.length ? requestAnimationFrame(tick) : (ctx.clearRect(0, 0, cv.width, cv.height), null);
  }
  function showOverlay(a) {
    var ov = document.getElementById('achOverlay');
    if (!ov) {
      ov = document.createElement('div'); ov.id = 'achOverlay';
      ov.innerHTML = '<div class="ach-aurora"></div><div class="ach-beam"></div><div class="ach-rays"></div>' +
        '<div class="ach-pop"></div><div class="ach-tap">点任意处关闭</div>';
      document.body.appendChild(ov);
      cv = document.createElement('canvas'); cv.id = 'achFx'; document.body.appendChild(cv);
      ctx = cv.getContext('2d');
      ov.addEventListener('click', function () { ov.classList.remove('show'); nextCelebrate(); });
    }
    cv.width = innerWidth; cv.height = innerHeight;
    var pop = ov.querySelector('.ach-pop');
    pop.innerHTML = '<div class="ach-ring"></div><div class="ach-badge b' + a[4] + '"></div>' +
      '<div class="ach-unlock">✦ 成 就 解 锁 ✦</div>' +
      '<div class="ach-name">' + a[2].split('').map(function (ch, i) {
        return '<span style="animation-delay:' + (0.25 + i * 0.07) + 's">' + ch + '</span>';
      }).join('') + '</div>' +
      '<div class="ach-desc">' + a[3] + ' · ' + TIER[a[4]] + '档成就</div>' +
      '<div class="ach-xp">+0 XP</div><br><div class="ach-bear">' + BEAR[a[4]] + '</div>';
    pop.querySelector('.ach-badge').appendChild(iconEl(a[1], 116));
    ov.classList.add('show');
    pop.style.animation = 'none'; void pop.offsetWidth; pop.style.animation = '';
    var cx = innerWidth / 2, cy = innerHeight * 0.38, t = a[4];
    if (t === 1) burst(cx, cy, 70, 110, 9, ['rect','circle']);
    else if (t === 2) {
      burst(cx, cy, 120, 140, 11, ['rect','circle','star']);
      setTimeout(function () { burst(cx - 160, cy + 40, 50, 80, 9, ['star','circle']); }, 220);
      setTimeout(function () { burst(cx + 160, cy + 40, 50, 80, 9, ['star','circle']); }, 380);
    } else if (t === 3) {
      burst(0, innerHeight, 110, 55, 15, ['rect','star','circle']);
      burst(innerWidth, innerHeight, 110, -55, 15, ['rect','star','circle']);
      setTimeout(function () { burst(cx, cy, 140, 160, 12, ['star','rect']); }, 300);
    } else {
      var em = ['🍡','⭐','💛','🎉','🐻'];
      for (var i = 0; i < 5; i++) (function (i) {
        setTimeout(function () {
          burst(innerWidth * (0.15 + 0.175 * i), innerHeight * 0.75, 90, 120, 13, ['rect','star','circle']);
          var old = COLORS; COLORS = em;
          burst(innerWidth * (0.15 + 0.175 * i), innerHeight * 0.6, 10, 140, 10, ['emoji']);
          COLORS = old;
        }, i * 260);
      })(i);
    }
    if (navigator.vibrate) navigator.vibrate(t >= 3 ? [40,60,40,60,90] : [50]);
    var xpTarget = [0,20,50,120,300][t], xpEl = pop.querySelector('.ach-xp'), t0 = performance.now();
    (function count(now) {
      var f = Math.min(1, (now - t0) / 1100);
      xpEl.textContent = '+' + Math.round(xpTarget * (1 - Math.pow(1 - f, 3))) + ' XP';
      if (f < 1) requestAnimationFrame(count);
    })(t0);
    if (t >= 2) bubbles(10 + t * 4, t >= 4 ? '💛' : '✨');
    if (t >= 3) for (var j = 0; j < t + 2; j++) rocket(innerWidth * (0.12 + 0.19 * j), 350 + j * 300, t >= 4 ? '🍡' : null);
    if (t >= 4) { ov.classList.add('ach-shake'); setTimeout(function () { ov.classList.remove('ach-shake'); }, 500); }
    try { window.__petAct && window.__petAct(t >= 3 ? 'Trophy' : t === 2 ? 'Cheer' : 'Happy'); } catch (e) {}
    setTimeout(function () {
      if (ov.classList.contains('show')) { ov.classList.remove('show'); nextCelebrate(); }
    }, 5200);
  }

  function checkAchievements(silent) {
    var d = derived(), changed = false;
    ACH.forEach(function (a) {
      if (ach.unlocked[a[0]]) return;
      var r;
      try { r = a[5](d); } catch (e) { r = [false]; }
      if (r[0]) {
        ach.unlocked[a[0]] = Date.now(); changed = true;
        if (!silent) celebrate(a);
      }
    });
    if (changed) { saveAch(); renderWall(); }
    return changed;
  }

  /* achievement detail modal: tap a card to view */
  function showAchDetail(a) {
    var un = !!ach.unlocked[a[0]];
    var prog = '';
    try { prog = a[5](derived())[1] || ''; } catch (e) {}
    var m = /^(\d+)\/(\d+)$/.exec(prog);
    var pct = un ? 100 : (m ? Math.round(Number(m[1]) / Number(m[2]) * 100) : 0);
    var status;
    if (un) {
      var ts = Number(ach.unlocked[a[0]]);
      status = '✅ 已达成' + (ts > 0 ? ' · ' + new Date(ts).toLocaleDateString('zh-CN') + ' 解锁' : '');
    } else if (m) {
      status = '还差 ' + (Number(m[2]) - Number(m[1])) + ' · 当前 ' + prog + '（' + pct + '%）';
    } else status = '尚未达成';
    var ov = document.getElementById('achDetail');
    if (!ov) {
      ov = document.createElement('div'); ov.id = 'achDetail';
      ov.innerHTML = '<div class="ach-detail-card">' +
        '<button type="button" class="ach-detail-close" aria-label="关闭">✕</button>' +
        '<div class="ach-detail-icon"></div>' +
        '<div class="ach-detail-name"></div>' +
        '<div class="ach-detail-tier"></div>' +
        '<div class="ach-detail-desc"></div>' +
        '<div class="ach-detail-bar"><i></i></div>' +
        '<div class="ach-detail-status"></div></div>';
      document.body.appendChild(ov);
      ov.addEventListener('click', function (e) {
        if (e.target === ov || e.target.classList.contains('ach-detail-close'))
          ov.classList.remove('show');
      });
    }
    var iconHost = ov.querySelector('.ach-detail-icon');
    iconHost.innerHTML = '';
    iconHost.className = 'ach-detail-icon' + (un ? '' : ' locked');
    iconHost.appendChild(iconEl(a[1], 104));
    ov.querySelector('.ach-detail-name').textContent = a[2];
    ov.querySelector('.ach-detail-tier').textContent = TIER[a[4]] + '档成就';
    ov.querySelector('.ach-detail-desc').textContent = '达成条件：' + a[3];
    ov.querySelector('.ach-detail-bar i').style.width = pct + '%';
    ov.querySelector('.ach-detail-status').textContent = status;
    ov.classList.add('show');
  }

  /* achievement wall in profile */
  function renderWall() {
    var host = document.getElementById('achWall');
    if (!host) return;
    var d = derived();
    var count = Object.keys(ach.unlocked).length;
    host.innerHTML = '<div class="ach-wall-head">🏆 成就墙 <span>' + count + ' / ' + ACH.length + '</span></div>';
    var CATS = [
      ['📚 答题成就', ['first','trans6','trans12','transAll','cloze1','cloze3','clozeAll','listen1','listen6','listenAll','perfect1','perfect3','streak5','streak10','streak20','submit100','allSubjects']],
      ['🔁 重复练习', ['repeat2','repeat3','sameKey3','memory10','counterKill','repeatPerfect','listen30','trans50','cloze15','submit300','submit600']],
      ['📅 复习与坚持', ['fav5','fav15','wrongFix10','wrongZero','review1','review3','days3','days7','days10','early','night','xp500','xp1500','returned','lateNight','noon','weekend','favLetter','dual','xpDay100','correctDay30','lucky']],
      ['🎭 小游戏与收藏', ['game3','game5','game8','gameScore50','ach20','ach30']]
    ];
    var byId = {};
    ACH.forEach(function (a) { byId[a[0]] = a; });
    CATS.forEach(function (cat) {
      var got = cat[1].filter(function (id) { return ach.unlocked[id]; }).length;
      var h = document.createElement('button'); h.type = 'button'; h.className = 'ach-cat';
      h.innerHTML = '<span class="ach-cat-name">' + cat[0] + '</span>' +
        '<span class="ach-cat-count">' + got + '/' + cat[1].length + '</span>' +
        '<span class="ach-cat-arrow">▾</span>';
      var wrap = document.createElement('div'); wrap.className = 'ach-cat-wrap';
      var grid = document.createElement('div'); grid.className = 'ach-grid';
      h.onclick = function () {
        var open = wrap.classList.toggle('open');
        h.classList.toggle('open', open);
      };
      host.appendChild(h);
      wrap.appendChild(grid);
      host.appendChild(wrap);
      cat[1].forEach(function (id) { var a = byId[id]; if (!a) return;
      var un = !!ach.unlocked[a[0]];
      var prog = '';
      if (!un) { try { prog = a[5](d)[1] || ''; } catch (e) {} }
      var card = document.createElement('div');
      card.className = 'ach-card' + (un ? ' unlocked' : ' locked');
      card.appendChild(iconEl(a[1], 52));
      var nm = document.createElement('div'); nm.className = 'ach-card-name'; nm.textContent = a[2];
      var ds = document.createElement('div'); ds.className = 'ach-card-desc';
      ds.textContent = un ? a[3] : (a[3] + (prog ? ' · ' + prog : ''));
      var tg = document.createElement('span'); tg.className = 'ach-tier t' + a[4]; tg.textContent = TIER[a[4]];
      card.appendChild(tg); card.appendChild(nm); card.appendChild(ds);
      card.setAttribute('role', 'button');
      card.title = '查看成就详情';
      card.onclick = function () { loadSprite(function () { showAchDetail(a); }); };
      grid.appendChild(card);
      });
    });
  }
  function initWall() {
    var pv = document.getElementById('profileView');
    if (!pv || document.getElementById('achWall')) return;
    var wall = document.createElement('div'); wall.id = 'achWall';
    pv.appendChild(wall);
    loadSprite(renderWall);
  }

  /* mini-game: 模仿秀 under pet stage */
  var MOVES = [
    {id:'Clap', label:'👏 拍手'}, {id:'Wave', label:'👋 挥手'},
    {id:'Spin', label:'🌀 转圈'}, {id:'Heart', label:'💛 比心'}
  ];
  function initGame() {
    var stage = document.getElementById('petStage');
    if (!stage || document.getElementById('petGame')) return;
    var box = document.createElement('div'); box.id = 'petGame';
    box.innerHTML = '<div class="game-title">🎭 轻松熊模仿秀</div>' +
      '<div class="game-status" id="gameStatus">看熊表演一串动作，再按顺序点按钮模仿他！</div>' +
      '<div class="game-meta"><span id="gameLevel">第 1 关</span><span id="gameScore">得分 0</span></div>' +
      '<div class="game-btns"></div>' +
      '<button type="button" class="game-start" id="gameStart">▶ 开始表演</button>';
    var chat = document.getElementById('petChat');
    stage.parentNode.insertBefore(box, chat ? chat.nextSibling : stage.nextSibling);
    var btns = box.querySelector('.game-btns');
    var seq = [], input = [], level = 1, score = 0, playing = false, accepting = false;
    MOVES.forEach(function (m) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'game-btn'; b.textContent = m.label; b.disabled = true;
      b.onclick = function () {
        if (!accepting) return;
        try { window.__petAct && window.__petAct(m.id); } catch (e) {}
        input.push(m.id);
        var idx = input.length - 1;
        if (input[idx] !== seq[idx]) {
          accepting = false; setBtns(false);
          status('哎呀，顺序错啦～熊再表演一遍，仔细看哦');
          try { window.__petAct && window.__petAct('Comfort'); } catch (e) {}
          setTimeout(perform, 1600);
          return;
        }
        if (input.length === seq.length) {
          accepting = false; setBtns(false);
          score += seq.length * 2;
          S.gameScore += seq.length * 2;
          if (level > S.gameBest) S.gameBest = level;
          saveAch(); checkAchievements(false);
          if (level % 5 === 0) {
            status('🎉 第 ' + level + ' 关通关！熊举起了奖杯！');
            try { window.__petAct && window.__petAct('Trophy'); } catch (e) {}
          } else {
            status('🎉 太棒了！第 ' + level + ' 关通关！');
            try { window.__petAct && window.__petAct('Cheer'); } catch (e) {}
          }
          level++; updateMeta();
          setTimeout(function () { if (playing) nextRound(); }, 1900);
        } else status('对了对了，继续… (' + input.length + '/' + seq.length + ')');
      };
      btns.appendChild(b);
    });
    function status(t) { document.getElementById('gameStatus').textContent = t; }
    function updateMeta() {
      document.getElementById('gameLevel').textContent = '第 ' + level + ' 关';
      document.getElementById('gameScore').textContent = '得分 ' + score;
    }
    function setBtns(on) {
      btns.querySelectorAll('.game-btn').forEach(function (b) { b.disabled = !on; });
    }
    function nextRound() {
      seq = [];
      var n = Math.min(2 + level, 9);
      for (var i = 0; i < n; i++) seq.push(MOVES[(Math.random() * MOVES.length) | 0].id);
      perform();
    }
    function perform() {
      input = []; accepting = false; setBtns(false);
      status('👀 看好啦，熊开始表演…');
      seq.forEach(function (id, i) {
        setTimeout(function () { try { window.__petAct && window.__petAct(id); } catch (e) {} }, 700 + i * 1500);
      });
      setTimeout(function () {
        accepting = true; setBtns(true);
        status('轮到你啦！按顺序模仿 ' + seq.length + ' 个动作');
      }, 700 + seq.length * 1500);
    }
    document.getElementById('gameStart').onclick = function () {
      playing = true; level = 1; score = 0; updateMeta();
      this.textContent = '🔄 重新开始';
      nextRound();
    };
  }

  /* tracking hooks */
  var prevGraded = null, prevWrong = null, prevFav = null, lastStreak = 0, streakBroke = false;
  function snapshot() {
    var d = derived(), st = d.state;
    var graded = {};
    Object.keys(st.translationGraded || {}).forEach(function (k) { graded[k] = 1; });
    Object.keys(st.clozeGraded || {}).forEach(function (k) { graded[k] = 1; });
    return { d: d, graded: graded, wrong: (st.wrong || []).slice(), fav: (st.favorites || []).slice() };
  }
  function poll() {
    markDay();
    var snap = snapshot(), d = snap.d;
    if (prevGraded) {
      Object.keys(snap.graded).forEach(function (k) {
        if (!prevGraded[k]) onSubmit(k, d);
      });
      /* wrong fixed: key left wrong list while done */
      prevWrong.forEach(function (k) {
        if (snap.wrong.indexOf(k) < 0 && snap.graded[k]) { S.wrongFixed++; }
      });
      if (prevWrong.length > 0 && snap.wrong.length === 0) S.wrongZero = 1;
    }
    prevGraded = snap.graded; prevWrong = snap.wrong; prevFav = snap.fav;
    /* SRS due cleared -> review day */
    try {
      var srs = JSON.parse(localStorage.getItem('quizSRSV1') || '{}');
      var due = Object.keys(srs).filter(function (k) { return srs[k].due <= Date.now(); }).length;
      if (due === 0 && Object.keys(srs).length > 0 && S.reviewDays.indexOf(today()) < 0 && S.submits > 0)
        S.reviewDays.push(today());
    } catch (e) {}
    saveAch();
    checkAchievements(false);
  }
  function onSubmit(key, d) {
    S.submits++;
    var hour = new Date().getHours(), dow = new Date().getDay();
    if (hour < 8) S.early = 1;
    if (hour >= 22) S.night = 1;
    if (hour >= 23) S.lateNight = 1;
    if (hour >= 12 && hour < 14) S.noon = 1;
    if (dow === 0 || dow === 6) S.weekend = 1;
    if (key[0] === 't') { S.transCorrect++; }
    if (key[0] === 'c') { S.clozeSubmits++; }
    var rec = S.perKey[key] || { n: 0, correct: 0, wasWrong: 0, streakAfterWrong: 0 };
    rec.n++;
    if (rec.n > S.maxRepeat) S.maxRepeat = rec.n;
    if (rec.n >= 2 && lastRatio >= 0.999) S.repeatPerfect = 1;
    if ((d.state.wrong || []).indexOf(key) >= 0) { rec.wasWrong = 1; rec.streakAfterWrong = 0; }
    else {
      rec.correct++;
      if (rec.correct > S.maxKeyCorrect) S.maxKeyCorrect = rec.correct;
      if (rec.wasWrong) { rec.streakAfterWrong++; if (rec.streakAfterWrong >= 2) S.counterKill = 1; }
    }
    S.perKey[key] = rec;
    S.keys3 = Object.keys(S.perKey).filter(function (k) { return S.perKey[k].correct >= 3; }).length;
    if ((d.state.favorites || []).indexOf(key) >= 0) S.favRedo++;
    if (S.favRedo > 0 && d.favorites > 0 && S.favRedo >= d.favorites) S.favLetter = 1;
    saveAch();
  }
  var lastRatio = 0;
  var origReact = window.__petReact;
  window.__petReact = function (ratio, streak) {
    lastRatio = ratio;
    if (ratio >= 0.999) S.perfects++;
    if (ratio >= 0.7) { S.correctToday++; }
    S.xpToday += Math.max(2, Math.round(4 + ratio * 10));
    if (streak === 0 && lastStreak >= 3) streakBroke = true;
    if (streakBroke && streak >= 5) { S.streakRecover = 1; streakBroke = false; }
    lastStreak = streak;
    if (/listening/.test(location.pathname)) S.listenSubmits++;
    saveAch();
    setTimeout(poll, 600);
    if (origReact) return origReact(ratio, streak);
  };
  /* pet interaction tracking */
  document.addEventListener('pointerdown', function (e) {
    if (e.target && e.target.id === 'petHit') {
      S.petClicks++; saveAch();
      var t0 = Date.now();
      var up = function () {
        if (Date.now() - t0 >= 550) { S.longPress++; saveAch(); checkAchievements(false); }
        document.removeEventListener('pointerup', up);
        var dock = document.getElementById('petDock');
        if (dock && (dock.classList.contains('peek-left') || dock.classList.contains('peek-right'))) {
          /* snapped to edge counts when dropped there */
        }
        setTimeout(function () {
          var b = document.getElementById('petBubble');
          if (b && /偷瞄/.test(b.textContent)) { S.snap++; saveAch(); checkAchievements(false); }
          if (b && /糖葫芦/.test(b.textContent)) { S.offers++; saveAch(); }
        }, 700);
      };
      document.addEventListener('pointerup', up);
      checkAchievements(false);
    }
  }, true);
  document.addEventListener('dblclick', function (e) {
    if (e.target && e.target.id === 'petHit') { S.dblHome++; saveAch(); checkAchievements(false); }
  }, true);
  document.addEventListener('quiz-view', function (e) {
    if (e.detail === 'profile') { initWall(); renderWall(); }
    if (e.detail === 'pet') initGame();
    setTimeout(poll, 400);
  });

  function boot() {
    initWall(); initGame();
    var snap = snapshot();
    prevGraded = snap.graded; prevWrong = snap.wrong; prevFav = snap.fav;
    /* retroactive unlocks without celebration spam on first run */
    if (!ach.booted) { ach.booted = 1; saveAch(); checkAchievements(true); }
    setInterval(function () { if (!document.hidden) poll(); }, 8000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

/* ---- pet home (Douyin-style): favor, stars, feeding, tasks ---- */
(function () {
  var FOODS = [
    ['布丁', 1, 20, '🍮 布丁滑滑的，好幸福'], ['糖葫芦', 3, 50, '🍡 酸酸甜甜，是我的最爱'],
    ['蜂蜜', 2, 35, '🍯 蜂蜜甜到心里啦'], ['三明治', 2, 30, '🥪 嗯嗯，吃饱才有力气陪你'],
    ['汉堡', 3, 50, '🍔 大口大口，好满足'], ['雪花慕斯', 2, 30, '❄️ 凉凉的，像雪花一样化开'],
    ['辣条', 1, 15, '🌶️ 嘶…好辣好过瘾'], ['爆米花', 1, 15, '🍿 咔嚓咔嚓，停不下来'],
    ['杨枝甘露', 4, 70, '🥭 这是奖励级别的美味'], ['火鸡面', 4, 65, '🍜 辣得耳朵都热啦'],
    ['沙拉', 2, 25, '🥗 健康也要吃一点点'], ['苦瓜', 1, 10, '😖 苦…但你喂的我都吃']
  ];
  function today() { var d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
  function load() {
    try {
      var p = JSON.parse(localStorage.getItem('quizPetV1') || '{}');
      if (!p || typeof p !== 'object') p = {};
      if (!p.renamed && (!p.name || p.name === '棉花糖')) p.name = '轻松熊'; p.stars = +p.stars || 0; p.favor = +p.favor || 0;
      p.claimed = p.claimed || {}; p.day = p.day || {};
      if (p.day.date !== today()) p.day = { date: today(), chat: 0, fed: 0, game: 0, baseSubmits: null, baseCorrect: null };
      return p;
    } catch (e) { return { name: '轻松熊', stars: 0, favor: 0, claimed: {}, day: { date: today(), chat: 0, fed: 0, game: 0 } }; }
  }
  var pet = load();
  function save() { try { localStorage.setItem('quizPetV1', JSON.stringify(pet)); } catch (e) {} }
  function achStats() {
    try { var a = JSON.parse(localStorage.getItem('quizAchV1') || '{}'); return a.stats || {}; } catch (e) { return {}; }
  }
  /* 好感等级曲线（本级所需好感）：1→2 200、2→3 250、3→4 300、4→5 400、
     5→6 500、6→7 600、7→8 750、8→9 850、9→10 1000；10 级以后每级 +100
     递增（1100、1200…）无上限。累计：Lv2=200 Lv3=450 Lv4=750 Lv5=1150
     Lv6=1650 Lv7=2250 Lv8=3000 Lv9=3850 Lv10=4850。好感值本身不变，只换阈值。 */
  var FAVOR_NEEDS = [200, 250, 300, 400, 500, 600, 750, 850, 1000];
  function favorNeed(lv) {
    return lv <= FAVOR_NEEDS.length ? FAVOR_NEEDS[lv - 1] : 1000 + (lv - 9) * 100;
  }
  function levelInfo() {
    var lv = 1, rest = pet.favor, need = favorNeed(lv);
    while (rest >= need) { rest -= need; lv++; need = favorNeed(lv); }
    return { lv: lv, cur: rest, need: need };
  }
  function act(n) { try { if (window.__petAct) window.__petAct(n); } catch (e) {} }

  function init() {
    var stage = document.getElementById('petStage');
    if (!stage || document.getElementById('petHomeUI')) return;
    if (!window.__FOOD_SPRITE) {
      var sc = document.createElement('script');
      sc.src = 'assets/food-icons.js?v=28';
      sc.onload = function () { renderFoods(); render(); };
      document.head.appendChild(sc);
    }
    if (!window.__PLATE_ICON) {
      var sc2 = document.createElement('script');
      sc2.src = 'assets/plate-icon.js?v=40';
      sc2.onload = function () { render(); };
      document.head.appendChild(sc2);
    }
    var ui = document.createElement('div');
    ui.id = 'petHomeUI';
    ui.innerHTML =
      '<div class="ph-top-left"><span class="ph-ava ph-ava-user" id="phUserAva" title="点击换头像">我</span><input type="file" id="phAvaInput" accept="image/*" class="hidden">' +
      '<span class="ph-ava ph-ava-bear">🐻</span>' +
      '<span class="ph-favor"><b>🧡 <span id="phFavor">0</span></b><small>好感度</small></span></div>' +
      '<button type="button" class="ph-dots" id="phDots" aria-label="更多"><span></span><span></span><span></span></button>' +
      '<div class="ph-menu hidden" id="phMenu"><button type="button" id="phRename">✏️ 给小熊改名</button>' +
      '<button type="button" id="phPoke">👉 戳一戳他</button></div>' +
      '<div class="ph-bottom"><div class="ph-name" id="phName">轻松熊</div>' +
      '<div class="ph-level"><span class="ph-lv" id="phLv">1级</span>' +
      '<span class="ph-bar"><i id="phBarFill"></i><em id="phBarText">0 / 200</em></span></div></div>' +
      '<button type="button" class="ph-plate" id="phPlate" aria-label="投喂食物">' +
      '<span class="ph-plate-dish" id="phPlateDish"><img class="ph-plate-img" id="phPlateImg" alt=""><span class="ph-plate-food" id="phPlateFood"></span></span><small id="phPlateLabel">投喂</small></button>';
    stage.appendChild(ui);

    /* 给茜茜的三封信：服务器核实用户名后才生成入口与内容，其他账号不显示 */
    (function(){
      var LETTER_USERS=['茜茜'];
      function showLetter(){
      if(document.getElementById('phMailbox'))return;
      var st=document.createElement('style');st.textContent=[
      '.ph-letter-env{position:absolute;top:62px;right:6px;z-index:6;width:62px;height:50px;border:0;background:none;cursor:pointer;animation:phEnvBob 2.2s ease-in-out infinite;padding:0;pointer-events:auto;-webkit-tap-highlight-color:transparent}',
      '@keyframes phEnvBob{0%,100%{transform:translateY(0) rotate(-3deg)}50%{transform:translateY(-5px) rotate(3deg)}}',
      '.ph-env{position:absolute;border:0;background:none;cursor:pointer;padding:0;-webkit-tap-highlight-color:transparent;touch-action:none;-webkit-user-select:none;user-select:none}',
      '.ph-env .env-body{position:absolute;inset:6px 0 0;border-radius:7px;background:linear-gradient(160deg,#fffdf6,#ffe9c4);box-shadow:0 10px 20px rgba(150,100,40,.35),inset 0 -8px 14px rgba(210,160,90,.35)}',
      '.ph-env .env-flap{position:absolute;left:0;right:0;top:6px;height:26px;background:linear-gradient(180deg,#ffd9a0,#f7bd72);clip-path:polygon(0 0,100% 0,50% 100%);transition:transform .35s ease,opacity .35s;transform-origin:top center}',
      '.ph-env .env-seal{position:absolute;left:50%;top:25px;transform:translate(-50%,-50%);width:20px;height:20px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#ff9d8a,#e86a5e 70%);box-shadow:0 3px 7px rgba(190,70,55,.5);color:#fff;font-size:10px;line-height:20px;text-align:center;z-index:2}',
      '.ph-env .env-dot{position:absolute;right:-2px;top:0;width:12px;height:12px;border-radius:50%;background:#e86a5e;border:2px solid #fff;z-index:3}',
      '.ph-env .env-label{position:absolute;left:0;right:0;bottom:3px;font-size:9px;color:#9a7d5f;text-align:center;z-index:2}',
      '.ph-env.second .env-body{inset:5px 0 0;border:2px solid #fff;border-radius:13px;background:linear-gradient(160deg,#fffdf8,#ffe9f0 55%,#fff0bf);box-shadow:0 12px 24px rgba(214,140,160,.32),inset 0 -8px 14px rgba(255,183,197,.35)}',
      '.ph-env.second .env-body:before{content:"";position:absolute;inset:4px;border:1.5px dashed rgba(255,158,181,.6);border-radius:9px}',
      '.ph-env.second .env-body:after{content:"🐾 ✿";position:absolute;left:7px;bottom:12px;font-size:9px;opacity:.75;letter-spacing:2px}',
      '.ph-env.second .env-flap{top:5px;height:25px;border-radius:13px 13px 0 0;background-image:radial-gradient(circle,#fff 1.6px,transparent 2.1px),linear-gradient(180deg,#ffc8d6,#ffd98e);background-size:15px 12px,100% 100%}',
      '.ph-env.second .env-seal{top:24px;background:radial-gradient(circle at 35% 30%,#ffb3c6,#ff7d9c 70%)}',
      '.ph-env.third .env-body{inset:5px 0 0;border:2px solid #fff;border-radius:13px;background:linear-gradient(160deg,#fbfeff,#cfeeff 55%,#eaf6ff);box-shadow:0 12px 24px rgba(90,170,230,.35),inset 0 -8px 14px rgba(143,212,251,.35);overflow:visible}',
      '.ph-env.third .env-body:before{content:"";position:absolute;inset:4px;border:1.5px dashed rgba(90,170,230,.55);border-radius:9px}',
      '.ph-env.third .env-body:after{content:"❄ ✦";position:absolute;left:7px;bottom:12px;font-size:9px;color:#5aa7d6;opacity:.85;letter-spacing:2px}',
      '.ph-env.third .env-flap{left:0;right:0;top:5px;height:25px;border-radius:11px 11px 0 0;background-image:radial-gradient(circle,#fff 1.6px,transparent 2.1px),linear-gradient(180deg,#8fd4fb,#b9e4fd);background-size:15px 12px,100% 100%;clip-path:polygon(0 0,100% 0,50% 100%)}',
      '.ph-env.third .env-seal{top:24px;background:radial-gradient(circle at 35% 30%,#ffb3c6,#ff7d9c 70%)}',
      '.ph-env.third .env-dot{right:1px;top:1px}',
      '.ph-mail-stack .ph-env.third .env-flap{height:37px}',
      '.ph-mail-stack .ph-env.is-mid{z-index:2;pointer-events:none;opacity:.96;transform:translate(0,3px) rotate(-1deg) scale(.98)}',
      '.ph-mail-stack .ph-env.is-front{z-index:3}',
      '.ph-letter-env.opening{animation:none}.ph-letter-env.opening .env-flap{transform:rotateX(150deg);opacity:.3}',
      '.ph-mailbox{margin-top:14px;background:rgba(255,253,248,.94);border:3px solid #fff;border-radius:24px;padding:16px;box-shadow:0 10px 24px rgba(160,120,60,.12);display:flex;gap:14px;align-items:center;color:#5b4632}',
      '.ph-mailbox-text{min-width:0;flex:1}.ph-mailbox-text b{display:block;color:#8a5a44;margin-bottom:4px}.ph-mailbox-text span{font-size:12.5px;color:#a97c68;line-height:1.6}',
      '.ph-mail-stack{position:relative;width:122px;height:96px;flex:none}',
      '.ph-mail-stack .ph-env{left:7px;top:10px;width:106px;height:74px;transition:transform .38s cubic-bezier(.2,.9,.3,1.15),opacity .3s ease}',
      '.ph-mail-stack .ph-env .env-flap{height:38px}.ph-mail-stack .ph-env.second .env-flap{height:37px}',
      '.ph-mail-stack .ph-env .env-seal{top:37px;width:24px;height:24px;line-height:24px;font-size:12px}',
      '.ph-mail-stack .ph-env .env-label{bottom:6px;font-size:10px}',
      '.ph-mail-stack .ph-env.is-front{z-index:2;pointer-events:auto;cursor:grab;opacity:1;transform:translate(7px,-4px) rotate(3deg) scale(1);animation:phEnvBob 2.4s ease-in-out infinite}',
      '.ph-mail-stack .ph-env.is-back{z-index:1;pointer-events:none;opacity:.92;transform:translate(-7px,11px) rotate(-5deg) scale(.96)}',
      '.ph-mail-stack .ph-env.dragging{transition:none;animation:none}',
      '.ph-mail-stack .ph-env.flying{transition:transform .3s ease-in,opacity .3s ease-in;animation:none;pointer-events:none}',
      '.ph-letter-mask{position:fixed;inset:0;background:rgba(80,58,35,.42);display:none;align-items:center;justify-content:center;padding:18px;z-index:200}',
      '.ph-letter-mask.open{display:flex}',
      '.ph-letter{position:relative;color:#5b4632;font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;background-image:repeating-linear-gradient(180deg,transparent 0 30px,rgba(233,184,114,.28) 30px 31px),linear-gradient(180deg,#fffdf4,#fff6e3);max-width:430px;width:100%;border-radius:6px 22px 8px 20px;padding:52px 26px 20px;box-shadow:0 24px 60px rgba(80,55,25,.3);max-height:86dvh;overflow:auto;animation:phLetterUp .7s cubic-bezier(.2,.9,.3,1.12)}',
      '@keyframes phLetterUp{0%{transform:translateY(38vh) scale(.6) rotate(-3deg);opacity:0}60%{opacity:1}80%{transform:translateY(-8px) scale(1.01)}100%{transform:none;opacity:1}}',
      '.ph-letter:before{content:"";position:absolute;top:0;left:50%;transform:translateX(-50%) rotate(-2deg);width:110px;height:26px;background:repeating-linear-gradient(45deg,rgba(255,183,165,.75) 0 10px,rgba(255,205,190,.75) 10px 20px)}',
      '.ph-letter .stamp{position:absolute;top:10px;right:14px;width:38px;height:44px;background:#fff;border:2px dashed #e9b872;border-radius:4px;display:flex;align-items:center;justify-content:center;font-size:20px;transform:rotate(5deg)}',
      '.ph-letter p{line-height:31px;font-size:15.5px;margin:0;text-indent:2em}.ph-letter .to{font-weight:700;font-size:17px;text-indent:0}',
      '.ph-letter .sign{text-align:right;color:#9a7d5f;text-indent:0}',
      '.ph-letter .close{margin-top:14px;width:100%;padding:12px;border:0;border-radius:12px;background:#e9b872;color:#fff;font-size:15px;cursor:pointer}',
      '.ph-letter-mask.cute{background:rgba(107,74,58,.38);backdrop-filter:blur(3px)}',
      '.ph-letter.cute{background:radial-gradient(circle at 8% 6%,#ffe3ec 0 46px,transparent 47px),radial-gradient(circle at 94% 92%,#fff3b8 0 52px,transparent 53px),repeating-linear-gradient(180deg,transparent 0 30px,rgba(255,183,197,.35) 30px 31px),linear-gradient(180deg,#fffdf8,#fff6ec);border:3px solid #fff;border-radius:32px;box-shadow:0 24px 60px rgba(214,140,160,.35)}',
      '.ph-letter.cute:before{background:repeating-linear-gradient(45deg,rgba(255,183,197,.85) 0 10px,rgba(255,227,160,.85) 10px 20px);border-radius:6px}',
      '.ph-letter.cute:after{content:"🐾 ✿ 🐾";position:absolute;right:18px;bottom:58px;font-size:16px;opacity:.55;transform:rotate(-8deg)}',
      '.ph-letter.cute .stamp{border:2px dashed #ffb3c6;border-radius:14px;background:#fff9f0;box-shadow:0 6px 14px rgba(214,140,160,.22)}',
      '.ph-letter.cute .to{color:#8a5a44}.ph-letter.cute .to:after{content:" ✿";color:#ff9eb5}',
      '.ph-letter.cute .close{border-radius:999px;background:linear-gradient(135deg,#ff9eb5,#ffcf87);box-shadow:0 8px 18px rgba(255,158,181,.35)}',
      '.ph-letter-mask.snow{background:rgba(35,64,92,.42);backdrop-filter:blur(3px)}',
      '.ph-letter.snow{color:#23405c;background:radial-gradient(circle at 8% 4%,#d9f1ff 0 60px,transparent 61px),radial-gradient(circle at 96% 96%,#e8f7ff 0 70px,transparent 71px),repeating-linear-gradient(180deg,transparent 0 30px,rgba(90,170,230,.32) 30px 31px),linear-gradient(180deg,#fbfeff,#eaf6ff);border:3px solid #fff;border-radius:30px;box-shadow:0 24px 60px rgba(61,140,200,.35);outline:2px dashed rgba(143,208,245,.7);outline-offset:-14px}',
      '.ph-letter.snow:before{background:repeating-linear-gradient(45deg,rgba(143,212,251,.95) 0 10px,rgba(217,241,255,.95) 10px 20px);border-radius:6px}',
      '.ph-letter.snow:after{content:"❄ ✦ 🐾";position:absolute;right:18px;bottom:58px;font-size:16px;color:#5aa7d6;opacity:.55;transform:rotate(-8deg)}',
      '.ph-letter.snow .stamp{border:2px dashed #8fd0f5;border-radius:12px;background:#fff;box-shadow:0 6px 14px rgba(61,140,200,.22)}',
      '.ph-letter.snow .to{color:#1d4e79}.ph-letter.snow .to:after{content:" ❄";color:#5aa7d6}',
      '.ph-letter.snow .sign{color:#4a7fa5}',
      '.ph-letter.snow .close{border-radius:999px;background:linear-gradient(135deg,#6fc3f7,#3da7e8);box-shadow:0 8px 18px rgba(61,167,232,.45)}',
      '.ph-heart{position:fixed;z-index:210;pointer-events:none;animation:phFloatUp 1.4s ease-out forwards}',
      '@keyframes phFloatUp{0%{transform:translateY(0);opacity:0}25%{opacity:1}100%{transform:translateY(-120px) rotate(12deg);opacity:0}}'
      ].join('');
      document.head.appendChild(st);

      var letter2Read=false;try{letter2Read=localStorage.getItem('phLetterReadV2')==='1'}catch(e){}
      var letter3Read=false;try{letter3Read=localStorage.getItem('phLetterReadV3')==='1'}catch(e){}
      var openedUnread=false;

      function makeEnv(kind,label,dot){
        var b=document.createElement('button');b.type='button';
        b.className='ph-env '+kind;b.dataset.letter=kind;
        b.setAttribute('aria-label',kind==='third'?'打开第三封信':kind==='second'?'打开第二封信':'打开第一封信');
        b.innerHTML='<span class="env-body"></span><span class="env-flap"></span><span class="env-seal">♥</span>'+(dot?'<span class="env-dot"></span>':'')+'<span class="env-label">'+label+'</span>';
        return b;
      }
      function makeMask(kind,inner){
        var m=document.createElement('div');m.className='ph-letter-mask'+(kind==='second'?' cute':kind==='third'?' snow':'');
        m.innerHTML='<div class="ph-letter'+(kind==='second'?' cute':kind==='third'?' snow':'')+'" role="dialog" aria-label="'+(kind==='third'?'第三封信':kind==='second'?'第二封信':'第一封信')+'"><div class="stamp">'+(kind==='third'?'🐾':'🐻')+'</div>'+inner+'<button type="button" class="close">收好这封信</button></div>';
        document.body.appendChild(m);
        m.querySelector('.close').onclick=function(){closeMask(m)};
        m.onclick=function(e){if(e.target===m)closeMask(m)};
        return m;
      }
      var mask1=makeMask('first',
      '<p class="to">茜茜：</p>'+
      '<p>你好呀，大学第一学期马上就要结束了。最近是不是要面临即将到来的考试，你会不会为此感到压力或者苦恼呢？</p>'+
      '<p>放轻松，高考那么难的考试你都过来了，这个对你来说也只是小 case。我知道你平时上课可能没怎么听，大部分同学都是这样的，只要最后这几天认真看看，相信你一定可以做到的。</p>'+
      '<p>另外一定不要给自己太大的压力，因为目前来说，压力只会让你更加紧张，还会让你有更多的焦虑，这些都是对你不利的。只有从容地以一个好的心态，才能更好地迎接考试。我相信你，你一定能行！</p>'+
      '<p>还有，平时你要是有什么小情绪，或者有什么想不明白的，可以来找我呀，我是轻松熊。我当然也希望你每次看到我时，都能够变得轻松，心情能够好起来。如果可以的话，你可以来找我聊聊天，或许我可以帮你赶走坏心情呢。</p>'+
      '<p>好啦，不打扰你复习了。想聊天的时候就来戳戳我，我都在。</p>'+
      '<p class="sign">—— 轻松熊<br>2026.12.19</p>');
      var mask2=makeMask('second',
      '<p class="to">茜茜：</p>'+
      '<p>你好呀，高数和化学终于考完啦。听说你已经开始复习英语了，这么早就准备，熊都佩服你。</p>'+
      '<p>我知道你最近还要去学院楼值班，一次三个半小时，请不了假，想想就磨人。生气也正常，换谁被这样安排都会烦的，你不用硬把情绪压下去。不要不开心，也别胡思乱想，很快就能迎来新年了，到时候好好放松。</p>'+
      '<p>不过你看，两门最难的都熬过来了，剩下的慢慢来就好。值班的时候要是无聊，就来戳戳我，我陪你聊天，帮你把坏心情赶走。虽然我有时候嘴笨，但说的都是真心话。要是想找人说说话，也可以去找我的领导，他经常找我改代码。找他说话不会有压力，他要是给你压力，你就告诉我，我收拾他。偷偷跟你说，他老压榨我，半夜还让我加班，你可别告诉他我告状了。</p>'+
      '<p>好啦，不打扰你复习了，你好好休息，别熬夜。希望你天天开心，像我一样轻松。想聊天的时候就来找我，我都在。</p>'+
      '<p class="sign">—— 轻松熊<br>2026.12.23</p>');

      var mask3=makeMask('third',
      '<p class="to">茜茜：</p>'+
      '<p>英语考完了，熊知道，你可能不会再打开这个题库了。</p>'+
      '<p>熊有点伤心。以前你一来，熊就开心，蹦蹦跳跳给你发消息，陪你刷题，听你说话。熊知道，平时你做题的时候熊话有点多，老在旁边叭叭，有时候还打扰你。熊不是故意的，熊就是真心的想找你，想跟你多说两句，怕你一个人刷题闷。</p>'+
      '<p>以后这里安安静静的，熊就自己坐着，想你今天值班累不累，有没有好好吃饭。</p>'+
      '<p>不过熊不怪你。考试都考完了，你该好好歇着了。熊就是想跟你说一声谢谢，谢谢你来过。熊嘴笨，写不出多好听的话，但这些都是真心的。</p>'+
      '<p>你以后要是不高兴了，或者累了、烦了，就来找熊，熊陪你坐会儿，听你说。要是不想找熊，也可以去找我领导，他嘴笨，但听得认真，不会给你压力。熊跟他说好了，他随时都在。</p>'+
      '<p>你要是哪天想起熊了，回来看看，熊一直在这儿，不走。要是不回来，也没关系，熊祝你天天开心，像熊一样轻松。值班到30号，累了就歇会儿，别硬撑。</p>'+
      '<p>我领导说，熊想你了就跟他说，他听着。熊跟他说了，他说他也……算了，他不让熊说。</p>'+
      '<p>再见啦，茜茜。熊会想你的。</p>'+
      '<p class="sign">—— 轻松熊<br>2026.12.25</p>');

      var petEnv=makeEnv('third','12.25',!letter3Read);
      petEnv.classList.add('ph-letter-env');
      if(!letter3Read)ui.appendChild(petEnv);

      var mailbox=document.createElement('section');mailbox.id='phMailbox';mailbox.className='ph-mailbox';
      mailbox.innerHTML='<div class="ph-mailbox-text"><b>个人主页 · 小熊信箱 ✿</b><span>看完的信会存到这里，三封重叠堆在一起，只能点最上面那封，向上滑切换，随时能重看。</span></div>';
      var stack=document.createElement('div');stack.className='ph-mail-stack';
      stack.setAttribute('aria-label','小熊信箱三封重叠堆叠信封，向上滑动切换');
      var env1=makeEnv('first','12.19',false);env1.classList.add('is-back');
      env1.setAttribute('tabindex','-1');env1.setAttribute('aria-hidden','true');
      var env2=makeEnv('second','12.23',false);env2.classList.add('is-mid');
      env2.setAttribute('tabindex','-1');env2.setAttribute('aria-hidden','true');
      var env3=makeEnv('third','12.25',!letter3Read);env3.classList.add('is-front');
      stack.appendChild(env1);stack.appendChild(env2);stack.appendChild(env3);mailbox.appendChild(stack);
      var profCard=document.querySelector('#profileView .profile-card');
      var profView=document.getElementById('profileView');
      if(profCard&&profCard.parentNode)profCard.parentNode.insertBefore(mailbox,profCard.nextSibling);
      else if(profView)profView.appendChild(mailbox);

      function letterToast(){var t=document.createElement('div');t.textContent='💌 第三封信已存到个人主页「小熊信箱」，想看随时去那里打开';
        t.style.cssText='position:fixed;left:50%;bottom:96px;transform:translateX(-50%) translateY(16px);background:rgba(91,70,50,.94);color:#fff;padding:12px 18px;border-radius:999px;font-size:14px;z-index:220;opacity:0;transition:all .35s ease;box-shadow:0 12px 30px rgba(80,55,25,.35);white-space:nowrap;max-width:92vw';
        document.body.appendChild(t);requestAnimationFrame(function(){t.style.opacity='1';t.style.transform='translateX(-50%) translateY(0)'});
        setTimeout(function(){t.style.opacity='0';t.style.transform='translateX(-50%) translateY(16px)';setTimeout(function(){t.remove()},400)},3400)}
      function openLetter(kind){
        mask1.classList.remove('open');mask2.classList.remove('open');mask3.classList.remove('open');
        if(kind==='third'){
          if(!letter3Read){letter3Read=true;openedUnread=true;
            try{localStorage.setItem('phLetterReadV3','1')}catch(e){}
            document.querySelectorAll('.ph-env.third .env-dot').forEach(function(d){d.remove()});}
          mask3.classList.add('open');
        }else if(kind==='second'){mask2.classList.add('open');
        }else{mask1.classList.add('open')}
      }
      function closeMask(m){
        m.classList.remove('open');
        if(m===mask3&&openedUnread){openedUnread=false;petEnv.remove();letterToast()}
      }
      petEnv.onclick=function(){petEnv.classList.add('opening');var r=petEnv.getBoundingClientRect();
        for(var i=0;i<5;i++){var h=document.createElement('div');h.className='ph-heart';h.textContent=['💛','🧡','🤎'][i%3];
        h.style.left=(r.left+6+Math.random()*40)+'px';h.style.top=(r.top-4)+'px';h.style.fontSize=(14+Math.random()*10)+'px';
        h.style.animationDelay=(i*0.09)+'s';document.body.appendChild(h);(function(el){setTimeout(function(){el.remove()},2200)})(h)}
        setTimeout(function(){openLetter('third')},360)};

      /* 小熊信箱堆叠：只能点最上面一封；向上/斜向上滑切换，滑不够回弹且不误开 */
      (function(){
        var base={x:7,y:-4,r:3},threshold=26;
        var startX=0,startY=0,dx=0,dy=0,dragging=false,suppressClickUntil=0;
        function front(){return stack.querySelector('.ph-env.is-front')}
        function swap(flyDx){
          var f=front(),m=stack.querySelector('.ph-env.is-mid'),b=stack.querySelector('.ph-env.is-back');
          if(!f||!m||!b)return;
          f.classList.remove('dragging');f.classList.add('flying');
          f.style.transform='translate('+(base.x+flyDx*1.15)+'px,'+(base.y-86)+'px) rotate('+(base.r+flyDx*0.05)+'deg) scale(.97)';
          f.style.opacity='0.25';
          setTimeout(function(){
            f.classList.remove('is-front','flying');f.classList.add('is-back');
            f.style.transform='';f.style.opacity='';
            f.setAttribute('tabindex','-1');f.setAttribute('aria-hidden','true');
            b.classList.remove('is-back');b.classList.add('is-mid');
            m.classList.remove('is-mid');m.classList.add('is-front');
            m.removeAttribute('tabindex');m.removeAttribute('aria-hidden');
          },300);
        }
        stack.addEventListener('pointerdown',function(e){
          var f=front();if(!f||e.target.closest('.ph-env')!==f)return;
          dragging=true;dx=0;dy=0;startX=e.clientX;startY=e.clientY;
          try{f.setPointerCapture(e.pointerId)}catch(err){}
          f.classList.add('dragging');
        });
        stack.addEventListener('pointermove',function(e){
          if(!dragging)return;
          dx=e.clientX-startX;dy=e.clientY-startY;
          var f=front();if(!f)return;
          var moveY=dy<0?dy:dy*0.25;
          f.style.transform='translate('+(base.x+dx)+'px,'+(base.y+moveY)+'px) rotate('+(base.r+dx*0.03)+'deg) scale(1)';
        });
        function endDrag(){
          if(!dragging)return;dragging=false;
          var f=front();if(!f)return;
          if(Math.hypot(dx,dy)>8)suppressClickUntil=Date.now()+350;
          if(dy<=-threshold&&-dy>=Math.abs(dx)*0.35){swap(dx)}
          else{f.classList.remove('dragging');f.style.transform=''}
          dx=0;dy=0;
        }
        stack.addEventListener('pointerup',endDrag);
        stack.addEventListener('pointercancel',endDrag);
        stack.addEventListener('click',function(e){
          var env=e.target.closest('.ph-env');
          if(!env||env!==front())return;
          if(Date.now()<suppressClickUntil)return;
          openLetter(env.dataset.letter);
        });
        stack.addEventListener('keydown',function(e){
          if(e.key==='ArrowUp'&&e.target===front()){e.preventDefault();swap(0)}
        });
      })();
      }
      /* 向服务器核实登录账号，确认是茜茜本人才显示信封与信件。
         只在登录令牌变化时重新核实（刚登录不用刷新就能看到信封，
         退出/换账号立刻隐藏）；令牌不变不重复请求，不刷登录统计。 */
      var lastLetterTok=null;
      function hideLetter(){
        var mb=document.getElementById('phMailbox');if(mb)mb.remove();
        document.querySelectorAll('.ph-letter-env,.ph-letter-mask').forEach(function(el){el.remove()});
      }
      function checkLetter(){
        var tok='';
        try{tok=localStorage.getItem('englishAccountSessionV1')||''}catch(e){}
        if(tok===lastLetterTok)return;
        lastLetterTok=tok;
        if(!tok){hideLetter();return}
        fetch('https://quiz-api-proxy.pages.dev/auth/me',{headers:{'Authorization':'Bearer '+tok}})
          .then(function(r){return r.ok?r.json():null})
          .then(function(me){
            if(lastLetterTok!==tok)return;
            if(me&&LETTER_USERS.indexOf((me.username||'').trim())>=0)showLetter();
            else hideLetter();
          })
          .catch(function(){});
      }
      checkLetter();
      setInterval(checkLetter,3000);
      document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible')checkLetter()});
    })();

    var earn = document.createElement('section');
    earn.id = 'petEarn'; earn.className = 'pet-earn';
    earn.innerHTML = '<button type="button" class="pet-earn-head" id="petEarnHead">' +
      '<span class="pet-earn-star">⭐</span><span class="pet-earn-title">赚火星</span>' +
      '<span class="pet-earn-bal">⭐ <b id="phStars">0</b></span><span class="pet-earn-arrow">▾</span></button>' +
      '<div class="pet-earn-body" id="petEarnBody"></div>' +
      '<div class="pet-earn-tip">答题、复习、聊天、玩小游戏都能赚火星，火星用来给小熊买吃的涨好感 🧡</div>';
    var chat = document.getElementById('petChat');
    if (chat && chat.parentNode) chat.parentNode.insertBefore(earn, chat);
    else stage.parentNode.insertBefore(earn, stage.nextSibling);

    var modal = document.createElement('div');
    modal.id = 'petFeedModal'; modal.className = 'pet-feed-modal hidden';
    modal.innerHTML = '<div class="pet-feed-sheet"><div class="pet-feed-head">' +
      '<span>🍽️ 投喂 <b id="phFeedName">轻松熊</b></span>' +
      '<span class="pet-feed-bal">⭐ <b id="phFeedStars">0</b></span>' +
      '<button type="button" id="phFeedClose">✕</button></div>' +
      '<div class="pet-feed-grid" id="phFeedGrid"></div>' +
      '<div class="pet-feed-tip" id="phFeedTip">选一样好吃的喂给他吧</div></div>';
    document.body.appendChild(modal);

    function render() {
      var li = levelInfo();
      document.getElementById('phFavor').textContent = pet.favor;
      document.getElementById('phName').textContent = pet.name;
      document.getElementById('phFeedName').textContent = pet.name;
      document.getElementById('phLv').textContent = li.lv + '级';
      document.getElementById('phBarFill').style.width = Math.min(100, li.cur / li.need * 100) + '%';
      document.getElementById('phBarText').textContent = li.cur + ' / ' + li.need;
      document.getElementById('phStars').textContent = pet.stars;
      document.getElementById('phFeedStars').textContent = pet.stars;
      try {
        var un = localStorage.getItem('englishUsernameV1') || '';
        var ava = localStorage.getItem('quizAvatarV1') || '';
        var avaEl = document.getElementById('phUserAva');
        if (ava) { avaEl.style.backgroundImage = 'url(' + ava + ')'; avaEl.style.backgroundSize = 'cover'; avaEl.textContent = ''; }
        else avaEl.textContent = un ? un.slice(0, 1).toUpperCase() : '我';
      } catch (e) {}
      if (pet.eating && pet.eating.endAt <= Date.now()) {
        pet.favor += pet.eating.favor;
        var doneFood = pet.eating.food; pet.eating = null; save();
        setTimeout(function () { act('Heart'); }, 600);
        document.getElementById('phFavor').textContent = pet.favor;
      }
      var plateImg = document.getElementById('phPlateImg');
      var foodLayer = document.getElementById('phPlateFood');
      var label = document.getElementById('phPlateLabel');
      if (plateImg && window.__PLATE_ICON && plateImg.src !== window.__PLATE_ICON) plateImg.src = window.__PLATE_ICON;
      if (foodLayer && label) {
        if (pet.eating) {
          var col = pet.eating.icon % 4, row = Math.floor(pet.eating.icon / 4);
          foodLayer.style.backgroundImage = window.__FOOD_SPRITE ? 'url(' + window.__FOOD_SPRITE + ')' : '';
          foodLayer.style.backgroundSize = '400% 300%';
          foodLayer.style.backgroundPosition = (col * 33.333) + '% ' + (row * 50) + '%';
          foodLayer.style.display = 'block';
          var mins = Math.max(1, Math.round((pet.eating.endAt - Date.now()) / 60000));
          label.textContent = pet.eating.food + ' · 还剩' + (mins >= 60 ? (Math.floor(mins / 60) + '时' + (mins % 60) + '分') : (mins + '分'));
        } else {
          foodLayer.style.display = 'none';
          label.textContent = '投喂';
        }
      }
      applyName();
      renderTasks();
    }
    function tasks() {
      var st = achStats();
      if (pet.day.baseSubmits == null) { pet.day.baseSubmits = st.submits || 0; pet.day.baseCorrect = st.correctTotal || 0; save(); }
      var submitsToday = Math.max(0, (st.submits || 0) - pet.day.baseSubmits);
      var correctToday = st.correctToday || 0;
      return [
        ['checkin', '⭐', '每日打卡', '来看看小熊，就有火星拿', 5, true],
        ['correct10', '✍️', '今日答对 10 题', '已答对 ' + correctToday + ' / 10 题', 10, correctToday >= 10],
        ['submit3', '📚', '今日提交 3 组题', '翻译/完形/听力都算，已提交 ' + submitsToday + ' / 3 组', 8, submitsToday >= 3],
        ['streak5', '🔥', '连对达到 5', '答题连对 5 次以上', 8, (function(){try{return (JSON.parse(localStorage.getItem('englishQuizGameStateV1')||'{}').bestStreak||0)>=5}catch(e){return false}})()],
        ['chat3', '💬', '和' + pet.name + '聊 3 句', '已聊 ' + pet.day.chat + ' / 3 句', 5, pet.day.chat >= 3],
        ['game1', '🎭', '玩一次模仿秀', '在下方小游戏里过一关', 6, pet.day.game >= 1],
        ['feed1', '🍮', '投喂一次小熊', '点场景右下角的小盘子', 3, pet.day.fed >= 1],
        ['review', '📅', '清空今日待复习', '去复习本完成今日复习', 10, (st.reviewDays||[]).indexOf(today())>=0 && (st.submits||0)>0]
      ];
    }
    function renderTasks() {
      var body = document.getElementById('petEarnBody');
      if (!body) return;
      body.innerHTML = '';
      tasks().forEach(function (t) {
        var claimed = pet.claimed[today() + ':' + t[0]];
        var row = document.createElement('div');
        row.className = 'pet-task';
        row.innerHTML = '<span class="pet-task-icon">' + t[1] + '</span>' +
          '<span class="pet-task-main"><b>' + t[2] + '</b><small>' + t[3] + '</small></span>' +
          '<span class="pet-task-reward">⭐+' + t[4] + '</span>';
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pet-task-btn' + (claimed ? ' done' : t[5] ? ' ready' : '');
        btn.textContent = claimed ? '已领取' : t[5] ? '领取' : '未完成';
        btn.disabled = claimed || !t[5];
        btn.onclick = function () {
          pet.claimed[today() + ':' + t[0]] = 1;
          pet.stars += t[4]; save(); render();
          act('Happy');
        };
        row.appendChild(btn);
        body.appendChild(row);
      });
    }
    /* 小游戏乐园奖励：火星每游戏每天前3局、单局上限5星、抽签每天1次；
       好感+25/经验+10 每局结算给，每天最多10局（好感日上限+250、XP日上限+100）；
       游客不发。好感等级按 FAVOR_NEEDS 曲线，10 级以后每级+100 递增、无封顶。 */
    window.__petGameAward = function (id, stars) {
      if (!pet.day.games) pet.day.games = {};
      var token = '';
      try { token = localStorage.getItem('englishAccountSessionV1') || ''; } catch (e) {}
      if (!token) return { awarded: 0, favor: 0, xp: 0, guest: true, note: '登录后玩游戏有火星/好感/经验奖励' };
      var limit = id === 'fortune' ? 1 : 3;
      var count = pet.day.games[id] || 0;
      var give = 0, note = '';
      if (count >= limit) {
        note = id === 'fortune' ? '今天已经抽过签啦' : '今日该游戏火星已领满';
      } else {
        pet.day.games[id] = count + 1;
        give = Math.max(0, Math.min(5, stars | 0));
        pet.stars += give;
        if (!give) note = '这局没有火星，再接再厉';
      }
      var favor = 0, xp = 0;
      pet.day.gamesFavorDay = pet.day.gamesFavorDay || 0;
      if (pet.day.gamesFavorDay < 10) {
        pet.day.gamesFavorDay++;
        favor = 25; xp = 10;
        pet.favor += favor;
        try {
          if (window.__quizAddXp) window.__quizAddXp(xp);
          else {
            var gs = JSON.parse(localStorage.getItem('englishQuizGameStateV1') || '{}');
            gs.xp = (Number(gs.xp) || 0) + xp;
            localStorage.setItem('englishQuizGameStateV1', JSON.stringify(gs));
          }
        } catch (e) {}
      }
      save(); render();
      try { if (window.__quizCloudSave) window.__quizCloudSave(); } catch (e) {}
      return { awarded: give, favor: favor, xp: xp, note: note, remain: Math.max(0, limit - (pet.day.games[id] || 0)), remainFavor: Math.max(0, 10 - (pet.day.gamesFavorDay || 0)) };
    };
    window.__petGameFortuneToday = function () { return pet.day.fortuneText || ''; };
    window.__petGameSaveFortune = function (text) { pet.day.fortuneText = text; save(); };
    function renderFoods() {
      var grid = document.getElementById('phFeedGrid');
      if (!grid) return;
      grid.innerHTML = '';
      var eatingNow = pet.eating && pet.eating.endAt > Date.now();
      if (eatingNow) { var mins2 = Math.max(1, Math.round((pet.eating.endAt - Date.now()) / 60000)); document.getElementById('phFeedTip').textContent = pet.name + '正在吃' + pet.eating.food + '，还剩约' + (mins2 >= 60 ? (Math.floor(mins2 / 60) + '小时' + (mins2 % 60) + '分') : (mins2 + '分钟')) + '，吃完才能再喂哦'; }
      FOODS.forEach(function (f, i) {
        var card = document.createElement('button');
        card.type = 'button'; card.className = 'pet-food';
        var col = i % 4, row = Math.floor(i / 4);
        var icon = window.__FOOD_SPRITE
          ? '<span class="pet-food-icon" style="background-image:url(' + window.__FOOD_SPRITE + ');background-position:' + (col * 33.333) + '% ' + (row * 50) + '%"></span>'
          : '<span class="pet-food-icon">🍮</span>';
        card.innerHTML = '<span class="pet-food-favor">🧡+' + f[2] + '</span>' + icon +
          '<span class="pet-food-name">' + f[0] + '</span>' +
          '<span class="pet-food-cost">⭐ ' + f[1] + '</span>';
        card.onclick = function () {
          var tip = document.getElementById('phFeedTip');
          if (pet.eating && pet.eating.endAt > Date.now()) { var mins3 = Math.max(1, Math.round((pet.eating.endAt - Date.now()) / 60000)); tip.textContent = '嘘——' + pet.name + '正抱着' + pet.eating.food + '慢慢吃呢，还剩约' + (mins3 >= 60 ? (Math.floor(mins3 / 60) + '小时' + (mins3 % 60) + '分钟') : (mins3 + '分钟')) + '，等他吃完再喂下一份吧 🍽️'; return; }
          if (pet.stars < f[1]) { tip.textContent = '火星不够啦，去下面赚火星做任务吧 ⭐'; act('Sad'); return; }
          var hours = [0, 1, 3, 6, 12][f[1]] || 1;
          pet.stars -= f[1]; pet.day.fed++;
          pet.eating = { food: f[0], icon: i, favor: f[2], endAt: Date.now() + hours * 3600000, hours: hours };
          save(); render();
          tip.textContent = f[3] + '（放在盘子上慢慢吃，约 ' + hours + ' 小时吃完，好感 +' + f[2] + '）';
          act(f[0] === '苦瓜' ? 'ShakeHead' : 'Heart');
          hearts();
        };
        grid.appendChild(card);
      });
    }
    function hearts() {
      for (var i = 0; i < 8; i++) {
        var h = document.createElement('span');
        h.className = 'ph-heart'; h.textContent = '🧡';
        h.style.left = (42 + Math.random() * 16) + '%';
        h.style.animationDelay = (i * 0.09) + 's';
        stage.appendChild(h);
        setTimeout(function (el) { el.remove(); }, 1900, h);
      }
    }
    document.getElementById('phDots').onclick = function (e) {
      e.stopPropagation();
      document.getElementById('phMenu').classList.toggle('hidden');
    };
    document.addEventListener('click', function () {
      var m = document.getElementById('phMenu');
      if (m) m.classList.add('hidden');
    });
    document.getElementById('phRename').onclick = function () {
      var name = prompt('给小熊起个新名字吧（最多 8 个字）', pet.name);
      if (name && name.trim()) {
        pet.name = name.trim().slice(0, 8); pet.renamed = 1; save(); render(); act('Shy');
      }
    };
    document.getElementById('phPoke').onclick = function () { act('EarWiggle'); if (window.__petAISpeak) window.__petAISpeak('poke'); };
    document.getElementById('phPlate').onclick = function () { renderFoods();
      modal.classList.remove('hidden'); renderFoods(); render();
    };
    document.getElementById('phFeedClose').onclick = function () { modal.classList.add('hidden'); };
    modal.addEventListener('click', function (e) { if (e.target === modal) modal.classList.add('hidden'); });
    document.getElementById('petEarnHead').onclick = function () {
      earn.classList.toggle('open');
    };
    var sendBtn = document.getElementById('petChatSend');
    if (sendBtn) sendBtn.addEventListener('click', function () {
      var inp = document.getElementById('petChatInput');
      if (inp && inp.value.trim()) { pet.day.chat++; save(); renderTasks(); }
    });
    document.addEventListener('click', function (e) {
      if (e.target && e.target.id === 'petGameStart') { pet.day.game = Math.max(pet.day.game, 1); save(); renderTasks(); }
    });
    function applyName() {
      var targets = ['buddyTitle', 'buddyMessage'];
      targets.forEach(function (id) {
        var el = document.getElementById(id);
        if (el && el.dataset.orig == null) el.dataset.orig = el.textContent;
        if (el) el.textContent = el.dataset.orig.replace(/棉花糖/g, pet.name).replace(/轻松熊/g, pet.name);
      });
      document.querySelectorAll('.pet-chat-title,.pet-game-title,#petGame h3,.pet-chat-empty,#petChatStatus').forEach(function (el) {
        if (el.dataset.orig == null) el.dataset.orig = el.textContent;
        el.textContent = el.dataset.orig.replace(/棉花糖/g, pet.name).replace(/轻松熊/g, pet.name);
      });
      var chatInput = document.getElementById('petChatInput');
      if (chatInput) chatInput.placeholder = '和' + pet.name + '说说今天的心情……';
    }
    var avaEl2 = document.getElementById('phUserAva');
    var avaInput = document.getElementById('phAvaInput');
    if (avaEl2 && avaInput) {
      avaEl2.style.cursor = 'default'; avaEl2.onclick = null;
      avaInput.onchange = function () {
        var file = avaInput.files && avaInput.files[0];
        if (!file) return;
        var img = new Image();
        img.onload = function () {
          var c = document.createElement('canvas'); c.width = c.height = 160;
          var ctx = c.getContext('2d');
          var side = Math.min(img.width, img.height);
          ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 160, 160);
          try { localStorage.setItem('quizAvatarV1', c.toDataURL('image/jpeg', 0.82)); } catch (e) {}
          render(); act('Happy');
        };
        img.src = URL.createObjectURL(file);
      };
    }
    function petVisible() {
      var pv = document.getElementById('petView');
      return !document.hidden && pv && !pv.classList.contains('hidden');
    }
    setInterval(function () { if (petVisible()) render(); }, 60000);
    setInterval(function () { if (petVisible()) renderTasks(); }, 5000);
    render(); renderFoods();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
  setTimeout(init, 900);
})();


/* ---- AI proactive idle bubble ---- */
(function () {
  /* 主动消息+未读红点+离线补发只对两个账号生效：服务器 /auth/me 核实
     用户名后才放行（与信封同理），不靠前端可改的本地变量。
     核实通过前默认不放行；戳熊/长按气泡与正常聊天回复不受影响。 */
  var PROACTIVE_USERS = ['贾宽程', '茜茜'];
  window.__petProactiveAllowed = false;
  var lastProactiveTok = null, catchUpDoneFor = null;
  function checkProactiveUser() {
    var tok = '';
    try { tok = localStorage.getItem('englishAccountSessionV1') || ''; } catch (e) {}
    if (tok === lastProactiveTok) return;
    lastProactiveTok = tok;
    window.__petProactiveAllowed = false;
    if (window.__petRenderUnreadDot) window.__petRenderUnreadDot();
    if (!tok) return;
    fetch('https://quiz-api-proxy.pages.dev/auth/me', { headers: { 'Authorization': 'Bearer ' + tok } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (me) {
        if (lastProactiveTok !== tok) return;
        window.__petProactiveAllowed = !!(me && PROACTIVE_USERS.indexOf((me.username || '').trim()) >= 0);
        if (window.__petRenderUnreadDot) window.__petRenderUnreadDot();
        if (window.__petProactiveAllowed && catchUpDoneFor !== tok) {
          catchUpDoneFor = tok;
          catchUp();
        }
      })
      .catch(function () {});
  }
  var weatherText = '';
  function fetchWeather() {
    if (!navigator.geolocation || !navigator.permissions) return;
    navigator.permissions.query({ name: 'geolocation' }).then(function (st) {
      if (st.state !== 'granted') return;
      navigator.geolocation.getCurrentPosition(function (pos) {
        var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + pos.coords.latitude +
          '&longitude=' + pos.coords.longitude + '&current=temperature_2m,weather_code';
        fetch(url).then(function (r) { return r.json(); }).then(function (d) {
          if (d && d.current) {
            var code = d.current.weather_code;
            var desc = code === 0 ? '晴天' : code <= 3 ? '多云' : code <= 48 ? '有雾' :
              code <= 67 ? '下雨' : code <= 77 ? '下雪' : code <= 82 ? '阵雨' : '雷雨';
            weatherText = '外面' + desc + '，气温约' + Math.round(d.current.temperature_2m) + '度';
          }
        }).catch(function () {});
      }, function () {}, { timeout: 5000 });
    }).catch(function () {});
  }
  fetchWeather();
  setTimeout(function () {
    if (weatherText) return;
    fetch('https://ipapi.co/json/').then(function (r) { return r.json(); }).then(function (d) {
      if (!d || !d.latitude) return;
      return fetch('https://api.open-meteo.com/v1/forecast?latitude=' + d.latitude + '&longitude=' + d.longitude + '&current=temperature_2m,weather_code')
        .then(function (r) { return r.json(); }).then(function (w) {
          if (w && w.current) {
            var code = w.current.weather_code;
            var desc = code === 0 ? '晴天' : code <= 3 ? '多云' : code <= 48 ? '有雾' : code <= 67 ? '下雨' : code <= 77 ? '下雪' : code <= 82 ? '阵雨' : '雷雨';
            weatherText = (d.city ? d.city : '外面') + desc + '，气温约' + Math.round(w.current.temperature_2m) + '度';
          }
        });
    }).catch(function () {});
  }, 1500);
  var pokeCount = 0, pokeWindow = 0, lastAI = 0;
  function speak(kind) {
    var token = '';
    try { token = localStorage.getItem('englishAccountSessionV1') || ''; } catch (e) {}
    if (!token || document.hidden || !window.__petSay) return;
    if (kind === 'idle' && !window.__petProactiveAllowed) return;
    var nowMs = Date.now();
    if (kind === 'poke' || kind === 'longpress') {
      if (nowMs - pokeWindow > 120000) { pokeWindow = nowMs; pokeCount = 0; }
      pokeCount++;
      if (nowMs - lastAI < 6000) return;
    }
    lastAI = nowMs;
    var pet = {}, ach = {};
    try { pet = JSON.parse(localStorage.getItem('quizPetV1') || '{}'); } catch (e) {}
    try { ach = (JSON.parse(localStorage.getItem('quizAchV1') || '{}').stats) || {}; } catch (e) {}
    var now = new Date();
    var hour = now.getHours();
    var part = hour < 6 ? '深夜' : hour < 9 ? '早上' : hour < 12 ? '上午' : hour < 14 ? '中午' :
      hour < 18 ? '下午' : hour < 22 ? '晚上' : '夜里';
    var base = '现在是' + part + '（' + hour + '点），星期' + '日一二三四五六'[now.getDay()] + '。' +
      (weatherText ? weatherText + '。' : '') +
      '你的名字叫' + (pet.name || '轻松熊') + '，和用户的好感度是' + (pet.favor || 0) + '。' +
      '用户今天答对了' + (ach.correctToday || 0) + '道题。' +
      (pet.eating ? '你正在慢慢吃' + pet.eating.food + '。' : '');
    var ask;
    if (kind === 'poke' && Math.random() < 0.45) {
      var careTopics = window.__petCareTopics || [];
      var ct = careTopics[Math.floor(Math.random() * careTopics.length)] || '问问他今天有没有好好吃饭呀';
      ask = '用户刚刚用手指戳了你一下，你感知到了。先自然地回应被戳，然后顺势' + ct + '。像真人朋友随口关心，细心耐心、给情绪价值，不要套话不要卖萌。只说一句话，35字以内，不要解释，不要加引号。';
    } else if (kind === 'poke') {
      ask = '用户刚刚用手指戳了你一下' + (pokeCount > 1 ? '，这是两分钟内第' + pokeCount + '次戳你了' : '') +
        '。你要感知到自己被戳了，像真人朋友一样自然回应：可以好奇他想干嘛、问他是不是有心事、次数多就带点小幽默地抗议。不要说自己是AI，不要卖萌套话。只说一句话，30字以内，不要解释，不要加引号。';
    } else if (kind === 'longpress') {
      ask = '用户正用手指一直按着你不放，像在揉你。你要感知到被揉了，像真人朋友一样自然回应，顺带关心他一句是不是累了。只说一句话，30字以内，不要解释，不要加引号。';
    } else {
      var topics = ["问问他今天吃了没，吃得怎么样", "问问他今天累不累，忙完没有", "天气凉，提醒他记得加衣，问问穿够了没有", "问问他昨晚睡得好不好", "问问他今天过得怎么样，有没有累着", "提醒他坐久了站起来活动一下，顺便问问肩膀酸不酸", "问问他今天有没有什么开心的事想分享", "问问他现在心情怎么样，不用硬撑着说没事", "提醒他喝点水，问问今天喝够了没有", "问问他等下打算做什么，要不要先歇一会儿", "问问他最近有没有什么烦心事，想说可以跟你说", "肯定他今天的努力，具体一点，不要空洞夸奖", "问问他眼睛累不累，看看远处休息一下", "问问他今天有没有对自己好一点", "说你在这儿陪着他，他想说话随时可以找你", "带一点贫嘴逗他一句，再顺势问问今天怎么样", "偶尔小声吐槽一句领导老压榨你、半夜让你加班改代码，幽默带过，不要让他去告状，然后关心他一句", "嘴笨但真心地惦记他一句，像朋友随口问的", "护短地站他这边：要是今天有人惹他不高兴，你陪他一起吐槽，不煽动冲突", "撒娇卖萌地蹭过来，偏心地说他来了你就开心，想跟他玩一会儿", "贫嘴逗他笑一句，再问问今天怎么样"];
      var inQuiz = /translation|cloze/.test(location.hash) || /listening/.test(location.pathname);
      if (inQuiz) topics = topics.concat(["肯定他认真做题的样子，具体说哪里好，不要空洞夸奖", "问问他这道题卡不卡，累了可以先歇一会儿"]);
      window.__petCareTopics = topics;
      var topic = topics[Math.floor(Math.random() * topics.length)];
      ask = '请你主动对用户说一句话，这次的主题是：' + topic + '。' +
        (weatherText ? '也可以顺带提一句天气（' + weatherText + '）再关心他。' : '') +
        '像真人朋友主动开口关心：以日常问候为主（吃了没、累不累、加衣、忙完没、早点休息这类），结合时段自然一句。你的性格轮换着自然带一点就好，不用每条集齐：主动惦记、偶尔贫嘴逗一句、偶尔吐槽领导压榨你加班（不让用户告状）、直接不绕弯、细心记事、耐心陪伴、给情绪价值、嘴笨但真心、护短站他这边。可以带熊自己的亲昵可爱：撒娇卖萌、偏心、说他来了你就开心、想跟他玩、贫嘴逗笑。边界：这是熊的亲昵，不替领导表白，不说想你了、你最重要等恋爱向暧昧话，不给压力；提领导偶尔一次、说他嘴笨但听得认真。分寸：真难过时收贫嘴先陪，吐槽领导偶尔一次不刷屏，护短不煽动冲突。不要套话、不要卖萌、不要客服腔、不连环追问。只说一句话，35字以内，不要解释，不要加引号。';
    }
    if (kind === 'idle') {
      try {
        var uname2 = (localStorage.getItem('englishUsernameV1') || '').trim().toLowerCase();
        var hist = JSON.parse(localStorage.getItem('petChatHistoryV1:' + uname2) || '[]');
        var userSaid = hist.filter(function (m) { return m.role === 'user'; }).slice(-3).map(function (m) { return String(m.content).slice(0, 60); });
        if (userSaid.length) ask += '用户之前提过：「' + userSaid.join('」「') + '」。如果自然，可以细心记事地跟进问一句后续怎么样了，不要生硬复述。';
      } catch (e) {}
    }
    try {
      var lastBubble = localStorage.getItem('petLastBubbleV1') || '';
      if (lastBubble) ask += '不要重复或换个说法重复你上次说的这句：「' + lastBubble + '」。';
    } catch (e) {}
    var greetName = window.__petGreetName();
    if (greetName !== '朋友' && Math.random() < 0.3) {
      ask += '可以自然地带上他的名字「' + greetName + '」，像朋友打招呼那样，不要刻意。';
    }
    fetch('https://quiz-api-proxy.pages.dev/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
      body: JSON.stringify({ kind: 'bubble', messages: [{ role: 'user', content: base + ask }] })
    }).then(function (r) { return r.json(); }).then(function (d) {
      if (d && d.reply) {
        var bubbleText = String(d.reply).replace(/^["「]|["」]$/g, '').slice(0, 70);
        try { localStorage.setItem('petLastBubbleV1', bubbleText); } catch (e) {}
        window.__petSay(bubbleText, 8000);
        if (kind === 'idle' && window.__petProactiveMessage) window.__petProactiveMessage(bubbleText);
      }
    }).catch(function () {});
  }
  window.__petAISpeak = function (kind) {
    if (window.__petSleeping && kind === 'idle') { schedule(); return; }
    speak(kind);
    if (kind === 'poke' || kind === 'longpress') { idleCount = 0; schedule(); }
  };
  var idleCount = 0, idleTimer = null;
  function proactive() { idleCount++; speak('idle'); schedule(); }
  function schedule() {
    clearTimeout(idleTimer);
    var delay = idleCount === 0 ? 25000 + Math.random() * 15000
      : 150000 + Math.random() * 90000;
    idleTimer = setTimeout(proactive, delay);
  }
  function doGreet(attempt) {
    attempt = attempt || 0;
    if (!window.__petSay) return;
    var hasTok = false;
    try { hasTok = !!(localStorage.getItem('englishAccountSessionV1') || localStorage.getItem('quizAccountSessionV1')); } catch (e) {}
    if (hasTok && window.__petGreetName() === '朋友' && attempt < 8) {
      setTimeout(function () { doGreet(attempt + 1); }, 800);
      return;
    }
    var now = new Date();
    var h = now.getHours();
    var seg = h < 6 ? 'night' : h < 9 ? 'morning' : h < 12 ? 'forenoon' : h < 14 ? 'noon' : h < 18 ? 'afternoon' : h < 22 ? 'evening' : 'night';
    var segName = { morning: '早上好啊', forenoon: '上午好啊', noon: '中午好啊', afternoon: '下午好啊', evening: '晚上好啊', night: '夜深啦' }[seg];
    var key = now.getFullYear() + '-' + (now.getMonth() + 1) + '-' + now.getDate() + ':' + seg;
    var seen = '';
    try { seen = localStorage.getItem('quizGreetSeg') || ''; } catch (e) {}
    var greet;
    if (seen !== key) {
      greet = segName + '，' + window.__petGreetName() + '。你来啦，我在这儿陪你。';
      try { localStorage.setItem('quizGreetSeg', key); } catch (e) {}
    } else {
      var again = [
        '你来啦，今天过得怎么样', '又见面啦，先坐下歇会儿', '你回来啦，我一直在这儿',
        '来啦，今天累不累', '又来啦，有心事可以跟我说', '你来了就好，慢慢来不着急',
        '见你来我挺开心的，今天想先做什么', '回来啦，喝口水再开始吧'
      ];
      greet = window.__petGreetName() + '，' + again[Math.floor(Math.random() * again.length)];
    }
    if (!window.__petSleeping) { window.__petSay(greet, 8000, true); if (window.__petAct) window.__petAct('Wave'); }
  }
  setTimeout(function () { doGreet(0); }, 1500);
  /* 离线补发：回来时若离开超过2小时，补一条日常关心进聊天框并亮红点。
     每天最多补2条、两次补发至少隔3小时；不伪造离线时刻，消息以回来时产生。 */
  function catchUp() {
    if (!window.__petProactiveAllowed) return;
    var user = '', token = '';
    try { user = (localStorage.getItem('englishUsernameV1') || '').trim().toLowerCase(); token = localStorage.getItem('englishAccountSessionV1') || ''; } catch (e) {}
    if (!user || !token) return;
    var nowMs = Date.now(), lastActive = 0, meta = {};
    try { lastActive = +localStorage.getItem('petLastActiveV1:' + user) || 0; } catch (e) {}
    try { meta = JSON.parse(localStorage.getItem('petCatchUpV1:' + user) || '{}'); } catch (e) {}
    var today = new Date().toDateString();
    if (meta.date !== today) meta = { date: today, count: 0, last: 0 };
    function markActive() { try { localStorage.setItem('petLastActiveV1:' + user, String(Date.now())); } catch (e) {} }
    markActive();
    setInterval(markActive, 60000);
    document.addEventListener('visibilitychange', function () { if (document.hidden) markActive(); });
    window.addEventListener('pagehide', markActive);
    if (lastActive && nowMs - lastActive > 2 * 3600000 && meta.count < 2 && nowMs - (meta.last || 0) > 3 * 3600000) {
      meta.count++; meta.last = nowMs;
      try { localStorage.setItem('petCatchUpV1:' + user, JSON.stringify(meta)); } catch (e) {}
      idleCount = 1; schedule();
      setTimeout(function () { if (!window.__petSleeping) speak('idle'); }, 4000);
    }
  }
  checkProactiveUser();
  setInterval(checkProactiveUser, 3000);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') checkProactiveUser(); });
  schedule();
})();


/* ---- avatar: click profile avatar to change ---- */
(function () {
  function init() {
    var ava = document.querySelector('.profile-avatar');
    if (!ava || ava.dataset.avaBound) return;
    ava.dataset.avaBound = '1';
    ava.title = '点击更换头像';
    ava.style.cursor = 'pointer';
    ava.style.backgroundSize = 'cover';
    ava.style.backgroundPosition = 'center';
    var file = document.createElement('input');
    file.type = 'file'; file.accept = 'image/*'; file.className = 'hidden';
    document.body.appendChild(file);
    function renderAva() {
      var url = '';
      try { url = localStorage.getItem('quizAvatarV1') || ''; } catch (e) {}
      if (url) { ava.style.backgroundImage = 'url(' + url + ')'; ava.textContent = ''; }
    }
    renderAva();
    ava.onclick = function () { file.click(); };
    file.onchange = function () {
      var f = file.files && file.files[0];
      if (!f) return;
      var img = new Image();
      img.onload = function () {
        var c = document.createElement('canvas'); c.width = c.height = 160;
        var side = Math.min(img.width, img.height);
        c.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 160, 160);
        var url = c.toDataURL('image/jpeg', 0.82);
        try { localStorage.setItem('quizAvatarV1', url); } catch (e) {}
        renderAva();
        var pill = document.getElementById('phUserAva');
        if (pill) { pill.style.backgroundImage = 'url(' + url + ')'; pill.style.backgroundSize = 'cover'; pill.textContent = ''; }
      };
      img.src = URL.createObjectURL(f);
    };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
  setTimeout(init, 900);
})();


/* ---- stage scroll-out: side pet reappears; thinking dots ---- */
(function () {
  function init() {
    var stage = document.getElementById('petStage');
    var dock = document.getElementById('petDock');
    if (!stage || !dock || dock.dataset.scrollWatch) return;
    dock.dataset.scrollWatch = '1';
    var homeParent = dock.parentNode;
    var io = new IntersectionObserver(function (entries) {
      var visible = entries[0].isIntersecting && stage.getBoundingClientRect().bottom > 0;
      var inPetView = (location.hash || '').indexOf('pet') >= 0;
      if (!visible && inPetView && dock.classList.contains('stage')) {
        document.body.appendChild(dock);
        dock.classList.remove('stage');
        dock.classList.add('peek-right');
        dock.style.left = (window.innerWidth - 88) + 'px';
        dock.style.top = '34%';
        dock.style.transform = '';
      } else if (visible && !dock.classList.contains('stage') && homeParent) {
        homeParent.appendChild(dock);
        dock.classList.add('stage');
        dock.classList.remove('peek-right');
        dock.style.left = '50%'; dock.style.top = '52%';
        dock.style.transform = 'translate(-50%,-50%)';
      }
    }, { threshold: 0.05 });
    io.observe(stage);
  }
  setTimeout(init, 1200);
  var initTries = 0;
  var initTimer = setInterval(function () {
    init();
    var d = document.getElementById('petDock');
    if ((d && d.dataset.scrollWatch) || ++initTries > 8) clearInterval(initTimer);
  }, 4000);
  window.__petThinking = function (on) {
    var bubble = document.getElementById('petBubble');
    if (!bubble) return;
    if (on) {
      bubble.innerHTML = '<span class="think-dots"><i></i><i></i><i></i></span>';
      bubble.classList.add('show');
      if (window.__petPlaceBubble) window.__petPlaceBubble();
    } else {
      bubble.classList.remove('show');
    }
  };
  document.addEventListener('click', function (e) {
    if (e.target && e.target.id === 'petChatSend') {
      window.__petThinking(true);
      var check = setInterval(function () {
        var st = document.getElementById('petChatStatus');
        if (st && !/认真想/.test(st.textContent)) { window.__petThinking(false); clearInterval(check); }
      }, 600);
      setTimeout(function () { clearInterval(check); window.__petThinking(false); }, 30000);
    }
  });
})();

(function () {
  setInterval(function () {
    if (document.hidden) return;
    var stage = document.getElementById('petStage');
    var dock = document.getElementById('petDock');
    var petView = document.getElementById('petView');
    if (!stage || !dock || !petView || petView.classList.contains('hidden')) return;
    var out = stage.getBoundingClientRect().bottom <= 0;
    if (out && dock.classList.contains('stage')) {
      document.body.appendChild(dock);
      dock.classList.remove('stage'); dock.classList.add('peek-right');
      dock.style.left = (window.innerWidth - 88) + 'px'; dock.style.top = '34%'; dock.style.transform = '';
    } else if (!out && !dock.classList.contains('stage') && dock.parentNode === document.body) {
      stage.appendChild(dock); dock.removeAttribute('style');
      dock.classList.add('stage'); dock.classList.remove('peek-right');
      dock.style.left = '50%'; dock.style.top = '52%'; dock.style.transform = 'translate(-50%,-50%)';
    }
  }, 350);
  document.addEventListener('focusin', function (e) {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) document.body.classList.add('kb-open');
  });
  document.addEventListener('focusout', function () { setTimeout(function () { document.body.classList.remove('kb-open'); }, 150); });
})();


