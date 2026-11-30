// public/service-worker.js

const STATIC_CACHE = "dms-static-v1";
const API_CACHE = "dms-api-v1";

const STATIC_FILES = [
  "/",
  "/index.html",
  "/manifest.json"
];

// Install
self.addEventListener("install", (event) => {
  console.log("🚀 SW Installed");

  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => {
      return cache.addAll(STATIC_FILES);
    })
  );
});

// Activate
self.addEventListener("activate", (event) => {
  console.log("✅ SW Activated");

  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cache) => {
          if (cache !== STATIC_CACHE && cache !== API_CACHE) {
            return caches.delete(cache);
          }
        })
      );
    })
  );
});

// Fetch
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  // Skip non-http/https (like chrome-extension)
  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  // 🔥 NEVER intercept API calls, non-GET requests, or backend server requests
  // Prevents "(from service worker)" 404s, CORS, or stale data issues
  if (
    url.pathname.includes("/api/") ||
    event.request.method !== "GET" ||
    url.port === "3007"
  ) {
    return;
  }

  // Static files
  event.respondWith(
    caches.match(event.request).then((response) => {
      return response || fetch(event.request).catch(() => {
        // Fallback for static files if offline
        return new Response("Offline", { status: 503 });
      });
    })
  );
});