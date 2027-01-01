"use strict";

// Immer zuerst aus dem Netz. Der Speicher springt ein, wenn das iPhone offline
// ist oder die Verbindung länger als 4 Sekunden braucht.
const CACHE = "tagesgewinner-v1";
const SHELL = ["./", "styles.css", "app.js", "manifest.json", "icons/icon-192.png"];
const TIMEOUT_MS = 4000;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith("tagesgewinner-") && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || new URL(request.url).origin !== location.origin) return;

  const network = (async () => {
    const response = await fetch(request.url, { cache: "no-cache" });
    if (response.ok) await (await caches.open(CACHE)).put(request.url, response.clone());
    return response;
  })();
  event.waitUntil(network.catch(() => {}));

  event.respondWith((async () => {
    const timeout = new Promise((resolve) => setTimeout(resolve, TIMEOUT_MS));
    const fast = await Promise.race([network.catch(() => null), timeout]);
    if (fast) return fast;
    const cache = await caches.open(CACHE);
    return (await cache.match(request.url))
      || (request.mode === "navigate" && (await cache.match("./")))
      || network;
  })());
});
