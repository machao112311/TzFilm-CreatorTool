'use strict';
/* 分析这一半：看板页的下半截（今日要点）、四个分析模块（先估算、再确认、看进度、读报告）、单条视频的评论区分析、设置、录屏模式。
   用到 app.js 里的小工具（api / esc / $ / toast / showModal …）。所有来自评论、标题、AI 的文字都先转义再放进页面。 */
const AN = (() => {
  const pages = ['brief', 'radar', 'bench', 'mine', 'pulse'];
  const KIND = {
    radar: { name: '赛道雷达', lede: '填一个赛道关键词，抓这几天点赞最高的一批视频，看大家都在讲什么、哪里已经挤满了人、哪些话题新而独特、观众在问什么，再给你几个选题。',
      get: ['大家都在讲什么、挤不挤', '新而独特的话题和观众在问的问题', '结合你定位的选题建议'] },
    bench: { name: '对标分析', lede: '选一条或几条对标视频，把它的文字稿和评论区放在一起拆：开头怎么抓人、结构、论点、为什么能火、观众在问什么反对什么，以及你可以怎么做出差异。',
      get: ['开头、结构和论点是怎么搭的', '评论区在问什么、反对什么', '你可以怎么做出差异'] },
    mine: { name: '我的观众', lede: '只用本机已经存下的评论、你的回复和粉丝曲线，看你的观众是谁、最想要什么、反复在问什么（顺手给回复草稿），以及下期可以讲什么。',
      get: ['观众是谁、最想要什么', '反复被问的问题，带回复草稿', '下期可以讲什么'] },
    pulse: { name: '大盘风向', lede: '按一篮子大类关键词，各抽今天点赞最高的一页视频，看大家的注意力在哪、和上一次比有什么变化。这是抽样，不是全站热榜。',
      get: ['各个大类今天在讲什么', '和上一次比变了什么', '哪些值得你跟'] },
  };
  const kindName = (k) => (KIND[k] ? KIND[k].name : k);
  /* 后端存下的报告标题用的还是老名字，显示时换成现在的叫法（接口和导出的 Markdown 不动） */
  const showTitle = (t) => String(t || '').replace(/^我的账号/, '我的观众').replace(/^注意力雷达/, '大盘风向');
  const ST = { live: [], recent: [], reports: {}, rid: {}, rep: {}, loading: {}, picks: new Set(), pickNames: {}, timer: null, settings: null, vcList: [], setup: null, asked: false };
  let VC = null;

  const money = (c) => (c == null ? '' : '约 ¥' + (c < 0.01 ? c.toFixed(4) : c.toFixed(2)));
  const usage = (o) => [`抖音接口 ${fmtInt(o.cli_calls)} 次`, o.ai_calls ? `AI ${fmtInt(o.ai_calls)} 次` : '没有用 AI',
    o.ai_calls ? `${fmtInt((o.prompt_tokens || 0) + (o.completion_tokens || 0))} tokens` : '', o.ai_calls ? money(o.cost) : ''].filter(Boolean);
  const metaRow = (parts) => parts.filter(Boolean).map((p) => `<span>${p}</span>`).join('');
  const aiTag = (b) => (b.ai ? '<span class="ai-tag">AI 归纳</span>' : '');

  /* ---------- 一次分析的四步：估算 → 确认 → 运行 → 出报告。每一步都看得见自己走到哪了 ---------- */
  const FLOW = ['估算', '确认', '运行', '出报告'];
  const flowHtml = (at) => `<ol class="flow" aria-label="一次分析的四步">${FLOW.map((n, i) => `<li class="${i < at ? 'done' : i === at ? 'on' : ''}"${i === at ? ' aria-current="step"' : ''}><i>${i < at ? '✓' : i + 1}</i><span>${n}</span></li>`).join('')}</ol>`;
  async function launch(kind, params) {
    const name = esc(kindName(kind));
    showModal(`${flowHtml(0)}<h3>${name}：正在估算这次要用多少</h3>${skel(3)}<div class="modal-actions"><button type="button" class="btn ghost" data-close>先不跑</button></div>`);
    let r;
    try { r = await api('/api/an/estimate', { kind, params }); } catch (e) {
      showModal(`${flowHtml(0)}<h3>现在估不了</h3><p class="note">${esc(e.message)}</p><div class="modal-actions"><button type="button" class="btn primary" data-close>知道了</button></div>`);
      return;
    }
    const e = r.estimate;
    const cost = !e.has_ai ? '不用 AI' : e.cost == null ? fmtInt(e.tokens) + ' tokens' : money(e.cost);
    showModal(`${flowHtml(1)}<h3>${name}：这次大概要用多少</h3>
      <div class="est">
        <div class="d-stat"><div class="v">${fmtInt(e.cli)} 次</div><div class="k">抖音接口</div></div>
        <div class="d-stat"><div class="v">${fmtInt(e.ai)} 次</div><div class="k">AI（DeepSeek）</div></div>
        <div class="d-stat"><div class="v">${esc(cost)}</div><div class="k">${e.has_ai ? '按 DeepSeek 公布的价格估' : '没填 key'}</div></div>
      </div>
      <ul class="est-notes">${(e.cli ? e.notes : ['这次要用的数据本机都有缓存，不会调抖音接口。'].concat(e.notes.filter((n) => !/账号发起|搜索记录|拉一页评论|拉.*评论/.test(n)))).map((n) => `<li>${esc(n)}</li>`).join('')}</ul>
      ${e.has_ai ? `<p class="note">模型：${esc((e.models || []).join('、'))}。会发给 DeepSeek 的：这次用到的视频标题、作者名、文字稿、评论正文、点赞数和关键词，以及设置里的「我的定位」「需小心的品牌」${kind === 'mine' ? '；跑「我的观众」还会发你给作品起的名字和你最近 20 条回复' : ''}。不发评论者的昵称、头像和 ID。</p>`
        : '<p class="note">没填 DeepSeek 的 key：这次只有本机统计，没有 AI 归纳和选题建议。想要的话先点「先不跑」，到设置里填好再来。</p>'}
      <div class="modal-actions"><button type="button" class="btn ghost" data-close>先不跑</button><button type="button" class="btn primary" id="an-go">开始分析</button></div>`);
    $('#an-go').onclick = async (ev) => {
      ev.target.disabled = true;
      ev.target.textContent = '正在开始…';
      try {
        await api('/api/an/start', { kind, params: r.params, confirmed: true });
        closeModal();
        toast('已开始。进度就在这一页，跑完会提醒你', 'accent');
        track();
      } catch (err) { toast(err.message, 'bad'); ev.target.disabled = false; ev.target.textContent = '开始分析'; }
    };
  }
  function toReport(kind) {
    const h = $('#rp-' + kind + ' .rp-head');
    if (h) h.scrollIntoView({ block: 'start', behavior: REDUCE ? 'auto' : 'smooth' });
  }
  async function track() {
    clearTimeout(ST.timer);
    let r;
    try { r = await api('/api/an/tasks'); } catch (_) { ST.timer = setTimeout(track, 3000); return; }
    const before = ST.live.map((t) => t.id);
    ST.live = r.live;
    ST.recent = r.recent;
    const gone = before.filter((id) => !r.live.some((t) => t.id === id));
    for (const id of gone) {
      const t = r.recent.find((x) => x.id === id);
      if (!t) continue;
      if (t.state === 'done') {
        ST.rid[t.kind] = t.report_id;
        await loadReports(t.kind);
        if (TAB === t.kind) { toast(`${kindName(t.kind)}跑完了，报告就在下面`, 'accent'); toReport(t.kind); }
        else toast(`${kindName(t.kind)}跑完了`, 'accent', ['看报告', () => switchTab(t.kind)]);
      }
      if (t.state === 'error') toast(`${kindName(t.kind)}没跑完：${t.err}`, 'bad');
    }
    if (pages.includes(TAB)) TAB === 'brief' ? renderBrief() : renderKind(TAB, true);
    if (r.live.length) ST.timer = setTimeout(track, 1500);
  }
  function taskHtml(kind) {
    const t = ST.live.find((x) => x.kind === kind);
    if (t) {
      const q = t.state === 'queued', n = Math.max(1, t.steps || 1);
      const segs = Array.from({ length: n }, (_, i) => `<i class="${!q && i < t.step - 1 ? 'done' : !q && i === t.step - 1 ? 'on' : ''}"></i>`).join('');
      return `<div class="task run" data-task="${t.id}" role="status">
        ${flowHtml(2)}
        <div class="task-now"><b>${q ? '排队中' : `第 ${t.step} / ${t.steps} 步`}</b><span>${esc(q ? '前面还有一个分析在跑，轮到了会自己开始' : t.label)}</span></div>
        <div class="segs" style="--n:${n}" aria-hidden="true">${segs}</div>
        <div class="task-meta"><div class="rp-meta">${metaRow(usage(t))}</div><span class="spacer"></span><span class="dim">可以先去别的页面，跑完会提醒你</span><button type="button" class="btn ghost sm" data-act="cancel">取消这次分析</button></div></div>`;
    }
    const last = ST.recent.find((x) => x.kind === kind);
    const newest = (ST.reports[kind] || [])[0];
    if (last && last.state === 'error' && (!newest || last.finished > newest.ts)) {
      return `<div class="task err" role="status"><div class="task-now"><b>上一次没跑完</b><span>${esc(last.err || '')}</span></div>
        <div class="task-meta"><div class="rp-meta">${metaRow(usage(last))}</div><span class="spacer"></span><span class="dim">改一下上面的内容，再点「估算并开始」重来</span></div></div>`;
    }
    return '';
  }
  function renderTask(kind) {
    const el = $('#an-task-' + kind);
    if (el) setHTML(el, taskHtml(kind));
  }

  /* ---------- 四个分析页：上面发起，下面看报告 ---------- */
  async function loadReports(kind) {
    ST.loading[kind] = !ST.rep[kind];
    if (ST.loading[kind] && TAB === kind) renderKind(kind, true);
    try { ST.reports[kind] = (await api('/api/an/reports?kind=' + kind)).reports; } catch (_) { ST.reports[kind] = ST.reports[kind] || []; }
    const list = ST.reports[kind];
    if (!list.some((r) => r.id === ST.rid[kind])) ST.rid[kind] = list.length ? list[0].id : null;
    if (ST.rid[kind] && (!ST.rep[kind] || ST.rep[kind].id !== ST.rid[kind])) {
      try { ST.rep[kind] = await api('/api/an/report?id=' + ST.rid[kind]); } catch (_) { ST.rep[kind] = null; }
    }
    if (!ST.rid[kind]) ST.rep[kind] = null;
    ST.loading[kind] = false;
    if (TAB === kind) renderKind(kind, true);
  }
  function formHtml(kind) {
    const go = '<button class="btn primary" type="submit">估算并开始</button>';
    if (kind === 'radar') {
      return `<label class="grow">赛道关键词（可以填几个，用空格或逗号隔开）<input type="text" class="field" name="keywords" maxlength="100" placeholder="比如：AI　或者　AI 工具, AI 副业" autocomplete="off" required></label>
        <label>时间<select name="days"><option value="7">近 7 天</option><option value="1">近 1 天</option></select></label>
        <label>样本<select name="n"><option value="10">10 条</option><option value="20">20 条</option><option value="30" selected>30 条</option><option value="45">45 条</option><option value="60">60 条</option></select></label>
        ${go}`;
    }
    if (kind === 'bench') {
      return `<label class="grow">对标视频（粘贴别人视频的抖音链接或视频 ID，几条就用空格隔开；也可以在下面从选题库里点）<input type="text" class="field" name="links" maxlength="1500" placeholder="https://www.douyin.com/video/7000…" autocomplete="off"></label>
        ${go}`;
    }
    if (kind === 'mine') return `<div class="grow an-ready">不用填东西，直接点右边的按钮。</div>${go}`;
    const basket = (ST.settings && ST.settings.settings.basket) || [];
    return `<div class="grow"><div class="label">现在抽样的大类</div><div class="an-picks">${basket.map((k) => `<span class="chip">${esc(k)}</span>`).join('')}<button type="button" class="chip add" data-act="settings">改关键词</button></div></div>
      ${go}`;
  }
  const reportSkel = () => '<div class="rp-skel" aria-hidden="true"><i class="h"></i><i></i><i class="s"></i><div><b></b><b></b><b></b><b></b></div><i></i><i></i><i class="s"></i></div><span class="sr-only">报告正在加载…</span>';
  function renderKind(kind, keepForm) {
    const el = $('#an-' + kind);
    const list = ST.reports[kind] || [];
    const histRows = list.map((r) => `<div class="li"><button type="button" class="hist-btn ${r.id === ST.rid[kind] ? 'on' : ''}" data-rid="${r.id}"${r.id === ST.rid[kind] ? ' aria-current="true"' : ''}>${esc(showTitle(r.title))}<br><span class="dim">${fmtTime(r.ts)}　${r.ai_calls ? esc(money(r.cost) || 'AI ' + r.ai_calls + ' 次') : '没有用 AI'}</span></button></div>`);
    const cur = list.findIndex((r) => r.id === ST.rid[kind]);
    const hist = cur >= 3 ? histRows.join('') : fold(histRows, 3);   // 正在看的那份排在第 4 位以后时不折，免得找不到
    if (!keepForm || !$('.an-form', el)) {
      el.innerHTML = `<div class="an-top">
          <div class="an-launch">
            <p class="an-lede">${esc(KIND[kind].lede)}</p>
            <form class="an-form" data-kind="${kind}">${formHtml(kind)}</form>
            <div class="an-picks" id="an-picks-${kind}"></div>
            <div id="an-task-${kind}"></div>
          </div>
          <aside class="an-hist"><h2>历史报告</h2><div class="list" id="an-hist-${kind}"></div></aside>
        </div>
        <div class="rp" id="rp-${kind}"></div>`;
    }
    $('#an-hist-' + kind).innerHTML = hist || '<div class="empty">跑过的报告会留在这里，最多 20 份。</div>';
    if (kind === 'bench') renderPicks();
    renderTask(kind);
    const rep = ST.rep[kind], live = ST.live.some((t) => t.kind === kind);
    setHTML($('#rp-' + kind), rep ? reportHtml(rep)
      : ST.loading[kind] ? reportSkel()
      : live ? `<div class="rp-wait"><b>报告出来以后会显示在这里</b>${reportSkel()}</div>`
      : emptyBox(`还没有${kindName(kind)}的报告`, `跑一次能看到：${KIND[kind].get.map(esc).join('；')}。<br>点上面的「估算并开始」，会先告诉你要调几次接口、大概多少钱，你点了「开始分析」才会跑。`));
    emit('dy:report', { kind, rep });
  }
  function renderPicks() {
    const el = $('#an-picks-bench');
    if (!el) return;
    const ideas = (typeof IDEAS !== 'undefined' ? IDEAS : []).filter((i) => i.kind !== 'note');
    const inLib = new Set(ideas.map((i) => i.vid));
    const extra = [...ST.picks].filter((v) => !inLib.has(v));   // 从报告里点「做对标分析」直接带过来的，不在选题库里也要看得见
    const nm = (v, t) => esc((t || ST.pickNames[v] || '视频 ' + v.slice(-6)).slice(0, 18));
    el.innerHTML = (ST.picks.size ? `<span class="chips-label">已选 ${ST.picks.size} 条，点一下取消</span>` : '')
      + extra.map((v) => `<button type="button" class="chip on" data-pick="${esc(v)}" aria-pressed="true">${nm(v)}</button>`).join('')
      + (ideas.length ? `${ST.picks.size ? '' : '<span class="chips-label">也可以从选题库里点</span>'}` + ideas.slice(0, 20).map((i) =>
        `<button type="button" class="chip ${ST.picks.has(i.vid) ? 'on' : ''}" data-pick="${esc(i.vid)}" aria-pressed="${ST.picks.has(i.vid)}" title="${esc(i.title || '')}">${nm(i.vid, i.title)}</button>`).join('') : '');
  }
  function paramsOf(form) {
    const kind = form.dataset.kind, f = new FormData(form);
    if (kind === 'radar') return { keywords: String(f.get('keywords') || ''), days: f.get('days'), n: f.get('n') };
    if (kind === 'bench') return { vids: String(f.get('links') || '').split(/[\s,，]+/).filter(Boolean).concat([...ST.picks]) };
    return {};
  }

  /* ---------- 报告：目录 + 开头的几幕（world.js 搭在 .rp-world 里）+ 正文。一种块一种画法 ---------- */
  function refs(vids, videos) {
    if (!vids || !vids.length) return '';
    return `<div class="rp-refs">${vids.map((v) => `<button type="button" class="ref" data-vid="${esc(v)}" title="跳到下面「来源视频」里的这一条">《${esc(((videos[v] || {}).title || v).replace(/\s+/g, ' ').slice(0, 24))}》</button>`).join('')}</div>`;
  }
  /* 这一块是谁写的：模型归纳的、评论原话、还是本机数出来的。标在每块标题旁边，目录里也带 */
  const SRC = (b) => (b.ai ? ['ai', 'AI 归纳'] : b.t === 'quotes' ? ['raw', '评论原话'] : b.t === 'videos' || b.t === 'note' ? null : ['cnt', '本机数出来的']);
  const srcTag = (b) => { const x = SRC(b); return x ? `<span class="src ${x[0]}">${x[1]}</span>` : ''; };
  /* 一长串只先露出前几条，其余收在「还有 N 条」里（原生 details，键盘和读屏都能用） */
  const fold = (rows, keep) => (rows.length <= keep + 1 ? rows.join('') : rows.slice(0, keep).join('') + `<details class="fold"><summary>还有 ${rows.length - keep} 条，展开看</summary>${rows.slice(keep).join('')}</details>`);
  /* 一大段字先收成 4 行，点「展开」看全 */
  const longText = (t, cls = 'x') => (!t ? '' : t.length > 150 ? `<div class="${cls} clamp">${esc(t)}</div><button type="button" class="link quiet more-btn" data-act="more" aria-expanded="false">展开</button>` : `<div class="${cls}">${esc(t)}</div>`);
  const blockName = (b) => b.title || (b.t === 'lead' ? '结论' : b.t === 'stats' ? '关键数字' : '');
  function blockHtml(b, videos, id) {
    const sec = (inner, cls = '') => `<section class="rp-block t-${b.t} ${b.ai ? 'is-ai' : ''} ${cls}" id="${id}">${inner}</section>`;
    const head = blockName(b) ? `<header class="rp-bh"><h3>${esc(blockName(b))}</h3>${srcTag(b)}</header>` : '';
    const note = b.note ? `<p class="note">${esc(b.note)}</p>` : '';
    const flag = (i) => (i.flag ? `<div class="flag">! ${esc(i.flag)}</div>` : '');
    const num = (n) => `<span class="n">${String(n + 1).padStart(2, '0')}</span>`;
    if (b.t === 'lead') return sec(`${head}<p class="rp-lead ${b.title ? 'small' : ''}">${esc(b.text)}</p>`, b.title ? '' : 'wide');
    if (b.t === 'note') return `<p class="rp-note" id="${id}">${esc(b.text)}</p>`;
    if (b.t === 'stats') {
      return sec(`${head}<div class="rp-stats">${b.items.map((i) => `<div class="d-stat"><div class="v">${esc(i[1])}</div><div class="k">${esc(i[0])}</div>${i[2] ? `<div class="s" title="${esc(i[2])}">${esc(i[2])}</div>` : ''}</div>`).join('')}</div>`, 'wide');
    }
    if (b.t === 'bars') {
      const max = Math.max(1, ...b.rows.map((r) => r.share || 0));
      return sec(`${head}${note}<div class="ins-list">${b.rows.map((r, i) => `<div class="ins-row ${i ? 'plain' : 'lead'}">
        <span class="ins-rank">${String(i + 1).padStart(2, '0')}</span><span class="ins-name" title="${esc(r.name)}">${esc(r.name)}</span>
        <span class="ins-bar"><i style="--w:${((r.share || 0) / max).toFixed(3)}"></i></span><span class="ins-n">${esc(r.n)}<small>${esc((b.unit || '').trim())}</small></span>
        <span class="ins-quote" style="display:block">${r.text ? `<span class="q2">${esc(r.text)}</span><br>` : ''}${esc(r.sub || '')}${refs(r.vids, videos)}</span></div>`).join('')}</div>`);
    }
    if (b.t === 'items') {
      const pct = b.items.length === 1 && !b.ai ? /(\d{1,3})\s*%/.exec(b.items[0].title || '') : null;
      if (pct && Number(pct[1]) <= 100) {
        const i = b.items[0];
        return sec(`${head}${note}<div class="rp-ratio-fig num">${esc(pct[1])}<small>%</small></div>
          <div class="rp-meter" role="img" aria-label="${esc(i.title)}"><i style="--w:${(Number(pct[1]) / 100).toFixed(3)}"></i></div>
          <div class="rp-item"><span class="n"></span><div><div class="t">${esc(i.title)}</div>${i.text ? `<div class="x">${esc(i.text)}</div>` : ''}</div></div>`, 'rp-ratio');
      }
      return sec(`${head}${note}${fold(b.items.map((i, n) => `<div class="rp-item">${num(n)}<div>
        <div class="t">${esc(i.title)}</div>${longText(i.text)}${i.meta ? `<div class="m">${esc(i.meta)}</div>` : ''}${flag(i)}${refs(i.vids, videos)}</div></div>`), 5)}`);
    }
    if (b.t === 'suggest') {
      return sec(`${head}${note}<div class="sug-grid">${b.items.map((i, n) => `<div class="rp-item sug">${num(n)}<div>
        <div class="t">${esc(i.title)}</div>${flag(i)}<dl class="rp-kv">${(i.rows || []).filter((r) => r[1]).map((r) => `<dt>${esc(r[0])}</dt><dd>${esc(r[1])}</dd>`).join('')}</dl></div></div>`).join('')}</div>`, 'wide');
    }
    if (b.t === 'quotes') {
      return sec(`${head}${note}${fold(b.items.map((i) => `<div class="rp-q"><span class="d">${fmtInt(i.digg)} 赞</span><span class="t">${emo(esc(tx(i.text)))}</span></div>`), 6)}`);
    }
    if (b.t === 'faq') {
      return sec(`${head}${note}${fold(b.items.map((i, n) => `<div class="rp-item" data-faq="${n}">${num(n)}<div>
        <div class="t">${esc(i.q)}</div><div class="m">${i.n ? `AI 估计大约 ${fmtInt(i.n)} 人问过` : ''}${(i.examples || []).length ? `　比如「${emo(esc(tx(i.examples[0])))}」` : ''}</div>
        ${i.draft ? `<div class="draft"><span class="src ai">AI 写的回复草稿，事实要自己核对</span>${emo(esc(i.draft))}</div>` : ''}${flag(i)}
        <div class="cmt-actions">${i.draft && i.cid ? '<button type="button" class="btn ghost sm" data-act="use-draft">拿去回复</button>' : ''}${i.draft ? '<button type="button" class="link" data-act="copy-draft">复制草稿</button>' : ''}</div></div></div>`), 4)}`, 'wide');
    }
    if (b.t === 'videos') {
      const saved = typeof savedIds === 'function' ? savedIds() : new Set();
      return sec(`${head}${note}<div class="rv-list">${fold(b.items.map((i, n) => {
        const v = videos[i.vid] || {}, cover = safeUrl(v.cover), link = safeUrl(v.link);
        return `<div class="rv" data-vid="${esc(i.vid)}">${num(n)}
          <div class="pic">${cover ? `<img src="${esc(cover)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ''}</div>
          <div style="min-width:0"><div class="t" title="${esc(v.title || '')}">${esc(v.title || '视频 ' + i.vid.slice(-6))}</div>
            <div class="m">${metaRow([esc(v.author || '未知作者'), v.likes != null ? fmtWan(v.likes) + ' 赞' : '', v.ctime ? fmtDay(v.ctime) : ''])}</div>
            ${i.digest ? `<div class="g" title="${esc(i.digest)}">${esc(i.digest)}</div>` : ''}</div>
          <div class="a"><button type="button" class="link" data-act="save">${saved.has(i.vid) ? '已收藏' : '收藏'}</button><button type="button" class="link" data-act="bench">做对标分析</button><button type="button" class="link" data-act="vc">分析评论区</button>${link ? `<a class="link quiet" href="${esc(link)}" target="_blank" rel="noopener noreferrer">在抖音打开</a>` : ''}</div></div>`;
      }), 6)}</div>`, 'wide');
    }
    return '';
  }
  function reportHtml(rep) {
    const videos = rep.videos || {}, ids = rep.blocks.map((b, i) => `rp${rep.id}-${i}`);
    const toc = rep.blocks.map((b, i) => {
      if (!blockName(b) || b.t === 'note') return '';
      const x = SRC(b);
      return `<button type="button" class="toc-i" data-toc="${ids[i]}"><span>${esc(blockName(b))}</span>${x && x[0] === 'ai' ? '<small>AI</small>' : ''}</button>`;
    }).join('');
    return `<div class="rp-head"><div><h2>${esc(showTitle(rep.title))}</h2><div class="rp-meta">${metaRow([fmtTime(rep.ts), ...usage(rep), rep.models ? esc(rep.models) : ''])}</div></div>
        <div class="rp-tools"><button type="button" class="btn ghost sm" data-act="rp-export">导出 Markdown</button><button type="button" class="btn ghost sm" data-act="rp-del">删掉这份</button></div></div>
      <div class="rp-world" id="rpw-${rep.id}"></div>
      <div class="rp-body">
        <nav class="rp-toc" aria-label="这份报告的目录"><h4>目录</h4>${toc}<p class="note">带「AI」的是模型归纳的，其余是评论原话或本机数出来的。</p></nav>
        <div class="rp-main">${rep.blocks.map((b, i) => blockHtml(b, videos, ids[i])).join('')}</div>
      </div>`;
  }
  async function exportMd(path, title) {
    let r;
    try { r = await api(path); } catch (e) { toast(e.message, 'bad'); return; }
    showModal(`<h3>${esc(title)}</h3><div class="dim">可以整段发给你常用的 AI 助手，做更深的总结。</div><div class="textbox">${esc(r.markdown)}</div>
      <div class="modal-actions"><button type="button" class="btn ghost" id="ex-copy">复制全文</button><button type="button" class="btn ghost" data-close>关闭</button><button type="button" class="btn primary" id="ex-dl">下载 .md 文件</button></div>`, { wide: true });
    $('#ex-copy').onclick = async () => { try { await navigator.clipboard.writeText(r.markdown); toast('已复制'); } catch (_) { toast('复制失败，手动选中复制吧', 'bad'); } };
    $('#ex-dl').onclick = () => {
      const url = URL.createObjectURL(new Blob([r.markdown], { type: 'text/markdown;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url; a.download = r.filename || '报告.md';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    };
  }

  /* ---------- 看板页的下半截：上面是实时看板（world.js 搭），下面是「今日要点」：四种分析各自最近一份报告 ---------- */
  async function renderBrief() {
    const el = $('#brief-root');
    if (!el._h) el.innerHTML = skel(4);
    let b;
    try { b = await api('/api/brief'); } catch (e) { el._h = ''; el.innerHTML = emptyBox('报告要点没拿到', esc(e.message), [['再试一次', 'retry-brief']]); return; }
    if (TAB !== 'brief') return;
    const q = S ? sumAuto('unanswered') : 0, n = S ? sumAuto('new') : 0, f = S ? S.followups.length : 0;
    const has = b.reports.filter((r) => r.report);
    const hello = q ? `有 <em>${fmtInt(q)}</em> 个提问等你回` : '评论区的提问都回完了';
    const tail = has.length ? `，手上有 ${has.length} 份分析报告可以看。` : '。还没有分析报告，先跑一次赛道雷达看看。';
    const su = ST.setup, left = su && !su.done ? ['cli', 'login'].filter((k) => !su.steps[k]).length : 0;
    const cards = b.reports.map((r) => {
      const live = b.live.find((t) => t.kind === r.kind), rep = r.report, name = esc(kindName(r.kind));
      const acts = `<div class="acts"><button type="button" class="btn ghost sm" data-go="${r.kind}">${rep ? '看完整报告' : '去跑一次'}</button>${live ? `<span class="dim" role="status">正在跑：${esc(live.label)}</span>` : ''}</div>`;
      if (!rep) return `<article class="brief-card none"><h3>${name}</h3><p class="note">${esc(KIND[r.kind].lede)}</p>${acts}</article>`;
      return `<article class="brief-card"><h3>${name}<span class="ai-tag">${fmtTime(rep.ts)}</span></h3>
        ${rep.lead ? `<p class="lead">${rep.suggestions.length ? '<span class="src ai">AI 归纳</span>' : ''}${esc(rep.lead)}</p>` : `<p class="note">${esc(showTitle(rep.title))}</p>`}
        ${rep.suggestions.length ? `<div class="label">AI 建议的选题</div><ul>${rep.suggestions.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`
          : rep.points.length ? `<div class="label">${esc(rep.points_title)}</div><ul>${rep.points.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
        ${acts}</article>`;
    }).join('');
    /* 一份报告都还没有：别让人对着空页面发愣，直接说先做哪三件事 */
    const start = has.length ? '' : `<div class="start"><h3>第一次用，先做这三件事</h3><ol>
        <li><b>跑一次赛道雷达</b><span>填你的赛道关键词，看最近大家都在讲什么。会先告诉你要花多少。</span><button type="button" class="btn ghost sm" data-go="radar">去赛道雷达</button></li>
        <li><b>看看评论区</b><span>提问和新评论都在评论页。回复要点两次才会发出去。</span><button type="button" class="btn ghost sm" data-go="comments">去评论</button></li>
        <li><b>${b.ai_ready ? '写一段「我的定位」' : '填 DeepSeek 的 key（可选）'}</b><span>${b.ai_ready ? '你是做什么内容的、讲给谁听。选题建议会按它来给。' : '填了才有 AI 归纳和选题建议；不填只有本机统计。'}</span><button type="button" class="btn ghost sm" data-act="settings">打开设置</button></li></ol></div>`;
    setHTML(el, `${left ? `<div class="banner"><span>还有 ${left} 步没配好，现在拿不到数据。</span><button type="button" class="btn primary sm" data-act="setup">继续配置</button></div>` : ''}<div class="brief-hero"><div class="brief-hello">${hello}${tail}</div></div>
      <div class="todo">
        <button type="button" class="stat stat-link" data-go="overview"><div class="label">粉丝</div><div class="stat-value">${S && S.followers.current != null ? fmtInt(S.followers.current) : '—'}</div><div class="stat-sub">${S && S.followers.today != null ? '今天 ' + (S.followers.today === 0 ? '持平' : signed(S.followers.today)) : '今天的变化还在攒'}</div></button>
        <button type="button" class="stat stat-link" data-todo="unreplied"><div class="label">待回复提问</div><div class="stat-value ${q ? 'hot' : ''}">${fmtInt(q)}</div><div class="stat-sub">最近 ${S ? S.recent_n : 5} 条作品，已去掉疑似批量</div></button>
        <button type="button" class="stat stat-link" data-todo="new"><div class="label">新评论</div><div class="stat-value">${fmtInt(n)}</div><div class="stat-sub">自上次查看</div></button>
        <button type="button" class="stat stat-link" data-todo="follow"><div class="label">待跟进</div><div class="stat-value">${fmtInt(f)}</div><div class="stat-sub">你标过要回头处理的评论</div></button>
      </div>
      <section class="points" id="brief-points" aria-labelledby="points-h">
        <header class="points-head"><h2 id="points-h">今日要点</h2>
          <p class="note">${b.ai_ready ? '四种分析各自最近的一份报告。每次开跑前都会先告诉你要花多少。' : '还没填 DeepSeek 的 key：分析只有本机统计，没有 AI 归纳和选题建议。<button type="button" class="link" data-act="settings">去设置里填</button>'}</p></header>
        ${start}<div class="brief-grid">${cards}</div>
      </section>`);
    emit('dy:brief', { brief: b, q, n, f, reports: has.length, setup: su || null });
  }

  /* ---------- 单条视频的评论区分析（抽屉） ---------- */
  async function openVc(meta, fresh) {
    VC = { vid: meta.id || '', set: 'general', tab: 'q', filter: null, data: null, busy: false };
    DRAWER = null;
    showDrawer(`<h3>${esc(meta.title || '评论区分析')}</h3><p class="note">正在准备…</p>`);
    try {
      const r = await api('/api/analysis/start', { ...meta, fresh: !!fresh });
      VC.vid = r.vid;
    } catch (e) {
      $('#drawer-body').innerHTML = `<h3>${esc(meta.title || '评论区分析')}</h3><p>${esc(e.message)}</p>`;
      if (meta.id) { VC.vid = meta.id; pollVc(true); }
      return;
    }
    pollVc();
  }
  async function pollVc(quiet) {
    const vc = VC;
    if (!vc) return;
    let r;
    try { r = await api(`/api/analysis?id=${vc.vid}&set=${vc.set}`); } catch (e) { if (!quiet && VC === vc) $('#drawer-body').innerHTML = `<h3>评论区分析</h3><p>${esc(e.message)}</p>`; return; }
    if (VC !== vc) return;
    const j = r.job;
    if (j && (j.state === 'queued' || j.state === 'running')) {
      const goal = Math.min(j.cap, j.total || j.cap);
      $('#drawer-body').innerHTML = `<h3>${esc((r.snapshot && r.snapshot.title) || '评论区分析')}</h3>
        <div class="task" style="margin-top:24px"><div class="task-row"><b>正在拉评论</b><span>第 ${j.page} 页，已经拿到 ${fmtInt(j.fetched)} 条${j.total ? `（评论区共 ${fmtInt(j.total)} 条，只拉最热的 ${j.cap} 条）` : ''}</span></div>
        <div class="prog"><i style="--w:${Math.max(0.04, j.fetched / goal).toFixed(3)}"></i></div><div class="dim">每页大约 3 秒。这段时间自动刷新会给它让路。</div></div>`;
      setTimeout(pollVc, 1000);
      return;
    }
    if (!r.snapshot) { $('#drawer-body').innerHTML = `<h3>评论区分析</h3><p>${esc((j && j.err) || '没拿到评论')}</p>`; return; }
    if (j && j.state === 'error') toast('重新拉取没成功：' + j.err, 'bad');
    vc.data = r;
    renderVc();
    loadIdeas();
  }
  function vcComments() {
    const a = VC.data.analysis, f = VC.filter;
    if (f && f.type === 'topic') return a.comments.filter((c) => c.topics.includes(f.value));
    if (f && f.type === 'word') return a.comments.filter((c) => c.text.toLowerCase().includes(f.value));
    return VC.tab === 'q' ? a.questions : VC.tab === 'top' ? a.top : a.comments;
  }
  function aiHtml(r) {
    const ai = r.ai, pv = r.ai_preview || {};
    if (!ai) {
      if (!r.ai_ready) return '<p class="note">想让 AI 再归纳一遍、给几条选题建议？先到设置里填 DeepSeek 的 key（可选）。<button type="button" class="link" data-act="settings">打开设置</button></p>';
      return `<div class="task"><div class="task-row"><b>AI 总结</b><span>让 DeepSeek 读一遍最热的 ${fmtInt(pv.sent)} 条评论，归纳关心点、争议和选题建议。</span></div>
        <div class="dim">会发给 DeepSeek 的：视频标题、评论正文、点赞数，以及设置里的「我的定位」「需小心的品牌」；不发评论者的昵称、头像和 ID。${pv.est_cost != null ? money(pv.est_cost) + '。' : ''}</div>
        <div><button type="button" class="btn primary sm" data-act="ai">${VC.busy ? '正在总结…' : 'AI 总结'}</button></div></div>`;
    }
    const x = ai.result;
    return `<p class="vc-sum">${esc(x.conclusion)}</p>
      ${x.concerns.map((c) => `<div class="concern"><div class="t">${esc(c.topic)}${c.share != null ? `<span class="ai-tag" style="margin:0">AI 估计约 ${c.share}%</span>` : ''}</div>
        ${c.want ? `<div class="w">想要的是：${esc(c.want)}</div>` : ''}${c.quotes.map((q) => `<q>${emo(esc(tx(q.text)))}${q.exact ? '' : '<span class="ai-tag">AI 转述，不是原话</span>'}</q>`).join('')}</div>`).join('')}
      ${x.questions.length ? `<div class="label" style="margin-top:20px">大家在问</div>${x.questions.map((t) => `<div class="rp-q" style="grid-template-columns:1fr"><span class="t">${esc(t)}</span></div>`).join('')}` : ''}
      ${x.disputes.length ? `<div class="label" style="margin-top:20px">争议点</div>${x.disputes.map((t) => `<div class="rp-q" style="grid-template-columns:1fr"><span class="t">${esc(t)}</span></div>`).join('')}` : ''}
      ${x.suggestions.length ? `<div class="label" style="margin-top:20px">给你的选题建议（AI 建议，拿来参考）</div>${x.suggestions.map((t, n) => `<div class="rp-item"><span class="n">${String(n + 1).padStart(2, '0')}</span><div><div class="t">${esc(t.title)}</div>${t.why ? `<div class="x">${esc(t.why)}</div>` : ''}</div></div>`).join('')}` : ''}
      <div class="rp-meta" style="margin-top:16px">${metaRow([esc(ai.model), fmtTime(ai.ts), `读了 ${fmtInt(ai.sent)} 条评论`, `${fmtInt(ai.prompt_tokens + ai.completion_tokens)} tokens`, money(ai.cost)])}<button type="button" class="link quiet" data-act="ai-again">${VC.busy ? '正在总结…' : '重新总结'}</button></div>`;
  }
  function renderVc() {
    const r = VC.data, s = r.snapshot, a = r.analysis, f = VC.filter;
    const link = safeUrl(s.link), max = Math.max(1, ...a.topics.map((t) => t.n));
    const list = vcComments();
    const words = f ? (f.type === 'word' ? [f.value] : ((a.topics.find((t) => t.name === f.value) || {}).words || [])) : [];
    $('#drawer-body').innerHTML = `<h3>${esc(s.title || '视频 ' + r.vid.slice(-6))}</h3>
      <div class="rp-meta">${metaRow([s.author ? esc(s.author) : '', s.likes != null ? fmtWan(s.likes) + ' 赞' : '', `${fmtTime(s.ts)}拉的`, `最热的 ${fmtInt(s.fetched)} 条${s.total != null ? `，评论区共 ${fmtInt(s.total)} 条` : ''}`])}${link ? `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer">在抖音打开</a>` : ''}</div>
      ${s.note ? `<p class="flag">${esc(s.note)}</p>` : ''}
      <div class="vc-tools"><div class="seg" id="vc-set"><button type="button" data-s="general" class="${VC.set === 'general' ? 'on' : ''}">通用视角</button><button type="button" data-s="mine" class="${VC.set === 'mine' ? 'on' : ''}">用我的关心点看</button></div><span class="spacer"></span>
        <button type="button" class="link" data-act="bench">做对标分析</button><button type="button" class="link" data-act="export">导出 Markdown</button>${s.title ? '' : '<button type="button" class="link" data-act="rename">起个名字</button>'}<button type="button" class="link quiet" data-act="again">重新拉评论</button></div>
      <p class="vc-sum">${esc(a.summary)}</p>
      <div class="d-stats"><div class="d-stat"><div class="v">${fmtInt(a.n)}</div><div class="k">条有内容的评论</div></div><div class="d-stat"><div class="v">${fmtInt(a.people)}</div><div class="k">个人</div></div>
        <div class="d-stat"><div class="v">${fmtInt(a.questions_n)}</div><div class="k">条提问</div></div><div class="d-stat"><div class="v">${fmtInt(a.untagged)}</div><div class="k">条没归进主题</div></div></div>
      <p class="note">上面的数字都是本机数出来的。已去掉 ${fmtInt(a.skipped.emoji)} 条纯表情、${fmtInt(a.skipped.batchy)} 条疑似批量${a.skipped.author ? `、${fmtInt(a.skipped.author)} 条作者自己的` : ''}。</p>
      <div class="d-sec">AI 总结${r.ai ? '<span class="note">DeepSeek 写的，占比是它估的</span>' : ''}</div><div id="vc-ai">${aiHtml(r)}</div>
      <div class="d-sec">大家在聊什么<span class="note">按关键词粗分，一条评论可能算进两类。点一行看对应的评论</span></div>
      <div class="ins-list">${a.topics.map((t, i) => `<button type="button" class="ins-row ${i ? 'plain' : 'lead'}" data-topic="${esc(t.name)}"><span class="ins-rank">${String(i + 1).padStart(2, '0')}</span><span class="ins-name">${esc(t.name)}</span>
        <span class="ins-bar"><i style="--w:${(t.n / max).toFixed(3)}"></i></span><span class="ins-n">${fmtInt(t.n)}<small>条</small></span>
        <span class="ins-quote"><span class="q">「${emo(esc(tx(t.top.text.replace(/\s+/g, ' ').slice(0, 50))))}」</span><span class="num">占 ${t.share}%，其中提问 ${t.questions} 条</span></span></button>`).join('') || '<div class="empty">没有哪个主题特别集中</div>'}</div>
      <div class="d-sec">高频词<span class="note">作者名和标题里本来就有的词不算。点一个看哪些评论提到</span></div>
      <div class="words">${a.words.map((w) => `<button type="button" class="chip ${f && f.type === 'word' && f.value === w.w ? 'on' : ''}" data-word="${esc(w.w)}">${esc(w.w)}<span class="cnt">${w.n}</span></button>`).join('') || '<span class="dim">评论太少，没统计出高频词</span>'}</div>
      <div class="d-sec" id="vc-list-head">${f ? `${f.type === 'topic' ? '主题' : '提到'}「${esc(f.value)}」的评论<span class="note">${fmtInt(list.length)} 条</span><button type="button" class="link" data-act="clear">看全部</button>`
        : `<div class="seg" id="vc-tab"><button type="button" data-t="q" class="${VC.tab === 'q' ? 'on' : ''}">大家在问<span class="cnt">${a.questions.length}</span></button><button type="button" data-t="top" class="${VC.tab === 'top' ? 'on' : ''}">高赞<span class="cnt">${a.top.length}</span></button><button type="button" data-t="all" class="${VC.tab === 'all' ? 'on' : ''}">全部<span class="cnt">${a.comments.length}</span></button></div>`}</div>
      <div>${list.slice(0, 300).map((c) => `<div class="dc plain"><div><div class="cmt-meta"><span class="nick">${esc(nk(c.nick))}</span><span class="dim">${fmtTime(c.ctime)}</span><span class="dim num">${fmtInt(c.digg)} 赞</span>${c.is_q ? '<span class="tag q">提问</span>' : ''}</div>
        <div class="cmt-text">${hilite(tx(c.text), words)}</div></div></div>`).join('') || '<div class="empty">没有评论</div>'}</div>`;
  }
  async function runAi(fresh) {
    if (!VC || VC.busy) return;
    const vc = VC;
    vc.busy = true;
    $('#vc-ai').innerHTML = aiHtml(vc.data);
    try {
      const r = await api('/api/analysis/ai', { id: vc.vid, fresh: !!fresh });
      vc.data.ai = r.ai;
      toast(r.cached ? '用的是上次存下的总结' : 'AI 总结好了');
    } catch (e) { toast(e.message, 'bad'); }
    vc.busy = false;
    if (VC === vc) $('#vc-ai').innerHTML = aiHtml(vc.data);
  }
  $('#drawer-body').addEventListener('click', async (e) => {
    if (!VC || !VC.data) return;
    const t = e.target;
    const set = t.closest('#vc-set button'), tab = t.closest('#vc-tab button'), topic = t.closest('[data-topic]'), word = t.closest('[data-word]'), act = t.closest('[data-act]');
    if (set) { VC.set = set.dataset.s; VC.filter = null; pollVc(); return; }
    if (tab) { VC.tab = tab.dataset.t; renderVc(); return; }
    if (topic || word) {
      VC.filter = topic ? { type: 'topic', value: topic.dataset.topic } : { type: 'word', value: word.dataset.word };
      renderVc();
      $('#vc-list-head').scrollIntoView({ block: 'start', behavior: REDUCE ? 'auto' : 'smooth' });
      return;
    }
    if (!act) return;
    const a = act.dataset.act, s = VC.data.snapshot;
    if (a === 'clear') { VC.filter = null; renderVc(); }
    if (a === 'ai') runAi(false);
    if (a === 'ai-again') runAi(true);
    if (a === 'settings') { closeDrawer(); settings(); }
    if (a === 'export') exportMd(`/api/analysis/export?id=${VC.vid}&set=${VC.set}`, '导出评论区分析');
    if (a === 'again') openVc({ id: VC.vid, title: s.title, author: s.author, link: s.link, likes: s.likes }, true);
    if (a === 'bench') { const v = VC.vid; closeDrawer(); benchWith([v]); }
    if (a === 'rename') {
      const vid = VC.vid;
      showModal(`<h3>给这条视频起个名字</h3><p class="note">粘链接分析的视频拿不到标题，起一个你认得出的。</p><input class="field" id="vc-name" maxlength="80">
        <div class="modal-actions"><button type="button" class="btn ghost" data-close>取消</button><button type="button" class="btn primary" id="vc-name-save">保存</button></div>`);
      $('#vc-name').focus();
      $('#vc-name-save').onclick = async () => { await api('/api/analysis/title', { id: vid, title: $('#vc-name').value }); closeModal(); pollVc(); };
    }
  });
  function setVcList(list) {
    ST.vcList = list;
    $('#vc-n').textContent = list.length;
    $('#vc-list').innerHTML = list.length ? '<div class="panel">' + list.map((v) => `<div class="li" data-vid="${esc(v.vid)}"><div class="li-main">
        <div class="idea-title">${esc(v.title || '视频 ' + v.vid.slice(-6))}</div>
        <div class="res-meta" style="margin-top:4px">${metaRow([esc(v.author || ''), `${fmtTime(v.ts)}分析的`, `${fmtInt(v.n)} 条有内容的评论`])}</div>
        <div class="idea-brief">${v.top.map((t) => esc(t.name) + ' ' + t.share + '%').join('，') || '没有明显集中的主题'}</div></div>
        <div class="li-actions"><button type="button" class="link" data-act="open">看分析</button><button type="button" class="link danger" data-act="del">删掉</button></div></div>`).join('') + '</div>'
      : emptyBox('还没分析过别人的评论区', '在上面粘一个视频链接；或者在搜索结果、选题库里点「分析评论区」。每条视频拉最热的 300 条评论，大约 20 秒。', [['粘链接', 'focus-vc']]);
  }
  $('#vc-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = $('#vc-input').value.trim();
    if (v) openVc({ input: v });
  });
  $('#vc-list').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]'), row = e.target.closest('[data-vid]');
    if (!b || !row) return;
    const v = ST.vcList.find((x) => x.vid === row.dataset.vid);
    if (b.dataset.act === 'open') openVc({ id: v.vid, title: v.title, author: v.author });
    if (b.dataset.act === 'del') { if (!armed(b)) return; try { await api('/api/analysis/delete', { id: v.vid }); toast('已删掉这条视频的评论区分析'); loadIdeas(); } catch (err) { toast(err.message, 'bad'); } }
  });

  /* ---------- 页面上的点击 ---------- */
  document.addEventListener('submit', (e) => {
    const form = e.target.closest('.an-form');
    if (!form) return;
    e.preventDefault();
    launch(form.dataset.kind, paramsOf(form));
  });
  $('main').addEventListener('click', async (e) => {
    const t = e.target;
    if (t.closest('[data-act="settings"]')) { settings(); return; }
    if (t.closest('[data-act="setup"]')) { setup(true); return; }
    if (t.closest('[data-act="login"]')) { startLogin(); return; }
    const toc = t.closest('[data-toc]');
    if (toc) {   // 目录：跳到那一块，并闪一下让人看见落在哪
      const sec = document.getElementById(toc.dataset.toc);
      if (sec) { sec.scrollIntoView({ block: 'start', behavior: REDUCE ? 'auto' : 'smooth' }); sec.classList.remove('flash'); void sec.offsetWidth; sec.classList.add('flash'); }
      return;
    }
    const more = t.closest('[data-act="more"]');
    if (more) {
      const open = more.previousElementSibling.classList.toggle('open');
      more.textContent = open ? '收起' : '展开';
      more.setAttribute('aria-expanded', open ? 'true' : 'false');
      return;
    }
    const go = t.closest('[data-go]'), todo = t.closest('[data-todo]'), pick = t.closest('[data-pick]'), hist = t.closest('[data-rid]');
    if (go) { switchTab(go.dataset.go); return; }
    if (todo) {
      const k = todo.dataset.todo;
      if (k === 'follow') { switchTab('overview'); setTimeout(() => $('#followups').scrollIntoView({ block: 'center' }), 80); } else $(`.stats .stat-link[data-goto="${k}"]`).click();
      return;
    }
    if (pick) { ST.picks.has(pick.dataset.pick) ? ST.picks.delete(pick.dataset.pick) : ST.picks.add(pick.dataset.pick); renderPicks(); return; }
    if (hist) { ST.rid[TAB] = Number(hist.dataset.rid); ST.rep[TAB] = null; loadReports(TAB); return; }
    const act = t.closest('[data-act]');
    const rp = t.closest('.rp'), ref = t.closest('.ref');
    if (ref && rp) {
      const row = $$('.rv', rp).find((x) => x.dataset.vid === ref.dataset.vid);
      if (row) {
        const fd = row.closest('details');
        if (fd) fd.open = true;
        row.scrollIntoView({ block: 'center', behavior: REDUCE ? 'auto' : 'smooth' }); row.classList.remove('flash'); void row.offsetWidth; row.classList.add('flash');
      }
      return;
    }
    if (!act) return;
    const a = act.dataset.act, kind = TAB, rep = ST.rep[kind];
    if (a === 'cancel') {
      if (!armed(act, '再点一次，取消这次分析')) return;
      const box = t.closest('[data-task]');
      try { await api('/api/an/cancel', { id: Number(box.dataset.task) }); toast('已取消，已经花掉的不会退'); } catch (err) { toast(err.message, 'bad'); }
      track();
      return;
    }
    if (!rp || !rep) return;
    if (a === 'rp-export') exportMd('/api/an/report/export?id=' + rep.id, '导出报告');
    if (a === 'rp-del') {
      if (!armed(act, '再点一次，删掉这份报告')) return;
      try { await api('/api/an/report/delete', { id: rep.id }); ST.rep[kind] = null; ST.rid[kind] = null; toast('已删掉这份报告'); loadReports(kind); } catch (err) { toast(err.message, 'bad'); }
      return;
    }
    const rv = t.closest('.rv'), faq = t.closest('[data-faq]');
    if (rv && a === 'vc') { const v = rep.videos[rv.dataset.vid] || {}; openVc({ id: rv.dataset.vid, title: v.title, author: v.author, link: v.link, likes: v.likes }); }
    if (rv && a === 'bench') { const v = rep.videos[rv.dataset.vid] || {}; benchWith([rv.dataset.vid], { [rv.dataset.vid]: v.title }); }
    if (rv && a === 'save') {
      const v = rep.videos[rv.dataset.vid] || {}, on = savedIds().has(rv.dataset.vid);
      try {
        await api('/api/idea', on ? { vid: rv.dataset.vid, remove: true } : { add: { id: rv.dataset.vid, kind: 'video', ...v }, keyword: rep.key || '' });
        await loadIdeas();
        act.textContent = on ? '收藏' : '已收藏';
        if (on) toast('已从选题库拿掉'); else toast('已放进选题库', 'accent', ['去选题库', () => { switchTab('research'); setRView('lib'); }]);
      } catch (err) { toast(err.message, 'bad'); }
    }
    if (faq) {
      const item = rep.blocks.find((b) => b.t === 'faq').items[Number(faq.dataset.faq)];
      if (a === 'copy-draft') { try { await navigator.clipboard.writeText(item.draft); toast('草稿已复制'); } catch (_) { toast('复制失败，手动选中复制吧', 'bad'); } }
      if (a === 'use-draft') { PREFILL = item.draft; toast('草稿已带进回复框。核对一下再发，发出去仍然要点两次'); gotoComment(item.item_id, item.cid, true); }
    }
  });
  function benchWith(vids, names = {}) {
    vids.forEach((v) => ST.picks.add(v));
    Object.assign(ST.pickNames, names);
    switchTab('bench');
    toast('已选上这条视频。点「估算并开始」，会先告诉你要花多少', 'accent');
  }

  /* ---------- 设置 ---------- */
  async function settings() {
    let r;
    try { r = await api('/api/settings'); } catch (e) { toast(e.message, 'bad'); return; }
    ST.settings = r;
    const ai = r.ai, s = r.settings, rec = REC();
    const creator = S?.creator && !S.demo;
    const where = ai.source === 'demo' ? '演示模式：用的是预置的示例结果，不会调 DeepSeek' : ai.source === 'env' ? '来自环境变量 DEEPSEEK_API_KEY' : '存在本机 data/secrets.json';
    const state = ai.configured ? `已设置${rec ? '' : `，末 4 位 ${esc(ai.tail)}`}（${where}）` : '还没设置';
    showModal(`<h3>设置</h3>
      ${creator ? `<div class="set-sec"><h4><label for="set-browser">浏览器路径</label></h4>
        <input class="field" id="set-browser" value="${esc(s.browser_path)}" maxlength="1024" spellcheck="false" placeholder="自动检测 Ego Lite、Edge 或 Chrome">
        <p class="note">设定后请关闭工作台和专用浏览器，再启动。专用窗口不共享日常浏览器的登录，需要单独登录一次。</p></div>` : ''}
      <div class="set-sec"><h4>AI 分析（DeepSeek，可选）</h4>
        <p class="note" style="margin-top:0">不填也能用，只是没有 AI 归纳和选题建议。key 只存在本机，页面上不会再显示出来。发给 DeepSeek 的：分析用到的视频标题、作者名、文字稿、评论正文、点赞数、关键词，以及这里填的「我的定位」「需小心的品牌」；跑「我的观众」时还有你的作品名和最近 20 条回复。不发评论者的昵称、头像和 ID。</p>
        <div class="set-row"><label>状态</label><span id="set-ai-state">${state}</span></div>
        <div class="set-row"><label for="set-key">API key</label><input class="field" id="set-key" type="password" autocomplete="off" spellcheck="false" placeholder="粘贴新的 key（sk- 开头）">
          <button type="button" class="btn ghost sm" id="set-key-save">保存 key</button></div>
        <div class="set-row"><label></label><button type="button" class="btn ghost sm" id="set-test" ${ai.configured ? '' : 'disabled'}>测试连接</button>
          <button type="button" class="btn ghost sm" id="set-clear" ${ai.source === 'file' ? '' : 'disabled'}>清除 key</button>
          <a class="dim" href="https://platform.deepseek.com/api_keys" target="_blank" rel="noopener noreferrer">去 DeepSeek 申请 key</a></div>
        <div class="set-row"><label for="set-fast">逐条提炼用</label><input class="field" id="set-fast" value="${esc(s.model_fast)}" maxlength="60" spellcheck="false"></div>
        <div class="set-row"><label for="set-deep">汇总成报告用</label><input class="field" id="set-deep" value="${esc(s.model_deep)}" maxlength="60" spellcheck="false">
          <label class="chk" style="min-width:0"><input type="checkbox" id="set-think" ${s.deep_thinking ? 'checked' : ''}> 汇总时开深度思考（更慢、更贵）</label></div>
        <p class="note">目前可用的模型：${ai.models.map(esc).join('、')}。</p></div>
      <div class="set-sec"><h4>我的定位</h4><p class="note" style="margin-top:0">所有「给你的选题建议」都会结合这段话。</p>
        <textarea class="field rec-veil" id="set-pos" aria-label="我的定位" maxlength="600" rows="3">${esc(s.positioning)}</textarea></div>
      <div class="set-sec"><h4>需小心的品牌</h4><p class="note" style="margin-top:0">常合作的甲方。建议里不会拉踩它们；涉及时会标一句「注意甲方关系」。用空格或逗号隔开。</p>
        <input class="field rec-veil" id="set-brands" aria-label="需小心的品牌，用空格或逗号隔开" value="${esc(s.brands.join(' '))}" maxlength="400"></div>
      <div class="set-sec" ${creator ? 'hidden' : ''}><h4>大盘风向</h4><p class="note" style="margin-top:0">抽样用的大类关键词，最多 15 个。</p>
        <input class="field" id="set-basket" aria-label="大盘风向抽样的大类关键词，用空格或逗号隔开" value="${esc(s.basket.join(' '))}" maxlength="300">
        <div class="set-row"><label class="chk" style="min-width:0"><input type="checkbox" id="set-daily" ${s.pulse_daily ? 'checked' : ''}> 每天自动跑一次（每次约 ${s.basket.length} 次抖音搜索，会进搜索记录；要填了 key 才会跑）</label></div></div>
      <div class="set-sec"><h4>录屏模式</h4><p class="note" style="margin-top:0">开了以后，评论者的昵称和头像会打码，系统错误、key 的末 4 位等不适合上镜的会藏起来。快捷键 Shift + R。</p>
        <div class="set-row"><label class="chk" style="min-width:0"><input type="checkbox" id="set-rec" ${rec ? 'checked' : ''}> 打开录屏模式</label>
          <label for="set-zoom" style="min-width:0;margin-left:16px">录屏时整体放大</label><select id="set-zoom">${['1', '1.1', '1.25', '1.33'].map((z) => `<option value="${z}" ${store.get('dy_rec_zoom', '1') === z ? 'selected' : ''}>${Math.round(z * 100)}%</option>`).join('')}</select></div></div>
      <p class="note">本工具为第三方工具，非抖音官方产品。使用你自己的创作者中心账号；不收集、不上报任何使用数据。<button type="button" class="link" id="set-setup">重新看一遍首次配置</button></p>
      <div class="modal-actions"><button type="button" class="btn ghost" data-close>关闭</button><button type="button" class="btn primary" id="set-save">保存</button></div>`, { wide: true });
    $('#set-setup').onclick = () => setup(true);
    $$('#modal .rec-veil').forEach((el) => { const show = () => el.classList.add('shown'); el.addEventListener('focus', show); el.addEventListener('pointerdown', show); });   // 录屏模式下这两栏先虚化，点一下（或 Tab 到）才显示
    const call = async (path, body, okMsg) => {
      try { const x = await api(path, body); if (okMsg) toast(typeof okMsg === 'function' ? okMsg(x) : okMsg); return x; } catch (e) { toast(e.message, 'bad'); return null; }
    };
    $('#set-key-save').onclick = async () => {
      const k = $('#set-key').value.trim();
      if (!k) { toast('先粘贴 key'); return; }
      if (await call('/api/settings/ai', { key: k }, 'key 已保存')) settings();
    };
    $('#set-clear').onclick = async (ev) => { if (!armed(ev.target, '再点一次，清除 key')) return; if (await call('/api/settings/ai', { clear: true }, 'key 已清除')) settings(); };
    $('#set-test').onclick = async (ev) => {
      ev.target.disabled = true;
      ev.target.textContent = '测试中…';
      await call('/api/settings/ai/test', {}, (x) => `连上了：${x.model}，${(x.ms / 1000).toFixed(1)} 秒，用了 ${x.tokens} tokens`);
      ev.target.disabled = false;
      ev.target.textContent = '测试连接';
    };
    $('#set-rec').onchange = (ev) => setRec(ev.target.checked);
    $('#set-zoom').onchange = (ev) => { store.set('dy_rec_zoom', ev.target.value); applyRec(); };
    $('#set-save').onclick = async () => {
      const x = await call('/api/settings/save', { ...($('#set-browser') ? { browser_path: $('#set-browser').value } : {}),
        positioning: $('#set-pos').value, brands: $('#set-brands').value, basket: $('#set-basket').value,
        model_fast: $('#set-fast').value, model_deep: $('#set-deep').value, deep_thinking: $('#set-think').checked, pulse_daily: $('#set-daily').checked }, '设置已保存');
      if (x) { ST.settings = { ...r, settings: x.settings, ai: x.ai }; closeModal(); if (TAB === 'pulse') renderKind('pulse'); }
    };
  }
  $('#btn-settings').addEventListener('click', settings);

  /* ---------- 首次运行引导：装 CLI → 扫码登录 → 填 key（可跳过）→ 写定位（可跳过） ---------- */
  async function setup(force) {
    if (S?.creator && !S.demo) {
      if (force) startLogin();
      return;
    }
    let r;
    try { r = await api('/api/setup'); } catch (_) { return; }
    ST.setup = r;
    if (TAB === 'brief') renderBrief();
    if (!force && (r.done || ST.asked || store.get('dy_setup_later', '') === new Date().toDateString())) return;
    ST.asked = true;
    let os = store.get('dy_setup_os', '') || (IS_MAC ? 'mac' : /Win/.test(navigator.platform || '') ? 'win' : r.platform);
    const draw = () => {
      const s = r.steps, ok = '<span class="tag ok">✓ 好了</span>', todo = '<span class="tag warn">还没弄</span>', opt = '<span class="tag">可以跳过</span>';
      const cliBody = s.cli
        ? `<div class="x">已经装好${r.cli_version ? '，版本 ' + esc(r.cli_version) : ''}。</div>`
        : `<div class="x">工作台的数据都通过它拿。只从抖音公布的渠道安装：下面是安装指南里的原样命令，本工具不附带、也不托管任何安装文件。</div>
          <div class="acts"><div class="seg" id="su-os"><button type="button" data-os="mac" class="${os === 'mac' ? 'on' : ''}">macOS / Linux（终端）</button><button type="button" data-os="win" class="${os === 'win' ? 'on' : ''}">Windows（PowerShell）</button></div></div>
          <div class="textbox" id="su-cmd">${esc(r.install[os])}</div>
          <div class="acts"><button type="button" class="btn ghost sm" id="su-copy">复制命令</button><a href="${esc(r.guide)}" target="_blank" rel="noopener noreferrer">打开安装指南</a><button type="button" class="btn primary sm" id="su-check">装好了，重新检测</button></div>`;
      const loginBody = s.login
        ? '<div class="x">已经登录。</div>'
        : `<div class="x">用你自己的抖音账号登录，登录信息由 CLI 存在你电脑上。</div><div class="acts"><button type="button" class="btn ${s.cli ? 'primary' : 'ghost'} sm" id="su-login" ${s.cli ? '' : 'disabled'}>扫码登录</button>${s.cli ? '' : '<span class="dim">先装好 CLI</span>'}</div>`;
      showModal(`<h3>${r.done ? '首次配置' : '先把这几样配好'}</h3>
        <p class="note" style="margin-top:0">前两步配好才有数据；后两步不弄也能用，随时可以在「设置」里补。</p>
        <div class="step"><span class="n">01</span><div><div class="t">装抖音开放 CLI${s.cli ? ok : todo}</div>${cliBody}</div></div>
        <div class="step"><span class="n">02</span><div><div class="t">用抖音扫码登录${s.login ? ok : todo}</div>${loginBody}</div></div>
        <div class="step"><span class="n">03</span><div><div class="t">填 DeepSeek 的 key${s.key ? ok : opt}</div>
          <div class="x">${s.key ? '已经填了。' : '填了才有 AI 归纳和选题建议；不填只有本机统计。key 只存在你电脑上。'}</div>${s.key ? '' : '<div class="acts"><button type="button" class="btn ghost sm" data-su="settings">去设置里填</button></div>'}</div></div>
        <div class="step"><span class="n">04</span><div><div class="t">写一段「我的定位」${s.positioning ? ok : opt}</div>
          <div class="x">${s.positioning ? '已经写了。' : '你是做什么内容的、讲给谁听。写了以后，选题建议会按它来给。'}</div>${s.positioning ? '' : '<div class="acts"><button type="button" class="btn ghost sm" data-su="settings">去设置里写</button></div>'}</div></div>
        <div class="modal-actions"><button type="button" class="btn ${r.done ? 'primary' : 'ghost'}" id="su-later">${r.done ? '好了' : '以后再说'}</button></div>`, { wide: true });
      const on = (sel, fn) => { const el = $(sel); if (el) el.onclick = fn; };
      on('#su-later', () => { store.set('dy_setup_later', new Date().toDateString()); closeModal(); });
      on('#su-copy', async () => { try { await navigator.clipboard.writeText(r.install[os]); toast('命令已复制，粘到终端里运行'); } catch (_) { toast('复制失败，手动选中复制吧', 'bad'); } });
      on('#su-check', async () => {
        try { r = await api('/api/setup'); ST.setup = r; } catch (e) { toast(e.message, 'bad'); return; }
        toast(r.steps.cli ? '找到 CLI 了' : '还是没找到。装完后新开一个终端窗口再试，或者重启看板');
        draw();
        loadState();
      });
      on('#su-login', () => { closeModal(); startLogin(); });
      $$('#su-os button').forEach((b) => { b.onclick = () => { os = b.dataset.os; store.set('dy_setup_os', os); draw(); }; });
      $$('#modal [data-su="settings"]').forEach((b) => { b.onclick = () => settings(); });
    };
    draw();
  }

  /* ---------- 录屏模式 ---------- */
  function applyRec() {
    const on = REC();
    document.documentElement.style.zoom = on && store.get('dy_rec_zoom', '1') !== '1' ? store.get('dy_rec_zoom', '1') : '';
    $('#rec-chip').hidden = !on;
    const b = $('#btn-rec');
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.title = on ? '录屏模式开着：评论者的昵称和头像已打码。点一下或按 Shift + R 关掉' : '录屏模式（Shift + R）：给评论者的昵称和头像打码';
    window.dispatchEvent(new Event('resize'));
  }
  function setRec(on) {
    if (on) document.documentElement.dataset.rec = '1'; else delete document.documentElement.dataset.rec;
    store.set('dy_rec', on ? '1' : '0');
    applyRec();
    if (S) { renderHeader(); if (TAB === 'overview') renderOverview(); if (TAB === 'comments') renderComments(); }
    if (pages.includes(TAB)) show(TAB);
    if (VC && VC.data && !$('#drawer').hidden) renderVc();
    toast(on ? '录屏模式已打开：评论者的昵称和头像已打码' : '录屏模式已关');
  }
  const toggleRec = () => setRec(!REC());
  $('#btn-rec').addEventListener('click', toggleRec);
  document.addEventListener('click', (e) => { if (e.target.classList && e.target.classList.contains('qr')) e.target.classList.add('shown'); });
  if (store.get('dy_rec', '0') === '1') document.documentElement.dataset.rec = '1';
  applyRec();

  function show(t) {
    if (t === 'brief') { renderBrief(); track(); if (!ST.setup) setup(); return; }
    if (!ST.settings) api('/api/settings').then((r) => { ST.settings = r; if (TAB === 'pulse') renderKind('pulse'); }).catch(() => {});
    renderKind(t, true);
    loadReports(t);
    if (t === 'bench' && typeof loadIdeas === 'function') loadIdeas().then(renderPicks);
    track();
  }
  return { pages, show, openVc, benchWith, settings, setup, toggleRec, setVcList, drawerClosed: () => { VC = null; } };
})();
