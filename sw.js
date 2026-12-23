// Immer zuerst aus dem Netz, offline aus dem Zwischenspeicher. Vereinsdaten werden nicht gespeichert.
const CACHE = 'dsg-7';
const FILES = ['./', 'css/app.css', 'js/app.js', 'js/admin.js', 'js/api.js', 'js/config.js', 'js/util.js', 'js/board.js', 'js/push.js', 'js/regeln.js', 'fonts/dm-sans.woff2', 'fonts/lora.woff2', 'fonts/kalam.woff2', 'icons/icon-192.png', 'icons/logo-hell.png', 'manifest.webmanifest'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('dsg-') && x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || /\/(rest|auth|functions)\/v1\//.test(u.pathname)) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => {
    if (r.ok) { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || (e.request.mode === 'navigate' ? caches.match('./') : Response.error()))));
});
self.addEventListener('push', e => {
  let m = {}; try { m = e.data.json(); } catch { /* ohne Inhalt */ }
  e.waitUntil(self.registration.showNotification(m.title || 'Dart-Schützen Gomaringen', { body: m.body || '', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', lang: 'de', data: { url: m.url || '#/start' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data.url, self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(async w => {
    const c = w.find(x => x.url.startsWith(self.registration.scope));
    if (!c) return self.clients.openWindow(url);
    await c.focus(); c.postMessage({ open: e.notification.data.url });
  }));
});
