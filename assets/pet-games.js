/* 小游戏乐园：8 个轻松熊小游戏 v102
   奖励走 enhance.js 暴露的 __petGameAward（每游戏每天前3局、单局上限5星、抽签每天1次3星、游客不发） */
(function () {
  'use strict';
  var GAMES = [
    ['catch', '🍡', '接糖葫芦'], ['whack', '🐻', '戳熊大作战'],
    ['shell', '🥤', '三杯藏糖葫芦'], ['bubble', '🫧', '泡泡戳戳'],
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

  /* ---------- 4 泡泡戳戳 ---------- */
  function gameBubble(panel) {
    var head = bar('分数 <b>0</b>　时间 <b>30</b>s');
    var scoreEl = head.bar.querySelectorAll('b')[0], timeEl = head.bar.querySelectorAll('b')[1];
    var stage = el('div', 'pg-stage');
    var msg = el('div', 'pg-msg', '点破上升的泡泡，带星星⭐的 3 分');
    panel.appendChild(head.bar); panel.appendChild(stage); panel.appendChild(msg);
    var bubs = [], run = false, score = 0, last = 0, spawn = 0, stopTimer = null;
    function loop(ts) {
      if (!run) return;
      var dt = Math.min(50, ts - last); last = ts; spawn -= dt;
      if (spawn <= 0) {
        spawn = 520;
        var star = Math.random() < 0.2;
        var b = el('div', 'pg-bubble', star ? '⭐' : '');
        var o = { el: b, x: 8 + Math.random() * 84, y: stage.clientHeight + 10, v: 0.11 + Math.random() * 0.1, p: star ? 3 : 1 };
        b.onclick = function () {
          score += o.p; scoreEl.textContent = score;
          b.remove(); bubs = bubs.filter(function (x) { return x !== o; });
        };
        stage.appendChild(b); bubs.push(o);
      }
      bubs = bubs.filter(function (o) {
        o.y -= o.v * dt; o.el.style.left = o.x + '%'; o.el.style.top = o.y + 'px';
        if (o.y < -60) { o.el.remove(); return false; }
        return true;
      });
      requestAnimationFrame(loop);
    }
    function stop() { run = false; if (stopTimer) stopTimer(); bubs.forEach(function (o) { o.el.remove(); }); bubs = []; }
    onStop(stop);
    head.btn.onclick = function () {
      stop(); score = 0; scoreEl.textContent = 0; run = true;
      last = performance.now(); requestAnimationFrame(loop);
      stopTimer = countdown(timeEl, function () { var s = score; stop(); finish('bubble', s, msg, '时间到！'); });
    };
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

  var BUILDERS = [gameCatch, gameWhack, gameShell, gameBubble, gameSlice, gameFish, gameMemory, gameFortune];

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
