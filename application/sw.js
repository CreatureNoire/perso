// Changer la révision à chaque publication de nouveaux fichiers de l’application.
const revision = '1';
const scope = self.registration.scope;
const cachePrefix = 'a-deux:static:' + encodeURIComponent(scope) + ':';
const cacheName = cachePrefix + revision;
const shellPaths = [
  'index.html',
  'manifest.webmanifest',
  'app.js',
  'firebase.js',
  'motion.js',
  'start.css',
  'workspace.css',
  'vendor/gsap.min.js',
  'assets/bricolage.woff2',
  'assets/dm-sans.woff2',
  'assets/cover.webp',
  'assets/icon.svg',
  'assets/icon-180.png',
  'assets/icon-192.png',
  'assets/icon-512.png'
];
const staticURLs = new Set(shellPaths.map(path => new URL(path, scope).href));
const indexURL = new URL('index.html', scope).href;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    // addAll est atomique : une ressource absente conserve la version active.
    await cache.addAll([...staticURLs].map(url => new Request(url, { cache: 'reload', redirect: 'error' })));
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const previous = (await caches.keys()).filter(name => name.startsWith(cachePrefix) && name !== cacheName);
    await Promise.all(previous.map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('authorization') || request.headers.has('range')) return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  let resource = url.href;
  if (request.mode === 'navigate') {
    const entry = url.origin + url.pathname;
    if (entry !== scope && entry !== indexURL) return;
    if ([...url.searchParams.keys()].some(key => key !== 'local' && key !== 'saisie')) return;
    resource = indexURL;
  }
  if (!staticURLs.has(resource)) return;

  // Seule la copie installée peut être servie hors ligne ; aucune réponse à une
  // requête de l’utilisateur n’est ajoutée au cache, même en cas d’absence.
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    return (await cache.match(resource)) || fetch(request);
  })());
});
