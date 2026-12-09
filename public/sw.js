// Caches only the app shell so the PWA opens fast and offline. API responses (your health data)
// are never cached by the service worker.
const VERSION = 'voyageur-0.10.10';
// The server fills this in with the current build's address prefix.
const BASE = '';
const SHELL = ['/', '/manifest.webmanifest', '/icon.svg', '/icons/forest.svg',
  ...['styles.css', 'app.js', 'axes.js', 'activities.js', 'route.js', 'map.js', 'insights.js', 'places.js', 'log.js', 'phone.js', 'home.js', 'kinds.js', 'analysis.js', 'tracks.js', 'social.js', 'feed.js', 'plan.js', 'photos.js', 'shoes.js', 'range.js', 'scores.js', 'skeleton.js', 'wellbeing.js', 'nutrition.js', 'areas.js', 'notifications.js', 'more.js', 'history.js', 'icons.js', 'progress.js', 'friends.js', 'wrapped.js', 'apple-health.js', 'apple-worker.js', 'week-strip.js', 'load-cards.js', 'explain.js', 'share-card.js', 'rings.js', 'trends.js', 'guard.js', 'day-auto.js', 'monitor.js'].map((f) => `${BASE}/${f}`)];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) return; // network only
  const isPage = e.request.mode === 'navigate';
  // Network first, falling back to the cached shell.
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok && (isPage || SHELL.includes(url.pathname))) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(isPage ? '/' : e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(isPage ? '/' : e.request)),
  );
});

// Reminders.
self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data.json(); } catch { /* a bare nudge */ }
  e.waitUntil(self.registration.showNotification(m.title || 'Voyageur', { body: m.body || '', icon: `${BASE}/icon.svg` }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((list) => (list[0] ? list[0].focus() : self.clients.openWindow('/'))));
});
