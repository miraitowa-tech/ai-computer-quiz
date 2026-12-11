/* Shared enhancements for ai-computer-quiz.
   Unified nav, dark mode, PWA, spaced repetition (SRS), mastery panel,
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

  /* ---------- unified nav + dark mode ---------- */
  function initNav() {
    if (document.querySelector('.quiz-nav')) return;
    var nav = document.createElement('nav');
    nav.className = 'quiz-nav';
    nav.setAttribute('aria-label', '主导航');
    var links = [
      ['index.html', '🏠 计算机题库'],
      ['english.html', '🇬🇧 英语题库'],
      ['listening.html', '🎧 英语听力']
    ];
    nav.innerHTML = links.map(function (l) {
      var cur = page === l[0] ? ' aria-current="page"' : '';
      return '<a href="' + prefix + l[0] + '"' + cur + '>' + l[1] + '</a>';
    }).join('') + '<span class="spacer"></span>' +
      '<button type="button" id="darkToggle" aria-label="切换深色模式">🌙 深色</button>';
    document.body.insertBefore(nav, document.body.firstChild);
    var btn = nav.querySelector('#darkToggle');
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
    if (page === 'english.html') {
      html += '<button type="button" class="enhance-btn" id="shuffleBtn">🔀 随机打乱翻译顺序</button> ';
    }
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
    var sh = panel.querySelector('#shuffleBtn');
    if (sh) sh.addEventListener('click', function () {
      try {
        for (var i = tPool.length - 1; i > 0; i--) {
          var j = Math.floor(Math.random() * (i + 1));
          var t = tPool[i]; tPool[i] = tPool[j]; tPool[j] = t;
        }
        tIndex = 0; renderTranslation();
        sh.textContent = '🔀 已打乱，再点一次重新打乱';
      } catch (e) {}
    });
  }
  function initPanel() {
    if (page !== 'english.html' && page !== 'listening.html') return;
    panel = document.createElement('section');
    panel.className = 'enhance-panel';
    panel.setAttribute('aria-label', '掌握度与间隔复习');
    document.body.appendChild(panel);
    renderPanel();
    /* refresh after in-page grading/submission */
    document.addEventListener('click', function () {
      setTimeout(renderPanel, 350);
    });
  }

  /* ---------- listening: loop + skip, wrong sync on finish ---------- */
  function initListening() {
    var audio = document.getElementById('audio');
    if (!audio) return;
    var player = audio.closest('.player') || audio.parentElement;
    if (player && !player.querySelector('.loop-btn')) {
      var mk = function (label, fn, cls) {
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'enhance-btn ' + (cls || '');
        b.textContent = label; b.addEventListener('click', fn);
        player.appendChild(b); return b;
      };
      mk('⏪ 5秒', function () { audio.currentTime = Math.max(0, audio.currentTime - 5); });
      mk('5秒 ⏩', function () { audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 5); });
      var loop = mk('🔁 循环精听', function () {
        audio.loop = !audio.loop;
        loop.setAttribute('aria-pressed', String(audio.loop));
      }, 'loop-btn');
      loop.setAttribute('aria-pressed', 'false');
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

  /* ---------- buddy model: lazy, self-hosted first, hotlink fallback ---------- */
  function initBuddy() {
    var mv = document.getElementById('buddyModel');
    if (!mv) return;
    var fallback = mv.getAttribute('data-fallback-src');
    function setSrc(src) { if (src && mv.getAttribute('src') !== src) mv.setAttribute('src', src); }
    function load() {
      fetch(prefix + 'assets/rilakkuma/rilakkuma.glb', { method: 'HEAD' })
        .then(function (r) {
          if (r.ok) { setSrc(prefix + 'assets/rilakkuma/rilakkuma.glb'); return null; }
          return fetch(prefix + 'assets/rilakkuma/rilakkuma.glb.b64');
        })
        .then(function (r) { return r && r.ok ? r.text() : null; })
        .then(function (b64) {
          if (!b64) { if (!mv.getAttribute('src')) setSrc(fallback); return; }
          var bin = atob(b64.replace(/\s+/g, ''));
          var bytes = new Uint8Array(bin.length);
          for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          setSrc(URL.createObjectURL(new Blob([bytes], { type: 'model/gltf-binary' })));
        })
        .catch(function () { setSrc(fallback); });
    }
    if ('requestIdleCallback' in window) requestIdleCallback(load, { timeout: 2500 });
    else setTimeout(load, 600);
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

  
  /* ---------- account token unification + listening/SRS cloud sync ----------
     index and english historically used different token keys, so logging in
     on one page did not carry to the other, and listening/SRS never synced.
     Unify the token, and sync listening + SRS into the same cloud document
     with GET-merge-PUT so other modules' keys are never overwritten. */
  var API = 'https://quiz-live-presence.miraitowa-tech-quiz.workers.dev';
  var TOKEN_KEYS = ['quizAccountSessionV1', 'englishAccountSessionV1'];
  function unifiedToken() {
    var t = '';
    TOKEN_KEYS.forEach(function (k) { try { t = t || localStorage.getItem(k) || ''; } catch (e) {} });
    if (t) TOKEN_KEYS.forEach(function (k) { try { localStorage.setItem(k, t); } catch (e) {} });
    return t;
  }
  function cloudSyncExtra() {
    var token = unifiedToken();
    if (!token || !navigator.onLine) return Promise.resolve(false);
    var extra = {};
    try { extra.englishListeningStateV1 = localStorage.getItem('englishListeningStateV1'); } catch (e) {}
    try { extra.quizSRSV1 = localStorage.getItem(SRS_KEY); } catch (e) {}
    if (!extra.englishListeningStateV1 && !extra.quizSRSV1) return Promise.resolve(false);
    var headers = { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token };
    return fetch(API + '/data', { headers: headers, cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)); })
      .then(function (remote) {
        var data = (remote && remote.data) || {};
        var hub = {};
        try { hub = JSON.parse(data.aiLearningHubNativeV1 || '{}'); } catch (e) {}
        if (!hub || typeof hub !== 'object' || Array.isArray(hub)) hub = {};
        var changed = false;
        Object.keys(extra).forEach(function (k) {
          if (extra[k] && hub[k] !== extra[k]) { hub[k] = extra[k]; changed = true; }
        });
        /* pull down listening/SRS if this device has none (e.g. iOS evicted storage) */
        ['englishListeningStateV1', 'quizSRSV1'].forEach(function (k) {
          try {
            if (!localStorage.getItem(k) && hub[k]) localStorage.setItem(k, hub[k]);
          } catch (e) {}
        });
        if (!changed) return true;
        data.aiLearningHubNativeV1 = JSON.stringify(hub);
        return fetch(API + '/data', {
          method: 'PUT', headers: headers, keepalive: true,
          body: JSON.stringify({ data: data })
        }).then(function (r) { return r.ok; });
      })
      .catch(function () { return false; });
  }
  function initCloudSync() {
    unifiedToken();
    cloudSyncExtra();
    window.addEventListener('online', cloudSyncExtra);
    window.addEventListener('pagehide', cloudSyncExtra);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') cloudSyncExtra();
    });
    document.addEventListener('click', function () { setTimeout(cloudSyncExtra, 600); });
    /* ask browser to keep storage (helps iOS/Android eviction) */
    if (navigator.storage && navigator.storage.persist) {
      navigator.storage.persist().catch(function () {});
    }
  }

  function init() { initNav(); initPWA(); initPanel(); initListening(); initBuddy(); initA11y(); initCloudSync(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
