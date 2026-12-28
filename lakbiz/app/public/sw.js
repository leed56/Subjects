/* Only public static assets and tenant-free static app shells are cached.
 * Tenant API responses, /admin, and /login remain strictly network-only. */
const VERSION = 'lakbiz-pos-v20';
// An already-open checkout may still need immutable chunks from the previous build.
const PREVIOUS_VERSIONS = ['lakbiz-pos-v19', 'lakbiz-pos-v18'];
const PREVIOUS_STATIC = PREVIOUS_VERSIONS.map(version => version + '-static');
const PREVIOUS_SHELLS = PREVIOUS_VERSIONS.map(version => version + '-shells');
const STATIC = VERSION + '-static';
const SHELLS = VERSION + '-shells';
const BASE = self.location.pathname.replace(/\/sw\.js$/, '');
const OFFLINE = BASE + '/pos-offline.html';
const ASSETS = [
  OFFLINE,
  BASE + '/pos-offline.css',
  BASE + '/pos-offline.js',
  BASE + '/pos-offline-db.js',
  BASE + '/manifest.webmanifest',
  BASE + '/icon-192',
  BASE + '/icon',
  BASE + '/apple-icon',
];

// Prerendered static Next.js client app shells (contain ZERO tenant data).
// Caching these lets every subscribed sector use the exact same Dashboard, POS,
// Stock, Jobs, Vehicles, Reports, and Invoice UI online AND offline.
const SHELL_ROUTES = new Set([
  '/dashboard', '/sales', '/stock', '/bills', '/customers', '/suppliers',
  '/reports', '/jobs', '/schedule', '/workforce', '/assets', '/teams',
  '/job-costing', '/vehicles', '/expenses', '/vat', '/returns',
  '/banking', '/pulse',
  '/textile/trade-control', '/textile/owner-intelligence',
  '/stock/rolls', '/stock/cutting', '/stock/dispatch', '/stock/advanced',
  '/settings/shop', '/settings/sync', '/settings/plans', '/settings/notifications', '/settings/team',
]);

function normalizeRoute(pathname) {
  const stripped = BASE && pathname.startsWith(BASE) ? pathname.slice(BASE.length) || '/' : pathname;
  return stripped.length > 1 && stripped.endsWith('/') ? stripped.slice(0, -1) : stripped;
}

function isCacheableShell(pathname) {
  return SHELL_ROUTES.has(normalizeRoute(pathname));
}

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(STATIC)
      .then(cache => cache.addAll(ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => key.startsWith('lakbiz-') && key !== STATIC && key !== SHELLS && !PREVIOUS_STATIC.includes(key) && !PREVIOUS_SHELLS.includes(key))
          .map(key => caches.delete(key)),
      ))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') void self.skipWaiting();
  if (event.data?.type === 'WARM_SHELLS' && Array.isArray(event.data.routes)) {
    event.waitUntil(warmShells(event.data.routes));
  }
});

async function warmShells(routes) {
  const cache = await caches.open(SHELLS);
  for (const route of routes) {
    if (!SHELL_ROUTES.has(route)) continue;
    const url = BASE + route;
    try {
      const existing = await cache.match(url);
      if (existing && await shellIsComplete(existing)) continue;
      const res = await fetch(url, { credentials: 'include' });
      if (isShellResponse(res)) await cacheCompleteShell(url, res);
    } catch {}
  }
}

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (
    url.pathname.startsWith(BASE + '/api/') ||
    url.pathname.startsWith(BASE + '/_next/data') ||
    url.pathname.startsWith(BASE + '/admin') ||
    url.pathname === BASE + '/pos-connectivity.txt'
  ) {
    return;
  }
  // Flight responses depend on router state, prefetch mode and build ID, not just
  // the route. Never replay them offline. Next falls back to document navigation,
  // which we can serve from a complete cached shell or the standalone POS.
  if (request.headers.get('RSC') === '1' ||
      request.headers.has('Next-Router-Prefetch') ||
      request.headers.has('Next-Router-Segment-Prefetch') ||
      url.searchParams.has('_rsc')) return;
  if (ASSETS.includes(url.pathname) || url.pathname.startsWith(BASE + '/_next/static/')) {
    event.respondWith(cachePublicAsset(request));
    return;
  }
  if (request.mode !== 'navigate') return;
  const route = normalizeRoute(url.pathname);
  const posRoute = route === '/sales' || route === '/dashboard' || route === '/';
  const shellRoute = isCacheableShell(url.pathname);
  event.respondWith(networkDocument(event, request, url.pathname, posRoute, shellRoute));
});

function isShellResponse(response) {
  return response.ok && !response.redirected &&
    response.headers.get('content-type')?.includes('text/html');
}

async function cachedStaticAsset(request) {
  const cached = await (await caches.open(STATIC)).match(request);
  if (cached?.ok) return cached;
  const url = new URL(typeof request === 'string' ? request : request.url, self.location.origin);
  if (url.pathname.startsWith(BASE + '/_next/static/')) {
    for (const name of PREVIOUS_STATIC) {
      if (!await caches.has(name)) continue;
      const previous = await (await caches.open(name)).match(request);
      if (previous?.ok) return previous;
    }
  }
  return undefined;
}

async function cachePublicAsset(request) {
  const cached = await cachedStaticAsset(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok && !response.redirected) {
    // A full cache must not prevent an online checkout from loading.
    try { await (await caches.open(STATIC)).put(request, response.clone()); } catch {}
  }
  return response;
}

// A cached HTML document alone is not evidence of offline readiness. Check the
// scripts, styles and preloads referenced by the document before saving/serving it.
async function shellAssets(response) {
  const html = await response.clone().text();
  const urls = new Set();
  for (const match of html.matchAll(/(?:src|href)=["']([^"']+)["']/gi)) {
    const url = new URL(match[1].replaceAll('&amp;', '&'), self.location.origin);
    if (url.origin === self.location.origin && url.pathname.startsWith(BASE + '/_next/static/')) {
      urls.add(url.href);
    }
  }
  return [...urls];
}

async function shellIsComplete(response) {
  try {
    if (!isShellResponse(response)) return false;
    return (await Promise.all((await shellAssets(response)).map(cachedStaticAsset))).every(Boolean);
  } catch { return false; }
}

async function cacheCompleteShell(pathname, response) {
  try {
    const assets = await shellAssets(response);
    // Fetch missing dependencies, including those for routes warmed without
    // actually visiting them. Never cache partial/error documents.
    await Promise.all(assets.map(async asset => {
      if (await cachedStaticAsset(asset)) return;
      await cachePublicAsset(new Request(asset));
    }));
    if (await shellIsComplete(response)) {
      await (await caches.open(SHELLS)).put(pathname, response);
    }
  } catch {}
}

async function networkDocument(event, request, pathname, posRoute, shellRoute) {
  const controller = (posRoute || shellRoute) ? new AbortController() : null;
  // Allow enough time for Vercel cold starts / Sri Lankan networks while online.
  // When truly offline, fetch() fails immediately without waiting for this timer.
  const timeout = controller ? setTimeout(() => controller.abort(), 12000) : null;
  try {
    const response = await fetch(request, controller ? { signal: controller.signal } : undefined);
    if (shellRoute && isShellResponse(response)) {
      event.waitUntil(cacheCompleteShell(pathname, response.clone()));
    }
    if (response.status < 500 || (!posRoute && !shellRoute)) return response;
  } catch {} finally {
    if (timeout) clearTimeout(timeout);
  }

  // Offline fallback 1: Serve the cached full LakBiz static app shell (same UI online & offline!)
  if (shellRoute) {
    for (const name of [SHELLS, ...PREVIOUS_SHELLS]) {
      if (!await caches.has(name)) continue;
      const cachedShell = await (await caches.open(name)).match(pathname);
      if (cachedShell && await shellIsComplete(cachedShell)) return cachedShell;
    }
  }

  // Offline fallback 2: Dedicated offline POS shell for /sales, /dashboard, /
  if (posRoute) {
    const cache = await caches.open(STATIC);
    const shell = await cache.match(OFFLINE);
    if (shell) return shell;
  }

  // Offline fallback 3: Branded trilingual offline card with direct Offline POS recovery
  // This is an intentional local document, not a failed HTTP navigation.
  // A successful navigation keeps its recovery link usable in Chromium.
  return new Response(offlinePageHtml(BASE), {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function offlinePageHtml(base) {
  const posUrl = base + '/pos-offline.html';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>LakBiz — Offline</title>
  <style>
    *{box-sizing:border-box}
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:linear-gradient(180deg,#f5f8fc 0%,#e9f1f7 100%);font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#0f172a}
    .card{width:100%;max-width:440px;background:#fff;border:1px solid #e2e8f0;border-radius:20px;padding:28px;box-shadow:0 20px 50px rgba(15,23,42,.08);text-align:center}
    .badge{display:inline-flex;align-items:center;gap:8px;padding:6px 12px;border-radius:999px;background:#fef3c7;color:#92400e;font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase}
    .dot{width:8px;height:8px;border-radius:999px;background:#d97706}
    h1{margin:16px 0 8px;font-size:22px;font-weight:800;letter-spacing:-.02em}
    p{margin:0 0 22px;font-size:14px;line-height:1.55;color:#475569}
    .actions{display:flex;flex-direction:column;gap:10px}
    .btn{display:inline-flex;align-items:center;justify-content:center;min-height:46px;padding:10px 18px;border-radius:12px;font-size:14px;font-weight:700;text-decoration:none;cursor:pointer;border:none;transition:opacity .15s}
    .btn:hover{opacity:.92}
    .primary{background:#0d9488;color:#fff;box-shadow:0 8px 20px rgba(13,148,136,.24)}
    .secondary{background:#f1f5f9;color:#0f172a;border:1px solid #cbd5e1}
    .hint{margin-top:16px;font-size:12px;color:#64748b}
  </style>
</head>
<body>
  <main class="card">
    <span class="badge"><span class="dot"></span><span id="b">LAKBIZ · OFFLINE</span></span>
    <h1 id="t">Internet disconnected</h1>
    <p id="d">This page isn't available offline. Cash billing is available if offline access was prepared on this device.</p>
    <div class="actions">
      <a class="btn primary" id="pos" href="${posUrl}">Open Offline POS</a>
      <button class="btn secondary" id="retry" type="button" onclick="location.reload()">Retry when online</button>
    </div>
    <p class="hint" id="h">Retry this page when the connection returns.</p>
  </main>
  <script>
    (function(){
      try {
        var l = localStorage.getItem('lakbiz-locale');
        if (l === 'si') {
          document.getElementById('t').textContent = 'අන්තර්ජාලය විසන්ධි වී ඇත';
          document.getElementById('d').textContent = 'මෙම පිටුව නොබැඳිව ලබාගත නොහැක. මෙම උපාංගයේ නොබැඳි ප්‍රවේශය සකසා ඇත්නම් මුදල් බිල්පත් භාවිත කළ හැක.';
          document.getElementById('pos').textContent = 'Offline POS විවෘත කරන්න';
          document.getElementById('retry').textContent = 'නැවත උත්සාහ කරන්න';
          document.getElementById('h').textContent = 'අන්තර්ජාලය නැවත ලැබුණු පසු මෙම පිටුව නැවත උත්සාහ කරන්න.';
        } else if (l === 'ta') {
          document.getElementById('t').textContent = 'இணைய இணைப்பு துண்டிக்கப்பட்டது';
          document.getElementById('d').textContent = 'இந்தப் பக்கம் இணைப்பில்லாமல் கிடைக்கவில்லை. இந்தச் சாதனத்தில் இணைப்பில்லா அணுகல் தயார் செய்யப்பட்டிருந்தால் பண விற்பனை செய்யலாம்.';
          document.getElementById('pos').textContent = 'Offline POS திறக்கவும்';
          document.getElementById('retry').textContent = 'மீண்டும் முயற்சிக்கவும்';
          document.getElementById('h').textContent = 'இணையம் திரும்பிய பிறகு இந்தப் பக்கத்தை மீண்டும் முயற்சிக்கவும்.';
        }
      } catch (e) {}
    })();
  </script>
</body>
</html>`;
}
