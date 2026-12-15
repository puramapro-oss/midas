/// <reference lib="webworker" />

const STATIC_CACHE = 'midas-v4-static'
const STATIC_MAX_AGE = 7 * 24 * 60 * 60 * 1000

const PUBLIC_ASSETS = new Set([
  '/window.svg', '/globe.svg', '/next.svg', '/vercel.svg', '/file.svg',
  '/favicon.ico', '/manifest.json',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/apple-touch-icon.png',
])

function isStaticAsset(url) {
  return !url.search &&
    (url.pathname.startsWith('/_next/static/') || PUBLIC_ASSETS.has(url.pathname))
}

function isPublicResponse(response, pathname) {
  if (response.status !== 200 || response.redirected) return false
  const headers = response.headers
  const cacheControl = headers.get('cache-control') || ''
  const vary = headers.get('vary')?.split(',').map((field) => field.trim().toLowerCase()) ?? []
  if (/\b(private|no-store)\b/i.test(cacheControl) ||
      vary.some((field) => ['*', 'cookie', 'authorization'].includes(field)) ||
      headers.has('set-cookie')) return false
  const mime = headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  if (pathname === '/offline') return mime === 'text/html'
  if (pathname === '/manifest.json') return mime === 'application/manifest+json' || mime === 'application/json'
  if (pathname.endsWith('.png')) return mime === 'image/png'
  return Boolean(mime) && mime !== 'text/html' && mime !== 'application/json'
}

function timestamped(response) {
  const headers = new Headers(response.headers)
  headers.set('sw-cached-at', new Date().toISOString())
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

async function preCache(pathname) {
  const url = new URL(pathname, self.location.origin)
  const response = await fetch(url.href, {
    credentials: 'omit', cache: 'reload', redirect: 'error', signal: AbortSignal.timeout(5000),
  })
  if (isPublicResponse(response, pathname)) {
    const cache = await caches.open(STATIC_CACHE)
    await cache.put(url.href, timestamped(response))
  }
}

async function matchFreshStatic(url) {
  try {
    const cache = await caches.open(STATIC_CACHE)
    const cached = await cache.match(url.href)
    const storedAt = Date.parse(cached?.headers.get('sw-cached-at') || '')
    const age = Date.now() - storedAt
    if (age >= 0 && age <= STATIC_MAX_AGE) return cached
  } catch {
    // Network retrieval remains available when Cache Storage fails.
  }
}

async function storeStatic(url, response) {
  try {
    const cache = await caches.open(STATIC_CACHE)
    await cache.put(url.href, timestamped(response))
  } catch {
    // A failed cache write cannot change the network response.
  }
}

async function serveStatic(request, url) {
  const cached = await matchFreshStatic(url)
  if (cached) return { response: cached }

  try {
    const response = await fetch(request, { credentials: 'omit', cache: 'no-store', redirect: 'error' })
    const stored = isPublicResponse(response, url.pathname)
      ? storeStatic(url, response.clone())
      : undefined
    return { response, stored }
  } catch {
    return { response: new Response('', { status: 503 }) }
  }
}

async function serveNavigation(request) {
  try {
    return await fetch(request, { cache: 'no-store' })
  } catch {
    const offline = await matchFreshStatic(new URL('/offline', self.location.origin))
    return offline || new Response('Hors ligne', {
      status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    })
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(Promise.allSettled([preCache('/offline'), preCache('/manifest.json')]))
  self.skipWaiting()
})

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

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    event.respondWith(fetch(request, { cache: 'no-store' }).catch(() =>
      new Response(JSON.stringify({ error: 'offline', cached: false }), {
        status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      })
    ))
    return
  }

  if (request.mode === 'navigate') {
    event.respondWith(serveNavigation(request))
    return
  }

  if (isStaticAsset(url) &&
      !['authorization', 'range', 'rsc', 'next-router-prefetch', 'next-router-state-tree']
        .some((field) => request.headers.get(field))) {
    const result = serveStatic(request, url)
    event.respondWith(result.then(({ response }) => response))
    event.waitUntil(result.then(({ stored }) => stored))
  }
})
