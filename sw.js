// Praca bez internetu: najpierw sieć (żeby zawsze była najnowsza wersja), a bez sieci kopia z pamięci.
const CACHE = 'dzien-v45';
const FILES = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './premium/host.js?v=45', './vendor/xlsx-0.20.3.min.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x))))); self.clients.claim(); });
const downloadPrefix = new URL('./__pobierz-trasowke__/', self.registration.scope).href;
self.addEventListener('message', event => {
  const {type, ticket, file} = event.data || {};
  const port = event.ports[0];
  if (type !== 'dzien-workbook' || typeof ticket !== 'string' || !/^[a-f0-9-]{36}$/.test(ticket) ||
      !(file instanceof Blob) || !file.size || !port) return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    for (const request of await cache.keys()) {
      if (!request.url.startsWith(downloadPrefix)) continue;
      const response = await cache.match(request);
      if (Number(response?.headers.get('X-Dzien-Expires')) < Date.now()) await cache.delete(request);
    }
    const url = downloadPrefix + ticket;
    const zip = file.type === 'application/zip';
    await cache.put(url, new Response(file, {headers: {
      'Content-Type': zip ? 'application/zip' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': zip ? 'attachment; filename="Kontakty-Premium-Plus-caly-projekt.zip"' :
        'attachment; filename="Trasowka-Dzien.xlsx"',
      'Cache-Control': 'no-store',
      'X-Dzien-Expires': String(Date.now() + 10 * 60000)
    }}));
    port.postMessage({url});
  })().catch(() => port.postMessage({url:''})));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method === 'GET' && u.href.startsWith(downloadPrefix)) {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const response = await cache.match(e.request);
      if (response && Number(response.headers.get('X-Dzien-Expires')) >= Date.now()) return response;
      await cache.delete(e.request);
      return new Response('Przygotuj trasówkę ponownie w Kontaktach Premium Plus.', {status:404});
    })());
    return;
  }
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.endsWith('version.txt')) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); } return r; }).catch(() => caches.match(e.request).then(r => r || (e.request.mode === 'navigate' ? caches.match('./index.html') : Response.error()))));
});
