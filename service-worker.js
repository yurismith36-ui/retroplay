const CACHE_VERSION = "retroplay-streaming-v3";
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const IMAGE_CACHE = `${CACHE_VERSION}-images`;
const APP_SHELL = [
  "./",
  "./index.html",
  "./css/streaming.css?v=streaming-1-0",
  "./js/boot.js?v=streaming-1-0",
  "./js/app.js?v=organizado-1-0",
  "./login.html",
  "./conta.html",
  "./js/supabase.js?v=auth-1-0",
  "./js/auth.js?v=streaming-1-0",
  "./js/cloud.js?v=auth-1-0",
  "./js/console-corner.js?v=streaming-1-0",
  "./dados/games.json",
  "./assets/icone-controle.svg"
];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(STATIC_CACHE).then(cache => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(key => !key.startsWith(CACHE_VERSION)).map(key => caches.delete(key))
    ))
  );
  self.clients.claim();
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const isNavigation = request.mode === "navigate";
  const isCatalog = url.pathname.endsWith("/dados/games.json");
  const isImage = request.destination === "image";
  const isStaticAsset = ["script", "style", "font", "manifest"].includes(request.destination);

  // ROMs, saves e qualquer outro download feito pelo emulador passam direto para a rede.
  // Guardar uma ROM grande (ex.: N64 de 32 MB) no cache derruba o download no iPhone.
  if (!isNavigation && !isCatalog && !isImage && !isStaticAsset) return;

  if (isNavigation || isCatalog) {
    event.respondWith(networkFirst(request));
    return;
  }

  if (isImage) {
    event.respondWith(staleWhileRevalidate(request, IMAGE_CACHE));
    return;
  }
  event.respondWith(staleWhileRevalidate(request, STATIC_CACHE));
});

async function networkFirst(request) {
  try {
    const response = await fetch(request);
    const cache = await caches.open(STATIC_CACHE);
    cache.put(request, response.clone());
    return response;
  } catch (error) {
    return (await caches.match(request)) || (await caches.match("./index.html"));
  }
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const network = fetch(request).then(response => {
    if (response.ok) cache.put(request, response.clone());
    return response;
  }).catch(() => cached);
  return cached || network;
}
