/// <reference lib="webworker" />

const CACHE_VERSION = 'midas-v3'
const STATIC_CACHE = `${CACHE_VERSION}-static`
const STATIC_MAX_AGE = 7 * 24 * 60 * 60 * 1000 // 7 days

// Only build assets and the public files shipped by MIDAS can be cached.
// A file extension is not proof that a response is public.
const PUBLIC_ASSETS = new Set([
  '/window.svg', '/globe.svg', '/next.svg', '/vercel.svg', '/file.svg',
  '/favicon.ico', '/manifest.json',
])

function isStaticAsset(url) {
  const parsed = new URL(url)
  return parsed.origin === self.location.origin && !parsed.search &&
    (parsed.pathname.startsWith('/_next/static/') || PUBLIC_ASSETS.has(parsed.pathname))
}

function isApiRequest(url) {
  const pathname = new URL(url).pathname
  return pathname === '/api' || pathname.startsWith('/api/')
}

function isCacheExpired(response, maxAge) {
  const dateHeader = response.headers.get('date') || response.headers.get('sw-cached-at')
  if (!dateHeader) return true
  const cachedAt = new Date(dateHeader).getTime()
  return Date.now() - cachedAt > maxAge
}

function addCacheTimestamp(response) {
  const headers = new Headers(response.headers)
  headers.set('sw-cached-at', new Date().toISOString())
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

// Install — pre-cache minimal shell
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) =>
      cache.addAll(['/offline', new Request('/manifest.json', { cache: 'reload' })])
    )
  )
  self.skipWaiting()
})

// Activate — purge old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith('midas-') && key !== STATIC_CACHE)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  )
})

// Fetch handler
self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = request.url

  // Skip non-GET requests
  if (request.method !== 'GET') return

  // Skip chrome-extension and other non-http
  const parsed = new URL(url)
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.origin !== self.location.origin) return

  // API data must never survive a change of account in browser storage.
  // Check this before static assets, including API paths ending in .png.
  if (isApiRequest(url)) {
    event.respondWith(fetch(request, { cache: 'no-store' }).catch(() =>
      new Response(JSON.stringify({ error: 'offline', cached: false }), {
        status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      })
    ))
    return
  }

  // Cache First — static assets
  if (isStaticAsset(url)) {
    event.respondWith(
      caches.open(STATIC_CACHE).then((cache) =>
        cache.match(request).then((cached) => {
          if (cached && !isCacheExpired(cached, STATIC_MAX_AGE)) {
            return cached
          }
          return fetch(request)
            .then((response) => {
              if (response.ok && !response.redirected && !/\b(private|no-store)\b/i.test(response.headers.get('cache-control') || '')) {
                cache.put(request, addCacheTimestamp(response.clone())).catch(() => {})
              }
              return response
            })
            .catch(() => cached || new Response('', { status: 503 }))
        })
      )
    )
    return
  }

  // Navigation — network first, offline fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request, { cache: 'no-store' }).catch(() =>
        caches.open(STATIC_CACHE).then((cache) => cache.match('/offline')).then((r) => r || new Response('Offline', { status: 503 }))
      )
    )
  }
})
