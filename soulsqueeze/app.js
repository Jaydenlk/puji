/* SoulSqueeze 噗叽捏捏 — 雏形 prototype
 * 三块最容易翻车的：① 鼠标底线版闭环  ② 果冻球  ③ 分享卡
 * 依赖全局 THREE（index.html 用普通 <script> 引 r128）。纯 classic script，可直接双击打开。
 */
(function () {
  'use strict';

  // ============ 心情 → 颜色 / 意象 ============
  // 心情色：从「霓虹多巴胺」降饱和 + 偏暖成柔光陶土色（保留辨识度，封顶约 60% HSL），与暖纸界面相融
  var MOODS = {
    '内耗': { color: 0xa99ce0, words: ['麻薯', '团子', '毛球', '云朵'], adj: ['塌房的', '纠结的', '硬撑的'] },
    'emo':  { color: 0x8e9bd6, words: ['雨滴', '深海鱼', '夜灯', '布丁'], adj: ['潮湿的', '深夜的', '发蔫的'] },
    '焦虑': { color: 0xf0a98a, words: ['气球', '弹簧', '闹钟', '汽水'], adj: ['打鼓的', '满电的', '坐不住的'] },
    '疲惫': { color: 0x9fb0c0, words: ['抱枕', '海绵', '懒虫', '泡芙'], adj: ['没电的', '软趴趴的', '想躺平的'] },
    '平静': { color: 0x8fcfc0, words: ['汤圆', '月亮', '苔球', '奶冻'], adj: ['温吞的', '圆乎乎的', '刚刚好的'] },
    '开心': { color: 0xf2c879, words: ['橘子', '太阳', '跳跳糖', '蛋黄'], adj: ['冒泡的', '发光的', '蹦跶的'] },
    '麻了': { color: 0xc2bcb4, words: ['石头', '咸鱼', '面团', '土豆'], adj: ['佛系的', '面无表情的', '咸咸的'] },
    '委屈': { color: 0xf0acc6, words: ['草莓', '水母', '棉花糖', '桃子'], adj: ['泪汪汪的', '软软的', '需要抱抱的'] }
  };
  var STYLES = ['毒舌', '呆萌', '丧丧', '中二', '慈祥长辈'];
  var FACE = { neutral: '•‿•', press: '•⌓•', squish: '>﹏<', stretch: '⊙▱⊙', wobble: '＾▿＾' };

  var state = {
    mood: '内耗', mode: 'dent', muted: false,
    pressing: false, strokes: 0, lastInteract: 0,
    jiggleT: 999, jiggleAmp: 0, R: 1, lastImage: null,
    // 捏法动态：喂给「懂我」逆向人格 + evolve 实时解读（读你「怎么捏」，不只看「捏成啥」）
    spSum: 0, spCount: 0, spMax: 0, dents: 0, pulls: 0,
    pressCount: 0, lastPressT: 0, gapSum: 0, gapCount: 0,
    activeCount: 0,                                      // 活跃指针数（鼠标/每只手各算一个）→ 双手可同时捏
    frozenUntil: 0,                                      // 形变冻结到期时间戳（SS.freeze 调试钩子用；旋转手势已改 ✌️ 剪刀手）
    shape: 'sphere', shapeExtent: 1, faceR: 1,           // 当前基底形状 + 最大半径(取景用) + evolve 贴脸参考半径
    ballScreen: { cx: 0, cy: 0, r: 1 }                   // 球的屏幕中心+半径，evolve 萌点覆盖层用来贴球
  };
  var lastPersona = null;
  var reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function now() { return performance.now(); }
  function pick(a) { return a[Math.floor(Math.random() * a.length)]; }

  // ============ 事件 seam（evolve.js 等外部模块订阅，绝不侵入内部）============
  var listeners = { deform: [], press: [], release: [], reset: [] };
  function on(ev, fn) { if (listeners[ev] && typeof fn === 'function') listeners[ev].push(fn); }
  function emit(ev, payload) { var a = listeners[ev]; if (!a) return; for (var i = 0; i < a.length; i++) { try { a[i](payload); } catch (e) {} } }

  // ============ THREE 基础 ============
  var stage = document.getElementById('stage');
  var renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  stage.appendChild(renderer.domElement);

  var scene = new THREE.Scene();
  // 正交相机（平行投影）：屏幕↔球面线性一一对应 —— 戳哪儿落哪儿、左右/上下镜像对称，
  // 消除透视的「斜切感」（用户原话：以为在与自己平行的平面上操作，实际却像斜向平面）。
  var camera = new THREE.OrthographicCamera(-1.6, 1.6, 1.6, -1.6, 0.1, 100);  // 边界由 resize() 按当前基底形状自适应取景（画板自动框住形状、充分利用）
  camera.position.set(0, 0, 4.6);

  scene.add(new THREE.AmbientLight(0xfff3e6, 0.42));                        // 暖白环境光
  scene.add(new THREE.HemisphereLight(0xfff6ec, 0x8a7866, 0.5));           // 天暖白 / 地暖褐（去冷紫）
  var keyL = new THREE.PointLight(0xfff4e8, 0.85); keyL.position.set(3, 4, 3); scene.add(keyL);   // 柔暖主光（左上）
  var rimL = new THREE.PointLight(0xffc9a0, 0.55); rimL.position.set(-4, -2, 2); scene.add(rimL); // 暖桃描边（替代冷蓝 rim）
  var warmL = new THREE.PointLight(0xffd0a0, 0.5); warmL.position.set(0, -3, 4); scene.add(warmL);

  // ============ ② 果冻球（indexed 球体 → 平滑法线）============
  var geo = new THREE.SphereGeometry(state.R, 96, 64);
  var basePos = Float32Array.from(geo.attributes.position.array); // 原始位置：reset / 特征计算用（随基底形状变）
  var unit = Float32Array.from(basePos);                          // 单位球方向：所有基底形状都由它重映射而来（拓扑/索引/邻接/顶点色缓冲不变）
  var material = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, vertexColors: true, roughness: 0.62, metalness: 0.0,
    clearcoat: 0.16, clearcoatRoughness: 0.5, transparent: true, opacity: 0.97  // 哑光陶土/果冻：高 roughness + 极弱 clearcoat（去玻璃高光），治愈系手感
  });
  var ball = new THREE.Mesh(geo, material);
  scene.add(ball);
  // 🎨 顶点色：材质 color=白，球面颜色全来自顶点色（初始=心情色）。painted 标记被画过的顶点 → 换心情不抹掉涂鸦。
  var COL = new THREE.Color(), painted = new Uint8Array(geo.attributes.position.count);
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 3), 3));
  function fillMood() {
    COL.setHex(MOODS[state.mood].color).convertSRGBToLinear();   // 顶点色以线性存储（outputEncoding=sRGB 会再编码），避免双重 sRGB 发灰/偏色
    var c = geo.attributes.color;
    for (var i = 0; i < c.count; i++) if (!painted[i]) c.setXYZ(i, COL.r, COL.g, COL.b);
    c.needsUpdate = true;
  }
  fillMood();

  // ============ ④ 输入层抽象（现在=鼠标；以后换摄像头只改这里）============
  // 关键 seam：下游只读 Input.xN/yN/active/speed，绝不碰原始事件 —— 接 MediaPipe 时只加一个 provider
  var Input = {
    xN: 0, yN: 0, active: false, speed: 0, _t: 0,
    // 用归一化坐标增量算「像素当量速度」，与设备无关（鼠标 / 摄像头共用同一套下游逻辑）
    set: function (xN, yN) {
      var el = renderer.domElement, t = now(), dt = Math.max(t - this._t, 1);
      var dx = (xN - this.xN) * el.clientWidth / 2, dy = (yN - this.yN) * el.clientHeight / 2;
      this.speed = Math.sqrt(dx * dx + dy * dy) / dt * 16;
      this._t = t; this.xN = xN; this.yN = yN;
    },
    bindMouse: function (el) {
      var self = this; self._rot = null;
      function toN(e) {
        var r = el.getBoundingClientRect();
        self.set(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
      }
      el.addEventListener('pointerdown', function (e) {
        if (e.button === 2) { self._rot = { x: e.clientX, y: e.clientY }; try { el.setPointerCapture(e.pointerId); } catch (x) {} return; }  // 🖱️ 右键拖拽 = 旋转模型（不捏）
        toN(e); self.speed = 0; self.active = true; onPressStart(); try { el.setPointerCapture(e.pointerId); } catch (x) {}
      });
      el.addEventListener('pointermove', function (e) {
        if (self._rot) { var r = el.getBoundingClientRect(); rotateBall((e.clientX - self._rot.x) / r.width, -(e.clientY - self._rot.y) / r.height); self._rot.x = e.clientX; self._rot.y = e.clientY; return; }  // 半屏拖 ≈ 0.5 → 约 90°，不晕
        toN(e); if (self.active) onPressMove();
      });
      function up() { self._rot = null; if (self.active) { self.active = false; onPressEnd(); } }  // 始终清旋转态；仅在确有按压时收尾，避免卡 active
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    }
    // bindWebcamStub(): TODO 团队接 MediaPipe Hands → 调 Input.set(xN, yN) + 置 active 即可，下面逻辑全不用动
  };

  var raycaster = new THREE.Raycaster();
  var ndc = new THREE.Vector2();
  var tmp = new THREE.Vector3();

  // 触点生命周期（鼠标/每只手各一次）。activeCount 让双手同时捏不互相打断，最后一个松手才回弹定形。
  function beginTouch() {
    state.activeCount++; state.pressing = true; state.lastInteract = now();
    if (now() >= state.frozenUntil) {                   // 冻结期间不计入捏的笔数/节奏，避免「空笔」污染人格统计
      state.strokes++;
      var t = now();
      if (state.lastPressT) { state.gapSum += t - state.lastPressT; state.gapCount++; }  // 节奏/犹豫
      state.lastPressT = t; state.pressCount++;
    }
    ensureAudio(); emit('press', {});
  }
  function endTouch(speed) {
    var was = state.activeCount;                         // reset 后可能收到滞后的 end：was===0 时全部跳过，不发滞后回弹/事件
    state.activeCount = Math.max(0, was - 1); state.lastInteract = now();
    if (was > 0 && state.activeCount === 0) {            // 最后一个真实触点离开才 Duang（弹完照样定形，不破 No-Undo）
      state.pressing = false;
      state.jiggleT = 0; state.jiggleAmp = Math.min(0.12 + speed * 0.01, 0.32);
      setFace('wobble'); setTimeout(function () { setFace('neutral'); }, 480);
    }
    if (was > 0) emit('release', { speed: speed });
  }
  function onPressStart() { beginTouch(); deformAtPointer(0.9); }
  function onPressMove() {
    state.lastInteract = now();
    var sp = Input.speed;
    deformAtPointer(0.6 + Math.min(sp * 0.04, 1.4));
    setFace(state.mode === 'pull' ? 'stretch' : (sp > 12 ? 'squish' : 'press'));
    clearTimeout(onPressMove._t);
    onPressMove._t = setTimeout(function () { setFace('neutral'); }, 220);
  }
  function onPressEnd() { endTouch(Input.speed); }

  // 形变：命中点附近沿径向推进/拉出，累积不可逆，并夹住防穿心翻面（保证可打印）
  var CLAMP_LO = 0.42, CLAMP_HI = 1.7, normalsDirty = false, _smIdx = [], _smD = [];  // 形变把每个顶点夹在 [LO,HI]×它的基底半径 内 → 任意基底都不塌陷、STL 安全；_sm* 磨圆复用缓冲
  // 顶点邻接（来自三角索引）→ 🫧 磨圆用真·Laplacian（拉向邻居质心，才能把尖锐处真正磨圆）
  var ADJ = (function () {
    var idx = geo.index, n = geo.attributes.position.count, a = [];
    for (var i = 0; i < n; i++) a.push([]);
    function link(p, q) { if (a[p].indexOf(q) < 0) a[p].push(q); }
    for (var t = 0; t < idx.count; t += 3) {
      var x = idx.getX(t), y = idx.getX(t + 1), z = idx.getX(t + 2);
      link(x, y); link(y, x); link(y, z); link(z, y); link(x, z); link(z, x);
    }
    return a;
  })();
  var baseLen = new Float32Array(geo.attributes.position.count);   // 每个顶点的基底半径（随基底形状更新）→ 形变夹紧的相对基准
  function recomputeBaseLen() { for (var i = 0; i < baseLen.length; i++) { var bl = Math.hypot(basePos[i * 3], basePos[i * 3 + 1], basePos[i * 3 + 2]); baseLen[i] = bl > 1e-4 ? bl : 1e-4; } }
  recomputeBaseLen();
  // 在指定 NDC 点形变（显式坐标/速度/模式）→ 鼠标与每只手共用，双手可同时各捏一个点
  var paintCol = new THREE.Color(0xef7d57).convertSRGBToLinear();  // 🎨 当前画笔色（默认=暖陶土，线性存储，见 fillMood 注释）
  // 在指定 NDC 点作用（坐标/速度/工具）→ 鼠标与每只手共用。dent/pull/carve 改几何；smooth 磨圆；paint 只改顶点色。
  function deformAt(xN, yN, strength, speed, mode) {
    if (now() < state.frozenUntil) return;              // freeze 冷却：临时冻结形变（SS.freeze 调试钩子；旋转手势已改 ✌️ 剪刀手）
    ball.updateMatrixWorld();                            // 取最新世界矩阵：raycast 与 worldToLocal 用同一矩阵、与所见一致（不依赖帧时序）
    ndc.set(xN, yN);
    raycaster.setFromCamera(ndc, camera);
    var hits = raycaster.intersectObject(ball, false);
    if (!hits.length) return;
    var hit = hits[0].point.clone();
    ball.worldToLocal(hit);
    if (mode === 'paint') { paintAt(hit); emit('deform', { xN: xN, yN: yN, speed: speed, mode: mode, strength: strength }); return; }
    var pos = geo.attributes.position;
    var smooth = (mode === 'smooth'), carve = (mode === 'carve');
    var infl = (smooth ? 0.2 : carve ? 0.2 : 0.5) * state.R, inflSq = infl * infl;
    if (smooth) {
      // 🫧 磨圆/抛光：把命中半径内顶点拉向「邻居质心」(Laplacian) → 真正削平尖锐边/棱，越磨越圆润
      _smIdx.length = 0; _smD.length = 0;
      for (var i = 0; i < pos.count; i++) {
        tmp.set(pos.getX(i), pos.getY(i), pos.getZ(i));
        var d2 = tmp.distanceToSquared(hit); if (d2 >= inflSq) continue;
        _smIdx.push(i); _smD.push(d2);
      }
      var amt = Math.min(0.8, 0.55 * strength);
      for (var k = 0; k < _smIdx.length; k++) {            // 单轮 Laplacian：拉向邻居质心，磨圆且可控（避免一笔削平）
        var j = _smIdx[k], nb = ADJ[j], nn = nb.length; if (!nn) continue;
        var cx = 0, cy = 0, cz = 0;
        for (var m = 0; m < nn; m++) { cx += pos.getX(nb[m]); cy += pos.getY(nb[m]); cz += pos.getZ(nb[m]); }
        cx /= nn; cy /= nn; cz /= nn;                      // 邻居质心
        var fo = 0.5 * (Math.cos(Math.PI * Math.sqrt(_smD[k]) / infl) + 1) * amt;
        var nx = pos.getX(j) + (cx - pos.getX(j)) * fo, ny = pos.getY(j) + (cy - pos.getY(j)) * fo, nz = pos.getZ(j) + (cz - pos.getZ(j)) * fo;
        tmp.set(nx, ny, nz); var bl = baseLen[j], L = tmp.length() || 1e-6, cl = Math.max(CLAMP_LO * bl, Math.min(CLAMP_HI * bl, L)); // 夹在基底半径的 [LO,HI] 内（防穿心/外溢，任意基底 STL 安全）
        if (cl !== L) tmp.multiplyScalar(cl / L);
        pos.setXYZ(j, tmp.x, tmp.y, tmp.z);
      }
    } else {
      // 📥戳 / 📤拉 / 🔪刻刀：沿径向收缩/突出；刻刀半径更小、位移更大、可切更深
      var step = (carve ? 0.05 : 0.022) * state.R * strength * (mode === 'pull' ? -1 : 1);
      var loF = carve ? 0.28 : CLAMP_LO;                 // 刻刀可切更深（仍 > 0×基底半径 防穿心，STL 安全）
      for (var n = 0; n < pos.count; n++) {
        tmp.set(pos.getX(n), pos.getY(n), pos.getZ(n));
        var d2b = tmp.distanceToSquared(hit); if (d2b >= inflSq) continue;
        var falloff = 0.5 * (Math.cos(Math.PI * Math.sqrt(d2b) / infl) + 1);
        var len2 = tmp.length() || 1e-6, bln = baseLen[n];
        var nl2 = Math.max(loF * bln, Math.min(CLAMP_HI * bln, len2 - step * falloff));  // 夹在该顶点基底半径的相对带内 → 任意基底不塌陷
        tmp.multiplyScalar(nl2 / len2); pos.setXYZ(n, tmp.x, tmp.y, tmp.z);
      }
    }
    pos.needsUpdate = true;
    geo.computeBoundingSphere();                        // 包围球随时新鲜（raycast 依赖）；法线重算节流到每帧
    normalsDirty = true;
    state.spSum += speed; state.spCount++; if (speed > state.spMax) state.spMax = speed;
    if (mode === 'pull') state.pulls++; else state.dents++;  // carve/smooth 记为 dent 类（向内/塑形）
    playSquish(speed);
    emit('deform', { xN: xN, yN: yN, speed: speed, mode: mode, strength: strength });
  }
  // 🎨 顶点着色：命中区域内把顶点色软刷向 paintCol（不动几何，STL 仍兼容）
  function paintAt(hit) {
    var pos = geo.attributes.position, col = geo.attributes.color, infl = 0.42 * state.R, inflSq = infl * infl;
    for (var i = 0; i < pos.count; i++) {
      tmp.set(pos.getX(i), pos.getY(i), pos.getZ(i));
      var d2 = tmp.distanceToSquared(hit); if (d2 >= inflSq) continue;
      var fo = 0.5 * (Math.cos(Math.PI * Math.sqrt(d2) / infl) + 1) * 0.8;
      col.setXYZ(i, col.getX(i) + (paintCol.r - col.getX(i)) * fo,
                    col.getY(i) + (paintCol.g - col.getY(i)) * fo,
                    col.getZ(i) + (paintCol.b - col.getZ(i)) * fo);
      painted[i] = 1;
    }
    col.needsUpdate = true;
  }
  function deformAtPointer(strength) { deformAt(Input.xN, Input.yN, strength, Input.speed, state.mode); }
  // 外部 provider 连续驱动一个捏点（手势每帧、每只手各调一次）——独立于 press/release 生命周期
  function kneadAt(xN, yN, speed, mode) {
    state.lastInteract = now();
    deformAt(xN, yN, 0.6 + Math.min(speed * 0.04, 1.4), speed, mode || state.mode);
  }

  // ============ 会变的脸 ============
  var faceEl = document.getElementById('face');
  function setFace(name) { faceEl.textContent = FACE[name] || FACE.neutral; faceEl.className = 'face ' + name; }

  // ============ 轻量 toast（非阻塞，统一承接前置条件提示）============
  var toastEl = document.createElement('div'); toastEl.id = 'ss-toast'; document.body.appendChild(toastEl);
  var toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg; toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 1900);
  }

  // 「分享卡」可用性 = 是否已生成人格（渐进式披露：生成前禁用，暗示「先生成、再分享」的顺序）
  function syncShare() { document.getElementById('shareBtn').disabled = !lastPersona; }

  // ============ ASMR 音效（合成，无需素材）============
  var actx = null, noiseBuf = null, lastSnd = 0;
  function ensureAudio() {
    if (actx || state.muted) return;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      actx = new AC();
      var n = Math.floor(actx.sampleRate * 0.3);
      noiseBuf = actx.createBuffer(1, n, actx.sampleRate);
      var ch = noiseBuf.getChannelData(0);
      for (var i = 0; i < n; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / n);
    } catch (e) { actx = null; }
  }
  function playSquish(speed) {
    if (!actx || state.muted) return;
    var t = now(); if (t - lastSnd < 60) return; lastSnd = t;
    try {
      var src = actx.createBufferSource(); src.buffer = noiseBuf;
      src.playbackRate.value = 0.7 + Math.min(speed * 0.05, 1.6);
      var lp = actx.createBiquadFilter(); lp.type = 'lowpass';
      lp.frequency.value = 500 + Math.min(speed * 60, 2500);
      var g = actx.createGain(); g.gain.value = Math.min(0.05 + speed * 0.006, 0.18);
      src.connect(lp); lp.connect(g); g.connect(actx.destination);
      src.start();
    } catch (e) {}
  }
  // 里程碑/成形提示音（共用同一个 AudioContext，evolve 经 SS.ding 调用，避免第二个上下文）
  function ding(f0, f1, vol) {
    ensureAudio(); if (!actx || state.muted) return;
    try {
      var t = actx.currentTime, o = actx.createOscillator(), g = actx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + 0.16);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
      o.connect(g); g.connect(actx.destination); o.start(); o.stop(t + 0.42);
    } catch (e) {}
  }

  // ============ 渲染循环：呼吸 + 松手 Duang（不自转：保持正面朝向才能戳哪儿落哪儿、捏出对称造型）============
  var clock = new THREE.Clock();
  function animate() {
    requestAnimationFrame(animate);
    var dt = clock.getDelta();
    if (normalsDirty) { geo.computeVertexNormals(); normalsDirty = false; }   // 形变后的法线重算，节流到每帧一次
    // 去掉 idle 自转：坐标映射(worldToLocal)本就正确，但自转让「正面」漂移 → 连续戳落在不同经度，无法对称。球固定正面。
    var breathe = reduceMotion ? 1 : 1 + Math.sin(now() * 0.0015) * 0.012;
    var sy = 1;
    if (state.jiggleT < 2) {
      state.jiggleT += dt;
      sy = 1 + state.jiggleAmp * Math.sin(state.jiggleT * 26) * Math.exp(-state.jiggleT * 7);
    }
    var sx = 1 / Math.sqrt(sy);
    ball.scale.set(breathe * sx, breathe * sy, breathe * sx);
    // --sx/--sy 写在 stage 上：face 与 evolve 萌点覆盖层共用同一套形变缩放（一起呼吸、一起 Duang）
    stage.style.setProperty('--sx', (breathe * sx).toFixed(3));
    stage.style.setProperty('--sy', (breathe * sy).toFixed(3));
    updateBallScreen();
    renderer.render(scene, camera);
  }

  // 球心 + 半径投影到屏幕像素（基准半径，呼吸/Duang 通过 --sx/--sy 叠加，避免重复计算）
  var _pc = new THREE.Vector3(), _pe = new THREE.Vector3();
  function updateBallScreen() {
    var w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;                                // 容器 0 尺寸时跳过，避免 ballScreen 出 NaN
    _pc.set(0, 0, 0).project(camera);
    _pe.set(0, state.faceR, 0).project(camera);          // 贴脸半径随基底（饼更扁→更小），避免覆盖层与形状不匹配
    var cy = (-_pc.y * 0.5 + 0.5) * h, ey = (-_pe.y * 0.5 + 0.5) * h;
    state.ballScreen.cx = (_pc.x * 0.5 + 0.5) * w;
    state.ballScreen.cy = cy;
    state.ballScreen.r = Math.abs(cy - ey);
  }

  function resize() {
    var w = stage.clientWidth, h = stage.clientHeight;
    renderer.setSize(w, h, false);
    var a = (w / h) || 1;                             // 正交：按宽高比展开左右边界，保证形状不被拉伸
    var need = state.shapeExtent || 1;
    // 取景：基准 1.85（比原来略拉远）→ 画板变大但模型不变大，模型四周多出可操作余量；
    // 仅当形状更大(如兔耳)或竖屏装不下时，再扩大视野把它装进来。
    var V = Math.max(1.85, need * 1.12, need / a);
    camera.left = -V * a; camera.right = V * a; camera.top = V; camera.bottom = -V;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);

  // ============ 特征（让 AI 真的“看见”你捏成什么样）============
  function computeFeatures() {
    var pos = geo.attributes.position, maxDev = 0, sx = 0, sy = 0, sz = 0;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      var r = Math.sqrt(x * x + y * y + z * z), bl = baseLen[i];
      var dev = Math.abs(r - bl) / bl;                   // 相对各自基底半径的形变量（任意基底通用）
      if (dev > maxDev) maxDev = dev;
      sx += x; sy += y; sz += z;
    }
    var com = Math.sqrt(sx * sx + sy * sy + sz * sz) / pos.count / state.R; // 质心偏移 ≈ 非对称度
    return { deform: +maxDev.toFixed(2), asym: +com.toFixed(3), strokes: state.strokes };
  }

  // ============ 捏法签名：「懂我」= 读你怎么捏（速度/力度/反复/拉扯），不只看捏成啥 ============
  function kneadStyle() {
    var avg = state.spCount ? state.spSum / state.spCount : 0;
    var total = state.dents + state.pulls, pullRatio = total ? state.pulls / total : 0;
    var label, vibe;
    if (state.strokes === 0) { label = '还没捏'; vibe = '它还是一团等待被理解的情绪'; }
    else if (avg > 13 && state.spMax > 20) { label = '暴躁'; vibe = '又快又狠，像在发泄'; }
    else if (avg < 5) { label = '温柔'; vibe = '轻轻慢慢，舍不得用力'; }
    else if (pullRatio > 0.5) { label = '干脆'; vibe = '大开大合往外拉，像想甩开什么'; }
    else if (state.pressCount >= 6 && avg < 10) { label = '纠结'; vibe = '一下一下反复，犹豫了很多次'; }
    else { label = '随性'; vibe = '想到哪捏到哪，挺自在'; }
    return { avgSpeed: +avg.toFixed(1), maxSpeed: +state.spMax.toFixed(1), pullRatio: +pullRatio.toFixed(2), pressCount: state.pressCount, label: label, vibe: vibe };
  }

  // ============ 形象快照：把「WebGL 球体 + 萌点 SVG 覆盖层(眼/耳/腮红/嘴/星光)」合成为一张正方 PNG ============
  // 旧版痛点：① 只截 renderer.domElement（裸球、没脸——萌点是叠在 DOM 上的独立 SVG 层，没被截进去）；
  //          ② 把宽画布(如 1146×825)整帧硬塞进 720² → 圆球被横向压扁成竖蛋。
  // 方案：以 ballScreen 为基准做「正方裁剪」(方→方，不拉伸)，再把当前 #ev-creature 的 SVG
  //      （内联计算样式 → 当前表情/层级/耳朵忠实还原）按同一坐标系叠加上去 → 真·当前形象。
  var EVSVG_VB = { x: -18, y: -24, w: 136, h: 136 };         // 比 0..100 视框外扩：容纳被 overflow:visible 画到框外的耳尖/星光
  // 覆盖层离球心的最大半边距(单位 r)：直接由 EVSVG_VB 派生（=74/50=1.48）→ viewBox 一改，裁剪边长自动跟随，不和魔法数失同步
  var EVSVG_HALF = Math.max(50 - EVSVG_VB.x, EVSVG_VB.x + EVSVG_VB.w - 50, 50 - EVSVG_VB.y, EVSVG_VB.y + EVSVG_VB.h - 50) / 50;
  function snapshotSVG() {                                    // 序列化萌点 SVG（把 CSS 计算样式内联进去 → 当作 <img> 光栅化时表情/可见性一致）
    var src = document.querySelector('#ev-creature svg');
    if (!src) return null;
    var PROPS = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'display', 'visibility', 'transform', 'transform-origin', 'transform-box'];
    function inline(s, d) {
      var cs = getComputedStyle(s), out = '';
      for (var k = 0; k < PROPS.length; k++) { var v = cs.getPropertyValue(PROPS[k]); if (v) out += PROPS[k] + ':' + v + ';'; }
      d.setAttribute('style', out);
    }
    var clone = src.cloneNode(true);
    inline(src, clone);
    var ss = src.querySelectorAll('*'), ds = clone.querySelectorAll('*');
    for (var i = 0; i < ss.length; i++) inline(ss[i], ds[i]);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('viewBox', EVSVG_VB.x + ' ' + EVSVG_VB.y + ' ' + EVSVG_VB.w + ' ' + EVSVG_VB.h);
    clone.setAttribute('width', EVSVG_VB.w); clone.setAttribute('height', EVSVG_VB.h);
    try { return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(clone)); }
    catch (e) { return null; }
  }
  function captureCreature() {                                // → Promise<dataURL>：当前形象的正方快照（球+脸/耳）
    return new Promise(function (resolve) {
      var cv = renderer.domElement;
      var b = state.ballScreen, OUT = 720;
      var fallback = function () { try { return cv.toDataURL('image/png'); } catch (e) { return null; } };
      if (!b || !(b.r > 0)) { renderer.render(scene, camera); resolve(fallback()); return; } // 拿不到球度量时退回旧行为，不崩
      var r = b.r, rFull = r * ((state.shapeExtent || 1) / (state.faceR || 1));
      var half = Math.max(rFull, EVSVG_HALF * r) * 1.12, Sq = half * 2; // 裁剪边长：同时容下 3D 耳(rFull) 与 SVG 覆盖层(EVSVG_HALF·r)
      var pr = (cv.width / stage.clientWidth) || 1;          // 渲染像素比：CSS px → canvas px
      var oc = document.createElement('canvas'); oc.width = OUT; oc.height = OUT;
      var octx = oc.getContext('2d');
      var savedScale = ball.scale.clone();                   // 快照取「静止位姿」：临时抹掉呼吸/Duang 缩放，让球与(不带缩放的)萌点覆盖层同源对齐(=ballScreen 基准半径)
      ball.scale.set(1, 1, 1); renderer.render(scene, camera);
      octx.drawImage(cv, (b.cx - half) * pr, (b.cy - half) * pr, Sq * pr, Sq * pr, 0, 0, OUT, OUT); // 方→方裁剪，球不变形
      ball.scale.copy(savedScale);                           // 立即恢复，下一帧 animate() 也会重设，无可见闪烁
      var done = function () { try { resolve(oc.toDataURL('image/png')); } catch (e) { resolve(fallback()); } };
      var url = document.getElementById('ev-creature').classList.contains('show') ? snapshotSVG() : null;
      if (url) {
        var im = new Image();
        im.onload = function () {
          var k = OUT / Sq, u = (2 * r) / 100;               // u：每个 SVG 单位 → CSS px（覆盖层框=2r 对应 100 单位）
          var left = (b.cx - r) + EVSVG_VB.x * u, top = (b.cy - r) + EVSVG_VB.y * u;  // 外扩视框在屏幕上的左上角
          octx.drawImage(im, (left - (b.cx - half)) * k, (top - (b.cy - half)) * k, EVSVG_VB.w * u * k, EVSVG_VB.h * u * k);
          done();
        };
        im.onerror = done; im.src = url;
      } else {                                                // tier0 兜底：还没长出萌点时，把当前文字脸贴到球心
        var f = document.getElementById('face');
        if (f && f.textContent) {
          octx.fillStyle = getComputedStyle(f).color || '#403a33';
          octx.textAlign = 'center'; octx.textBaseline = 'middle';
          octx.font = '700 ' + Math.round(OUT * 0.17) + 'px system-ui,sans-serif';
          octx.fillText(f.textContent, OUT / 2, OUT * 0.47);
        }
        done();
      }
    });
  }

  // ============ ① AI 设定集（离线生成 + 真·视觉 AI 钩子）============
  function generatePersona() {
    var f = computeFeatures();
    return captureCreature().then(function (image) {
      state.lastImage = image;                               // 现在是「球+萌点覆盖层」合成的正方图（含脸/耳，喂 AI 也用这张）
      var cfg = window.SOULSQUEEZE_CONFIG || {};
      var p;
      if (cfg.aiEndpoint) {
        // 真·能看图的 AI：把截图+特征发给你的后端中转（避免浏览器直连泄露 key / CORS）
        p = fetch(cfg.aiEndpoint, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mood: state.mood, features: f, image: image })
        }).then(function (r) { return r.json(); })
          .then(function (d) { return d && d.name ? d : offlinePersona(f); })
          .catch(function (e) { console.warn('AI endpoint 失败，回退离线生成', e); return offlinePersona(f); });
      } else {
        p = Promise.resolve(offlinePersona(f));
      }
      // _features 在唯一出口统一附加，任何返回路径都不会漏（showCard 依赖 p._features）
      return p.then(function (persona) { persona._features = f; return persona; });
    });
  }

  function offlinePersona(f) {
    var m = MOODS[state.mood];
    var ks = kneadStyle();
    var name = pick(m.adj) + pick(m.words);
    var ing = [
      Math.round(f.deform * 100) + '% 没说出口的「我没事」',
      f.strokes + ' 道反复纠结捏出的褶皱',
      f.asym > 0.12 ? '1 边没藏住的、歪掉的体面' : '勉强维持住的对称感',
      '1 段「' + ks.label + '」的捏法 —— ' + ks.vibe   // 懂我：把「你怎么捏」写进成分表
    ];
    var style = pick(STYLES);
    // 捏法开场白：让每张卡都先说出「你刚刚是怎么捏的」，再接语气评语
    var KO = {
      '暴躁': '你捏得又快又狠，它全替你接住了。',
      '温柔': '你下手很轻，它好像被好好对待了。',
      '纠结': '你反反复复捏了好多次，犹豫都留在它身上了。',
      '干脆': '你大开大合地拉扯，像想把什么甩开。',
      '随性': '你想到哪捏到哪，它也跟着自在。',
      '还没捏': ''
    };
    var C = {
      '毒舌': '捏成这样还想要个好名字？行吧，就叫「' + name + '」。歪是歪了点，但起码是你亲手歪的，比那些完美得没灵魂的强多了。',
      '呆萌': '哇…它叫「' + name + '」！虽然坑坑洼洼，但它超努力地在当一个圆。它说今天也辛苦你啦，要乖乖被抱一下。',
      '丧丧': '「' + name + '」。捏得乱七八糟，跟今天差不多。不过没关系，丑也是活着的证据，明天还丑，那就明天再说。',
      '中二': '觉醒吧——「' + name + '」，承载你今日全部情绪能量的不可逆形体。每一道凹陷，都是你与完美主义交战留下的勋章。',
      '慈祥长辈': '孩子，这个「' + name + '」捏得挺好。不圆怕什么，人也没谁是圆的。歪一点、缺一块，照样值得被好好喜欢。'
    };
    var opener = KO[ks.label] || '';
    return { name: name, ingredients: ing, comment: (opener ? opener + ' ' : '') + C[style], style: style, knead: ks };
  }

  // ============ 设定集卡片 UI ============
  function showCard() {
    // 前置条件：没捏过就没有可解读的形状 —— 友好拦截，避免生成「0% / 0 道褶皱」这类自相矛盾的文案
    if (state.strokes === 0) { toast('还没捏呢～先把它戳两下，再生成设定集'); return; }
    var btn = document.getElementById('genBtn');
    btn.disabled = true; btn.textContent = '生成中…';
    generatePersona().then(function (p) {
      btn.disabled = false; btn.textContent = '生成设定集';
      lastPersona = p; syncShare();
      var ci = document.getElementById('cardShape');         // 设定集首图：把你刚刚捏出的「当前形象」摆上去
      if (ci) { if (state.lastImage) { ci.src = state.lastImage; ci.style.display = ''; } else { ci.style.display = 'none'; } }
      document.getElementById('cardName').textContent = p.name;
      var ul = document.getElementById('cardIngredients'); ul.innerHTML = '';
      p.ingredients.forEach(function (t) { var li = document.createElement('li'); li.textContent = t; ul.appendChild(li); });
      document.getElementById('cardComment').textContent = p.comment;
      document.getElementById('cardStyle').textContent = p.style ? ('语气 · ' + p.style) : '';
      document.getElementById('cardFeat').textContent = '变形度 ' + p._features.deform + ' · 褶皱 ' + p._features.strokes + ' · 歪斜 ' + p._features.asym + (p.knead ? ' · 手法「' + p.knead.label + '」' : '');
      document.getElementById('cardModal').classList.add('show');
    });
  }

  // ============ ③ 分享卡（竖版 9:16，可保存）============
  function loadImg(src) { return new Promise(function (res) { var i = new Image(); i.onload = function () { res(i); }; i.onerror = function () { res(null); }; i.src = src; }); }
  function hexStr(c) { return '#' + ('000000' + c.toString(16)).slice(-6); }
  function hexA(hex, a) { var n = parseInt(hex.slice(1), 16); return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')'; }
  function wrapText(ctx, text, x, y, maxW, lh) {
    var line = '';
    for (var i = 0; i < text.length; i++) {
      var t = line + text[i];
      if (ctx.measureText(t).width > maxW) { ctx.fillText(line, x, y); line = text[i]; y += lh; }
      else line = t;
    }
    if (line) ctx.fillText(line, x, y);
    return y;
  }
  function drawFauxQR(ctx, x, y, s) {
    ctx.fillStyle = '#fff'; ctx.fillRect(x - 10, y - 10, s + 20, s + 20);
    var n = 11, cell = s / n; ctx.fillStyle = '#403a33';
    for (var i = 0; i < n; i++) for (var j = 0; j < n; j++) if (Math.random() > 0.55) ctx.fillRect(x + i * cell, y + j * cell, cell - 1, cell - 1);
    function finder(fx, fy) {
      ctx.fillStyle = '#403a33'; ctx.fillRect(fx, fy, cell * 3, cell * 3);
      ctx.fillStyle = '#fff'; ctx.fillRect(fx + cell * 0.6, fy + cell * 0.6, cell * 1.8, cell * 1.8);
      ctx.fillStyle = '#403a33'; ctx.fillRect(fx + cell, fy + cell, cell, cell);
    }
    finder(x, y); finder(x + cell * (n - 3), y); finder(x, y + cell * (n - 3));
  }

  function buildShareCard() {
    if (!lastPersona) return Promise.resolve(null);
    var W = 1080, H = 1920, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var ctx = cv.getContext('2d');
    var col = hexStr(MOODS[state.mood].color);
    var g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#fffaf2'); g.addColorStop(1, '#f4ece0');  // 暖纸底（替代暗紫黑）
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    var rg = ctx.createRadialGradient(W / 2, 720, 40, W / 2, 720, 660);
    rg.addColorStop(0, hexA(col, 0.34)); rg.addColorStop(1, hexA(col, 0));   // 球后心情柔光（淡）
    ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#403a33'; ctx.font = 'bold 52px "PingFang SC",system-ui,sans-serif';  // 暖墨标题
    ctx.fillText('SoulSqueeze · 噗叽捏捏', W / 2, 140);
    ctx.fillStyle = '#c9744f'; ctx.font = '600 34px "PingFang SC",system-ui'; ctx.fillText('今日心情 · ' + state.mood, W / 2, 200);  // 陶土强调色
    return loadImg(state.lastImage).then(function (img) {
      if (img) { var s = 720; ctx.drawImage(img, (W - s) / 2, 290, s, s); }
      ctx.textAlign = 'center'; ctx.fillStyle = '#403a33'; ctx.font = 'bold 64px "PingFang SC",system-ui';
      ctx.fillText(lastPersona.name, W / 2, 1120);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#c9744f'; ctx.font = '700 30px "PingFang SC",system-ui'; ctx.fillText('成分表', 150, 1200);
      ctx.fillStyle = '#5a5247'; ctx.font = '30px "PingFang SC",system-ui';
      var yy = 1200;
      lastPersona.ingredients.forEach(function (t) { yy += 48; ctx.fillText('· ' + t, 150, yy); });
      yy += 76; ctx.fillStyle = '#c9744f'; ctx.font = '700 30px "PingFang SC",system-ui'; ctx.fillText('AI 治愈评语', 150, yy);
      ctx.fillStyle = '#403a33'; ctx.font = '30px "PingFang SC",system-ui';
      wrapText(ctx, lastPersona.comment, 150, yy + 52, W - 300, 46);
      ctx.textAlign = 'center'; ctx.fillStyle = '#8a7d6b'; ctx.font = '26px system-ui';
      ctx.fillText('扫码，也捏一个属于你的今天', W / 2, H - 160);
      drawFauxQR(ctx, W / 2 - 70, H - 130, 140);
      return cv;
    });
  }

  function downloadURL(url, name) { var a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); }

  function shareCard() {
    if (!lastPersona) { toast('先点「生成设定集」，再来分享～'); return; }
    buildShareCard().then(function (cv) { if (cv) downloadURL(cv.toDataURL('image/png'), 'soulsqueeze_' + Date.now() + '.png'); });
  }

  // ============ STL 导出（自写 ASCII，含防穿心夹紧已在形变里做）============
  function exportSTL() {
    var oldScale = ball.scale.clone(); ball.scale.set(1, 1, 1);
    var pos = geo.attributes.position, idx = geo.index, S = 30; // mm 放大
    var a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    var ab = new THREE.Vector3(), ac = new THREE.Vector3(), nor = new THREE.Vector3();
    var s = 'solid soulsqueeze\n';
    function tri(i0, i1, i2) {
      a.set(pos.getX(i0), pos.getY(i0), pos.getZ(i0));
      b.set(pos.getX(i1), pos.getY(i1), pos.getZ(i1));
      c.set(pos.getX(i2), pos.getY(i2), pos.getZ(i2));
      ab.subVectors(b, a); ac.subVectors(c, a); nor.crossVectors(ab, ac).normalize();
      s += 'facet normal ' + nor.x + ' ' + nor.y + ' ' + nor.z + '\n outer loop\n';
      s += '  vertex ' + a.x * S + ' ' + a.y * S + ' ' + a.z * S + '\n';
      s += '  vertex ' + b.x * S + ' ' + b.y * S + ' ' + b.z * S + '\n';
      s += '  vertex ' + c.x * S + ' ' + c.y * S + ' ' + c.z * S + '\n';
      s += ' endloop\nendfacet\n';
    }
    if (idx) { for (var i = 0; i < idx.count; i += 3) tri(idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)); }
    else { for (var j = 0; j < pos.count; j += 3) tri(j, j + 1, j + 2); }
    s += 'endsolid soulsqueeze\n';
    ball.scale.copy(oldScale);
    downloadURL('data:model/stl;charset=utf-8,' + encodeURIComponent(s), 'soulsqueeze_' + Date.now() + '.stl');
  }

  // ============ 🧩 基底形状（球/方/蛋/饼）+ Q 版小动物预设 ============
  // 全部由「单位球 unit」重映射而来：拓扑/索引/邻接/顶点色缓冲都不变，只改顶点位置 → 切换零成本，磨圆/STL/手势全兼容。
  function lerp(a, b, t) { return a + (b - a) * t; }
  function nrm(v) { var l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
  function bumpFn(parts) {                              // 在若干方向上把表面向外鼓出 → 耳朵/眼包等萌点（沿径向，star-convex，STL 安全）
    return function (x, y, z, p) {
      for (var k = 0; k < parts.length; k++) {
        var e = parts[k], dot = x * e.d[0] + y * e.d[1] + z * e.d[2];   // x,y,z 是单位方向
        if (dot <= e.cw) continue;
        var t = (dot - e.cw) / (1 - e.cw), g = Math.pow(t, e.sharp || 1);
        var pl = Math.hypot(p[0], p[1], p[2]) || 1e-6, amp = e.amp * g;
        p[0] += p[0] / pl * amp; p[1] += p[1] / pl * amp; p[2] += p[2] / pl * amp;
      }
      return p;
    };
  }
  var BODY = {
    sphere: function (x, y, z) { return [x, y, z]; },
    cube: function (x, y, z) { var m = Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) || 1e-6, k = 0.72; return [lerp(x, x / m, k), lerp(y, y / m, k), lerp(z, z / m, k)]; },  // 圆角立方体
    egg: function (x, y, z) { return [x * 0.84, y * 1.34, z * 0.84]; },   // 竖椭圆/蛋
    disc: function (x, y, z) { return [x * 1.26, y * 0.62, z * 1.26]; }    // 扁圆饼
  };
  var EARS = {
    rabbit: bumpFn([{ d: nrm([-0.38, 1, 0.12]), cw: 0.96, amp: 1.0, sharp: 1.3 }, { d: nrm([0.38, 1, 0.12]), cw: 0.96, amp: 1.0, sharp: 1.3 }]),  // 两耳略分开+收窄，极限拉伸不自交
    cat: bumpFn([{ d: nrm([-0.6, 0.92, 0.1]), cw: 0.93, amp: 0.55, sharp: 2.4 }, { d: nrm([0.6, 0.92, 0.1]), cw: 0.93, amp: 0.55, sharp: 2.4 }]),
    bear: bumpFn([{ d: nrm([-0.72, 0.68, 0]), cw: 0.9, amp: 0.42, sharp: 0.8 }, { d: nrm([0.72, 0.68, 0]), cw: 0.9, amp: 0.42, sharp: 0.8 }]),
    frog: bumpFn([{ d: nrm([-0.42, 0.86, 0.3]), cw: 0.95, amp: 0.42, sharp: 0.7 }, { d: nrm([0.42, 0.86, 0.3]), cw: 0.95, amp: 0.42, sharp: 0.7 }])
  };
  var SHAPES = {
    sphere: { label: '球 🟠', body: BODY.sphere },
    cube: { label: '方块 🧊', body: BODY.cube },
    egg: { label: '蛋 🥚', body: BODY.egg },
    disc: { label: '饼 🫓', body: BODY.disc, face: 0.66 },
    rabbit: { label: '兔 🐰', body: BODY.sphere, deco: EARS.rabbit },
    cat: { label: '猫 🐱', body: BODY.sphere, deco: EARS.cat },
    bear: { label: '熊 🐻', body: BODY.sphere, deco: EARS.bear },
    frog: { label: '蛙 🐸', body: BODY.egg, deco: EARS.frog }
  };
  function setBaseShape(kind, announce) {               // 把单位球重映射成 kind 形状 → 写进 basePos，然后 reset 应用 + 取景自适应
    var S = SHAPES[kind]; if (!S) return;
    state.shape = kind;
    var ext = 0;
    for (var i = 0; i < baseLen.length; i++) {
      var p = S.body(unit[i * 3], unit[i * 3 + 1], unit[i * 3 + 2]);
      if (S.deco) p = S.deco(unit[i * 3], unit[i * 3 + 1], unit[i * 3 + 2], p);
      basePos[i * 3] = p[0]; basePos[i * 3 + 1] = p[1]; basePos[i * 3 + 2] = p[2];
      var e = Math.hypot(p[0], p[1], p[2]); if (e > ext) ext = e;   // 真实半径（含斜向耳顶不低估）→ 取景/贴脸精确
    }
    state.shapeExtent = ext || 1;
    state.faceR = S.face || 1;                          // evolve 贴脸覆盖层参考半径
    recomputeBaseLen();                                 // 夹紧基准随新基底更新
    var savedTool = state.mode;                         // 换形状后保留当前工具，别静默打回「戳」
    resize();                                           // 先更新相机取景，再 reset → evolve 拿到正确 ballScreen（不闪一帧）
    reset();                                            // 顶点回到新 basePos + 清涂鸦 + evolve 归零
    if (savedTool && savedTool !== state.mode) setTool(savedTool, false);
    Array.prototype.forEach.call(document.querySelectorAll('.shape-chip'), function (b) { b.classList.toggle('on', b.getAttribute('data-shape') === kind); });
    if (announce) toast('已换基底：' + S.label);
  }

  // ============ 心情条 / 重置 ============
  function buildMoodBar() {
    var bar = document.getElementById('moodBar');
    Object.keys(MOODS).forEach(function (k) {
      var b = document.createElement('button');
      b.className = 'mood' + (k === state.mood ? ' on' : ''); b.textContent = k;
      b.style.setProperty('--mc', hexStr(MOODS[k].color));
      b.onclick = function () {
        state.mood = k;
        Array.prototype.forEach.call(bar.children, function (c) { c.classList.remove('on'); });
        b.classList.add('on'); fillMood();               // 顶点色重铺到新心情（已涂鸦的保留）
      };
      bar.appendChild(b);
    });
  }
  function reset() {
    geo.attributes.position.array.set(basePos); geo.attributes.position.needsUpdate = true;
    geo.computeVertexNormals(); geo.computeBoundingSphere();
    painted.fill(0); fillMood();                          // 🎨 颜色复位到心情色，清空涂鸦
    state.strokes = 0; state.jiggleT = 999; lastPersona = null;
    state.spSum = state.spCount = state.spMax = state.dents = state.pulls = 0; // 捏法统计归零
    state.pressCount = state.lastPressT = state.gapSum = state.gapCount = 0;
    state.activeCount = 0; state.pressing = false;      // 清掉可能残留的活跃触点
    state.frozenUntil = 0; state._shifting = false; state._prevMode = null; setTool('dent', false); // 冻结解除、工具回「戳」、Shift 态清空
    setFace('neutral'); syncShare(); closeToolPanel();  // 重置时也收起工具面板，避免停在旧高亮态
    emit('reset', {});                                  // evolve 据此清空成形度/萌点
  }

  // ============ 工具盘 / 调色板 / 全息 HUD / 手势响应 ============
  // 工具模型：state.mode 持「工具身份」。dent/pull/carve/smooth 改几何（pull 反向、carve 窄深、smooth 磨圆）；
  // paint 只改顶点色、不动几何。🖐 张掌持握 ~380ms → 打开右上角工具面板「看着选」（取代盲切循环）；磨圆/画笔同样在面板/工具条里选。
  var TOOL_LABEL = { dent: '戳 📥', pull: '拉 📤', carve: '刻刀 🔪', smooth: '磨圆 🫧', paint: '画笔 🎨' };
  var CYCLE = ['dent', 'pull', 'carve'];                 // 🖐 张掌循环顺序
  var hudEl = document.createElement('div'); hudEl.id = 'hud'; hudEl.className = 'hud'; stage.appendChild(hudEl);
  function showHud(text) {                               // 屏幕中央弹一行全息字，自动淡出
    hudEl.textContent = text; hudEl.classList.add('show');
    clearTimeout(showHud._t); showHud._t = setTimeout(function () { hudEl.classList.remove('show'); }, 1100);
  }
  // 🎨 调色板（多巴胺色，选画笔时显示）
  var DOPA = ['#ef7d57', '#f4a259', '#f6c66b', '#8fbf8f', '#7fcabb', '#9aa0e0', '#e88fb0', '#fff7ec'];  // 蜡笔/水粉色：仍多彩可创作，但偏暖降饱和，配暖纸不刺眼
  var palette = document.createElement('div'); palette.id = 'palette'; palette.className = 'palette';
  DOPA.forEach(function (hex, i) {
    var s = document.createElement('button'); s.className = 'swatch' + (i === 0 ? ' on' : '');
    s.style.background = hex; s.setAttribute('data-hex', hex);
    s.onclick = function () { setPaint(hex); };
    palette.appendChild(s);
  });
  stage.appendChild(palette);
  function setPaint(hex) {
    paintCol.set(hex).convertSRGBToLinear();
    Array.prototype.forEach.call(palette.children, function (b) { b.classList.toggle('on', b.getAttribute('data-hex') === hex); });
  }
  function setTool(tool, announce) {                     // 选工具：state.mode + 工具条高亮 + 光标形态 + 画笔时露调色板
    if (!TOOL_LABEL[tool]) return;
    state.mode = tool;
    Array.prototype.forEach.call(document.querySelectorAll('.tool-chip'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-tool') === tool);
    });
    stage.setAttribute('data-tool', tool);               // 驱动光标形态（刻刀 → 小刀图案）
    palette.classList.toggle('show', tool === 'paint');
    if (toolDockCur) toolDockCur.textContent = TOOL_LABEL[tool];   // 右上角入口同步显示当前工具
    if (announce) showHud('已切换至：' + TOOL_LABEL[tool]);
  }
  function toggleMode() {                                // 戳 → 拉 → 刻刀 循环（保留给调试/E2E；手势已改为「打开面板看着选」）
    var next = CYCLE[(CYCLE.indexOf(state.mode) + 1) % CYCLE.length];
    setTool(next, false); showHud('已切换至：' + TOOL_LABEL[next]);
  }
  function freeze(ms) { state.frozenUntil = now() + (ms || 300); }   // 冻结形变（✊ 现改为旋转；freeze 仅留作 SS 调试钩子）
  var ROT = 3.2;                                                     // 旋转灵敏度：半屏拖拽 ≈ 90°
  var ROT_X_CLAMP = 1.3;                                            // X 轴限幅（弧度）：避免翻底朝天（±74°）
  function rotateBall(dxN, dyN) {                                    // ✊ 手势 / 🖱️ 右键拖拽：抓住转模型（用户主控，非 idle 自转）
    ball.rotation.y += dxN * ROT;                                    // 左右拖 = 转看侧面/背面（turntable）
    ball.rotation.x = Math.max(-ROT_X_CLAMP, Math.min(ROT_X_CLAMP, ball.rotation.x + dyN * ROT));  // 上下拖 = 看顶/底，限幅避免翻底朝天
    ball.updateMatrixWorld();                                        // 立即刷新世界矩阵：下一次 raycast/worldToLocal 与所见一致（戳哪儿仍落哪儿）
  }

  // 🧰 工具面板：右上角单独入口。点按 toolToggle 或 🖐 张掌手势打开 → 看着选工具（取代盲切循环）
  var toolDock = document.getElementById('toolDock'), toolPanel = document.getElementById('toolPanel');
  var toolToggleBtn = document.getElementById('toolToggle'), toolDockCur = document.getElementById('toolDockCur');
  var _panelOpenedAt = 0;                                // 开面板时间戳：避免「手势刚开面板」被同一串指针事件立刻误关
  function toolPanelOpen() { return !!(toolPanel && toolPanel.classList.contains('open')); }
  function openToolPanel(v) {
    if (!toolPanel) return;
    var show = (v === undefined) ? true : !!v;
    if (!show && toolPanel.contains(document.activeElement)) document.activeElement.blur();  // 收起前移走焦点，避免 aria-hidden 罩住聚焦元素（a11y）
    toolPanel.classList.toggle('open', show);
    toolPanel.setAttribute('aria-hidden', show ? 'false' : 'true');
    if (toolDock) toolDock.classList.toggle('open', show);
    if (toolToggleBtn) toolToggleBtn.setAttribute('aria-expanded', show ? 'true' : 'false');
    if (show) _panelOpenedAt = now();
  }
  function closeToolPanel() { openToolPanel(false); }
  function toggleToolPanel() { openToolPanel(!toolPanelOpen()); }

  // ============ 接线 ============
  document.getElementById('genBtn').onclick = showCard;
  document.getElementById('shareBtn').onclick = shareCard;
  document.getElementById('stlBtn').onclick = exportSTL;
  document.getElementById('resetBtn').onclick = reset;
  Array.prototype.forEach.call(document.querySelectorAll('.tool-chip'), function (b) {
    b.onclick = function () { setTool(b.getAttribute('data-tool'), true); closeToolPanel(); };  // 选完即收起面板
  });
  if (toolToggleBtn) toolToggleBtn.onclick = toggleToolPanel;
  document.addEventListener('pointerdown', function (e) {   // 点面板外任意处 → 收起（开面板 200ms 内不收，避开手势开面板的同串指针事件）
    if (toolPanelOpen() && toolDock && !toolDock.contains(e.target) && !(shapePanel && shapePanel.contains(e.target)) && now() - _panelOpenedAt > 200) closeToolPanel();
  });
  // 🧩 形状选择器：底部「🧩 形状」按钮 → 弹出 基底+小动物预设 面板（chip 由 SHAPES 动态生成，标签同步）
  var shapeBtn = document.getElementById('shapeBtn'), shapePanel = document.getElementById('shapePanel'), _shapeAt = 0;
  function shapeOpen(v) { if (!shapePanel) return; shapePanel.classList.toggle('open', v); shapePanel.setAttribute('aria-hidden', v ? 'false' : 'true'); if (v) _shapeAt = now(); }
  if (shapePanel) {
    var sh = '<div class="shape-panel-title">选个基底（捏的起点）</div><div class="shape-grid">';
    Object.keys(SHAPES).forEach(function (k) { sh += '<button class="chip shape-chip' + (k === state.shape ? ' on' : '') + '" data-shape="' + k + '">' + SHAPES[k].label + '</button>'; });
    shapePanel.innerHTML = sh + '</div>';
    Array.prototype.forEach.call(shapePanel.querySelectorAll('.shape-chip'), function (b) {
      b.onclick = function () { setBaseShape(b.getAttribute('data-shape'), true); shapeOpen(false); };
    });
  }
  if (shapeBtn) shapeBtn.onclick = function () { shapeOpen(!(shapePanel && shapePanel.classList.contains('open'))); };
  document.addEventListener('pointerdown', function (e) {   // 点形状面板外 → 收起
    if (shapePanel && shapePanel.classList.contains('open') && !shapePanel.contains(e.target) && e.target !== shapeBtn && !(toolDock && toolDock.contains(e.target)) && now() - _shapeAt > 200) shapeOpen(false);
  });
  document.getElementById('muteBtn').onclick = function (e) {
    state.muted = !state.muted; e.target.textContent = state.muted ? '🔇 静音' : '🔊 音效';
  };
  document.getElementById('cardClose').onclick = function () { document.getElementById('cardModal').classList.remove('show'); };
  function shiftOn() { if (!state._shifting) { state._shifting = true; state._prevMode = state.mode; setTool('pull', false); } } // 按住 Shift 临时拉
  function shiftOff() { if (state._shifting) { state._shifting = false; setTool(state._prevMode || 'dent', false); state._prevMode = null; } }
  window.addEventListener('keydown', function (e) { if (e.key === 'Shift') shiftOn(); });
  window.addEventListener('keyup', function (e) { if (e.key === 'Shift') shiftOff(); });
  window.addEventListener('blur', shiftOff);            // 失焦兜底：补发 Shift 松开，避免卡在拉模式

  // 控制台调试/演示用：SS.mess() 随机捏一捏、SS.generate() 出卡片
  window.SS = {
    state: state,
    // 走完整生命周期（press→deform→release），让捏法统计 / evolve 都被正常喂到
    mess: function (n) { n = n || 16; for (var k = 0; k < n; k++) { Input.set(Math.random() * 1.2 - 0.6, Math.random() * 1.2 - 0.6); onPressStart(); onPressEnd(); } },
    generate: showCard, share: shareCard, stl: exportSTL, reset: reset, features: computeFeatures, kneadStyle: kneadStyle,
    mood: function () { return MOODS[state.mood]; }, ding: ding, toast: toast,
    // 给社区模块：最近一次生成的「设定集」（名字+评语+心情+球体快照），没生成则 null
    lastCard: function () { return lastPersona ? { name: lastPersona.name, comment: lastPersona.comment, mood: state.mood, color: '#' + ('000000' + MOODS[state.mood].color.toString(16)).slice(-6), image: state.lastImage } : null; },
    // 输入 seam：外部 provider（手势/摄像头）驱动同一套形变 —— set 写归一化坐标，press/move/release 走捏的生命周期
    input: Input, press: onPressStart, move: onPressMove, release: onPressEnd,
    // 多触点 seam（双手）：begin/end 管一只手的按下/松开，kneadAt 每帧驱动该手的捏点（独立于单指针 press/move/release）
    begin: beginTouch, end: endTouch, kneadAt: kneadAt,
    // 手势词汇响应：🖐张掌打开工具面板 / ✌️剪刀手旋转模型(rotate) / 选工具（戳/拉/刻刀）
    toggleMode: toggleMode, freeze: freeze, rotate: rotateBall, setTool: setTool, setPaint: setPaint,
    // 🧩 基底形状：球/方/蛋/饼 + 兔/猫/熊/蛙 预设（重映射单位球，零成本切换）
    setBaseShape: setBaseShape, shapes: Object.keys(SHAPES),
    // 🧰 工具面板（右上角入口 / 🖐 手势打开 → 看着选）：供 gestures.js 在面板打开时把捏合转为「点选工具」
    openToolPanel: openToolPanel, closeToolPanel: closeToolPanel, toggleToolPanel: toggleToolPanel, toolPanelOpen: toolPanelOpen,
    // 调试/E2E：查涂鸦顶点数 / 某顶点颜色 / 顶点总数
    _dbg: { painted: function () { var n = 0; for (var i = 0; i < painted.length; i++) n += painted[i]; return n; }, colorAt: function (i) { var c = geo.attributes.color; return [+c.getX(i).toFixed(2), +c.getY(i).toFixed(2), +c.getZ(i).toFixed(2)]; }, nverts: function () { return geo.attributes.position.count; },
      ballRotY: function () { return ball.rotation.y; }, ballRotX: function () { return ball.rotation.x; }, setRotY: function (r) { ball.rotation.y = r; ball.updateMatrixWorld(true); },
      // 形变最大的顶点的局部坐标（验证「戳哪儿落哪儿」是否随旋转正确映射）
      maxMovedLocal: function () { var p = geo.attributes.position, bi = -1, bd = -1; for (var i = 0; i < p.count; i++) { var dx = p.getX(i) - basePos[i * 3], dy = p.getY(i) - basePos[i * 3 + 1], dz = p.getZ(i) - basePos[i * 3 + 2], d = dx * dx + dy * dy + dz * dz; if (d > bd) { bd = d; bi = i; } } return { i: bi, local: [+p.getX(bi).toFixed(3), +p.getY(bi).toFixed(3), +p.getZ(bi).toFixed(3)] }; } },
    // 事件 seam：evolve.js 订阅形变/按压/松手/重置，驱动蜕变与反馈，互不侵入
    on: on, onDeform: function (fn) { on('deform', fn); }, onPress: function (fn) { on('press', fn); },
    onRelease: function (fn) { on('release', fn); }, onReset: function (fn) { on('reset', fn); }
  };

  // 启动
  buildMoodBar(); setTool('dent', false); resize(); requestAnimationFrame(resize); Input.bindMouse(renderer.domElement); setFace('neutral'); syncShare(); animate();
})();
