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

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(cache => cache.addAll(ESSENTIAL_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(k => k.startsWith(CACHE_PREFIX) && k !== SHELL_CACHE)
          .map(k => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});
