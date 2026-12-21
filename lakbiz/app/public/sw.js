/* Only public assets are cached. Tenant HTML and API responses remain network-only. */
const VERSION = 'lakbiz-pos-v11';
const STATIC = VERSION + '-static';
const BASE = self.location.pathname.replace(/\/sw\.js$/, '');
const OFFLINE = BASE + '/pos-offline.html';
const ASSETS = [OFFLINE, BASE + '/pos-offline.css', BASE + '/pos-offline.js',
  BASE + '/pos-offline-db.js', BASE + '/manifest.webmanifest', BASE + '/icon-192', BASE + '/icon', BASE + '/apple-icon'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(STATIC).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key === 'lakbiz-v7-static' || key === 'lakbiz-v7-pages' || key === 'lakbiz-pos-v8-static' || key === 'lakbiz-pos-v9-static' || key === 'lakbiz-pos-v10-static')
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') void self.skipWaiting();
});
self.addEventListener('fetch', event => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.headers.get('RSC') === '1' || request.headers.get('Next-Router-Prefetch') ||
      url.pathname.startsWith(BASE + '/api/') || url.pathname.startsWith(BASE + '/_next/data') ||
      url.pathname === BASE + '/pos-connectivity.txt') return;
  if (ASSETS.includes(url.pathname) || url.pathname.startsWith(BASE + '/_next/static/')) {
    event.respondWith(cachePublicAsset(request)); return;
  }
  if (request.mode !== 'navigate') return;
  const posRoute = url.pathname === BASE + '/sales' || url.pathname === BASE + '/sales/' ||
    url.pathname === BASE + '/dashboard' || url.pathname === BASE + '/dashboard/' ||
    url.pathname === BASE || url.pathname === BASE + '/';
  event.respondWith(networkDocument(request, posRoute));
});
async function cachePublicAsset(request) {
  const cache = await caches.open(STATIC);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok && !response.redirected) await cache.put(request, response.clone());
  return response;
}
async function networkDocument(request, posRoute) {
  const controller = posRoute ? new AbortController() : null;
  // Allow enough time for Vercel cold starts / Sri Lankan networks while online.
  // When truly offline, fetch() fails immediately without waiting for this timer.
  const timeout = controller ? setTimeout(() => controller.abort(), 15000) : null;
  try {
    const response = await fetch(request, controller ? { signal: controller.signal } : undefined);
    if (response.status < 500 || !posRoute) return response;
  } catch {} finally { if (timeout) clearTimeout(timeout); }
  if (posRoute) {
    const cache = await caches.open(STATIC);
    const shell = await cache.match(OFFLINE);
    if (shell) return shell;
  }
  return new Response('Offline. Reconnect to open this page.', {
    status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}
