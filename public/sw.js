// CodeNoJutsu service worker: makes the site installable and usable offline.
const VERSION = 'cnj-v14';
const CORE = [
  '/', '/about', '/work', '/team', '/contact', '/offline',
  '/styles.css', '/script.js', '/manifest.webmanifest',
  '/assets/logo-dark.webp', '/assets/logo-light.webp', '/assets/favicon.png', '/assets/icon-192.png',
  '/assets/felduf.webp', '/assets/wearjesu.webp', '/assets/rhema.webp',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  // Never cache the API or the admin area.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/admin')) return;

  if (req.mode === 'navigate') {
    // Pages: network first so updates show straight away, cache as a fallback.
    e.respondWith(
      fetch(req)
        .then((res) => { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); return res; })
        .catch(() => caches.match(req).then((r) => r || caches.match('/offline'))),
    );
    return;
  }
  // Assets: cache first, refresh in the background.
  e.respondWith(
    caches.match(req).then((cached) => {
      const fresh = fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
        return res;
      }).catch(() => cached);
      return cached || fresh;
    }),
  );
});
