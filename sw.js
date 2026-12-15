/*
 * Para abrir el sistema sin internet: guarda en el equipo las pantallas y el código de la página
 * (nunca los datos: esos los guarda Firestore en su propia copia local, protegida por la sesión).
 * - Pantallas (HTML y .txt de navegación): primero internet; si no hay, la copia guardada.
 * - Código con huella en el nombre (_next/static): la copia guardada; nunca cambia.
 * Solo atiende archivos del propio sitio; Firebase y Google van directo.
 */
const CACHE = "silva-sitio-a0d13178c96c";
const BASE = new URL(self.registration.scope).pathname.replace(/\/$/, "");
const PAGES = ["/", "/cotizaciones/", "/ordenes/", "/clientes/", "/recordatorios/", "/estadisticas/", "/configuracion/"];

async function precache() {
  const c = await caches.open(CACHE);
  const assets = new Set([BASE + "/logo.png", BASE + "/logo-blanco.png", BASE + "/pdf.worker.min.mjs", BASE + "/icon-192.png"]);
  try { // todo el código del build (scripts/sw-manifest.mjs), incluidas las partes que se cargan después
    const m = await (await fetch(BASE + "/sw-assets.json", { cache: "no-cache" })).json();
    for (const f of m.files) assets.add(BASE + f);
  } catch { /* sin lista: se guarda lo que se va usando */ }
  for (const p of PAGES) {
    for (const u of [BASE + p, BASE + p + "index.txt"]) {
      try {
        const r = await fetch(u, { cache: "no-cache" });
        if (!r.ok) continue;
        await c.put(u, r.clone());
        const txt = await r.text();
        for (const m of txt.matchAll(/(?:\/[^"'\s()]*)?\/_next\/static\/[^"'\s()\\]+/g)) {
          const path = m[0].includes(BASE + "/_next/") ? m[0].slice(m[0].indexOf(BASE + "/_next/")) : BASE + m[0].slice(m[0].indexOf("/_next/"));
          assets.add(path);
        }
        for (const m of txt.matchAll(/static\/(?:chunks|css|media)\/[^"'\s()\\]+/g)) assets.add(BASE + "/_next/" + m[0]);
      } catch { /* sin internet al instalar: se llena con el uso */ }
    }
  }
  await Promise.all([...assets].map((a) => c.add(a).catch(() => {})));
}

self.addEventListener("install", (e) => { e.waitUntil(precache().then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

const timeout = (ms) => new Promise((_, rej) => setTimeout(() => rej(new Error("lento")), ms));

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE + "/")) return;
  if (url.pathname === BASE + "/sw.js") return;

  // código con huella: la copia guardada
  if (url.pathname.startsWith(BASE + "/_next/static/")) {
    e.respondWith(caches.open(CACHE).then(async (c) => (await c.match(req)) || fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; })));
    return;
  }
  // pantallas y lo demás del sitio: primero internet (máximo 6 s), si no la copia
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const key = url.pathname.endsWith(".txt") ? url.origin + url.pathname : req; // los .txt de navegación llevan ?_rsc= variable
    try {
      const r = await Promise.race([fetch(req), timeout(6000)]);
      if (r.ok) c.put(key, r.clone());
      return r;
    } catch {
      const hit = (await c.match(key, { ignoreSearch: true })) || (req.mode === "navigate" ? await c.match(BASE + "/") : undefined);
      return hit || new Response("Sin internet y esta pantalla no está guardada en el equipo.", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }
  })());
});
