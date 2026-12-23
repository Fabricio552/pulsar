const CACHE_NAME = 'pulsar-v12';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/icon.svg',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/icon-maskable-512.png',
  './assets/apple-touch-icon.png',
  './assets/ejemplo-extracto.csv',
  './src/styles/app.css',
  './src/main.js',
  './src/state/currencies.js',
  './src/state/categories.js',
  './src/state/seedData.js',
  './src/state/store.js',
  './src/engine/healthScore.js',
  './src/engine/leakDetector.js',
  './src/engine/debtPlanner.js',
  './src/engine/decisionEngine.js',
  './src/engine/habitsEngine.js',
  './src/engine/planningEngine.js',
  './src/engine/creditCardEngine.js',
  './src/engine/csvImport.js',
  './src/engine/coach.js',
  './src/components/icons.js',
  './src/components/charts.js',
  './src/components/toast.js',
  './src/components/pwaInstall.js',
  './src/components/transactionModal.js',
  './src/components/csvImportModal.js',
  './src/components/decisionModal.js',
  './src/views/dashboardView.js',
  './src/views/transactionsView.js',
  './src/views/goalsDebtsView.js',
  './src/views/habitsCoachView.js',
  './src/views/settingsView.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).catch(() => undefined)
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
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Network-first with cache fallback so updates apply immediately online and app works offline.
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
        }
        return response;
      })
      .catch(() => caches.match(request).then((cached) => cached || caches.match('./index.html')))
  );
});
