/* Offline support: serve the app from cache, refresh it in the background.
   Sync traffic (Firestore, sign-in) always goes straight to the network. */
const CACHE = 'mytasks-v6';
const FILES = ['./', 'index.html', 'app.js', 'docx.js', 'sync.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png'];
const CACHED_HOSTS = [self.location.host, 'www.gstatic.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'no-cache' }))))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || !CACHED_HOSTS.includes(url.host)) return;
  if (url.host === 'www.gstatic.com' && !url.pathname.startsWith('/firebasejs/')) return;
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    const fresh = url.host === self.location.host ? new Request(e.request, { cache: 'no-cache' }) : e.request;
    const net = fetch(fresh).then(r => { if (r.ok || r.type === 'opaque') c.put(e.request, r.clone()); return r; }).catch(() => hit);
    return hit || net;
  }));
});
