/* NutriLens AI Service Worker
 * - Cache-first for static UI assets & web fonts
 * - Network-first for HTML navigations (offline fallback to cached app shell)
 * - Network-first for Gemini API requests
 */

const CACHE_VERSION = 'v1.5.0';
const STATIC_CACHE = `nutrilens-static-${CACHE_VERSION}`;
const RUNTIME_CACHE = `nutrilens-runtime-${CACHE_VERSION}`;

const PRECACHE_URLS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './manifest.json',
  './js/config.js',
  './js/calculator.js',
  './js/state.js',
  './js/camera.js',
  './js/garmin.js',
  './js/gemini.js',
  './js/ui.js',
  './icons/favicon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];

const API_HOST_PATTERNS = [
  'generativelanguage.googleapis.com'
];

const FONT_HOST_PATTERNS = [
  'fonts.googleapis.com',
  'fonts.gstatic.com'
];

const OFFLINE_FALLBACK_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
  <title>NutriLens AI — Offline</title>
  <style>
    body { margin:0; min-height:100vh; display:grid; place-items:center; background:#0b1120; color:#f1f5f9; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif; padding:24px; text-align:center; }
    .card { max-width:340px; background:#111827; border:1px solid rgba(148,163,184,0.2); border-radius:20px; padding:28px 22px; }
    h1 { font-size:1.25rem; margin:0 0 8px; color:#34d399; }
    p { font-size:0.92rem; color:#94a3b8; line-height:1.5; margin:0 0 18px; }
    button { background:#10b981; color:#042f2e; font-weight:700; border:none; border-radius:12px; padding:12px 20px; font-size:0.95rem; cursor:pointer; }
  </style>
</head>
<body>
  <div class="card">
    <h1>NutriLens AI is Offline</h1>
    <p>Reconnect to analyze new meal photos with Gemini AI. All your meal logs and goals remain safely stored on this device.</p>
    <button onclick="location.reload()">Try Again</button>
  </div>
</body>
</html>`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== STATIC_CACHE && k !== RUNTIME_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

function matchesHost(hostname, patterns) {
  return patterns.some((p) => hostname === p || hostname.endsWith(`.${p}`));
}

async function cacheFirst(request, cacheName) {
  const cached = await caches.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  if (response && (response.ok || response.type === 'opaque')) {
    const cache = await caches.open(cacheName);
    cache.put(request, response.clone()).catch(() => {});
  }
  return response;
}

async function networkFirstNavigation(request) {
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      const cache = await caches.open(STATIC_CACHE);
      cache.put('./index.html', response.clone()).catch(() => {});
    }
    return response;
  } catch {
    const cached = (await caches.match('./index.html')) || (await caches.match('./'));
    if (cached) return cached;
    return new Response(OFFLINE_FALLBACK_HTML, {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8' }
    });
  }
}

async function networkFirstApi(request) {
  try {
    return await fetch(request);
  } catch {
    return new Response(
      JSON.stringify({
        error: {
          message: 'Offline: internet connection is required for Gemini AI analysis.',
          offline: true
        }
      }),
      {
        status: 503,
        headers: { 'Content-Type': 'application/json' }
      }
    );
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // 1. Navigation requests: network-first with offline cached app-shell fallback
  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  // 2. Network-first for Gemini API & same-origin /api/* endpoints (Garmin proxy)
  if (matchesHost(url.hostname, API_HOST_PATTERNS) || url.pathname.startsWith('/api/')) {
    event.respondWith(networkFirstApi(request));
    return;
  }

  // 3. Cache-first for Google Fonts
  if (matchesHost(url.hostname, FONT_HOST_PATTERNS)) {
    event.respondWith(
      cacheFirst(request, RUNTIME_CACHE).catch(() => new Response('', { status: 504 }))
    );
    return;
  }

  // 4. Cache-first for same-origin static UI assets
  if (url.origin === self.location.origin && request.method === 'GET') {
    event.respondWith(
      cacheFirst(request, STATIC_CACHE).catch(() => caches.match('./index.html'))
    );
  }
});
