// App start-up and the page frame (top bar, content, bottom button).
import { h } from './ui.js';
import { icon } from './icons.js';
import { t, setLang, getLang } from './i18n.js';
import * as store from './store.js';
import * as nav from './nav.js';
import * as sync from './sync.js';
import { homeScreen, factoryScreen, salesScreen, inventoryScreen } from './screens/home.js';
import { whoScreen, connectScreen, joinScreen, useInviteCode } from './screens/who.js';
import { peopleScreen } from './screens/people.js';
import * as lock from './lock.js';
import { startAutoUpdate } from './update.js';
import { productionPickScreen, productionQtyScreen } from './screens/production.js';
import { wasteScreen } from './screens/waste.js';
import { savedScreen } from './screens/saved.js';
import { logScreen } from './screens/log.js';
import { reportScreen } from './screens/report-view.js';
import { settingsScreen } from './screens/settings.js';
import { stockScreen } from './screens/stock.js';
import { finishedScreen } from './screens/finished.js';
import { recipesScreen } from './screens/recipes.js';
import { salePickScreen, saleQtyScreen, salesLogScreen } from './screens/sale.js';
import { pricesScreen, clearPrices } from './screens/prices.js';
import { planningScreen, planSettingsScreen } from './screens/planning.js';
import { reorderScreen } from './screens/reorder.js';
import { forecastScreen } from './screens/forecast.js';
import { priorityScreen } from './screens/priority.js';
import { lossesScreen } from './screens/losses.js';
import { countScreen } from './screens/count.js';
import { alertsScreen } from './screens/alerts.js';

const ROUTES = {
  home: () => homeScreen(),
  factory: () => factoryScreen(),
  sales: () => salesScreen(),
  inventory: () => inventoryScreen(),
  connect: () => connectScreen(),
  who: (a) => whoScreen(a),
  join: (a) => joinScreen(a),
  people: (a) => peopleScreen(a),
  production: (a) => (a[0] === 'qty' ? productionQtyScreen() : productionPickScreen()),
  waste: (a) => wasteScreen(a[0]),
  saved: (a) => savedScreen(a),
  log: () => logScreen(),
  report: () => reportScreen(),
  settings: () => settingsScreen(),
  stock: (a) => stockScreen(a),
  finished: (a) => finishedScreen(a),
  recipes: (a) => recipesScreen(a),
  sale: (a) => (a[0] === 'qty' ? saleQtyScreen() : salePickScreen()),
  saleslog: () => salesLogScreen(),
  prices: (a) => pricesScreen(a),
  // Planning (admin): each tool on its own screen, apart from the everyday ones.
  planning: () => planningScreen(),
  plansettings: () => planSettingsScreen(),
  reorder: (a) => reorderScreen(a),
  forecast: () => forecastScreen(),
  priority: () => priorityScreen(),
  losses: () => lossesScreen(),
  count: () => countScreen(),
  alerts: () => alertsScreen(),
};

// Screens that need no login, and screens only an admin may open.
const BEFORE_LOGIN = ['connect', 'who', 'join'];
const PLANNING = ['planning', 'plansettings', 'alerts', 'reorder', 'forecast', 'priority', 'losses', 'count'];
const ADMIN_ONLY = ['report', 'recipes', 'people', 'inventory', 'factory', 'prices'].concat(PLANNING);
// The ones that ask for the admin's PIN again after a while.
const ADMIN_LOCKED = ['report', 'stock', 'finished', 'recipes', 'people', 'inventory', 'prices'].concat(PLANNING);
// Screens for logging batches and waste: only with the production role.
const PRODUCTION_ONLY = ['production', 'waste', 'log'];
// Screens for recording sales: only with the sales role.
const SALES_ONLY = ['sale', 'saleslog'];
// What is in stock: only with the inventory role.
const INVENTORY_ONLY = ['stock', 'finished'];
const mayOpen = (name) =>
  (ADMIN_ONLY.indexOf(name) < 0 || store.isAdmin()) &&
  (PRODUCTION_ONLY.indexOf(name) < 0 || store.can('worker')) &&
  (SALES_ONLY.indexOf(name) < 0 || store.can('sales')) &&
  (INVENTORY_ONLY.indexOf(name) < 0 || store.can('inventory'));
// Homes: a flow's "Done" comes back to the one it started from.
const HOMES = ['home', 'factory', 'sales'];

// Nothing is typed or half-done on these, so a new version may replace them.
const VIEW_ONLY = ['saved', 'log', 'saleslog', 'report', 'inventory', 'planning', 'alerts', 'forecast', 'priority', 'losses'];

const app = document.getElementById('app');

// ---- Light / dark ----
const systemLight = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;

export function currentTheme() {
  return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'light' ? '#F3F5F9' : '#0A0F18');
}

function toggleTheme() {
  const next = currentTheme() === 'light' ? 'dark' : 'light';
  store.updateSettings({ theme: next });
  applyTheme(next);
  render();
}

function toggleLang() {
  const next = getLang() === 'en' ? 'hi' : 'en';
  setLang(next);
  store.updateSettings({ lang: next });
  render();
}

function frame(view) {
  const isHome = view.back === false;
  const header = h(
    'header',
    { class: 'topbar' },
    isHome
      ? h('span', { class: 'brand' }, h('img', { class: 'brand-mark', src: 'icons/app-192.png', alt: '', 'aria-hidden': 'true' }), view.flow)
      : h('button', { class: 'icon-btn topbar-back', onclick: () => nav.back() }, icon('back', 18, 2), t('back')),
    isHome ? null : h('span', { class: 'topbar-flow' }, h('span', { class: 'dot' }), h('span', null, view.flow)),
    h('button', { class: 'icon-btn', onclick: toggleTheme, 'aria-label': currentTheme() === 'light' ? t('toDark') : t('toLight'), title: currentTheme() === 'light' ? t('toDark') : t('toLight') },
      icon(currentTheme() === 'light' ? 'moon' : 'sun', 18)),
    h('button', { class: 'icon-btn', onclick: toggleLang, 'aria-label': t('setLanguage') }, icon('globe', 16), t('langSwitch'))
  );
  const main = h(
    'main',
    { class: 'content' },
    view.steps || null,
    view.heading
      ? h('div', { class: 'heading-row' }, view.headingColor ? h('span', { class: 'dot', style: { '--c': view.headingColor } }) : null, h('h1', { class: 'heading' }, view.heading))
      : null,
    view.sub ? h('p', { class: 'sub' }, view.sub) : null,
    view.body
  );
  const parts = [header, main];
  if (view.footer) parts.push(h('footer', { class: 'actionbar' }, view.footer));
  return parts;
}

function render() {
  document.querySelectorAll('.overlay').forEach((o) => o.remove());
  const route = nav.currentRoute();
  const loggedIn = !!store.getSession();
  if (!loggedIn && BEFORE_LOGIN.indexOf(route.name) < 0) {
    // A new phone: the 6-digit code from the admin (the website knows the sheet link),
    // or the sheet link and key typed in by hand.
    const conn = store.sheetConnection();
    nav.replace(!conn.url ? 'connect' : conn.key ? 'who' : 'join');
    return;
  }
  if (loggedIn && BEFORE_LOGIN.indexOf(route.name) >= 0) {
    nav.replace('home');
    return;
  }
  if (!mayOpen(route.name)) {
    nav.replace('home');
    return;
  }
  if (HOMES.indexOf(route.name) >= 0 || !ROUTES[route.name]) nav.setHomeDepth();
  const fn = ROUTES[route.name] || ROUTES.home;
  let view;
  try {
    // Admin screens ask for the admin's own PIN again after a while without use.
    const locked = store.isAdmin() && ADMIN_LOCKED.indexOf(route.name) >= 0;
    if (locked && !lock.isUnlocked()) {
      view = lock.recheckScreen(location.hash.replace(/^#\/?/, ''), (path) => nav.replace(path));
    } else {
      if (locked) lock.keepUnlocked();
      view = fn(route.args);
    }
  } catch (err) {
    console.error(err);
    view = { flow: 'Error', tone: 'slate', heading: t('errorGeneric'), body: [h('pre', { class: 'hint' }, String(err && err.stack || err))] };
  }
  if (!view) return; // the screen moved somewhere else
  app.className = 'tone-' + (view.tone || 'slate') + (view.footer ? ' has-footer' : '');
  document.body.className = 'tone-' + (view.tone || 'slate');
  app.replaceChildren(...frame(view));
  window.scrollTo(0, 0);
  updateBadges();
}

// Workers should never be shown a code like "bad-key": say what is wrong instead.
function errorText(code) {
  if (code === 'bad-key') return t('stErrKey');
  if (code === 'admin-only') return t('stErrAdmin');
  if (code === 'not-a-prism-sheet') return t('stErrLink');
  if (code.indexOf('sheet-columns') === 0) return t('stErrColumns');
  return t('stErrReach');
}

function statusInfo(st) {
  switch (st.state) {
    case 'local':
      return { cls: 'local', text: t('stLocal') };
    case 'login':
      return { cls: 'waiting', text: st.pending ? t('stLogin', { n: st.pending }) : t('stLoginNone') };
    case 'sending':
      return { cls: 'sending', text: t('stSending') };
    case 'error':
      return { cls: 'error', text: store.isAdmin() ? errorText(String(st.error || '')) : t('stErrUser') };
    case 'waiting':
      // Nothing waiting = nothing lost, even if the sheet couldn't be reached just now.
      return st.pending ? { cls: 'waiting', text: t('stWaiting', { n: st.pending }) } : { cls: 'ok', text: t('stOk') };
    default:
      return { cls: 'ok', text: t('stOk') };
  }
}

function updateBadges() {
  const st = sync.getStatus();
  const info = statusInfo(st);
  document.querySelectorAll('[data-sync-badge]').forEach((el) => {
    el.className = 'sync-badge sync-' + info.cls;
    el.textContent = info.text;
  });
  const connected = !!store.sheetConnection().url;
  document.querySelectorAll('[data-entry-badge]').forEach((el) => {
    const e = store.getEntry(el.dataset.entryBadge);
    if (!e) return;
    const sent = e.sentUpdatedAt === e.updatedAt;
    if (e.rejected) {
      el.className = 'entry-badge is-refused';
      el.textContent = t('entryRefused_' + e.rejected) === 'entryRefused_' + e.rejected ? t('entryRefused') : t('entryRefused_' + e.rejected);
      return;
    }
    el.className = 'entry-badge ' + (!connected ? 'is-local' : sent ? 'is-sent' : 'is-waiting');
    el.textContent = !connected ? t('entryLocal') : sent ? t('entrySent') : t('entryWaiting');
  });
}

function phoneLanguage() {
  const list = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || ''];
  return list.some((l) => String(l).toLowerCase().indexOf('hi') === 0) ? 'hi' : 'en';
}

async function boot() {
  try {
    await store.init();
  } catch (err) {
    app.replaceChildren(h('main', { class: 'content' }, h('h1', { class: 'heading' }, 'Prism'), h('p', null, t('bootError', { err: err.message }))));
    window.prismStarted = false; // rescue.js fetches a fresh copy of the app
    window.dispatchEvent(new Event('prism-failed'));
    return;
  }
  // A phone whose own language is Hindi should not open in English the first time.
  setLang(store.getSettings().lang || phoneLanguage());
  const saved = store.getSettings().theme;
  applyTheme(saved === 'light' || saved === 'dark' ? saved : systemLight && systemLight.matches ? 'light' : 'dark');
  // Until someone taps the switch, follow the phone's own light/dark setting.
  if (systemLight && systemLight.addEventListener) {
    systemLight.addEventListener('change', (e) => {
      if (!store.getSettings().theme) {
        applyTheme(e.matches ? 'light' : 'dark');
        render();
      }
    });
  }
  nav.setRenderer(render);
  const start = takeInviteLink();
  // A link ending in #/report (the PrismAdmin shortcut) opens straight on the Reports dashboard.
  nav.initNav(start || (nav.currentRoute().name === 'report' ? 'report' : 'home'));
  render();
  sync.onStatus(updateBadges);
  store.onChange(updateBadges);
  // Logged in or out here, in another tab, or by the sheet (revoked): show the right screens.
  store.onSessionChange(() => {
    const r = nav.currentRoute().name;
    const loggedIn = !!store.getSession();
    if (!store.isAdmin()) clearPrices(); // prices are never left in memory for the next login
    if (!loggedIn && BEFORE_LOGIN.indexOf(r) < 0) nav.reset(store.sheetConnection().key ? 'who' : 'join');
    else if (loggedIn && r === 'home') render();
    else if (loggedIn && !mayOpen(r)) nav.reset('home');
  });
  sync.onConfigChange(() => {
    // New recipes/workers arrived from the sheet: redraw pick lists, but never a half-filled form.
    const r = nav.currentRoute().name;
    if (HOMES.indexOf(r) >= 0 || (r === 'production' && !nav.currentRoute().args.length)) render();
  });
  sync.startAutoSync();
  registerOffline();
}

// An invite link from the admin: ?s=<sheet link>&i=<invite code> (older links also carry &k=<key>).
// It fills in the connection and opens the invite, then leaves the address bar
// clean so the codes are not kept in the browser's history.
function takeInviteLink() {
  const q = new URLSearchParams(location.search);
  if (!q.has('i')) return '';
  const url = q.get('s') || '';
  const key = q.get('k') || '';
  if (url && !store.getSession()) store.updateSettings(key ? { sheetUrl: url, sheetKey: key } : { sheetUrl: url });
  history.replaceState(null, '', location.pathname);
  if (store.getSession()) return '';
  useInviteCode(q.get('i'));
  return 'join';
}

// Whether the app may restart itself on a new version right now (see update.js).
function screenState() {
  const r = nav.currentRoute();
  if (document.querySelector('.overlay')) return 'busy';
  const el = document.activeElement;
  if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return 'busy';
  if (Array.from(app.querySelectorAll('input:not([type=date]), textarea')).some((x) => x.value)) return 'busy';
  if (HOMES.indexOf(r.name) >= 0) return 'free';
  return VIEW_ONLY.indexOf(r.name) >= 0 ? 'view' : 'busy';
}

// Offline support + install to home screen (needs https, or localhost while testing).
function registerOffline() {
  const okHost = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if (!okHost || !('serviceWorker' in navigator)) return;
  startAutoUpdate(screenState);
  // Ask the phone not to clear this app's saved entries when storage runs low.
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

window.addEventListener('unhandledrejection', (e) => {
  console.error(e.reason);
});

window.prismStarted = true; // the code loaded, so rescue.js has nothing to do
boot();
