'use strict';
/* machao-CreatorTool 前端：每 10 秒拉一次 /api/state，其余按需拉。没有任何外部依赖。 */

const TOKEN = document.querySelector('meta[name="dash-token"]').content;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
/* 录屏模式：评论者的昵称、头像、正文里 @ 的人，只在显示这一层打码（数据不动）。自己的不打。 */
const REC = () => document.documentElement.dataset.rec === '1';
const myNick = () => (S && S.me && S.me.nickname) || '';
const nk = (n) => (REC() ? DyMask.nick(n, myNick()) : (n || ''));
const tx = (t) => (REC() ? DyMask.text(t, myNick()) : (t || ''));
const recAv = (u) => (REC() ? '' : safeUrl(u));
/* 动效和 3D 场景（看板、报告开头的几幕）在 motion.js / world.js 里（模块脚本，后载；没载上页面照常用），这里只在几个节点上喊一声。 */
const LAST = {};   // 每种通知最近一次带的内容：动效脚本是后载的，载上来先补看一眼
const emit = (name, detail) => { LAST[name] = detail; document.dispatchEvent(new CustomEvent(name, { detail })); };

/* 同一时刻对同一个读接口的请求共用一个（刚打开页面时好几处都要 /api/state，没必要各发各的） */
const INFLIGHT = new Map();
function api(path, body) {
  if (body !== undefined) return apiSend(path, body);
  const hit = INFLIGHT.get(path);
  if (hit) return hit;
  const p = apiSend(path).finally(() => INFLIGHT.delete(path));
  INFLIGHT.set(path, p);
  return p;
}
async function apiSend(path, body) {
  const opt = { headers: { 'X-Dash-Token': TOKEN } };
  if (body !== undefined) {
    opt.method = 'POST';
    opt.headers['Content-Type'] = 'application/json';
    opt.body = JSON.stringify(body);
  }
  let r;
  try { r = await fetch(path, opt); }
  catch (_) { throw new Error('工作台服务未连接，请重新运行 start-workbench.bat，再刷新网页。'); }
  let data = {};
  try { data = await r.json(); } catch (_) { /* 空 */ }
  if (!r.ok) {
    const e = new Error(data.message || '请求失败（' + r.status + '）');
    e.status = r.status;
    throw e;
  }
  return data;
}

/* ---------- 小工具 ---------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const emo = (html) => html.replace(/\[([^\[\]<>&]{1,8})\]/g, '<span class="emo">[$1]</span>');
const safeUrl = (u) => (typeof u === 'string' && /^https:\/\//.test(u) ? u : '');
const pad = (n) => String(n).padStart(2, '0');
const NF = new Intl.NumberFormat('zh-CN');
const fmtInt = (n) => (n == null || Number.isNaN(n) ? '—' : NF.format(n));
const signed = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + fmtInt(Math.abs(n));
function fmtWan(n) {
  if (n == null) return '—';
  if (n >= 1e8) return (n / 1e8).toFixed(2).replace(/\.?0+$/, '') + ' 亿';
  if (n >= 1e4) return (n / 1e4).toFixed(1).replace(/\.0$/, '') + ' 万';
  return NF.format(n);
}
const fmtClock = (ts) => { const d = new Date(ts * 1000); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
const fmtDay = (ts) => {
  if (!ts) return '—';
  const d = new Date(ts * 1000);
  const y = d.getFullYear() !== new Date().getFullYear() ? d.getFullYear() + '-' : '';
  return y + (d.getMonth() + 1) + '-' + pad(d.getDate());
};
function fmtTime(ts) {
  if (!ts) return '';
  const d = new Date(ts * 1000), n = new Date(), y = new Date();
  y.setDate(n.getDate() - 1);
  if (d.toDateString() === n.toDateString()) return '今天 ' + fmtClock(ts);
  if (d.toDateString() === y.toDateString()) return '昨天 ' + fmtClock(ts);
  return fmtDay(ts) + ' ' + fmtClock(ts);
}
function ago(ts) {
  if (!ts) return '还没有';
  const s = Math.max(0, Date.now() / 1000 - ts);
  if (s < 60) return '刚刚';
  if (s < 3600) return Math.floor(s / 60) + ' 分钟前';
  if (s < 86400) return Math.floor(s / 3600) + ' 小时前';
  return Math.floor(s / 86400) + ' 天前';
}
function fmtSpan(sec) {
  if (sec < 90) return '1 分钟';
  if (sec < 3600) return Math.round(sec / 60) + ' 分钟';
  if (sec < 86400) { const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60); return h + ' 小时' + (m && h < 10 ? ' ' + m + ' 分' : ''); }
  return Math.floor(sec / 86400) + ' 天';
}
function fmtDur(ms) {
  if (!ms) return '';
  const s = Math.round(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  return h ? `${h}:${pad(m)}:${pad(ss)}` : `${m}:${pad(ss)}`;
}
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime() / 1000; };
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (_) { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (_) { /* 存不了就算了 */ } },
};
/* 内容没变就不重画，免得每 10 秒把鼠标悬停、展开状态冲掉 */
function setHTML(el, html) { if (el._h !== html) { el.innerHTML = html; el._h = html; } }
const REDUCE = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/* 数字变了就滚一下过去 */
function setNum(el, value, fmt = fmtInt) {
  const prev = el._v;
  el._v = value;
  if (value == null) { el.textContent = '—'; return; }
  if (prev == null || prev === value || REDUCE || document.hidden) { el.textContent = fmt(value); return; }
  const t0 = performance.now(), dur = 700;
  el.classList.add('tick');
  const step = (t) => {
    const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
    if (el._v !== value) return;
    el.textContent = fmt(Math.round(prev + (value - prev) * e));
    if (k < 1) requestAnimationFrame(step); else el.classList.remove('tick');
  };
  requestAnimationFrame(step);
}
const CMD = {
  'auth status': '登录状态', 'user profile': '账号资料', 'user follower-count': '粉丝数', 'video list': '作品列表',
  'comment list': '评论', 'comment reply': '发回复', 'comment reply-list': '核对回复', 'history comment': '我的回复',
  'avatar biz': 'AI 分身', 'avatar profile': 'AI 分身人设', 'avatar voice': 'AI 分身音色', 'video text': '文字稿',
  'search video': '搜索', 'search all': '搜索', 'search image-text': '搜索', 'search users': '搜索', 'auth login': '扫码登录',
};
const cmdName = (c) => CMD[c] || c;

/* 空状态 / 出错：标题说清是怎么回事，一句话说明，再给一个能点的下一步。act 形如 [文字, 动作]，动作见文件末尾的 data-empty 处理 */
function emptyBox(title, text, acts = [], big = true) {
  return `<div class="empty ${big ? 'big' : ''}"><b>${esc(title)}</b>${text ? `<p>${text}</p>` : ''}${acts.length ? `<div class="acts">${acts.map(([label, act], i) => `<button type="button" class="btn ${i ? 'ghost' : 'primary'} sm" data-empty="${esc(act)}">${esc(label)}</button>`).join('')}</div>` : ''}</div>`;
}
const skel = (n = 3) => `<div class="skel" aria-hidden="true">${'<i></i>'.repeat(n)}</div><span class="sr-only">正在加载…</span>`;

let toastTimer;
/* 提示条：成功 / 提醒 / 出错（kind = '' | 'accent' | 'bad'）。可以带一个动作（[文字, 回调]），点一下就去 */
function toast(msg, kind = '', action = null) {
  if (kind === 'bad' && /^演示模式[:：]/.test(String(msg))) kind = '';   // 演示模式里被拦下的操作不是出错，用平常的提示
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast ' + kind;
  if (action) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'toast-act'; b.textContent = action[0];
    b.onclick = () => { t.hidden = true; action[1](); };
    t.appendChild(b);
  }
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, action ? 8000 : 3600);
}
/* 删东西这类收不回来的操作：第一下只是「上膛」，按钮变成「再点一次确认」，3 秒内再点才真做 */
function armed(btn, label = '再点一次确认') {
  if (btn.dataset.armed === '1') { delete btn.dataset.armed; clearTimeout(btn._arm); return true; }
  btn.dataset.armed = '1';
  btn._label = btn.textContent;
  btn.textContent = label;
  btn._arm = setTimeout(() => { delete btn.dataset.armed; btn.textContent = btn._label; }, 3000);
  return false;
}
/* 浮层（弹窗、抽屉、快速跳转）打开时把焦点接过去、Tab 不出去，关掉以后还回原来的地方；并告诉读屏这是一个对话框、叫什么名字 */
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, audio[controls], [tabindex]:not([tabindex="-1"])';
const TRAPS = [];
function trapFocus(layer, name) {
  const card = $('.modal-card, .drawer-card, .palette-card', layer) || layer;
  const h = $('h3', card);
  layer.setAttribute('role', 'dialog');
  layer.setAttribute('aria-modal', 'true');
  if (h) { if (!h.id) h.id = layer.id + '-title'; layer.setAttribute('aria-labelledby', h.id); layer.removeAttribute('aria-label'); } else { layer.removeAttribute('aria-labelledby'); layer.setAttribute('aria-label', name); }
  card.setAttribute('tabindex', '-1');
  if (!TRAPS.some((t) => t.layer === layer)) {
    const onKey = (e) => {
      if (e.key !== 'Tab') return;
      const f = $$(FOCUSABLE, card).filter((n) => n.offsetParent !== null);
      if (!f.length) { e.preventDefault(); card.focus(); return; }
      const cur = document.activeElement, inside = card.contains(cur) && cur !== card;
      if (e.shiftKey && (!inside || cur === f[0])) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && (!inside || cur === f[f.length - 1])) { e.preventDefault(); f[0].focus(); }
    };
    layer.addEventListener('keydown', onKey);
    TRAPS.push({ layer, prev: document.activeElement, onKey });
  }
  if (!card.contains(document.activeElement)) card.focus({ preventScroll: true });
}
function releaseFocus(layer) {
  const i = TRAPS.findIndex((t) => t.layer === layer);
  if (i < 0) return;
  const t = TRAPS.splice(i, 1)[0];
  layer.removeEventListener('keydown', t.onKey);
  if (t.prev && t.prev.isConnected && t.prev.focus && t.prev !== document.body) t.prev.focus({ preventScroll: true });
}
function showModal(html, opts = {}) {
  clearTimeout($('#modal')._t);
  $('#modal').classList.remove('closing');
  $('#modal-body').innerHTML = html;
  $('.modal-card').classList.toggle('wide', !!opts.wide);
  $('#modal').hidden = false;
  $$('[data-close]', $('#modal')).forEach((b) => { b.onclick = closeModal; });
  trapFocus($('#modal'), '弹窗');
}
function fadeOut(el, done) {
  clearTimeout(el._t);
  if (el.hidden || REDUCE) { el.classList.remove('closing'); done(); return; }
  el.classList.add('closing');
  el._t = setTimeout(() => { el.classList.remove('closing'); done(); }, 140);
}
function closeModal() { if ($('#modal').hidden) return; releaseFocus($('#modal')); fadeOut($('#modal'), () => { $('#modal').hidden = true; $('#modal-body').innerHTML = ''; }); }
$('#modal').addEventListener('mousedown', (e) => { if (e.target.id === 'modal') closeModal(); });
function showDrawer(html) {
  clearTimeout($('#drawer')._t);
  $('#drawer').classList.remove('closing');
  $('#drawer-body').innerHTML = html;
  $('#drawer').hidden = false;
  $('.drawer-card').scrollTop = 0;
  trapFocus($('#drawer'), '详情');
}
function closeDrawer() { DRAWER = null; AN.drawerClosed(); releaseFocus($('#drawer')); fadeOut($('#drawer'), () => { $('#drawer').hidden = true; $('#drawer-body').innerHTML = ''; }); }
$('#drawer').addEventListener('mousedown', (e) => { if (e.target.id === 'drawer') closeDrawer(); });
$('#drawer-close').addEventListener('click', closeDrawer);
const overlayOpen = () => !$('#modal').hidden || !$('#drawer').hidden || !$('#palette').hidden;

/* ---------- 全局状态 ---------- */
let S = null;            // /api/state
let TAB = 'brief';
let ITEM = null;         // 评论页当前作品
let COMMENTS = [];
let CTOPICS = [];
let CPOLLED = null;
let CUR = null;          // 键盘选中的那条评论
let SHOWN = [];          // 评论页当前显示的评论（按顺序）
let FOCUS_CID = null;    // 从别处跳过来要定位的评论
let FOL_RANGE = 1;
let FOL_MODE = 'line';
let INS = null;          // 观众关心点
let INS_DAYS = Number(store.get('dy_ins_days', '7'));
let INS_KEY = '';
let DRAWER = null;
let PREV = null;         // 上一轮的新评论 / 新提问数，用来判断要不要提醒
let OFFLINE = false;
let STALE = false;        // 看板重启过，这个页面手里的令牌作废了
let WORKS_ALL = store.get('dy_works_all', '0') === '1';
const F = { filter: 'all', hideEmoji: true, hideBatch: false, sort: 'new', today: false, topic: '' };
/* 页面的名字全站只在这里定一次（导航、标题、快速跳转都用它）。分三组：每天 / 找选题 / 看自己 */
const TITLES = { brief: '看板', comments: '评论', radar: '赛道雷达', bench: '对标分析', pulse: '大盘风向',
  research: '选题库', mine: '我的观众', overview: '账号数据', avatar: 'AI 分身', workflow: '创作流程' };
/* 每页一句话：来这里干什么 */
const PURPOSE = { workflow: '从一个选题开始，写草稿、排期、准备手动发布', radar: '看一个赛道最近都在讲什么，哪里挤、哪里空', bench: '把一条对标视频的文字稿和评论区放在一起拆',
  pulse: '抽样看各个大类今天在讲什么，不是全站热榜', mine: '看自己的观众是谁、最想要什么、反复在问什么', avatar: '抖音 AI 分身的状态，只看不改' };
let BACK = null;         // 从别的页面带着任务过来（比如报告里点「拿去回复」）：记下来处，办完能一步回去

const workById = (id) => (S ? S.works.find((w) => w.item_id === id) : null);
const workName = (w) => (w && w.label) || (w ? '未命名 ' + fmtDay(w.published) : '');
const autoWorks = () => (S ? S.works.filter((w) => w.auto) : []);
const sumAuto = (k) => autoWorks().reduce((a, w) => a + (w[k] || 0), 0);

async function loadState() {
  try {
    S = await api('/api/state');
    OFFLINE = false;
    STALE = false;
  } catch (e) {
    OFFLINE = true;
    if (e.status === 403) staleToken();
    renderLive();
    return;
  }
  renderHeader();
  if (TAB === 'overview') renderOverview();
  const selectionChanged = S.creator && !S.demo && ITEM && !workById(ITEM);
  if (selectionChanged) {
    ITEM = S.works[0]?.item_id || null;
    CUR = null;
    FOCUS_CID = null;
  }
  renderWorksNav();
  emit('dy:state');
  const w = workById(ITEM);
  if (TAB === 'comments' && w && (selectionChanged || (w.polled && w.polled !== CPOLLED))) loadComments(false);
  notifyNew();
}

/* 看板重启后令牌会换，老页面的请求都会被拒。没在写回复就自动刷新一次；正在写就只提示，免得把字冲掉 */
function staleToken() {
  STALE = true;
  const last = Number(store.get('dy_reload_at', '0'));
  if (!composerBusy() && !overlayOpen() && Date.now() - last > 30000) {
    store.set('dy_reload_at', String(Date.now()));
    location.reload();
  }
}
function renderLive() {
  const el = $('#live'), tag = $('#live-tag'), txt = $('#live-text');
  if (OFFLINE && STALE) { el.className = 'live bad'; tag.textContent = '断开'; txt.textContent = '看板重启过，刷新页面'; return; }
  if (OFFLINE) { el.className = 'live bad'; tag.textContent = '断开'; txt.textContent = '看板服务没连上'; return; }
  if (!S) return;
  if (S.creator) {
    const mode = S.creator.mode;
    el.className = mode === 'live' ? 'live' : 'live warn';
    tag.textContent = { live: 'LIVE', demo: '演示', unavailable: '不可用' }[mode] || '不可用';
    txt.textContent = S.creator.message || (mode === 'live' ? '创作者中心 · 只读' : mode === 'demo' ? '本地虚构数据' : '未连接创作者中心');
    return;
  }
  if (S.auth_needed) { el.className = 'live warn'; tag.textContent = '暂停'; txt.textContent = '要重新扫码登录'; return; }
  const ever = !!S.poll.last_any;   // 一次都还没同步过：不亮红色的 LIVE，照实说在等
  tag.textContent = ever ? 'LIVE' : '等待';
  if (S.poll.busy) { el.className = 'live busy' + (ever ? '' : ' wait'); txt.textContent = '正在拉 ' + cmdName(S.poll.busy); return; }
  el.className = ever ? 'live' : 'live wait';
  txt.textContent = ever ? ago(S.poll.last_any) + '同步' : '还没同步过';
}

function renderHeader() {
  const me = S.me || {};
  $('#me-name').textContent = me.nickname || 'machao-CreatorTool';
  const av = safeUrl(me.avatar), img = $('#me-avatar');
  if (av) { if (img.getAttribute('src') !== av) img.src = av; img.hidden = false; $('#me-avatar-ph').hidden = true; }
  else $('#me-avatar-ph').textContent = (me.nickname || '我').slice(0, 1);
  const fol = S.followers.current ?? me.followers;
  $('#me-sub').textContent = fol != null ? '粉丝 ' + fmtWan(fol) + ' machao-CreatorTool' : 'machao-CreatorTool';
  renderLive();
  $('#demo-chip').hidden = !S.demo;
  if (S.demo) document.documentElement.dataset.demo = '1'; else delete document.documentElement.dataset.demo;
  const a = S.auth || {}, pill = $('#auth-pill');
  const creator = S.creator && !S.demo;
  $('#creator-note').hidden = !creator;
  $('#creator-diagnose').hidden = !creator;
  $$('[data-creator-unavailable]').forEach(el => { el.hidden = !creator; });
  $$('[data-creator-legacy]').forEach(el => { el.hidden = !!creator; });
  if (creator) {
    const extension = S.creator.extension;
    $('#creator-extension-note').hidden = !!extension?.connected;
    $('#creator-extension-status').hidden = false;
    $('#creator-extension-status').textContent = extension?.connected
      ? (extension.logged_in === true ? '当前浏览器扩展已连接 · 已登录' :
         extension.logged_in === false ? '当前浏览器扩展已连接 · 未登录' : '当前浏览器扩展已连接 · 登录状态未确认')
      : '未收到创作者中心扩展心跳';
    $('#auth-banner').hidden = !extension?.message && (!!extension?.account_ready || S.creator.mode === 'live');
    $('#auth-banner-text').textContent = extension?.message || S.creator.message || '请连接创作者中心并登录';
    $('#btn-login').textContent = '连接创作者中心';
    pill.textContent = a.logged_in ? '已连接' : '连接创作者中心';
    pill.className = 'pill ' + (a.logged_in ? 'good' : 'bad');
    pill.title = '';
  } else {
  $('#creator-extension-note').hidden = true;
  $('#creator-extension-status').hidden = true;
  if (S.auth_needed) {
    pill.textContent = '需要扫码登录';
    pill.className = 'pill bad';
    $('#auth-banner').hidden = false;
    const why = String(S.auth_error || '').replace(/[，。,.\s]+$/, '');
    $('#auth-banner-text').textContent = !why ? '还没登录，或者登录失效了。扫码以后数据才会更新' : /扫码|登录/.test(why) ? why : why + '，要扫码登录';
  } else {
    $('#auth-banner').hidden = true;
    pill.textContent = a.logged_in ? '已登录' : '登录状态检查中';
    pill.className = 'pill ' + (a.logged_in ? 'good' : '');
  }
  pill.title = a.expires_at && !REC() ? '访问令牌到 ' + new Date(a.expires_at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) + '，用的时候会自动续期' : '';
  }
  const sys = S.sys || {};
  $('#ro-calls').textContent = fmtInt(sys.calls_today) + ' 次';
  $('#ro-cli').textContent = sys.cli_version ? 'v' + sys.cli_version : '没找到';
  $('#ro-up').textContent = fmtSpan(S.now - sys.started);
  const ib = $('#tab-badge-ideas');
  ib.hidden = !S.ideas_n;
  ib.textContent = S.ideas_n;
  $('#lib-n').textContent = S.ideas_n;
  renderPageSub();
}

function renderPageSub() {
  $('#page-title').textContent = TITLES[TAB];
  let sub = '';
  if (TAB === 'brief' || TAB === 'overview') {
    sub = new Date().toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' });
  } else if (TAB === 'comments' && S) {
    const n = sumAuto('new'), qn = sumAuto('unanswered'), fetched = autoWorks().some((w) => w.polled);
    sub = !fetched ? '还没拉到评论' : (n ? n + ' 条新评论' : '没有新评论') + ' ' + (qn ? qn + ' 个提问还没回' : '提问都回了');
  } else if (TAB === 'research' && S) {
    sub = S.ideas_n ? '选题库里存了 ' + S.ideas_n + ' 条' : '搜别人怎么做，看中的存进选题库';
  } else if (PURPOSE[TAB]) {
    sub = PURPOSE[TAB];
  }
  $('#page-sub').textContent = sub;
}

/* ---------- 总览 ---------- */
function deltaChip(label, n, title) {
  const cls = n > 0 ? 'up' : n < 0 ? 'down' : '';
  const arrow = n > 0 ? '<i>▲</i>' : n < 0 ? '<i>▼</i>' : '';
  return `<span class="delta ${cls}" ${title ? `title="${esc(title)}"` : ''}>${arrow}${esc(label)} <b>${n === 0 ? '持平' : signed(n)}</b></span>`;
}

function renderOverview() {
  const f = S.followers, me = S.me || {};
  setNum($('#kpi-followers'), f.current ?? me.followers);
  const chips = [];
  if (f.today != null) chips.push(deltaChip('今天', f.today, '从今天 0 点（或今天第一次记录）算起'));
  if (f.delta24 != null) {
    if (f.delta24_span >= 23 * 3600) chips.push(deltaChip('24 小时', f.delta24));
    else if (f.today == null || f.delta24 !== f.today) chips.push(deltaChip('记录以来（' + fmtSpan(f.delta24_span) + '）', f.delta24));
  }
  if (!chips.length) chips.push('<span class="delta">变化数据积累中</span>');
  setHTML($('#kpi-followers-sub'), chips.join(''));

  setNum($('#kpi-likes'), me.likes, fmtWan);
  $('#kpi-likes-sub').textContent = me.works != null ? `作品 ${fmtInt(me.works)} 关注 ${fmtInt(me.following)}` : '';
  const nNew = sumAuto('new'), nQ = sumAuto('unanswered'), nNewQ = sumAuto('new_q');
  setNum($('#kpi-new'), nNew);
  $('#kpi-new').classList.toggle('hot', nNew > 0);
  $('#kpi-new-sub').textContent = `最近 ${S.recent_n} 条作品，自上次查看`;
  setNum($('#kpi-q'), nQ);
  $('#kpi-q-sub').textContent = nNewQ ? `其中 ${nNewQ} 个是新来的 已去掉疑似批量` : '已去掉疑似批量评论';

  renderFollowerChart();
  renderWorksTable();
  renderFollowups();
  renderSent();
  renderSys();
  loadInsights(false);
}

function renderFollowerChart(force) {
  const el = $('#fol-chart'), f = S.followers;
  const last = f.series.length ? f.series[f.series.length - 1] : [0, 0];
  const sig = [FOL_MODE, FOL_RANGE, f.series.length, last[0], last[1], f.daily.length, el.clientWidth].join('|');
  $('#fol-range').hidden = FOL_MODE !== 'line';
  const since = f.since ? `从 ${fmtTime(f.since)} 开始记录，看板开着时每 10 分钟记一次。` : '看板开着时每 10 分钟记一次粉丝数。';
  if (FOL_MODE === 'line') {
    $('#fol-note').textContent = since + '纵轴没有从 0 开始，是为了看清小幅变化。';
  } else {
    $('#fol-note').textContent = since + '每日新增 = 当天最后一次记录 − 前一天最后一次记录；看板没开的那几天会并到下一次开的那天。';
  }
  if (!force && el._sig === sig) return;
  el._sig = sig;
  if (FOL_MODE === 'line') {
    const now = Date.now() / 1000;
    let pts = f.series;
    if (FOL_RANGE) pts = pts.filter((p) => p[0] >= now - FOL_RANGE * 86400);
    lineChart(el, pts, { label: '粉丝数走势', empty: '还没有数据，看板开着就会每 10 分钟记一次' });
  } else if (f.daily.length < 2) {
    const d = f.daily[0];
    el.innerHTML = `<div class="empty chart-empty"><div>${d
      ? `看板从 <b>${esc(fmtTime(f.since))}</b> 开始记录，今天到现在 <b>${d.delta === 0 ? '持平' : signed(d.delta)}</b>。<br>记满两天后，这里会画出每天新增多少粉丝。`
      : '还没有数据。看板开着就会开始记录。'}</div></div>`;
  } else {
    barChart(el, f.daily.slice(-30));
  }
}

/* ---------- 图表（单条线：十字线 + 提示；每日新增：柱子 + 提示） ---------- */
function niceStep(range, n) {
  const raw = range / n, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
  return Math.max(1, (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p);
}
function lineChart(el, pts, opts = {}) {
  if (!pts.length) { el.innerHTML = `<div class="empty chart-empty">${esc(opts.empty || '还没有数据')}</div>`; return; }
  const W = Math.max(280, Math.floor(el.clientWidth || 640));
  const H = opts.height || (W < 520 ? 220 : W > 900 ? 280 : 250);
  let lo = Math.min(...pts.map((p) => p[1])), hi = Math.max(...pts.map((p) => p[1]));
  if (hi - lo < 4) { lo -= 2; hi += 2; }
  const step = niceStep(hi - lo, 4);
  const y0 = Math.floor(lo / step) * step, y1 = Math.ceil(hi / step) * step;
  const P = { l: Math.max(44, fmtInt(y1).length * 7 + 14), r: 18, t: 16, b: 30 };
  let x0 = pts[0][0], x1 = pts[pts.length - 1][0];
  if (x1 - x0 < 1200) { x0 -= 600; x1 += 600; }
  const X = (t) => P.l + ((t - x0) / (x1 - x0)) * (W - P.l - P.r);
  const Y = (v) => P.t + (1 - (v - y0) / ((y1 - y0) || 1)) * (H - P.t - P.b);
  let g = '';
  for (let v = y0; v <= y1 + step / 1000; v += step) {
    g += `<line class="grid" x1="${P.l}" x2="${W - P.r}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/>`;
    g += `<text class="axis" x="${P.l - 10}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end">${fmtInt(Math.round(v))}</text>`;
  }
  const span = x1 - x0, nx = W < 520 ? 3 : 5;
  for (let i = 0; i <= nx; i++) {
    const t = x0 + (span * i) / nx;
    const anchor = i === 0 ? 'start' : i === nx ? 'end' : 'middle';
    g += `<text class="axis" x="${X(t).toFixed(1)}" y="${H - 8}" text-anchor="${anchor}">${span > 2 * 86400 ? fmtDay(t) : fmtClock(t)}</text>`;
  }
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('');
  const last = pts[pts.length - 1];
  const summary = `${opts.label || ''}：${fmtTime(pts[0][0])} 到 ${fmtTime(last[0])}，从 ${fmtInt(pts[0][1])} 到 ${fmtInt(last[1])}。可以用左右方向键逐点查看。`;
  el.innerHTML = `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" tabindex="0" aria-label="${esc(summary)}">
      ${g}<path class="line" d="${d}"/>
      <circle class="dot" cx="${X(last[0]).toFixed(1)}" cy="${Y(last[1]).toFixed(1)}" r="4.5"/>
      <g class="hover" visibility="hidden"><line class="xhair" y1="${P.t}" y2="${H - P.b}"/><circle class="hdot" r="5"/></g>
      <rect class="hit" x="${P.l}" y="0" width="${W - P.l - P.r}" height="${H}" fill="transparent"/>
    </svg><div class="tip" hidden></div>`;
  const svg = $('svg', el), hov = $('.hover', svg), tip = $('.tip', el), hit = $('.hit', svg);
  let idx = pts.length - 1;
  const show = (i) => {
    idx = Math.max(0, Math.min(pts.length - 1, i));
    const p = pts[idx], cx = X(p[0]), cy = Y(p[1]), r = svg.getBoundingClientRect();
    hov.setAttribute('visibility', 'visible');
    $('.xhair', hov).setAttribute('x1', cx);
    $('.xhair', hov).setAttribute('x2', cx);
    $('.hdot', hov).setAttribute('cx', cx);
    $('.hdot', hov).setAttribute('cy', cy);
    tip.hidden = false;
    tip.innerHTML = `<div class="tip-v">${fmtInt(p[1])}</div><div class="tip-t">${fmtTime(p[0])}</div>`;
    tip.style.left = Math.min(Math.max((cx / W) * r.width, 64), r.width - 64) + 'px';
    tip.style.top = Math.max(46, (cy / H) * r.height - 12) + 'px';
  };
  const hide = () => { hov.setAttribute('visibility', 'hidden'); tip.hidden = true; };
  hit.addEventListener('mousemove', (e) => {
    const r = svg.getBoundingClientRect();
    const t = x0 + ((((e.clientX - r.left) / r.width) * W - P.l) / (W - P.l - P.r)) * (x1 - x0);
    let best = 0;
    for (let i = 1; i < pts.length; i++) if (Math.abs(pts[i][0] - t) < Math.abs(pts[best][0] - t)) best = i;
    show(best);
  });
  hit.addEventListener('mouseleave', hide);
  svg.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') { show(idx - 1); e.preventDefault(); e.stopPropagation(); }
    if (e.key === 'ArrowRight') { show(idx + 1); e.preventDefault(); e.stopPropagation(); }
  });
  svg.addEventListener('focus', () => show(idx));
  svg.addEventListener('blur', hide);
}

function barChart(el, days) {
  const W = Math.max(280, Math.floor(el.clientWidth || 640)), H = W < 520 ? 220 : 250;
  const vals = days.map((d) => d.delta);
  let hi = Math.max(0, ...vals), lo = Math.min(0, ...vals);
  if (hi - lo < 4) hi = lo + 4;
  const step = niceStep(hi - lo, 4);
  const y0 = Math.floor(lo / step) * step, y1 = Math.ceil(hi / step) * step;
  const P = { l: Math.max(44, Math.max(signed(y1).length, signed(y0).length) * 7 + 14), r: 16, t: 24, b: 30 };
  const band = (W - P.l - P.r) / days.length, bw = Math.max(3, Math.min(24, band * 0.62));
  const Y = (v) => P.t + (1 - (v - y0) / ((y1 - y0) || 1)) * (H - P.t - P.b);
  let g = '';
  for (let v = y0; v <= y1 + step / 1000; v += step) {
    g += `<line class="${v === 0 ? 'base' : 'grid'}" x1="${P.l}" x2="${W - P.r}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/>`;
    g += `<text class="axis" x="${P.l - 10}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end">${v === 0 ? '0' : signed(Math.round(v))}</text>`;
  }
  const today = new Date().toLocaleDateString('sv-SE');
  const maxI = vals.indexOf(Math.max(...vals)), every = Math.max(1, Math.ceil(days.length / (W < 520 ? 4 : 8)));
  const md = (s) => Number(s.slice(5, 7)) + '-' + s.slice(8, 10);
  let bars = '';
  days.forEach((d, i) => {
    const cx = P.l + band * (i + 0.5), x = cx - bw / 2, yz = Y(0), yv = Y(d.delta), h = Math.abs(yv - yz), r = Math.min(4, h, bw / 2);
    const up = d.delta >= 0;
    const path = h < 0.5 ? '' : up
      ? `M${x},${yz}V${yv + r}Q${x},${yv} ${x + r},${yv}H${x + bw - r}Q${x + bw},${yv} ${x + bw},${yv + r}V${yz}Z`
      : `M${x},${yz}V${yv - r}Q${x},${yv} ${x + r},${yv}H${x + bw - r}Q${x + bw},${yv} ${x + bw},${yv - r}V${yz}Z`;
    const soft = d.from_start || d.day === today;
    bars += `<rect class="band" data-i="${i}" x="${(cx - band / 2).toFixed(1)}" y="0" width="${band.toFixed(1)}" height="${H}" fill="transparent"/>`;
    bars += `<path class="bar ${up ? '' : 'neg'} ${soft ? 'soft' : ''}" d="${path}"/>`;
    if (i === days.length - 1 || i === maxI) {
      bars += `<text class="val" x="${cx.toFixed(1)}" y="${(up ? yv - 6 : yv + 14).toFixed(1)}" text-anchor="middle">${d.delta === 0 ? '0' : signed(d.delta)}</text>`;
    }
    if (i % every === 0 || i === days.length - 1) {
      g += `<text class="axis" x="${cx.toFixed(1)}" y="${H - 8}" text-anchor="middle">${md(d.day)}</text>`;
    }
  });
  const rows = days.map((d) => `<tr><td>${esc(d.day)}</td><td>${signed(d.delta)}</td><td>${fmtInt(d.end)}</td></tr>`).join('');
  el.innerHTML = `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="每天新增粉丝，共 ${days.length} 天，明细见后面的表格">${g}${bars}</svg>
    <div class="tip" hidden></div>
    <table class="sr-only"><caption>每天新增粉丝</caption><thead><tr><th>日期</th><th>新增</th><th>当天结束时粉丝数</th></tr></thead><tbody>${rows}</tbody></table>`;
  const svg = $('svg', el), tip = $('.tip', el);
  svg.addEventListener('mousemove', (e) => {
    const b = e.target.closest('.band');
    if (!b) return;
    const i = Number(b.dataset.i), d = days[i], r = svg.getBoundingClientRect();
    const cx = P.l + band * (i + 0.5);
    const extra = d.from_start ? '从 ' + fmtClock(d.start_ts) + ' 开始记的，不是整天'
      : d.gap_days ? '含中间没开看板的 ' + d.gap_days + ' 天' : d.day === today ? '今天还没过完' : '';
    tip.hidden = false;
    tip.innerHTML = `<div class="tip-v">${d.delta === 0 ? '持平' : signed(d.delta)}</div><div class="tip-t">${md(d.day)} 当天结束 ${fmtInt(d.end)}</div>${extra ? `<div class="tip-t">${esc(extra)}</div>` : ''}`;
    tip.style.left = Math.min(Math.max((cx / W) * r.width, 90), r.width - 90) + 'px';
    tip.style.top = Math.max(60, (Math.min(Y(d.delta), Y(0)) / H) * r.height - 10) + 'px';
  });
  svg.addEventListener('mouseleave', () => { tip.hidden = true; });
}
function spark(pts) {
  if (!pts || pts.length < 2) return '<span class="dim">—</span>';
  const W = 100, H = 28, xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const X = (t) => 2 + ((t - x0) / ((x1 - x0) || 1)) * (W - 4);
  const Y = (v) => (y1 === y0 ? H / 2 : H - 3 - ((v - y0) / (y1 - y0)) * (H - 6));
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true"><path d="${pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('')}"/></svg>`;
}
let resizeTimer;
window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (S && TAB === 'overview') renderFollowerChart(); }, 150); });
$('#fol-range').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  FOL_RANGE = Number(b.dataset.r);
  $$('#fol-range button').forEach((x) => x.classList.toggle('on', x === b));
  if (S) renderFollowerChart();
});
$('#fol-mode').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  FOL_MODE = b.dataset.m;
  $$('#fol-mode button').forEach((x) => x.classList.toggle('on', x === b));
  if (S) renderFollowerChart();
});
$$('.stat-link').forEach((k) => k.addEventListener('click', () => {
  if (TAB !== 'comments') BACK = { tab: TAB, y: window.scrollY };
  resetFilters();
  F.filter = k.dataset.goto === 'new' ? 'new' : 'unreplied';
  const best = autoWorks().slice().sort((a, b) => (F.filter === 'new' ? b.new - a.new : b.unanswered - a.unanswered))[0];
  if (best) ITEM = best.item_id;
  switchTab('comments');
}));

/* ---------- 观众关心点 ---------- */
const OTHER = '__other__';
async function loadInsights(force) {
  if (!S) return;
  const key = INS_DAYS + '|' + S.insight_rev;
  if (!force && key === INS_KEY) return;
  INS_KEY = key;
  try {
    INS = await api('/api/insights?days=' + INS_DAYS);
    renderInsights();
  } catch (e) {
    INS_KEY = '';
    setHTML($('#ins-list'), emptyBox('没统计出来', esc(e.message), [['再试一次', 'retry-insights']], false));
  }
}
function rangeText(days) { return days ? '最近 ' + days + ' 天' : '全部时间'; }
function renderInsights() {
  const r = INS;
  $$('#ins-range button').forEach((b) => b.classList.toggle('on', Number(b.dataset.d) === INS_DAYS));
  if (!r.total) {
    $('#ins-sum').textContent = rangeText(r.days) + '还没有可以统计的评论';
    setHTML($('#ins-list'), r.days ? emptyBox('这几天没有新评论', '把时间范围放宽看看。', [['看全部时间', 'ins-all']], false)
      : emptyBox('还没有评论数据', '看板开着就会自己去拉，第一遍大约一两分钟。', [['立即刷新', 'refresh-all']], false));
    $('#ins-note').textContent = '';
    return;
  }
  $('#ins-sum').textContent = `${rangeText(r.days)} ${r.works_n} 条作品 ${fmtInt(r.total)} 条有内容的评论 ${fmtInt(r.people)} 个人`;
  const max = Math.max(1, ...r.topics.map((t) => t.n), 0);
  const rows = r.topics.map((t, i) => {
    const top = t.top[0];
    const quote = top
      ? `<span class="q">「${emo(esc(tx(top.text).replace(/\s+/g, ' ').slice(0, 60)))}」</span>${top.digg ? `<span class="num">♥ ${fmtInt(top.digg)}</span>` : ''}`
      : '<span class="q">这段时间没人提</span>';
    return `<button type="button" class="ins-row ${t.n ? '' : 'zero'}" data-topic="${esc(t.name)}" ${t.n ? '' : 'disabled'}>
      <span class="ins-rank">${pad(i + 1)}</span>
      <span class="ins-name">${esc(t.name)}</span>
      <span class="ins-bar"><i style="--w:${(t.n / max).toFixed(3)}"></i></span>
      <span class="ins-n">${fmtInt(t.n)}<small>条</small></span>
      <span class="ins-quote">${quote}${t.open ? `<span class="tag q">${t.open} 个提问没回</span>` : ''}</span>
    </button>`;
  }).join('');
  const other = r.untagged ? `<button type="button" class="ins-row other" data-topic="${OTHER}">
      <span class="ins-rank">··</span>
      <span class="ins-name">其他（没归进主题）</span>
      <span class="ins-bar"><i style="--w:${Math.min(1, r.untagged / max).toFixed(3)}"></i></span>
      <span class="ins-n">${fmtInt(r.untagged)}<small>条</small></span>
      <span class="ins-quote"><span class="q">夸奖、闲聊和词典没覆盖到的，点开按点赞看，顺便找找该加什么关键词</span></span>
    </button>` : '';
  setHTML($('#ins-list'), rows + other);
  const sk = r.skipped;
  $('#ins-note').textContent = `点任意一行，看这类评论都在说什么。按关键词在本机归类（不调接口），只是粗分，一条评论可能同时算进两类。已去掉 ${fmtInt(sk.batchy)} 条疑似批量、${fmtInt(sk.emoji)} 条纯表情${r.custom ? '。用的是你改过的关键词' : ''}。`;
}
$('#ins-range').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  INS_DAYS = Number(b.dataset.d);
  store.set('dy_ins_days', String(INS_DAYS));
  loadInsights(true);
});
$('#ins-list').addEventListener('click', (e) => {
  const b = e.target.closest('.ins-row');
  if (b && !b.disabled) openTopic(b.dataset.topic);
});
$('#ins-edit').addEventListener('click', editTopics);

function hilite(text, words) {
  const ws = (words || []).filter(Boolean).sort((a, b) => b.length - a.length);
  if (!ws.length) return emo(esc(text));
  const rx = new RegExp('(' + ws.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'gi');
  return text.split(rx).map((part, i) => (i % 2 ? `<mark>${esc(part)}</mark>` : emo(esc(part)))).join('');
}
async function openTopic(name) {
  const isOther = name === OTHER, title = isOther ? '其他（没归进主题）' : name;
  showDrawer(`<h3>${esc(title)}</h3><p class="note">正在整理…</p>`);
  let r;
  try { r = await api(`/api/insights?days=${INS_DAYS}&topic=${encodeURIComponent(name)}`); } catch (e) {
    showDrawer(`<h3>${esc(title)}</h3><p class="note">${esc(e.message)}</p>`);
    return;
  }
  const t = isOther ? null : r.topics.find((x) => x.name === name);
  const list = isOther ? (r.other_comments || []) : ((t && t.comments) || []);
  DRAWER = { name, title, list, words: t ? t.words : [], work: '', t, r };
  renderTopicDrawer();
}
function renderTopicDrawer() {
  const d = DRAWER;
  if (!d) return;
  const { t, r, list } = d;
  const works = {};
  list.forEach((c) => { works[c.item_id] = works[c.item_id] || { n: 0, label: c.label }; works[c.item_id].n++; });
  const shown = d.work ? list.filter((c) => c.item_id === d.work) : list;
  const stats = t
    ? [[fmtInt(t.n), '条评论'], [fmtInt(t.people), '个人在说'], [fmtInt(t.likes), '个赞'], [fmtInt(t.open), '个提问没回']]
    : [[fmtInt(r.untagged), '条评论'], [fmtInt(r.untagged_likes), '个赞']];
  const chips = Object.entries(works).sort((a, b) => b[1].n - a[1].n).map(([id, w]) =>
    `<button type="button" class="chip ${d.work === id ? 'on' : ''}" data-work="${esc(id)}">${esc(w.label || '未命名作品')}<span class="cnt">${w.n}</span></button>`).join('');
  const rows = shown.map((c) => {
    const av = recAv(c.avatar);
    const tags = [c.is_q ? '<span class="tag q">提问</span>' : '', c.fan ? '<span class="tag fan">铁粉</span>' : ''].join('');
    return `<div class="dc" data-cid="${esc(c.cid)}" data-item="${esc(c.item_id)}">
      ${av ? `<img class="av" src="${esc(av)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<div class="av"></div>'}
      <div>
        <div class="cmt-meta"><span class="nick">${esc(nk(c.nick))}</span><span class="dim">${fmtTime(c.ctime)}</span>${c.digg ? `<span class="dim num">♥ ${fmtInt(c.digg)}</span>` : ''}${tags}</div>
        <div class="cmt-text">${hilite(tx(c.text), d.words)}</div>
        ${c.my_reply ? `<div class="myreply"><span class="tag ok">✓ 你回过</span>${emo(esc(tx(c.my_reply)))}</div>` : ''}
        <div class="cmt-actions"><span class="dim">${esc(c.label || '未命名作品')}</span><button type="button" class="link" data-act="go">${c.my_reply ? '去看这条' : '去回复'}</button><button type="button" class="link" data-act="follow">${c.followup ? '★ 已跟进' : '☆ 跟进'}</button></div>
      </div>
    </div>`;
  }).join('');
  $('#drawer-body').innerHTML = `<h3>${esc(d.title)}</h3>
    <div class="dim">${rangeText(r.days)} 按点赞从高到低${list.length >= 300 ? ' 只列前 300 条' : ''}</div>
    <div class="d-stats">${stats.map(([v, k]) => `<div class="d-stat"><div class="v">${v}</div><div class="k">${k}</div></div>`).join('')}</div>
    ${d.words.length ? `<div class="d-sec">命中这些词就算进来</div><div class="chips">${d.words.slice(0, 40).map((w) => `<span class="chip">${esc(w)}</span>`).join('')}<button type="button" class="chip add" data-act="edit">调整关键词</button></div>` : ''}
    ${chips ? `<div class="d-sec">来自哪些作品（点一下只看那条）</div><div class="chips">${chips}</div>` : ''}
    <div style="margin-top:10px">${rows || '<div class="empty">没有评论</div>'}</div>`;
}
$('#drawer-body').addEventListener('click', async (e) => {
  const d = DRAWER;
  if (!d) return;
  const chip = e.target.closest('[data-work]');
  if (chip) { d.work = d.work === chip.dataset.work ? '' : chip.dataset.work; renderTopicDrawer(); return; }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  if (b.dataset.act === 'edit') { closeDrawer(); editTopics(); return; }
  const row = e.target.closest('.dc');
  const c = row && d.list.find((x) => x.cid === row.dataset.cid);
  if (!c) return;
  if (b.dataset.act === 'go') { closeDrawer(); gotoComment(c.item_id, c.cid, !c.my_reply); }
  if (b.dataset.act === 'follow') {
    try {
      await api('/api/followup', c.followup ? { cid: c.cid, remove: true } : { cid: c.cid, item: c.item_id });
      c.followup = !c.followup;
      b.textContent = c.followup ? '★ 已跟进' : '☆ 跟进';
      loadState();
    } catch (err) { toast(err.message, 'bad'); }
  }
});

async function editTopics() {
  let r;
  try { r = await api('/api/topics'); } catch (e) { toast(e.message, 'bad'); return; }
  const row = (t) => `<div class="te-row">
      <input class="field te-name" maxlength="16" placeholder="主题名" value="${esc(t.name)}">
      <textarea class="field te-words" placeholder="关键词，用空格或逗号隔开">${esc(t.words.join(' '))}</textarea>
      <button type="button" class="link danger" data-act="del">删掉</button>
    </div>`;
  showModal(`<h3>调整「观众关心点」的关键词</h3>
    <p class="note">评论里出现某个主题的任何一个关键词，就算进这个主题。英文不分大小写。改完马上重新统计，不用调接口。</p>
    <div id="te-list" style="margin-top:12px">${r.topics.map(row).join('')}</div>
    <div class="modal-actions">
      <button type="button" class="btn ghost left" id="te-add">＋ 加一个主题</button>
      ${r.custom ? '<button type="button" class="btn ghost" id="te-reset">恢复默认</button>' : ''}
      <button type="button" class="btn ghost" data-close>取消</button>
      <button type="button" class="btn primary" id="te-save">保存</button>
    </div>`, { wide: true });
  const list = $('#te-list');
  list.addEventListener('click', (e) => { if (e.target.closest('[data-act="del"]')) e.target.closest('.te-row').remove(); });
  $('#te-add').onclick = () => {
    if ($$('.te-row', list).length >= 12) { toast('最多 12 个主题'); return; }
    list.insertAdjacentHTML('beforeend', row({ name: '', words: [] }));
    $$('.te-name', list).pop().focus();
  };
  const done = async (body) => {
    try {
      await api('/api/topics', body);
      closeModal();
      toast('已保存，重新统计好了', 'accent');
      await loadState();
      loadInsights(true);
      if (TAB === 'comments') loadComments(false);
    } catch (e) { toast(e.message, 'bad'); }
  };
  $('#te-save').onclick = () => done({ topics: $$('.te-row', list).map((el) => ({ name: $('.te-name', el).value, words: $('.te-words', el).value })) });
  const reset = $('#te-reset');
  if (reset) reset.onclick = () => done({ reset: true });
}

/* ---------- 作品表 / 待跟进 / 已发回复 / 系统状态 ---------- */
function renderWorksTable() {
  const el = $('#works-table');
  if (!S.works.length) { setHTML(el, S.creator && !S.demo
    ? emptyBox('没有已同步的作品', esc(S.creator.message || '创作者中心还未返回作品。'), [['连接创作者中心', 'login']], false)
    : S.auth_needed ? emptyBox('要先登录才有作品', '登录信息由抖音 CLI 存在你电脑上。', [['扫码登录', 'login']], false) : skel(4)); return; }
  const head = `<div class="wrow whead"><div>作品</div><div class="wnum">评论</div><div class="wnum">近 24 小时</div><div class="wnum">新评论</div><div class="wnum">待回复提问</div><div class="wspark" style="justify-content:flex-end">评论数变化</div><div></div></div>`;
  /* 默认只列自动刷新的那几条和手动拉过评论的；更早的收起来，免得一长串空行 */
  const main = S.works.filter((w) => w.auto || w.polled), rest = S.works.length - main.length;
  const list = WORKS_ALL ? S.works : main;
  const more = rest ? `<div class="wmore"><span>${WORKS_ALL ? '上面带「评论不自动刷新」的是更早的作品，要看就点「拉取评论」。' : '还有 ' + rest + ' 条更早的作品没列出来（评论不自动刷新）。'}</span><button type="button" class="link" data-act="more">${WORKS_ALL ? '收起' : '展开看看'}</button></div>` : '';
  setHTML(el, head + list.map((w) => {
    const st = w.status && (w.status.state === 'queued' || w.status.state === 'running');
    const g = w.grow;
    const short = g && g.span < 23 * 3600;   // 还没记满一天：老实写清楚是多长时间里的变化
    const grow = !g ? '<div class="big muted">—</div>'
      : `<div class="big ${g.d ? '' : 'muted'}" title="${short ? '看板开始记这条以来（' + fmtSpan(g.span) + '）的变化，还没满 24 小时' : '最近 24 小时'}">${g.d === 0 ? '0' : signed(g.d)}</div>${short ? `<div class="sub">${fmtSpan(g.span)}内</div>` : ''}`;
    return `<div class="wrow" data-item="${w.item_id}">
      <div class="wtitle">
        <button type="button" class="label-edit ${w.label ? '' : 'unnamed'}" data-act="label" title="点一下改名">${esc(workName(w))}</button>
        <div class="dim">发布约 ${fmtDay(w.published)}${w.auto ? (w.today ? ' 今天 ' + w.today + ' 条评论' : '') : ' 评论不自动刷新'}${w.plays != null ? ' 播放 ' + fmtInt(w.plays) : ''}${w.likes != null ? ' 点赞 ' + fmtInt(w.likes) : ''}</div>
      </div>
      <div class="wnum"><div class="big ${(w.creator_comments ?? w.total) == null ? 'muted' : ''}">${(w.creator_comments ?? w.total) == null ? '—' : fmtInt(w.creator_comments ?? w.total)}</div><div class="lbl">评论</div></div>
      <div class="wnum">${grow}<div class="lbl">近 24 小时</div></div>
      <div class="wnum"><div class="big ${w.new ? 'hot' : 'muted'}">${w.polled ? fmtInt(w.new) : '—'}</div><div class="lbl">新评论</div></div>
      <div class="wnum"><div class="big ${w.unanswered ? '' : 'muted'}">${w.polled ? fmtInt(w.unanswered) : '—'}</div><div class="lbl">待回复提问</div></div>
      <div class="wspark" title="评论数变化">${spark(w.totals)}</div>
      <div class="wact"><button type="button" class="btn ghost sm" data-act="open" ${st ? 'disabled' : ''}>${st ? '拉取中…' : (w.polled ? '去看评论' : '拉取评论')}</button></div>
    </div>`;
  }).join('') + more);
}
$('#works-table').addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-act]');
  if (btn && btn.dataset.act === 'more') {
    WORKS_ALL = !WORKS_ALL;
    store.set('dy_works_all', WORKS_ALL ? '1' : '0');
    renderWorksTable();
    return;
  }
  const row = e.target.closest('.wrow');
  if (!btn || !row) return;
  const id = row.dataset.item;
  if (btn.dataset.act === 'label') editLabel(id);
  if (btn.dataset.act === 'open') {
    const w = workById(id);
    if (!w.polled) {
      await api('/api/refresh', { what: 'item', item: id });
      toast('已开始拉这条的评论，大约半分钟');
      loadState();
      return;
    }
    resetFilters();
    ITEM = id;
    switchTab('comments');
  }
});

function editLabel(id) {
  const w = workById(id);
  showModal(`<h3>给这条作品起个名字</h3>
    <p class="note">抖音 CLI 拿不到自己作品的标题，起一个你认得出的就行。</p>
    <input class="field" id="label-input" maxlength="40" value="${esc((w && w.label) || '')}" placeholder="比如：数字人教程">
    <div class="modal-actions"><button type="button" class="btn ghost" data-close>取消</button><button type="button" class="btn primary" id="label-save">保存</button></div>`);
  const inp = $('#label-input');
  inp.focus();
  inp.select();
  const save = async () => { await api('/api/label', { item: id, label: inp.value }); closeModal(); loadState(); };
  $('#label-save').onclick = save;
  inp.onkeydown = (e) => { if (e.key === 'Enter') save(); };
}

function renderFollowups() {
  const el = $('#followups');
  if (!S.followups.length) { setHTML(el, '<div class="empty">没有待跟进的评论。<br>想晚点再回的，在评论里点「☆ 跟进」。</div>'); return; }
  setHTML(el, S.followups.map((f) => `<div class="li" data-cid="${f.cid}" data-item="${esc(f.item_id)}">
      <div class="li-main">
        <div class="li-text">${emo(esc(tx(f.text) || '（评论已不在本地记录里）'))}</div>
        <div class="li-meta">${esc(nk(f.nick))}，${esc(f.label || '')}，加于 ${fmtTime(f.ts)}</div>
      </div>
      <div class="li-actions"><button type="button" class="link" data-act="go">去回复</button><button type="button" class="link quiet" data-act="done">完成</button></div>
    </div>`).join(''));
}
$('#followups').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]');
  const li = e.target.closest('.li');
  if (!b || !li) return;
  if (b.dataset.act === 'done') { await api('/api/followup', { cid: li.dataset.cid, done: true }); loadState(); }
  if (b.dataset.act === 'go') gotoComment(li.dataset.item, li.dataset.cid, true);
});

const SENT_TAG = {
  verified: '<span class="tag ok">✓ 已挂上</span>',
  submitted: '<span class="tag">已提交 核对中</span>',
  unknown: '<span class="tag warn">! 结果未确认</span>',
  failed: '<span class="tag bad">× 没发出去</span>',
};
function renderSent() {
  const el = $('#sent-list');
  if (!S.sent.length) { setHTML(el, '<div class="empty">看板里还没发过回复</div>'); return; }
  setHTML(el, S.sent.map((s) => `<div class="li"><div class="li-main">
      <div class="li-text">${emo(esc(tx(s.text)))}</div>
      <div class="li-meta">回 ${esc(nk(s.nick))}「${emo(esc(tx((s.parent || '').slice(0, 30))))}」，${esc(s.label || '')}，${fmtTime(s.ts)}</div>
      ${s.status === 'failed' || s.status === 'unknown' ? `<div class="li-meta">${esc(s.detail || '')}</div>` : ''}
    </div>${SENT_TAG[s.status] || ''}</div>`).join(''));
}

function renderSys() {
  const sys = S.sys || {}, t = S.poll.tasks;
  const top = (sys.calls || []).slice(0, 2).map((c) => `${cmdName(c.cmd)} ${fmtInt(c.n)} 次`).join('、');
  $('#sys-note').textContent = top ? '今天调得最多：' + top : '';
  setHTML($('#sys-tiles'), `
    <div class="sys-tile"><div class="k">今天调接口</div><div class="v">${fmtInt(sys.calls_today)} 次</div><div class="s">${sys.fails_today ? '其中 ' + fmtInt(sys.fails_today) + ' 次没成功' : '都成功了'}</div></div>
    <div class="sys-tile"><div class="k">抖音 CLI</div><div class="v">${sys.cli_version ? 'v' + esc(sys.cli_version) : '没找到'}</div><div class="s">实验版，会自己升级</div></div>
    <div class="sys-tile"><div class="k">看板已运行</div><div class="v">${fmtSpan(S.now - sys.started)}</div><div class="s">${fmtTime(sys.started)} 启动</div></div>`);
  setHTML($('#poll-list'), Object.keys(t).map((k) => {
    const p = t[k];
    const every = p.every >= 3600 ? (p.every / 3600) + ' 小时' : Math.round(p.every / 60) + ' 分钟';
    const cls = p.ok === false ? 'bad' : p.last ? 'ok' : '';
    const meta = p.ok === false ? '出错 ' + esc(p.err) : `每 ${every} ${p.last ? ago(p.last) : '还没跑'}`;
    return `<div class="poll ${cls}" title="${p.ok === false ? esc(p.err) : ''}"><i class="pd"></i><span class="pn">${esc(p.name)}</span><span class="pm">${meta}</span></div>`;
  }).join(''));
  const errs = sys.errors || [];
  $('#sys-errs').hidden = !errs.length;
  $('#sys-errs-n').textContent = errs.length ? '· 最近一次 ' + ago(errs[0].ts) : '';
  setHTML($('#sys-errs-list'), errs.map((e) => `<div class="li"><div class="li-main">
      <div class="li-text">${esc(e.msg)}</div>
      <div class="li-meta">${esc(cmdName(e.src))} ${fmtTime(e.ts)}${e.n > 1 ? ' 连着 ' + e.n + ' 次' : ''}</div></div></div>`).join(''));
}
$('#rail-readout').addEventListener('click', () => {
  switchTab('overview');
  setTimeout(() => $('#sys-panel').scrollIntoView({ behavior: REDUCE ? 'auto' : 'smooth', block: 'center' }), 60);
});

/* ---------- 评论 ---------- */
function resetFilters() {
  Object.assign(F, { filter: 'all', today: false, topic: '' });
  $('#c-today').checked = false;
}
function gotoComment(item, cid, reply) {
  if (S?.creator && !S.demo && !workById(item)) {
    toast('创作者中心当前未列出这条作品');
    return;
  }
  if (TAB !== 'comments') BACK = { tab: TAB, y: window.scrollY };
  resetFilters();
  ITEM = item;
  FOCUS_CID = cid ? { cid, reply: !!reply } : null;
  switchTab('comments');
}
/* 评论页顶上的一行「现在在看什么」：有筛选就说清楚并能一键清掉；从别处带任务过来的，给一个回去的按钮 */
function renderCtx(n) {
  const el = $('#c-ctx');
  if (!el) return;
  const parts = [];
  if (F.filter !== 'all') parts.push('只看' + FILTER_NAMES[F.filter]);
  if (F.topic) parts.push('主题「' + F.topic + '」');
  if (F.today) parts.push('今天的');
  const back = BACK && BACK.tab !== 'comments' ? `<button type="button" class="btn ghost sm" data-ctx="back">回${esc(TITLES[BACK.tab])}</button>` : '';
  /* 看板上的「N 个提问等你回」是最近几条作品加起来的数；这里一次只看一条作品，所以把别的作品还剩多少也说出来，并能直接切过去 */
  let more = '', next = '';
  if (F.filter === 'unreplied' && !F.topic && !F.today) {
    const rest = autoWorks().filter((w) => w.item_id !== ITEM && w.unanswered > 0).sort((x, y) => y.unanswered - x.unanswered);
    if (rest.length) {
      more = `；另外 ${rest.length} 条作品还有 ${fmtInt(rest.reduce((s, w) => s + w.unanswered, 0))} 个`;
      next = `<button type="button" class="btn ghost sm" data-ctx="next" data-item="${esc(rest[0].item_id)}">下一条：${esc(workName(rest[0]))}（${fmtInt(rest[0].unanswered)} 个）</button>`;
    }
  }
  if (!parts.length && !back) { el.hidden = true; el.innerHTML = ''; return; }
  el.hidden = false;
  const say = !parts.length ? '办完可以直接回去' : more || next ? `这条作品有 ${fmtInt(n)} 个提问没回${more}` : '现在' + esc(parts.join('、')) + '，共 ' + fmtInt(n) + ' 条';
  el.innerHTML = `<span>${say}</span><span class="spacer"></span>${next}${parts.length ? '<button type="button" class="link" data-ctx="clear">看全部评论</button>' : ''}${back}`;
}
function renderWorksNav() {
  if (!S) return;
  if (!S.works.length) {   // 一条作品都还没有：评论区不能空着，说清楚为什么、下一步点哪
    setHTML($('#c-list'), S.creator && !S.demo ? emptyBox('暂无已同步作品', '评论读取为实验功能；也可直接在创作者中心查看。', [['连接创作者中心', 'login']])
      : S.auth_needed ? emptyBox('登录以后才有评论', '登录信息由抖音 CLI 存在你电脑上。', [['扫码登录', 'login']])
      : emptyBox('还没拉到作品', '看板开着就会自己去拉，第一遍大约一两分钟。等不及可以点一下。', [['立即刷新', 'refresh-all']]));
    $('#keys-hint').hidden = true;
    $('#c-head').textContent = '';
  }
  setHTML($('#works-nav'), '<div class="nav-title">作品</div>' + S.works.map((w) => `
    <button type="button" class="wnav ${w.item_id === ITEM ? 'on' : ''} ${w.polled ? '' : 'off'}" data-item="${w.item_id}">
      <span class="wnav-label">${esc(workName(w))}</span>
      <span class="wnav-meta">${fmtDay(w.published)} ${w.total == null ? (w.polled ? '—' : '未拉取') : fmtInt(w.total) + ' 评论'}${w.unanswered ? ' ' + w.unanswered + ' 问' : ''}</span>
      ${w.new ? `<span class="badge">${w.new}</span>` : ''}
    </button>`).join(''));
  const total = sumAuto('new');
  const b = $('#tab-badge-comments');
  b.hidden = !total;
  b.textContent = total;
}
$('#works-nav').addEventListener('click', async (e) => {
  const b = e.target.closest('.wnav');
  if (!b) return;
  ITEM = b.dataset.item;
  CUR = null;
  renderWorksNav();
  const w = workById(ITEM);
  if (w && !w.polled) {
    await api('/api/refresh', { what: 'item', item: ITEM });
    toast('这条还没拉过评论，已开始拉，大约半分钟');
  }
  loadComments();
});

function composerBusy() {
  return $$('.composer textarea').some((t) => t.value.trim() || document.activeElement === t);
}

async function loadComments(scrollTop = true) {
  if (!ITEM) return;
  if (!scrollTop && composerBusy()) { $('#c-pending').hidden = false; return; }
  $('#c-pending').hidden = true;
  const item = ITEM;
  try {
    const r = await api('/api/comments?item=' + encodeURIComponent(item));
    if (item !== ITEM) return;
    COMMENTS = r.comments;
    CTOPICS = r.topics || [];
    CPOLLED = r.polled;
    if (F.topic && !CTOPICS.includes(F.topic)) F.topic = '';
    renderCommentHead(r);
    renderComments();
    if (FOCUS_CID) focusComment();
    else if (scrollTop) window.scrollTo({ top: 0 });
  } catch (e) {
    $('#c-list').innerHTML = emptyBox('评论没拿到', esc(e.message), [['再试一次', 'reload-comments']]);
  }
}
$('#c-apply').addEventListener('click', () => { $('#c-pending').hidden = true; CPOLLED = null; loadComments(false); });

function renderCommentHead(r) {
  const w = workById(ITEM);
  const st = r.status && (r.status.state === 'queued' || r.status.state === 'running') ? ' 正在拉取…' : '';
  $('#c-head').innerHTML = `<h2>${esc(workName(w) || '作品')}</h2>
    <span class="dim">评论 ${(w?.creator_comments ?? r.total) == null ? '—' : fmtInt(w?.creator_comments ?? r.total)} 本地已存一级评论 ${fmtInt(COMMENTS.length)} ${r.polled ? '拉取于 ' + fmtTime(r.polled) : '还没拉取'}${st}</span>
    ${S?.creator && !S.demo ? '<span class="dim">评论读取（实验） · ' + esc(r.status?.err || S.poll.tasks.comments.err || '只读；请在创作者中心手动回复') + '</span>' : ''}
    <a class="dim" href="https://www.iesdouyin.com/share/video/${esc(ITEM)}/" target="_blank" rel="noopener noreferrer">在抖音打开</a>`;
}

function passes(c, f) {
  if (f === 'q') return c.is_q;
  if (f === 'unreplied') return c.is_q && !c.my_reply && !c.batchy;
  if (f === 'new') return c.is_new && !c.is_me;
  if (f === 'follow') return c.followup;
  if (f === 'fan') return !!c.fan;
  return true;
}
function baseComments() {
  const t0 = F.today ? startOfToday() : 0;
  return COMMENTS.filter((c) => (!F.hideEmoji || !c.emoji_only || c.my_reply) && (!F.hideBatch || !c.batchy) && c.ctime >= t0);
}
const FILTER_NAMES = { all: '全部', q: '提问', unreplied: '未回复', new: '新的', follow: '待跟进', fan: '铁粉' };
function renderComments() {
  const base = baseComments();
  const extra = (F.topic ? 1 : 0) + (F.today ? 1 : 0) + ($('#c-hide-batch').checked ? 1 : 0);
  $('#c-more').textContent = '更多' + (extra ? ' · 已筛 ' + extra + ' 项' : '');
  $('#keys-hint').hidden = store.get('dy_keys_hint', '1') === '0' || !base.length;
  const inTopic = F.topic ? base.filter((c) => c.topics.includes(F.topic)) : base;
  $$('#c-filter button').forEach((b) => {
    const k = b.dataset.f;
    b.classList.toggle('on', k === F.filter);
    b.innerHTML = FILTER_NAMES[k] + `<span class="cnt">${inTopic.filter((c) => passes(c, k)).length}</span>`;
  });
  const inFilter = base.filter((c) => passes(c, F.filter));
  const chips = CTOPICS.map((t) => [t, inFilter.filter((c) => c.topics.includes(t)).length]).filter(([t, n]) => n || t === F.topic)
    .map(([t, n]) => `<button type="button" class="chip ${F.topic === t ? 'on' : ''}" data-topic="${esc(t)}">${esc(t)}<span class="cnt">${n}</span></button>`).join('');
  $('#c-topics').innerHTML = chips ? '<span class="chips-label">主题</span>' + chips : '';
  const list = inTopic.filter((c) => passes(c, F.filter));
  list.sort(F.sort === 'hot' ? (a, b) => b.digg - a.digg || b.ctime - a.ctime : (a, b) => b.ctime - a.ctime);
  const limit = 300;
  let shown = list.slice(0, limit);
  if (FOCUS_CID && !shown.some((c) => c.cid === FOCUS_CID.cid)) {
    const hit = list.find((c) => c.cid === FOCUS_CID.cid);
    if (hit) shown = [hit].concat(shown.slice(0, limit - 1));
  }
  SHOWN = shown.map((c) => c.cid);
  renderCtx(list.length);
  if (!shown.length) {
    const hint = F.filter === 'unreplied' ? '提问都回过了' : F.today ? '今天还没有符合条件的评论' : '这个筛选下没有评论';
    $('#c-list').innerHTML = COMMENTS.length
      ? emptyBox(hint, F.filter === 'unreplied' ? '这条作品下的提问都处理过了。' : '换个筛选，或者看全部评论。', [['看全部评论', 'reset-filter']])
      : emptyBox('这条作品还没有评论数据', '看板开着就会自己去拉；也可以现在拉一次，大约半分钟。', [['现在拉一次', 'refresh-item']]);
    renderSide(base);
    return;
  }
  $('#c-list').innerHTML = shown.map(commentCard).join('') +
    (list.length > limit ? `<div class="empty">一共 ${fmtInt(list.length)} 条，只显示前 ${limit} 条</div>` : '');
  if (CUR && SHOWN.includes(CUR)) markCur(false);
  renderSide(base);
}
/* 右边栏（宽屏才有）：这条作品的评论概况。全是本机数的；点主题就是按它筛 */
function renderSide(base) {
  const el = $('#c-side');
  if (!el) return;
  if (!base.length) { setHTML(el, ''); return; }
  const cnt = (f) => base.filter((c) => passes(c, f)).length;
  const topics = CTOPICS.map((t) => [t, base.filter((c) => c.topics.includes(t)).length]).filter((x) => x[1]).sort((a, b) => b[1] - a[1]).slice(0, 7);
  const max = Math.max(1, ...topics.map((x) => x[1]));
  setHTML(el, `<h3>这条作品的评论</h3>
    <div class="side-figs">
      <button type="button" data-side-f="unreplied"><b class="num ${cnt('unreplied') ? 'hot' : ''}">${fmtInt(cnt('unreplied'))}</b><span>提问还没回</span></button>
      <button type="button" data-side-f="new"><b class="num">${fmtInt(cnt('new'))}</b><span>新评论</span></button>
      <button type="button" data-side-f="fan"><b class="num">${fmtInt(cnt('fan'))}</b><span>来自铁粉</span></button>
    </div>
    ${topics.length ? `<h4>在聊什么<small>本机按关键词粗分</small></h4><div class="side-bars">${topics.map(([t, n], i) => `<button type="button" class="side-bar ${F.topic === t ? 'on' : ''} ${i ? '' : 'lead'}" data-topic="${esc(t)}"><span>${esc(t)}</span><i style="--w:${(n / max).toFixed(3)}"></i><b class="num">${fmtInt(n)}</b></button>`).join('')}</div>` : ''}`);
}
function commentCard(c) {
  const tags = [
    c.is_me ? '<span class="tag me">我</span>' : '',
    c.is_new && !c.is_me ? '<span class="tag new">新</span>' : '',
    c.is_q ? '<span class="tag q">提问</span>' : '',
    c.fan ? `<span class="tag fan" title="在 ${c.fan.works} 条作品下留过言，一共 ${c.fan.n} 条">铁粉 ${c.fan.works} 条作品</span>` : '',
    c.batchy ? '<span class="tag" title="几分钟内扎堆出现、0 赞、句式很像">疑似批量</span>' : '',
  ].join('');
  const av = recAv(c.avatar);
  const topics = c.topics.length ? `<div class="cmt-topics">${c.topics.map((t) => `<button data-act="topic" data-topic="${esc(t)}"># ${esc(t)}</button>`).join('')}</div>` : '';
  return `<article class="cmt ${c.is_new && !c.is_me ? 'is-new' : ''} ${c.batchy ? 'is-batchy' : ''}" data-cid="${c.cid}">
    ${av ? `<img class="av" src="${esc(av)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : '<div class="av"></div>'}
    <div class="cmt-main">
      <div class="cmt-meta"><span class="nick">${esc(nk(c.nick))}</span><span class="dim">${fmtTime(c.ctime)}</span>${c.digg ? `<span class="dim num">♥ ${fmtInt(c.digg)}</span>` : ''}${tags}</div>
      <div class="cmt-text">${emo(esc(tx(c.text)))}</div>
      ${topics}
      ${c.my_reply ? `<div class="myreply"><span class="tag ok">✓ 你回过</span>${emo(esc(tx(c.my_reply)))}</div>` : ''}
      ${c.is_me ? '' : `<div class="cmt-actions">${S?.creator && !S.demo ? '' : `<button type="button" class="link" data-act="reply">${c.my_reply ? '再回一条' : '回复'}</button>`}<button type="button" class="link" data-act="follow">${c.followup ? '★ 已跟进' : '☆ 跟进'}</button></div>`}
      <div class="composer" hidden></div>
    </div>
  </article>`;
}
const cardOf = (cid) => $$('#c-list .cmt').find((el) => el.dataset.cid === cid);
function markCur(scroll) {
  $$('#c-list .cmt.cur').forEach((el) => el.classList.remove('cur'));
  const el = CUR && cardOf(CUR);
  if (!el) return null;
  el.classList.add('cur');
  if (scroll) el.scrollIntoView({ block: 'nearest', behavior: REDUCE ? 'auto' : 'smooth' });
  return el;
}
function focusComment() {
  const f = FOCUS_CID;
  FOCUS_CID = null;
  let el = cardOf(f.cid);
  if (!el && COMMENTS.some((c) => c.cid === f.cid)) {   // 被「隐藏纯表情 / 疑似批量」挡住了，先放开
    F.hideEmoji = false; F.hideBatch = false;
    $('#c-hide-emoji').checked = false; $('#c-hide-batch').checked = false;
    FOCUS_CID = f;
    renderComments();
    FOCUS_CID = null;
    el = cardOf(f.cid);
  }
  if (!el) { toast('这条评论不在本地记录里了，可能被删了'); return; }
  CUR = f.cid;
  markCur(false);
  el.scrollIntoView({ block: 'center' });
  el.classList.add('flash');
  const c = COMMENTS.find((x) => x.cid === f.cid);
  if (f.reply && c && !c.is_me) openComposer(el, c);
}
function moveCur(step) {
  if (!SHOWN.length) return;
  const i = SHOWN.indexOf(CUR);
  CUR = SHOWN[i < 0 ? (step > 0 ? 0 : SHOWN.length - 1) : Math.max(0, Math.min(SHOWN.length - 1, i + step))];
  markCur(true);
}

$('#c-list').addEventListener('click', async (e) => {
  const card = e.target.closest('.cmt');
  if (!card) return;
  const c = COMMENTS.find((x) => x.cid === card.dataset.cid);
  if (!c) return;
  if (CUR !== c.cid) { CUR = c.cid; markCur(false); }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  if (act === 'reply') openComposer(card, c);
  if (act === 'follow') toggleFollow(c, card);
  if (act === 'topic') { F.topic = F.topic === b.dataset.topic ? '' : b.dataset.topic; renderComments(); window.scrollTo({ top: 0 }); }
  if (act === 'cancel') closeComposer(card);
  if (act === 'ins') {
    const ta = $('textarea', card);
    const s = ta.selectionStart ?? ta.value.length;
    ta.value = (ta.value.slice(0, s) + b.dataset.ins + ta.value.slice(ta.selectionEnd ?? s)).slice(0, 300);
    ta.focus();
    ta.dispatchEvent(new Event('input'));
    if (b.dataset.sid) api('/api/snippet', { id: Number(b.dataset.sid), used: true }).catch(() => {});
  }
  if (act === 'save-snip') {
    const text = $('textarea', card).value.trim();
    if (!text) { toast('先写点什么，再存成常用回复'); return; }
    try { await api('/api/snippet', { text }); toast('已存进常用回复', 'accent'); await loadState(); refreshSnippetChips(); } catch (err) { toast(err.message, err.status === 409 ? '' : 'bad'); }
  }
  if (act === 'manage-snip') manageSnippets();
  if (act === 'send') {
    const text = $('textarea', card).value.trim();
    if (!text) { toast('先写点什么'); return; }
    if (/【\s*待核实/.test(text)) { toast('草稿里还有「【待核实…】」没处理。把它改成确定的说法，或者删掉，再发', 'bad'); $('textarea', card).focus(); return; }
    confirmSend(c, text, card);
  }
});
async function toggleFollow(c, card) {
  try {
    await api('/api/followup', c.followup ? { cid: c.cid, remove: true } : { cid: c.cid, item: ITEM });
    c.followup = !c.followup;
    const b = $('[data-act="follow"]', card);
    if (b) b.textContent = c.followup ? '★ 已跟进' : '☆ 跟进';
    toast(c.followup ? '已加进待跟进' : '已从待跟进拿掉');
    loadState();
  } catch (e) { toast(e.message, 'bad'); }
}

function snippetChips() {
  const list = (S && S.snippets) || [];
  return list.slice(0, 14).map((s) => `<button type="button" class="chip" data-act="ins" data-sid="${s.id}" data-ins="${esc(s.text)}" title="${esc(s.text)}">${emo(esc(s.text.length > 16 ? s.text.slice(0, 16) + '…' : s.text))}</button>`).join('') +
    '<button type="button" class="chip add" data-act="manage-snip" title="增删常用回复">管理</button>';
}
function refreshSnippetChips() { $$('.composer .chips').forEach((el) => { el.innerHTML = snippetChips(); }); }
let PREFILL = '';
function openComposer(card, c) {
  const box = $('.composer', card);
  if (!box.hidden) { $('textarea', box).focus(); return; }
  box.hidden = false;
  box.innerHTML = `<textarea maxlength="300" placeholder="回复 ${esc(nk(c.nick))}…（${IS_MAC ? '⌘' : 'Ctrl'} + 回车 发送，Esc 收起）"></textarea>
    <div class="composer-bar"><div class="chips">${snippetChips()}</div></div>
    <div class="composer-tools">
      <button type="button" class="link quiet" data-act="save-snip">＋ 存为常用回复</button>
      <span class="spacer"></span>
      <span class="count">0/300</span>
      <button type="button" class="btn ghost sm" data-act="cancel">取消</button>
      <button type="button" class="btn pink sm" data-act="send">发送…</button>
    </div>`;
  const ta = $('textarea', box);
  ta.addEventListener('input', () => { $('.count', box).textContent = ta.value.length + '/300'; });
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) $('[data-act="send"]', box).click();
    if (e.key === 'Escape' && !overlayOpen()) { e.stopPropagation(); if (ta.value.trim()) ta.blur(); else closeComposer(card); }
  });
  ta.focus();
  if (PREFILL) { ta.value = PREFILL.slice(0, 300); PREFILL = ''; ta.dispatchEvent(new Event('input')); }
}
function closeComposer(card) { const box = $('.composer', card); box.hidden = true; box.innerHTML = ''; }

function confirmSend(c, text, card) {
  const me = (S && S.me && S.me.nickname) || '你';
  showModal(`<h3>确认发出这条回复？</h3>
    <div class="confirm-row"><div class="lbl">回复给</div><div>${esc(nk(c.nick))}：${emo(esc(tx(c.text)))}</div></div>
    <div class="confirm-row"><div class="lbl">你的回复</div><div class="strong">${emo(esc(text))}</div></div>
    <p class="note">会用「${esc(me)}」的账号公开发出，可能要过抖音审核才显示；看板里撤不回。</p>
    <div class="modal-actions"><button type="button" class="btn ghost" data-close>再改改</button><button type="button" class="btn pink" id="confirm-send">确认发送</button></div>`);
  $('#confirm-send').onclick = async (ev) => {
    ev.target.disabled = true;
    ev.target.textContent = '发送中…';
    try {
      const r = await api('/api/reply', { item: ITEM, cid: c.cid, text, confirmed: true });
      closeModal();
      if (r.status === 'submitted') {
        c.my_reply = text;
        closeComposer(card);
        const at = SHOWN.indexOf(c.cid), nextCid = SHOWN[at + 1] || SHOWN[at - 1] || null;
        renderComments();
        const left = COMMENTS.filter((x) => passes(x, 'unreplied')).length;
        toast((r.demo && r.message ? r.message + '。' : '已发出，正在核对有没有挂上。') + (left ? '这条作品还有 ' + left + ' 个提问没回' : '这条作品的提问都回完了'), 'accent');
        if (nextCid && SHOWN.includes(nextCid)) { CUR = nextCid; markCur(true); }
      } else {
        toast(r.message, r.status === 'failed' ? 'bad' : '');
      }
      loadState();
    } catch (e) {
      closeModal();
      toast(e.message, 'bad');
    }
  };
}

function manageSnippets() {
  const render = () => {
    const list = (S && S.snippets) || [];
    showModal(`<h3>常用回复</h3>
      <p class="note">写回复时点一下就能插进去，用得多的排前面。表情照抖音的写法，比如 [耶] [捂脸]。</p>
      <div style="margin-top:10px">${list.map((s) => `<div class="sn-row" data-id="${s.id}"><div class="t">${emo(esc(s.text))}</div><span class="dim num">${s.uses ? '用过 ' + s.uses + ' 次' : '还没用过'}</span><button type="button" class="link danger" data-act="del">删掉</button></div>`).join('') || '<div class="empty">还没有常用回复</div>'}</div>
      <div class="sn-add"><input class="field" id="sn-input" maxlength="300" placeholder="加一条，比如：感谢支持 [耶]"><button type="button" class="btn primary" id="sn-add">加上</button></div>
      <div class="modal-actions"><button type="button" class="btn ghost" data-close>关闭</button></div>`);
    const inp = $('#sn-input');
    const add = async () => {
      const text = inp.value.trim();
      if (!text) return;
      try { await api('/api/snippet', { text }); await loadState(); refreshSnippetChips(); render(); $('#sn-input').focus(); } catch (e) { toast(e.message, e.status === 409 ? '' : 'bad'); }
    };
    $('#sn-add').onclick = add;
    inp.onkeydown = (e) => { if (e.key === 'Enter') add(); };
    $$('#modal .sn-row [data-act="del"]').forEach((b) => {
      b.onclick = async () => {
        if (!armed(b, '再点一次删掉')) return;
        try { await api('/api/snippet', { id: Number(b.closest('.sn-row').dataset.id), remove: true }); await loadState(); refreshSnippetChips(); render(); } catch (e) { toast(e.message, 'bad'); }
      };
    });
  };
  render();
}

$('#c-filter').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  F.filter = b.dataset.f;
  renderComments();
});
$('#c-topics').addEventListener('click', (e) => {
  const b = e.target.closest('[data-topic]');
  if (!b) return;
  F.topic = F.topic === b.dataset.topic ? '' : b.dataset.topic;
  renderComments();
});
$('#c-ctx').addEventListener('click', (e) => {
  const b = e.target.closest('[data-ctx]');
  if (!b) return;
  if (b.dataset.ctx === 'clear') { resetFilters(); renderComments(); }
  if (b.dataset.ctx === 'next') { ITEM = b.dataset.item; CUR = null; renderWorksNav(); loadComments(); }
  if (b.dataset.ctx === 'back' && BACK) { const to = BACK; BACK = null; switchTab(to.tab); setTimeout(() => window.scrollTo({ top: to.y || 0 }), 120); }
});
$('#c-side').addEventListener('click', (e) => {
  const f = e.target.closest('[data-side-f]'), t = e.target.closest('[data-topic]');
  if (f) { F.filter = f.dataset.sideF; F.topic = ''; renderComments(); }
  if (t) { F.topic = F.topic === t.dataset.topic ? '' : t.dataset.topic; renderComments(); }
});
$('#c-today').addEventListener('change', (e) => { F.today = e.target.checked; renderComments(); });
$('#c-hide-emoji').addEventListener('change', (e) => { F.hideEmoji = e.target.checked; renderComments(); });
$('#c-hide-batch').addEventListener('change', (e) => { F.hideBatch = e.target.checked; renderComments(); });
$('#c-sort').addEventListener('change', (e) => { F.sort = e.target.value; renderComments(); });
let SEEN_ARM = 0;
async function markAllSeen(ev) {
  if (!ITEM) return;
  const n = COMMENTS.filter((c) => c.is_new).length;
  if (!n) { toast('这条作品没有新评论要标'); return; }
  /* 标了就收不回来（后端只记一个「看到哪了」的时间），所以要确认一次：按钮是「再点一次」，快捷键是 3 秒内再按一次 E */
  if (ev && ev.currentTarget && ev.currentTarget.id === 'c-markseen') { if (!armed(ev.currentTarget, '再点一次确认')) return; }
  else if (Date.now() - SEEN_ARM > 3000) { SEEN_ARM = Date.now(); toast(`再按一次 E：把这条作品的 ${fmtInt(n)} 条新评论都标成已读（标了收不回来）`); return; }
  SEEN_ARM = 0;
  await api('/api/seen', { item: ITEM });
  COMMENTS.forEach((c) => { c.is_new = false; });
  renderComments();
  loadState();
  toast('这条的评论都标成已读了');
}
$('#c-markseen').addEventListener('click', markAllSeen);
$('#c-refresh').addEventListener('click', async () => {
  if (!ITEM) return;
  await api('/api/refresh', { what: 'item', item: ITEM });
  toast('已开始重新拉这条的评论，大约半分钟');
  loadState();
});

/* ---------- 选题库 ---------- */
let SR = { items: [] };
let IDEAS = [];
let HIST = [];
let RVIEW = 'results';
const savedIds = () => new Set(IDEAS.map((i) => i.vid));
const KIND_NAMES = { video: '视频', all: '综合', 'image-text': '图文', users: '用户' };

async function loadIdeas() {
  try {
    const r = await api('/api/ideas');
    IDEAS = r.ideas;
    AN.setVcList(r.analyses || []);
    HIST = r.history;
    renderHist();
    if (RVIEW === 'lib') renderLib();
    else if (SR.items.length) renderResults();
    $('#lib-n').textContent = IDEAS.length;
    const ib = $('#tab-badge-ideas');
    ib.hidden = !IDEAS.length;
    ib.textContent = IDEAS.length;
    if (S) { S.ideas_n = IDEAS.length; renderPageSub(); }
  } catch (e) { /* 下次再拉 */ }
}
function renderHist() {
  const el = $('#s-hist');
  el.hidden = !HIST.length;
  el.innerHTML = '<span class="chips-label">最近搜过</span>' + HIST.map((h, i) =>
    `<button type="button" class="chip" data-i="${i}" title="${esc(KIND_NAMES[h.kind] || '')} ${fmtTime(h.ts)}">${esc(h.q)}${h.kind !== 'video' ? `<span class="cnt">${esc(KIND_NAMES[h.kind] || '')}</span>` : ''}</button>`).join('') +
    '<button type="button" class="link quiet" data-act="clear" style="margin-left:6px">清空</button>';
}
$('#s-hist').addEventListener('click', async (e) => {
  if (e.target.closest('[data-act="clear"]')) {
    if (!armed(e.target.closest('[data-act="clear"]'), '再点一次清空')) return;
    await api('/api/searches', { clear: true });
    HIST = [];
    renderHist();
    return;
  }
  const b = e.target.closest('[data-i]');
  if (!b) return;
  const h = HIST[Number(b.dataset.i)];
  $('#s-q').value = h.q;
  $('#s-kind').value = h.kind;
  $('#s-sort').value = h.sort;
  $('#s-time').value = h.period;
  toast('已填好，点「搜索」再搜一次');
  $('#s-q').focus();
});
function setRView(v) {
  RVIEW = v;
  $$('#r-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
  $('#r-results').hidden = v !== 'results';
  $('#r-lib').hidden = v !== 'lib';
  $('#r-vc').hidden = v !== 'vc';
  $('#lib-export').hidden = v !== 'lib' || !IDEAS.length;
  if (v === 'lib') renderLib();
}
$('#r-tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setRView(b.dataset.v); });
$('#s-form').addEventListener('submit', (e) => { e.preventDefault(); runSearch(false); });
$('#s-more').addEventListener('click', () => runSearch(true));
async function runSearch(more) {
  const q = $('#s-q').value.trim();
  if (!q && !more) return;
  if (!more) SR = { kind: $('#s-kind').value, q, sort: $('#s-sort').value, time: $('#s-time').value, cursor: 0, search_id: '', items: [] };
  const params = new URLSearchParams({ kind: SR.kind, q: SR.q, sort: SR.sort, time: SR.time, cursor: SR.cursor || 0, search_id: SR.search_id || '' });
  setRView('results');
  $('#s-status').textContent = '搜索中…（每次大约 5 秒）';
  $('#s-more').disabled = true;
  const btn = $('#s-form button[type="submit"]');
  btn.disabled = true;
  try {
    const r = await api('/api/search?' + params);
    SR.items = SR.items.concat(r.items);
    SR.cursor = r.cursor || 0;
    SR.search_id = r.search_id || '';
    $('#s-more').hidden = !r.has_more;
    renderResults();
    $('#s-status').textContent = `「${SR.q}」共 ${SR.items.length} 条${r.has_more ? '，还有更多' : ''}`;
    if (!more) loadIdeas();
  } catch (e) {
    $('#s-status').textContent = e.message;
  } finally {
    $('#s-more').disabled = false;
    btn.disabled = false;
  }
}
function renderResults() {
  const el = $('#s-results'), saved = savedIds();
  if (!SR.items.length) { el.innerHTML = emptyBox('没搜到结果', '换个关键词，或者把时间范围放宽。', [['改关键词', 'focus-search']]); return; }
  el.innerHTML = SR.items.map((it, i) => {
    if (it.kind === 'user') {
      const av = safeUrl(it.avatar);
      return `<div class="user-card">${av ? `<img src="${esc(av)}" alt="" referrerpolicy="no-referrer" loading="lazy">` : ''}
        <div style="min-width:0"><div class="nm">${esc(it.nickname)} ${it.live ? '<span class="tag new">直播中</span>' : ''}</div>
        <div class="dim num">粉丝 ${fmtWan(it.followers)} 关注 ${fmtInt(it.following)}</div>
        ${it.verify ? `<div class="dim">${esc(it.verify)}</div>` : ''}
        <div class="li-text" style="margin-top:6px;font-size:13px">${esc(it.signature)}</div></div></div>`;
    }
    const cover = safeUrl(it.cover), link = safeUrl(it.link), on = saved.has(it.id);
    return `<article class="res" data-i="${i}">
      <div class="cover">
        ${cover ? `<img src="${esc(cover)}" alt="" referrerpolicy="no-referrer" loading="lazy">` : ''}
        ${it.duration ? `<span class="dur">${fmtDur(it.duration)}</span>` : ''}
        ${it.id ? `<button type="button" class="save ${on ? 'on' : ''}" data-act="save" title="${on ? '从选题库拿掉' : '放进选题库'}">${on ? '★ 已收藏' : '☆ 收藏'}</button>` : ''}
      </div>
      <div class="res-body">
        <div class="res-title" title="${esc(it.title)}">${esc(it.title || '（没有标题）')}</div>
        <div class="res-meta"><span>${esc(it.author)}</span>${it.likes != null ? `<span class="likes">♥ ${fmtWan(it.likes)}</span>` : ''}${it.ctime ? `<span>${fmtDay(it.ctime)}</span>` : ''}</div>
        <div class="res-actions">
          ${it.kind === 'video' ? '<button type="button" class="link" data-act="text">文字稿</button>' : ''}
          <button type="button" class="link" data-act="cmts">评论</button>
          <button type="button" class="link" data-act="vc">分析评论区</button>
          ${link ? `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer" class="link">打开</a>` : ''}
        </div>
      </div>
    </article>`;
  }).join('');
}
$('#s-results').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]');
  const card = e.target.closest('.res');
  if (!b || !card) return;
  const it = SR.items[Number(card.dataset.i)];
  if (b.dataset.act === 'text') showText(it);
  if (b.dataset.act === 'cmts') showVideoComments(it);
  if (b.dataset.act === 'vc') AN.openVc({ id: it.id, title: it.title, author: it.author, link: it.link, likes: it.likes });
  if (b.dataset.act === 'save') {
    const on = savedIds().has(it.id);
    try {
      await api('/api/idea', on ? { vid: it.id, remove: true } : { add: it, keyword: SR.q });
      toast(on ? '已从选题库拿掉' : '已放进选题库', on ? '' : 'accent');
      await loadIdeas();
      loadState();
    } catch (err) { toast(err.message, 'bad'); }
  }
});
function renderLib() {
  const el = $('#r-lib');
  $('#lib-export').hidden = RVIEW !== 'lib' || !IDEAS.length;
  if (!IDEAS.length) {
    el.innerHTML = emptyBox('选题库还是空的', '搜到看中的视频，点封面右上角的「☆ 收藏」就会存到这里，还能写备注、拿文字稿、拆评论区。', [['去搜一个', 'focus-search']]);
    return;
  }
  el.innerHTML = '<div class="panel">' + IDEAS.map((it) => {
    const cover = safeUrl(it.cover), link = safeUrl(it.link);
    return `<div class="idea" data-vid="${esc(it.vid)}">
      ${cover ? `<img class="thumb" src="${esc(cover)}" alt="" referrerpolicy="no-referrer" loading="lazy">` : '<div class="thumb"></div>'}
      <div style="min-width:0">
        <div class="idea-title">${esc(it.title || '（没有标题）')}</div>
        <div class="res-meta" style="margin-top:4px"><span>${esc(it.author || '')}</span>${it.likes != null ? `<span class="likes">♥ ${fmtWan(it.likes)}</span>` : ''}${it.ctime ? `<span>发布 ${fmtDay(it.ctime)}</span>` : ''}${it.duration ? `<span>${fmtDur(it.duration)}</span>` : ''}${it.keyword ? `<span>搜「${esc(it.keyword)}」找到</span>` : ''}<span>收藏于 ${fmtDay(it.ts)}</span></div>
        ${it.analysis ? `<div class="idea-brief">评论区（${fmtInt(it.analysis.n)} 条）：${it.analysis.top.map((t) => esc(t.name) + ' ' + t.share + '%').join('，') || '没有明显集中的主题'}</div>` : ''}
        <div class="idea-note"><input class="field" data-act="note" maxlength="300" placeholder="写点备注：为什么收藏、想怎么用" value="${esc(it.note || '')}"></div>
      </div>
      <div class="idea-side">
        ${it.kind === 'video' ? `<button type="button" class="link" data-act="text">${it.text_chars ? '文字稿 已存 ' + fmtInt(it.text_chars) + ' 字' : '拿文字稿'}</button>` : ''}
        <button type="button" class="link" data-act="vc">${it.analysis ? '看评论区分析' : '分析评论区'}</button>
        <button type="button" class="link" data-act="bench">做对标分析</button>
        ${link ? `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer" class="link">打开</a>` : ''}
        <button type="button" class="link danger" data-act="del">移出选题库</button>
      </div>
    </div>`;
  }).join('') + '</div>';
}
const ideaOf = (vid) => IDEAS.find((i) => i.vid === vid);
$('#r-lib').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-act]');
  const row = e.target.closest('.idea');
  if (!b || !row) return;
  const it = ideaOf(row.dataset.vid);
  if (!it) return;
  const view = { id: it.vid, title: it.title, author: it.author };
  if (b.dataset.act === 'text') showText(view);
  if (b.dataset.act === 'cmts') showVideoComments(view);
  if (b.dataset.act === 'vc') AN.openVc({ id: it.vid, title: it.title, author: it.author, link: it.link, likes: it.likes });
  if (b.dataset.act === 'bench') AN.benchWith([it.vid]);
  if (b.dataset.act === 'del') {
    const keep = { ...it };   // 移出去以后 8 秒内能撤销：按原样放回去，备注也带回来
    try {
      await api('/api/idea', { vid: it.vid, remove: true });
      toast('已移出选题库', '', ['撤销', async () => {
        try {
          await api('/api/idea', { add: { id: keep.vid, kind: keep.kind, title: keep.title, author: keep.author, likes: keep.likes, duration: keep.duration, ctime: keep.ctime, link: keep.link, cover: keep.cover }, keyword: keep.keyword || '' });
          if (keep.note) await api('/api/idea', { vid: keep.vid, note: keep.note });
          toast('已放回选题库'); await loadIdeas(); loadState();
        } catch (err) { toast(err.message, 'bad'); }
      }]);
      await loadIdeas(); loadState();
    } catch (err) { toast(err.message, 'bad'); }
  }
});
$('#r-lib').addEventListener('change', async (e) => {
  const inp = e.target.closest('input[data-act="note"]');
  if (!inp) return;
  const vid = inp.closest('.idea').dataset.vid;
  try { await api('/api/idea', { vid, note: inp.value }); const it = ideaOf(vid); if (it) it.note = inp.value.trim(); toast('备注已保存'); } catch (err) { toast(err.message, 'bad'); }
});
$('#lib-export').addEventListener('click', exportIdeas);
async function exportIdeas() {
  let r;
  try { r = await api('/api/ideas/export'); } catch (e) { toast(e.message, 'bad'); return; }
  if (!r.n) { toast('选题库还是空的'); return; }
  showModal(`<h3>导出选题库</h3>
    <div class="dim">共 ${r.n} 条。已经拿过的文字稿会一起带上，没拿过的不会为了导出去调接口。</div>
    <div class="textbox">${esc(r.markdown)}</div>
    <div class="modal-actions"><button type="button" class="btn ghost" id="ex-copy">复制全文</button><button type="button" class="btn ghost" data-close>关闭</button><button type="button" class="btn primary" id="ex-dl">下载 .md 文件</button></div>`, { wide: true });
  $('#ex-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(r.markdown); toast('已复制'); } catch (_) { toast('复制失败，手动选中复制吧', 'bad'); }
  };
  $('#ex-dl').onclick = () => {
    const url = URL.createObjectURL(new Blob([r.markdown], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = r.filename || '选题库.md';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast('已开始下载 ' + (r.filename || '选题库.md'));
  };
}
async function showText(it, fresh) {
  showModal(`<h3>${esc(it.title || '文字稿')}</h3><p class="note">${fresh ? '正在重新拿文字稿…' : '正在拿文字稿…'}（没存过的话大约 5 秒）</p>`);
  try {
    const r = await api('/api/videotext?id=' + encodeURIComponent(it.id) + (fresh ? '&fresh=1' : ''));
    showModal(`<h3>${esc(it.title || '文字稿')}</h3>
      <div class="dim">${esc(it.author || '')} ${fmtInt(r.chars)} 字 抖音自动语音转写，会有错字${r.cached ? ' 本机存的（' + fmtTime(r.cached) + ' 拿的）' : ' 已存到本机'}</div>
      <div class="textbox">${esc(r.text) || '（没有文字）'}</div>
      <div class="modal-actions">${r.cached ? '<button type="button" class="btn ghost left" id="text-fresh">重新拿一次</button>' : ''}<button type="button" class="btn ghost" id="copy-text">复制全文</button><button type="button" class="btn primary" data-close>关闭</button></div>`, { wide: true });
    $('#copy-text').onclick = async () => {
      try { await navigator.clipboard.writeText(r.text); toast('已复制'); } catch (_) { toast('复制失败，手动选中复制吧', 'bad'); }
    };
    const fb = $('#text-fresh');
    if (fb) fb.onclick = () => showText(it, true);
    if (!r.cached && ideaOf(it.id)) loadIdeas();
  } catch (e) {
    showModal(`<h3>拿不到文字稿</h3><p>${esc(e.message)}</p><div class="modal-actions"><button type="button" class="btn primary" data-close>好的</button></div>`);
  }
}
async function showVideoComments(it) {
  showModal(`<h3>${esc(it.title || '评论')}</h3><p class="note">正在拿评论…（大约 5 秒）</p>`);
  try {
    const r = await api('/api/videocomments?id=' + encodeURIComponent(it.id));
    const rows = r.comments.map((c) => `<div class="li"><div class="li-main"><div class="li-text">${emo(esc(tx(c.text)))}</div>
      <div class="li-meta">${esc(nk(c.nick))}，${fmtTime(c.ctime)}</div></div><span class="dim num">♥ ${fmtInt(c.digg)}</span></div>`).join('');
    showModal(`<h3>${esc(it.title || '评论')}</h3>
      <div class="dim">评论共 ${fmtInt(r.total)} 下面是第一页里点赞最多的 ${r.comments.length} 条</div>
      <div class="list" style="margin-top:10px">${rows || '<div class="empty">没有评论</div>'}</div>
      <div class="modal-actions"><button type="button" class="btn primary" data-close>关闭</button></div>`, { wide: true });
  } catch (e) {
    showModal(`<h3>拿不到评论</h3><p>${esc(e.message)}</p><div class="modal-actions"><button type="button" class="btn primary" data-close>好的</button></div>`);
  }
}

/* ---------- AI 分身 ---------- */
const SCENES = { comment: '评论', format: 'AI 聊天', im_doppe_single_chat: '私聊' };
const VOICE = { 0: '还没创建', 1: '生成中', 2: '已生成', 3: '生成失败', 4: '正在从视频里提取' };
async function loadAvatar() {
  let a;
  try { a = await api('/api/avatar'); } catch (e) { $('#av-scenes').innerHTML = emptyBox('AI 分身的状态没拿到', esc(e.message), [['重新获取', 'av-reload']], false); return; }
  if (!a || !a.ts) {
    $('#av-scenes').innerHTML = emptyBox('还没拿到分身的状态', '看板开着就会自己去取，大约 15 秒。', [['现在获取', 'av-reload']], false);
    $('#av-voice').innerHTML = '';
    $('#av-profile').textContent = '';
    return;
  }
  if (a.biz_err) {
    $('#av-scenes').innerHTML = `<div class="empty">${esc(a.biz_err)}</div>`;
  } else {
    const on = new Set(a.biz || []), ext = new Set(a.external || []);
    $('#av-scenes').innerHTML = Object.entries(SCENES).map(([k, name]) => `<div class="scene">
      <div class="scene-name">${name}</div>
      <div class="scene-state ${on.has(k) ? 'on' : ''}">${on.has(k) ? '开着' : '关着'}</div>
      <div class="dim">${on.has(k) ? (ext.has(k) ? '自建 Agent 服务' : '抖音自带服务') : '—'}</div></div>`).join('');
  }
  const v = a.voice || {};
  $('#av-voice').innerHTML = `<div class="voice-state">${esc(VOICE[v.status] ?? '未知')}</div>
    <button type="button" class="btn ghost" id="av-preview" ${v.has ? '' : 'disabled'}>试听音色</button>
    <div id="av-audio" style="margin-top:14px"></div>`;
  $('#av-profile').innerHTML = (a.profile || '（没有人设）').split('\n').map((ln) => (/^#{1,3}\s+/.test(ln) ? `<h4>${esc(ln.replace(/^#{1,3}\s+/, ''))}</h4>` : esc(ln))).join('\n');
  $('#av-ts').textContent = '获取于 ' + fmtTime(a.ts) + (a.profile ? ' ' + fmtInt(a.profile.replace(/\s/g, '').length) + ' 字' : '');
  const pv = $('#av-preview');
  if (pv) pv.onclick = async () => {
    pv.disabled = true;
    pv.textContent = '生成试听中…';
    try {
      const r = await api('/api/avatar/preview', {});
      const u = safeUrl(r.audio_url);
      $('#av-audio').innerHTML = u ? `<audio controls autoplay src="${esc(u)}"></audio>` : '<div class="dim">没拿到试听音频</div>';
    } catch (e) { toast(e.message, 'bad'); }
    pv.disabled = false;
    pv.textContent = '再听一次';
  };
}
$('#av-reload').addEventListener('click', async () => {
  await api('/api/refresh', { what: 'avatar' });
  toast('已开始重新获取，大约 15 秒');
  setTimeout(loadAvatar, 15000);
});

/* ---------- 登录 ---------- */
async function syncCreator(dedicated = false) {
  showModal('<h3>创作者中心同步与诊断</h3><p>' +
    (dedicated ? '正在检查专用浏览器、登录、作品和评论，请稍候…' : '正在检查当前浏览器扩展，请稍候…') + '</p>');
  const body = $('#modal-body').firstElementChild;
  try {
    const { steps, pages, log, browser_path, extension } = await api('/api/creator/sync', {dedicated});
    if (body.isConnected) {
      const checks = steps.map(s => `<li>${s.ok ? '✓' : '未通过'} · ${esc(s.step)}：${esc(s.message)}</li>`).join('');
      const details = Object.entries(pages).map(([page, p]) => {
        const endpoints = Object.entries(p.endpoints).map(([k, v]) =>
          `${k}：${v.json}/${v.responses} JSON（HTTP ${v.http.join('/')}）`).join('；') || '未捕获匹配接口';
        const login = p.login_wall ? '未登录' : p.login_ui ? '已看到登录后界面' : '页面未明确显示登录状态';
        return `<li>${esc(page)} · ${p.page_loaded ? '页面已加载' : '未确认页面加载'} · ${login} · ${esc(endpoints)}`
          + (p.visible_works ? ` · 可见作品卡 ${p.visible_works}` : '') + '</li>';
      }).join('');
      const heartbeat = extension?.last_seen ? Math.max(0, Math.round(Date.now() / 1000 - extension.last_seen)) + ' 秒前' : '无';
      const login = extension?.logged_in === true ? '已登录' : extension?.logged_in === false ? '未登录' : '未确认';
      const counts = Object.entries(extension?.endpoints || {}).map(([k, n]) => k + '：' + n).join('；') || '无';
      showModal(`<h3>创作者中心同步结果</h3><ul>${checks}</ul>${details ? `<ul>${details}</ul>` : ''}
        <p class="note">扩展：${extension?.connected ? '已连接' : '未连接'} · 最近心跳：${esc(heartbeat)} · ${login}
          ${extension?.page ? ' · 页面：' + esc(extension.page) : ''} · 捕获接口：${esc(counts)}</p>
        ${!extension?.connected ? $('#creator-extension-note').innerHTML : ''}
        ${browser_path ? `<p class="note">检测到的浏览器：${esc(browser_path)}</p>` : ''}
        <p class="note">${log ? '可分享的诊断结果：' + esc(log) : '未能保存诊断文件'}</p>
        <div class="modal-actions"><button type="button" class="btn ghost" id="creator-open">连接创作者中心</button>
          <button type="button" class="btn ghost" id="creator-dedicated">用专用窗口同步</button>
          <button type="button" class="btn primary" id="creator-sync">重新同步</button></div>`);
      $('#creator-open').onclick = startLogin;
      $('#creator-sync').onclick = () => syncCreator();
      $('#creator-dedicated').onclick = () => syncCreator(true);
    }
    loadState();
  } catch (e) {
    if (body.isConnected) showModal(`<h3>未能同步</h3><p>${esc(e.message)}</p>`);
  }
}
$('#creator-diagnose').addEventListener('click', () => syncCreator());

async function startLogin() {
  if (S?.creator && !S.demo) {
    window.open('https://creator.douyin.com/creator-micro/content/manage', '_blank', 'noopener,noreferrer');
    return;
  }
  showModal('<h3>扫码登录</h3><p class="note">正在生成二维码…</p>');
  let r;
  try { r = await api('/api/auth/begin', {}); } catch (e) { showModal(`<h3>没生成二维码</h3><p>${esc(e.message)}</p><div class="modal-actions"><button type="button" class="btn primary" data-close>好的</button></div>`); return; }
  if (r.status === 'success') { closeModal(); toast('现在就是登录状态，不用扫码'); loadState(); return; }
  const exp = r.expires_at ? new Date(r.expires_at) : null;
  showModal(`<h3>扫码登录</h3>
    <p>请用抖音「扫一扫」扫描下方二维码，完成登录。在使用前请阅读<a href="https://lf3-cdn-tos.draftstatic.com/obj/ies-hotsoon-draft/microapp/86028a46-aa98-44d8-96eb-7b6add11cbe9.html" target="_blank" rel="noopener noreferrer">CLI使用说明</a>并知悉可能风险。</p>
    <img class="qr" src="${r.qr}" alt="登录二维码">
    <p class="note" style="text-align:center">${exp ? '二维码 ' + exp.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) + ' 前有效 ' : ''}只给你自己看，别外传</p>
    <div class="modal-actions"><button type="button" class="btn ghost" data-close>取消</button><button type="button" class="btn primary" id="login-done">我已扫码确认</button></div>`);
  $('#login-done').onclick = async (ev) => {
    ev.target.disabled = true;
    try {
      const c = await api('/api/auth/complete', {});
      if (c.status === 'success') { closeModal(); toast('登录成功', 'accent'); loadState(); return; }
      toast('还没确认成功，手机上点完确认后再点一次');
    } catch (e) { toast(e.message, 'bad'); }
    ev.target.disabled = false;
  };
}
$('#btn-login').addEventListener('click', startLogin);
$('#auth-pill').addEventListener('click', () => { if (S && (S.auth_needed || (S.creator && !S.demo))) startLogin(); });

/* ---------- 顶栏：刷新 / 提醒 / 深浅色 ---------- */
async function refreshAll() {
  if (S?.creator && !S.demo) return syncCreator();
  const b = $('#btn-refresh');
  b.classList.remove('spin');
  void b.offsetWidth;
  b.classList.add('spin');
  try {
    await api('/api/refresh', { what: 'all' });
    toast('已安排全部刷新，评论要 1–2 分钟');
    setTimeout(loadState, 1500);
  } catch (e) { toast(e.message, 'bad'); }
}
$('#btn-refresh').addEventListener('click', refreshAll);
$('#live').addEventListener('click', () => { if (STALE) location.reload(); });

/* 新评论提醒：点了小铃铛才开；页面不在眼前时弹系统通知，标题上一直有数字 */
const canNotify = () => 'Notification' in window;
const notifyOn = () => store.get('dy_notify', '0') === '1' && canNotify() && Notification.permission === 'granted';
function renderNotifyBtn() {
  const b = $('#btn-notify'), on = notifyOn();
  b.classList.toggle('on', on);
  b.setAttribute('aria-pressed', on ? 'true' : 'false');
  b.title = on ? '新评论提醒开着，点一下关掉' : '打开新评论提醒（浏览器通知）';
}
async function toggleNotify() {
  if (notifyOn()) { store.set('dy_notify', '0'); renderNotifyBtn(); toast('新评论提醒已关'); return; }
  if (!canNotify()) { toast('这个浏览器不支持通知。标题上的数字还是会更新'); return; }
  let p = Notification.permission;
  if (p === 'default') { try { p = await Notification.requestPermission(); } catch (_) { p = 'denied'; } }
  if (p !== 'granted') { toast('浏览器没允许通知。到浏览器的网站设置里，把 127.0.0.1 的通知打开'); return; }
  store.set('dy_notify', '1');
  renderNotifyBtn();
  toast('提醒已打开：有新评论或新提问时会弹通知', 'accent');
}
$('#btn-notify').addEventListener('click', toggleNotify);
renderNotifyBtn();

function setDocTitle() {
  const n = S ? sumAuto('new') : 0;
  document.title = (n ? `(${n}) ` : '') + (TITLES[TAB] || '') + ' · machao-CreatorTool';
}
function notifyNew() {
  const n = sumAuto('new'), qn = sumAuto('new_q');
  setDocTitle();
  if (PREV && (n > PREV.n || qn > PREV.q)) {
    const dn = Math.max(0, n - PREV.n), dq = Math.max(0, qn - PREV.q);
    const msg = dq ? `来了 ${dq} 个新提问` + (dn > dq ? `，一共 ${dn} 条新评论` : '') : `来了 ${dn} 条新评论`;
    toast(msg, 'accent');
    if (notifyOn() && (document.hidden || !document.hasFocus())) {
      try {
        const best = autoWorks().slice().sort((a, b) => b.new - a.new)[0];
        const note = new Notification(msg, { body: best ? '最多的是「' + workName(best) + '」，点一下去看' : '点一下去看', tag: 'dy-new', icon: '/static/favicon.svg' });
        note.onclick = () => {
          window.focus();
          resetFilters();
          F.filter = dq ? 'unreplied' : 'new';
          if (best) ITEM = best.item_id;
          switchTab('comments');
          note.close();
        };
      } catch (_) { /* 弹不出来就算了 */ }
    }
  }
  PREV = { n, q: qn };
}

/* ---------- 页面切换 ---------- */
let BOOTED = false;   // 刚打开页面那一次不做转场
function switchTab(t) {
  const from = TAB;
  if (BOOTED && !REDUCE && from !== t && document.startViewTransition && !document.hidden && !document.documentElement.classList.contains('lk-still')) {
    /* 连着快速切页、或者页面这时正好被切到后台，转场会被浏览器跳过：页面照样换好了，只是没有动画，不算出错 */
    const vt = document.startViewTransition(() => showTab(t));
    [vt.ready, vt.finished].forEach((p) => p && p.catch(() => {}));   // 换页本身（updateCallbackDone）要是真出了错，仍然会报出来
  } else showTab(t);
}
function showTab(t) {
  if (t !== 'comments' && BACK && BACK.tab !== t) BACK = null;
  TAB = t;
  document.documentElement.dataset.tab = t;
  $$('.nav button').forEach((b) => b.classList.toggle('active', b.dataset.tab === t));
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + t));
  if (history.replaceState) history.replaceState(null, '', '#' + t);
  renderPageSub();
  if (t === 'overview' && S) renderOverview();
  if (t === 'comments') {
    if (!ITEM && S && S.works.length) ITEM = (autoWorks()[0] || S.works[0]).item_id;
    renderWorksNav();
    loadComments();
  }
  if (t === 'research') loadIdeas();
  if (!(S?.creator && !S.demo && ['radar', 'bench', 'pulse', 'avatar'].includes(t))) {
    if (AN.pages.includes(t)) AN.show(t);
    if (t === 'avatar') loadAvatar();
  }
  if (t !== 'comments') window.scrollTo({ top: 0 });
  emit('dy:tab', t);
  setDocTitle();
  if (BOOTED) { const h1 = $('#page-title'); h1.setAttribute('tabindex', '-1'); h1.focus({ preventScroll: true }); }   // 换页以后焦点落到页面标题上：读屏会念出到了哪一页，键盘从这一页的开头接着走
}
$$('.nav button').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));
const TABS = ['brief', 'comments', 'radar', 'bench', 'pulse', 'research', 'mine', 'overview', 'avatar', 'workflow'];
window.addEventListener('hashchange', () => {
  const h = location.hash.replace('#', '');
  if (TABS.includes(h) && h !== TAB) switchTab(h);
});

/* ---------- 快速跳转（⌘K） ---------- */
let PAL = { items: [], i: 0 };
function paletteItems(q) {
  const out = [];
  const add = (group, title, meta, run, keys = '') => out.push({ group, title, meta, run, hay: (title + ' ' + keys).toLowerCase() });
  TABS.forEach((t, i) => add('页面', TITLES[t], i < 9 ? String(i + 1) : '', () => switchTab(t), t));
  add('动作', '分析一条视频的评论区（粘贴链接）', '', () => { switchTab('research'); setRView('vc'); $('#vc-input').focus(); }, '评论区 对标 链接');
  add('动作', '设置（DeepSeek、我的定位、合作品牌）', '', () => AN.settings(), 'settings key 模型');
  add('动作', REC() ? '关掉录屏模式' : '打开录屏模式（给评论者打码）', 'Shift R', () => AN.toggleRec(), '录屏 打码 rec');
  if (S) {
    const nq = sumAuto('unanswered'), nn = sumAuto('new');
    add('评论', '看待回复的提问', nq + ' 个', () => $('.stat-link[data-goto="unreplied"]').click(), '未回复 提问');
    add('评论', '看新评论', nn + ' 条', () => $('.stat-link[data-goto="new"]').click(), '新的');
    S.works.filter((w) => w.polled || w.label).forEach((w) => add('作品', workName(w), w.total == null ? '未拉取' : fmtInt(w.total) + ' 评论' + (w.new ? ' 新 ' + w.new : ''), () => {
      if (!w.polled) { api('/api/refresh', { what: 'item', item: w.item_id }).then(() => toast('这条还没拉过评论，已开始拉，大约半分钟')); }
      resetFilters(); ITEM = w.item_id; CUR = null; switchTab('comments');
    }, w.item_id));
  }
  add('动作', '立即刷新全部', '', refreshAll, 'shuaxin refresh 同步');
  add('动作', notifyOn() ? '关掉新评论提醒' : '打开新评论提醒', '', toggleNotify, '通知 提醒 notify');
  add('动作', '调整「观众关心点」的关键词', '', editTopics, '主题 关键词 topics');
  add('动作', '管理常用回复', '', manageSnippets, '常用 回复 snippet');
  add('动作', '打开选题库', (S ? S.ideas_n : 0) + ' 条', () => { switchTab('research'); setRView('lib'); }, '收藏 ideas');
  add('动作', '导出选题库（Markdown）', '', () => { switchTab('research'); setRView('lib'); exportIdeas(); }, 'export md');
  const still = document.documentElement.classList.contains('lk-still');
  add('动效', still ? '恢复完整动效' : '动效调安静（停掉背景漂移和滚动镜头）', '', () => emit('dy:still', !still), '动效 动画 motion 暂停 安静');
  const sm = store.get('dy_smooth', '') === '1';
  add('动效', sm ? '关掉平滑滚动' : '打开平滑滚动（给鼠标滚轮加一点惯性）', '', () => emit('dy:smooth', !sm), '动效 滚动 平滑 smooth scroll 惯性');
  add('动作', '进入大屏模式（全屏，适合挂在电视或副屏上常开）', '', () => { switchTab('brief'); emit('dy:tv'); }, '大屏 全屏 电视 tv 监看 看板 常开');
  add('动作', '看全部快捷键', '?', showKeys, '帮助 help keys');
  add('动作', '关于（开源许可、源码地址）', '', showAbout, 'about 关于 开源 许可 agpl github');
  const ORDER = ['页面', '评论', '动作', '动效', '作品'];
  out.sort((x, y) => ORDER.indexOf(x.group) - ORDER.indexOf(y.group));   // 排序是稳定的：同组内保持原来的先后
  const s = q.trim().toLowerCase();
  const hits = s ? out.filter((x) => s.split(/\s+/).every((w) => x.hay.includes(w))) : out;
  if (s) {
    hits.push({ group: '去搜选题', title: `在抖音搜「${q.trim()}」`, meta: '会用你的账号搜', run: () => {
      switchTab('research');
      $('#s-q').value = q.trim().slice(0, 50);
      runSearch(false);
    } });
  }
  return hits;
}
function renderPalette() {
  const q = $('#palette-input').value;
  PAL.items = paletteItems(q);
  PAL.i = Math.min(PAL.i, Math.max(0, PAL.items.length - 1));
  let html = '', group = '';
  PAL.items.forEach((it, i) => {
    if (it.group !== group) { group = it.group; html += `<div class="pl-group">${esc(group)}</div>`; }
    html += `<button type="button" class="pl-item ${i === PAL.i ? 'on' : ''}" data-i="${i}" role="option"><span class="t">${esc(it.title)}</span><span class="m">${esc(it.meta || '')}</span></button>`;
  });
  $('#palette-list').innerHTML = html || '<div class="empty">没有匹配的</div>';
  const on = $('#palette-list .pl-item.on');
  if (on) on.scrollIntoView({ block: 'nearest' });
}
function openPalette() {
  closeModal();
  $('#palette').hidden = false;
  const inp = $('#palette-input');
  inp.value = '';
  PAL.i = 0;
  renderPalette();
  trapFocus($('#palette'), '快速跳转');
  inp.focus();
}
function closePalette() { if ($('#palette').hidden) return; $('#palette').hidden = true; releaseFocus($('#palette')); }
function runPalette(i) {
  const it = PAL.items[i];
  if (!it) return;
  closePalette();
  it.run();
}
$('#palette-kbd').textContent = IS_MAC ? '⌘K' : 'Ctrl K';
$('#open-palette').addEventListener('click', openPalette);
$('#palette').addEventListener('mousedown', (e) => { if (e.target.id === 'palette') closePalette(); });
$('#palette-input').addEventListener('input', () => { PAL.i = 0; renderPalette(); });
$('#palette-input').addEventListener('keydown', (e) => {
  if (e.isComposing) return;
  if (e.key === 'ArrowDown') { PAL.i = Math.min(PAL.items.length - 1, PAL.i + 1); renderPalette(); e.preventDefault(); }
  if (e.key === 'ArrowUp') { PAL.i = Math.max(0, PAL.i - 1); renderPalette(); e.preventDefault(); }
  if (e.key === 'Enter') { runPalette(PAL.i); e.preventDefault(); }
});
$('#palette-list').addEventListener('click', (e) => { const b = e.target.closest('.pl-item'); if (b) runPalette(Number(b.dataset.i)); });

/* ---------- 快捷键 ---------- */
function showKeys() {
  const k = (...keys) => `<div class="k">${keys.map((x) => `<kbd>${x}</kbd>`).join('')}</div>`;
  showModal(`<h3>快捷键</h3>
    <div class="keys-table">
      <h4>哪里都能用</h4>
      ${k(IS_MAC ? '⌘' : 'Ctrl', 'K')}<div>快速跳转：页面、作品、动作，或者直接搜选题</div>
      ${k('1', '…', '9')}<div>按顶栏的顺序切页面</div>
      ${k('Shift', 'R')}<div>开 / 关录屏模式（给评论者的昵称和头像打码）</div>
      ${k('/')}<div>去选题库，光标放进搜索框</div>
      ${k('?')}<div>打开这张表</div>
      ${k('Esc')}<div>关掉弹窗、收起回复框</div>
      <h4>看板</h4>
      ${k('F')}<div>进入大屏模式（全屏常开，适合挂在电视或副屏上）</div>
      ${k('空格')}<div>大屏模式里：开 / 关画面轮换</div>
      ${k('←', '→')}<div>大屏模式里：换一个画面</div>
      ${k('Esc')}<div>大屏模式里：退出，回到带导航的看板</div>
      <h4>评论页</h4>
      ${k('↓', 'J')}<div>下一条评论</div>
      ${k('↑', 'K')}<div>上一条评论</div>
      ${k('R')}<div>回复选中的这条</div>
      ${k('F')}<div>加进 / 拿出「待跟进」</div>
      ${k('E')}<div>这条作品的评论全部标为已读</div>
      ${k('T')}<div>开 / 关「只看今天」</div>
      ${k(IS_MAC ? '⌘' : 'Ctrl', '回车')}<div>在回复框里：发送（还会再弹一次确认）</div>
    </div>
    <div class="modal-actions"><button type="button" class="btn primary" data-close>知道了</button></div>`);
}
$('#keys-hint-open').addEventListener('click', showKeys);
$('#keys-hint-x').addEventListener('click', () => { store.set('dy_keys_hint', '0'); $('#keys-hint').hidden = true; toast('这条提示收起来了。随时按 ? 看全部快捷键'); });
function setMore(open) {
  $('#c-more-box').hidden = !open;
  $('#c-more').setAttribute('aria-expanded', open ? 'true' : 'false');
  store.set('dy_c_more', open ? '1' : '0');
}
$('#c-more').addEventListener('click', () => setMore($('#c-more-box').hidden));
setMore(store.get('dy_c_more', '0') === '1');
/* 手机底部那条导航：滑到头了就把右边的箭头收起来 */
(() => { const nav = $('.nav'); const mark = () => nav.classList.toggle('end', nav.scrollLeft + nav.clientWidth >= nav.scrollWidth - 8); nav.addEventListener('scroll', mark, { passive: true }); window.addEventListener('resize', mark); mark(); })();
document.addEventListener('keydown', (e) => {
  if (e.isComposing) return;
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); if ($('#palette').hidden) openPalette(); else closePalette(); return; }
  if (e.key === 'Escape') {
    if (!$('#palette').hidden) closePalette();
    else if (!$('#modal').hidden) closeModal();
    else if (!$('#drawer').hidden) closeDrawer();
    return;
  }
  if (mod || e.altKey || overlayOpen()) return;
  const tg = e.target;
  if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.tagName === 'SELECT' || tg.isContentEditable)) return;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (key === '?' || (key === '/' && e.shiftKey)) { showKeys(); e.preventDefault(); return; }
  if (key === '/') { switchTab('research'); setRView('results'); $('#s-q').focus(); e.preventDefault(); return; }
  if (e.shiftKey && key === 'r') { AN.toggleRec(); e.preventDefault(); return; }
  if ('123456789'.includes(key) && key.length === 1) { switchTab(TABS[Number(key) - 1]); return; }
  if (TAB !== 'comments') return;
  if (key === 'j' || key === 'ArrowDown') { moveCur(1); e.preventDefault(); return; }
  if (key === 'k' || key === 'ArrowUp') { moveCur(-1); e.preventDefault(); return; }
  if (key === 'e') { markAllSeen(); return; }
  if (key === 't') { F.today = !F.today; $('#c-today').checked = F.today; renderComments(); return; }
  if (key === 'r' || key === 'f') {
    if (!CUR || !SHOWN.includes(CUR)) { moveCur(1); }
    const el = CUR && cardOf(CUR), c = COMMENTS.find((x) => x.cid === CUR);
    if (!el || !c || c.is_me) return;
    e.preventDefault();
    if (key === 'r') { openComposer(el, c); el.scrollIntoView({ block: 'nearest' }); } else toggleFollow(c, el);
  }
});

window.DY = {
  last: LAST, api, esc, setNum, emo, fmtInt, fmtWan, fmtTime, fmtDay, fmtClock, signed, safeUrl, store, toast,
  state: () => S, tab: () => TAB, rec: REC, sumAuto, autoWorks, workName,
  go: (t) => switchTab(t), openTopic: (name) => openTopic(name), login: () => startLogin(), titles: TITLES,
  nk, tx, goComment: (item, cid, reply) => gotoComment(item, cid, reply),
};
/* 关于：开源许可、第三方声明、源码地址 */
function showAbout() {
  showModal(`<h3>关于 machao-CreatorTool</h3>
    <p class="about">这是一个<b>第三方开源工具</b>，非抖音官方产品，和抖音不存在代理、合作、推荐、担保关系。数据通过你自己安装的抖音 CLI、用你自己的账号获取，只存在你这台电脑上，不收集、不上报。</p>
    <p class="about">许可证：<b>AGPL-3.0</b>。可以免费用、可以改；如果你把它分发出去，或者做成网站、服务给别人用，要按同一许可证公开你改过的完整源码。</p>
    <p class="about">源码：<a href="https://github.com/machao112311/TzFilm-CreatorTool" target="_blank" rel="noopener noreferrer">machao-CreatorTool</a></p>
    <div class="modal-actions"><button type="button" class="btn primary" data-close>知道了</button></div>`);
}
$('#foot-about').addEventListener('click', showAbout);
/* 空状态里的「下一步」按钮 */
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-empty]');
  if (!b) return;
  const a = b.dataset.empty;
  if (a === 'login') startLogin();
  if (a === 'settings') AN.settings();
  if (a === 'setup') AN.setup(true);
  if (a === 'refresh-all') refreshAll();
  if (a === 'refresh-item') $('#c-refresh').click();
  if (a === 'reload-comments') loadComments();
  if (a === 'reset-filter') { resetFilters(); renderComments(); }
  if (a === 'retry-insights') loadInsights(true);
  if (a === 'ins-all') { INS_DAYS = 0; store.set('dy_ins_days', '0'); loadInsights(true); }
  if (a === 'focus-search') { switchTab('research'); setRView('results'); $('#s-q').focus(); }
  if (a === 'focus-vc') { switchTab('research'); setRView('vc'); $('#vc-input').focus(); }
  if (a === 'av-reload') $('#av-reload').click();
  if (a === 'retry-brief') AN.show('brief');
  if (a.startsWith('go:')) switchTab(a.slice(3));
});
document.documentElement.dataset.tab = TAB;

(async function init() {
  await loadState();
  const h = location.hash.replace('#', '');
  if (TABS.includes(h) && h !== 'brief') switchTab(h); else AN.show('brief');
  BOOTED = true;
  setInterval(loadState, 10000);
})();
