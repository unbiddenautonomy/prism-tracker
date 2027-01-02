// Talks to the Google Sheet (or the pretend sheet in dev_server.py).
// Entries wait on the phone until the sheet confirms it has them.
import * as store from './store.js';

export const APP_VERSION = '0.8.2';
const BATCH_SIZE = 200;
const TIMEOUT_MS = 25000;
const STUCK_MS = 60 * 60 * 1000; // failing this long while the phone has internet is a real problem
const SEND_TAG = 'prism-send'; // must match app/sw.js

let state = 'idle'; // idle | local | login | sending | ok | waiting | error
let lastError = '';
let inFlight = null;
let runAgain = false;
let lastConfigPull = 0;
let failingSince = 0;
const statusListeners = new Set();
const configListeners = new Set();

export function onStatus(fn) {
  statusListeners.add(fn);
}

export function onConfigChange(fn) {
  configListeners.add(fn);
}

export function getStatus() {
  const pending = store.pendingEntries().length;
  const { url } = store.sheetConnection();
  let s = state;
  if (!url) s = 'local';
  else if (!store.getSession()) s = 'login';
  else if (s === 'idle' || (s === 'ok' && pending)) s = pending ? 'waiting' : 'ok';
  return { state: s, pending, error: lastError };
}

function setState(s, err) {
  state = s;
  lastError = err || '';
  statusListeners.forEach((fn) => fn(getStatus()));
}

async function post(url, key, body) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    // text/plain avoids the extra "preflight" request that Google Apps Script can't answer.
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({}, body, { key })),
      signal: ctrl.signal,
      redirect: 'follow',
    });
    const text = await res.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      throw new Error(res.ok ? 'not-a-prism-sheet' : 'http-' + res.status);
    }
    if (data.me) store.updateSessionUser(data.me);
    if (!data.ok) {
      // This phone's login was revoked, or the person switched off: back to the login
      // screen. Entries stay on the phone and go up after the next login.
      if (data.error === 'login-needed' && body.token) store.clearSession();
      const err = new Error(data.error || 'sheet-error');
      err.data = data;
      throw err;
    }
    return data;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('timeout');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

export function syncNow(opts) {
  const pullConfig = !!(opts && opts.pullConfig);
  if (inFlight) {
    runAgain = true;
    return inFlight;
  }
  inFlight = run(pullConfig).finally(() => {
    inFlight = null;
    if (runAgain) {
      runAgain = false;
      syncNow();
    }
  });
  return inFlight;
}

// Sends everything waiting, also what was saved while an earlier send was still going.
export async function sendAll() {
  for (let i = 0; i < 4 && store.pendingEntries().length; i++) {
    await syncNow();
    if (lastError || navigator.onLine === false) return;
  }
}

// Every call after login carries this phone's token.
function withToken(body) {
  const ses = store.getSession();
  return Object.assign({}, body, ses && ses.token ? { token: ses.token } : null);
}

// A phone from before 0.4.0 logs itself in as the worker it already was. Only while
// the sheet still allows old phones; otherwise it shows the login screen.
async function upgrade(url, key) {
  const ses = store.getSession();
  const s = store.getSettings();
  try {
    const data = await post(url, key, { action: 'upgrade', worker: ses.user.name, phoneId: store.phoneId(), phone: s.phone, appVersion: APP_VERSION });
    store.setSession(data.token, data.me, '');
    if (data.config && store.setSheetConfig(data.config)) configListeners.forEach((fn) => fn());
    return true;
  } catch (err) {
    const msg = String((err && err.message) || err);
    // The sheet said no: the person logs in instead. A sheet still on the old script
    // doesn't know the word yet; keep the phone as it is and try again next sync.
    if (msg === 'login-needed') store.clearSession();
    throw err;
  }
}

async function call(body) {
  const { url, key } = store.sheetConnection();
  if (!url) throw new Error('no-link');
  return post(url, key, withToken(body));
}

// For numbers the Sheet works out from all entries: this phone's own go up first, so a
// batch deleted a moment ago isn't still counted in the answer.
async function ask(body) {
  await sendAll();
  return call(body);
}

// Keeps the stock numbers from an answer. Not when entries went up while the answer was on
// its way: then nobody can tell whether it counts them. Returns whether it kept them.
function keepStock(data, seen) {
  if (JSON.stringify(store.sentVersions()) !== JSON.stringify(seen)) return false;
  store.setStockCache(data.stock || [], data.today || '', data.finished, seen);
  return true;
}

async function run(pullConfig) {
  const { url, key } = store.sheetConnection();
  const pending = store.pendingEntries();
  if (!url) return setState('local');
  if (!store.getSession()) return setState('login');
  if (!pending.length && !pullConfig && !store.getSession().legacy) return setState('ok');
  if (navigator.onLine === false) return setState('waiting');

  setState('sending');
  if (store.getSession().legacy) {
    try {
      await upgrade(url, key);
    } catch (err) {
      const msg = String((err && err.message) || err);
      if (!store.getSession()) return setState('login');
      if (msg === 'bad-key') return setState('error', msg);
      // An old Sheet script: send the entries the old way, with the key alone.
      if (msg !== 'unknown-action') return setState('waiting', msg);
    }
  }
  const batch = pending.slice(0, BATCH_SIZE).map(store.stripLocal);
  try {
    const s = store.getSettings();
    const data = await post(url, key, withToken({
      action: 'sync',
      phone: s.phone,
      // Only an old Sheet script reads this; the new one takes the name from the login.
      worker: (store.getSession() && store.getSession().user.name) || '',
      appVersion: APP_VERSION,
      entries: batch,
    }));
    const saved = new Set(data.saved || []);
    store.markSent(batch.filter((e) => saved.has(e.id)).map((e) => ({ id: e.id, updatedAt: e.updatedAt })));
    if (data.rejected && data.rejected.length) store.markRejected(data.rejected, batch);
    // Which Code.gs is actually deployed in the sheet, so Settings can say when
    // the script is older than the app (a forgotten "New version" on deploy).
    store.updateSettings({ lastSyncAt: new Date().toISOString(), sheetVersion: String(data.version || '') });
    if (data.sales) store.setSalesLists(data.sales);
    if (data.config) {
      lastConfigPull = Date.now();
      if (store.setSheetConfig(data.config)) configListeners.forEach((fn) => fn());
    }
    if (pending.length > BATCH_SIZE) runAgain = true;
    failingSince = 0;
    setState(store.pendingEntries().length ? 'waiting' : 'ok');
  } catch (err) {
    const msg = String((err && err.message) || err);
    console.warn('Sync failed:', msg);
    // A wrong key or broken sheet needs a person; anything else is probably just no internet.
    if (msg === 'login-needed') return setState('login');
    const needsPerson = msg === 'bad-key' || msg === 'not-a-prism-sheet' || msg.indexOf('sheet-columns') === 0;
    if (!failingSince) failingSince = Date.now();
    // Still not getting through after an hour, with the phone online: the link is
    // wrong or the sheet is gone. Saying "waiting for internet" forever hides that.
    const stuck = navigator.onLine !== false && Date.now() - failingSince > STUCK_MS;
    setState(needsPerson || stuck ? 'error' : 'waiting', msg);
  }
}

// ---- Sending with the app shut ----
// A service worker cannot read the app's own store, so whatever is still waiting is
// mirrored into IndexedDB and the phone is asked to wake the worker when signal
// returns. Android Chrome does this; iPhones don't, and there nothing changes:
// the app sends whenever someone opens it.
async function updateOutbox() {
  const box = self.PrismOutbox;
  if (!box) return;
  try {
    const { url, key } = store.sheetConnection();
    const ses = store.getSession();
    const waiting = store.pendingEntries().slice(0, BATCH_SIZE).map(store.stripLocal);
    if (!url || !ses || !waiting.length) return box.clear();
    const s = store.getSettings();
    await box.save({ url, key, token: ses.token, phone: s.phone, appVersion: APP_VERSION, entries: waiting });
    const reg = navigator.serviceWorker && (await navigator.serviceWorker.ready);
    if (reg && reg.sync) await reg.sync.register(SEND_TAG);
  } catch (err) {
    // Not supported, or storage refused: sending while the app is open still works.
  }
}

// Tick off whatever the worker got through while the app was shut.
async function takeBackgroundResults() {
  const box = self.PrismOutbox;
  if (!box) return;
  try {
    const done = await box.takeSent();
    if (done && done.length) store.markSent(done);
  } catch (err) {
    /* ignore */
  }
}

export function startAutoSync() {
  takeBackgroundResults().then(updateOutbox);
  store.onChange(updateOutbox);
  syncNow({ pullConfig: true });
  setInterval(() => {
    if (store.pendingEntries().length) syncNow();
  }, 2 * 60 * 1000);
  setInterval(() => syncNow({ pullConfig: true }), 15 * 60 * 1000);
  window.addEventListener('online', () => syncNow({ pullConfig: true }));
  if (navigator.serviceWorker) {
    navigator.serviceWorker.addEventListener('message', (ev) => {
      if (ev.data && ev.data.type === 'prism-sent') takeBackgroundResults();
    });
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    takeBackgroundResults();
    if (Date.now() - lastConfigPull > 60 * 1000) syncNow({ pullConfig: true });
  });
}

export async function testConnection() {
  const { url, key } = store.sheetConnection();
  if (!url) throw new Error('no-link');
  return post(url, key, { action: 'ping', phone: store.getSettings().phone });
}

// Stock left of every raw material and finished product (admin and inventory), computed by the sheet from all entries.
export async function fetchStock() {
  for (let i = 0; i < 3; i++) {
    await sendAll();
    const seen = store.sentVersions();
    const data = await call({ action: 'stock' });
    if (data.config && store.setSheetConfig(data.config)) configListeners.forEach((fn) => fn());
    if (keepStock(data, seen)) return;
  }
}

// Saves stock planning values: { global: {...} } or { material, leadTime, orderCost }.
export async function savePlanning(req) {
  const data = await call(Object.assign({ action: 'savePlanning' }, req));
  store.setPlanningCache(data);
  return data;
}

// The admin's Planning screens: stock, reorder plan, forecast and waste cost (admin only).
export async function fetchPlanning() {
  const data = await ask({ action: 'planning' });
  store.setPlanningCache(data);
  if (data.config && store.setSheetConfig(data.config)) configListeners.forEach((fn) => fn());
  return data;
}

// Saves a raw material's low stock alert level in the sheet ('' = no alert).
export async function setLowStock(material, value) {
  const seen = store.sentVersions();
  const data = await call({ action: 'setLowStock', material, value });
  if (data.stock) keepStock(data, seen);
  if (data.config && store.setSheetConfig(data.config)) configListeners.forEach((fn) => fn());
  return data;
}

// Adds or changes a product and its recipe in the sheet (admin).
export async function saveProduct(product) {
  const data = await call(Object.assign({ action: 'saveProduct' }, product));
  if (data.config && store.setSheetConfig(data.config)) configListeners.forEach((fn) => fn());
  return data;
}

// Removes a product from the sheet. Entries already recorded keep their amounts.
export async function deleteProduct(name) {
  const data = await call({ action: 'deleteProduct', name });
  if (data.config && store.setSheetConfig(data.config)) configListeners.forEach((fn) => fn());
  return data;
}

// Month's entries from every phone, for the Report screen.
export async function fetchReport(day) {
  await sendAll();
  const seen = store.sentVersions();
  const data = await call({ action: 'report', day });
  if (data.stock && day === data.today) keepStock(data, seen);
  return data;
}

// Month or year totals, worked out by the Sheet (admin only, like the daily report).
export async function fetchPeriodReport(period, key) {
  return ask({ action: 'report', period, periodKey: key });
}

// ---- Logging in ----

// Before login: how long a PIN can be on this phone. Needs the sheet link and the key.
// (A Sheet script before 0.8.0 sends names instead.)
export async function hello() {
  return call({ action: 'hello', phoneId: store.phoneId(), known: store.knownPeople() });
}

// Whose PIN is this? Only people who have used this phone are looked at.
export async function findPin(pin) {
  return call({ action: 'findPin', pin, phoneId: store.phoneId(), known: store.knownPeople() });
}

async function startSession(data, pin) {
  const pinCheck = data.me.role === 'admin' ? await pinCheckOf(pin) : '';
  store.setSession(data.token, data.me, pinCheck);
  store.updateSettings({ lastSyncAt: new Date().toISOString(), sheetVersion: String(data.version || '') });
  if (data.config && store.setSheetConfig(data.config)) configListeners.forEach((fn) => fn());
  syncNow({ pullConfig: true });
  return data;
}

export async function login(userId, pin) {
  const s = store.getSettings();
  const data = await call({ action: 'login', user: userId, pin, phoneId: store.phoneId(), phone: s.phone, appVersion: APP_VERSION });
  return startSession(data, pin);
}

// An invite: first ask whose it is, then use it with the PIN they chose.
export async function checkInvite(code) {
  return call({ action: 'checkInvite', code });
}

export async function join(code, pin) {
  const s = store.getSettings();
  const data = await call({ action: 'join', code, pin, phoneId: store.phoneId(), phone: s.phone, appVersion: APP_VERSION });
  // The code was enough: the sheet sends the key back, so nobody has to type it.
  if (data.key) store.updateSettings({ sheetKey: data.key });
  return startSession(data, pin);
}

// Sends what is waiting first. Refused ('unsent') while entries can't get through,
// because the next person to log in would send them under their own login.
export async function logout() {
  if (store.pendingEntries().length) await syncNow();
  const left = store.pendingEntries().length;
  if (left) {
    const err = new Error('unsent');
    err.count = left;
    throw err;
  }
  try {
    await call({ action: 'logout' });
  } catch (e) {
    // No signal: the phone forgets the token anyway; the admin can revoke the row.
  }
  store.clearSession();
  setState('login');
}

// The admin's own PIN, kept only as a scramble so the admin screens can ask
// for it again without signal. '' where the browser can't scramble.
export async function pinCheckOf(pin) {
  try {
    const bytes = new TextEncoder().encode(store.phoneId() + '|' + pin);
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
  } catch (e) {
    return '';
  }
}

// ---- The admin's Prices screen ----
// Prices never reach a sales or production login: the sheet refuses these calls.

export async function fetchPrices() {
  return call({ action: 'prices' });
}

export async function savePrice(item) {
  return call(Object.assign({ action: 'savePrice' }, item));
}

export async function saveCustomer(customer) {
  return call(Object.assign({ action: 'saveCustomer' }, customer));
}

export async function deleteCustomer(name) {
  return call({ action: 'deleteCustomer', name });
}

// ---- The admin's People screen ----

export async function listPeople() {
  return call({ action: 'listPeople' });
}

export async function savePerson(person) {
  return call(Object.assign({ action: 'savePerson' }, person));
}

// resetPin: the invite lets them choose a new PIN (forgotten PIN). Otherwise someone
// who already has a PIN only types it on the new phone.
export async function makeInvite(id, resetPin) {
  return call({ action: 'makeInvite', id, resetPin: resetPin === true });
}

export async function revokePhone(phoneIdToRevoke) {
  return call({ action: 'revokePhone', phoneId: phoneIdToRevoke });
}
