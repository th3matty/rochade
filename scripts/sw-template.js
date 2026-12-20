// The service worker of the installed app. scripts/build-sw.mjs fills in the two placeholders
// and writes the result to the build folder as sw.js; this file is not served as it stands.
//
// What it does: keeps the app's own files so the app opens without a connection. It never
// touches requests to other servers (the database), and never anything but GET.
//
// If it ever has to be switched off: deploy an sw.js that only calls
// self.registration.unregister() in its activate handler.

const VERSION = '__VERSION__'
/** Every file of this build that the app needs to start and to run the engine. */
const FILES = __FILES__

const SHELL = `rochade-shell-${VERSION}`
/** Files fetched while the app runs and not part of the list above, e.g. the full engine build. */
const RUNTIME = 'rochade-runtime'

self.addEventListener('install', (event) => {
  // If one file fails, nothing is installed and the previous worker (or none) stays in charge.
  event.waitUntil(caches.open(SHELL).then((cache) => cache.addAll(FILES)))
})

// A new version waits until every tab of the old one is closed (no skipWaiting on purpose):
// an open page keeps the files it was built with.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith('rochade-shell-') && name !== SHELL) await caches.delete(name)
      }
      // Hashed files of earlier builds that were picked up along the way are of no use any more.
      const runtime = await caches.open(RUNTIME)
      for (const request of await runtime.keys()) {
        if (new URL(request.url).pathname.startsWith('/assets/')) await runtime.delete(request)
      }
      await self.clients.claim()
    })(),
  )
})

async function fromCacheFirst(event) {
  const { request } = event
  const hit = await caches.match(request)
  if (hit) return hit
  const response = await fetch(request)
  // Only complete answers from this site are kept.
  if (response.status === 200 && response.type === 'basic') {
    // The copy is stored alongside, not before: the page gets the file as it arrives, which
    // is what lets it show the progress of a large download.
    const copy = response.clone()
    event.waitUntil(caches.open(RUNTIME).then((cache) => cache.put(request, copy)))
  }
  return response
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  // A page load asks the network first, so a new version shows as soon as there is a connection;
  // without one, the stored page opens and the app takes it from there.
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match('/index.html')))
    return
  }
  // Built files carry a hash in their name and engine files a version, so a stored copy is the file.
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/engine/')) {
    event.respondWith(fromCacheFirst(event))
    return
  }
  event.respondWith(caches.match(request).then((hit) => hit ?? fetch(request)))
})
