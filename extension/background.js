chrome.runtime.onMessage.addListener((message, sender, respond) => {
  const origin = 'https://creator.douyin.com';
  if (sender.frameId !== 0 || sender.origin !== origin || !sender.url?.startsWith(origin + '/')) return;
  if (!['heartbeat', 'user/info', 'work_list', 'comment/list', 'overview'].includes(message?.kind)) return;
  const body = JSON.stringify(message);
  if (new TextEncoder().encode(body).length > 512 * 1024) return;
  const options = {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body,
    credentials: 'omit', redirect: 'error',
  };
  fetch('http://127.0.0.1:8790/api/creator/ingest', options)
    .catch(() => fetch('http://localhost:8790/api/creator/ingest', options))
    .then(r => respond({ok: r.ok})).catch(() => respond({ok: false}));
  return true;
});
