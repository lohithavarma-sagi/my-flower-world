// Service worker: offline app shell, push notifications, and notification taps
// that open the right screen (e.g. the Jai Shree Ram interaction).
const VERSION = "mfw-v4";
const SHELL = [
  "/",
  "/index.html",
  "/css/app.css",
  "/js/app.js",
  "/js/lib/api.js",
  "/js/lib/image.js",
  "/js/lib/push.js",
  "/js/lib/settings.js",
  "/js/lib/storage.js",
  "/js/lib/ui.js",
  "/js/lib/verse.js",
  "/js/pages/home.js",
  "/js/pages/jai.js",
  "/js/pages/reminders.js",
  "/js/pages/mantra.js",
  "/js/pages/inspiration.js",
  "/js/pages/collection.js",
  "/js/pages/settings.js",
  "/data/gita-verses.json",
  "/manifest.webmanifest",
  "/icons/icon.svg",
  "/icons/icon-192.png",
  "/icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== "mfw-media" && k !== "mfw-fonts" && k !== "mfw-nav").map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // API: always network (fresh data); never cached.
  if (url.origin === location.origin && url.pathname.startsWith("/api/")) return;

  // Fonts: cache first.
  if (url.hostname.endsWith("fonts.googleapis.com") || url.hostname.endsWith("fonts.gstatic.com")) {
    event.respondWith(cacheFirst("mfw-fonts", req));
    return;
  }
  if (url.origin !== location.origin) return;

  // Bouquet and inspiration images never change once written: cache first.
  if (url.pathname.startsWith("/media/")) {
    event.respondWith(cacheFirst("mfw-media", req));
    return;
  }

  // App shell: network first so updates arrive, cache as offline fallback.
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(async () => (await caches.match(req)) || (req.mode === "navigate" ? caches.match("/index.html") : Response.error())),
  );
});

async function cacheFirst(cacheName, req) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === "opaque") cache.put(req, res.clone());
  return res;
}

// Push: show the notification exactly as the server wrote it. iOS shows the
// app icon, the title in bold and the body below it.
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "My Flower World", body: event.data?.text() };
  }
  const options = {
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    tag: data.tag, // same tag = replaces, never stacks a duplicate
    renotify: false,
    data: { url: data.url || "/#/", kind: data.kind || "other" },
  };
  if (data.body) options.body = data.body;
  event.waitUntil(self.registration.showNotification(data.title || "My Flower World", options));
});

// Where a tapped notification should take the app. Saved first, so even if
// iOS opens the app at its start page the app still finds the right screen
// (see takePendingRoute in js/app.js).
const NAV_CACHE = "mfw-nav";
async function rememberTarget(url) {
  const cache = await caches.open(NAV_CACHE);
  await cache.put("/__pending-route", new Response(JSON.stringify({ url, at: Date.now() }), { headers: { "content-type": "application/json" } }));
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/#/", self.location.origin).href;
  event.waitUntil(
    (async () => {
      await rememberTarget(target);
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin) {
          await client.focus();
          client.postMessage({ type: "navigate", url: target });
          return;
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});
