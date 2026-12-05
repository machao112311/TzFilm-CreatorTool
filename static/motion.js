/* 动效引擎。模块脚本，在页面主脚本之后载入；万一没载上，页面照常用，只是没有动效和 3D 场景。
   管这几件事：一个统一的逐帧循环（页面切到后台就停，没人要画就不转）、条形和数字的出场、厚板跟随指针倾斜、
   导航选中底的滑动、顶栏按实际宽度分档、报告目录跟着滚动高亮、帧率采样；3D 场景（看板、报告开头的几幕）在 world.js。
   只动 transform / opacity / filter / clip-path，不碰布局属性。除了读本机接口，不发任何请求。 */
const D = window.DY;
const H = document.documentElement;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const eio3 = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);   // 三次方缓入缓出
const eo3 = (t) => 1 - Math.pow(1 - t, 3);
const damp = (cur, target, tau, dt) => cur + (target - cur) * (1 - Math.exp(-dt / tau));   // 临界阻尼式的追随，不回弹
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

/* ---------- 动效开关：系统的「减少动态效果」、自己的「动效调安静」、页面在不在眼前 ---------- */
const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
const M = { reduce: mq.matches, still: D.store.get('dy_motion', '') === 'still', hidden: document.hidden };
const calm = () => M.reduce || M.still;
const motionSubs = new Set();
function applyMotion() {
  H.classList.toggle('lk-still', M.still);
  H.classList.toggle('lk-paused', M.hidden);
  motionSubs.forEach((fn) => fn());
  if (!M.hidden) wake();
}
mq.addEventListener('change', () => { M.reduce = mq.matches; applyMotion(); });
document.addEventListener('visibilitychange', () => { M.hidden = document.hidden; applyMotion(); });
document.addEventListener('dy:still', (e) => {
  M.still = !!e.detail;
  D.store.set('dy_motion', M.still ? 'still' : '');
  applyMotion();
  D.toast(M.still ? '动效已调安静：背景不再漂，滚动镜头停在全景' : '完整动效已恢复');
});

/* ---------- 逐帧循环：有人要画才转；谁都不用了就停，不空转 ---------- */
const subs = new Set();
let raf = 0, last = 0;
function tick(now) {
  raf = 0;
  const dt = clamp((now - last) / 1000, 0.001, 0.05);
  last = now;
  let more = false;
  for (const fn of subs) if (fn(now / 1000, dt) !== false) more = true;
  if (more && !M.hidden) raf = requestAnimationFrame(tick);
}
function wake() {
  if (raf || M.hidden) return;
  last = performance.now() - 16;
  raf = requestAnimationFrame(tick);
}
const onFrame = (fn) => { subs.add(fn); wake(); return () => subs.delete(fn); };
window.addEventListener('scroll', wake, { passive: true });
window.addEventListener('pointermove', wake, { passive: true });

/* ---------- 视口：录屏放大用的是 html 上的 zoom，量一下实际倍率，钉住的那一屏才正好是一屏 ---------- */
const VP = { w: window.innerWidth, h: window.innerHeight, z: 1 };
const probe = el('div');
probe.style.cssText = 'position:fixed;left:0;top:0;width:100px;height:100px;visibility:hidden;pointer-events:none';
const resizeSubs = new Set();
function measure() {
  document.body.appendChild(probe);
  VP.z = probe.getBoundingClientRect().height / 100 || 1;
  probe.remove();
  VP.w = window.innerWidth / VP.z;
  VP.h = window.innerHeight / VP.z;
  H.style.setProperty('--lk-vh', VP.h.toFixed(2) + 'px');
  shell();
  resizeSubs.forEach((fn) => fn());
  ink();
  wake();
}
let rz = 0;
window.addEventListener('resize', () => { cancelAnimationFrame(rz); rz = requestAnimationFrame(measure); });

/* ---------- 顶栏的几档：按实际可用宽度（算上录屏放大）定，写在 html 的 data-w 上；顺手量出工具岛的宽度给导航留位置 ---------- */
function shell() {
  const tools = $('.top-tools');
  if (tools && tools.offsetWidth) H.style.setProperty('--tools-w', tools.offsetWidth + 'px');
  H.dataset.w = VP.w < 1100 ? 's' : VP.w < 1380 ? 'm' : VP.w < 1640 ? 'l' : VP.w < 2100 ? 'xl' : 'xxl';
}

/* ---------- 导航：选中项的底是一整层，靠 clip-path 滑到新位置 ---------- */
function ink() {
  const nav = $('.nav');
  if (!nav) return;
  let i = $('.nav-ink', nav);
  if (!i) { i = el('i', 'nav-ink'); i.setAttribute('aria-hidden', 'true'); nav.prepend(i); }
  const b = $('button.active', nav);
  if (!b || !nav.clientWidth) return;
  if (!i._placed) {   // 第一次摆位置不做动画，之后换页才滑
    i._placed = 1;
    i.style.transition = 'none';
    requestAnimationFrame(() => requestAnimationFrame(() => { i.style.transition = ''; }));
  }
  i.style.setProperty('--il', b.offsetLeft + 'px');
  i.style.setProperty('--ir', Math.max(0, nav.clientWidth - b.offsetLeft - b.offsetWidth) + 'px');
}

/* ---------- 出场：进了视口加 .lk-in（条形从左边长出来、数字滚到位都听它），只演一次 ---------- */
const io = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    io.unobserve(e.target);
    e.target.classList.add('lk-in');
    $$('[data-lk-count]', e.target).forEach(countUp);
  }
}, { rootMargin: '0px 0px -8% 0px', threshold: 0.04 });
/* 报告目录：正文滚到哪一块，目录里那一项就亮 */
const spy = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    const rp = e.target.closest('.rp');
    if (rp) $$('.toc-i', rp).forEach((b) => { const on = b.dataset.toc === e.target.id; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
  }
}, { rootMargin: '-18% 0px -72% 0px' });
const DRESS = {
  grow: '.rp-block, #insights-panel',                              // 里面的条形进了视口再长
  count: '.rp-stats .d-stat .v, .rp-ratio-fig',                    // 数字滚到位
  tilt: '.rp-stats .d-stat, .rp-item.sug, .brief-card, .stats .stat',   // 有厚度的板，跟随指针倾斜
};
let dressQueued = 0, ready = false;
function dress() {
  dressQueued = 0;
  $$(DRESS.count).forEach((e) => { if (!e._lk) { e._lk = 1; e.setAttribute('data-lk-count', ''); } });
  $$(DRESS.grow).forEach((e) => { if (!e._lk) { e._lk = 1; e.classList.add('lk-grow'); io.observe(e); } });
  $$('.rp-block[id]').forEach((e) => { if (!e._spy) { e._spy = 1; spy.observe(e); } });
  $$(DRESS.tilt).forEach((e) => { if (!e._lkt) { e._lkt = 1; e.classList.add('lk-tilt'); } });
  $$('.ins-list').forEach((g) => $$('.ins-row', g).forEach((e, i) => e.style.setProperty('--i', i)));
}
const queueDress = () => { if (ready && !dressQueued) dressQueued = requestAnimationFrame(dress); };
const mo = new MutationObserver(queueDress);
['#brief-root', '#an-radar', '#an-bench', '#an-mine', '#an-pulse', '#ins-list'].forEach((q) => { const n = $(q); if (n) mo.observe(n, { childList: true, subtree: true }); });

/* 数字滚到位：只滚第一段数字，其余文字（单位、逗号格式）原样 */
function countUp(node) {
  if (node._counted || calm()) return;
  node._counted = 1;
  const tn = [...node.childNodes].find((n) => n.nodeType === 3 && /\d/.test(n.nodeValue));
  if (!tn) return;
  const m = /^(\D*?)(\d[\d,]*)(\.\d+)?([\s\S]*)$/.exec(tn.nodeValue);
  if (!m) return;
  const target = Number(m[2].replace(/,/g, '') + (m[3] || '')), dec = m[3] ? m[3].length - 1 : 0, comma = m[2].includes(',');
  if (!Number.isFinite(target) || target === 0) return;
  const fmt = (v) => { const s = v.toFixed(dec); return comma ? Number(s).toLocaleString('zh-CN', { minimumFractionDigits: dec, maximumFractionDigits: dec }) : s; };
  const t0 = performance.now(), dur = 1100, final = tn.nodeValue;
  const step = (now) => {
    const k = clamp((now - t0) / dur, 0, 1);
    tn.nodeValue = k < 1 ? m[1] + fmt(target * eo3(k)) + m[4] : final;
    if (k < 1 && tn.isConnected) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  setTimeout(() => { if (tn.isConnected) tn.nodeValue = final; }, dur + 400);   // 兜底：页面被切到后台、这一帧迟迟不来时，也不会把滚到一半的数留在页面上
}

/* ---------- 指针倾斜：厚板跟着指针转一点，离开后回正 ---------- */
const tilts = new Map();
let tiltCur = null;
function tiltTo(node, tx, ty) {
  let s = tilts.get(node);
  if (!s) { s = { x: 0, y: 0, tx: 0, ty: 0 }; tilts.set(node, s); }
  s.tx = tx; s.ty = ty;
}
document.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch' || calm()) return;
  const node = e.target.closest ? e.target.closest('.lk-tilt') : null;
  if (node !== tiltCur) { if (tiltCur) tiltTo(tiltCur, 0, 0); tiltCur = node; }
  if (!node) return;
  const r = node.getBoundingClientRect(), max = Number(node.dataset.tilt || 5);
  tiltTo(node, -((e.clientY - r.top) / r.height - 0.5) * 2 * max, ((e.clientX - r.left) / r.width - 0.5) * 2 * max);
}, { passive: true });
document.addEventListener('pointerleave', () => { if (tiltCur) { tiltTo(tiltCur, 0, 0); tiltCur = null; wake(); } });
subs.add((t, dt) => {
  if (!tilts.size) return false;
  for (const [node, s] of tilts) {
    s.x = damp(s.x, s.tx, 0.09, dt);
    s.y = damp(s.y, s.ty, 0.09, dt);
    const rest = Math.abs(s.x - s.tx) < 0.01 && Math.abs(s.y - s.ty) < 0.01;
    if (rest && !s.tx && !s.ty) { node.style.removeProperty('--tx'); node.style.removeProperty('--ty'); tilts.delete(node); continue; }
    node.style.setProperty('--tx', s.x.toFixed(2));
    node.style.setProperty('--ty', s.y.toFixed(2));
    if (rest && node !== tiltCur) tilts.delete(node);
  }
  return [...tilts.values()].some((s) => Math.abs(s.x - s.tx) > 0.01 || Math.abs(s.y - s.ty) > 0.01);
});

/* ---------- 帧率采样：LOOKS.fps(毫秒) 只采样；LOOKS.bench() 一边自动滚完整页一边采样 ---------- */
function fps(ms = 3000) {
  return new Promise((res) => {
    const ts = [];
    const f = (t) => {
      ts.push(t);
      if (t - ts[0] < ms) requestAnimationFrame(f);
      else {
        const d = ts.slice(1).map((x, i) => x - ts[i]).sort((a, b) => a - b);
        const n = d.length || 1, at = (q) => d[Math.min(n - 1, Math.floor(n * q))] || 0;
        res({ frames: n, avgFps: +(n * 1000 / (ts[ts.length - 1] - ts[0])).toFixed(1), p50ms: +at(0.5).toFixed(1), p95ms: +at(0.95).toFixed(1), p99ms: +at(0.99).toFixed(1),
          maxMs: +(d[n - 1] || 0).toFixed(1), over20ms: d.filter((x) => x > 20).length, over34ms: d.filter((x) => x > 34).length,
          viewport: window.innerWidth + 'x' + window.innerHeight, dpr: window.devicePixelRatio, hidden: document.hidden });
      }
    };
    requestAnimationFrame(f);
  });
}
async function bench(ms = 6000, from = 0, to = null) {
  const max = document.documentElement.scrollHeight - window.innerHeight;
  const a = from, b = to == null ? max : Math.min(max, to), t0 = performance.now();
  let on = true;
  const go = (now) => { if (!on) return; const k = clamp((now - t0) / ms, 0, 1); window.scrollTo(0, a + (b - a) * k); if (k < 1) requestAnimationFrame(go); };
  window.scrollTo(0, a);
  requestAnimationFrame(go);
  const r = await fps(ms);
  on = false;
  return { ...r, scrolledPx: Math.round(b - a) };
}

/* ---------- 平滑滚动（可选，默认关）：给鼠标滚轮加一点惯性。触控板本来就是顺的，所以不默认开。
   开着的时候才挂滚轮监听；弹窗、抽屉、任何自己能滚的小区域里不接管；按键、点滚动条时立刻放手。 ---------- */
const SM = { on: false, target: null };
function onWheel(e) {
  if (calm() || e.ctrlKey || e.metaKey || e.defaultPrevented || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
  if (!$('#modal').hidden || !$('#drawer').hidden || !$('#palette').hidden) return;
  for (let n = e.target; n && n !== document.body && n.nodeType === 1; n = n.parentElement) {
    if (n.scrollHeight > n.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(n).overflowY)) return;
  }
  e.preventDefault();
  const max = document.documentElement.scrollHeight - window.innerHeight;
  const d = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaMode === 2 ? e.deltaY * window.innerHeight : e.deltaY;
  SM.target = clamp((SM.target == null ? window.scrollY : SM.target) + d, 0, max);
  wake();
}
const smStop = () => { SM.target = null; };
function setSmooth(on) {
  SM.on = !!on;
  SM.target = null;
  window.removeEventListener('wheel', onWheel);
  if (SM.on) window.addEventListener('wheel', onWheel, { passive: false });
}
subs.add((t, dt) => {
  if (SM.target == null) return false;
  const y = damp(window.scrollY, SM.target, 0.1, dt);
  if (Math.abs(SM.target - y) < 0.6) { window.scrollTo(0, SM.target); SM.target = null; return false; }
  window.scrollTo(0, y);
  return true;
});
window.addEventListener('keydown', smStop);
window.addEventListener('pointerdown', smStop);
document.addEventListener('dy:tab', smStop);
document.addEventListener('dy:smooth', (e) => {
  D.store.set('dy_smooth', e.detail ? '1' : '');
  setSmooth(e.detail);
  D.toast(e.detail ? '平滑滚动已打开：鼠标滚轮会带一点惯性' : '平滑滚动已关，回到系统自己的滚动');
});
setSmooth(D.store.get('dy_smooth', '') === '1');

/* ---------- 最近 7 天的评论主题：主场景要用，跟着数据版本走，不重复拉 ---------- */
let insKey = '', insVal = null, insBusy = null;
async function insights() {
  const S = D.state();
  if (!S) return insVal;
  const key = String(S.insight_rev);
  if (key === insKey && insVal) return insVal;
  if (!insBusy) insBusy = D.api('/api/insights?days=7').then((r) => { insVal = r; insKey = key; }).catch(() => {}).finally(() => { insBusy = null; });
  await insBusy;
  return insVal;
}

/* ---------- 启动 ---------- */
const ctx = { D, H, $, $$, el, clamp, lerp, eio3, eo3, damp, VP, M, calm, wake, onFrame, insights, DRESS, queueDress,
  onResize: (fn) => { resizeSubs.add(fn); return () => resizeSubs.delete(fn); },
  onMotion: (fn) => { motionSubs.add(fn); return () => motionSubs.delete(fn); } };
window.LOOKS = { fps, bench, ctx, smooth: () => SM.on, soak: (n) => call('soak', n), frames: () => subs.size };

H.classList.add('js');   // 样式表里所有「先藏起来等出场」的状态都挂在 html.js 下面：脚本没载上就什么都不藏
applyMotion();
measure();
const sysBtn = $('#foot-sys');
if (sysBtn) sysBtn.addEventListener('click', () => $('#rail-readout').click());
document.addEventListener('dy:tab', () => { ink(); queueDress(); wake(); });
document.addEventListener('dy:state', () => requestAnimationFrame(() => { shell(); ink(); }));
if (window.ResizeObserver && $('.top-tools')) new ResizeObserver(() => { shell(); ink(); }).observe($('.top-tools'));
if (document.fonts && document.fonts.ready) document.fonts.ready.then(ink);

let impl = {};
try {
  const mod = await import('/static/world.js');
  impl = mod.init(ctx) || {};
} catch (e) { console.warn('3D 场景没搭起来，页面照常用', e); }
const call = (name, arg) => { try { if (impl[name]) return impl[name](arg); } catch (e) { console.warn('3D 场景出错', name, e); } return undefined; };
document.addEventListener('dy:brief', (e) => call('brief', e.detail));
document.addEventListener('dy:report', (e) => { call('report', e.detail); queueDress(); });
document.addEventListener('dy:state', () => call('state'));
document.addEventListener('dy:tab', (e) => call('tab', e.detail));
document.addEventListener('dy:theme', () => call('theme'));
/* 这个脚本是后载的：把已经发生过的通知补一遍 */
if (D.state()) call('state');
if (D.last['dy:brief']) call('brief', D.last['dy:brief']);
if (D.last['dy:report']) call('report', D.last['dy:report']);
call('tab', D.tab());
ready = true;
dress();
