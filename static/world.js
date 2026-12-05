/* 两个 3D 场景共用的一台镜头：首页的主场景、每份报告开头的几幕。全是 CSS 3D，没有画布，文字始终是清楚的网页文字。所有数字都来自本机接口。 */
export function init(c) {
  const { D, H, $, $$, clamp, lerp, eio3, damp, VP } = c;
  const esc = D.esc, fmtInt = D.fmtInt;

  /* ---------- 背景字纹：用当前账号自己的昵称 ---------- */
  const bg = $('#bg'), bgIn = $('#bg-in');
  /* 字是先在画布上画好、虚好的（只画一次，半分辨率就够，反正是虚的），之后每一行只是整张图在平移：
     常开的时候显卡不用每一帧都重新算一遍模糊。窗口大小或昵称变了才重画。 */
  function fillBg() {
    const S = D.state(), nick = (S && S.me && S.me.nickname) || 'machao-CreatorTool';
    if (!bgIn) return;
    const fs = Math.max(48, Math.round(VP.h * 0.135)), key = nick + '|' + fs + '|' + Math.ceil(VP.w / 240);
    if (bg._key === key) return;
    bg._key = key;
    const cs = getComputedStyle(bg), ink = cs.getPropertyValue('--bg-ink').trim() || 'gray', blur = parseFloat(cs.getPropertyValue('--bg-blur')) || 10;
    const fam = cs.getPropertyValue('--font-display').trim() || 'sans-serif', gap = fs * 0.32, pad = Math.ceil(blur * 2.6);
    const master = document.createElement('canvas'), x = master.getContext('2d');
    if (!x) return;
    const fA = `800 ${fs}px ${fam}`, fB = `italic 900 ${fs}px ${fam}`;
    x.font = fA; const wA = x.measureText(nick).width;
    x.font = fB; const wB = x.measureText('ORIGINAL').width;
    const unit = Math.ceil(wA + wB + gap * 2), reps = Math.max(1, Math.ceil((VP.w * 1.3 + VP.h * 0.45) / unit)) * 2;   // 一行里重复偶数次，位移一半正好循环
    const runW = unit * reps, runH = fs + pad * 2, q = Math.min(0.5, 4096 / runW), soft = typeof x.filter === 'string';
    master.width = Math.ceil(runW * q); master.height = Math.ceil(runH * q);
    x.scale(q, q);
    if (soft) x.filter = `blur(${(blur * q).toFixed(2)}px)`;   // 画布上的模糊按画布自己的像素算，所以要跟着缩
    x.textBaseline = 'middle'; x.fillStyle = ink; x.strokeStyle = ink; x.lineWidth = fs * 0.04; x.lineJoin = 'round';
    for (let i = -1; i <= reps; i++) {   // 两头各多画一个，接缝处的虚边才对得上
      x.font = fA; x.fillText(nick, i * unit, runH / 2);
      x.font = fB; x.strokeText('ORIGINAL', i * unit + wA + gap, runH / 2);
    }
    bgIn.textContent = '';
    for (let r = 0; r < 8; r++) {
      const row = document.createElement('div'), run = document.createElement('div'), cv = document.createElement('canvas');
      row.className = 'bg-row'; run.className = 'bg-run'; row.style.height = fs + 'px';
      cv.width = master.width; cv.height = master.height;
      cv.getContext('2d').drawImage(master, 0, 0);
      cv.style.cssText = `width:${runW}px;height:${runH}px;margin:${-pad}px 0`;
      if (!soft) cv.className = 'soft';
      run.appendChild(cv); row.appendChild(run); bgIn.appendChild(row);
    }
    master.width = master.height = 0;
    bgRuns = [...bgIn.querySelectorAll('.bg-run')]; bgHalf = runW / 2;
  }
  /* 场景在画面里的时候，字纹的慢漂跟着镜头那一帧一起画（镜头每秒画几次它就画几次），不让 CSS 动画把整个画面拖在每秒 60 帧上合成；
     场景不在画面里（别的页面、滚到正文）就交还给 CSS 动画，那时候不用脚本逐帧算 */
  let bgRuns = null, bgHalf = 0, bgHero = false;
  function driftBg(t) {
    if (!bgRuns || !bgHalf) return;
    const x = (t * (bgHalf / 220)) % bgHalf;
    for (let i = 0; i < bgRuns.length; i++) bgRuns[i].style.transform = `translate3d(${(i % 2 ? x - bgHalf : -x).toFixed(1)}px,0,0)`;
  }
  function setHero(on) {
    if (on === bgHero || !bg) return;
    bgHero = on;
    bg.classList.toggle('hero', on);
    if (!on && bgRuns) bgRuns.forEach((n) => { n.style.transform = ''; });
  }
  let bgY = null;
  function restBg() {   // 不在场景里的时候：字纹退到最淡，跟着页面滚动慢慢走（循环着走，走不完）
    if (!bgIn) return;
    setHero(false);
    const y = c.calm() ? 0 : -((window.scrollY * 0.08) % 400);
    if (y === bgY) return;
    bgY = y;
    bgIn.style.setProperty('--bg-s', '1');
    bgIn.style.setProperty('--bg-x', '0px');
    bgIn.style.setProperty('--bg-y', y.toFixed(1) + 'px');
  }
  fillBg();

  /* 一块厚板：软投影 + 一摞侧面层 + 顶面。坐标是世界坐标（原点在画板中心），单位是 1600×900 画板上的像素 */
  function slab(o) {
    const n = Math.max(2, Math.round(o.d / 8));   // 侧面每 8px 一层：镜头最多斜十来度，相邻两层错开不到 2px，看着是连续的一整块侧面，层数却少一半
    let ly = '';
    for (let i = 0; i < n; i++) ly += `<i class="w-ly" style="transform:translateZ(${((i * o.d) / n).toFixed(1)}px)"></i>`;
    const tag = o.act ? 'button' : 'div';
    return `<${tag} ${o.act ? 'type="button"' : ''} class="w-slab ${o.cls || ''}" ${o.attrs || ''} style="--w:${o.w}px;--h:${o.h}px;--r:${o.r}px;transform:translate3d(${o.x}px,${o.y}px,${o.z || 0}px)">
      <i class="w-sh"></i><span class="w-lift">${ly}<span class="w-top" style="transform:translateZ(${o.d}px)">${o.html || ''}</span></span></${tag}>`;
  }
  const txt = (x, y, z, cls, html) => `<span class="w-txt ${cls}" style="transform:translate3d(${x}px,${y}px,${z}px)">${html}</span>`;
  /* 一摞条形（评论主题、话题分布都用它）：最长的那条是蓝的，其余是灰的；名字和数写在条的右边 */
  function plates(rows, x0, y0, z, maxW, attr) {
    const max = Math.max(1, ...rows.map((r) => r.v)), top = rows.findIndex((r) => r.v === max);
    return rows.map((r, i) => {
      const w = Math.max(14, Math.round(maxW * (r.v / max))), y = y0 + i * 54, d = i === top ? 22 : 12;   // 条长从 0 起算（留 14px 只是为了数很小时还看得见一截）；高亮给数最大的那条，不是排在第一的那条
      return slab({ cls: 'w-plate' + (i === top ? ' lead' : ''), act: 1, attrs: `${attr(r)} aria-label="${esc(r.name)}，${esc(r.label)}"`, x: x0 + w / 2, y, z, w, h: 36, d, r: 11 })
        + txt(x0 + w + 22, y - 18, z + d, 'w-tl', `${esc(r.name)}<em>${esc(r.label)}</em>`);
    }).join('');
  }

  /* ---------- 镜头 ---------- */
  const worlds = new Set();
  let tmx = 0, tmy = 0, lastInput = performance.now() / 1000;   // 最后一次有人动鼠标 / 滚动 / 按键的时刻：停手 3 秒以后镜头降到每秒 30 次，省一半功夫
  ['scroll', 'wheel', 'keydown', 'touchstart'].forEach((ev) => window.addEventListener(ev, () => { lastInput = performance.now() / 1000; }, { passive: true, capture: true }));
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    tmx = (e.clientX / window.innerWidth - 0.5) * 2;
    tmy = (e.clientY / window.innerHeight - 0.5) * 2;
    lastInput = performance.now() / 1000;
  }, { passive: true });
  const CAM = ['fx', 'fy', 's', 'rx', 'ry', 'ox', 'oy', 'bm', 'bf', 'v'];
  function World(host, opt) {
    const vm = '<div class="w-view w-main"><div class="w-cam"></div></div>', vf = '<div class="w-view w-float"><div class="w-cam"></div></div>';
    host.innerHTML = `<section class="w-track ${opt.cls || ''}" aria-label="${esc(opt.label)}">
      <div class="w-pin lk-pin">
        ${opt.floatFirst ? vf + vm : vm + vf}
        <div class="w-veil" aria-hidden="true"></div>
        <div class="w-hud"></div>
      </div></section>`;
    const track = $('.w-track', host), pin = $('.w-pin', host), views = [$('.w-main', host), $('.w-float', host)], cams = views.map((v) => $('.w-cam', v)), hud = $('.w-hud', host), veil = $('.w-veil', host);
    const W = { host, hud, track, cams, len: 1, keys: [], caps: [], cap: -1, p: 0, k: 1, travel: false, compact: false, dead: false,
      shots: null, shot: 0, fromCam: null, cur: null, moveT: 0, holdT: 0, rotate: false, hold: 14, move: 3.2, slow: false, lastDraw: 0 };
    let mx = 0, my = 0, lastBm = -1, lastBf = -1, lastV = -1;
    W.setCap = (i) => {
      if (i === W.cap) return;
      W.cap = i;
      $$('.w-cap', hud).forEach((n) => n.classList.toggle('on', Number(n.dataset.i) === i));
      $$('[data-step]', hud).forEach((n) => { const on = Number(n.dataset.step) === i; n.classList.toggle('on', on); if (on) n.setAttribute('aria-current', 'step'); else n.removeAttribute('aria-current'); });
    };
    /* 换内容：main / float 是两组平面里的东西，hud 是不跟镜头走的说明，keys 是镜头的停顿表，caps 是换说明的位置 */
    W.set = (o) => {
      cams[0].innerHTML = o.main || '';
      cams[1].innerHTML = o.float || '';
      const keep = Math.max(0, W.cap);
      hud.innerHTML = o.hud || '';
      W.keys = o.keys; W.caps = o.caps || []; W.len = o.len || 1;
      W.cap = -1;
      W.layout();
      W.setCap(W.travel ? keep : 0);
    };
    W.layout = () => {
      if (opt.bleed && host.parentElement) {   // 铺满整个窗口的宽度（正文那一栏有最大宽度）：不然远处的板子会在栏的边上被一刀切掉。按实际量出来的位置算，不用 100vw（那个会把滚动条也算进去）
        const z = VP.z || 1, left = host.parentElement.getBoundingClientRect().left / z;
        host.style.width = (document.documentElement.clientWidth / z).toFixed(1) + 'px';
        host.style.marginLeft = (-left).toFixed(1) + 'px';
      }
      W.compact = VP.w < 1100 || VP.h < 600;
      W.travel = !W.compact && !c.calm() && W.len > 1;
      track.classList.toggle('compact', W.compact);
      track.classList.toggle('still', !W.travel);
      track.style.setProperty('--len', W.travel ? String(W.len) : '1');
      const peek = opt.peek && !W.compact && !W.slow ? opt.peek : 0;   // 桌面模式的看板矮一截，让下面「今日要点」的标题露出来：看得出下面还有东西
      pin.style.height = peek ? (VP.h - peek).toFixed(1) + 'px' : '';
      track.style.height = peek ? (VP.h - peek).toFixed(1) + 'px' : '';
      const vh = W.compact ? Math.min(720, VP.w * (opt.fit ? 0.6 : 0.78)) : VP.h - peek;
      W.k = W.compact && opt.fit ? VP.w / 1600 : Math.min(VP.w / 1600, vh / 900) * (W.compact ? 1.5 : 1);   // 看板要整块都看得见（fit）：窄了就按宽度整体缩小，不放大裁切
      views.forEach((v) => v.style.setProperty('--persp', (2400 * W.k).toFixed(0) + 'px'));
      if (!W.travel) { W.p = 0; W.setCap(0); }
      c.wake();
    };
    /* 换机位：从镜头此刻所在的位置推过去（不是从「上一个机位」重新出发），所以中途再换、或者换完以后开关轮换，都不会跳回去重推一遍 */
    W.go = (i, t) => { if (i === W.shot) return; const now = t == null ? performance.now() / 1000 : t; W.fromCam = W.cur ? { ...W.cur } : null; W.shot = i; W.moveT = now; W.holdT = now; if (opt.onShot) opt.onShot(i); c.wake(); };
    /* 机位本身的取景变了（进出大屏时全景不一样）：同样从现在的位置移过去 */
    W.retarget = () => { W.fromCam = W.cur ? { ...W.cur } : null; W.moveT = performance.now() / 1000; c.wake(); };
    W.jump = (i) => {   // 跳到第 i 个停顿（场景底下那排小目录用）
      const at = W.stops && W.stops[i];
      if (at == null || !W.travel) return;
      const r = track.getBoundingClientRect();
      window.scrollTo({ top: window.scrollY + r.top + at * (r.height - window.innerHeight) + 2, behavior: c.calm() ? 'auto' : 'smooth' });
    };
    function sample(p) {
      const K = W.keys;
      let i = 0;
      while (i < K.length - 2 && p > K[i + 1][0]) i++;
      const [p0, a] = K[i], [p1, b] = K[i + 1];
      if (a === b) return a;
      const t = eio3(clamp((p - p0) / (p1 - p0), 0, 1)), o = {};
      for (const k of CAM) o[k] = lerp(a[k] || 0, b[k] || 0, t);
      return o;
    }
    const stop = c.onFrame((t, dt) => {
      if (W.dead || !host.isConnected) { W.dead = true; stop(); worlds.delete(W); return false; }
      if (!opt.active() || (W.keys.length < 2 && !W.shots)) return false;
      const moving = !!(W.shots && W.fromCam && !c.calm() && t - W.moveT < W.move);
      const resting = !moving && (W.slow || t - lastInput > 3);   // 停着慢漂时（大屏常开、或者桌面上没人动）每秒画 30 次就够；推镜头的那 3.2 秒、有人动鼠标时，每一帧都画
      if (resting && t - W.lastDraw < 0.03) return true;
      W.lastDraw = t;
      const r = track.getBoundingClientRect(), vh = window.innerHeight;
      if (!r.height || r.bottom < -40 || r.top > vh + 40) { restBg(); return false; }
      setHero(r.bottom > vh * 0.35);   // 字纹只在场景里显眼，到了正文就退下去
      const target = W.travel ? clamp(-r.top / Math.max(1, r.height - vh), 0, 1) : 0;
      W.p = damp(W.p, target, 0.12, dt);
      if (Math.abs(target - W.p) < 0.0003) W.p = target;
      const quiet = c.calm(), d = quiet ? 0 : 1, k = W.k;
      let cam;
      if (W.shots) {   // 按时间走：停在一个机位上，到点了推到下一个。停留计时（holdT）和推镜进度（moveT）分开记
        if (W.rotate && t - W.holdT > W.hold) W.go((W.shot + 1) % W.shots.length, t);   // 动效调安静时照样轮换，只是直接切过去、不推镜头
        const b = W.shots[W.shot], m = quiet || !W.fromCam ? 1 : clamp((t - W.moveT) / W.move, 0, 1);
        if (m >= 1) { cam = b; W.fromCam = null; } else { const e = eio3(m); cam = {}; for (const key of CAM) cam[key] = lerp(W.fromCam[key] || 0, b[key] || 0, e); }
      } else cam = sample(W.p);
      /* 还没滚到钉住的位置时，场景只露出上面一截：这时候把镜头再往下压一点（第一幕更靠上），离钉住越近越回到正常位置 */
      if (W.lift && W.travel && r.top > 0) cam = { ...cam, oy: cam.oy - clamp(r.top / (vh * 0.5), 0, 1) * W.lift };
      W.cur = cam;
      mx = damp(mx, quiet ? 0 : tmx, 0.25, dt);
      my = damp(my, quiet ? 0 : tmy, 0.25, dt);
      const rx = cam.rx + d * (Math.sin(t * 0.31) * 0.8 - my * 1.5), ry = cam.ry + d * (Math.sin(t * 0.23 + 1.3) * 1.3 + mx * 2.2);
      /* 防烧屏：就算系统要求减少动效，大屏常开时每 90 秒也整体挪一两个像素（不是动画，是换个位置） */
      const step = W.slow && quiet ? Math.floor(t / 90) : 0, sx = [0, 2, 3, 2, 0, -2, -3, -2][step % 8], sy = [0, 1, 2, 3, 2, 1, 0, -1][step % 8];
      const ox = (W.compact ? 0 : cam.ox) * VP.w + d * Math.sin(t * 0.19 + 0.6) * 5 * k + sx, oy = (W.compact ? 0.02 : cam.oy) * VP.h + d * Math.cos(t * 0.27) * 4 * k + sy;
      if (bgHero && !quiet) driftBg(t);
      if (W.slow) hud.style.transform = `translate3d(${(d * Math.sin(t * 0.07) * 4 + sx).toFixed(1)}px,${(d * Math.cos(t * 0.05) * 3 + sy).toFixed(1)}px,0)`;
      const K = k * cam.s;
      const tf = `translate3d(${ox.toFixed(2)}px,${oy.toFixed(2)}px,0) scale3d(${K.toFixed(4)},${K.toFixed(4)},${K.toFixed(4)}) rotateX(${rx.toFixed(3)}deg) rotateY(${ry.toFixed(3)}deg) translate3d(${(-cam.fx).toFixed(1)}px,${(-cam.fy).toFixed(1)}px,0)`;
      cams[0].style.transform = tf;
      cams[1].style.transform = tf;
      const bm = Math.round(cam.bm * k * 4) / 4, bf = Math.round(cam.bf * k * 4) / 4, v = Math.round((cam.v || 0) * 50) / 50;
      if (bm !== lastBm) { lastBm = bm; views[0].style.filter = bm ? `blur(${bm}px)` : ''; }
      if (bf !== lastBf) { lastBf = bf; views[1].style.filter = bf ? `blur(${bf}px)` : ''; }
      if (v !== lastV) { lastV = v; veil.style.opacity = v; }   // 推近以后左边垫一层底色，说明文字后面是干净的（降暗用盖底色，不用透明）
      if (W.travel) { let i = 0; while (i < W.caps.length && W.p >= W.caps[i]) i++; W.setCap(i); }
      /* 背景字纹跟着镜头动一点 */
      bgIn.style.setProperty('--bg-s', (1 + (cam.s - 0.8) * 0.12).toFixed(4));
      bgIn.style.setProperty('--bg-x', (-cam.fx * 0.06 * k - mx * 10).toFixed(1) + 'px');
      bgIn.style.setProperty('--bg-y', (-cam.fy * 0.1 * k - my * 6).toFixed(1) + 'px');
      bgY = null;
      return !quiet || Math.abs(target - W.p) > 0.0003;
    });
    worlds.add(W);
    return W;
  }
  c.onResize(() => { fillBg(); worlds.forEach((w) => w.layout()); });
  c.onMotion(() => worlds.forEach((w) => w.layout()));
  c.onFrame(() => { if (![...worlds].some((w) => !w.dead && w.track.getBoundingClientRect().height)) restBg(); return false; });
  window.addEventListener('scroll', () => { if (!bgHero) restBg(); }, { passive: true });

  /* ====================== 首页：实时看板 ====================== */
  /* 一屏就是全部：粉丝数、待回复提问、最新评论、观众关心点、作品评论增长。数据全是工作台已经拉到本机的，
     抖音接口是分钟级刷新的（粉丝 10 分钟、最新两条作品的评论 6 分钟），所以每块都写明「几分钟前更新、大约几分钟后再拉」，不装成秒级实时。
     桌面模式：带导航，停在全景上慢漂，每块都能点进去。大屏模式：全屏、藏导航和光标、不让屏幕休眠，镜头在几个机位之间慢慢轮换。 */
  const stage = $('#brief-stage');
  const board = stage ? World(stage, { label: '实时看板', cls: 'board', fit: true, peek: 104, floatFirst: true, active: () => D.tab() === 'brief', onShot: (i) => markShot(i) }) : null;
  if (board) H.classList.add('lk-stage');
  const SHOTS = [
    ['全景', { fx: 0, fy: 30, s: 0.86, rx: 6, ry: -6, ox: 0, oy: 0.03, bm: 0, bf: 0, v: 0 }],
    ['粉丝', { fx: -480, fy: -125, s: 1.66, rx: 4, ry: -5, ox: 0, oy: 0.02, bm: 0, bf: 5, v: 0 }],
    ['提问', { fx: 30, fy: -58, s: 1.07, rx: 5, ry: 4, ox: 0, oy: 0.004, bm: 4.5, bf: 0, v: 0 }],
    ['新评论', { fx: 510, fy: -71, s: 1.3, rx: 3, ry: 6, ox: 0, oy: -0.012, bm: 0, bf: 5, v: 0 }],
    ['关心点', { fx: -480, fy: 244, s: 1.8, rx: 6, ry: -6, ox: 0, oy: 0, bm: 0, bf: 5, v: 0 }],
    ['作品', { fx: 500, fy: 284, s: 2.0, rx: 5, ry: 5, ox: 0, oy: 0, bm: 0, bf: 5, v: 0 }],
  ];
  const WIDE = SHOTS[0][1], WIDE_TV = { ...WIDE, fy: 34, oy: 0.014 };   // 大屏没有导航栏，但上面有时钟、下面有要点条：全景往上挪一点，正好落在两者之间
  const B = {};            // 看板上要更新的那些元素
  let DATA = null, INS = null, built = false, need = '';
  const put = (el, v) => { if (el && el._v !== v) { el._v = v; el.textContent = v; return true; } return false; };
  const putHtml = (el, v) => { if (el && el._v !== v) { el._v = v; el.innerHTML = v; return true; } return false; };
  const agoMin = (ts, now) => { const m = Math.max(0, Math.round((now - ts) / 60)); return m < 1 ? '刚刚' : m < 60 ? m + ' 分钟前' : Math.floor(m / 60) + ' 小时前'; };

  /* 里程表：每一位是一列 0–9，换数时整列滚到新的那一格（只动 transform）。位数变了才重搭 */
  function odo(el, value) {
    if (!el || value == null) { if (el) put(el, '—'); return; }
    const str = NF.format(value);
    if (el._len !== str.length) {
      el._len = str.length; el._v = null;
      el.innerHTML = [...str].map((ch) => (/\d/.test(ch) ? '<span class="odo-d"><span>' + '0123456789'.split('').join('<br>') + '</span></span>' : `<span class="odo-s">${ch}</span>`)).join('');
    }
    const cols = $$('.odo-d > span', el), digits = str.replace(/\D/g, '');
    cols.forEach((col, i) => { const n = Number(digits[i]); if (col._n !== n) { col._n = n; col.style.transform = `translate3d(0,${-n * 10}%,0)`; } });
    el.setAttribute('aria-label', '粉丝 ' + str);
  }
  const NF = new Intl.NumberFormat('zh-CN');

  function chart(series) {
    if (!series || series.length < 2) return '<span class="w-chart-x"><span>走势还在攒数据：看板开着就会每 10 分钟记一次</span></span>';
    const Wd = 520, Hh = 88, pad = 8;
    const xs = series.map((p) => p[0]), ys = series.map((p) => p[1]);
    const x0 = xs[0], x1 = xs[xs.length - 1];
    let lo = Math.min(...ys), hi = Math.max(...ys);
    if (hi - lo < 4) { lo -= 2; hi += 2; }
    const X = (t) => pad + ((t - x0) / ((x1 - x0) || 1)) * (Wd - pad * 2 - 6);
    const Y = (v) => Hh - pad - ((v - lo) / (hi - lo)) * (Hh - pad * 2);
    const d = series.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('');
    const lastP = series[series.length - 1], span = x1 - x0, tm = (ts) => (span > 2 * 86400 ? D.fmtDay(ts) : D.fmtClock(ts));
    return `<svg viewBox="0 0 ${Wd} ${Hh}" preserveAspectRatio="none" role="img" aria-label="粉丝数走势图：从 ${fmtInt(series[0][1])} 到 ${fmtInt(lastP[1])}">
        <line class="base" x1="0" x2="${Wd}" y1="${Hh - 0.75}" y2="${Hh - 0.75}"/><path class="ln" d="${d}"/><circle class="dot" cx="${X(lastP[0]).toFixed(1)}" cy="${Y(lastP[1]).toFixed(1)}" r="7"/></svg>
      <span class="w-chart-x"><span>${tm(x0)}　${fmtInt(series[0][1])}</span><span>${tm(x1)}　${fmtInt(lastP[1])}</span></span>`;
  }

  /* 最新评论：只读已经拉到本机的。每条作品的评论只在它「拉取时间」变了以后才重新读一次，每条作品只留最近 40 条在内存里 */
  const CM = { by: {}, open: {}, polled: {}, busy: false, list: [], qs: [], seen: new Set(), ready: false };
  async function loadStream() {
    const S = D.state();
    if (!S || CM.busy) return;
    const works = D.autoWorks().filter((w) => w.polled);
    const todo = works.filter((w) => CM.polled[w.item_id] !== w.polled);
    const keep = new Set(works.map((w) => w.item_id));
    Object.keys(CM.by).forEach((k) => { if (!keep.has(k)) { delete CM.by[k]; delete CM.open[k]; delete CM.polled[k]; } });
    if (todo.length) {
      CM.busy = true;
      for (const w of todo) {
        try {
          const r = await D.api('/api/comments?item=' + encodeURIComponent(w.item_id));
          const all = r.comments.filter((x) => !x.batchy && !x.is_me && !x.emoji_only).sort((a, b) => b.ctime - a.ctime);
          const pick = (x) => ({ cid: x.cid, item: w.item_id, nick: x.nick, text: x.text, ctime: x.ctime, q: !!x.is_q, open: !!x.is_q && !x.my_reply });
          CM.by[w.item_id] = all.slice(0, 40).map(pick);
          CM.open[w.item_id] = all.filter((x) => x.is_q && !x.my_reply).slice(0, 8).map(pick);   // 没回的提问单独留一份：先筛没回的再取前几条，不只在最近 40 条里找
          CM.polled[w.item_id] = w.polled;
        } catch (_) { /* 这一轮没读到，下一轮再试 */ }
      }
      CM.busy = false;
    }
    CM.list = [].concat(...Object.values(CM.by)).sort((a, b) => b.ctime - a.ctime).slice(0, 40);
    CM.qs = [].concat(...Object.values(CM.open)).sort((a, b) => b.ctime - a.ctime).slice(0, 6);
    drawStream();
    if (built) CM.ready = true;   // 第一遍读到的不算「新来的」，之后真有新评论才飞进来
  }
  function drawStream() {
    if (!built) return;
    const S = D.state(), now = S ? S.now : Date.now() / 1000;
    const label = (c) => { const w = (S ? S.works : []).find((x) => x.item_id === c.item); return w ? D.workName(w) : ''; };
    const row = (c, cls) => `<button type="button" class="b-cm ${c.q ? 'q' : ''} ${cls}" data-cid="${esc(c.cid)}" data-item="${esc(c.item)}">
        <span class="b-cm-m"><b>${esc(D.nk(c.nick))}</b><span>${agoMin(c.ctime, now)}</span>${c.q ? '<i>提问</i>' : ''}<span class="b-cm-w">${esc(label(c))}</span></span>
        <span class="b-cm-t">${D.emo(esc(D.tx(c.text).replace(/\s+/g, ' ').slice(0, 80)))}</span></button>`;
    /* 评论流：新来的那几条从上面飞进来；最多留 5 条，节点数不会越攒越多 */
    const top = CM.list.slice(0, 5), fresh = CM.ready ? new Set(top.filter((c) => !CM.seen.has(c.cid)).map((c) => c.cid)) : new Set();
    CM.seen = new Set(CM.list.map((c) => c.cid));
/* 三种情况分开说：还没拉到（一条评论都没取回来过）、正在读（骨架）、真的是 0 */
    const fetched = !!S && D.autoWorks().some((w) => w.polled), Q = D.sumAuto('unanswered');
    const sk = '<span class="b-sk" aria-hidden="true"><i></i><i></i><i></i></span>', none = (t) => `<span class="b-none">${t}</span>`;
    putHtml(B.stream, top.length ? top.map((c) => row(c, fresh.has(c.cid) ? 'in' : '')).join('') : !fetched ? none('还没拉到评论。看板开着就会自己去拉，第一遍大约一两分钟。') : !CM.ready ? sk : none('最近几条作品下还没有评论。有新评论会出现在这里。'));
    const qs = CM.qs.slice(0, 3);
    putHtml(B.qlist, qs.length ? qs.map((c) => row(c, '')).join('') : !fetched ? none('还没拉到评论。') : !CM.ready ? sk : Q ? none(`还有 ${fmtInt(Q)} 个提问没回，点上面那块去评论页看。`) : none('提问都回完了。'));
  }

  function buildBoard() {
    const S = D.state();
    if (!board || !S || !DATA) return;
    const su = DATA.setup;
    const want = su && !su.done ? 'setup' : S.auth_needed ? 'login' : '';
    if (!want && built && need === '') { updateBoard(); return; }
    if (want && want === need && board._steps === JSON.stringify(su && su.steps)) return;
    need = want;
    const now = new Date();
    const top = `<div class="b-top"><div class="b-clock"><b data-b="clock"></b><time data-b="date" datetime="${now.toISOString().slice(0, 10)}"></time></div>
        <div class="b-live" role="status"><i class="live-dot"></i><span data-b="live"></span><button type="button" class="btn ghost sm b-tv-btn" data-act="tv">大屏模式</button></div></div>`;
    /* 还没配好 / 登录失效：看板上就是那几步，做完一步亮一步 */
    if (need) {
      const st = (su && su.steps) || {}, rows = [['cli', '装抖音开放 CLI', '数据都通过它拿'], ['login', '用抖音扫码登录', '登录信息存在你电脑上'], ['key', '填 DeepSeek 的 key', '可以跳过，填了才有 AI 归纳'], ['positioning', '写一段「我的定位」', '可以跳过，选题建议会按它给']];
      const left = need === 'login' ? 1 : rows.slice(0, 2).filter((r) => !st[r[0]]).length;
      board._steps = JSON.stringify(su && su.steps);
      built = false; board.shots = null;
      const cam = { fx: 10, fy: 0, s: 0.92, rx: 8, ry: -12, ox: 0, oy: 0.03, bm: 0, bf: 0, v: 0 };   // 板子摆在右半边，左边留给那句话和按钮
      board.set({ len: 1, keys: [[0, cam], [1, cam]],
        main: rows.map((r, i) => slab({ cls: 'w-step' + (st[r[0]] ? ' done' : ''), act: 1, attrs: `data-act="${need === 'login' && r[0] === 'login' ? 'login' : 'setup'}"`, x: 330 + (i % 2 ? 40 : -30), y: -255 + i * 170, z: st[r[0]] ? 0 : 60, w: 720, h: 140, d: st[r[0]] ? 14 : 26, r: 26,
          html: `<b class="w-step-n">${st[r[0]] ? '✓' : '0' + (i + 1)}</b><span class="w-step-t">${r[1]}</span><span class="w-step-x">${st[r[0]] ? '好了' : r[2]}</span>` })).join(''),
        hud: `<div class="w-cap on" data-i="0"><h2 class="w-h1">${need === 'login' ? '登录失效了<br>重新扫码继续' : `还差 ${left} 步<br>就能看到数据`}</h2>
          <p class="w-lede">${need === 'login' ? '评论、粉丝这些数据都要登录以后才拿得到。登录信息由抖音 CLI 存在你自己电脑上。' : '前两步配好才有数据；后两步不弄也能用，随时可以在设置里补。'}</p>
          <div class="w-acts"><button type="button" class="btn primary" data-act="${need}">${need === 'login' ? '扫码登录' : '继续配置'}</button></div></div>` });
      return;
    }
    /* 正常的看板：先把每块板子搭好（只搭一次），之后只改里面的数 */
    const head = (t, sub) => `<span class="b-h">${t}${sub ? `<small data-b="${sub}"></small>` : ''}</span>`;
    let main = slab({ cls: 'w-fans', act: 1, attrs: 'data-go="overview" aria-label="粉丝数，点开看完整走势"', x: -480, y: -125, w: 600, h: 370, d: 30, r: 28,
      html: `${head('粉丝', 'fansAt')}<span class="b-odo" data-b="odo"></span><span class="b-delta"><span data-b="today"></span><i class="b-plus" data-b="plus" aria-hidden="true"></i><span class="b-meta" data-b="meta"></span></span><span class="w-chart" data-b="spark"></span>` });
    main += txt(-780, 86, 2, 'w-th', '观众在关心什么<small data-b="topicsAt"></small>');
    for (let i = 0; i < 6; i++) {
      main += slab({ cls: 'w-bar' + (i ? '' : ' lead'), act: 1, attrs: `data-b="bar${i}" hidden`, x: -780 + 125, y: 164 + i * 46, w: 250, h: 26, d: i ? 8 : 14, r: 9, html: '<i class="b-fill"></i>' })
        + `<button type="button" class="w-txt w-tl" data-b="tl${i}" tabindex="-1" aria-hidden="true" hidden style="transform:translate3d(${-780 + 272}px,${148 + i * 46}px,10px)"><span data-b="tn${i}"></span><em data-b="tv${i}"></em></button>`;   // 名字和条数也能点（键盘和读屏走左边那根条，这里不重复占一个 Tab 位）
    }
    main += slab({ cls: 'w-stream', x: 510, y: -71, w: 540, h: 478, d: 24, r: 28, html: `${head('最新评论', 'cmAt')}<span class="b-list" data-b="stream"></span>` });
    main += slab({ cls: 'w-works', act: 1, attrs: 'data-go="comments"', x: 510, y: 287, w: 540, h: 190, d: 18, r: 24, html: `${head('作品评论', 'worksAt')}<span class="b-works" data-b="works"></span>` });
    const float = slab({ cls: 'w-ask', act: 1, attrs: 'data-todo="unreplied" data-b="ask"', x: 30, y: -232, z: 150, w: 300, h: 216, d: 44, r: 44,
        html: '<span class="w-ask-n" data-b="q"></span><span class="w-ask-t" data-b="qt"></span>' })
      + slab({ cls: 'w-qlist', x: 30, y: 62, z: 150, w: 360, h: 332, d: 18, r: 24, html: `${head('最新的提问')}<span class="b-list" data-b="qlist"></span>` })
      + slab({ cls: 'w-chip', act: 1, attrs: 'data-todo="new" data-b="chipNew"', x: -62, y: 268, z: 110, w: 172, h: 60, d: 12, r: 30, html: '新评论<b data-b="n"></b>' })
      + slab({ cls: 'w-chip', act: 1, attrs: 'data-todo="follow" data-b="chipFu"', x: 122, y: 268, z: 110, w: 172, h: 60, d: 12, r: 30, html: '待跟进<b data-b="fu"></b>' })
      + slab({ cls: 'w-chip wide', act: 1, attrs: 'data-go="avatar"', x: 30, y: 342, z: 110, w: 356, h: 60, d: 12, r: 30, html: 'AI 分身<b data-b="avatar"></b>' });
    built = true;
    board.shots = SHOTS.map((x) => x[1]);
    if (TV.on) board.shots[0] = WIDE_TV;
    board.set({ len: 1, keys: [], main, float,
      hud: `${top}<button type="button" class="b-lower" data-b="lower" data-act="points" hidden><b data-b="lowerK"></b><span data-b="lowerT"></span></button>
        <nav class="b-ctl" aria-label="大屏模式的控制">${SHOTS.map((x, i) => `<button type="button" data-shot="${i}">${x[0]}</button>`).join('')}
          <button type="button" data-act="rotate" aria-pressed="false">轮换</button><button type="button" data-act="tv-exit">退出大屏</button></nav>` });
    $$('[data-b]', stage).forEach((n) => { B[n.dataset.b] = n; });
    markShot(board.shot);
    updateBoard();
    tick5();
    loadStream();
  }
  function markShot(i) { if (stage) stage.dataset.at = i; if (stage) $$('[data-shot]', stage).forEach((n) => { const on = Number(n.dataset.shot) === i; n.classList.toggle('on', on); n.setAttribute('aria-pressed', on ? 'true' : 'false'); }); }

  /* 只改数，不重搭：这样里程表能滚、条形能平滑变、节点数始终不变 */
  let lastFans = null, avatar = null, avatarAt = 0, brief = null, lowerI = 0, stateAt = Date.now();
  function updateBoard() {
    const S = D.state();
    if (!built || !S) return;
    const now = S.now, f = S.followers, me = S.me || {}, cur = f.current ?? me.followers, T = (S.poll || {}).tasks || {};
    const when = (k) => { const p = T[k]; if (!p || !p.last) return '还没拉到'; const next = Math.max(0, Math.round((p.last + p.every - now) / 60)); return `${agoMin(p.last, now)}更新，${p.ok === false ? '上次没成功' : next ? '约 ' + next + ' 分钟后再拉' : '马上再拉'}`; };
    odo(B.odo, cur);
    if (lastFans != null && cur != null && cur !== lastFans && !c.calm()) {   // 数真的变了才出浮签
      B.plus.textContent = (cur > lastFans ? '+' : '−') + fmtInt(Math.abs(cur - lastFans));
      B.plus.classList.remove('go'); void B.plus.offsetWidth; B.plus.classList.add('go');
    }
    lastFans = cur;
    put(B.today, f.today == null ? '今天的变化还在攒' : '今天 ' + (f.today === 0 ? '持平' : D.signed(f.today)));
    put(B.fansAt, when('followers'));
    const sk = f.series.length + '|' + (f.series.length ? f.series[f.series.length - 1].join(',') : '');
    if (B.spark._k !== sk) { B.spark._k = sk; B.spark.innerHTML = chart(f.series.filter((p) => p[0] >= now - 86400)); }
    const Q = D.sumAuto('unanswered'), N = D.sumAuto('new');
    const fetched = D.autoWorks().some((w) => w.polled);   // 一条评论都还没拉到的时候，不能把「0」说成「都回完了」
    put(B.q, fetched ? fmtInt(Q) : '—'); put(B.qt, !fetched ? '还没拉到评论' : Q ? '个提问等你回' : '提问都回完了');
    B.ask.setAttribute('aria-label', `${Q} 个提问等你回，去回复`);
    put(B.n, fetched ? fmtInt(N) : '—'); B.chipNew.classList.toggle('hot', N > 0);
    put(B.fu, fmtInt((S.followups || []).length));
    put(B.meta, [me.likes != null ? '获赞 ' + D.fmtWan(me.likes) : '', me.works != null ? '作品 ' + fmtInt(me.works) : ''].filter(Boolean).join('　'));
    put(B.cmAt, when('comments'));
    put(B.worksAt, '近 24 小时');
    const works = D.autoWorks().slice(0, 3);
    putHtml(B.works, works.length ? works.map((w) => { const g = w.grow; return `<span class="b-wk"><span>${esc(D.workName(w))}</span><b>${w.total == null ? '—' : fmtInt(w.total)}</b><em class="${g && g.d > 0 ? 'up' : ''}">${!g ? '—' : g.d === 0 ? '持平' : D.signed(g.d)}</em></span>`; }).join('') : '<span class="b-none">作品列表还没拉到。</span>');
    /* 观众关心点：条形只改 scaleX，数据一变就平滑过去 */
    const topics = INS ? INS.topics.filter((t) => t.n > 0).slice(0, 6) : [], max = Math.max(1, ...topics.map((t) => t.n));
    put(B.topicsAt, INS ? `最近 7 天 ${fmtInt(INS.total)} 条评论，本机按关键词粗分` : '正在统计');
    for (let i = 0; i < 6; i++) {
      const t = topics[i], bar = B['bar' + i];
      bar.hidden = !t;
      put(B['tn' + i], t ? t.name : ''); put(B['tv' + i], t ? fmtInt(t.n) + ' 条' : '');
      B['tl' + i].hidden = !t; if (t) B['tl' + i].dataset.topic = t.name;
      if (t) { bar.dataset.topic = t.name; bar.setAttribute('aria-label', `${t.name}，${t.n} 条评论，点开看`); const w = (t.n / max).toFixed(3); if (bar._w !== w) { bar._w = w; bar.style.setProperty('--f', w); } }
    }
    put(B.avatar, avatar ? avatar : '状态在「AI 分身」页');
    const off = !S.poll || !S.poll.last_any;
    put(B.live, off ? '还没同步到数据' : `LIVE　最近一次同步 ${agoMin(S.poll.last_any, now)}`);
    B.live.parentNode.classList.remove('off');
    drawStream();
  }
  /* 时钟、日期、底下那条报告要点：5 秒看一次，字变了才动页面。全程只有这一个定时器 */
  const SCN = { comment: '评论', format: '聊天', im_doppe_single_chat: '私聊' };
  function tick5() {
    if (!built || document.hidden || D.tab() !== 'brief') return;
    /* 和本机服务断开了（服务被关掉、电脑睡过）：照实说，画面上的数是多久以前的；连上以后下一次同步会自己改回来 */
    const gap = Date.now() - stateAt;
    if (gap > 25000) ['fansAt', 'cmAt', 'worksAt'].forEach((k) => put(B[k], '断开前的数据'));   // 各块上的「几分钟后再拉」这时候已经不作数了
    if (gap > 25000) { put(B.live, `和看板服务断开了，正在重连。画面上是 ${Math.max(1, Math.round(gap / 60000))} 分钟前的数据`); B.live.parentNode.classList.add('off'); }
    const d = new Date();
    put(B.clock, String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'));
    put(B.date, d.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' }));
    const S = D.state();
    if (S && S.now - avatarAt > 600) {   // AI 分身的状态 10 分钟读一次本机存的（不调抖音接口）
      avatarAt = S.now;
      D.api('/api/avatar').then((a) => { const on = new Set((a && a.biz) || []); const names = Object.keys(SCN).filter((k) => on.has(k)).map((k) => SCN[k]); avatar = !(a && a.ts) || a.biz_err ? null : names.length === 3 ? '三个场景都开着' : names.length ? '开着：' + names.join('、') : '三个场景都关着'; }).catch(() => {});
    }
    /* 报告要点：每 15 秒换一条，换的时候淡出淡入 */
    const pts = [];
    ((brief && brief.reports) || []).forEach((r) => { const rp = r.report; if (!rp) return; (rp.suggestions.length ? rp.suggestions : rp.points).slice(0, 3).forEach((t) => pts.push([D.titles[r.kind] + (rp.suggestions.length ? '建议的选题' : '的要点'), t])); });
    const first = !pts.length && !!brief && !(brief.reports || []).some((r) => r.report);   // 一份报告都还没有：这一条改成指路，先做哪三件事在下面
    B.lower.hidden = !pts.length && !first;
    if (first) { put(B.lowerK, '第一次用'); put(B.lowerT, '往下滚，先做这三件事 ↓'); }
    if (pts.length && (lowerI++ % 3 === 0)) {
      const p = pts[Math.floor(lowerI / 3) % pts.length];
      if (B.lowerT._v !== p[1]) { B.lower.classList.remove('swap'); void B.lower.offsetWidth; B.lower.classList.add('swap'); put(B.lowerK, p[0]); put(B.lowerT, p[1]); }
    }
    if (TV.on) c.wake();   // 动效调安静时逐帧循环是停着的：靠这里每 5 秒叫醒一次，轮换和防烧屏的挪位才走得动
  }
  setInterval(tick5, 5000);

  /* ---------- 大屏模式 ---------- */
  const TV = { on: false, lock: null, idle: 0, fs: false };
  async function wake() {
    if (!TV.on || TV.lock || document.hidden) return;
    try {
      if (!navigator.wakeLock) throw new Error('这个浏览器不支持');
      TV.lock = await navigator.wakeLock.request('screen');
      TV.lock.addEventListener('release', () => { TV.lock = null; });
    } catch (e) { if (!TV.warned) { TV.warned = true; D.toast('没拿到「保持屏幕常亮」的权限。大屏照常用，但请在系统设置里把显示器的休眠关掉'); } }
  }
  function tvIdle() { H.classList.remove('tv-idle'); clearTimeout(TV.idle); if (TV.on) TV.idle = setTimeout(() => H.classList.add('tv-idle'), 3000); }
  function setTv(on, fromUser) {
    if (on === TV.on) return;
    if (on && D.tab() !== 'brief') D.go('brief');
    if (on && (!stage || getComputedStyle(stage).display === 'none')) { D.store.set('dy_tv', ''); if (fromUser) D.toast('这个窗口太窄，放不下大屏看板。把窗口拉宽，或者在电脑、电视上打开'); return; }
    TV.on = on;
    D.store.set('dy_tv', on ? '1' : '');
    if (on && fromUser && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().then(() => { TV.fs = true; }).catch(() => {});
    const apply = () => {
      H.classList.toggle('tv', on);
      if (board) { board.slow = on; board.rotate = on && D.store.get('dy_tv_rotate', '1') === '1'; if (board.shots) board.shots[0] = on ? WIDE_TV : WIDE; if (!on && board.shot !== 0) board.go(0); else board.retarget(); board.holdT = performance.now() / 1000; }
      const rb = stage && $('[data-act="rotate"]', stage);
      if (rb) rb.setAttribute('aria-pressed', board && board.rotate ? 'true' : 'false');
      if (on) window.scrollTo({ top: 0 });
      else if (board) board.hud.style.transform = '';
      tvIdle();
      worlds.forEach((w) => w.layout());
    };
    /* 进、出大屏不硬切：导航淡出，时钟和要点条各自移到新位置，看板整体过渡过去 */
    if (document.startViewTransition && built && !c.calm() && !document.hidden) {
      H.classList.add('vt-tv');
      const vt = document.startViewTransition(apply);
      [vt.ready, vt.finished].forEach((p) => p.catch(() => {}));
      vt.finished.finally(() => H.classList.remove('vt-tv'));
    } else apply();
    if (on) {
      wake();
      D.toast('大屏模式：Esc 退出，空格开关轮换，左右方向键换画面');
    } else {
      if (TV.lock) { TV.lock.release().catch(() => {}); TV.lock = null; }
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      TV.fs = false;
    }
  }
  document.addEventListener('fullscreenchange', () => { if (TV.on && TV.fs && !document.fullscreenElement) setTv(false); });   // 全屏里按 Esc：浏览器先退全屏，这里跟着回桌面模式
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
  window.addEventListener('pointermove', tvIdle, { passive: true });
  window.addEventListener('keydown', (e) => {   // 大屏模式下键盘只管这几件事，别的键不往下传（免得误切页面）
    if (!TV.on && (e.key === 'f' || e.key === 'F') && !e.metaKey && !e.ctrlKey && !e.altKey && !e.isComposing && D.tab() === 'brief'
      && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName || '') && !e.target.isContentEditable && ['#modal', '#drawer', '#palette'].every((q) => { const n = $(q); return !n || n.hidden; })) {
      e.preventDefault();
      if (!built) { D.toast('账号配好、数据出来以后，才能进大屏'); return; }
      setTv(true, true); return;   // 看板页按 F：进大屏
    }
    if (!TV.on || e.metaKey || e.ctrlKey) return;
    if (e.shiftKey && (e.key === 'R' || e.key === 'r')) return;   // 录屏模式的开关照常能用
    const n = board.shots ? board.shots.length : 1;
    if (e.key === 'Escape') setTv(false);
    else if (e.key === ' ') toggleRotate();
    else if (e.key === 'ArrowRight') board.go((board.shot + 1) % n);
    else if (e.key === 'ArrowLeft') board.go((board.shot + n - 1) % n);
    else if (e.key !== 'Tab' && e.key !== 'Enter') { e.stopPropagation(); return; }
    else return;
    e.preventDefault(); e.stopPropagation(); tvIdle();
  }, true);
  function toggleRotate() {
    board.rotate = !board.rotate;
    board.holdT = performance.now() / 1000;   // 只重记停留时间，不碰推镜进度
    D.store.set('dy_tv_rotate', board.rotate ? '1' : '0');
    const rb = $('[data-act="rotate"]', stage);
    if (rb) rb.setAttribute('aria-pressed', board.rotate ? 'true' : 'false');
    D.toast(board.rotate ? (c.calm() ? '轮换已打开：每 14 秒换一个画面（动效调安静了，直接切换，不推镜头）' : '轮换已打开：每 14 秒换一个画面') : '轮换已关：停在现在这个画面');
  }
  if (stage) stage.addEventListener('click', (e) => {
    const t = e.target.closest('[data-topic]'), a = e.target.closest('[data-act]'), sh = e.target.closest('[data-shot]'), cm = e.target.closest('.b-cm');
    if (t && t.dataset.topic) D.openTopic(t.dataset.topic);
    if (sh) board.go(Number(sh.dataset.shot));
    if (cm) { if (TV.on) setTv(false); D.goComment(cm.dataset.item, cm.dataset.cid, cm.classList.contains('q')); }
    if (a && a.dataset.act === 'tv') setTv(true, true);
    if (a && a.dataset.act === 'tv-exit') setTv(false);
    if (a && a.dataset.act === 'rotate') toggleRotate();
    if (a && a.dataset.act === 'points' && !TV.on) { const p = $('#brief-points'); if (p) p.scrollIntoView({ block: 'start', behavior: c.calm() ? 'auto' : 'smooth' }); }
    if (TV.on && e.target.closest('[data-go],[data-todo]')) setTv(false);   // 从大屏点进别的页面：先回桌面模式
  }, true);
  document.addEventListener('dy:tv', () => setTv(!TV.on, true));
  document.addEventListener('dy:tab', (e) => { if (TV.on && e.detail !== 'brief') setTv(false); });
  if (D.store.get('dy_tv', '') === '1') {   // 上次是开着大屏关掉 / 自动刷新的：回来还是大屏（全屏要用户点一下才能恢复，浏览器的规矩）
    setTv(true);
    document.addEventListener('click', () => { if (TV.on && !document.fullscreenElement && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().then(() => { TV.fs = true; }).catch(() => {}); }, { once: true });
  }

  /* ====================== 报告开头的几幕 ====================== */
  /* 把一份报告里最要紧的几块（结论、关键数字、分布、占比、建议）摆进同一个空间，镜头一幕一幕推过去；完整内容在下面的正文里。
     场景从左到右排开、上下错落，相邻两幕分在两组平面上：镜头对着哪一幕，旁边那幕就是虚的。 */
  function reportScenes(rep) {
    const B = rep.blocks, id = (b) => `rp${rep.id}-${B.indexOf(b)}`, out = [];
    const src = (b) => (b.ai ? '<i class="src ai">AI 归纳</i>' : '<i class="src cnt">本机数出来的</i>');
    const lead = B.find((b) => b.t === 'lead' && !b.title);
    if (lead) {
      const lines = Math.min(8, Math.ceil(lead.text.length / 24)), h = 150 + lines * 52;
      out.push({ name: '结论', w: 980, h, build: (x, y, z) => slab({ cls: 'w-paper', act: 1, attrs: `data-toc="${id(lead)}"`, x, y, z, w: 980, h, d: 30, r: 32, html: `<span class="w-k">结论${src(lead)}</span><span class="w-lead">${esc(lead.text)}</span>` }) });
    }
    const stats = B.find((b) => b.t === 'stats');
    if (stats && stats.items.length) {
      const it = stats.items.slice(0, 4), n = it.length, tw = 300, gap = 30, w = n * tw + (n - 1) * gap;
      out.push({ name: '关键数字', w, h: 250, build: (x, y, z) => it.map((s, i) => slab({ cls: 'w-tile', act: 1, attrs: `data-toc="${id(stats)}"`, x: x - w / 2 + tw / 2 + i * (tw + gap), y: y + (i % 2 ? 16 : -16), z, w: tw, h: 230, d: 26, r: 30,
        html: `<span class="w-tile-v">${esc(s[1])}</span><span class="w-tile-k">${esc(s[0])}</span>${s[2] ? `<span class="w-tile-s">${esc(s[2])}</span>` : ''}` })).join('') });
    }
    const bars = B.find((b) => b.t === 'bars');
    if (bars && bars.rows.length) {
      const rows = bars.rows.slice(0, 6), h = 110 + rows.length * 54;
      out.push({ name: bars.title, w: 980, h, build: (x, y, z) => txt(x - 490, y - h / 2, z + 2, 'w-th', `${esc(bars.title)}${src(bars)}`)
        + plates(rows.map((r) => ({ name: r.name, v: r.share || 0, label: `${r.n}${(bars.unit || '').trim()}`, vid: id(bars) })), x - 490, y - h / 2 + 96, z, 520, () => `data-toc="${id(bars)}"`) });
    }
    const ratio = B.find((b) => b.t === 'items' && b.items.length === 1 && !b.ai && /(\d{1,3})\s*%/.test(b.items[0].title || ''));
    if (ratio) {
      const pct = Math.min(100, Number(/(\d{1,3})\s*%/.exec(ratio.items[0].title)[1]));
      out.push({ name: ratio.title, w: 620, h: 400, build: (x, y, z) => slab({ cls: 'w-ask w-ratio', act: 1, attrs: `data-toc="${id(ratio)}"`, x, y, z, w: 620, h: 400, d: 40, r: 44,
        html: `<span class="w-k">${esc(ratio.title)}</span><span class="w-ask-n">${pct}<small>%</small></span><span class="w-meter"><i style="--w:${(pct / 100).toFixed(3)}"></i></span><span class="w-ask-t">${esc(ratio.items[0].title)}</span>` }) });
    }
    const sug = B.find((b) => b.t === 'suggest');
    if (sug && sug.items.length) {
      const it = sug.items.slice(0, 4), cw = 560, ch = 150, gap = 26, cols = it.length > 1 ? 2 : 1, rws = Math.ceil(it.length / cols), w = cols * cw + (cols - 1) * gap, h = 90 + rws * ch + (rws - 1) * gap;
      out.push({ name: sug.title, w, h, build: (x, y, z) => txt(x - w / 2, y - h / 2, z + 2, 'w-th', `${esc(sug.title)}${src(sug)}`)
        + it.map((s, i) => slab({ cls: 'w-sug', act: 1, attrs: `data-toc="${id(sug)}"`, x: x - w / 2 + cw / 2 + (i % cols) * (cw + gap), y: y - h / 2 + 90 + ch / 2 + Math.floor(i / cols) * (ch + gap), z, w: cw, h: ch, d: 20, r: 26,
          html: `<b class="w-sug-n">${String(i + 1).padStart(2, '0')}</b><span class="w-sug-t">${esc(s.title)}</span>` })).join('') });
    }
    return out;
  }
  const reportWorlds = {};
  function buildReport({ kind, rep }) {
    const host = $('#rp-' + kind + ' .rp-world');
    if (!host || !rep) return;
    if (host._rid === rep.id && host.firstChild) return;
    host._rid = rep.id;
    const scenes = reportScenes(rep);
    if (reportWorlds[kind]) reportWorlds[kind].dead = true;
    if (scenes.length < 2) { host.innerHTML = ''; return; }
    const W = World(host, { label: '这份报告最要紧的几件事', cls: 'report', bleed: true, active: () => D.tab() === kind });
    reportWorlds[kind] = W;
    const html = ['', ''], cams = [], n = scenes.length;
    let x = 0, right = 0;
    const rowEnd = [-1e9, -1e9];
    scenes.forEach((s, i) => {   // 上下两排错开着放：相邻两幕（不同排、不同平面）离得近，推近一幕时旁边那幕正好虚在角上；同一排的两幕隔开 420，不会同时清楚地出现在画面里
      const g = i % 2;
      x = Math.max(x, rowEnd[g] + 420);
      rowEnd[g] = x + s.w;
      const cx = x + s.w / 2, cy = i % 2 ? 300 : -300, z = g ? 150 : 0;
      html[g] += s.build(cx, cy, z);
      const fit = Math.min(1.18, (1600 * 0.74) / s.w, (900 * 0.62) / s.h);
      cams.push({ fx: cx, fy: cy, s: fit, rx: 4, ry: i % 2 ? 5 : -5, ox: 0, oy: -0.035, bm: g ? 5 : 0, bf: g ? 0 : 5, v: 0 });
      right = Math.max(right, cx + s.w / 2);
      x += s.w * 0.5 + 80;
    });
    /* 时间表：一幕一幕推过去，每一幕 = 移动 + 停下来读。没有「全貌」那一幕（字太小，看不清）。
       还没滚到钉住的位置时（p = 0）镜头把第一幕（结论）摆在画面上半截：报告标题下面露出来的就是结论，不是一块空的 */
    const k0 = Math.min(VP.w / 1600, VP.h / 900), c0 = cams[0];
    const top0 = { ...c0, oy: Math.min(c0.oy, (112 + (scenes[0].h * c0.s * k0) / 2) / VP.h - 0.5) };
    const keys = [[0, top0], [0.03, top0]], caps = [], stops = [], seg = 0.97 / n;
    cams.forEach((cam, i) => {
      const a = 0.03 + i * seg;
      keys.push([a + seg * (i ? 0.42 : 0.3), cam], [a + seg, cam]);
      stops.push(a + seg * 0.55);
      if (i) caps.push(a + seg * 0.2);
    });
    W.stops = stops;
    W.lift = 84 / VP.h;
    W.set({ len: 1 + n * 0.72, keys, caps, main: html[0], float: html[1],
      hud: `<nav class="w-steps" aria-label="这几幕">${scenes.map((s, i) => `<button type="button" data-step="${i}">${esc(s.name)}</button>`).join('')}<button type="button" class="link" data-act="skip-world">直接看全文</button></nav>` });
  }
  document.addEventListener('click', (e) => {
    const host = e.target.closest ? e.target.closest('.rp-world') : null;
    if (!host) return;
    const kind = Object.keys(reportWorlds).find((k) => reportWorlds[k].host === host), st = e.target.closest('[data-step]');
    if (st && kind) reportWorlds[kind].jump(Number(st.dataset.step));
    if (e.target.closest('[data-act="skip-world"]')) { const b = host.parentElement.querySelector('.rp-body'); if (b) b.scrollIntoView({ block: 'start', behavior: c.calm() ? 'auto' : 'smooth' }); }
  });

  async function refresh(detail) {
    if (detail) { DATA = detail; brief = detail.brief; }
    if (!DATA) return;
    buildBoard();
    const r = await c.insights();
    if (r && r !== INS) { INS = r; updateBoard(); }
    loadStream();
    c.wake();
  }
  return {
    brief: refresh,
    state() { stateAt = Date.now(); fillBg(); if (DATA) refresh(); },
    soak(n) { for (let i = 0; i < n; i++) { updateBoard(); drawStream(); } return stage ? stage.getElementsByTagName('*').length : 0; },   // 自测用：连着刷新很多遍，看节点数涨不涨
    report: buildReport,
    tab() { worlds.forEach((w) => w.layout()); restBg(); c.wake(); },
  };
}
