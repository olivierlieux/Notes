const CACHE_NAME = 'notes-pwa-v58';
const NETWORK_TIMEOUT_MS = 2500;
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
        CORE_ASSETS.map((asset) =>
          fetch(new Request(asset, { cache: 'no-cache' }))
            .then((res) => (res && res.ok ? cache.put(asset, res) : null))
            .catch(() => null)
        )
      )
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Ne jamais mettre en cache les appels Google Apps Script / synchronisation
  if (
    url.hostname.includes('script.google.com') ||
    url.hostname.includes('script.googleusercontent.com')
  ) {
    return;
  }

  // Polices Google Fonts : cache-first avec mise à jour
  if (url.hostname.includes('fonts.googleapis.com') || url.hostname.includes('fonts.gstatic.com')) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(req).then((cached) => {
          const fetched = fetch(req).then((res) => {
            if (res && res.ok) cache.put(req, res.clone());
            return res;
          }).catch(() => cached);
          return cached || fetched;
        })
      )
    );
    return;
  }

  // Fichiers de l'application : revalidation rapide (cache: 'no-cache') avec timeout de 2,5 s
  // avant repli immédiat sur le cache hors-ligne sur réseau lent, tout en mettant à jour le cache en arrière-plan.
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(req, { ignoreSearch: true }).then((cached) => {
          const networkPromise = fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
            .then((res) => {
              if (res && res.ok && !url.search) {
                cache.put(req, res.clone());
              }
              return res;
            });

          if (!cached) {
            return networkPromise.catch(() => cache.match('./index.html'));
          }

          return new Promise((resolve) => {
            let settled = false;
            const timer = setTimeout(() => {
              if (!settled) {
                settled = true;
                resolve(cached);
              }
            }, NETWORK_TIMEOUT_MS);

            networkPromise
              .then((res) => {
                clearTimeout(timer);
                if (!settled) {
                  settled = true;
                  resolve(res);
                }
              })
              .catch(() => {
                clearTimeout(timer);
                if (!settled) {
                  settled = true;
                  resolve(cached);
                }
              });
          });
        })
      )
    );
  }
});
