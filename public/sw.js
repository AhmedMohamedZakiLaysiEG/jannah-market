const CACHE = 'jannah-market-v87';
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './index.html', './manifest.webmanifest', './logo.png', './icon-192.png', './icon-512.png', './apple-touch-icon.png', './fonts/cairo-400-arabic.woff2', './fonts/cairo-400-latin.woff2', './fonts/cairo-700-arabic.woff2', './fonts/cairo-700-latin.woff2', './fonts/cairo-800-arabic.woff2', './fonts/cairo-800-latin.woff2', './fonts/cairo-900-arabic.woff2', './fonts/cairo-900-latin.woff2'])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url);
  if (u.pathname.endsWith('.apk') || u.pathname.includes('/api/')) return;
  e.respondWith(
    fetch(e.request).then((res) => {
      if (res.ok && u.origin === self.location.origin && !/\.(mp3|wav|ogg|m4a|mp4)$/i.test(u.pathname)) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
      }
      return res;
    }).catch(async () => {
      const hit = await caches.match(e.request);
      if (hit) return hit;
      if (e.request.mode === 'navigate') {
        const idx = await caches.match('./index.html');
        if (idx) return idx;
      }
      return new Response('Offline', { status: 504 });
    })
  );
});
