// Service worker: makes the game work offline and lets us ask players before updating.
const VERSION = "2.0.0";                       // bump together with js/config.js and version.json (node tools/bump.js)
const CACHE = "space-shooter-" + VERSION;
const CORE = ["./", "index.html", "style.css", "manifest.webmanifest", "js/main.js", "js/config.js", "js/core.js", "js/net.js",
  "js/assets.js", "js/render.js", "js/input.js", "js/game.js", "js/ui.js", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png"];

self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE))); });
self.addEventListener("message", (e) => { if (e.data === "SKIP_WAITING") self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || url.pathname.endsWith("/ws") || url.pathname.endsWith("healthz")) return;
  const dynamic = url.pathname.endsWith("version.json") || url.pathname.endsWith("assets.json");
  if (dynamic) {   // always try the network first for these
    e.respondWith(fetch(req).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); return r; }).catch(() => caches.match(req)));
    return;
  }
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return r;
  }).catch(() => (req.mode === "navigate" ? caches.match("index.html") : Response.error()))));
});
