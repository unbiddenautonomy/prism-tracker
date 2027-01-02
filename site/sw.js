// Offline support. Answers from the saved copy, so the app opens at once even on a
// weak signal. A new version is fetched whole, next to the old one, and only replaces
// it when every file has arrived; js/update.js then restarts the app on it.
const VERSION = 'prism-20270102-112137'; // tools/make_website.py stamps a new value for each upload
// Pages use their clean addresses ('./' and './admin'); Cloudflare redirects the .html names,
// and a saved redirect can't be used to open a page offline.
const SEND_TAG = 'prism-send';
// Sending with the app shut needs the waiting list; if this can't be loaded the app
// still works and still sends whenever it is open.
try {
  importScripts('./js/outbox.js');
} catch (err) {
  console.warn('Background sending unavailable:', err);
}

const CORE = [
  './',
  './admin',
  './js/outbox.js',
  './js/rescue.js',
  './js/update.js',
  './css/app.css',
  './config.json',
  './manifest.webmanifest',
  './admin.webmanifest',
  './js/main.js',
  './js/theme-boot.js',
  './js/admin-boot.js',
  './js/nav.js',
  './js/lock.js',
  './js/install.js',
  './js/store.js',
  './js/sync.js',
  './js/ui.js',
  './js/i18n.js',
  './js/icons.js',
  './js/charts.js',
  './js/recipes.js',
  './js/report.js',
  './js/screens/home.js',
  './js/screens/who.js',
  './js/screens/production.js',
  './js/screens/waste.js',
  './js/screens/saved.js',
  './js/screens/log.js',
  './js/screens/report-view.js',
  './js/screens/settings.js',
  './js/screens/stock.js',
  './js/screens/finished.js',
  './js/screens/recipes.js',
  './js/screens/people.js',
  './js/screens/sale.js',
  './js/screens/prices.js',
  './js/screens/planning.js',
  './js/screens/reorder.js',
  './js/screens/forecast.js',
  './js/screens/priority.js',
  './js/screens/losses.js',
  './js/screens/count.js',
  './js/screens/alerts.js',
  './js/screens/find.js',
  './icons/app-192.png',
  './icons/admin-192.png',
  './icons/favicon-64.png',
  './icons/admin-favicon-64.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      // 'no-cache': ask the website for each file, never a copy the browser kept.
      .then((cache) => cache.addAll(CORE.map((url) => new Request(url, { cache: 'no-cache' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  // Only this site's own files. Entries going to the Google Sheet are never touched.
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(savedFirst(req));
});

// The saved copy goes back straight away. Waiting for the internet first used to hold
// the app up for about 20 seconds on a weak signal. Saved files are not replaced one by
// one: old and new files mixed together may not start. make_website.py stamps a new
// VERSION on every upload, so "install" above fetches the whole set again.
async function savedFirst(req) {
  const cache = await caches.open(VERSION);
  const saved = (await cache.match(req, { ignoreSearch: true })) || (await pageFallback(cache, req));
  if (saved && VERSION !== 'prism-dev') return saved;
  const fresh = fetch(req).then((res) => {
    // Files outside the list (and every file while developing) are kept as they come.
    // A full phone can refuse the save; the page is served either way.
    if (res && res.ok && res.type === 'basic' && !/\/sw\.js$/.test(new URL(req.url).pathname)) cache.put(req, res.clone()).catch(() => {});
    return res;
  });
  if (!saved) return fresh;
  fresh.catch(() => {}); // no signal: the saved copy has already gone back
  return saved;
}

// ---- Sending with the app shut ----
// Android Chrome wakes the worker when the phone has signal again. iPhones don't
// support this, so there the app sends whenever someone opens it, as before.
self.addEventListener('sync', (event) => {
  if (event.tag === SEND_TAG) event.waitUntil(sendWaiting());
});

async function sendWaiting() {
  if (!self.PrismOutbox) return;
  const box = await self.PrismOutbox.read();
  if (!box || !box.url || !box.token || !box.entries || !box.entries.length) return;
  const res = await fetch(box.url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: 'sync',
      key: box.key,
      token: box.token,
      phone: box.phone,
      appVersion: box.appVersion,
      entries: box.entries,
    }),
    redirect: 'follow',
  });
  const data = JSON.parse(await res.text());
  // Logged out or revoked: nothing more to do here. The entries stay in the app,
  // which shows the login screen and sends them after the next login.
  if (!data.ok && data.error === 'login-needed') return self.PrismOutbox.clear();
  // Throwing asks the phone to try again later, which is what a weak signal needs.
  if (!data.ok) throw new Error(data.error || 'sheet-error');
  const saved = data.saved || [];
  // Refused ones are left to the app, which shows why when it next sends them.
  const refused = (data.rejected || []).map((r) => r.id);
  const done = box.entries.filter((e) => saved.indexOf(e.id) >= 0);
  if (done.length) await self.PrismOutbox.addSent(done.map((e) => ({ id: e.id, updatedAt: e.updatedAt })));
  const left = box.entries.filter((e) => saved.indexOf(e.id) < 0 && refused.indexOf(e.id) < 0);
  if (left.length) await self.PrismOutbox.save(Object.assign({}, box, { entries: left }));
  else await self.PrismOutbox.clear();
  // If a copy of the app happens to be open, let it tick the entries off at once.
  const open = await self.clients.matchAll({ includeUncontrolled: true });
  open.forEach((c) => c.postMessage({ type: 'prism-sent' }));
}

// Pages are saved under their clean addresses ('./' and './admin').
function pageFallback(cache, req) {
  if (req.mode !== 'navigate') return undefined;
  return cache.match(new URL(req.url).pathname.endsWith('/admin') ? './admin' : './');
}
