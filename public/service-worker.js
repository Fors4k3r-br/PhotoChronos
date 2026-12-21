const SHELL_CACHE = 'photochronos-shell-v74';
const ASSET_CACHE = 'photochronos-assets-v74';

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
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(SHELL_CACHE);
        await cache.add(`${BASE_PATH}index.html`);
      } catch {}
      await self.skipWaiting();
    })()
  );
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
            cache.put(`${BASE_PATH}index.html`, fresh.clone()).catch(() => {});
          }
          return fresh;
        } catch {
          const cached = await caches.match(req);
          if (cached) return cached;
          if (req.mode === 'navigate') {
            const shellFallback =
              (await caches.match(`${BASE_PATH}index.html`)) ||
              (await caches.match(BASE_PATH));
            if (shellFallback) return shellFallback;
          }
          throw new Error('Offline e sem cache disponível para o recurso solicitado.');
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
