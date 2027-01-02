// Safety net: if the saved copy of the app is damaged and the app can't start, throw
// that copy away and fetch a fresh one, so nobody is stuck on "Loading…". Only the
// saved app files go. The login, settings and entries are kept elsewhere.
// Plain script, loaded before the app, so it works even when the app's own code doesn't.
(function () {
  var KEY = 'prism.rescue.v1';
  var GAP_MS = 2 * 60 * 1000;
  window.addEventListener('load', function () {
    setTimeout(check, 2000);
  });
  window.addEventListener('prism-failed', check); // from main.js: loaded, but could not start
  window.addEventListener('online', function () {
    if (document.readyState === 'complete') check();
  });

  function check() {
    if (window.prismStarted || !window.caches || !navigator.serviceWorker) return;
    try {
      if (Date.now() - (Number(sessionStorage.getItem(KEY)) || 0) < GAP_MS) return;
      sessionStorage.setItem(KEY, String(Date.now()));
    } catch (e) {
      return;
    }
    // Make sure the website answers before deleting anything.
    fetch('sw.js?check=' + Date.now(), { cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) throw new Error('http-' + res.status);
        return caches.keys();
      })
      .then(function (keys) {
        return Promise.all(keys.map(function (k) { return caches.delete(k); }));
      })
      .then(function () {
        return navigator.serviceWorker.getRegistrations();
      })
      .then(function (regs) {
        return Promise.all(regs.map(function (r) { return r.unregister(); }));
      })
      .then(function () {
        if (!window.prismStarted) location.reload();
      })
      .catch(function () {
        // No signal: try again when it returns.
        try { sessionStorage.removeItem(KEY); } catch (e) { /* ignore */ }
      });
  }
})();
