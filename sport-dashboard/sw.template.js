// Vorlage. "npm run build" setzt Version und Dateiliste ein und legt das Ergebnis nach app/sport/sw.js.
// Die App startet immer aus dem Speicher, auch ohne Netz. Eine neue Fassung gilt ab dem nächsten Öffnen.
const CACHE = 'sport-__VERSION__'
const FILES = __FILES__

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE)
    .then((cache) => cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' }))))
    .then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('sport-') && key !== CACHE) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return
  event.respondWith((async () => {
    const cache = await caches.open(CACHE)
    const hit = request.mode === 'navigate' ? await cache.match('./') : await cache.match(request, { ignoreSearch: true })
    return hit || fetch(request)
  })())
})
