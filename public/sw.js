/* Shop System offline shell cache.
 *
 * Cache strategies:
 *  - Navigations (request.mode === 'navigate'): network first, fall back to
 *    cached index.html when offline. A new deploy always reaches the shop.
 *  - /assets/ (Vite-hashed filenames): cache first — a new build means a new
 *    filename, so cached assets never go stale.
 *  - Everything else: stale-while-revalidate — serve cached copy now, refresh
 *    in the background.
 */
const CACHE = 'shop-v4';
const CORE = ['index.html', 'manifest.webmanifest'];

function isNavigation(request) {
  return request.mode === 'navigate';
}

function isAsset(request) {
  return request.url.startsWith(self.location.origin + '/assets/');
}

async function networkFirst(request) {
  try {
    const res = await fetch(request);
    if (res.ok) {
      const cache = await caches.open(CACHE);
      cache.put(request, res.clone()).catch(() => undefined);
    }
    return res;
  } catch {
    const cached = await caches.match('index.html');
    if (cached) return cached;
    throw new Error('offline');
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  try {
    const res = await fetch(request);
    if (res.ok) {
      const cache = await caches.open(CACHE);
      cache.put(request, res.clone()).catch(() => undefined);
    }
    return res;
  } catch {
    return cached || new Response('Not cached and offline', { status: 504 });
  }
}

async function staleWhileRevalidate(request) {
  const cached = await caches.match(request);
  const fetchPromise = fetch(request).then((res) => {
    if (res.ok) {
      const cache = caches.open(CACHE).then((cache) => cache.put(request, res.clone()));
      cache.catch(() => undefined);
    }
    return res;
  });
  return cached || fetchPromise;
}

self.addEventListener('install', (event) => {
  // Cache each core file separately so one missing file cannot cancel the lot.
  event.waitUntil(
    caches.open(CACHE).then((cache) => {
      const promises = CORE.map((url) =>
        cache.add(url).catch((err) => {
          console.warn('[SellPilot SW] install cache failed for', url, err);
        }),
      );
      return Promise.all(promises);
    }),
  );
  // No self.skipWaiting() here — the app tells us when to activate via message.
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))),
    ).then(() => self.clients.claim()),
  );
});

// Let the app force activation: postMessage({ type: 'SKIP_WAITING' }).
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  // Never cache /api/ — private data must not be stored on shared devices.
  if (new URL(request.url).pathname.startsWith('/api/')) return;
  // Never cache phone CDN images or fonts — they live in IndexedDB via the app layer.
  if (/images\.unsplash\.com|fonts\.g/.test(request.url)) return;

  if (isNavigation(request)) {
    event.respondWith(networkFirst(request));
  } else if (isAsset(request)) {
    event.respondWith(cacheFirst(request));
  } else {
    event.respondWith(staleWhileRevalidate(request));
  }
});
