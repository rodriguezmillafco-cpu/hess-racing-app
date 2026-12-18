// Guarda la app en el teléfono para que abra sin señal en el kartódromo.
// Los datos (Supabase) nunca se guardan aquí: el checklist tiene su propia copia en el teléfono.
const CACHE = "hess-app-v4";
const BASE = ["./", "index.html", "app.js", "estilos.css", "config.js", "manifest.webmanifest",
  "icono-192.png", "icono-512.png", "apple-touch-icon.png", "galeria.js", "img/logo-placa.png", "img/autoservice-40.png", "img/autoservice-80.png", "img/galeria/314-rotax-m.jpg", "img/galeria/charla-salida-m.jpg",
  "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/dist/umd/supabase.js"];

self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(BASE)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));

// Una página que llegó tras una redirección no se puede devolver tal cual a una navegación: se copia.
const sinRedireccion = (r) => (r.redirected ? r.blob().then((b) => new Response(b, { status: r.status, statusText: r.statusText, headers: r.headers })) : r);
// Primero la red (para recibir cambios), con un límite de 4 s; si no hay señal, la copia guardada.
// El código de la app (páginas, js, css) se pide sin la copia del navegador ("no-cache"): GitHub Pages la deja 10 minutos y
// así un cambio publicado llega al tiro. Las fotos sí usan la copia del navegador (casi nunca cambian).
self.addEventListener("fetch", (e) => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== "GET") return;
  if (u.hostname.endsWith("supabase.co") || u.pathname.includes("/pyodide/") || u.pathname.includes("/motor/")) return;
  const guardable = u.origin === self.location.origin || u.hostname === "cdn.jsdelivr.net" || u.hostname.startsWith("fonts.");
  if (!guardable) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const codigo = u.origin === self.location.origin && (req.mode === "navigate" || /\.(js|css|html|webmanifest)$|\/$/.test(u.pathname));
      const pedido = codigo ? fetch(req.url, { cache: "no-cache", credentials: "same-origin" }).then(sinRedireccion) : fetch(req);
      const r = await Promise.race([pedido, new Promise((_, no) => setTimeout(() => no(new Error("lento")), 4000))]);
      if (r.ok || r.type === "opaque") cache.put(req, r.clone());
      return r;
    } catch (err) {
      const copia = await cache.match(req, { ignoreSearch: true }) || (req.mode === "navigate" ? await cache.match("index.html") : null);
      if (copia) return copia;
      throw err;
    }
  })());
});
