const CACHE = "onze-agenda-v4.26";

self.addEventListener("install", e => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE).then(c => c.addAll([
      "/Afspraken/",
      "/Afspraken/index.html",
      "/Afspraken/manifest.json"
    ]).catch(() => {}))
  );
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", e => {
  // Alleen GET-verzoeken van dezelfde site afhandelen; de rest (Firebase, API's) gaat direct naar het netwerk
  if(e.request.method !== "GET") return;
  if(new URL(e.request.url).origin !== self.location.origin) return;
  if(new URL(e.request.url).pathname.endsWith(".apk")) return;   // app-download nooit uit cache
  // Altijd netwerk-eerst voor HTML (zodat updates direct zichtbaar zijn)
  if(e.request.mode === "navigate" || e.request.destination === "document"){
    e.respondWith(
      fetch(e.request).then(r => {
        const clone = r.clone();
        caches.open(CACHE).then(c => c.put(e.request, clone));
        return r;
      }).catch(() => caches.match(e.request))
    );
    return;
  }
  // Cache-first voor overige assets
  e.respondWith(
    caches.match(e.request).then(cached => cached || fetch(e.request))
  );
});

// ── PUSHMELDINGEN ───────────────────────────────────────────────
// Berichten komen via Firebase Cloud Messaging binnen (verstuurd door de Cloudflare Worker).
self.addEventListener("push", e => {
  let p = {};
  try { p = e.data ? e.data.json() : {}; }
  catch(_) { p = { data: { body: e.data ? e.data.text() : "" } }; }
  const d = Object.assign({}, p.notification || {}, p.data || {});
  const title = d.title || "Onze Agenda";
  const opts = {
    body: d.body || "",
    icon: "/Afspraken/icon-192.png",
    data: { url: d.url || "/Afspraken/" },
    vibrate: [200, 100, 200]
  };
  if(d.tag){ opts.tag = d.tag; opts.renotify = true; }
  e.waitUntil(self.registration.showNotification(title, opts));
});

self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "/Afspraken/";
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
      for(const c of list){
        if(c.url.includes("/Afspraken/") && "focus" in c) return c.focus();
      }
      return self.clients.openWindow(url);
    })
  );
});
