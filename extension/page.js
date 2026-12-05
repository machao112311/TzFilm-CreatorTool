(() => {
  const channel = 'machao-creator-response';
  const id = value => typeof value === 'string' && /^[0-9]{1,30}$/.test(value) ? value
    : Number.isSafeInteger(value) && value >= 0 ? String(value) : undefined;
  function match(url) {
    try {
      const u = new URL(url, location.href);
      if (u.origin !== location.origin) return null;
      const p = u.pathname.replace(/\/$/, '').toLowerCase();
      if (/\/(work_list|aweme_list|works\/list|work\/list)$/.test(p)) {
        return {kind: 'work_list', cursor: id(u.searchParams.get('cursor')) || '0'};
      }
      if (/\/(user\/info|user_info|account\/info)$/.test(p)) return {kind: 'user/info'};
      if (/\/(overview|data_overview|fans_overview|follower_overview)$/.test(p)) return {kind: 'overview'};
      if (/\/(comment\/list|comment_list|comments\/list)$/.test(p)) {
        const item = id(u.searchParams.get('aweme_id') || u.searchParams.get('item_id') || u.searchParams.get('video_id'));
        if (item) return {kind: 'comment/list', item, cursor: id(u.searchParams.get('cursor')) || '0'};
      }
    } catch (_) { /* ignore non-URL requests */ }
    return null;
  }
  function emit(meta, body) {
    if (body && typeof body === 'object') window.postMessage({channel, ...meta, body}, location.origin);
  }
  // Preserve exact IDs if the site uses numeric JSON literals instead of strings.
  function parse(raw) {
    if (typeof raw !== 'string' || raw.length > 2_000_000) return null;
    return JSON.parse(raw, (key, value, context) => {
      if (/^(uid|aweme_id|item_id|id|cid|cursor)$/.test(key) && typeof value === 'number' &&
          !Number.isSafeInteger(value) && /^[0-9]{1,30}$/.test(context?.source || '')) return context.source;
      return value;
    });
  }
  const fetchPage = window.fetch;
  window.fetch = function (...args) {
    const result = Reflect.apply(fetchPage, this, args);
    result.then(response => {
      const meta = match(response.url);
      if (meta && response.ok) response.clone().text().then(raw => emit(meta, parse(raw))).catch(() => {});
    }).catch(() => {});
    return result;
  };
  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (...args) {
    this.addEventListener('load', () => {
      const meta = match(this.responseURL);
      if (!meta || this.status !== 200) return;
      try {
        if (this.responseType === 'json') emit(meta, this.response);
        else if (!this.responseType || this.responseType === 'text') emit(meta, parse(this.responseText));
      } catch (_) { /* non-JSON response */ }
    }, {once: true});
    return Reflect.apply(send, this, args);
  };
})();
