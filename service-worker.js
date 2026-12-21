/* WavePlay service worker — app shell caching, honest offline behaviour.
 * Never caches remote audio, range requests, or non-GET traffic.
 */
const VERSION = "waveplay-v1.10.0";
const PRECACHE = [
  "./",
  "./.nojekyll",
  "./404.html",
  "./assets/audio/waveplay-sample.wav",
  "./assets/css/app.css",
  "./assets/css/base.css",
  "./assets/css/pages.css",
  "./assets/icons/apple-touch-icon.png",
  "./assets/icons/favicon-32.png",
  "./assets/icons/icon-128.png",
  "./assets/icons/icon-144.png",
  "./assets/icons/icon-152.png",
  "./assets/icons/icon-16.png",
  "./assets/icons/icon-180.png",
  "./assets/icons/icon-192.png",
  "./assets/icons/icon-256.png",
  "./assets/icons/icon-32.png",
  "./assets/icons/icon-384.png",
  "./assets/icons/icon-48.png",
  "./assets/icons/icon-512.png",
  "./assets/icons/icon-64.png",
  "./assets/icons/icon-96.png",
  "./assets/icons/logo-1024.png",
  "./assets/icons/maskable-512.png",
  "./audio-embed-generator/index.html",
  "./audio-url-player/index.html",
  "./docs/index.html",
  "./embed-generator/index.html",
  "./embed/index.html",
  "./help/index.html",
  "./index.html",
  "./install/index.html",
  "./manifest.webmanifest",
  "./mp3-player/index.html",
  "./online-audio-player/index.html",
  "./play/index.html",
  "./privacy/index.html",
  "./src/app.js",
  "./src/audio/effects.js",
  "./src/audio/engine.js",
  "./src/audio/eq.js",
  "./src/audio/metadata.js",
  "./src/audio/support.js",
  "./src/audio/visualizer.js",
  "./src/core/build.js",
  "./src/core/dom.js",
  "./src/core/format.js",
  "./src/core/paths.js",
  "./src/core/settings.js",
  "./src/library/db.js",
  "./src/library/library.js",
  "./src/pages/docs.js",
  "./src/pages/embed-generator.js",
  "./src/pages/embed.js",
  "./src/pages/play.js",
  "./src/pages/static.js",
  "./src/pages/support.js",
  "./src/pages/tools.js",
  "./src/player/player.js",
  "./src/pwa/pwa.js",
  "./src/support/gate.js",
  "./src/tools/audio-io.js",
  "./src/ui/cover.js",
  "./src/ui/feedback.js",
  "./src/ui/fppanel.js",
  "./src/ui/icons.js",
  "./src/ui/overlays.js",
  "./src/ui/panel-eq.js",
  "./src/ui/panel-sound.js",
  "./src/ui/panel-viz.js",
  "./src/ui/playerbar.js",
  "./src/ui/router.js",
  "./src/ui/settings-view.js",
  "./src/ui/trackrow.js",
  "./src/ui/views.js",
  "./src/url/openurl.js",
  "./src/url/urlplay.js",
  "./support/index.html",
  "./terms/index.html",
  "./tools/index.html",
  "audio-embed-generator/",
  "audio-url-player/",
  "docs/",
  "embed-generator/",
  "embed/",
  "help/",
  "install/",
  "mp3-player/",
  "online-audio-player/",
  "play/",
  "privacy/",
  "support/",
  "terms/",
  "tools/",
];

const OFFLINE_FALLBACKS = ["index.html", "./"];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    // addAll fails entirely if one URL 404s, so add individually.
    await Promise.all(PRECACHE.map(async (url) => {
      try {
        const res = await fetch(new Request(url, { cache: "reload" }));
        if (res && (res.ok || res.type === "opaque")) await cache.put(url, res.clone());
      } catch { /* a single missing asset must not break the install */ }
    }));
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type === "SKIP_WAITING") self.skipWaiting();
});

async function cacheFirst(request, cache) {
  const hit = await cache.match(request, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(request);
  if (res && res.ok && res.type === "basic") cache.put(request, res.clone());
  return res;
}

async function networkFirst(request, cache) {
  try {
    const res = await fetch(request);
    if (res && res.ok && res.type === "basic") cache.put(request, res.clone());
    return res;
  } catch {
    const url = new URL(request.url);
    const candidates = [
      request,
      url.pathname,
      `${url.pathname.replace(/\/$/, "")}/index.html`,
      `${url.pathname}index.html`,
      ...OFFLINE_FALLBACKS,
    ];
    for (const key of candidates) {
      const hit = await cache.match(key, { ignoreSearch: true });
      if (hit) return hit;
    }
    return new Response(
      "<!doctype html><meta charset=utf-8><title>Offline — WavePlay</title><body style='font-family:system-ui;background:#0b0d12;color:#f4f5fa;padding:40px;text-align:center'><h1>You are offline</h1><p>This page is not cached yet. Reconnect to load it, or open the installed WavePlay app.</p>",
      { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // never touch remote audio or third parties
  if (request.headers.has("range")) return;        // media seeking must reach the network
  if (url.pathname.endsWith("service-worker.js")) return;

  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    if (request.mode === "navigate") return networkFirst(request, cache);
    return cacheFirst(request, cache);
  })());
});
