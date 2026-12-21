// Plan 74 offline service worker. Hand-written: no Workbox/Serwist
// dependency is installed in this repo, so the three strategies the plan
// names are implemented directly. Cache names and caps mirror
// lib/offline.ts; scripts/verify-offline.ts asserts they stay in step.
//
// Rules that must not regress:
// - Non-GET requests are network-only. Nothing is ever reported as sent
//   when it was not; queued submissions live in the page outbox.
// - Responses the server marked no-store or private are never cached
//   (plan 43 posture). That includes /api/* today, which next.config.mjs
//   serves no-store, so event data reaches the device through explicit
//   packs in IndexedDB, not through this cache.
// - Error responses are never cached.
// - Tiles are cached only after the reader views them, bounded and
//   evicted oldest-first. Packs never bulk-download tiles: the base map
//   is OpenStreetMap raster tiles and its usage policy discourages bulk
//   downloading.
// - A PMTiles archive is never precached. It is served from the tile
//   cache with range-request support: a cached full 200 is sliced into a
//   206, because precache replay of a full response breaks PMTiles.
// - Updates never force a reload. A waiting worker activates only when
//   the page posts SKIP_WAITING after the reader accepts the prompt.

const VERSION = "v1";
const SHELL_CACHE = "hm-shell-" + VERSION;
const TILE_CACHE = "hm-tiles-" + VERSION;
const DATA_CACHE = "hm-data-" + VERSION;
const KNOWN_CACHES = [SHELL_CACHE, TILE_CACHE, DATA_CACHE];
const PRECACHE_URLS = ["/map", "/offline", "/manifest.webmanifest"];
const TILE_MAX_ENTRIES = 1500;
const TILE_HOSTS = [
  "tile.openstreetmap.org",
  "vtiles.openhistoricalmap.org",
  "basemap.nationalmap.gov",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) =>
      // addAll is all-or-nothing; cache each URL on its own so one failed
      // page cannot block the whole install.
      Promise.all(
        PRECACHE_URLS.map((url) =>
          cache.add(url).catch(() => undefined),
        ),
      ),
    ),
  );
  // No skipWaiting here: an update waits for the reader (see message
  // handler). A first install has no incumbent and activates at once.
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("hm-") && !KNOWN_CACHES.includes(key))
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
  } else if (data.type === "CACHE_URLS" && Array.isArray(data.urls)) {
    event.waitUntil(
      caches.open(SHELL_CACHE).then((cache) =>
        Promise.all(
          data.urls
            .filter((url) => typeof url === "string" && url.startsWith("/"))
            .map((url) => cache.add(url).catch(() => undefined)),
        ),
      ),
    );
  } else if (data.type === "WARM_PMTILES" && typeof data.url === "string") {
    // One non-ranged fetch, because a ranged request can never populate
    // the cache on its own.
    event.waitUntil(
      caches.open(TILE_CACHE).then((cache) =>
        fetch(data.url)
          .then((res) => {
            if (res.ok) return cache.put(data.url, res);
            return undefined;
          })
          .catch(() => undefined),
      ),
    );
  }
});

// Background Sync (Chromium): wake open pages to flush the outbox. The
// queue itself lives in IndexedDB owned by the page; with no page open
// nothing is sent and nothing is claimed sent.
self.addEventListener("sync", (event) => {
  if (event.tag === "hm-outbox") {
    event.waitUntil(
      self.clients
        .matchAll({ type: "window" })
        .then((clients) =>
          clients.forEach((client) =>
            client.postMessage({ type: "FLUSH_OUTBOX" }),
          ),
        ),
    );
  }
});

function isCacheable(response) {
  if (!response || response.status !== 200) return false;
  const cc = (response.headers.get("cache-control") || "").toLowerCase();
  return !cc.includes("no-store") && !cc.includes("private");
}

async function trimTileCache(cache) {
  const keys = await cache.keys();
  const excess = keys.length - TILE_MAX_ENTRIES;
  for (let i = 0; i < excess; i += 1) {
    // Cache keys come back in insertion order: oldest first.
    await cache.delete(keys[i]);
  }
}

async function cacheFirst(request, cacheName, trim) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (isCacheable(response) || response.type === "opaque") {
    // Opaque tile responses (no-cors images) carry no readable headers;
    // caching them is the viewed-tile cache. Status is 0 for opaque.
    if (response.type === "opaque" || isCacheable(response)) {
      await cache.put(request, response.clone());
      if (trim) await trimTileCache(cache);
    }
  }
  return response;
}

async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (isCacheable(response)) {
      await cache.put(request, response.clone());
    }
    return response;
  } catch (err) {
    const hit = await cache.match(request);
    if (hit) return hit;
    throw err;
  }
}

// PMTiles: serve a 206 slice from a cached full response. A ranged
// request that misses the cache goes to the network untouched and is
// never stored, since storing a partial body under the archive URL
// would poison later reads.
async function pmtiles(request) {
  const cache = await caches.open(TILE_CACHE);
  const range = request.headers.get("range");
  const cached = await cache.match(request.url);
  if (cached && range) {
    const match = /^bytes=(\d+)-(\d*)$/.exec(range);
    if (match) {
      const body = await cached.clone().arrayBuffer();
      const start = Number(match[1]);
      const end = match[2] ? Math.min(Number(match[2]), body.byteLength - 1) : body.byteLength - 1;
      if (start <= end) {
        return new Response(body.slice(start, end + 1), {
          status: 206,
          headers: {
            "content-type": cached.headers.get("content-type") || "application/octet-stream",
            "content-range": "bytes " + start + "-" + end + "/" + body.byteLength,
            "accept-ranges": "bytes",
          },
        });
      }
    }
  }
  if (cached && !range) return cached;
  const response = await fetch(request);
  if (!range && isCacheable(response)) {
    await cache.put(request.url, response.clone());
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return; // network-only, never cached

  const url = new URL(request.url);

  if (url.pathname.endsWith(".pmtiles")) {
    event.respondWith(pmtiles(request));
    return;
  }

  if (TILE_HOSTS.includes(url.hostname)) {
    event.respondWith(cacheFirst(request, TILE_CACHE, true));
    return;
  }

  if (url.origin !== self.location.origin) return; // other cross-origin: network

  // Sign-in, sign-out and the Auth0 callback are left wholly to the
  // browser: they redirect across origins and set cookies, and a cached
  // or offline copy of any of them would be wrong.
  if (url.pathname.startsWith("/auth/")) return;

  if (request.mode === "navigate") {
    event.respondWith(
      networkFirst(request, SHELL_CACHE).catch(async () => {
        const cache = await caches.open(SHELL_CACHE);
        return (
          (await cache.match("/offline")) ||
          new Response("Offline. Reconnect and try again.", {
            status: 503,
            headers: { "content-type": "text/plain" },
          })
        );
      }),
    );
    return;
  }

  if (url.pathname.startsWith("/_next/static/")) {
    // Content-hashed, immutable in production: CacheFirst.
    event.respondWith(cacheFirst(request, SHELL_CACHE, false));
    return;
  }

  if (url.pathname.startsWith("/api/")) {
    // NetworkFirst with cached fallback, but isCacheable refuses the
    // no-store responses the API sends today, so in practice this is
    // network-only until plan 43/59 set a cacheable read posture.
    event.respondWith(networkFirst(request, DATA_CACHE));
    return;
  }

  event.respondWith(networkFirst(request, DATA_CACHE));
});
