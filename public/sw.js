const CACHE_NAME = 'transit-eta-hk-v10';

const PRECACHE_STATIC = [
  './',
  './index.html',
  './manifest.webmanifest',
  './favicon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon-180.png',
  './version.json',
  './data/kmb.json',
  './data/lwb.json',
  './data/ctb.json',
  './data/nlb.json',
  './data/mtrbus.json',
  './data/db.json',
  './data/pi.json',
  './data/xb.json',
  './data/gmb.json',
  './data/rmb.json',
  './data/mtr.json',
  './data/lrt.json',
  './data/tram.json',
  './data/ferry.json',
  './data/joint-routes.json',
  './data/stops-index.json',
  './data/shapes-manifest.json',
  './data/shapes/mtr.json',
  './data/shapes/lrt.json',
  './data/shapes/tram.json',
  './data/shapes/ferry.json',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const urls = new Set(PRECACHE_STATIC);
      try {
        const htmlResp = await fetch('./index.html', { cache: 'no-store' });
        if (htmlResp.ok) {
          const html = await htmlResp.text();
          const assetMatches = html.matchAll(/(?:src|href)=["']([^"']*\/assets\/[^"']+)["']/g);
          for (const m of assetMatches) {
            urls.add(m[1]);
          }
          const relMatches = html.matchAll(/(?:src|href)=["'](\.?\/?assets\/[^"']+)["']/g);
          for (const m of relMatches) {
            urls.add(m[1].startsWith('.') ? m[1] : `./${m[1].replace(/^\/+/, '')}`);
          }
        }
      } catch {
        // ignore parse failure
      }
      await Promise.allSettled(
        Array.from(urls).map(async (u) => {
          try {
            const resp = await fetch(u, { cache: 'reload' });
            if (resp.ok) await cache.put(u, resp);
          } catch {
            // keep installing even if a single optional asset fails
          }
        })
      );
      self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  const isHtmlNav =
    req.mode === 'navigate' ||
    url.pathname === '/' ||
    url.pathname.endsWith('/index.html');

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      if (isHtmlNav) {
        try {
          const net = await fetch(req, { cache: 'no-cache' });
          if (net.ok) {
            cache.put(req, net.clone());
            cache.put('./index.html', net.clone());
          }
          return net;
        } catch {
          const cachedNav = await cache.match(req, { ignoreSearch: true });
          if (cachedNav) return cachedNav;
          const fallback = await cache.match('./index.html');
          if (fallback) return fallback;
          throw new Error('Offline and not cached');
        }
      }

      const cached = await cache.match(req, { ignoreSearch: true });
      if (cached) return cached;
      try {
        const net = await fetch(req);
        if (net.ok) {
          cache.put(req, net.clone());
        }
        return net;
      } catch {
        throw new Error('Offline and not cached');
      }
    })()
  );
});
