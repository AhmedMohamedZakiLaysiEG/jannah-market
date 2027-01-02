const CACHE = 'jannah-market-v98';
const CORE = ['./', './index.html', './manifest.webmanifest', './logo.png', './icon-192.png', './icon-512.png', './apple-touch-icon.png', './fonts/cairo-400-arabic.woff2', './fonts/cairo-400-latin.woff2', './fonts/cairo-700-arabic.woff2', './fonts/cairo-700-latin.woff2', './fonts/cairo-800-arabic.woff2', './fonts/cairo-800-latin.woff2', './fonts/cairo-900-arabic.woff2', './fonts/cairo-900-latin.woff2'];
self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(CORE);
    // تخزين مسبق لحزم التطبيق (الرئيسية + الكسولة من خريطة تبعيات Vite) حتى يقلع أول تشغيل دون اتصال
    try {
      const html = await (await fetch('./index.html')).text();
      const found = new Set([...html.matchAll(/(?:src|href)="(\.\/?assets\/[^"]+\.(?:js|css))"/g)].map((m) => m[1]));
      for (const u of [...found].filter((x) => x.endsWith('.js'))) {
        try {
          const js = await (await fetch(u)).text();
          for (const m of js.matchAll(/assets\/[\w.-]+\.(?:js|css)/g)) found.add('./' + m[0]);
        } catch { /* تخزين جزئي مقبول */ }
      }
      await Promise.allSettled([...found].map((u) => c.add(u)));
    } catch { /* النواة كافية كحد أدنى */ }
    await self.skipWaiting();
  })());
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
      const hit = await caches.match(e.request, { ignoreVary: true });
      if (hit) return hit;
      if (e.request.mode === 'navigate') {
        const idx = await caches.match('./index.html', { ignoreVary: true });
        if (idx) return idx;
      }
      return new Response('Offline', { status: 504 });
    })
  );
});
