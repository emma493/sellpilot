/* SellPilot offline shell cache — zero-network execution after first load. */
const CACHE = 'sellpilot-v1';
const CORE = ['.', 'index.html', 'manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(CORE).catch(() => undefined)).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  // Never cache phone CDN images here — they live in IndexedDB via the app layer.
  if (/images\.unsplash\.com|fonts\.g/.test(request.url)) return;
  event.respondWith(
    caches.match(request).then(
      (hit) =>
        hit ??
        fetch(request).then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy).catch(() => undefined));
          return res;
        }).catch(() => caches.match('index.html')),
    ),
  );
});
