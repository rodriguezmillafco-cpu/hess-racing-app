// Guarda la app en el teléfono para que abra sin señal en el kartódromo.
// Los datos (Supabase) nunca se guardan aquí: el checklist tiene su propia copia en el teléfono.
const CACHE = "hess-app-v3";
const BASE = ["./", "index.html", "app.js", "estilos.css", "config.js", "manifest.webmanifest",
  "icono-192.png", "icono-512.png", "apple-touch-icon.png", "galeria.js", "img/logo-placa.png", "img/galeria/314-rotax-m.jpg", "img/galeria/charla-salida-m.jpg",
  "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/dist/umd/supabase.js"];

self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(BASE)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));

// Primero la red (para recibir cambios), con un límite de 4 s; si no hay señal, la copia guardada.
self.addEventListener("fetch", (e) => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== "GET") return;
  if (u.hostname.endsWith("supabase.co") || u.pathname.includes("/pyodide/") || u.pathname.includes("/motor/")) return;
  const guardable = u.origin === self.location.origin || u.hostname === "cdn.jsdelivr.net" || u.hostname.startsWith("fonts.");
  if (!guardable) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const r = await Promise.race([fetch(req), new Promise((_, no) => setTimeout(() => no(new Error("lento")), 4000))]);
      if (r.ok || r.type === "opaque") cache.put(req, r.clone());
      return r;
    } catch (err) {
      const copia = await cache.match(req, { ignoreSearch: true }) || (req.mode === "navigate" ? await cache.match("index.html") : null);
      if (copia) return copia;
      throw err;
    }
  })());
});
