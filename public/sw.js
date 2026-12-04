/// <reference lib="webworker" />

// v2 deliberately abandons the former API/trading caches, including old static
// entries whose URL may have matched an authenticated endpoint by extension.
const STATIC_CACHE = 'midas-v2-static'
const STATIC_MAX_AGE = 7 * 24 * 60 * 60 * 1000
const ORIGIN = self.location.origin

const STATIC_TYPES = {
  js: /^(?:application|text)\/(?:javascript|ecmascript)\b/i,
  css: /^text\/css\b/i,
  woff: /^(?:font\/woff|application\/font-woff)\b/i,
  woff2: /^(?:font\/woff2|application\/font-woff2)\b/i,
  ttf: /^(?:font\/ttf|application\/x-font-ttf)\b/i,
  ico: /^image\/(?:x-icon|vnd\.microsoft\.icon)\b/i,
  png: /^image\/png\b/i,
  jpg: /^image\/jpeg\b/i,
  jpeg: /^image\/jpeg\b/i,
  svg: /^image\/svg\+xml\b/i,
  webp: /^image\/webp\b/i,
  json: /^application\/(?:manifest\+json|json)\b/i,
}

function staticType(url) {
  if (url.search) return null
  const path = url.pathname
  const allowed = path === '/manifest.json' || path === '/favicon.ico' ||
    /^\/icons\/(?:icon-192|icon-512|apple-touch-icon)\.png$/.test(path) ||
    /^\/_next\/static\/[A-Za-z0-9._/-]+\.(?:js|css|woff2?|ttf|ico|png|jpe?g|svg|webp)$/.test(path) ||
    /^\/fonts\/[A-Za-z0-9._/-]+\.(?:woff2?|ttf)$/.test(path)
  return allowed ? STATIC_TYPES[path.split('.').pop()] : null
}

function publicResponse(response, url, type, requirePublic = false) {
  const control = response.headers.get('cache-control') || ''
  const vary = response.headers.get('vary') || ''
  return response.status === 200 && !response.redirected && response.url === url &&
    type.test(response.headers.get('content-type') || '') &&
    !/(?:^|,)\s*(?:private|no-store|no-cache)(?:\s*[,=]|\s*$)/i.test(control) &&
    !/(?:^|,)\s*(?:cookie|authorization|\*)\s*(?:,|$)/i.test(vary) &&
    (!requirePublic || /(?:^|,)\s*public\s*(?:,|$)/i.test(control))
}

function isFresh(response) {
  const stamp = Date.parse(response.headers.get('sw-cached-at') || '')
  const age = Date.now() - stamp
  return Number.isFinite(stamp) && age >= 0 && age <= STATIC_MAX_AGE
}

function withCacheTimestamp(response) {
  const headers = new Headers(response.headers)
  headers.set('sw-cached-at', new Date().toISOString())
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

async function openStaticCache() {
  try { return await caches.open(STATIC_CACHE) } catch { return null }
}

async function cachePublic(cache, request, response, type, requirePublic = false) {
  if (cache && publicResponse(response, request.url, type, requirePublic)) {
    try { await cache.put(request, withCacheTimestamp(response.clone())) } catch { /* quota or storage unavailable */ }
  }
}

async function precache(path, type, requirePublic = false) {
  // Fetch only the anonymous representation. Never store a user's HTML shell.
  const request = new Request(new URL(path, ORIGIN), { credentials: 'omit', cache: 'no-store', redirect: 'error' })
  try {
    const response = await fetch(request)
    await cachePublic(await openStaticCache(), request, response, type, requirePublic)
  } catch { /* install remains usable even if an optional asset is unavailable */ }
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    await Promise.all([
      precache('/manifest.json', STATIC_TYPES.json),
      precache('/offline', /^text\/html\b/i, true),
    ])
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter(key => key.startsWith('midas-') && key !== STATIC_CACHE).map(key => caches.delete(key)))
    await self.clients.claim()
  })())
})

function offlineResponse() {
  return new Response(JSON.stringify({ error: 'offline', cached: false }), {
    status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

async function offlineNavigation() {
  try {
    const cache = await openStaticCache()
    const cached = await cache?.match(new URL('/offline', ORIGIN).href)
    if (cached && isFresh(cached)) return cached
  } catch { /* use the neutral fallback */ }
  return new Response('MIDAS — Hors ligne. Vérifiez votre connexion et réessayez.', {
    status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

async function fetchStatic(request, type) {
  // The allowlist is for public resources only. Strip ambient cookies and
  // never follow redirects to a login page or another resource.
  const anonymous = new Request(request, { credentials: 'omit', cache: 'no-store', redirect: 'error' })
  const cache = await openStaticCache()
  try {
    const cached = await cache?.match(anonymous)
    if (cached && isFresh(cached)) return cached
  } catch { /* a cache failure must not block network retrieval */ }
  try {
    const response = await fetch(anonymous)
    await cachePublic(cache, anonymous, response, type)
    return response
  } catch {
    return new Response('', { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== ORIGIN || !['http:', 'https:'].includes(url.protocol)) return

  // Every API response, including public-looking market URLs and image suffixes,
  // is network-only until a separately reviewed public data contract exists.
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    event.respondWith(fetch(request, { cache: 'no-store' }).catch(offlineResponse))
    return
  }
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request, { cache: 'no-store' }).catch(offlineNavigation))
    return
  }
  if (request.headers.has('authorization') || request.headers.has('range') || request.headers.has('rsc')) return
  const type = staticType(url)
  if (type) event.respondWith(fetchStatic(request, type))
})
