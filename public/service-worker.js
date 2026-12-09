const FALLBACK_BUILD = 12;
const CACHE_PREFIX = 'photochronos-shell-v';
const DATA_CACHE = 'photochronos-data-v1';

const ESSENTIAL_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest'
];

const OPTIONAL_ASSETS = [
  './changelog.js',
  './icon-192.png',
  './icon-512.png'
];

async function resolveShellCacheName() {
  try {
    const res = await fetch('./changelog.js', { cache: 'no-store' });
    if (res.ok) {
      const code = await res.text();
      const match = code.match(/APP_BUILD\s*=\s*(\d+)/);
      if (match) return `${CACHE_PREFIX}${match[1]}`;
    }
  } catch {
    // Segue com o fallback se offline ou indisponível
  }
  return `${CACHE_PREFIX}${FALLBACK_BUILD}`;
}

async function cacheIndividually(cache, urls) {
  await Promise.allSettled(
    urls.map(async url => {
      try {
        const req = new Request(url, { cache: 'reload' });
        const res = await fetch(req);
        if (res.ok) {
          await cache.put(req, res);
        }
      } catch {
        // Ignora falha individual em arquivo opcional para não abortar a instalação
      }
    })
  );
}

self.addEventListener('install', event => {
  event.waitUntil(
    (async () => {
      const shellCacheName = await resolveShellCacheName();
      const cache = await caches.open(shellCacheName);
      await cache.addAll(ESSENTIAL_ASSETS);
      await cacheIndividually(cache, OPTIONAL_ASSETS);
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    (async () => {
      const currentShell = await resolveShellCacheName();
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter(k => k.startsWith(CACHE_PREFIX) && k !== currentShell)
          .map(k => caches.delete(k))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Dados JSON em segundo plano sem bloquear ou disparar alertas
  if (url.pathname.endsWith('.json')) {
    event.respondWith(
      caches.open(DATA_CACHE).then(async cache => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then(res => {
            if (res.ok) cache.put(request, res.clone());
            return res;
          })
          .catch(() => null);
        return cached || (await networkPromise) || new Response('{}', { status: 503 });
      })
    );
    return;
  }

  // Navegação: network-first com fallback para index.html em cache
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(async res => {
          if (res.ok) {
            const shellName = await resolveShellCacheName();
            const cache = await caches.open(shellName);
            cache.put('./index.html', res.clone());
          }
          return res;
        })
        .catch(async () => (await caches.match('./index.html')) || (await caches.match('./')))
    );
    return;
  }

  // Assets estáticos: cache-first com atualização em segundo plano
  event.respondWith(
    caches.match(request).then(cached => {
      const fetched = fetch(request)
        .then(async res => {
          if (res.ok) {
            const shellName = await resolveShellCacheName();
            const cache = await caches.open(shellName);
            cache.put(request, res.clone());
          }
          return res;
        })
        .catch(() => null);
      return cached || fetched;
    })
  );
});
