"use strict";

// Die App startet immer aus dem Speicher, auch ohne Netz.
// Nach jeder Änderung an den Dateien VERSION erhöhen, sonst bleibt die alte Fassung auf dem iPhone.
const VERSION = 1;
const CACHE = `taeglich-v${VERSION}`;
const FILES = [
  "./", "styles.css", "app.js", "logic.js", "manifest.json",
  "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE)
    .then((cache) => cache.addAll(FILES.map((url) => new Request(url, { cache: "reload" }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith("taeglich-") && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || new URL(request.url).origin !== location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = request.mode === "navigate" ? await cache.match("./") : await cache.match(request, { ignoreSearch: true });
    return hit || fetch(request);
  })());
});
