// The browser only lets the narrator use more than one processor core on a page that is closed off from every other site.
// A page says so in the headers it is sent with. GitHub Pages can't send any, so this adds them on the way in.
addEventListener('install', () => skipWaiting());
addEventListener('activate', (event) => event.waitUntil(clients.claim()));
addEventListener('fetch', (event) => {
  const { request } = event;
  if (new URL(request.url).origin !== location.origin || (request.cache === 'only-if-cached' && request.mode !== 'same-origin')) return;
  event.respondWith(fetch(request).then((answer) => {
    if (answer.status === 0 || answer.type === 'opaqueredirect') return answer;
    const headers = new Headers(answer.headers);
    headers.set('Cross-Origin-Opener-Policy', 'same-origin');
    headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
    headers.set('Cross-Origin-Resource-Policy', 'same-origin');
    return new Response([204, 205, 304].includes(answer.status) ? null : answer.body, { status: answer.status, statusText: answer.statusText, headers });
  }));
});
