// Praca bez internetu: najpierw sieć (żeby zawsze była najnowsza wersja), a bez sieci kopia z pamięci.
const CACHE = 'dzien-v41';
const FILES = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './premium/host.js?v=41', './vendor/xlsx-0.20.3.min.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x))))); self.clients.claim(); });
const downloads = new Map();
const downloadPrefix = new URL('./__pobierz-trasowke__/', self.registration.scope).href;
self.addEventListener('message', event => {
  const {type, ticket, file} = event.data || {};
  if (type !== 'dzien-workbook' || typeof ticket !== 'string' || !/^[a-f0-9-]{36}$/.test(ticket) ||
      !(file instanceof Blob) || !file.size || !event.ports[0]) return;
  for (const [key, item] of downloads) {
    if (item.expires < Date.now()) downloads.delete(key);
  }
  downloads.set(downloadPrefix + ticket, {file, expires: Date.now() + 10 * 60000});
  event.ports[0].postMessage({url: downloadPrefix + ticket});
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method === 'GET' && u.href.startsWith(downloadPrefix)) {
    const item = downloads.get(u.href);
    e.respondWith(item && item.expires >= Date.now() ? new Response(item.file, {headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="Trasowka-Dzien.xlsx"',
      'Cache-Control': 'no-store'
    }}) : new Response('Przygotuj trasówkę ponownie w Kontaktach Premium Plus.', {status: 404}));
    return;
  }
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.endsWith('version.txt')) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); } return r; }).catch(() => caches.match(e.request).then(r => r || (e.request.mode === 'navigate' ? caches.match('./index.html') : Response.error()))));
});
