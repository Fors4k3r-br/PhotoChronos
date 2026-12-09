import { APP_VERSION, APP_BUILD } from './changelog.js';

const CACHE_PREFIX = 'photochronos-shell-v';
const SHELL_CACHE = `${CACHE_PREFIX}${APP_BUILD ?? APP_VERSION}`;
const DATA_CACHE = 'photochronos-data-v1';

const ESSENTIAL_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './changelog.js'
];

const OPTIONAL_ASSETS = [
  './icon-192.png',
  './icon-512.png'
];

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
        // Ignora falha individual em recurso opcional para não abortar a instalação
      }
    })
  );
}

self.addEventListener('install', event => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      await cache.addAll(ESSENTIAL_ASSETS);
      await cacheIndividually(cache, OPTIONAL_ASSETS);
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
          .filter(k => k.startsWith(CACHE_PREFIX) && k !== SHELL_CACHE)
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
            const cache = await caches.open(SHELL_CACHE);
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
            const cache = await caches.open(SHELL_CACHE);
            cache.put(request, res.clone());
          }
          return res;
        })
        .catch(() => null);
      return cached || fetched;
    })
  );
});
