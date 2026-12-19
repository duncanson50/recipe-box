// Lets the app open even with no signal (say, in a kitchen with bad Wi-Fi).
// It always tries the network first, so updates show up as soon as you're online.
const CACHE = 'recipe-box-v13';
const FILES = ['./', './index.html', './store.js', './vendor/supabase.js', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys =>
    Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const sameSite = new URL(e.request.url).origin === location.origin;
  // For the app's own files, check with the server every time instead of using
  // the browser's short-term copy, so a new version shows up on the next open.
  e.respondWith(
    fetch(e.request, sameSite ? { cache: 'no-cache' } : undefined)
      .then(res => {
        if (res.ok && sameSite) {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});
