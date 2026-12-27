// Service worker: keeps the app itself available offline.
// Lesson audio packs are saved separately by the page (js/audio.js), so they are not handled here.
const VERSION = "2.14.0";
const SHELL = "fo-shell-" + VERSION;
const FILES = ["./", "index.html", "app.css", "js/app.js", "js/engine.js", "js/audio.js", "js/store.js", "js/check.js", "js/coach.js", "js/voice.js", "js/score.js", "js/read.js", "js/read-core.js", "js/asr-core.js", "js/asr-worker.js", "asr/ort.wasm.bundle.min.mjs", "asr/files.json",
  "course.json", "audio/manifest.json", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png",
  ...["barlow-condensed-latin-500", "barlow-condensed-latin-600", "barlow-condensed-latin-700", "atkinson-hyperlegible-latin-400", "atkinson-hyperlegible-latin-700"].map(f => `fonts/${f}-normal.woff2`),
  "fonts/atkinson-hyperlegible-latin-400-italic.woff2"];

self.addEventListener("install", e => { e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith("fo-shell-") && k !== SHELL).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// GitHub Pages lets browsers reuse a file for 10 minutes, which could mix two versions, so always ask it for the latest.
// App files: try the network first so updates arrive, fall back to the saved copy after 3 s or when offline.
async function networkFirst(req) {
  const cache = await caches.open(SHELL);
  const saved = await cache.match(req, { ignoreSearch: true });
  const fresh = fetch(req, { cache: "no-cache" }).then(res => { if (res.ok) cache.put(req, res.clone()); return res; });
  if (!saved) return fresh;
  fresh.catch(() => {});
  return Promise.race([fresh, new Promise(r => setTimeout(r, 3000))]).then(res => (res && res.ok ? res : saved), () => saved);
}
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET") return;
  if (url.origin !== location.origin || url.pathname.endsWith(".pack") || url.pathname.endsWith(".bin")) return;
  e.respondWith(req.mode === "navigate" ? networkFirst(new Request("index.html")) : networkFirst(req));
});
