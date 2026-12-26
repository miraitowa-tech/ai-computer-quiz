/* Offline cache: precache app shell, stale-while-revalidate same-origin GETs. */
var CACHE = 'quiz-v152.2.32';
var SHELL = [
  './', 'english.html', 'listening.html',
  'assets/enhance.css?v=152.2.12', 'assets/enhance.js?v=152.2.31',
  'assets/pet-games.css?v=152.2.14', 'assets/fish-icons.js?v=152', 'assets/game-sfx.js?v=152', 'assets/pet-games.js?v=152.2.31',
  'assets/think-emoji.js?v=95', 'assets/ach-icons.js', 'assets/food-icons.js', 'assets/plate-icon.js',
  'assets/data/english-data.js', 'assets/data/listening-data.js?v=152.2.31',
  'manifest.webmanifest', 'icon.svg'
];
self.addEventListener('install', function (e) {
  /* cache each shell file independently so one failure cannot
     abort the whole install (and retry on every visit) */
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.all(SHELL.map(function (u) { return c.add(u).catch(function () {}); }));
  }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; })
      .map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  var url = new URL(e.request.url);
  if (url.origin !== location.origin) return; /* audio/model CDN: network only */
  /* virtual binary GLB: decode the .b64 text file here so the page
     loads a normal .glb URL instead of a Blob (old iOS Safari) */
  if (/rilakkuma\.glb$/.test(url.pathname)) {
    e.respondWith(caches.open(CACHE).then(function (cache) {
      return cache.match(e.request).then(function (hit) {
        if (hit) return hit;
        return fetch(url.pathname + '.b64?v=117').then(function (r) { return r.text(); })
          .then(function (b64) {
            var bin = atob(b64.replace(/\s+/g, ''));
            var bytes = new Uint8Array(bin.length);
            for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            var res = new Response(bytes, { headers: { 'Content-Type': 'model/gltf-binary' } });
            cache.put(e.request, res.clone());
            return res;
          });
      });
    }));
    return;
  }
  /* HTML: network-first so account/sync fixes reach iOS immediately,
     cache only as offline fallback. Assets: stale-while-revalidate. */
  var isPage = e.request.mode === 'navigate' || /\.html$/.test(url.pathname) ||
    url.pathname.endsWith('/') || /listening-data\.js$/.test(url.pathname);
  e.respondWith(caches.open(CACHE).then(function (cache) {
    return cache.match(e.request).then(function (hit) {
      var net = fetch(e.request).then(function (res) {
        if (res && res.ok) cache.put(e.request, res.clone());
        return res;
      }).catch(function () { return hit; });
      return isPage ? net : (hit || net);
    });
  }));
});
