const STATIC_CACHE = "mydays-static-v1";
const PAGE_CACHE = "mydays-pages-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== STATIC_CACHE && key !== PAGE_CACHE)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "MYDAYS_CLEAR_PAGES") {
    event.waitUntil(caches.delete(PAGE_CACHE));
  }
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method === "POST") {
    event.respondWith(handleMutation(request));
    return;
  }
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (isStaticAsset(url)) {
    event.respondWith(cacheFirst(request, STATIC_CACHE));
    return;
  }

  if (isDocumentNavigation(request)) {
    event.respondWith(staleWhileRevalidatePage(event, request));
  }
});

function isStaticAsset(url) {
  return (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname === "/favicon.svg" ||
    url.pathname === "/manifest.webmanifest" ||
    url.pathname.startsWith("/icon") ||
    url.pathname.startsWith("/apple-icon")
  );
}

function isDocumentNavigation(request) {
  return request.mode === "navigate" || request.destination === "document";
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

async function staleWhileRevalidatePage(event, request) {
  const cache = await caches.open(PAGE_CACHE);
  const cached = await cache.match(request);
  const networkPromise = fetch(request)
    .then(async (response) => {
      if (shouldCachePage(response)) {
        await cache.put(request, response.clone());
      }
      return response;
    })
    .catch(() => null);

  if (cached) {
    event.waitUntil(
      networkPromise.then(async (response) => {
        if (!response || !response.ok) return;
        const clients = await self.clients.matchAll({ type: "window" });
        for (const client of clients) {
          client.postMessage({ type: "MYDAYS_REFRESH" });
        }
      }),
    );
    return cached;
  }

  const fresh = await networkPromise;
  if (fresh) return fresh;
  return new Response("Ingen anslutning.", {
    status: 503,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

function shouldCachePage(response) {
  if (!response.ok || response.redirected) return false;
  const type = response.headers.get("content-type") || "";
  return type.includes("text/html");
}

async function handleMutation(request) {
  const response = await fetch(request);
  const cache = await caches.open(PAGE_CACHE);
  const keys = await cache.keys();
  await Promise.all(keys.map((key) => cache.delete(key)));
  return response;
}
