/* SCM only. Bump this version when changing the offline assets or worker. */
const VERSION = "v1-24ef825ad777a0f2";
const CACHE_PREFIX = "scm-pwa-static-";
const CACHE = CACHE_PREFIX + VERSION;
const SCOPE = "/scm/";
const OFFLINE = SCOPE + "offline.html";
const ASSETS = [OFFLINE, SCOPE + "icons/k2-icon-192.png", SCOPE + "icons/k2-icon-512.png", SCOPE + "icons/k2-maskable-512.png", SCOPE + "icons/k2-apple-touch-icon.png"];
const allowed = new Set(ASSETS);

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(ASSETS.map(async path => {
      const response = await fetch(new Request(path, { cache: "no-store", credentials: "omit" }));
      if (!response.ok || response.redirected || response.type === "opaque") throw new Error("SCM offline assets unavailable");
      await cache.put(path, response);
    }));
  })());
});
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    // Hand control to open SCM tabs first, then remove obsolete caches.
    await self.clients.claim();
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(CACHE_PREFIX) && name !== CACHE).map(name => caches.delete(name)));
  })());
});
self.addEventListener("message", event => {
  if (event.data?.type !== "SCM_SKIP_WAITING") return;
  if (event.origin && event.origin !== self.location.origin) return;
  if (event.source && "url" in event.source && event.source.url) {
    const source = new URL(event.source.url);
    if (source.origin !== self.location.origin || !source.pathname.startsWith(SCOPE)) return;
  }
  event.waitUntil(self.skipWaiting());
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
