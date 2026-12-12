/* Offline cache: precache app shell, stale-while-revalidate same-origin GETs. */
var CACHE = 'quiz-v51';
var SHELL = [
  './', 'index.html', 'english.html', 'listening.html',
  'assets/enhance.css', 'assets/enhance.js',
  'assets/enhance.css?v=51', 'assets/enhance.js?v=51','assets/ach-icons.js?v=51','assets/food-icons.js","./assets/plate-icon.js?v=51',
  'assets/data/english-data.js', 'assets/data/listening-data.js',
  'manifest.webmanifest', 'icon.svg'
];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); })
    .then(function () { return self.skipWaiting(); }));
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
  /* HTML: network-first so account/sync fixes reach iOS immediately,
     cache only as offline fallback. Assets: stale-while-revalidate. */
  var isPage = e.request.mode === 'navigate' || /\.html$/.test(url.pathname) ||
    url.pathname.endsWith('/');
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
