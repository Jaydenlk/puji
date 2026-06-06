/* SoulSqueeze · 照片萌物动态壁纸 模块
 * 参考小米澎湃 OS「AI 动态壁纸」：一张照片 → 萌化成会动的小生物 → 动态壁纸 → 导出循环 WebM。
 * 纯 Canvas 2D（既能显示又能被 MediaRecorder 录制），与捏捏主逻辑完全解耦。
 */
(function () {
  'use strict';

  var panel = document.getElementById('wp-panel');
  if (!panel) return;
  var canvas = document.getElementById('wp-canvas');
  var ctx = canvas.getContext('2d');
  var fileInput = document.getElementById('wp-file');
  var emptyEl = document.getElementById('wp-empty');
  var dlBtn = document.getElementById('wp-download');

  var W = 540, H = 960;                 // 内部分辨率（9:16 手机壁纸）
  canvas.width = W; canvas.height = H;
  var TAU = Math.PI * 2;
  var CLIP_MS = 4000;                   // 动态壁纸循环时长（导出 = 录这么久）

  var state = {
    photo: null,                        // 卡通化后的图片，作为生物“皮肤”
    theme: { r: 227, g: 147, b: 107 },  // 照片主色（默认=暖陶土，选图前的占位底色，不再冷紫）
    themeHi: { r: 246, g: 200, b: 170 },// 提亮版（描边/粒子）
    particles: [],
    raf: 0, t0: 0, lastT: 0,
    pointer: { x: 0.5, y: 0.5 },
    fullscreen: false,
    recording: false,
    bgGrad: null, clockMin: -1, clockTime: '', clockDate: ''
  };

  // ---------- 工具 ----------
  function clamp(v) { return Math.max(0, Math.min(255, Math.round(v))); }
  function rgb(c, a) { return 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',' + (a == null ? 1 : a) + ')'; }
  function shade(c, f) { return 'rgb(' + clamp(c.r * (1 + f)) + ',' + clamp(c.g * (1 + f)) + ',' + clamp(c.b * (1 + f)) + ')'; }
  function boost(c) {
    var mx = Math.max(c.r, c.g, c.b);
    if (mx === 0) return { r: 227, g: 147, b: 107 };   // 纯黑/全透明照片 → 回落暖陶土默认主题，避免死黑壁纸
    var f = Math.min(1.28, 205 / mx);
    return { r: clamp(c.r * f), g: clamp(c.g * f), b: clamp(c.b * f) };
  }
  function dl(url, name) { var a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); }
  function toast(msg) {
    var el = document.getElementById('ss-toast');
    if (!el) { el = document.createElement('div'); el.id = 'ss-toast'; document.body.appendChild(el); }
    el.textContent = msg; el.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(function () { el.classList.remove('show'); }, 1900);
  }

  // ---------- 打开 / 关闭（关闭时停循环省电）----------
  function open() { panel.classList.add('show'); ensureLoop(); }
  function close() {
    if (state.recording) { toast('壁纸录制中，稍等一下~'); return; }
    panel.classList.remove('show'); panel.classList.remove('wp-full'); state.fullscreen = false;
    if (state.raf) { cancelAnimationFrame(state.raf); state.raf = 0; }
  }

  // ---------- 选照片 ----------
  function pickFile() { fileInput.click(); }
  fileInput.addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0];
    if (f) loadFile(f);
    fileInput.value = '';
  });
  function loadFile(file) {
    if (!/^image\//.test(file.type)) { toast('请选一张图片'); return; }
    var url = URL.createObjectURL(file);
    loadURL(url, function () { URL.revokeObjectURL(url); });
  }
  function loadURL(url, done) {
    var img = new Image();
    img.crossOrigin = 'anonymous';                 // 防跨域污染 canvas（否则导出会被浏览器拦截）
    img.onload = function () {
      state.theme = dominantColor(img);
      state.themeHi = boost(state.theme);
      rebuildBg();
      stylize(img).then(function (skin) {
        state.photo = skin;
        seedParticles();
        state.t0 = performance.now();              // 每次换图从动画起点开始，导出可复现
        emptyEl.classList.add('hidden');
        ensureLoop();
        if (done) done();
      });
    };
    img.onerror = function () { toast('这张图读不了，换一张试试'); if (done) done(); };
    img.src = url;
  }

  // ---------- 主色提取 ----------
  function dominantColor(img) {
    var n = 24, c = document.createElement('canvas'); c.width = n; c.height = n;
    var g = c.getContext('2d'); g.drawImage(img, 0, 0, n, n);
    var d, r = 0, gg = 0, b = 0, cnt = 0;
    try { d = g.getImageData(0, 0, n, n).data; } catch (e) { return state.theme; }
    for (var i = 0; i < d.length; i += 4) {
      var rr = d[i], gr = d[i + 1], br = d[i + 2];
      var mx = Math.max(rr, gr, br), mn = Math.min(rr, gr, br);
      if (mx - mn < 18 && (mx < 40 || mx > 220)) continue;  // 跳过近黑/近白的无彩区
      r += rr; gg += gr; b += br; cnt++;
    }
    if (!cnt) { for (i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; cnt++; } }
    return boost({ r: Math.round(r / cnt), g: Math.round(gg / cnt), b: Math.round(b / cnt) });
  }

  // ---------- 卡通化（默认客户端；配了 stylizeEndpoint 走真·AI 风格化）----------
  function stylize(img) {
    var cfg = window.SOULSQUEEZE_CONFIG || {};
    var square = toSquare(img, 512);
    if (cfg.stylizeEndpoint) {
      return fetch(cfg.stylizeEndpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: square.toDataURL('image/png') })
      }).then(function (r) { return r.json(); })
        .then(function (d) { return d && d.image ? loadImg(d.image).then(function (im) { return im || cartoonify(square); }) : cartoonify(square); })
        .catch(function () { return cartoonify(square); });
    }
    return Promise.resolve(cartoonify(square));
  }
  function toSquare(img, s) {
    var c = document.createElement('canvas'); c.width = s; c.height = s;
    var g = c.getContext('2d'), side = Math.min(img.width, img.height);
    g.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, s, s);
    return c;
  }
  function cartoonify(square) {
    var g = square.getContext('2d');
    try { g.filter = 'saturate(1.5) contrast(1.12) brightness(1.04)'; g.drawImage(square, 0, 0); g.filter = 'none'; } catch (e) {}
    return square;
  }
  function loadImg(src) { return new Promise(function (res) { var i = new Image(); i.onload = function () { res(i); }; i.onerror = function () { res(null); }; i.src = src; }); }

  // ---------- 漂浮泡泡 ----------
  function seedParticles() { state.particles = []; for (var i = 0; i < 26; i++) state.particles.push(newP(Math.random() * H)); }
  function newP(y) {
    return { x: Math.random() * W, y: y == null ? H + 20 : y, r: 3 + Math.random() * 10,
      sp: 12 + Math.random() * 26, drift: (Math.random() - 0.5) * 18, ph: Math.random() * TAU, a: 0.2 + Math.random() * 0.4 };
  }
  function updateParticles(dt) {
    for (var i = 0; i < state.particles.length; i++) {
      var p = state.particles[i];
      p.y -= p.sp * dt; p.x += Math.sin(p.ph + p.y * 0.01) * p.drift * dt;
      if (p.y < -20) state.particles[i] = newP();
    }
  }
  function drawParticles(mul) {
    for (var i = 0; i < state.particles.length; i++) {
      var p = state.particles[i];
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU);
      ctx.fillStyle = rgb(state.themeHi, p.a * mul * 0.5); ctx.fill();
    }
  }

  // ---------- 动画循环 ----------
  function rebuildBg() {                            // 背景渐变只随主题变，缓存复用，别每帧重建
    var th = state.theme, g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, shade(th, -0.62)); g.addColorStop(1, shade(th, -0.84));
    state.bgGrad = g;
  }
  function ensureLoop() { if (!state.raf) { var n = performance.now(); if (!state.t0) state.t0 = n; state.lastT = n; loop(); } }
  function loop() {
    state.raf = requestAnimationFrame(loop);
    var n = performance.now(), dt = Math.min((n - state.lastT) / 1000, 0.05);
    state.lastT = n;
    draw((n - state.t0) / 1000, dt);
  }
  function draw(t, dt) {
    var th = state.theme;
    ctx.fillStyle = state.bgGrad; ctx.fillRect(0, 0, W, H);
    var cx = W / 2 + Math.sin(t * 0.6) * 10 + (state.pointer.x - 0.5) * 42;
    var cy = H * 0.46 + Math.sin(t * 0.9) * 8 + (state.pointer.y - 0.5) * 30;
    var glow = ctx.createRadialGradient(cx, cy, 30, cx, cy, W * 0.72);
    glow.addColorStop(0, rgb(th, 0.45)); glow.addColorStop(1, rgb(th, 0));
    ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
    updateParticles(dt);
    drawParticles(0.6);
    if (state.photo) { drawCreature(t, cx, cy); drawClock(); }
    drawParticles(1);
  }

  function blobPath(rx, ry) {
    var k = 0.5523;
    ctx.beginPath();
    ctx.moveTo(0, -ry);
    ctx.bezierCurveTo(rx * k, -ry, rx, -ry * k, rx, 0);
    ctx.bezierCurveTo(rx, ry * k, rx * k, ry, 0, ry);
    ctx.bezierCurveTo(-rx * k, ry, -rx, ry * k, -rx, 0);
    ctx.bezierCurveTo(-rx, -ry * k, -rx * k, -ry, 0, -ry);
    ctx.closePath();
  }
  function drawCreature(t, cx, cy) {
    var breathe = 1 + Math.sin(t * 1.8) * 0.03;
    var squash = Math.sin(t * 1.8 + 1) * 0.045;
    var R = W * 0.30, rx = R * (1 + squash) * breathe, ry = R * (1 - squash) * breathe;
    ctx.save();
    ctx.translate(cx, cy + Math.sin(t * 1.2) * 10);
    ctx.rotate(Math.sin(t * 0.7) * 0.04);
    // 接地阴影
    ctx.save(); ctx.translate(0, ry + 28); ctx.scale(1, 0.18);
    ctx.beginPath(); ctx.arc(0, 0, rx * 0.92, 0, TAU); ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fill(); ctx.restore();
    // 身体 = 照片裁进 squircle
    ctx.save(); blobPath(rx, ry); ctx.clip();
    var s = Math.max(rx, ry) * 2.05; ctx.drawImage(state.photo, -s / 2, -s / 2, s, s);
    var sh = ctx.createRadialGradient(-rx * 0.3, -ry * 0.42, 4, 0, 0, rx * 1.3);
    sh.addColorStop(0, 'rgba(255,255,255,0.30)'); sh.addColorStop(0.5, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.24)');
    ctx.fillStyle = sh; ctx.fillRect(-rx, -ry, rx * 2, ry * 2);
    ctx.restore();
    // 描边 + 高光（果冻感）
    blobPath(rx, ry); ctx.lineWidth = 5; ctx.strokeStyle = rgb(state.themeHi, 0.9); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(-rx * 0.34, -ry * 0.42, rx * 0.16, ry * 0.1, -0.5, 0, TAU); ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fill();
    drawFace(t, rx, ry);
    ctx.restore();
  }
  function drawFace(t, rx, ry) {
    var blink = (Math.sin(t * 0.6) > 0.97) ? 0.12 : 1;
    var ex = rx * 0.34, ey = ry * 0.10, er = rx * 0.085;
    eye(-ex, ey, er, blink); eye(ex, ey, er, blink);
    ctx.beginPath(); ctx.lineWidth = rx * 0.05; ctx.strokeStyle = '#5b4a4a'; ctx.lineCap = 'round';
    ctx.moveTo(-rx * 0.12, ey + ry * 0.22); ctx.quadraticCurveTo(0, ey + ry * 0.34, rx * 0.12, ey + ry * 0.22); ctx.stroke();
    ctx.fillStyle = 'rgba(255,120,150,0.35)';
    ctx.beginPath(); ctx.arc(-ex - rx * 0.04, ey + ry * 0.14, rx * 0.08, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(ex + rx * 0.04, ey + ry * 0.14, rx * 0.08, 0, TAU); ctx.fill();
  }
  function eye(x, y, r, blink) {
    ctx.save(); ctx.translate(x, y); ctx.scale(1, blink);
    ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fillStyle = '#403a33'; ctx.fill();
    ctx.beginPath(); ctx.arc(r * 0.3, -r * 0.3, r * 0.32, 0, TAU); ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.fill();
    ctx.restore();
  }
  function drawClock() {
    var d = new Date(), m = d.getHours() * 60 + d.getMinutes();
    if (m !== state.clockMin) {                     // 文案按分钟缓存，避免每帧建字符串
      state.clockMin = m;
      state.clockTime = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
      state.clockDate = (d.getMonth() + 1) + '月' + d.getDate() + '日 · 萌物在陪你';
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,255,255,0.96)'; ctx.font = '600 92px system-ui,sans-serif';
    ctx.fillText(state.clockTime, W / 2, 152);
    ctx.fillStyle = 'rgba(255,255,255,0.82)'; ctx.font = '500 30px system-ui,sans-serif';
    ctx.fillText(state.clockDate, W / 2, 198);
  }

  // ---------- 导出动态壁纸（WebM；不支持则降级静帧）----------
  function pickMime() {
    var list = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    for (var i = 0; i < list.length; i++) if (window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(list[i])) return list[i];
    return '';
  }
  function exportPoster() { try { dl(canvas.toDataURL('image/png'), 'soulsqueeze-wallpaper-' + Date.now() + '.png'); toast('已存为静帧壁纸（此浏览器不支持视频导出）'); } catch (e) { toast('导出失败'); } }
  function download() {
    if (!state.photo) { toast('先选一张照片~'); return; }
    if (state.recording) return;
    var mime = pickMime();
    if (!canvas.captureStream || !mime) { exportPoster(); return; }
    var rec, chunks = [];
    try { rec = new MediaRecorder(canvas.captureStream(30), { mimeType: mime, videoBitsPerSecond: 6000000 }); }
    catch (e) { exportPoster(); return; }
    rec.ondataavailable = function (ev) { if (ev.data && ev.data.size) chunks.push(ev.data); };
    rec.onstop = function () {
      state.recording = false; dlBtn.disabled = false; dlBtn.textContent = '下载动态壁纸';
      dl(URL.createObjectURL(new Blob(chunks, { type: mime })), 'soulsqueeze-wallpaper-' + Date.now() + '.webm');
    };
    ensureLoop();                                  // 录制期间画面必须在动，否则导出空帧/静帧
    state.recording = true; dlBtn.disabled = true; dlBtn.textContent = '录制中… ' + (CLIP_MS / 1000) + 's';
    try { rec.start(); }
    catch (e) { state.recording = false; dlBtn.disabled = false; dlBtn.textContent = '下载动态壁纸'; exportPoster(); return; }
    setTimeout(function () { try { rec.stop(); } catch (e) {} }, CLIP_MS);
  }

  // ---------- 全屏预览（点画面 / ESC 退出）----------
  function toggleFull() {
    state.fullscreen = !state.fullscreen;
    panel.classList.toggle('wp-full', state.fullscreen);
    if (state.fullscreen) toast('点画面 或按 ESC 退出预览');
  }

  // ---------- 接线 ----------
  canvas.addEventListener('pointermove', function (e) {
    var r = canvas.getBoundingClientRect();
    state.pointer.x = (e.clientX - r.left) / r.width;
    state.pointer.y = (e.clientY - r.top) / r.height;
  });
  canvas.addEventListener('click', function () { if (state.fullscreen) toggleFull(); });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || !panel.classList.contains('show')) return;
    if (state.fullscreen) toggleFull(); else close();
  });
  document.getElementById('wpOpen').onclick = open;
  document.getElementById('wp-close').onclick = close;
  document.getElementById('wp-pick').onclick = pickFile;
  document.getElementById('wp-rechoose').onclick = pickFile;
  document.getElementById('wp-full').onclick = toggleFull;
  dlBtn.onclick = download;

  // 调试/演示与 e2e：WP.loadURL(图片地址) 直接喂图
  rebuildBg();   // 初始背景渐变（开面板未选图时也有底色）
  window.WP = { open: open, close: close, loadURL: function (u) { loadURL(u); }, download: download, state: state };
})();
