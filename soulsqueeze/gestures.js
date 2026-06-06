/* SoulSqueeze · 手势识别控制 模块
 * 摄像头 + MediaPipe Hands → 实时打印食指尖/拇指尖像素坐标（One-Euro 低通滤波去抖）
 * 「双指捏」→ 经 app.js 的输入 seam（SS.input / SS.press/move/release）驱动现有形变。
 * 无摄像头优雅降级；GEST.feed(mockResults) 可注入关键点做无相机测试。
 */
(function () {
  'use strict';

  var video = document.getElementById('webcam');
  var toggleBtn = document.getElementById('gestureBtn');
  var statusEl = document.getElementById('gesture-status');
  var preview = document.getElementById('gesture-preview');
  var cursor = document.getElementById('gesture-cursor');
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
  var F = { ix: new OneEuro(1.4, 0.012), iy: new OneEuro(1.4, 0.012), tx: new OneEuro(1.4, 0.012), ty: new OneEuro(1.4, 0.012) };
  function resetFilters() { F.ix.reset(); F.iy.reset(); F.tx.reset(); F.ty.reset(); }

  var state = { on: false, hands: null, raf: 0, busy: false, pinching: false, lastLog: 0, last: null };
  var PINCH_ON = 0.055, PINCH_OFF = 0.08;          // 归一化捏合阈值（带迟滞，防抖动误触发）

  // ---------- 手势处理（纯函数，mock 可直接注入）----------
  function onResults(res) {
    var hand = pickRightHand(res);
    if (!hand) { if (state.pinching) endPinch(); resetFilters(); hideCursor(); setStatus('没看到手 ✋'); return; }
    var idx = hand[8], thb = hand[4];               // INDEX_FINGER_TIP / THUMB_TIP
    if (!idx || !thb) { if (state.pinching) endPinch(); resetFilters(); hideCursor(); setStatus('看不清手指 🖐'); return; }
    var vw = video.videoWidth || 640, vh = video.videoHeight || 480, t = performance.now();
    // 屏幕像素坐标（x 镜像，与预览一致）+ One-Euro 低通滤波
    var ipx = F.ix.filter((1 - idx.x) * vw, t), ipy = F.iy.filter(idx.y * vh, t);
    var tpx = F.tx.filter((1 - thb.x) * vw, t), tpy = F.ty.filter(thb.y * vh, t);
    if (t - state.lastLog > 100) {                  // 控制台实时打印（Gemini 要求），throttle
      state.lastLog = t;
      console.log('[手势] INDEX_TIP (' + ipx.toFixed(0) + ', ' + ipy.toFixed(0) + ')  THUMB_TIP (' + tpx.toFixed(0) + ', ' + tpy.toFixed(0) + ')');
    }
    var d = Math.hypot(ipx - tpx, ipy - tpy) / Math.hypot(vw, vh);
    // 捏合中点 → #stage 画布 NDC（驱动现有形变）
    var xN = (ipx + tpx) / 2 / vw * 2 - 1, yN = -((ipy + tpy) / 2 / vh * 2 - 1);
    state.last = { ix: ipx, iy: ipy, tx: tpx, ty: tpy, d: d, xN: xN, yN: yN };
    if (!state.pinching && d < PINCH_ON) startPinch(xN, yN);
    else if (state.pinching && d > PINCH_OFF) endPinch();
    else if (state.pinching) movePinch(xN, yN);
    updateCursor(xN, yN, state.pinching);
    setStatus(state.pinching ? '双指捏 · 捏住了 🤏' : '手势就绪 · 比个捏合 👌');
  }
  function pickRightHand(res) {
    var lm = res && res.multiHandLandmarks; if (!lm || !lm.length) return null;
    var hd = res.multiHandedness;
    if (hd) for (var i = 0; i < hd.length; i++) if (hd[i] && hd[i].label === 'Right') return lm[i];
    return lm[0];
  }

  // ---------- 经 app.js 输入 seam 驱动现有「捏」----------
  function ready() { return window.SS && SS.input && SS.press && SS.move && SS.release; }
  function startPinch(xN, yN) { if (!ready()) return; state.pinching = true; SS.input.set(xN, yN); SS.input.speed = 0; SS.press(); }
  function movePinch(xN, yN) { if (!ready()) return; SS.input.set(xN, yN); SS.move(); }
  function endPinch() { state.pinching = false; if (ready()) SS.release(); }

  function setStatus(s) { if (statusEl) statusEl.textContent = s; }
  // 虚拟光标：把捏合点映射到 #stage 屏幕坐标，显示瞄准环（捏住时变实心发光）
  function updateCursor(xN, yN, pinch) {
    if (!cursor || !stage) return;
    cursor.style.left = ((xN + 1) / 2 * stage.clientWidth) + 'px';
    cursor.style.top = ((1 - yN) / 2 * stage.clientHeight) + 'px';
    cursor.classList.add('show'); cursor.classList.toggle('pinch', !!pinch);
  }
  function hideCursor() { if (cursor) cursor.classList.remove('show', 'pinch'); }

  // ---------- 摄像头 + MediaPipe 启停 ----------
  function start() {
    if (state.on) return;
    if (typeof Hands === 'undefined') { toast('手势库没加载好（MediaPipe 需联网加载）'); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast('此浏览器不支持摄像头'); return; }
    setStatus('正在开摄像头…'); preview.classList.add('on');
    try {
      state.hands = new Hands({ locateFile: function (f) { return 'https://cdn.jsdelivr.net/npm/@mediapipe/hands/' + f; } });
      state.hands.setOptions({ maxNumHands: 1, modelComplexity: 0, minDetectionConfidence: 0.6, minTrackingConfidence: 0.6 });
      state.hands.onResults(onResults);
    } catch (e) { camFail(e); return; }
    // 自己拿摄像头流（绕开 camera_utils 的原生 alert，失败走我们的 toast）
    navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false })
      .then(function (stream) { video.srcObject = stream; return video.play(); })
      .then(function () {
        state.on = true; toggleBtn.classList.add('on'); toggleBtn.textContent = '✋ 手势：开';
        setStatus('手势就绪 · 对镜头比个捏合 🤏'); pump();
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
    if (state.pinching) endPinch();
    if (state.hands && state.hands.close) { try { state.hands.close(); } catch (e) {} }
    state.hands = null; resetFilters();
    var s = video.srcObject; if (s && s.getTracks) s.getTracks().forEach(function (tk) { tk.stop(); });
    video.srcObject = null; state.busy = false;
    preview.classList.remove('on'); toggleBtn.classList.remove('on'); toggleBtn.textContent = '✋ 手势控制'; setStatus(''); hideCursor();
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

  // 调试/演示与 e2e（无摄像头也能测手势逻辑）：GEST.feed(mockResults)
  window.GEST = { start: start, stop: stop, toggle: toggle, feed: onResults, state: state };
})();
