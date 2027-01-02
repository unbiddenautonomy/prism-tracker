// Home. What it shows depends on the login's role:
//   production (role 'worker'): Batches made, Waste / Spill, Today's entries.
//   sales: New sale, Today's sales.
//   inventory: Raw material stock, Finished products.
//   several of these: one home with the buttons of each.
//   Nobody but the admin is shown a role name, so nothing hints that other roles exist.
//   admin: a search box, six sections (Production, Inventory, Recipes, Sales, Reports, Planning),
//          then People and Settings. Planning shows how many smart alerts need a look.
// An admin who opens Production or Sales gets the very same screen those people see.
import { h, syncBadge } from '../ui.js';
import { t, getLang, nameOf } from '../i18n.js';
import { prettyDate, localYmd } from '../recipes.js';
import { icon } from '../icons.js';
import * as store from '../store.js';
import * as nav from '../nav.js';
import { startProduction } from './production.js';
import { startWaste } from './waste.js';
import { openReport } from './report-view.js';
import { startSale, oldSheetNote } from './sale.js';
import { findBox, findBusy } from './find.js';
import { refreshPlanning } from './planning.js';
import { alertCountNow } from './alerts.js';

function action(o) {
  return h(
    'button',
    { class: 'action glass glow', style: { '--a': o.color }, onclick: o.onclick },
    h('span', { class: 'action-icon' }, icon(o.icon, 26)),
    h('span', null,
      h('div', { class: 'action-title' }, o.title, o.badge ? h('span', { class: 'action-badge num' }, String(o.badge)) : null),
      h('div', { class: 'action-sub' }, o.sub)),
    h('span', { class: 'chev' }, icon('next', 22))
  );
}

function hello() {
  const me = store.currentUser() || { name: '' };
  return h(
    'div',
    { class: 'hello' },
    h('div', { class: 'avatar' }, icon('user', 22)),
    h('div', { class: 'hello-text' },
      h('div', { class: 'eyebrow' }, prettyDate(localYmd(), getLang())),
      h('div', { class: 'hello-name' }, t('hello', { name: nameOf(me) }))),
    store.isAdmin() ? h('span', { class: 'role-badge' }, t('roleAdmin')) : null
  );
}

const settingsButton = () => h('button', { class: 'btn', onclick: () => nav.go('settings') }, icon('sliders', 18), t('settings'));

// A section an admin opened from their home: a normal screen with Back, no greeting.
function asSection(view, title, tone) {
  return Object.assign(view, { flow: title, heading: title, tone, back: undefined });
}

function productionActions() {
  const n = store.todayEntries().length;
  return [
    action({ color: '#00F5A0', icon: 'flask', title: t('tileProduction'), sub: t('tileProductionSub'), onclick: startProduction }),
    action({ color: '#FF9F00', icon: 'drop', title: t('tileWaste'), sub: t('tileWasteSub'), onclick: startWaste }),
    action({ color: '#3D8BFF', icon: 'list', title: t('tileLog'), sub: n ? t('todayCount', { n }) : t('tileLogSub'), badge: n, onclick: () => nav.go('log') }),
  ];
}

function salesActions() {
  const n = store.todayEntries('sale').length;
  return [
    action({ color: '#22D3EE', icon: 'box', title: t('tileSale'), sub: t('tileSaleSub'), onclick: startSale }),
    action({ color: '#3D8BFF', icon: 'list', title: t('tileSalesLog'), sub: n ? t('salesCount', { n }) : t('tileLogSub'), badge: n, onclick: () => nav.go('saleslog') }),
  ];
}

function inventoryActions() {
  return [
    action({ color: '#3D8BFF', icon: 'stack', title: t('stockTitle'), sub: t(store.isAdmin() ? 'invStockSub' : 'invStockSubUser'), onclick: () => nav.go('stock') }),
    action({ color: '#22D3EE', icon: 'box', title: t('finTitle'), sub: t('finSub'), onclick: () => nav.go('finished') }),
  ];
}

// The home of everyone but the admin, and the admin's Production and Sales sections.
function workHome(production, sales, inventory) {
  return {
    flow: store.getConfig().appName,
    tone: 'slate',
    back: false,
    body: [
      store.isAdmin() ? null : hello(),
      sales ? oldSheetNote() : null,
      h('div', { class: 'actions' }, production ? productionActions() : null, sales ? salesActions() : null, inventory ? inventoryActions() : null),
      syncBadge(),
      store.isAdmin() ? null : settingsButton(),
    ],
  };
}

// The smart alerts on Home come from the Sheet's planning answer. Ask for a fresh one
// in the background when the last is over 3 hours old (at most every 10 minutes,
// so a Sheet that can't answer isn't asked again and again).
let askedAt = 0;
function freshenAlerts() {
  if (!store.sheetConnection().url || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
  const c = store.getPlanningCache();
  if (c && c.data && Array.isArray(c.data.alerts) && Date.now() - Date.parse(c.at) < 3 * 3600e3) return;
  if (Date.now() - askedAt < 10 * 60e3) return;
  askedAt = Date.now();
  refreshPlanning().then(() => {
    if (nav.currentRoute().name === 'home' && store.isAdmin() && !findBusy()) nav.replace('home');
  });
}

function adminHome() {
  const alerts = alertCountNow();
  freshenAlerts();
  const rest = h(
    'div',
    { class: 'stack home-rest' },
      h(
        'div',
        { class: 'actions' },
        action({ color: '#00F5A0', icon: 'flask', title: t('secProduction'), sub: t('secProductionSub'), onclick: () => nav.go('factory') }),
        action({ color: '#3D8BFF', icon: 'stack', title: t('secInventory'), sub: t('secInventorySub'), onclick: () => nav.go('inventory') }),
        action({ color: '#00F5A0', icon: 'note', title: t('setRecipes'), sub: t('invRecipesSub'), onclick: () => nav.go('recipes') }),
        action({ color: '#22D3EE', icon: 'box', title: t('secSales'), sub: t('secSalesSub'), onclick: () => nav.go('sales') }),
        action({ color: '#A855F7', icon: 'chart', title: t('secReports'), sub: t('secReportsSub'), onclick: openReport }),
        action({ color: '#E5484D', icon: 'bell', title: t('secPlanning'), sub: alerts ? (alerts === 1 ? t('alertsTitle1') : t('alertsTitle', { n: alerts })) : t('secPlanningSub'), badge: alerts, onclick: () => nav.go('planning') })
      ),
      syncBadge(),
      h(
        'div',
        { class: 'admin-grid' },
        h('button', { class: 'btn', onclick: () => nav.go('prices') }, icon('tag', 18), t('pricesTitle')),
        h('button', { class: 'btn', onclick: () => nav.go('people') }, icon('users', 18), t('peopleTitle')),
        h('button', { class: 'btn btn-wide', onclick: () => nav.go('settings') }, icon('sliders', 18), t('settings'))
      )
  );
  return {
    flow: store.getConfig().appName,
    tone: 'slate',
    back: false,
    body: [hello(), findBox(rest), rest],
  };
}

export function homeScreen() {
  return store.isAdmin() ? adminHome() : workHome(store.can('worker'), store.can('sales'), store.can('inventory'));
}

// Admin only: the production people's home, as they see it.
export function factoryScreen() {
  return asSection(workHome(true, false), t('secProduction'), 'green');
}

// Sales people land here from Home; the admin opens it as a section.
export function salesScreen() {
  if (!store.isAdmin()) {
    nav.replace('home');
    return null;
  }
  return asSection(workHome(false, true), t('secSales'), 'blue');
}

// Admin only: raw material stock and finished products.
export function inventoryScreen() {
  return {
    flow: t('secInventory'),
    heading: t('secInventory'),
    tone: 'blue',
    body: [
      h('div', { class: 'actions' }, inventoryActions()),
    ],
  };
}
