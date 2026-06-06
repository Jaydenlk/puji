/* SoulSqueeze · 噗叽 Party 社区 模块（全息毛玻璃抽屉）
 * 右侧可折叠抽屉：噗叽π队官方模拟的「丑萌情绪怪兽」瀑布流卡片 + 点赞/评论；
 * 生成「设定集」后点【上传至社区】把你的海报实例追加进去。纯前端 mock，无后端。
 */
(function () {
  'use strict';
  var SS = window.SS;
  var REDUCE = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var MAX_CARDS = 30;                                    // 列表上限：防重复上传无限增长

  // ---------- 预设官方卡片（噗叽π队模拟） ----------
  var PRESETS = [
    { name: '塌房的麻薯', color: '#9b8cff', likes: 128, comments: ['今天你噗叽了吗？', '这坑坑洼洼的，好治愈'] },
    { name: '满电的汽水', color: '#ff8e6e', likes: 89, comments: ['这个超丑好治愈', '像我周一的脸'] },
    { name: '软趴趴的泡芙', color: '#8aa0b6', likes: 204, comments: ['躺平大师本师', '救命怎么这么丑萌'] },
    { name: '冒泡的橘子', color: '#ffd166', likes: 56, comments: ['今天也要噗叽噗叽', '丑但治愈 +1'] }
  ];
  var UP_COMMENTS = ['上传成功！求轻喷～', '这是我亲手捏的，丑但快乐', '今天的情绪怪兽 get'];

  function clamp(v) { return Math.max(0, Math.min(255, v | 0)); }
  function shade(hex, d) { var n = parseInt(hex.slice(1), 16); return 'rgb(' + clamp((n >> 16) + d) + ',' + clamp(((n >> 8) & 255) + d) + ',' + clamp((n & 255) + d) + ')'; }
  function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
  function el(t, c) { var e = document.createElement(t); e.className = c; return e; }

  // ---------- 画一只坑坑洼洼的丑萌怪兽海报（预设/兜底用） ----------
  function blobPoster(color) {
    var c = document.createElement('canvas'); c.width = 220; c.height = 220;
    var x = c.getContext('2d'), cx = 110, cy = 112, n = 40;
    x.beginPath();
    for (var i = 0; i <= n; i++) {
      var a = i / n * Math.PI * 2, r = 78 + Math.sin(a * 3 + 1) * 9 + Math.sin(a * 7) * 5 + (i % 5 === 0 ? -7 : 0);
      var px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r * 0.96;
      i ? x.lineTo(px, py) : x.moveTo(px, py);
    }
    x.closePath();
    var g = x.createRadialGradient(cx - 24, cy - 28, 12, cx, cy, 112);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.28, color); g.addColorStop(1, shade(color, -34));
    x.fillStyle = g; x.fill();
    eye(x, cx - 22, cy - 6, 8); eye(x, cx + 20, cy - 2, 7);                 // 歪脸
    x.strokeStyle = '#1c1730'; x.lineWidth = 4; x.lineCap = 'round';
    x.beginPath(); x.moveTo(cx - 14, cy + 30); x.quadraticCurveTo(cx + 2, cy + 44, cx + 18, cy + 28); x.stroke();
    x.fillStyle = 'rgba(255,120,160,.5)';                                   // 腮红
    x.beginPath(); x.ellipse(cx - 34, cy + 16, 9, 6, 0, 0, 7); x.fill();
    x.beginPath(); x.ellipse(cx + 32, cy + 18, 9, 6, 0, 0, 7); x.fill();
    return c.toDataURL('image/png');
  }
  function eye(x, ex, ey, r) {
    x.fillStyle = '#fff'; x.beginPath(); x.arc(ex, ey, r, 0, 7); x.fill();
    x.fillStyle = '#1c1730'; x.beginPath(); x.arc(ex + 1, ey + 1, r * 0.55, 0, 7); x.fill();
  }

  // ---------- 抽屉 DOM ----------
  var fab = el('button', 'pp-fab'); fab.type = 'button'; fab.textContent = '🎉'; fab.title = '噗叽 Party 社区'; document.body.appendChild(fab);
  var panel = el('aside', 'pp-panel');
  panel.innerHTML =
    '<div class="pp-head"><span class="pp-title">🎉 噗叽 Party 社区</span>' +
    '<button class="pp-up" type="button">上传至社区</button><button class="pp-x" type="button" aria-label="关闭">✕</button></div>' +
    '<div class="pp-sub">噗叽π队 · 大家捏出的千奇百怪丑萌情绪怪兽</div>' +
    '<div class="pp-feed"></div>';
  document.body.appendChild(panel);
  panel.setAttribute('aria-hidden', 'true');
  var feed = panel.querySelector('.pp-feed');
  function open(v) { panel.classList.toggle('open', v); panel.setAttribute('aria-hidden', v ? 'false' : 'true'); fab.classList.toggle('hide', v); }
  fab.onclick = function () { open(true); };
  panel.querySelector('.pp-x').onclick = function () { open(false); };
  function prepend(d) { feed.insertBefore(d, feed.firstChild); while (feed.children.length > MAX_CARDS) feed.removeChild(feed.lastChild); }

  // ---------- 卡片 ----------
  function card(data) {
    var d = el('article', 'pp-card' + (data.mine ? ' mine' : ''));
    var poster = el('div', 'pp-poster');
    poster.style.background = 'linear-gradient(160deg,' + shade(data.color, 20) + ',' + shade(data.color, -36) + ')';
    var img = new Image(); img.className = 'pp-creature'; img.alt = data.name; img.src = data.poster; poster.appendChild(img);
    if (data.mine) { var tag = el('span', 'pp-mine-tag'); tag.textContent = '我的'; poster.appendChild(tag); }
    d.appendChild(poster);
    var nm = el('div', 'pp-name'); nm.textContent = data.name; d.appendChild(nm);
    var like = el('button', 'pp-like'); like.type = 'button'; var liked = false;
    function paint() { like.innerHTML = (liked ? '❤' : '🤍') + ' <b>' + data.likes + '</b>'; like.classList.toggle('on', liked); }
    like.onclick = function () { liked = !liked; data.likes = Math.max(0, data.likes + (liked ? 1 : -1)); paint(); if (liked && like.animate && !REDUCE) like.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.3)' }, { transform: 'scale(1)' }], { duration: 260 }); };
    paint(); d.appendChild(like);
    var cm = el('div', 'pp-comments');
    data.comments.forEach(function (t) { var li = el('div', 'pp-cm'); li.textContent = '💬 ' + t; cm.appendChild(li); });
    d.appendChild(cm);
    return d;
  }
  PRESETS.forEach(function (p) { p.poster = blobPoster(p.color); feed.appendChild(card(p)); });

  // ---------- 上传（取最近一次生成的设定集） ----------
  panel.querySelector('.pp-up').onclick = function () {
    var c = SS && SS.lastCard && SS.lastCard();
    if (!c) { toast('先点「生成设定集」捏出一只，再上传到社区～'); open(true); return; }
    var mine = { name: c.name, color: c.color || '#9b8cff', likes: 0, mine: true,
      poster: c.image || blobPoster(c.color || '#9b8cff'), comments: [pick(UP_COMMENTS)] };
    prepend(card(mine));
    open(true); toast('已上传到噗叽 Party 社区 🎉');
  };

  // ---------- toast（复用共享 #ss-toast，缺则建） ----------
  function toast(msg) {
    if (SS && SS.toast) return SS.toast(msg);             // 复用 app 的统一 toast（缺则自建 #ss-toast 兜底）
    var t = document.getElementById('ss-toast');
    if (!t) { t = document.createElement('div'); t.id = 'ss-toast'; document.body.appendChild(t); }
    t.textContent = msg; t.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('show'); }, 1900);
  }

  // 调试/E2E：PUJI.open()/add()/count()
  window.PUJI = { open: open, add: function (d) { prepend(card(d)); }, count: function () { return feed.children.length; }, panel: panel };
})();
