const CACHE_NAME = 'gas-relocation-app-v21';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './js/glass-dock-kit.js',
  './js/auth-session.js',
  './js/gate-block.js',
  './js/change-tracker-block.js',
  './js/project-block.js',
  './js/tapping-block.js',
  './js/tapping-ui.js',
  './js/calendar-block.js',
  './js/calendar-ui.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/bg-glass.webp',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

// Network-first so GitHub Pages updates appear immediately, falling back to cache offline
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});
