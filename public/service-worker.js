/* Service worker scoped to the GitHub Pages repository path. */
try {
  importScripts('../changelog.js');
} catch {
  try {
    importScripts('./changelog.js');
  } catch {}
}

const BUILD = globalThis.PHOTOCHRONOS_CHANGELOG?.build ?? 11;
const VERSION = `photochronos-shell-v${BUILD}`;
const SCOPE_URL = new URL('./', self.registration.scope);
const SHELL = [
  new URL('./', SCOPE_URL).href,
  new URL('manifest.json', SCOPE_URL).href,
  new URL('changelog.js', SCOPE_URL).href
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(VERSION)
      .then(cache => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys =>
        Promise.all(
          keys
            .filter(key => (key.startsWith('photo-organizer-') || key.startsWith('photochronos-shell-')) && key !== VERSION)
            .map(key => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(SCOPE_URL.href)) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(response => {
          const copy = response.clone();
          caches.open(VERSION).then(cache => cache.put(new URL('./', SCOPE_URL).href, copy));
          return response;
        })
        .catch(async () => (await caches.match(new URL('./', SCOPE_URL).href)) || Response.error())
    );
    return;
  }

  // Cache only same-origin app resources; never cache user-selected photos or blob URLs.
  if (
    url.pathname.includes('/assets/') ||
    url.pathname.endsWith('/manifest.json') ||
    url.pathname.endsWith('/changelog.js') ||
    url.pathname.includes('/icons/')
  ) {
    event.respondWith(
      caches.match(request).then(
        cached =>
          cached ||
          fetch(request).then(response => {
            if (response.ok) caches.open(VERSION).then(cache => cache.put(request, response.clone()));
            return response;
          })
      )
    );
  }
});
