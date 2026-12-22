/* Only public assets are cached. Tenant HTML and API responses remain network-only. */
const VERSION = 'lakbiz-pos-v14';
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
    .filter(key => key === 'lakbiz-v7-static' || key === 'lakbiz-v7-pages' || key === 'lakbiz-pos-v8-static' || key === 'lakbiz-pos-v9-static' || key === 'lakbiz-pos-v10-static' || key === 'lakbiz-pos-v11-static' || key === 'lakbiz-pos-v12-static' || key === 'lakbiz-pos-v13-static')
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
  return new Response(offlinePageHtml(BASE), {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function offlinePageHtml(base) {
  const posUrl = base + '/sales';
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
    <p id="d">This page needs an internet connection, but POS Cash Billing is still available offline.</p>
    <div class="actions">
      <a class="btn primary" id="pos" href="${posUrl}">Open Offline POS</a>
      <button class="btn secondary" id="retry" type="button" onclick="location.reload()">Retry when online</button>
    </div>
    <p class="hint" id="h">This page will reload automatically when your connection returns.</p>
  </main>
  <script>
    (function(){
      try {
        var l = localStorage.getItem('lakbiz-locale');
        if (l === 'si') {
          document.getElementById('t').textContent = 'අන්තර්ජාලය විසන්ධි වී ඇත';
          document.getElementById('d').textContent = 'මෙම පිටුවට අන්තර්ජාලය අවශ්‍යයි. නමුත් POS මුදල් බිල්පත් තවමත් නොබැඳිව (Offline) භාවිත කළ හැක.';
          document.getElementById('pos').textContent = 'Offline POS විවෘත කරන්න';
          document.getElementById('retry').textContent = 'නැවත උත්සාහ කරන්න';
          document.getElementById('h').textContent = 'අන්තර්ජාලය නැවත ලැබුණු විගස මෙම පිටුව ස්වයංක්‍රීයව විවෘත වේ.';
        } else if (l === 'ta') {
          document.getElementById('t').textContent = 'இணைய இணைப்பு துண்டிக்கப்பட்டது';
          document.getElementById('d').textContent = 'இந்தப் பக்கத்திற்கு இணையம் தேவை. ஆனால் POS பண பில்லிங் இணைப்பில்லாமல் தொடர்ந்து செயல்படும்.';
          document.getElementById('pos').textContent = 'Offline POS திறக்கவும்';
          document.getElementById('retry').textContent = 'மீண்டும் முயற்சிக்கவும்';
          document.getElementById('h').textContent = 'இணையம் திரும்பியவுடன் இந்தப் பக்கம் தானாகப் புதுப்பிக்கப்படும்.';
        }
      } catch (e) {}
      window.addEventListener('online', function(){ location.reload(); });
    })();
  </script>
</body>
</html>`;
}
