/* Boutikwat service worker: lets the app be installed and open fast on slow networks.
   Pages: network first, the saved copy when offline. App files: saved copy first, refreshed in the background.
   Shop data, orders and payments always come from the network (they are never saved here). */
const CACHE = 'boutikwat-20261229b';
const CORE = ['./', 'index.html', 'styles.css', 'app.js', 'i18n.js', 'legal.js', 'config.js', 'qrcode.js', 'favicon.svg', 'logo-white.svg', 'logo-mark-white.svg', 'icon-192.png', 'manifest.webmanifest', 'admin.webmanifest', 'admin-icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).catch(() => {}).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
const OFFLINE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Boutikwat</title>
<body style="font:16px system-ui;background:#fff8f2;color:#1d140e;display:grid;place-items:center;min-height:90vh;text-align:center;padding:20px">
<div><p style="font-size:40px;margin:0">📶</p><h1 style="font-size:22px">Pas de connexion / No connection</h1><p>Vérifie ta connexion puis réessaie.<br>Check your connection and try again.</p>
<button onclick="location.reload()" style="font:inherit;background:#e9482c;color:#fff;border:0;border-radius:999px;padding:12px 22px">Réessayer / Retry</button></div>`;
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;           // Supabase, Stripe, fonts: straight to the network
  if (r.mode === 'navigate') {
    e.respondWith(fetch(r).then(res => { const copy = res.clone(); caches.open(CACHE).then(c => c.put('./', copy)); return res; })
      .catch(() => caches.match('./').then(m => m || new Response(OFFLINE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }))));
    return;
  }
  if (/\.(js|css|svg|png|webmanifest)$/.test(u.pathname) && !u.pathname.endsWith('sw.js')) {
    e.respondWith(caches.open(CACHE).then(c => c.match(r, { ignoreSearch: true }).then(hit => {
      const net = fetch(r).then(res => { if (res.ok) c.put(r, res.clone()); return res; }).catch(() => hit);
      return hit && u.search === '' ? hit : net.then(res => res || hit);       // versioned files (?v=) always fetched fresh first
    })));
  }
});
