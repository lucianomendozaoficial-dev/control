/* ================================================================
   Control · Service Worker
   ================================================================ */
const VERSION = 'control-v11';
const SHELL = [
  './', './index.html', './control.css', './control.js',
  './global.js', './tenant.js', './manifest.json', './pwa.js',
  './icon-192.png', './icon-512.png', './icon-maskable-512.png',
  './apple-touch-icon.png', './favicon-32.png',
];
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(VERSION);
      await Promise.all(SHELL.map(async (u) => { try { await cache.add(u); } catch (e) {} }));
    } catch (e) {}
    try { await self.skipWaiting(); } catch (e) {}
  })());
});
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)));
    } catch (e) {}
    try { await self.clients.claim(); } catch (e) {}
  })());
});
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname.endsWith('supabase.co')) return;
  if (url.hostname.includes('cdnjs.') || url.hostname.includes('unpkg.') || url.hostname.includes('fonts.g')) {
    event.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
      if (res && (res.ok || res.type === 'opaque')) caches.open(VERSION).then(c => c.put(req, res.clone())).catch(() => {});
      return res;
    }).catch(() => hit)));
    return;
  }
  event.respondWith((async () => {
    const hit = await caches.match(req);
    try {
      const res = await fetch(req);
      if (res && res.ok) caches.open(VERSION).then(c => c.put(req, res.clone())).catch(() => {});
      return res;
    } catch (e) {
      return hit || (req.mode === 'navigate' ? (await caches.match('./index.html')) || Response.error() : Response.error());
    }
  })());
});
self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING' || (event.data && event.data.type === 'SKIP_WAITING')) self.skipWaiting();
});
