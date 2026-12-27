// Keeps the game playable offline, and keeps map tiles you have already driven through.
const V = 'kayseri-v3', TILES = 'kayseri-tiles';
const FILES = ['./', './index.html', './main.js', './world.js', './car.js', './traffic.js', './sky.js', './audio.js', './geo.js', './landmarks.js', './textures.js', './post.js', './vendor.js', './roads.json', './buildings.json', './pois.json', './ndvi.png', './car.glb', './manifest.webmanifest', './icon-180.png', './icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== V && n !== TILES).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET') return;
  if (u.pathname.endsWith('.pbf')) e.respondWith(caches.open(TILES).then(async c => { const m = await c.match(e.request); if (m) return m; const r = await fetch(e.request); if (r.ok) { c.put(e.request, r.clone()); c.keys().then(k => k.length > 300 && c.delete(k[0])); } return r; }));
  else if (u.origin === location.origin) e.respondWith(fetch(e.request).then(r => { if (r.ok) { const k = r.clone(); caches.open(V).then(c => c.put(e.request, k)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true }))); // newest version when online, saved copy when not
});
