/* SCM only. Bump this version when changing the offline assets or worker. */
const VERSION = "v1-e582749fcd52cb01";
const CACHE_PREFIX = "scm-pwa-static-";
const CACHE = CACHE_PREFIX + VERSION;
const SCOPE = "/scm/";
const OFFLINE = SCOPE + "offline.html";
const ASSETS = [OFFLINE, SCOPE + "icons/icon-192.png", SCOPE + "icons/icon-512.png", SCOPE + "icons/maskable-512.png", SCOPE + "icons/apple-touch-icon.png"];
const allowed = new Set(ASSETS);

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    for (const path of ASSETS) {
      const response = await fetch(new Request(path, { cache: "no-store", credentials: "omit" }));
      if (!response.ok || response.redirected || response.type === "opaque") throw new Error("SCM offline assets unavailable");
      await cache.put(path, response);
    }
  })());
});
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    // Hand control to open SCM tabs immediately; remove old assets alongside it.
    await Promise.all([
      self.clients.claim(),
      caches.keys().then(names => Promise.all(names.filter(name => name.startsWith(CACHE_PREFIX) && name !== CACHE).map(name => caches.delete(name)))),
    ]);
  })());
});
self.addEventListener("message", event => {
  if (!event.source || !event.source.url) return;
  const source = new URL(event.source.url);
  if (source.origin === self.location.origin && source.pathname.startsWith(SCOPE) && event.data?.type === "SCM_SKIP_WAITING") event.waitUntil(self.skipWaiting());
});
self.addEventListener("fetch", event => {
  const request = event.request, url = new URL(request.url);
  // Never intercept the public site, website administration, APIs, or another origin.
  if (url.origin !== self.location.origin || !url.pathname.startsWith(SCOPE)) return;
  if (request.mode === "navigate" && request.method === "GET") {
    event.respondWith((async () => {
      try { return await fetch(request, { cache: "no-store" }); }
      catch { return (await caches.open(CACHE)).match(OFFLINE).then(response => response || Response.error()); }
    })());
    return;
  }
  // Exact allowlist: no HTML dashboards, RSC payloads, PDFs, files, tokens or API data.
  if (request.method === "GET" && allowed.has(url.pathname) && !url.search) {
    event.respondWith((async () => (await caches.open(CACHE)).match(url.pathname).then(response => response || fetch(request, { cache: "no-store" })))());
    return;
  }
  event.respondWith(fetch(request, { cache: "no-store" }));
});
