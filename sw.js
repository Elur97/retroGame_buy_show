const CACHE = "kaitori-shell-v4";
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(["./", "./manifest.webmanifest", "./icon.svg", "./icon.svg"])),
  );
  self.skipWaiting();
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))),
  );
  self.clients.claim();
});
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  // Prices must always be fresh: dataset goes straight to the network.
  if (url.pathname.includes("/data/")) return;
  if (event.request.mode === "navigate") {
    // Network-first for fresh HTML, but a stalled connection falls back
    // to the cached shell instead of hanging on a blank page.
    const network = fetch(event.request);
    event.respondWith(
      Promise.race([
        network,
        new Promise((resolve) => setTimeout(() => resolve(null), 8000)),
      ])
        .then((response) => response ?? caches.match("./").then((cached) => cached ?? network))
        .catch(() => caches.match("./")),
    );
    return;
  }
  event.respondWith(
    caches.match(event.request).then(
      (cached) =>
        cached ??
        fetch(event.request).then((response) => {
          if (response.ok && url.origin === self.location.origin) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(event.request, copy));
          }
          return response;
        }),
    ),
  );
});
