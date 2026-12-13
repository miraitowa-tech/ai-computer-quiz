/* 小游戏乐园：8 个轻松熊小游戏 v102
   奖励走 enhance.js 暴露的 __petGameAward（每游戏每天前3局、单局上限5星、抽签每天1次3星、游客不发） */
(function () {
  'use strict';
  var GAMES = [
    ['catch', '🍡', '接糖葫芦'], ['whack', '🐻', '戳熊大作战'],
    ['shell', '🥤', '三杯藏糖葫芦'], ['bath', '🛁', '给熊洗澡'],
    ['slice', '🍓', '切团子'], ['fish', '🎣', '钓鱼'],
    ['memory', '🃏', '熊熊翻牌'], ['fortune', '🔮', '每日抽签']
  ];
  function act(n) { try { if (window.__petAct) window.__petAct(n); } catch (e) {} }
  function award(id, stars) {
    try {
      if (window.__petGameAward) return window.__petGameAward(id, stars);
    } catch (e) {}
    return { awarded: 0, note: '' };
  }
  function starsFor(score) {
    if (score >= 30) return 5; if (score >= 20) return 4;
    if (score >= 12) return 3; if (score >= 6) return 2;
    return score > 0 ? 1 : 0;
  }
  function finish(id, score, msgEl, label) {
    var r = award(id, starsFor(score));
    var txt = label + '得分 ' + score;
    if (r.awarded > 0) txt += '，奖励火星 +' + r.awarded + ' ⭐';
    else if (r.note) txt += '（' + r.note + '）';
    if (msgEl) msgEl.textContent = txt;
    act(score >= 20 ? 'Trophy' : score >= 12 ? 'Spin' : score >= 6 ? 'Happy' : score > 0 ? 'Clap' : 'Comfort');
    return txt;
  }
  var stoppers = [];
  function onStop(fn) { stoppers.push(fn); }
  function stopAll() { stoppers.forEach(function (f) { try { f(); } catch (e) {} }); }

  function el(tag, cls, html) {
    var d = document.createElement(tag);
    if (cls) d.className = cls;
    if (html != null) d.innerHTML = html;
    return d;
  }
  function bar(label, btnText) {
    var b = el('div', 'pg-bar');
    b.innerHTML = '<span>' + label + '</span>';
    var btn = el('button', 'pg-start', btnText || '开始');
    btn.type = 'button';
    b.appendChild(btn);
    return { bar: b, btn: btn };
  }
  function countdown(span, done) {
    var t = 30; span.textContent = t;
    var iv = setInterval(function () {
      t--; span.textContent = Math.max(0, t);
      if (t <= 0) { clearInterval(iv); done(); }
    }, 1000);
    return function () { clearInterval(iv); };
  }

  /* ---------- 1 接糖葫芦 ---------- */
  function gameCatch(panel) {
    var head = bar('分数 <b>0</b>　时间 <b>30</b>s');
    var scoreEl = head.bar.querySelectorAll('b')[0], timeEl = head.bar.querySelectorAll('b')[1];
    var stage = el('div', 'pg-stage', '<div class="pg-plate">🍽️</div>');
    var plate = stage.firstChild; plate.style.left = '50%';
    var msg = el('div', 'pg-msg', '拖动盘子接食物，接苦瓜🥒扣分');
    panel.appendChild(head.bar); panel.appendChild(stage); panel.appendChild(msg);
    var plateX = 50, foods = [], run = false, score = 0, last = 0, spawn = 0, stopTimer = null;
    function move(e) {
      var r = stage.getBoundingClientRect();
      plateX = Math.max(8, Math.min(92, (e.clientX - r.left) / r.width * 100));
      plate.style.left = plateX + '%';
    }
    stage.addEventListener('pointermove', function (e) { if (e.buttons || e.pointerType === 'touch') move(e); });
    stage.addEventListener('pointerdown', move);
    var menu = [['🍡', 3], ['🍮', 2], ['🍯', 2], ['🍔', 2], ['🍦', 2], ['🥒', -3]];
    function loop(ts) {
      if (!run) return;
      var dt = Math.min(50, ts - last); last = ts; spawn -= dt;
      if (spawn <= 0) {
        spawn = 620;
        var m = menu[Math.random() < 0.18 ? 5 : (Math.random() * 5) | 0];
        var f = el('div', 'pg-food', m[0]); stage.appendChild(f);
        foods.push({ el: f, x: 6 + Math.random() * 88, y: -64, v: 0.16 + Math.random() * 0.12, p: m[1] });
      }
      foods = foods.filter(function (f) {
        f.y += f.v * dt; f.el.style.left = f.x + '%'; f.el.style.top = f.y + 'px';
        if (f.y > stage.clientHeight - 96 && f.y < stage.clientHeight - 20 && Math.abs(f.x - plateX) < (64 + 27) / stage.clientWidth * 100) {
          score += f.p; scoreEl.textContent = score;
          if (f.p < 0) act('ShakeHead');
          f.el.remove(); return false;
        }
        if (f.y > stage.clientHeight + 10) { f.el.remove(); return false; }
        return true;
      });
      requestAnimationFrame(loop);
    }
    function stop() { run = false; if (stopTimer) stopTimer(); foods.forEach(function (f) { f.el.remove(); }); foods = []; }
    onStop(stop);
    head.btn.onclick = function () {
      stop(); score = 0; scoreEl.textContent = 0; run = true;
      msg.textContent = '接住好吃的，躲开苦瓜！';
      last = performance.now(); requestAnimationFrame(loop);
      stopTimer = countdown(timeEl, function () { var s = score; stop(); finish('catch', s, msg, '时间到！'); });
    };
  }

  /* ---------- 2 戳熊大作战 ----------
     出洞效果借鉴经典打地鼠实现思路（Wes Bos JS30 Whack A Mole 的
     overflow 裁切 + mole 升降、shockeyt/Whack-a-Mole 的锤子下砸）：
     熊藏在土坑前沿之后 translateY 升起/缩回，点击处小锤子砸下。 */
  function gameWhack(panel) {
    var head = bar('分数 <b>0</b>　时间 <b>30</b>s');
    var scoreEl = head.bar.querySelectorAll('b')[0], timeEl = head.bar.querySelectorAll('b')[1];
    var holes = el('div', 'pg-holes');
    var hammer = el('div', 'pg-hammer', '🔨');
    holes.appendChild(hammer);
    var msg = el('div', 'pg-msg', '小锤子砸探头的熊🐻 +2，别砸睡觉的💤 -3');
    panel.appendChild(head.bar); panel.appendChild(holes); panel.appendChild(msg);
    var score = 0, run = false, spawnT = null, stopTimer = null, startedAt = 0;
    var cells = [];
    for (var i = 0; i < 9; i++) {
      var h = el('div', 'pg-hole',
        '<div class="pg-pit"></div>' +
        '<div class="pg-mole-wrap"><div class="pg-mole"><span class="pg-mole-face">🐻</span><span class="pg-mole-zzz">💤</span></div></div>' +
        '<div class="pg-mound"></div>');
      holes.appendChild(h);
      cells.push({
        el: h, mole: h.querySelector('.pg-mole'), face: h.querySelector('.pg-mole-face'),
        state: 'down', type: 'bear', timer: null
      });
    }
    function elapsed() { return (performance.now() - startedAt) / 1000; }
    function difficulty() {
      var t = Math.min(30, elapsed());
      return {
        gap: 680 - t * 12,                 /* 680ms -> 320ms */
        stay: 1080 - t * 15,               /* 1080ms -> 630ms */
        max: t < 10 ? 1 : t < 20 ? 2 : 3   /* 同时出洞 1 -> 2 -> 3 */
      };
    }
    function hide(cell) {
      cell.state = 'down';
      cell.mole.classList.remove('up', 'bonked');
      clearTimeout(cell.timer);
    }
    function spawn() {
      if (!run) return;
      var d = difficulty();
      var upCount = cells.filter(function (c) { return c.state === 'up'; }).length;
      var down = cells.filter(function (c) { return c.state === 'down'; });
      if (upCount < d.max && down.length) {
        var cell = down[(Math.random() * down.length) | 0];
        cell.type = Math.random() < 0.22 ? 'sleep' : 'bear';
        cell.face.textContent = '🐻';
        cell.mole.classList.toggle('sleeping', cell.type === 'sleep');
        cell.mole.classList.remove('bonked');
        cell.state = 'up';
        /* 先露耳朵再露脸：强制回流后加 up，transition 带 overshoot 弹出 */
        void cell.mole.offsetWidth;
        cell.mole.classList.add('up');
        cell.timer = setTimeout(function () { if (cell.state === 'up') hide(cell); }, d.stay);
      }
      spawnT = setTimeout(spawn, d.gap);
    }
    function burst(x, y, chars, colors) {
      for (var k = 0; k < 7; k++) {
        var p = el('span', 'pg-dirt', chars[k % chars.length]);
        if (colors) p.style.color = colors[k % colors.length];
        p.style.left = x + 'px'; p.style.top = y + 'px';
        holes.appendChild(p);
        var ang = Math.random() * Math.PI * 2, dist = 26 + Math.random() * 44;
        if (p.animate) p.animate([
          { transform: 'translate(-50%,-50%) scale(1)', opacity: 1 },
          { transform: 'translate(calc(-50% + ' + (Math.cos(ang) * dist).toFixed(0) + 'px), calc(-50% + ' +
              (Math.sin(ang) * dist - 22).toFixed(0) + 'px)) scale(.4)', opacity: 0 }
        ], { duration: 480 + Math.random() * 220, easing: 'ease-out' });
        (function (node) { setTimeout(function () { node.remove(); }, 760); })(p);
      }
    }
    function swingHammer(x, y) {
      hammer.style.left = x + 'px'; hammer.style.top = y + 'px';
      hammer.classList.remove('swing', 'idle');
      void hammer.offsetWidth;
      hammer.classList.add('swing');
      clearTimeout(hammer._fadeT);
      hammer._fadeT = setTimeout(function () {
        hammer.classList.remove('swing'); hammer.classList.add('idle');
      }, 340);
    }
    holes.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse') return;
      var r = holes.getBoundingClientRect();
      hammer.style.left = (e.clientX - r.left) + 'px';
      hammer.style.top = (e.clientY - r.top) + 'px';
      if (!hammer.classList.contains('swing')) hammer.classList.add('idle');
    });
    holes.addEventListener('pointerdown', function (e) {
      if (!run) return;
      var r = holes.getBoundingClientRect();
      var x = e.clientX - r.left, y = e.clientY - r.top;
      swingHammer(x, y);
      var holeEl = e.target.closest ? e.target.closest('.pg-hole') : null;
      var cell = null;
      cells.forEach(function (c) { if (c.el === holeEl) cell = c; });
      if (cell && cell.state === 'up') {
        cell.state = 'bonked';
        clearTimeout(cell.timer);
        if (cell.type === 'bear') {
          score += 2;
          cell.face.textContent = '😵';
          burst(x, y, ['💫', '⭐', '✨']);
        } else {
          score -= 3;
          cell.face.textContent = '😖';
          burst(x, y, ['💤', '💢']);
          act('Shy');
        }
        scoreEl.textContent = score;
        cell.mole.classList.add('bonked');
        cell.timer = setTimeout(function () { hide(cell); }, 420);
      } else {
        burst(x, y, ['•', '·', '◦'], ['#8a5a33', '#a9743f', '#6e4525']);
      }
    });
    function stop() {
      run = false; clearTimeout(spawnT); if (stopTimer) stopTimer();
      cells.forEach(hide);
      hammer.classList.remove('swing', 'idle');
    }
    onStop(stop);
    head.btn.onclick = function () {
      stop(); score = 0; scoreEl.textContent = 0;
      msg.textContent = '小锤子砸探头的熊🐻 +2，别砸睡觉的💤 -3';
      run = true; startedAt = performance.now(); spawn();
      stopTimer = countdown(timeEl, function () { var s = score; stop(); finish('whack', s, msg, '时间到！'); });
    };
  }

  /* ---------- 3 三杯藏糖葫芦 ---------- */
  function gameShell(panel) {
    var head = bar('猜中 <b>0</b> 次　玩了 <b>0</b> 局', '开始藏');
    var winEl = head.bar.querySelectorAll('b')[0], roundEl = head.bar.querySelectorAll('b')[1];
    var stage = el('div', 'pg-stage');
    var msg = el('div', 'pg-msg', '盯住藏糖葫芦的杯子');
    panel.appendChild(head.bar); panel.appendChild(stage); panel.appendChild(msg);
    var pos = [18, 50, 82], ballAt = 1, shuffling = false, wins = 0, rounds = 0, cups = [], timers = [];
    for (var i = 0; i < 3; i++) {
      var c = el('div', 'pg-cup', '🥤');
      c.style.left = pos[i] + '%';
      c.onclick = (function (idx) {
        return function () {
          if (shuffling || cups[idx].dataset.r !== '1') return;
          cups.forEach(function (x) { x.dataset.r = ''; });
          rounds++; roundEl.textContent = rounds;
          cups[ballAt].textContent = '🍡';
          if (idx === ballAt) {
            wins++; winEl.textContent = wins;
            var r = award('shell', 3);
            msg.textContent = '猜中啦！糖葫芦归你 🎉' + (r.awarded ? ' 火星 +' + r.awarded + ' ⭐' : (r.note ? '（' + r.note + '）' : ''));
            act('Happy');
          } else {
            var r2 = award('shell', 1);
            msg.textContent = '不在这个杯子里，再来一局' + (r2.awarded ? '（参与火星 +' + r2.awarded + ' ⭐）' : '');
            act('Comfort');
          }
        };
      })(i);
      stage.appendChild(c); cups.push(c);
    }
    onStop(function () { timers.forEach(clearTimeout); timers.forEach(clearInterval); shuffling = false; });
    head.btn.onclick = function () {
      if (shuffling) return;
      shuffling = true; ballAt = (Math.random() * 3) | 0;
      cups.forEach(function (cup, idx) { cup.textContent = idx === ballAt ? '🍡' : '🥤'; cup.dataset.r = ''; });
      msg.textContent = '看好啦，糖葫芦藏在这个杯子下面…';
      timers.push(setTimeout(function () {
        cups.forEach(function (cup) { cup.textContent = '🥤'; });
        var swaps = 0;
        var iv = setInterval(function () {
          var a = (Math.random() * 3) | 0, b = (Math.random() * 3) | 0;
          if (a === b) b = (b + 1) % 3;
          var tmp = pos[a]; pos[a] = pos[b]; pos[b] = tmp;
          cups.forEach(function (cup, idx) { cup.style.left = pos[idx] + '%'; });
          if (++swaps >= 7) {
            clearInterval(iv); shuffling = false;
            cups.forEach(function (cup) { cup.dataset.r = '1'; });
            msg.textContent = '糖葫芦在哪个杯子下面？点它！';
          }
        }, 480);
        timers.push(iv);
      }, 1100));
    };
  }

  /* ---------- 4 给熊洗澡（挖土引水） ----------
     鳄鱼洗澡式玩法：手指滑动挖土开渠，把上方水池的水引到小熊浴缸。
     每次进入随机生成布局（水源/岩石/鸭子/浴缸位置都随机），生成时
     预留一条无岩石的通路保证有解。水用格子元胞自动机模拟（下落/
     斜下/横向扩散），地形预渲染到离屏 canvas，手机流畅。 */
  var BATH_COLS = 80, BATH_ROWS = 120;
  var B_EMPTY = 0, B_DIRT = 1, B_ROCK = 2, B_WATER = 3;
  function bathGenLayout(rand) {
    rand = rand || Math.random;
    var W = BATH_COLS, H = BATH_ROWS;
    var g = new Uint8Array(W * H);
    var shade = new Uint8Array(W * H);
    function idx(x, y) { return y * W + x; }
    function inB(x, y) { return x >= 0 && x < W && y >= 0 && y < H; }
    /* 泥土层：上下边缘波浪形 */
    var topBase = 24 + ((rand() * 6) | 0), botBase = 92 + ((rand() * 6) | 0);
    var ph1 = rand() * 6.28, ph2 = rand() * 6.28;
    for (var x = 0; x < W; x++) {
      var top = Math.round(topBase + Math.sin(x / 11 + ph1) * 3);
      var bot = Math.round(botBase + Math.sin(x / 13 + ph2) * 3);
      for (var y = top; y <= bot; y++) {
        g[idx(x, y)] = B_DIRT;
        shade[idx(x, y)] = (rand() * 4) | 0;
      }
    }
    /* 水源水池：上方随机位置，岩石墙围住，底部是可挖的泥土塞 */
    var srcW = 30, srcX = 4 + ((rand() * (W - srcW - 8)) | 0);
    var srcTop = 5, srcBot = 17;
    for (var wy = srcTop; wy <= srcBot; wy++) {
      g[idx(srcX - 1, wy)] = B_ROCK; g[idx(srcX + srcW, wy)] = B_ROCK;
    }
    var waterTotal = 0;
    for (var sy = srcTop + 2; sy <= srcBot; sy++)
      for (var sx = srcX; sx < srcX + srcW; sx++) { g[idx(sx, sy)] = B_WATER; waterTotal++; }
    for (var py = srcBot + 1; py <= topBase + 4; py++)
      for (var px = srcX - 1; px <= srcX + srcW; px++)
        if (g[idx(px, py)] === B_EMPTY) { g[idx(px, py)] = B_DIRT; shade[idx(px, py)] = (rand() * 4) | 0; }
    /* 浴缸：下方左右随机 */
    var tubW = 28;
    var tubX = rand() < 0.5 ? 3 + ((rand() * 10) | 0) : W - tubW - 3 - ((rand() * 10) | 0);
    var tubTop = 104, tubBot = 115;
    /* 预留通路：从水池底部蜿蜒到浴缸，岩石不许进通路走廊 */
    var protect = new Uint8Array(W * H);
    var pathX = srcX + (srcW >> 1), targetX = tubX + (tubW >> 1);
    var pathPts = [];
    for (var yy = srcBot; yy <= tubTop; yy++) {
      var pull = (targetX - pathX) * 0.045;
      pathX += pull + (rand() - 0.5) * 2.4;
      pathX = Math.max(5, Math.min(W - 6, pathX));
      pathPts.push({ x: Math.round(pathX), y: yy });
      for (var dy = -3; dy <= 3; dy++)
        for (var dx = -3; dx <= 3; dx++)
          if (inB(Math.round(pathX) + dx, yy + dy)) protect[idx(Math.round(pathX) + dx, yy + dy)] = 1;
    }
    /* 岩石障碍：随机团块，避开走廊/水池/浴缸 */
    var rocks = 5 + ((rand() * 4) | 0);
    for (var r = 0; r < rocks; r++) {
      var rx = 4 + ((rand() * (W - 8)) | 0), ry = topBase + 8 + ((rand() * (botBase - topBase - 14)) | 0);
      var rr = 2 + ((rand() * 4) | 0);
      for (var oy = -rr; oy <= rr; oy++)
        for (var ox = -rr; ox <= rr; ox++) {
          var cx = rx + ox, cy = ry + oy;
          if (!inB(cx, cy) || ox * ox + oy * oy > rr * rr + rand() * 3) continue;
          if (protect[idx(cx, cy)] || g[idx(cx, cy)] !== B_DIRT) continue;
          g[idx(cx, cy)] = B_ROCK;
        }
    }
    /* 随机小洞穴，增加每次不一样的感觉 */
    var caves = 1 + ((rand() * 2) | 0);
    for (var c = 0; c < caves; c++) {
      var vx = 8 + ((rand() * (W - 16)) | 0), vy = topBase + 12 + ((rand() * (botBase - topBase - 22)) | 0);
      for (var coy = -3; coy <= 3; coy++)
        for (var cox = -5; cox <= 5; cox++) {
          var ccx = vx + cox, ccy = vy + coy;
          if (inB(ccx, ccy) && (cox * cox) / 25 + (coy * coy) / 9 <= 1 && g[idx(ccx, ccy)] === B_DIRT)
            g[idx(ccx, ccy)] = B_EMPTY;
        }
    }
    /* 小鸭子：2-3 只，埋在通路附近的小空腔里，水流经收集 */
    var ducks = [], duckN = 2 + ((rand() * 2) | 0);
    for (var d = 0; d < duckN; d++) {
      var pt = pathPts[Math.floor(pathPts.length * (0.25 + 0.55 * (d + rand() * 0.7) / duckN))];
      var side = rand() < 0.5 ? -1 : 1;
      var duckX = Math.max(4, Math.min(W - 5, pt.x + side * (7 + ((rand() * 5) | 0))));
      var duckY = Math.max(topBase + 6, Math.min(botBase - 4, pt.y));
      for (var ddy = -2; ddy <= 2; ddy++)
        for (var ddx = -3; ddx <= 3; ddx++) {
          var ddx2 = duckX + ddx, ddy2 = duckY + ddy;
          if (inB(ddx2, ddy2) && g[idx(ddx2, ddy2)] === B_DIRT) g[idx(ddx2, ddy2)] = B_EMPTY;
        }
      ducks.push({ x: duckX, y: duckY, got: false });
    }
    return {
      grid: g, shade: shade, srcX: srcX, srcW: srcW, srcTop: srcTop, srcBot: srcBot,
      tubX: tubX, tubW: tubW, tubTop: tubTop, tubBot: tubBot,
      ducks: ducks, waterTotal: waterTotal, need: 100
    };
  }
  /* 一步水模拟；返回 {moved, collected, lost} */
  function bathStepWater(L) {
    var W = BATH_COLS, H = BATH_ROWS, g = L.grid;
    var moved = 0, collected = 0, lost = 0;
    function inTub(x, y) { return x >= L.tubX && x < L.tubX + L.tubW && y >= L.tubTop && y <= L.tubBot; }
    var dir = (L._flip = !L._flip) ? 1 : -1;
    for (var y = H - 2; y >= 0; y--) {
      var xStart = dir > 0 ? 0 : W - 1;
      for (var xi = 0; xi < W; xi++) {
        var x = xStart + dir * xi, i = y * W + x;
        if (g[i] !== B_WATER) continue;
        if (inTub(x, y)) { g[i] = B_EMPTY; collected++; continue; }
        var below = i + W;
        if (y + 1 >= H - 1) { g[i] = B_EMPTY; lost++; continue; }
        if (g[below] === B_EMPTY) { g[below] = B_WATER; g[i] = B_EMPTY; moved++; continue; }
        var s1 = Math.random() < 0.5 ? 1 : -1;
        var done = false;
        for (var s = 0; s < 2 && !done; s++) {
          var sd = s === 0 ? s1 : -s1, nx = x + sd;
          if (nx < 0 || nx >= W) continue;
          if (g[y * W + nx] === B_EMPTY && g[(y + 1) * W + nx] === B_EMPTY) {
            g[(y + 1) * W + nx] = B_WATER; g[i] = B_EMPTY; moved++; done = true;
          }
        }
        if (done) continue;
        /* 横向扩散：沿空地滑几格找低处 */
        for (var s2 = 0; s2 < 2 && !done; s2++) {
          var sd2 = s2 === 0 ? s1 : -s1;
          for (var k = 1; k <= 7; k++) {
            var hx = x + sd2 * k;
            if (hx < 0 || hx >= W || g[y * W + hx] !== B_EMPTY) break;
            if (g[(y + 1) * W + hx] === B_EMPTY) {
              g[y * W + hx] = B_WATER; g[i] = B_EMPTY; moved++; done = true; break;
            }
          }
        }
      }
    }
    return { moved: moved, collected: collected, lost: lost };
  }
  function gameBath(panel) {
    var head = bar('水位 <b>0</b>%　🦆 <b>0</b>　时间 <b>60</b>s', '开始挖');
    var fillEl = head.bar.querySelectorAll('b')[0], duckEl = head.bar.querySelectorAll('b')[1],
        timeEl = head.bar.querySelectorAll('b')[2];
    var stage = el('div', 'pg-stage', '<canvas class="pg-bath"></canvas>');
    var canvas = stage.querySelector('.pg-bath'), ctx = canvas.getContext('2d');
    var msg = el('div', 'pg-msg', '手指滑动挖土，把水引到小熊浴缸里🛁 路上收集小鸭子🦆');
    panel.appendChild(head.bar); panel.appendChild(stage); panel.appendChild(msg);
    var L = null, run = false, raf = 0, stopTimer = null, last = 0, timeLeft = 60;
    var collected = 0, lost = 0, ducksGot = 0, dug = false, stillMs = 0, finished = false;
    var terrain = document.createElement('canvas');
    terrain.width = BATH_COLS; terrain.height = BATH_ROWS;
    var DIRT_COLORS = ['#9c6b3f', '#8a5a33', '#a9743f', '#7d5029'];
    function renderTerrain() {
      var g2 = terrain.getContext('2d');
      g2.clearRect(0, 0, BATH_COLS, BATH_ROWS);
      for (var y = 0; y < BATH_ROWS; y++)
        for (var x = 0; x < BATH_COLS; x++) {
          var v = L.grid[y * BATH_COLS + x];
          if (v === B_DIRT) { g2.fillStyle = DIRT_COLORS[L.shade[y * BATH_COLS + x]]; g2.fillRect(x, y, 1, 1); }
          else if (v === B_ROCK) { g2.fillStyle = (x + y) % 3 ? '#8d9299' : '#767c84'; g2.fillRect(x, y, 1, 1); }
        }
    }
    function newLayout() {
      L = bathGenLayout();
      collected = 0; lost = 0; ducksGot = 0; dug = false; stillMs = 0; finished = false;
      fillEl.textContent = 0; duckEl.textContent = 0; timeEl.textContent = 60;
      renderTerrain();
      draw();
    }
    function draw() {
      if (!L) return;
      var W = canvas.width, H = canvas.height;
      if (!W || !H) return;
      var cw = W / BATH_COLS, ch = H / BATH_ROWS;
      var sky = ctx.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, '#cdeffd'); sky.addColorStop(0.55, '#fdf3df'); sky.addColorStop(1, '#f7e3c3');
      ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(terrain, 0, 0, W, H);
      ctx.imageSmoothingEnabled = true;
      /* 水：按行合并绘制 */
      ctx.fillStyle = 'rgba(64,164,235,0.88)';
      for (var y = 0; y < BATH_ROWS; y++) {
        var runStart = -1;
        for (var x = 0; x <= BATH_COLS; x++) {
          var isW = x < BATH_COLS && L.grid[y * BATH_COLS + x] === B_WATER;
          if (isW && runStart < 0) runStart = x;
          if (!isW && runStart >= 0) {
            ctx.fillRect(runStart * cw, y * ch, (x - runStart) * cw + 0.5, ch + 0.5);
            runStart = -1;
          }
        }
      }
      /* 水池标签 */
      ctx.font = '700 ' + Math.round(cw * 4.2) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('💧', (L.srcX + L.srcW / 2) * cw, (L.srcTop - 0.5) * ch);
      /* 鸭子 */
      ctx.font = Math.round(cw * 6.4) + 'px serif';
      L.ducks.forEach(function (d) {
        if (!d.got) ctx.fillText('🦆', (d.x + 0.5) * cw, (d.y + 2.4) * ch);
      });
      /* 浴缸 + 小熊 + 水位 */
      var tx = L.tubX * cw, tw = L.tubW * cw, ty = L.tubTop * ch, th = (L.tubBot - L.tubTop + 1) * ch;
      var pct = Math.min(1, collected / L.need);
      ctx.fillStyle = 'rgba(64,164,235,0.75)';
      if (pct > 0) ctx.fillRect(tx + cw * 1.2, ty + th * (1 - pct * 0.82), tw - cw * 2.4, th * pct * 0.82);
      ctx.font = Math.round(cw * 11) + 'px serif';
      ctx.fillText(finished && pct >= 1 ? '😊' : '🐻', tx + tw / 2, ty + ch * 1.5);
      ctx.font = Math.round(cw * 15) + 'px serif';
      ctx.fillText('🛁', tx + tw / 2, ty + th + ch * 2.2);
      if (finished && pct >= 1) {
        ctx.font = Math.round(cw * 5) + 'px serif';
        ctx.fillText('🫧 ✨ 🫧', tx + tw / 2, ty - ch * 6);
      }
    }
    function checkDucks() {
      L.ducks.forEach(function (d) {
        if (d.got) return;
        for (var dy = -3; dy <= 3 && !d.got; dy++)
          for (var dx = -4; dx <= 4; dx++) {
            var x = d.x + dx, y = d.y + dy;
            if (x >= 0 && x < BATH_COLS && y >= 0 && y < BATH_ROWS &&
                L.grid[y * BATH_COLS + x] === B_WATER) {
              d.got = true; ducksGot++; duckEl.textContent = ducksGot;
              msg.textContent = '收集到小鸭子啦🦆 +' + ducksGot;
              act('Clap');
              break;
            }
          }
      });
    }
    function endGame(reason) {
      if (finished) return;
      finished = true; run = false;
      cancelAnimationFrame(raf);
      if (stopTimer) { clearInterval(stopTimer); stopTimer = null; }
      var pct = Math.min(100, Math.round(collected / L.need * 100));
      var points = Math.round(pct * 0.3) + ducksGot * 5;
      draw();
      if (pct >= 100) {
        msg.textContent = '洗香香啦🛁 浴缸满啦！';
        act('Heart');
        setTimeout(function () { act('Cheer'); }, 500);
      }
      finish('bath', points, msg,
        (pct >= 100 ? '洗香香啦🛁 ' : reason + ' ') + '水位 ' + pct + '%，鸭子 ' + ducksGot + ' 只，');
      head.btn.textContent = '换一局';
    }
    function loop(ts) {
      if (!run) return;
      var dt = Math.min(50, ts - last); last = ts;
      var moved = 0;
      for (var s = 0; s < 3; s++) {
        var r = bathStepWater(L);
        moved += r.moved; collected += r.collected; lost += r.lost;
      }
      checkDucks();
      fillEl.textContent = Math.min(100, Math.round(collected / L.need * 100));
      draw();
      if (collected >= L.need) { endGame(''); return; }
      var remaining = L.waterTotal - collected - lost;
      if (dug && moved === 0) stillMs += dt; else stillMs = 0;
      if (remaining <= 8 || stillMs > 5000) { endGame('水流完啦'); return; }
      raf = requestAnimationFrame(loop);
    }
    var digging = false, lastGX = null, lastGY = null;
    function digAt(gx, gy) {
      var R = 4, changed = false;
      for (var dy = -R; dy <= R; dy++)
        for (var dx = -R; dx <= R; dx++) {
          if (dx * dx + dy * dy > R * R) continue;
          var x = gx + dx, y = gy + dy;
          if (x < 0 || x >= BATH_COLS || y < 0 || y >= BATH_ROWS) continue;
          if (L.grid[y * BATH_COLS + x] === B_DIRT) {
            L.grid[y * BATH_COLS + x] = B_EMPTY; changed = true;
          }
        }
      if (changed) { dug = true; renderTerrain(); }
    }
    function pointerPos(e) {
      var r = stage.getBoundingClientRect();
      return {
        gx: Math.floor((e.clientX - r.left) / r.width * BATH_COLS),
        gy: Math.floor((e.clientY - r.top) / r.height * BATH_ROWS)
      };
    }
    stage.addEventListener('pointerdown', function (e) {
      if (!run) return;
      digging = true;
      var p = pointerPos(e); lastGX = p.gx; lastGY = p.gy;
      digAt(p.gx, p.gy); draw();
    });
    stage.addEventListener('pointermove', function (e) {
      if (!run || !digging) return;
      var p = pointerPos(e);
      var steps = Math.max(1, Math.ceil(Math.hypot(p.gx - lastGX, p.gy - lastGY)));
      for (var i = 1; i <= steps; i++)
        digAt(Math.round(lastGX + (p.gx - lastGX) * i / steps),
              Math.round(lastGY + (p.gy - lastGY) * i / steps));
      lastGX = p.gx; lastGY = p.gy;
      draw();
    });
    function endDig() { digging = false; lastGX = null; lastGY = null; }
    stage.addEventListener('pointerup', endDig);
    stage.addEventListener('pointercancel', endDig);
    function stop() {
      run = false; cancelAnimationFrame(raf);
      if (stopTimer) { clearInterval(stopTimer); stopTimer = null; }
      endDig();
    }
    onStop(stop);
    head.btn.onclick = function () {
      stop();
      canvas.width = stage.clientWidth; canvas.height = stage.clientHeight;
      newLayout();
      run = true; timeLeft = 60; timeEl.textContent = 60;
      msg.textContent = '滑动挖土开渠，把水引到浴缸！灰色岩石挖不动🪨';
      head.btn.textContent = '换一局';
      last = performance.now(); raf = requestAnimationFrame(loop);
      stopTimer = setInterval(function () {
        timeLeft--; timeEl.textContent = Math.max(0, timeLeft);
        if (timeLeft <= 0) endGame('时间到');
      }, 1000);
    };
    /* 每次进入全屏页换新随机布局（预览态，未开始不计时） */
    try {
      new MutationObserver(function () {
        if (panel.classList.contains('on') && !run) {
          canvas.width = stage.clientWidth || 360;
          canvas.height = stage.clientHeight || 560;
          newLayout();
          msg.textContent = '手指滑动挖土，把水引到小熊浴缸里🛁 点「开始挖」开始';
          head.btn.textContent = '开始挖';
        }
      }).observe(panel, { attributes: true, attributeFilter: ['class'] });
    } catch (e) {}
    newLayout();
  }

  /* ---------- 5 切团子 ----------
     Canvas slicing engine adapted from aa-ayushadhikari/fruitninja
     (MIT License, https://github.com/aa-ayushadhikari/fruitninja):
     Fruit / FruitSlice / Particle / ComboSplash structure, rethemed to
     this site's foods; bitter melon acts as the bomb (-3, game continues).
     Copyright (c) aa-ayushadhikari. MIT: permission is granted, free of
     charge, to use, copy, modify and distribute this software, provided
     this copyright and permission notice are included. The software is
     provided "as is", without warranty of any kind. */
  function gameSlice(panel) {
    var head = bar('分数 <b>0</b>　时间 <b>30</b>s');
    var scoreEl = head.bar.querySelectorAll('b')[0], timeEl = head.bar.querySelectorAll('b')[1];
    var stage = el('div', 'pg-stage', '<canvas class="pg-ninja"></canvas>');
    var canvas = stage.querySelector('.pg-ninja'), ctx = canvas.getContext('2d');
    var msg = el('div', 'pg-msg', '手指滑动切飞起来的团子，别切苦瓜🥒');
    panel.appendChild(head.bar); panel.appendChild(stage); panel.appendChild(msg);
    var FOODS = [
      { emoji: '🍡', juice: ['#f6a8c1', '#ffffff', '#a8d8a8'] },
      { emoji: '🍮', juice: ['#f7c873', '#fff3d6', '#e8a33d'] },
      { emoji: '🍓', juice: ['#e84a5f', '#ffb3c1', '#7bc47f'] },
      { emoji: '🍊', juice: ['#f59e42', '#ffd9a0', '#7bc47f'] },
      { emoji: '🍯', juice: ['#f2b33d', '#ffe6b0', '#d98a1f'] }
    ];
    var BOMB = { emoji: '🥒', juice: ['#5da85f', '#a8d8a8', '#3d7a40'] };
    var GRAV = 0.0016, run = false, score = 0, last = 0, spawn = 0, stopTimer = null;
    var fruits = [], slices = [], particles = [], splashes = [], trail = [];
    var lastCutAt = 0, combo = 0, lastPX = null, lastPY = null;
    var emojiCache = {};
    function emojiCanvas(emoji, size) {
      var key = emoji + size;
      if (!emojiCache[key]) {
        var c = document.createElement('canvas'); c.width = c.height = size * 2;
        var g = c.getContext('2d');
        g.font = size + 'px serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(emoji, size, size + 2);
        emojiCache[key] = c;
      }
      return emojiCache[key];
    }
    function Fruit(x, y, vx, vy, food, bad) {
      this.x = x; this.y = y; this.vx = vx; this.vy = vy;
      this.food = food; this.bad = bad; this.radius = 34;
      this.rotation = Math.random() * 0.6 - 0.3;
      this.rotationSpeed = (Math.random() - 0.5) * 0.004;
      this.sliced = false;
    }
    Fruit.prototype.update = function (dt) {
      this.vy += GRAV * dt; this.x += this.vx * dt; this.y += this.vy * dt;
      this.rotation += this.rotationSpeed * dt;
    };
    Fruit.prototype.render = function (g) {
      var size = this.radius * 2, off = emojiCanvas(this.food.emoji, size);
      g.save(); g.translate(this.x, this.y); g.rotate(this.rotation);
      g.drawImage(off, -size, -size, size * 2, size * 2); g.restore();
    };
    function FruitSlice(fruit, half) {
      this.x = fruit.x; this.y = fruit.y; this.emoji = fruit.food.emoji;
      this.half = half; this.size = fruit.radius * 2;
      this.vx = fruit.vx + (half === 'left' ? -1 : 1) * (0.10 + Math.random() * 0.10);
      this.vy = fruit.vy * 0.6 - 0.10 - Math.random() * 0.06;
      this.rotation = fruit.rotation;
      this.rotationSpeed = fruit.rotationSpeed + (half === 'left' ? -1 : 1) * (0.004 + Math.random() * 0.005);
      this.life = 1;
    }
    FruitSlice.prototype.update = function (dt) {
      this.vy += GRAV * dt; this.x += this.vx * dt; this.y += this.vy * dt;
      this.rotation += this.rotationSpeed * dt; this.life -= dt / 1400;
    };
    FruitSlice.prototype.render = function (g) {
      if (this.life <= 0) return;
      var off = emojiCanvas(this.emoji, this.size), w = off.width, h = off.height;
      g.save(); g.globalAlpha = Math.min(1, this.life * 1.6);
      g.translate(this.x, this.y); g.rotate(this.rotation);
      g.beginPath();
      if (this.half === 'left') g.rect(-this.size, -this.size, this.size, this.size * 2);
      else g.rect(0, -this.size, this.size, this.size * 2);
      g.clip();
      g.drawImage(off, -this.size, -this.size, this.size * 2, this.size * 2);
      g.restore();
    };
    function Particle(x, y, color) {
      var a = Math.random() * Math.PI * 2, sp = 0.08 + Math.random() * 0.34;
      this.x = x; this.y = y; this.vx = Math.cos(a) * sp; this.vy = Math.sin(a) * sp - 0.14;
      this.r = 2 + Math.random() * 4; this.color = color; this.life = 1;
    }
    Particle.prototype.update = function (dt) {
      this.vy += 0.0013 * dt; this.x += this.vx * dt; this.y += this.vy * dt; this.life -= dt / 700;
    };
    Particle.prototype.render = function (g) {
      if (this.life <= 0) return;
      g.globalAlpha = Math.max(0, this.life); g.fillStyle = this.color;
      g.beginPath(); g.arc(this.x, this.y, this.r, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
    };
    function ComboSplash(text, x, y) { this.text = text; this.x = x; this.y = y; this.life = 1; }
    ComboSplash.prototype.update = function (dt) { this.y -= 0.045 * dt; this.life -= dt / 950; };
    ComboSplash.prototype.render = function (g) {
      if (this.life <= 0) return;
      g.save(); g.globalAlpha = Math.min(1, this.life * 1.8);
      g.font = '800 30px system-ui, sans-serif'; g.textAlign = 'center';
      g.lineWidth = 5; g.strokeStyle = 'rgba(255,255,255,0.9)';
      g.strokeText(this.text, this.x, this.y);
      g.fillStyle = '#e8873a'; g.fillText(this.text, this.x, this.y);
      g.restore();
    };
    function burst(fruit) {
      var n = fruit.bad ? 22 : 16;
      for (var i = 0; i < n; i++)
        particles.push(new Particle(fruit.x, fruit.y, fruit.food.juice[i % fruit.food.juice.length]));
      if (particles.length > 240) particles.splice(0, particles.length - 240);
    }
    function spawnFruit() {
      var W = canvas.width, H = canvas.height;
      var bad = Math.random() < 0.18;
      var x = W * (0.15 + Math.random() * 0.7);
      var vx = (W / 2 - x) / H * (0.10 + Math.random() * 0.10);
      var vy = -(0.95 + Math.random() * 0.25) * Math.sqrt(Math.max(0.6, H / 640));
      fruits.push(new Fruit(x, H + 50, vx, vy, bad ? BOMB : FOODS[(Math.random() * FOODS.length) | 0], bad));
    }
    function loop(ts) {
      if (!run) return;
      var dt = Math.min(50, ts - last); last = ts; spawn -= dt;
      if (spawn <= 0) {
        spawn = 620 + Math.random() * 350;
        spawnFruit();
        if (Math.random() < 0.35) spawnFruit();
      }
      fruits = fruits.filter(function (f) {
        f.update(dt);
        return f.y < canvas.height + 90;
      });
      slices = slices.filter(function (s) { s.update(dt); return s.life > 0 && s.y < canvas.height + 90; });
      particles = particles.filter(function (p) { p.update(dt); return p.life > 0; });
      splashes = splashes.filter(function (s) { s.update(dt); return s.life > 0; });
      var now = performance.now();
      trail = trail.filter(function (p) { return now - p.t < 130; });
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      fruits.forEach(function (f) { f.render(ctx); });
      slices.forEach(function (s) { s.render(ctx); });
      particles.forEach(function (p) { p.render(ctx); });
      if (trail.length > 1) {
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        for (var i = 1; i < trail.length; i++) {
          var f = i / trail.length;
          ctx.strokeStyle = 'rgba(255,255,255,' + (0.15 + 0.8 * f).toFixed(2) + ')';
          ctx.lineWidth = 1 + 7 * f;
          ctx.beginPath(); ctx.moveTo(trail[i - 1].x, trail[i - 1].y);
          ctx.lineTo(trail[i].x, trail[i].y); ctx.stroke();
        }
      }
      splashes.forEach(function (s) { s.render(ctx); });
      requestAnimationFrame(loop);
    }
    stage.addEventListener('pointermove', function (e) {
      if (!run) return;
      var r = stage.getBoundingClientRect();
      var px = (e.clientX - r.left) * canvas.width / r.width;
      var py = (e.clientY - r.top) * canvas.height / r.height;
      trail.push({ x: px, y: py, t: performance.now() });
      if (trail.length > 22) trail.shift();
      var speed = (lastPX === null) ? 0 : Math.hypot(px - lastPX, py - lastPY);
      lastPX = px; lastPY = py;
      if (speed < 3) return;
      fruits.forEach(function (f) {
        if (!f.sliced && Math.hypot(f.x - px, f.y - py) < f.radius + 14) {
          f.sliced = true;
          var now = performance.now();
          combo = (now - lastCutAt < 450) ? combo + 1 : 1;
          lastCutAt = now;
          var gain = f.bad ? -3 : 2;
          if (!f.bad && combo >= 3) {
            gain += combo - 1;
            splashes.push(new ComboSplash(combo + ' 连切！+' + (combo - 1), f.x, Math.max(46, f.y - 56)));
          }
          score += gain; scoreEl.textContent = score;
          slices.push(new FruitSlice(f, 'left'), new FruitSlice(f, 'right'));
          burst(f);
          if (f.bad) { act('ShakeHead'); msg.textContent = '切到苦瓜啦！-3，绿色汁液溅了一身'; }
        }
      });
      fruits = fruits.filter(function (f) { return !f.sliced; });
    });
    function endPointer() { lastPX = null; lastPY = null; }
    stage.addEventListener('pointerup', endPointer);
    stage.addEventListener('pointercancel', endPointer);
    function stop() {
      run = false; if (stopTimer) stopTimer();
      fruits = []; slices = []; particles = []; splashes = []; trail = []; combo = 0;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    onStop(stop);
    head.btn.onclick = function () {
      stop(); score = 0; scoreEl.textContent = 0; run = true;
      msg.textContent = '手指滑动切飞起来的团子，别切苦瓜🥒';
      canvas.width = stage.clientWidth; canvas.height = stage.clientHeight;
      last = performance.now(); requestAnimationFrame(loop);
      stopTimer = countdown(timeEl, function () { var s = score; stop(); finish('slice', s, msg, '时间到！'); });
    };
  }

  /* ---------- 6 钓鱼 ---------- */
  function gameFish(panel) {
    var head = bar('钓到 <b>0</b> 条', '抛竿');
    var countEl = head.bar.querySelector('b');
    var stage = el('div', 'pg-stage',
      '<div class="pg-big">🐻🎣</div><div class="pg-fishbar"><div class="pg-needle"></div></div>');
    var big = stage.querySelector('.pg-big'), needle = stage.querySelector('.pg-needle');
    var msg = el('div', 'pg-msg', '抛竿后，指针到绿色区时点收杆');
    panel.appendChild(head.bar); panel.appendChild(stage); panel.appendChild(msg);
    var running = false, pos = 0, dir = 1, count = 0, iv = null;
    onStop(function () { running = false; clearInterval(iv); head.btn.textContent = '抛竿'; });
    head.btn.onclick = function () {
      if (!running) {
        running = true; head.btn.textContent = '收杆！';
        big.textContent = '🐻🎣🌊'; msg.textContent = '等指针到绿色区…';
        iv = setInterval(function () {
          pos += dir * 2.2;
          if (pos > 98 || pos < 0) dir *= -1;
          needle.style.left = pos + '%';
        }, 16);
      } else {
        running = false; clearInterval(iv); head.btn.textContent = '抛竿';
        if (pos >= 45 && pos <= 60) {
          count++; countEl.textContent = count;
          big.textContent = '🐻🐟';
          var r = award('fish', 3);
          msg.textContent = '钓到了！熊开心得转圈 🎉' + (r.awarded ? ' 火星 +' + r.awarded + ' ⭐' : (r.note ? '（' + r.note + '）' : ''));
          act('Spin');
        } else if (pos >= 35 && pos <= 70) {
          big.textContent = '🐻💦';
          var r2 = award('fish', 1);
          msg.textContent = '鱼跑了，就差一点…' + (r2.awarded ? '（参与火星 +' + r2.awarded + ' ⭐）' : '');
          act('Comfort');
        } else {
          big.textContent = '🐻🥒';
          award('fish', 0);
          msg.textContent = '钓上来一根苦瓜，熊摇头了';
          act('ShakeHead');
        }
      }
    };
  }

  /* ---------- 7 熊熊翻牌 ---------- */
  function gameMemory(panel) {
    var head = bar('配对 <b>0</b>/4　步数 <b>0</b>', '洗牌');
    var matchEl = head.bar.querySelectorAll('b')[0], stepEl = head.bar.querySelectorAll('b')[1];
    var stage = el('div', 'pg-stage', '<div class="pg-cards"></div>');
    stage.style.touchAction = 'manipulation';
    var cards = stage.firstChild;
    var msg = el('div', 'pg-msg', '翻出两张一样的熊表情');
    panel.appendChild(head.bar); panel.appendChild(stage); panel.appendChild(msg);
    var open = [], matched = 0, steps = 0, lock = false;
    function deal() {
      var faces = ['😊', '😴', '😋', '🤔', '😊', '😴', '😋', '🤔']
        .sort(function () { return Math.random() - 0.5; });
      cards.innerHTML = ''; open = []; matched = 0; steps = 0; lock = false;
      matchEl.textContent = 0; stepEl.textContent = 0;
      msg.textContent = '翻出两张一样的熊表情';
      faces.forEach(function (f) {
        var c = el('div', 'pg-card', '🐾');
        c.dataset.f = f;
        c.onclick = function () {
          if (lock || c.classList.contains('done') || open.indexOf(c) >= 0) return;
          c.textContent = f; open.push(c);
          if (open.length === 2) {
            steps++; stepEl.textContent = steps; lock = true;
            setTimeout(function () {
              if (open[0].dataset.f === open[1].dataset.f) {
                open.forEach(function (x) { x.classList.add('done'); });
                matched++; matchEl.textContent = matched;
                if (matched === 4) {
                  var stars = steps <= 8 ? 5 : steps <= 11 ? 4 : steps <= 14 ? 3 : 2;
                  var r = award('memory', stars);
                  msg.textContent = '全部配对成功！用了 ' + steps + ' 步，熊举奖杯啦 🏆' +
                    (r.awarded ? ' 火星 +' + r.awarded + ' ⭐' : (r.note ? '（' + r.note + '）' : ''));
                  act('Trophy');
                } else { msg.textContent = '配对成功！'; act('Clap'); }
              } else {
                open.forEach(function (x) { x.textContent = '🐾'; });
              }
              open = []; lock = false;
            }, 650);
          }
        };
        cards.appendChild(c);
      });
    }
    head.btn.onclick = deal;
    deal();
  }

  /* ---------- 8 每日抽签 ---------- */
  var FORTUNES = [
    '🌟 大吉<br>宜：刷题、吃糖葫芦<br>忌：熬夜<br>熊说：今天的你闪闪发光',
    '🍀 吉<br>宜：复习错题、早睡<br>忌：空腹刷题<br>熊说：慢慢来，比较快',
    '🍮 中吉<br>宜：吃布丁、听听力<br>忌：纠结一道题太久<br>熊说：甜一下再继续',
    '🌙 小吉<br>宜：散步、喝热水<br>忌：和自己较劲<br>熊说：休息也是努力的一部分',
    '🎁 惊喜签<br>宜：投喂小熊<br>忌：忘记夸自己<br>熊说：你已经很棒啦'
  ];
  function gameFortune(panel) {
    var head = bar('今日运势', '抽一签');
    var stage = el('div', 'pg-stage', '<div class="pg-fortune">🐻<br>点右上角抽一签<br>看看熊今天说什么</div>');
    var box = stage.firstChild;
    var msg = el('div', 'pg-msg', '每天抽一次，奖励火星 +3 ⭐');
    panel.appendChild(head.bar); panel.appendChild(stage); panel.appendChild(msg);
    /* 已抽过则直接显示今日签 */
    try {
      if (window.__petGameFortuneToday) {
        var prev = window.__petGameFortuneToday();
        if (prev) { box.innerHTML = prev; msg.textContent = '这是你今天的签，明天再来抽哦'; head.btn.disabled = true; head.btn.textContent = '已抽过'; }
      }
    } catch (e) {}
    head.btn.onclick = function () {
      head.btn.disabled = true;
      box.innerHTML = '🐻💭<br>熊正在摇签筒…';
      act('Offer');
      setTimeout(function () {
        var text = FORTUNES[(Math.random() * FORTUNES.length) | 0];
        box.innerHTML = text;
        var r = award('fortune', 3);
        try { if (window.__petGameSaveFortune) window.__petGameSaveFortune(text); } catch (e) {}
        msg.textContent = r.awarded ? '奖励火星 +' + r.awarded + ' ⭐，明天再来抽哦'
          : (r.note ? r.note + '，明天再来抽哦' : '明天再来抽哦');
        head.btn.textContent = '已抽过';
        act('Heart');
      }, 700);
    };
  }

  var BUILDERS = [gameCatch, gameWhack, gameShell, gameBath, gameSlice, gameFish, gameMemory, gameFortune];

  function init() {
    if (document.getElementById('petGames')) return true;
    var stage = document.getElementById('petStage');
    if (!stage) return false;
    /* 舞台左下角手柄按钮，与右下投喂盘子对称 */
    var pad = el('button', 'pg-pad',
      '<span class="pg-pad-dish">🎮</span><small>小游戏</small>');
    pad.type = 'button';
    pad.setAttribute('aria-label', '打开小游戏乐园');
    stage.appendChild(pad);
    /* 选择框：只出现八个游戏的框 */
    var backdrop = el('div', 'pg-backdrop');
    var box = el('section', '', '');
    box.id = 'petGames';
    box.setAttribute('aria-label', '轻松熊小游戏乐园');
    box.innerHTML = '<div class="pg-handle"></div>' +
      '<div class="pg-head"><span class="pg-title">🎮 小游戏乐园</span>' +
      '<button type="button" class="pg-close" aria-label="关闭小游戏">✕</button></div>' +
      '<div class="pg-sub">点一个游戏，全屏陪小熊玩 · 每游戏每天前3局有火星奖励，单局最高5星</div>';
    var grid = el('div', 'pg-grid');
    box.appendChild(grid);
    /* 全屏游戏页 */
    var full = el('section', 'pg-full', '');
    full.id = 'petGameFull';
    full.setAttribute('aria-label', '小游戏全屏页');
    full.innerHTML = '<div class="pg-full-head">' +
      '<button type="button" class="pg-back">‹ 返回</button>' +
      '<span class="pg-full-title"></span>' +
      '<button type="button" class="pg-close" aria-label="关闭游戏">✕</button></div>';
    var panelsWrap = el('div', 'pg-panels');
    full.appendChild(panelsWrap);
    var fullTitle = full.querySelector('.pg-full-title');
    var panels = [];
    GAMES.forEach(function (g, i) {
      var p = el('div', 'pg-panel');
      panelsWrap.appendChild(p);
      panels.push(p);
      BUILDERS[i](p);
    });
    GAMES.forEach(function (g, i) {
      var b = el('button', '',
        '<span class="pg-ico">' + g[1] + '</span><span class="pg-name">' + g[2] + '</span>');
      b.type = 'button';
      b.onclick = function () {
        stopAll();
        fullTitle.textContent = g[1] + ' ' + g[2];
        panels.forEach(function (p, j) { p.classList.toggle('on', i === j); });
        full.classList.add('open');
      };
      grid.appendChild(b);
    });
    document.body.appendChild(backdrop);
    document.body.appendChild(box);
    document.body.appendChild(full);
    function openDrawer() {
      backdrop.classList.add('open');
      box.classList.add('open');
      act('Wave');
    }
    function closeAll() {
      stopAll();
      full.classList.remove('open');
      backdrop.classList.remove('open');
      box.classList.remove('open');
    }
    function backToGrid() {
      stopAll();
      full.classList.remove('open');
    }
    pad.onclick = openDrawer;
    backdrop.onclick = closeAll;
    box.querySelector('.pg-close').onclick = closeAll;
    full.querySelector('.pg-close').onclick = closeAll;
    full.querySelector('.pg-back').onclick = backToGrid;
    return true;
  }
  if (!init()) {
    var tries = 0;
    var iv = setInterval(function () {
      if (init() || ++tries > 40) clearInterval(iv);
    }, 300);
  }
})();
