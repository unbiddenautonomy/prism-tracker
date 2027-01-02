// Keeps everything this phone knows: its settings, its entries, and the latest
// recipes from the Google Sheet. Saved in the browser's localStorage so entries
// survive closing the app. (On Android this can later be swapped for native storage.)
import { normalizeConfig, localYmd, localHm, addDays } from './recipes.js';

const KEYS = {
  entries: 'prism.entries.v1',
  settings: 'prism.settings.v1',
  sheetConfig: 'prism.sheetConfig.v1',
  stock: 'prism.stock.v1',
  planning: 'prism.planning.v1', // admin: the sheet's last plan, forecast and waste cost
  sales: 'prism.sales.v1', // { customers: [names], units: { product: unit } } – never a price
  session: 'prism.session.v1', // { token, user: { id, name, name_hi, role, pinLength }, pinCheck, at }
};
const KEEP_SENT_DAYS = 62; // entries already in the sheet are kept on the phone this long

let builtIn = null;
let builtInSheet = { url: '', key: '' };
let entries = [];
let settings = {};
let sheetCfg = null; // { config, at }
let session = null;
const listeners = new Set();

function read(key, fallback) {
  try {
    const s = localStorage.getItem(key);
    return s ? JSON.parse(s) : fallback;
  } catch (e) {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    console.error('Could not save', key, e);
    return false;
  }
}

function emit() {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch (e) {
      console.error(e);
    }
  });
}

export function onChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export async function init() {
  const res = await fetch('config.json', { cache: 'no-store' });
  if (!res.ok) throw new Error('config.json not found (' + res.status + ')');
  const raw = await res.json();
  builtIn = normalizeConfig(raw);
  builtInSheet = { url: String((raw.sheet && raw.sheet.url) || ''), key: String((raw.sheet && raw.sheet.key) || '') };
  entries = read(KEYS.entries, []);
  if (!Array.isArray(entries)) entries = [];
  settings = read(KEYS.settings, {}) || {};
  sheetCfg = read(KEYS.sheetConfig, null);
  // A phone set up with the same link the website carries follows the website from now
  // on, so if the Sheet ever gets a new link, no phone has to be set up again.
  if (settings.sheetUrl && String(settings.sheetUrl).trim() === builtInSheet.url) {
    delete settings.sheetUrl;
    write(KEYS.settings, settings);
  }
  session = read(KEYS.session, null);
  if (!session || !session.token || !session.user) session = null;
  // Phones from before this list: whoever is logged in, and whoever recorded something on it.
  if (!Array.isArray(settings.known)) {
    if (session) remember(session.user.id);
    entries.forEach((e) => remember(e.userId));
  }
  // A phone that was in use before logins existed: it keeps working as the worker it
  // already was, and logs itself in at its next sync (sync.js). Nobody types anything.
  if (!session && settings.worker && sheetConnection().url && sheetConnection().key) {
    session = { token: '', user: { id: '', name: String(settings.worker), name_hi: '', role: 'worker', pinLength: 4 }, pinCheck: '', legacy: true };
  }
  if (!settings.phone || !settings.phoneId) {
    if (!settings.phone) settings.phone = 'Phone ' + (100 + Math.floor(Math.random() * 900));
    // Fixed for the life of this copy of the app, so the sheet knows it is the same phone.
    if (!settings.phoneId) settings.phoneId = 'ph-' + newId();
    write(KEYS.settings, settings);
  }
  prune();
  watchOtherCopies();
}

// Another copy of the app saved something (Prism and Prism Admin open together, or
// two tabs). What is in storage is the whole truth, because every copy merges before
// it writes, so take it as it is — including an empty list after "delete all entries",
// which merging would quietly undo.
function watchOtherCopies() {
  window.addEventListener('storage', (ev) => {
    if (ev.key === KEYS.session) {
      // Logged in or out in another tab: the same here.
      session = read(KEYS.session, null);
      if (!session || !session.token || !session.user) session = null;
      sessionListeners.forEach((fn) => fn());
      return;
    }
    if (ev.key && ev.key !== KEYS.entries) return;
    const stored = read(KEYS.entries, []);
    entries = Array.isArray(stored) ? stored : [];
    emit();
  });
}

// ---- Config (recipes, materials, workers) ----

export function getConfig() {
  if (sheetCfg && sheetCfg.config) return sheetCfg.config;
  return builtIn;
}

export function configSource() {
  return sheetCfg && sheetCfg.config ? { from: 'sheet', at: sheetCfg.at } : { from: 'built-in', at: null };
}

// Returns true if the recipes/workers actually changed.
export function setSheetConfig(raw) {
  const config = normalizeConfig(raw);
  const changed = !sheetCfg || JSON.stringify(sheetCfg.config) !== JSON.stringify(config);
  sheetCfg = { config, at: new Date().toISOString() };
  write(KEYS.sheetConfig, sheetCfg);
  return changed;
}

export function clearSheetConfig() {
  sheetCfg = null;
  try {
    localStorage.removeItem(KEYS.stock);
    localStorage.removeItem(KEYS.planning);
    localStorage.removeItem(KEYS.sheetConfig);
  } catch (e) {
    /* ignore */
  }
}

// ---- Stock (admin) ----
// The last stock numbers from the sheet, so the admin app can show them offline.

export function getStockCache() {
  const c = read(KEYS.stock, null);
  return c && Array.isArray(c.stock) ? c : null;
}

// ---- Planning (admin) ----
// The Sheet's last answer for the Planning screens, so they open at once and offline.

export function getPlanningCache() {
  const c = read(KEYS.planning, null);
  return c && c.data && c.data.plan ? c : null;
}

export function setPlanningCache(data) {
  if (!data || !data.plan) return;
  const keep = {};
  ['today', 'stock', 'plan', 'forecast', 'losses', 'alerts'].forEach((k) => (keep[k] = data[k]));
  write(KEYS.planning, { data: keep, at: new Date().toISOString() });
}

// Customer names and the unit each product is sold in, from the sheet (sales and admin logins).
export function getSalesLists() {
  const v = read(KEYS.sales, null) || {};
  return { customers: Array.isArray(v.customers) ? v.customers : [], units: v.units && typeof v.units === 'object' ? v.units : {} };
}

export function setSalesLists(lists) {
  if (!lists) return;
  write(KEYS.sales, { customers: lists.customers || [], units: lists.units || {} });
}

export function saleUnit(product) {
  return getSalesLists().units[product] || 'kg';
}

// Sales need the Sheet script from 0.5.0: an older one would file a sale as a batch.
export function sheetTakesSales() {
  return sheetIsAtLeast(5);
}

// Inventory as a role, several roles for one person and finished products need 0.7.0: an older
// script would turn such a role into plain Production.
export function sheetHasInventory() {
  return sheetIsAtLeast(7);
}

function sheetIsAtLeast(minor) {
  const m = /^(\d+)\.(\d+)/.exec(String(settings.sheetVersion || ''));
  return !!m && (Number(m[1]) > 0 || Number(m[2]) >= minor);
}

// seen: which of this phone's entries the Sheet had when it worked these numbers out
// (sentVersions). Entries sent, changed or deleted after that are put on top by changesSince.
export function setStockCache(stock, date, finished, seen) {
  const old = getStockCache() || {};
  // Only the 'stock' answer carries finished products; other answers keep the last ones.
  const fin = finished ? { finished, finishedSeen: seen } : { finished: old.finished || null, finishedSeen: old.finishedSeen };
  write(KEYS.stock, Object.assign({ stock, date, seen, at: new Date().toISOString() }, fin));
}

// ---- Who is logged in on this phone ----

const sessionListeners = new Set();

export function onSessionChange(fn) {
  sessionListeners.add(fn);
}

export function getSession() {
  return session;
}

export function currentUser() {
  return session ? session.user : null;
}

export function isAdmin() {
  return !!session && session.user.role === 'admin';
}

// 'admin', 'sales', 'worker' (production), 'inventory', or several joined with + ('worker+sales').
export function role() {
  return session ? session.user.role : '';
}

// Whether this login may do the work of 'worker' (production), 'sales' or 'inventory'.
export function can(what) {
  return isAdmin() || role().split('+').indexOf(what) >= 0;
}

// People who have used this phone. Its login screen shows only them, so nobody
// learns who else has a login. Empty = a phone nobody has logged in on yet.
export function knownPeople() {
  return Array.isArray(settings.known) ? settings.known : [];
}

function remember(id) {
  if (!id || knownPeople().indexOf(id) >= 0) return;
  settings.known = knownPeople().concat([id]);
  write(KEYS.settings, settings);
}

export function phoneId() {
  return settings.phoneId;
}

export function setSession(token, user, pinCheck) {
  session = { token, user, pinCheck: pinCheck || '', at: new Date().toISOString() };
  write(KEYS.session, session);
  remember(user.id);
  if (settings.worker) {
    delete settings.worker; // the name from before logins: the login has it now
    write(KEYS.settings, settings);
  }
  sessionListeners.forEach((fn) => fn());
}

// The sheet says who this is on every sync, so a new name or role shows up here.
export function updateSessionUser(user) {
  if (!session || session.legacy || !user || !user.id) return;
  const before = JSON.stringify(session.user);
  if (before === JSON.stringify(user)) return;
  const roleChanged = session.user.role !== user.role;
  session = Object.assign({}, session, { user });
  if (roleChanged) session.pinCheck = '';
  write(KEYS.session, session);
  if (!can('sales')) {
    try {
      localStorage.removeItem(KEYS.sales); // customer names are only for sales
    } catch (e) {
      /* ignore */
    }
  }
  if (!can('inventory')) {
    try {
      localStorage.removeItem(KEYS.stock);
    } catch (e) {
      /* ignore */
    }
  }
  sessionListeners.forEach((fn) => fn());
}

// Logged out, revoked or switched off. Entries stay on the phone; the admin's
// stock numbers do not, so the next person to log in doesn't see them.
export function clearSession() {
  session = null;
  if (settings.worker) {
    delete settings.worker;
    write(KEYS.settings, settings);
  }
  try {
    localStorage.removeItem(KEYS.session);
    localStorage.removeItem(KEYS.stock);
    localStorage.removeItem(KEYS.planning);
    localStorage.removeItem(KEYS.sales);
  } catch (e) {
    /* ignore */
  }
  sessionListeners.forEach((fn) => fn());
}

// ---- Settings ----

export function getSettings() {
  return settings;
}

export function updateSettings(patch) {
  Object.assign(settings, patch);
  write(KEYS.settings, settings);
  emit();
}

// The phone's own override wins; otherwise the link baked into config.json.
export function sheetConnection() {
  const url = 'sheetUrl' in settings ? settings.sheetUrl : builtInSheet.url;
  const key = 'sheetKey' in settings ? settings.sheetKey : builtInSheet.key;
  return { url: String(url || '').trim(), key: String(key || '').trim() };
}

// ---- Entries ----

function newId() {
  if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
  const b = new Uint8Array(16);
  if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
}

// A new timestamp that is always later than the previous one (needed so the sheet
// can tell which version of an entry is newest).
function laterThan(prevIso) {
  const now = new Date();
  if (prevIso && now.toISOString() <= prevIso) return new Date(new Date(prevIso).getTime() + 1).toISOString();
  return now.toISOString();
}

// Two copies of the app can be open at once on one phone (for example Prism and
// Prism Admin, or two browser tabs). Each has its own list in memory, so writing
// that list straight out would erase whatever the other copy saved meanwhile.
// Every write is therefore merged with what is in storage first.
function newerOf(a, b) {
  const keep = String(b.updatedAt || '') >= String(a.updatedAt || '') ? b : a;
  const other = keep === b ? a : b;
  const merged = Object.assign({}, keep);
  // "Already sent" is remembered from whichever copy heard back from the sheet.
  if (!merged.sentUpdatedAt && other.sentUpdatedAt && other.sentUpdatedAt === merged.updatedAt) {
    merged.sentUpdatedAt = other.sentUpdatedAt;
  }
  return merged;
}

function mergeWithStored(list) {
  const stored = read(KEYS.entries, []);
  if (!Array.isArray(stored) || !stored.length) return list.slice();
  const byId = new Map();
  const order = [];
  const put = (e) => {
    if (!e || !e.id) return;
    const old = byId.get(e.id);
    if (old) byId.set(e.id, newerOf(old, e));
    else {
      byId.set(e.id, e);
      order.push(e.id);
    }
  };
  stored.forEach(put);
  list.forEach(put);
  return order.map((id) => byId.get(id));
}

// replaceAll: this copy's list IS the whole truth (clearing or pruning), so skip the merge.
function persist(replaceAll) {
  if (!replaceAll) entries = mergeWithStored(entries);
  return write(KEYS.entries, entries);
}

export function allEntries() {
  return entries;
}

export function getEntry(id) {
  return entries.find((e) => e.id === id) || null;
}

export function addEntry(fields) {
  const now = new Date();
  const e = Object.assign(
    {
      id: newId(),
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      time: localHm(now),
      phone: settings.phone,
      worker: session ? session.user.name : '',
      userId: session ? session.user.id : '',
      status: 'ok',
      sentUpdatedAt: null,
    },
    fields
  );
  const prev = entries;
  entries = entries.concat([e]);
  if (!persist()) {
    entries = prev;
    throw new Error('storage-full');
  }
  emit();
  return e;
}

export function updateEntry(id, patch) {
  const e = getEntry(id);
  if (!e) return null;
  const before = Object.assign({}, e);
  const prev = entries;
  const olds = sentCopies(e);
  Object.assign(e, patch, { updatedAt: laterThan(e.updatedAt) }, olds.length ? { olds } : null);
  delete e.rejected; // changed again: the sheet gets another look at it
  if (!persist()) {
    entries = prev;
    Object.keys(e).forEach((k) => delete e[k]);
    Object.assign(e, before);
    throw new Error('storage-full');
  }
  emit();
  return getEntry(id) || e;
}

// An entry the Sheet already has is about to change: the version it has is kept with the
// entry, so the stock on this phone can take exactly that off again (changesSince).
function sentCopies(e) {
  if (e.rejected || !e.sentUpdatedAt || e.sentUpdatedAt !== e.updatedAt) return e.olds || [];
  const cache = getStockCache() || {};
  const counted = [cache.seen, cache.finishedSeen].map((s) => s && s[e.id]);
  const copy = Object.assign({}, e);
  delete copy.olds;
  return (e.olds || []).filter((o) => counted.indexOf(o.updatedAt) >= 0).concat([copy]);
}

// Which version of each of this phone's entries the Sheet has: { id: updatedAt }.
export function sentVersions() {
  const out = {};
  entries.forEach((e) => {
    if (e.sentUpdatedAt) out[e.id] = e.sentUpdatedAt;
  });
  return out;
}

// What the Sheet's last stock numbers don't have yet from this phone, as [{ was, now }]:
// 'was' is in the numbers and has to come off, 'now' has to go on (either can be null).
// Numbers saved by an older version of the app have no 'seen': then everything sent is taken
// as counted.
export function changesSince(seen) {
  const out = [];
  entries.forEach((e) => {
    const had = seen ? seen[e.id] : e.sentUpdatedAt;
    if (had === e.updatedAt || e.rejected) return;
    const old = had ? (e.olds || []).find((o) => o.updatedAt === had) : null;
    if (had && !old) return; // can't tell what was counted: wait for the Sheet
    const was = old && old.status !== 'deleted' ? old : null;
    const now = e.status !== 'deleted' ? e : null;
    if (was || now) out.push({ was, now });
  });
  return out;
}

// Entries are never removed straight away: they are marked deleted so the
// sheet hears about it too.
export function deleteEntry(id) {
  return updateEntry(id, { status: 'deleted' });
}

export function pendingEntries() {
  const sales = sheetTakesSales();
  // Sales wait on the phone until the sheet can take them.
  return entries.filter((e) => e.sentUpdatedAt !== e.updatedAt && (sales || e.type !== 'sale'));
}

// The sheet refused these ([{ id, error }]). They stop being sent, and Today's
// entries says why, until someone changes them again.
export function markRejected(list, sentList) {
  let any = false;
  list.forEach((x) => {
    const e = getEntry(x.id);
    const sent = (sentList || []).filter((s) => s.id === x.id)[0];
    if (e && (!sent || e.updatedAt === sent.updatedAt)) {
      e.rejected = String(x.error || 'refused');
      e.sentUpdatedAt = e.updatedAt;
      any = true;
    }
  });
  if (any) {
    persist();
    emit();
  }
}

export function markSent(list) {
  let any = false;
  list.forEach((x) => {
    const e = getEntry(x.id);
    if (e && e.updatedAt === x.updatedAt) {
      e.sentUpdatedAt = x.updatedAt;
      any = true;
    }
  });
  if (any) {
    persist();
    emit();
  }
}

// Whether an entry on this phone is the logged-in person's own. Entries from before
// logins carry only a name.
export function isMine(e) {
  if (!session) return false;
  return e.userId ? e.userId === session.user.id : e.worker === session.user.name;
}

// Entries made on this phone today (or made today for yesterday), newest first.
// A worker sees their own; an admin sees everything on the phone.
// kind 'sale' gives today's sales; anything else gives batches, waste and stock.
export function todayEntries(kind) {
  const today = localYmd();
  const admin = isAdmin();
  const wantSales = kind === 'sale';
  return entries
    .filter((e) => (e.type === 'sale') === wantSales)
    .filter((e) => e.status !== 'deleted' && (e.date === today || localYmd(new Date(e.createdAt)) === today))
    .filter((e) => admin || (isMine(e) && (e.type !== 'stock' || can('inventory'))))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

function prune() {
  const cutoff = addDays(localYmd(), -KEEP_SENT_DAYS);
  const before = entries.length;
  // Merge first: another copy may have saved something between this copy's read and
  // this write, and pruning writes the whole list out.
  entries = mergeWithStored(entries).filter((e) => e.sentUpdatedAt !== e.updatedAt || String(e.date) >= cutoff);
  if (entries.length !== before) persist(true);
}

// Removes entries; keeps the login, phone name, language and sheet link.
export function clearEntries() {
  entries = [];
  persist(true);
  clearSheetConfig();
  emit();
}

export function stripLocal(e) {
  const copy = Object.assign({}, e);
  delete copy.sentUpdatedAt;
  delete copy.rejected;
  delete copy.olds;
  return copy;
}
