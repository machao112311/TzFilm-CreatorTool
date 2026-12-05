(() => {
  const session = crypto.randomUUID();
  const relay = message => chrome.runtime.sendMessage({...message, session, page: location.pathname}).catch(() => {});
  const count = value => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value : typeof value === 'string' && /^[0-9]{1,18}$/.test(value) ? value : undefined;
  const text = (value, limit) => typeof value === 'string' ? value.slice(0, limit) : undefined;
  const id = value => typeof value === 'string' && /^[0-9]{1,30}$/.test(value) ? value
    : Number.isSafeInteger(value) && value >= 0 ? String(value) : undefined;
  function project(kind, body) {
    if (!body || typeof body !== 'object' || ![undefined, null, 0, '0'].includes(body.status_code)) return;
    const d = body.data && typeof body.data === 'object' ? body.data : body;
    if (kind === 'work_list') {
      const rows = [d.work_list, body.aweme_list, d.aweme_list, body.items, body.work_list, d.items].find(Array.isArray);
      if (!rows) return;
      return {items: rows.slice(0, 20).map(w => ({
        id: id(w?.aweme_id ?? w?.item_id ?? w?.id), desc: text(w?.desc ?? w?.title, 200),
        create_time: count(w?.create_time ?? w?.public_time),
        statistics: {play_count: count(w?.statistics?.play_count),
          digg_count: count(w?.statistics?.digg_count), comment_count: count(w?.statistics?.comment_count)}
      }))};
    }
    if (kind === 'user/info') {
      const u = d.user_info || d.user || d;
      const uid = id(u.uid) || text(u.sec_uid, 160) || text(u.open_id, 160);
      if (!uid) return;
      return {user_info: {uid, nickname: text(u.nickname ?? u.name, 200), signature: text(u.signature, 500),
        follower_count: count(u.follower_count), following_count: count(u.following_count),
        total_favorited: count(u.total_favorited), aweme_count: count(u.aweme_count)}};
    }
    if (kind === 'overview') return {follower_count: count(d.follower_count)};
    if (kind === 'comment/list' && Array.isArray(d.comments)) return {
      comments: d.comments.slice(0, 50).map(c => ({
        cid: id(c?.cid), text: text(c?.text, 2000), digg_count: count(c?.digg_count),
        create_time: count(c?.create_time), user: {nickname: text(c?.user?.nickname, 200),
          sec_uid: text(c?.user?.sec_uid, 160)}
      })), total: count(d.total), cursor: id(d.cursor), has_more: [1, true, '1'].includes(d.has_more)
    };
  }
  window.addEventListener('message', event => {
    if (event.source !== window || event.origin !== location.origin || event.data?.channel !== 'machao-creator-response') return;
    const {kind, item, cursor, body} = event.data;
    const data = project(kind, body);
    if (data) relay({kind, item: id(item), cursor: id(cursor), data});
  });
  function heartbeat() {
    const shown = e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
    const visible = selector => [...document.querySelectorAll(selector)].some(shown);
    const login = /login|passport/.test(location.pathname)
      || visible('img[class*="qr"], [class*="qrcode"] img, [class*="qrcode"] canvas, iframe[src*="passport"]');
    const signedIn = visible('button[class*="douyin-creator-master-button"], #douyin-creator-master-side-upload-wrap button');
    const grab = (s, label) => (s.match(new RegExp(label + '\\s*[:：]?\\s*([\\d,.]+\\s*[万亿]?)')) || [])[1]?.trim();
    const works = location.pathname === '/creator-micro/content/manage'
      ? [...document.querySelectorAll("[class*='info-title-text'], [class*='info-title-operation']")].filter(shown).slice(0, 20).map(el => {
        const card = el.closest("[class*='video-card']") || el.parentElement;
        const link = [...card.querySelectorAll('a[href]')].find(a => /(^|\.)douyin\.com$/.test(a.hostname) && /^\/(video|note)\/\d+$/.test(a.pathname));
        const body = card.innerText || '';
        return {id: card.dataset.awemeId || card.dataset.itemId || link?.pathname.split('/')[2],
          desc: el.innerText.trim().slice(0, 200), statistics: {play_count: grab(body, '播放'),
            digg_count: grab(body, '点赞'), comment_count: grab(body, '评论')}};
      }).filter(w => /^[0-9]{1,30}$/.test(w.id)) : [];
    relay({kind: 'heartbeat', data: {logged_in: login ? false : signedIn ? true : null,
      followers: location.pathname === '/creator-micro/home'
        ? grab((document.body?.innerText || '').slice(0, 3000), '粉丝(?:数)?') : undefined,
      works}});
  }
  heartbeat();
  window.addEventListener('load', heartbeat, {once: true});
  setInterval(heartbeat, 15_000);
})();
