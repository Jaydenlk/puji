/* SoulSqueeze · 蜕变 + 反馈层（evolve.js）
 * 「一团情绪球 → 越捏越长出萌点 → 蜕变成一只 Q 版小生物」。
 * 纯通过 app.js 暴露的事件 seam（SS.onDeform/onPress/onRelease/onReset + SS.state + SS.ding）消费，零侵入。
 * 四层即时反馈：① 爆浆粒子/光晕 juice ② 实时解读飘字 ③ 成形度进度→萌点渐显 ④ 成形高潮。
 * 不改几何：萌点是贴球的 2.5D SVG 覆盖层（沿用 .face 的覆盖层套路），随呼吸/Duang 一起动。
 */
(function () {
  'use strict';
  var SS = window.SS;
  var stage = document.getElementById('stage');
  if (!SS || !SS.state || !stage) { console.warn('[蜕变] SS / #stage 未就绪，模块未启用'); return; }
  var S = SS.state;

  function now() { return performance.now(); }
  function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
  var reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  function hex(c) { return '#' + ('000000' + (c >>> 0).toString(16)).slice(-6); }
  function accent() { var m = SS.mood && SS.mood(); return hex(m ? m.color : 0xa99ce0); }

  // 心情 → Q 版原型（软引导：心情只决定「容易长成哪种萌」，不规定你捏出的形状）。
  // 约定：app.js 的每个 MOODS 心情都应在此有一条；缺失则优雅回落「内耗」。
  var ARCH = {
    '内耗': { eye: 'sleepy', ear: 'round' }, 'emo': { eye: 'sleepy', ear: 'droop' },
    '焦虑': { eye: 'open', ear: 'rabbit' }, '疲惫': { eye: 'sleepy', ear: 'droop' },
    '平静': { eye: 'open', ear: 'round' }, '开心': { eye: 'happy', ear: 'round' },
    '麻了': { eye: 'sleepy', ear: 'round' }, '委屈': { eye: 'open', ear: 'round' }
  };
  function arch() { return ARCH[S.mood] || ARCH['内耗']; }

  // ---------- DOM：成形度进度条 ----------
  var meter = document.createElement('div'); meter.id = 'ev-meter'; meter.className = 'ev-meter';
  meter.innerHTML =
    '<span class="ev-meter-label">成形度</span>' +
    '<span class="ev-meter-track"><i class="ev-meter-fill"></i>' +
    '<u style="left:18%"></u><u style="left:40%"></u><u style="left:62%"></u><u style="left:82%"></u></span>';
  stage.appendChild(meter);
  var meterFill = meter.querySelector('.ev-meter-fill');
  var meterLabel = meter.querySelector('.ev-meter-label');

  // ---------- DOM：贴球的 Q 版生物（SVG 覆盖层）----------
  var creature = document.createElement('div'); creature.id = 'ev-creature'; creature.className = 'ev-creature';
  creature.innerHTML =
    '<svg viewBox="0 0 100 100" aria-hidden="true">' +
      '<g class="ev-ears">' +
        '<ellipse class="ev-ear ev-ear-l" cx="32" cy="10" rx="8.5" ry="15"/>' +
        '<ellipse class="ev-ear ev-ear-r" cx="68" cy="10" rx="8.5" ry="15"/>' +
      '</g>' +
      '<g class="ev-blush"><ellipse cx="30" cy="59" rx="6" ry="3.6"/><ellipse cx="70" cy="59" rx="6" ry="3.6"/></g>' +
      '<g class="ev-eyes">' +
        '<g class="ev-eye-open">' +
          '<circle cx="38" cy="49" r="7.2" fill="#fff"/><circle cx="62" cy="49" r="7.2" fill="#fff"/>' +
          '<circle cx="39" cy="50.5" r="3.9" fill="#403a33"/><circle cx="63" cy="50.5" r="3.9" fill="#403a33"/>' +
          '<circle cx="37.4" cy="48.6" r="1.5" fill="#fff"/><circle cx="61.4" cy="48.6" r="1.5" fill="#fff"/>' +
        '</g>' +
        '<path class="ev-eye-happy" d="M31,50 Q38,43 45,50 M55,50 Q62,43 69,50"/>' +
        '<path class="ev-eye-sleepy" d="M32,49 Q38,53 44,49 M56,49 Q62,53 68,49"/>' +
      '</g>' +
      '<g class="ev-mouth">' +
        '<path class="ev-m ev-m-smile" d="M43,63 Q50,69 57,63"/>' +
        '<path class="ev-m ev-m-happy" d="M40,62 Q50,73 60,62"/>' +
        '<path class="ev-m ev-m-squish" d="M43,65 q3,4 7,0 q4,-4 7,0"/>' +
        '<ellipse class="ev-m ev-m-o" cx="50" cy="66" rx="4.2" ry="5.2"/>' +
      '</g>' +
      '<g class="ev-sparkles">' +
        '<path style="--d:0s" d="M20,30 l1.6,4 4,1.6 -4,1.6 -1.6,4 -1.6,-4 -4,-1.6 4,-1.6Z"/>' +
        '<path style="--d:.3s" d="M81,26 l1.3,3.3 3.3,1.3 -3.3,1.3 -1.3,3.3 -1.3,-3.3 -3.3,-1.3 3.3,-1.3Z"/>' +
        '<path style="--d:.6s" d="M76,71 l1.3,3.3 3.3,1.3 -3.3,1.3 -1.3,3.3 -1.3,-3.3 -3.3,-1.3 3.3,-1.3Z"/>' +
        '<path style="--d:.9s" d="M22,69 l1.3,3.3 3.3,1.3 -3.3,1.3 -1.3,3.3 -1.3,-3.3 -3.3,-1.3 3.3,-1.3Z"/>' +
      '</g>' +
    '</svg>';
  stage.appendChild(creature);

  // ---------- DOM：实时解读飘字 ----------
  var cap = document.createElement('div'); cap.id = 'ev-caption'; cap.className = 'ev-caption';
  stage.appendChild(cap);

  var faceEl = document.getElementById('face');
  var genBtn = document.getElementById('genBtn');          // 缓存（settle / reset 都用）

  // ---------- 状态 ----------
  var ev = { progress: 0, tier: 0, settled: false, lastCapT: 0, lastNudgeT: 0, lastJuiceT: 0 };
  var TIERS = [0.18, 0.40, 0.62, 0.82];                    // tier 1..4 阈值：眼/嘴 → 耳 → 腮红 → 星光
  var lastMood = S.mood, accentColor = accent();           // 缓存主色，避免每次 deform 重算
  var posCx = NaN, posCy = NaN, posR = NaN, lastMeterW = -1; // 贴球定位 / 进度条脏检查

  // ---------- 粒子 / 光晕（爆浆 juice）----------
  function pxFromN(xN, yN) { return { x: (xN * 0.5 + 0.5) * stage.clientWidth, y: (-yN * 0.5 + 0.5) * stage.clientHeight }; }
  function spray(x, y, color, n) {
    for (var i = 0; i < n; i++) {
      var d = document.createElement('i'), a = Math.random() * 6.283, dist = 16 + Math.random() * 32;
      d.className = 'ev-particle';
      d.style.left = x + 'px'; d.style.top = y + 'px'; d.style.background = color;
      d.style.setProperty('--dx', (Math.cos(a) * dist).toFixed(1) + 'px');
      d.style.setProperty('--dy', (Math.sin(a) * dist).toFixed(1) + 'px');
      d.style.setProperty('--sz', (5 + Math.random() * 7).toFixed(1) + 'px');
      stage.appendChild(d);
      d.addEventListener('animationend', function () { this.remove(); });
    }
  }
  function glow(x, y, color) {
    var g = document.createElement('i'); g.className = 'ev-glow';
    g.style.left = x + 'px'; g.style.top = y + 'px';
    g.style.background = 'radial-gradient(circle,' + color + 'cc,transparent 70%)';
    stage.appendChild(g);
    g.addEventListener('animationend', function () { this.remove(); });
  }

  // ---------- 飘字 ----------
  function say(msg, ttl) {
    if (!msg) { cap.classList.remove('show'); return; }
    cap.textContent = msg; cap.classList.add('show'); ev.lastCapT = now();
    clearTimeout(say._t); say._t = setTimeout(function () { cap.classList.remove('show'); }, ttl || 1600);
  }
  function liveCaption(d) {
    if (now() - ev.lastCapT < 1500) return;                 // 让位给阈值/成形的关键飘字
    var msg = d.mode === 'pull' ? '被你拉长了～'
      : d.speed > 14 ? pick(['用力哦…在发泄什么?', '它全替你接住了'])
      : d.speed < 5 ? pick(['轻轻的，它很享受…', '慢慢来，不急'])
      : '继续捏，它在慢慢成形…';
    say(msg, 1500);
  }
  var TIER_CAP = { 1: '咦…它睁开眼了 👀', 2: '噗——耳朵冒出来了!', 3: '它有点不好意思地红了脸', 4: '就快成形了 ✨' };

  // ---------- 萌点风格 / 表情 / 揭示（统一走 classList，无字符串拼接/正则）----------
  var ARCH_EYE = ['arch-eye-open', 'arch-eye-happy', 'arch-eye-sleepy'];
  var ARCH_EAR = ['arch-ear-rabbit', 'arch-ear-round', 'arch-ear-droop'];
  var EXPRS = ['expr-smile', 'expr-happy', 'expr-squish', 'expr-o'];
  function rmAll(list) { for (var i = 0; i < list.length; i++) creature.classList.remove(list[i]); }
  function applyArch() {                                    // 只动「心情相关」的类，tier/expr/settled 由各自函数管
    var a = arch(); accentColor = accent();
    creature.style.setProperty('--acc', accentColor);
    rmAll(ARCH_EYE); rmAll(ARCH_EAR);
    creature.classList.add('arch-eye-' + a.eye, 'arch-ear-' + a.ear);
    // 选了自带 3D 几何耳的小动物基底时，隐藏这层 2.5D SVG 耳，避免双耳重叠
    creature.classList.toggle('no-svg-ears', /^(rabbit|cat|bear|frog)$/.test(S.shape));
    lastMood = S.mood;
  }
  function expr(name) { rmAll(EXPRS); creature.classList.add('expr-' + name); }
  function setTier(t) {
    creature.classList.remove('t1', 't2', 't3', 't4');
    for (var i = 1; i <= t; i++) creature.classList.add('t' + i);
    creature.classList.toggle('show', t >= 1);
    if (faceEl) faceEl.style.opacity = t >= 1 ? '0' : '';   // 萌点接管后隐去文字脸，避免双重眼睛
  }

  // ---------- 进度 / 蜕变推进 ----------
  function bump() {
    var c = 0; for (var i = 0; i < TIERS.length; i++) if (ev.progress >= TIERS[i]) c = i + 1;
    if (c !== ev.tier) {                                    // ev.tier = 已应用的层级，用于「升层」边沿检测
      var up = c > ev.tier; ev.tier = c; setTier(c);
      if (up) { say(TIER_CAP[c] || '', 1900); if (SS.ding) SS.ding(520, 760, 0.09); }
    }
    if (ev.progress >= 1 && !ev.settled) settle();
  }
  function settle() {
    ev.settled = true; creature.classList.add('settled'); expr('happy');
    say('「它」成形了 —— 这就是此刻的你', 2600);
    meter.classList.add('done'); meterLabel.textContent = '成形！';
    if (genBtn) genBtn.classList.add('ev-pulse');
    if (SS.ding) SS.ding(660, 990, 0.13);
  }
  function renderMeter() {
    var w = Math.round(ev.progress * 1000) / 10;           // 0.1% 精度，宽度没变就不写 DOM
    if (w === lastMeterW) return; lastMeterW = w;
    meterFill.style.width = w + '%';
  }

  // ---------- 事件 seam ----------
  SS.onDeform(function (d) {
    if (lastMood !== S.mood) applyArch();                  // 心情切换 → 换萌点风格/主色
    var t = now();
    if (!reduceMotion && t - ev.lastJuiceT > 36) {         // juice 始终响应（含上色）；减动模式不喷粒子
      ev.lastJuiceT = t; var p = pxFromN(d.xN, d.yN);
      spray(p.x, p.y, accentColor, 3); glow(p.x, p.y, accentColor);
    }
    if (d.mode === 'paint') return;                        // 🎨 上色不是塑形：喷点粒子即可，不推进成形度
    ev.progress = Math.min(1, ev.progress + 0.003 + Math.min(d.speed, 30) * 0.00022);
    expr(d.mode === 'pull' ? 'o' : (d.speed > 12 ? 'squish' : 'smile'));
    bump();
    liveCaption(d);
    renderMeter();
  });
  SS.onRelease(function () { expr(ev.settled ? 'happy' : 'smile'); });
  SS.onReset(function () {
    ev.progress = 0; ev.tier = 0; ev.settled = false; lastMood = S.mood;
    creature.classList.remove('settled'); setTier(0); expr('smile'); renderMeter();
    meter.classList.remove('done'); meterLabel.textContent = '成形度'; say('', 0);
    applyArch();                                          // 换基底/重置时同步萌点风格 + 「自带3D耳的动物基底隐藏SVG耳」
    if (genBtn) genBtn.classList.remove('ev-pulse');
  });

  // ---------- 贴球定位 + idle 轻推（自有轻量 RAF；位置脏检查，基本只在 resize 写布局）----------
  var NUDGE = ['它在等你继续呢…', '再捏几下，它快有模样了', '别停，就快成形啦'];
  function frame() {
    requestAnimationFrame(frame);
    var b = S.ballScreen;
    if (b.cx !== posCx || b.cy !== posCy || b.r !== posR) {
      posCx = b.cx; posCy = b.cy; posR = b.r;
      var dia = Math.max(b.r * 2, 24);
      creature.style.left = b.cx + 'px'; creature.style.top = b.cy + 'px';
      creature.style.width = dia + 'px'; creature.style.height = dia + 'px';
    }
    if (ev.progress > 0 && ev.progress < 1 && !S.pressing &&
        now() - S.lastInteract > 2600 && now() - ev.lastNudgeT > 4200) {
      ev.lastNudgeT = now(); say(pick(NUDGE), 1800);
    }
  }

  applyArch(); expr('smile'); setTier(0); renderMeter(); frame();
  window.EVOLVE = { state: ev, tiers: TIERS, _settle: settle };   // 调试/E2E 钩子
})();
