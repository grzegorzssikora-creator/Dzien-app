// W pamięci telefonu jest tylko ekran „Brak internetu”, bez danych z grafiku.
const C = 'grafik-1';
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(['offline.html', 'style.css']))); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const css = new URL(e.request.url).pathname === '/style.css';
  if (e.request.mode === 'navigate' || css) e.respondWith(fetch(e.request).catch(() => caches.match(css ? 'style.css' : 'offline.html')));
});
self.addEventListener('push', e => { const d = e.data.json(); e.waitUntil(self.registration.showNotification(d.title || 'Grafik', { body: d.text, icon: 'icon.png', badge: 'icon.png', data: d.tab })); });
self.addEventListener('notificationclick', e => {
  e.notification.close(); const url = '/#' + (e.notification.data || 'grafik');
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(l => l[0] ? l[0].navigate(url).then(c => c.focus()) : self.clients.openWindow(url)));
});
