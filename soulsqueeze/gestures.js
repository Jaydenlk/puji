/* SoulSqueeze · 手势识别控制 模块（双手 + 手势词汇）
 * 摄像头 + MediaPipe Hands（maxNumHands:2）→ 每只手食指尖/拇指尖 One-Euro 去抖。
 * 手势词汇（逐手判定）：👌捏=塑形（经多触点 seam SS.begin/kneadAt/end，双手可同时捏）；
 *   🖐张掌(持握~380ms)=打开 🧰 工具面板(SS.toggleToolPanel)，面板开时「光标悬停高亮 + 捏=选中工具」；✌️剪刀手(食指+中指伸、小指收)=旋转模型(SS.rotate)，与捏/张掌位于不同手势空间、不冲突。
 *   指针带鼠标式加速度：手移得快、光标走得远（够角落/工具），慢移精修。无摄像头优雅降级；GEST.feed(mockResults) 可注入关键点做无相机测试。
 */
(function () {
  'use strict';

  var video = document.getElementById('webcam');
  var toggleBtn = document.getElementById('gestureBtn');
  var statusEl = document.getElementById('gesture-status');
  var preview = document.getElementById('gesture-preview');
  var stage = document.getElementById('stage');
  if (!video || !toggleBtn) { console.warn('[手势] 缺少 #webcam 或 #gestureBtn，模块未启用'); return; }

  // ---------- One-Euro 自适应低通滤波器（静止去抖、运动不滞后）----------
  function LowPass() { this.s = null; }
  LowPass.prototype.filter = function (x, a) { this.s = this.s === null ? x : a * x + (1 - a) * this.s; return this.s; };
  function alpha(cutoff, dt) { var tau = 1 / (2 * Math.PI * cutoff); return 1 / (1 + tau / dt); }
  function OneEuro(minCutoff, beta, dcutoff) {
    this.minCutoff = minCutoff; this.beta = beta; this.dcutoff = dcutoff || 1;
    this.xf = new LowPass(); this.dxf = new LowPass(); this.lastT = null; this.lastX = 0;
  }
  OneEuro.prototype.filter = function (x, t) {
    if (this.lastT === null) { this.lastT = t; this.lastX = x; return this.xf.filter(x, 1); }
    var dt = Math.max((t - this.lastT) / 1000, 1e-3); this.lastT = t;
    var dx = (x - this.lastX) / dt; this.lastX = x;
    var edx = this.dxf.filter(dx, alpha(this.dcutoff, dt));
    return this.xf.filter(x, alpha(this.minCutoff + this.beta * Math.abs(edx), dt));
  };
  OneEuro.prototype.reset = function () { this.lastT = null; this.xf.s = null; this.dxf.s = null; };

  var PINCH_ON = 40, PINCH_OFF = 60;               // 捏合像素阈值（拇指尖↔食指尖；带迟滞防误触）
  var RELEASE_GUARD = 450;                         // 松捏后宽限 ms：自然张手不误触开面板/握拳
  var GAIN_SPD_THRESH = 3;                         // 低于此速度不加速（≈慢移精修区）
  var GAIN_SLOPE = 0.06;                           // 加速斜率：速度每超出阈值 1 单位增益 +0.06
  var GAIN_CAP = 2.4;                              // 增益上限：最大倍率 = 1 + 2.4 = 3.4×（够角落）
  var ROT_HOLD = 60;                              // ✌️ 剪刀手持握达此 ms(≈2帧) 才开始旋转（滤掉切换姿势的单帧噪声）
  var state = { on: false, hands: null, raf: 0, busy: false, lastLog: 0 };
  var HANDS = {};                                  // 每只手独立：滤波器 / 捏合态 / 光标 / 上一帧位置（键=手别 Left/Right）

  function newHand() {
    return {
      F: { ix: new OneEuro(1.4, 0.012), iy: new OneEuro(1.4, 0.012), tx: new OneEuro(1.4, 0.012), ty: new OneEuro(1.4, 0.012) },
      pinching: false, panelPick: false, hovered: null, cursor: makeCursor(), lastXN: 0, lastYN: 0, lastT: 0,
      cInit: false, cx: 0, cy: 0, lastRawX: 0, lastRawY: 0,   // 🖱️ 加速光标：虚拟位置 + 上一帧原始手位
      rotInit: false, rotLastX: 0, rotLastY: 0, rotPoseStart: 0, // ✌️ 旋转：上一帧原始手位 + 剪刀手持握起点
      palmStart: 0, palmFired: false, releaseGuardUntil: 0   // 🖐 张掌持握 ~380ms 打开工具面板；刚松捏后 450ms 宽限不判姿势
    };
  }
  function getHand(key) { return HANDS[key] || (HANDS[key] = newHand()); }
  function resetHandFilters(h) { h.F.ix.reset(); h.F.iy.reset(); h.F.tx.reset(); h.F.ty.reset(); h.lastT = 0; }
  function ready() { return window.SS && SS.begin && SS.kneadAt && SS.end; }

  // ---------- 手势处理（纯函数，mock 可直接注入；逐手处理）----------
  function onResults(res) {
    var lm = res && res.multiHandLandmarks, hd = res && res.multiHandedness;
    if (!lm || !lm.length) { releaseAll(); setStatus('没看到手 ✋'); return; }
    var seen = {}, pinch = 0;
    for (var i = 0; i < lm.length; i++) {
      var key = (hd && hd[i] && hd[i].label) ? hd[i].label : ('H' + i);
      if (seen[key]) key = key + '#' + i;             // 同帧重复手别 → 加后缀，避免互相覆盖
      seen[key] = true; processHand(key, lm[i]);
      if (HANDS[key] && HANDS[key].pinching) pinch++;
    }
    for (var k in HANDS) if (HANDS.hasOwnProperty(k) && !seen[k]) releaseHand(k);   // 这帧没出现的手 → 收手
    if (window.SS && SS.toolPanelOpen && SS.toolPanelOpen()) setStatus('🧰 工具面板已开 · 光标悬停工具、捏一下选中');
    else { clearHover(); setStatus(pinch ? (pinch >= 2 ? '双手一起捏 🤏🤏' : '捏住了 🤏')
                    : '就绪 · 捏=塑形 ｜ 🖐=工具面板 ｜ ✌️=旋转模型'); }
  }

  function clamp1(v) { return v < -1 ? -1 : v > 1 ? 1 : v; }

  function processHand(key, hand) {
    var h = getHand(key);
    var idx = hand[8], thb = hand[4];               // INDEX_FINGER_TIP / THUMB_TIP
    if (!idx || !thb) return;                        // 单帧丢关键点不当收手；真消失时由 onResults 的 unseen 清理
    var vw = video.videoWidth || 640, vh = video.videoHeight || 480, t = performance.now();
    var ipx = h.F.ix.filter((1 - idx.x) * vw, t), ipy = h.F.iy.filter(idx.y * vh, t);   // x 镜像，与预览一致
    var tpx = h.F.tx.filter((1 - thb.x) * vw, t), tpy = h.F.ty.filter(thb.y * vh, t);
    if (t - state.lastLog > 100) {                  // 控制台实时打印（throttle，含手别）
      state.lastLog = t;
      console.log('[手势][' + key + '] INDEX_TIP (' + ipx.toFixed(0) + ', ' + ipy.toFixed(0) + ')  THUMB_TIP (' + tpx.toFixed(0) + ', ' + tpy.toFixed(0) + ')');
    }
    var d = Math.hypot(ipx - tpx, (ipy - tpy) * vw / vh);  // 拇指尖↔食指尖距离：y 按 x 的像素尺度归一 → 捏合距离不随手朝向变化（竖向捏≈横向捏，修「换个朝向就误判」）
    var rawX = (ipx + tpx) / 2 / vw * 2 - 1, rawY = -((ipy + tpy) / 2 / vh * 2 - 1);   // 手在画面里的绝对位置 → NDC
    var spd = handSpeed(h, rawX, rawY, t);             // 设备无关速度（也喂给形变力度）
    // 🖱️ 鼠标式指针加速：光标按「相对位移 × 速度增益」走 —— 慢移≈1:1 精修，快移最多≈3.4× 够得着角落/工具
    if (h.cInit) {
      var gain = 1 + Math.min(Math.max(spd - GAIN_SPD_THRESH, 0) * GAIN_SLOPE, GAIN_CAP);
      h.cx = clamp1(h.cx + (rawX - h.lastRawX) * gain);
      h.cy = clamp1(h.cy + (rawY - h.lastRawY) * gain);
    } else { h.cx = rawX; h.cy = rawY; h.cInit = true; }
    h.lastRawX = rawX; h.lastRawY = rawY;
    var xN = h.cx, yN = h.cy;                           // 下游一律用「加速后的虚拟光标」
    var pose = classifyPose(hand);

    if (window.SS && SS.toolPanelOpen && SS.toolPanelOpen()) {   // 🧰 面板已开：光标悬停高亮工具，捏=选中（不捏球/不判其它姿势）
      hoverTool(h, xN, yN);
      // 捏=选中（优先，刻意不调 SS.begin/end 不增减 activeCount）；「明确握拳(拇指离开食指)」才关面板，避免闭手捏被当握拳误关
      if (!h.pinching && d < PINCH_ON) { h.pinching = true; h.panelPick = true; pickToolAt(xN, yN); }  // 捏=选中；捏到空白处 pickToolAt 会自动关面板
      else if (h.pinching && d > PINCH_OFF) { h.pinching = false; h.panelPick = false; h.releaseGuardUntil = performance.now() + RELEASE_GUARD; }
      updateCursor(h.cursor, xN, yN, h.pinching);
      return;
    }
    if (h.panelPick) {                                 // 刚在面板点选过的手：张开前不驱动捏球
      if (d > PINCH_OFF) { h.panelPick = false; h.pinching = false; h.releaseGuardUntil = performance.now() + RELEASE_GUARD; }
      updateCursor(h.cursor, xN, yN, false); handlePose(h, hand, t); return;
    }
    // 👌 捏合优先：拇指食指相碰(d<PINCH_ON)就视为捏 —— 即使其余手指卷起(会被 classifyPose 当 fist)也不当拳。修「捏被误判成拳」。
    if (h.pinching) {                                   // 已在捏：拉开到 >PINCH_OFF 才结束，否则继续捏
      if (d > PINCH_OFF) endPinch(h, spd); else movePinch(h, xN, yN, spd);
      updateCursor(h.cursor, xN, yN, h.pinching); return;
    }
    if (d < PINCH_ON) {                                 // 新捏合（不论其余手指是否卷起）
      h.rotInit = false; startPinch(h, xN, yN);
      updateCursor(h.cursor, xN, yN, true); return;
    }
    // ✌️ 剪刀手（食指+中指伸、小指收）= 旋转模型。与捏(thumb-index 近，已在上面拦截)、张掌(四指全伸)位于完全不同的手势空间 → 不冲突。
    // 短暂持握(~60ms≈2帧)确认，滤掉切换姿势时的单帧噪声；不需要久按，转起来很跟手。
    if (pose === 'scissors') {
      if (!h.rotPoseStart) h.rotPoseStart = t;
      var rotating = (t - h.rotPoseStart) > ROT_HOLD;
      if (rotating) {
        if (h.rotInit && window.SS && SS.rotate) SS.rotate(rawX - h.rotLastX, rawY - h.rotLastY);  // 用原始手位移转
        h.rotInit = true; h.rotLastX = rawX; h.rotLastY = rawY;
      }
      h.palmStart = 0;
      updateCursor(h.cursor, xN, yN, false, rotating); return;
    }
    h.rotPoseStart = 0; h.rotInit = false;
    updateCursor(h.cursor, xN, yN, false);
    handlePose(h, hand, t);                            // 🖐 张掌开面板
  }

  // 屏幕坐标命中工具 chip（光标 pointer-events:none，elementFromPoint 会穿透到 chip）
  function chipAt(xN, yN) {
    if (!stage) return null;
    var rect = stage.getBoundingClientRect();
    var cx = rect.left + (xN + 1) / 2 * stage.clientWidth, cy = rect.top + (1 - yN) / 2 * stage.clientHeight;
    var elx = document.elementFromPoint(cx, cy);
    return (elx && elx.closest) ? elx.closest('.tool-chip') : null;
  }
  function hoverTool(h, xN, yN) {                       // 逐手记录悬停的 chip（双手各自高亮，互不清掉对方）
    var el = chipAt(xN, yN);
    if (el !== h.hovered) { if (h.hovered) h.hovered.classList.remove('gesture-hover'); h.hovered = el; if (h.hovered) h.hovered.classList.add('gesture-hover'); }
  }
  function clearHover() { for (var k in HANDS) if (HANDS.hasOwnProperty(k) && HANDS[k].hovered) { HANDS[k].hovered.classList.remove('gesture-hover'); HANDS[k].hovered = null; } }
  function pickToolAt(xN, yN) {                         // 捏下去：命中工具就选它（onclick=setTool+收面板+HUD），没命中则关面板
    var chip = chipAt(xN, yN);
    if (chip) chip.click();
    else if (window.SS && SS.closeToolPanel) SS.closeToolPanel();
  }

  // ---------- 手势词汇：🖐 张掌→打开工具面板（持握 ~380ms）｜ ✌️ 剪刀手→旋转模型 ----------
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  // 张掌(🖐) vs 剪刀手(✌️) 的可靠区分：两者都食指+中指伸出，唯一区别是无名指。看「无名指相对食指的伸出比」——
  // 张掌无名指也伸出(比值≈0.9+)、剪刀手无名指收着(比值≈0.5~0.6)。用比值 → 对手的朝向/远近都稳；中间地带不触发，
  // 宁可「不识别」也不把 ✌️ 误判成张掌去开面板（解决「剪刀手被部分识别为手掌张开」）。
  function classifyPose(lm) {
    var req = [0, 8, 9, 12, 16];                          // 手腕 + 中指MCP(掌尺基准) + 食/中/无名指尖
    for (var i = 0; i < req.length; i++) if (!lm[req[i]]) return 'other';
    var ps = dist(lm[0], lm[9]); if (ps < 1e-4) return 'other';   // 手掌尺度（朝向无关）
    var iR = dist(lm[8], lm[0]), mR = dist(lm[12], lm[0]), rR = dist(lm[16], lm[0]);
    if (iR < ps * 1.4 || mR < ps * 1.4) return 'other';  // 食指或中指没明显伸出 → 非张掌/剪刀（含握拳，不触发）
    var ringRatio = rR / iR;                             // 无名指 vs 食指 伸出比
    if (ringRatio > 0.82) return 'palm';                 // 🖐 无名指也伸出 = 四指张开 → 开面板
    if (ringRatio < 0.72) return 'scissors';             // ✌️ 无名指明显收 → 旋转模型
    return 'other';                                      // 0.72~0.82 不确定 → 不触发（避免把 ✌️ 误判成张掌）
  }
  function handlePose(h, lm, t) {
    if (h.pinching) { h.palmStart = 0; return; }        // 捏合优先，捏住时不判姿势
    if (t < h.releaseGuardUntil) { h.palmStart = 0; return; } // 刚松开捏合的自然张手有宽限，不当开面板/握拳旋转
    var pose = classifyPose(lm);
    if (pose === 'palm') {                              // 🖐 张掌持握 ~380ms → 打开工具面板（看着选，取代盲切循环）
      if (!h.palmStart) { h.palmStart = t; h.palmFired = false; }
      else if (!h.palmFired && t - h.palmStart > 380 && window.SS && SS.toggleToolPanel) { h.palmFired = true; SS.toggleToolPanel(); }
    } else { h.palmStart = 0; }   // ✊ 握拳的旋转在 processHand 里处理；这里只管 🖐 张掌开面板
  }

  // 与 app.js Input.set 同口径的「像素当量速度」（设备无关），每帧更新（不论是否捏住）
  function handSpeed(h, xN, yN, t) {
    var sw = stage.clientWidth, sh = stage.clientHeight, spd = 0;
    if (h.lastT) { var dt = Math.max(t - h.lastT, 1); spd = Math.hypot((xN - h.lastXN) * sw / 2, (yN - h.lastYN) * sh / 2) / dt * 16; }
    h.lastXN = xN; h.lastYN = yN; h.lastT = t; return spd;
  }

  // ---------- 经 app.js 多触点 seam 驱动「捏」（每只手一个捏点）----------
  function startPinch(h, xN, yN) { if (!ready()) return; h.pinching = true; SS.begin(); SS.kneadAt(xN, yN, 0); }
  function movePinch(h, xN, yN, spd) { if (ready()) SS.kneadAt(xN, yN, spd); }
  function endPinch(h, spd) { if (!h.pinching) return; h.pinching = false; h.palmStart = 0; h.releaseGuardUntil = performance.now() + RELEASE_GUARD; if (ready()) SS.end(spd || 0); }

  function releaseHand(key) { var h = HANDS[key]; if (!h) return; endPinch(h, 0); resetHandFilters(h); h.palmStart = 0; h.palmFired = false; h.panelPick = false; h.cInit = false; h.rotInit = false; h.rotPoseStart = 0; if (h.hovered) { h.hovered.classList.remove('gesture-hover'); h.hovered = null; } hideCursor(h.cursor); }
  function releaseAll() { for (var k in HANDS) if (HANDS.hasOwnProperty(k)) releaseHand(k); clearHover(); }

  // ---------- 虚拟光标（每只手一个，贴 #stage 屏幕坐标）----------
  function makeCursor() { var c = document.createElement('div'); c.className = 'gesture-cursor'; if (stage) stage.appendChild(c); return c; }
  function updateCursor(c, xN, yN, pinch, rot) {
    if (!c || !stage) return;
    c.style.left = ((xN + 1) / 2 * stage.clientWidth) + 'px';
    c.style.top = ((1 - yN) / 2 * stage.clientHeight) + 'px';
    c.classList.add('show'); c.classList.toggle('pinch', !!pinch); c.classList.toggle('rot', !!rot);
  }
  function hideCursor(c) { if (c) c.classList.remove('show', 'pinch', 'rot'); }
  function setStatus(s) { if (statusEl) statusEl.textContent = s; }

  // ---------- 摄像头 + MediaPipe 启停 ----------
  function start() {
    if (state.on) return;
    if (typeof Hands === 'undefined') { toast('手势库没加载好（MediaPipe 需联网加载）'); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast('此浏览器不支持摄像头'); return; }
    setStatus('正在开摄像头…'); preview.classList.add('on');
    try {
      state.hands = new Hands({ locateFile: function (f) { return 'https://cdn.jsdelivr.net/npm/@mediapipe/hands/' + f; } });
      state.hands.setOptions({ maxNumHands: 2, modelComplexity: 0, minDetectionConfidence: 0.6, minTrackingConfidence: 0.6 });
      state.hands.onResults(onResults);
    } catch (e) { camFail(e); return; }
    // 自己拿摄像头流（绕开 camera_utils 的原生 alert，失败走我们的 toast）
    navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false })
      .then(function (stream) { video.srcObject = stream; return video.play(); })
      .then(function () {
        state.on = true; toggleBtn.classList.add('on'); toggleBtn.textContent = '✋ 手势：开';
        setStatus('手势就绪 · 双手各比个捏合 🤏'); pump();
      }).catch(camFail);
  }
  function pump() {                                    // RAF 喂帧给 MediaPipe，带背压（处理完再送下一帧）
    if (!state.on) return;
    state.raf = requestAnimationFrame(pump);
    if (state.busy || !state.hands || video.readyState < 2) return;
    state.busy = true;
    state.hands.send({ image: video }).then(function () { state.busy = false; }, function () { state.busy = false; });
  }
  function camFail(e) {
    console.warn('摄像头/手势启动失败', e);
    toast('打不开摄像头，先用鼠标捏吧'); stop();
  }
  function stop() {
    state.on = false;
    if (state.raf) { cancelAnimationFrame(state.raf); state.raf = 0; }
    releaseAll();
    for (var k in HANDS) if (HANDS.hasOwnProperty(k)) {  // 彻底清掉每只手与其光标 DOM，toggle 周期间不残留
      var c = HANDS[k].cursor; if (c && c.parentNode) c.parentNode.removeChild(c);
      delete HANDS[k];
    }
    if (state.hands && state.hands.close) { try { state.hands.close(); } catch (e) {} }
    state.hands = null;
    var s = video.srcObject; if (s && s.getTracks) s.getTracks().forEach(function (tk) { tk.stop(); });
    video.srcObject = null; state.busy = false;
    preview.classList.remove('on'); toggleBtn.classList.remove('on'); toggleBtn.textContent = '✋ 手势控制'; setStatus('');
  }
  function toggle() { if (state.on) stop(); else start(); }

  // ---------- toast（复用共享 #ss-toast，缺则建）----------
  function toast(msg) {
    var el = document.getElementById('ss-toast');
    if (!el) { el = document.createElement('div'); el.id = 'ss-toast'; document.body.appendChild(el); }
    el.textContent = msg; el.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(function () { el.classList.remove('show'); }, 1900);
  }

  toggleBtn.onclick = toggle;

  // 「再捏一个」时若有手仍在物理捏合：清掉捏合态（app 已把 activeCount 归零），下一帧干净地重新 begin，保持配平
  if (window.SS && SS.onReset) SS.onReset(function () { for (var k in HANDS) if (HANDS.hasOwnProperty(k)) { HANDS[k].pinching = false; HANDS[k].panelPick = false; HANDS[k].releaseGuardUntil = 0; HANDS[k].cInit = false; HANDS[k].rotInit = false; HANDS[k].rotPoseStart = 0; } });

  // 调试/演示与 e2e（无摄像头也能测手势逻辑）：GEST.feed(mockResults)
  window.GEST = { start: start, stop: stop, toggle: toggle, feed: onResults, state: state, hands: HANDS };
})();
