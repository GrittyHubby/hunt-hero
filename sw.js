/* Hunt Hero service worker.
   - The app's own files are fetched network-first (with a short timeout), so every push reaches installed phones,
     but in a deer stand with one bar of signal the last saved copy opens in a few seconds instead of hanging.
   - Offline, everything that runs on the phone still works: legal light, open seasons, species guides,
     the harvest log, trophy cards and SOS. Weather needs a signal.
   - Species photos you've already viewed are kept (up to 120) so guides still show pictures out in the woods.
   - Weather, county lookup and sound/video searches are never cached here. */
const VERSION = "hh-v1";
const SHELL = `${VERSION}-shell`, FONTS = "hh-fonts", MEDIA = "hh-media";
const KEEP = [SHELL, FONTS, MEDIA];
const SHELL_FILES = ["./", "app.js", "data.js", "manifest.webmanifest",
  "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-192.png", "icons/apple-touch-icon.png", "icons/favicon-32.png"];
const MEDIA_MAX = 120;
const NET_TIMEOUT = 4000;

self.addEventListener("install", e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => !KEEP.includes(k)).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// network first; if it fails or is slower than NET_TIMEOUT and we have a saved copy, use the copy
function networkFirst(req, key){
  return caches.open(SHELL).then(cache => new Promise(resolve => {
    let done = false;
    const finish = r => { if(!done && r){ done = true; resolve(r); } };
    const timer = setTimeout(() => cache.match(key).then(finish), NET_TIMEOUT);
    fetch(req).then(res => {
      if(res.ok) cache.put(key, res.clone());
      clearTimeout(timer); finish(res);
    }).catch(() => {
      clearTimeout(timer);
      cache.match(key).then(hit => {
        if(hit) finish(hit);
        else finish(new Response("Hunt Hero is offline and hasn't been saved on this phone yet. Open it once with a signal.",
          {status: 503, headers: {"Content-Type": "text/plain; charset=utf-8"}}));
      });
    });
  }));
}

// keep the media cache from growing without limit
async function trim(cache, max){
  const keys = await cache.keys();
  for(let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if(req.method !== "GET") return;
  const url = new URL(req.url);

  // the app page itself
  if(req.mode === "navigate" && url.origin === self.location.origin){
    e.respondWith(networkFirst(req, "./"));
    return;
  }
  // our own scripts, icons and manifest
  if(url.origin === self.location.origin){
    e.respondWith(networkFirst(req, req));
    return;
  }
  // Google Fonts: serve the saved copy right away, refresh it in the background
  if(url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com"){
    e.respondWith(caches.open(FONTS).then(async c => {
      const hit = await c.match(req);
      const net = fetch(req).then(res => { if(res.ok || res.type === "opaque") c.put(req, res.clone()); return res; }).catch(() => hit);
      return hit || net;
    }));
    return;
  }
  // species photos from Wikimedia: keep the ones you've seen (fetched with CORS so they don't bloat storage)
  if(url.hostname === "upload.wikimedia.org" && req.destination === "image"){
    e.respondWith(caches.open(MEDIA).then(async c => {
      const hit = await c.match(req.url);
      if(hit) return hit;
      try{
        const res = await fetch(req.url, {mode: "cors", credentials: "omit"});
        if(res.ok){ await c.put(req.url, res.clone()); trim(c, MEDIA_MAX); }
        return res;
      }catch(err){
        return fetch(req);
      }
    }));
    return;
  }
  // everything else (weather, county lookup, sounds, video) goes straight to the network
});
