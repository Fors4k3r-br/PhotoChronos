const SHELL_CACHE = 'photochronos-shell';
const ASSET_CACHE = 'photochronos-assets';

const SCOPE = new URL(self.registration.scope);
const BASE_PATH = SCOPE.pathname.endsWith('/') ? SCOPE.pathname : `${SCOPE.pathname}/`;

function isNetworkFirstPath(pathname) {
  return (
    pathname === BASE_PATH ||
    pathname === `${BASE_PATH}index.html` ||
    pathname === `${BASE_PATH}changelog.js` ||
    pathname === `${BASE_PATH}service-worker.js` ||
    pathname.endsWith('/index.html') ||
    pathname.endsWith('/changelog.js') ||
    pathname.endsWith('/service-worker.js')
  );
}

function isCacheableAsset(url) {
  if (url.origin !== self.location.origin) return false;
  if (!url.pathname.startsWith(BASE_PATH)) return false;
  if (isNetworkFirstPath(url.pathname)) return false;
  return /\.(?:js|css|svg|png|jpg|jpeg|webp|ico|woff2?|wasm)$/i.test(url.pathname);
}

self.addEventListener('install', event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter(k => k !== SHELL_CACHE && k !== ASSET_CACHE)
          .map(k => caches.delete(k))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate' || isNetworkFirstPath(url.pathname)) {
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(new Request(req, { cache: 'no-store' }));
          if (fresh && fresh.ok && req.mode === 'navigate') {
            const cache = await caches.open(SHELL_CACHE);
            cache.put(req, fresh.clone()).catch(() => {});
          }
          return fresh;
        } catch {
          const cached = await caches.match(req);
          if (cached) return cached;
          throw new Error('Offline e sem cache disponível para a página inicial.');
        }
      })()
    );
    return;
  }

  if (isCacheableAsset(url)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(ASSET_CACHE);
        const cached = await cache.match(req);
        if (cached) return cached;
        const resp = await fetch(req);
        if (resp && resp.ok) {
          cache.put(req, resp.clone()).catch(() => {});
        }
        return resp;
      })()
    );
  }
});
