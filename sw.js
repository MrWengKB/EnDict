/*
 * Offline support.
 * - Page, scripts and styles: network first, cache when offline or slow, so updates arrive by themselves.
 * - Dictionary data (?v=... in the address): cache first, because that version never changes.
 */
const CORE = 'endict-core';
const DATA = 'endict-data-';
const TIMEOUT_MS = 3000;
const FILES = ['./', 'about.html', 'style.css', 'js/forms.js', 'js/app.js', 'data/index.json',
  'manifest.webmanifest', 'favicon.svg?v=2', 'icons/icon-192.png?v=2', 'icons/icon-512.png?v=2', 'icons/apple-touch-icon.png?v=2', 'icons/icon-512-maskable.png?v=2', 'LICENSE-DATA.md'];

const dataCache = v => DATA + v;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const core = await caches.open(CORE);
    await core.addAll(FILES.map(f => new Request(f, { cache: 'reload' })));
    const { version } = await (await core.match('data/index.json')).json();
    const list = 'data/words.txt?v=' + version;
    const data = await caches.open(dataCache(version));
    if (!(await data.match(list))) await data.add(list);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', event => {
  const req = event.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/download/')) return;
  const v = url.searchParams.get('v');
  event.respondWith(v && url.pathname.includes('/data/') ? cacheFirst(req, v) : networkFirst(event));
});

async function cacheFirst(req, v) {
  const cache = await caches.open(dataCache(v));
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) await cache.put(req, res.clone()).catch(() => {});
  return res;
}

async function networkFirst(event) {
  const req = event.request, cache = await caches.open(CORE);
  const net = fetch(req).then(async res => {
    if (res.ok) {
      const copy = res.clone();
      if (req.url.endsWith('/data/index.json')) await dropOld(res.clone());
      await cache.put(req, copy);
    }
    return res;
  });
  event.waitUntil(net.catch(() => {}));
  const slow = new Promise(r => setTimeout(r, TIMEOUT_MS));
  const first = await Promise.race([net.catch(() => null), slow]);
  if (first) return first;
  return (await cache.match(req, { ignoreSearch: true })) || net;
}

// A new dictionary version replaces the old one
async function dropOld(res) {
  const { version } = await res.json();
  for (const k of await caches.keys()) {
    if (k.startsWith(DATA) && k !== dataCache(version)) await caches.delete(k);
  }
}
