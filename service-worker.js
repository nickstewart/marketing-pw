/* Beer tasting service worker.
 *
 * Bump CACHE_VERSION whenever any app file changes. The old cache is then
 * deleted and the new files are downloaded on the next launch.
 *
 * Strategy: network first (with a short timeout) for every app file, falling
 * back to the cache when offline. So even if the version is not bumped,
 * an online phone still picks up edits; the cache is only the offline copy.
 */
const CACHE_VERSION = 'v11-2026-12-21';
const CACHE_NAME = 'beer-tasting-' + CACHE_VERSION;
const NETWORK_TIMEOUT_MS = 3000;

const APP_FILES = [
  '/',
  '/index.html',
  '/styles.css',
  '/app.js',
  '/beers.json',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.all(APP_FILES.map((url) =>
        fetch(fresh(url), { cache: 'no-store' }).then((response) => {
          if (!response.ok) throw new Error('Failed to fetch ' + url);
          return cache.put(url, response);
        })
      )))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key.startsWith('beer-tasting-') && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Page loads (including #/beer/... routes) are all served by index.html.
  const cacheKey = request.mode === 'navigate' ? '/index.html' : url.pathname;
  event.respondWith(networkFirst(url.pathname + url.search, cacheKey));
});

/* GitHub Pages' servers may hand out a copy up to 10 minutes old. A unique
   query string on every request gets the current file instead. */
function fresh(path) {
  return path + (path.indexOf('?') === -1 ? '?' : '&') + '_=' + Date.now();
}

function networkFirst(path, cacheKey) {
  const fromNetwork = fetch(fresh(path), { cache: 'no-store', credentials: 'same-origin' })
    .then((response) => {
      if (response && response.ok) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(cacheKey, copy));
      }
      return response;
    });

  return new Promise((resolve) => {
    let settled = false;
    const useCache = () => caches.match(cacheKey, { ignoreSearch: true }).then((cached) => cached || null);

    const timer = setTimeout(() => {
      useCache().then((cached) => {
        if (cached && !settled) { settled = true; resolve(cached); }
      });
    }, NETWORK_TIMEOUT_MS);

    fromNetwork
      .then((response) => {
        clearTimeout(timer);
        if (!settled) { settled = true; resolve(response); }
      })
      .catch(() => {
        clearTimeout(timer);
        useCache().then((cached) => {
          if (settled) return;
          settled = true;
          resolve(cached || new Response('Offline', { status: 503, statusText: 'Offline' }));
        });
      });
  });
}
