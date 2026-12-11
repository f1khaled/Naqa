// نَقَاء — offline cache. The page itself is network-first (so an update shows on the next open),
// everything else cache-first with a background refresh.
const CACHE = 'naqa-v28';
const MEDIA = 'naqa-media'; // voice messages survive app updates
const SHELL = ['./', './index.html', './manifest.webmanifest', './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png', './fonts/readex-pro-arabic-400-normal.woff2', './fonts/readex-pro-arabic-600-normal.woff2'];
// cache: 'reload' skips the browser's HTTP cache, so a new version never stores the old page
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    // pages from v25 and older have no code to reload into an update: move them once, right away
    const fromOld = keys.some(k => /^naqa-v([1-9]|1\d|2[0-5])$/.test(k));
    await Promise.all(keys.filter(k => k !== CACHE && k !== MEDIA).map(k => caches.delete(k)));
    await self.clients.claim();
    // not awaited: the reload's own request waits for this activation to finish
    if (fromOld) self.clients.matchAll({ type: 'window' }).then(wins => wins.forEach(w => { try { w.navigate(w.url).catch(() => {}); } catch (err) {} }));
  })());
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const cacheable = url.origin === location.origin;
  if (!cacheable) return;
  // the page: ask the network first (briefly), fall back to the saved copy when offline or slow
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 4000);
      try {
        const res = await fetch(req.url, { cache: 'no-cache', signal: ctl.signal, credentials: 'same-origin' });
        clearTimeout(t);
        if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put('./index.html', copy)); return res; }
        throw new Error('bad response');
      } catch (err) {
        clearTimeout(t);
        return (await caches.match(req, { ignoreSearch: true })) || (await caches.match('./index.html')) || (await caches.match('./')) || Response.error();
      }
    })());
    return;
  }
  // voice messages: once downloaded they never change, so no background refresh
  if (url.pathname.includes('/media/audio/')) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => { if (res && res.ok) { const copy = res.clone(); caches.open(MEDIA).then(c => c.put(req, copy)); } return res; })));
    return;
  }
  e.respondWith(caches.match(req).then(hit => {
    const net = fetch(req).then(res => {
      if (res && (res.ok || res.type === 'opaque')) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => hit);
    return hit || net;
  }));
});
