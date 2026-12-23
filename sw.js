// Network first, so updates arrive when online; cached copy when offline.
const CACHE = "examen-v4";
const FILES = ["./", "app.js", "core.js", "sync.js", "styles.css", "manifest.webmanifest", "icon-180.png", "icon-512.png"];
self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); });
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => clients.claim())));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  const net = fetch(e.request.url, { cache: "no-cache" }).then(r => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy))); }
    return r;
  });
  const slow = new Promise(ok => setTimeout(ok, 4000)); // weak signal: use the saved copy
  e.respondWith(Promise.race([net, slow]).catch(() => null).then(async r => r || (await caches.match(e.request, { ignoreSearch: true })) || net));
});
