// Admin: the Planning section. Tools for planning what to buy and spotting losses,
// kept apart from the everyday screens (Stock, Recipes, Reports stay as they were).
//   #/planning           the section: one tile per tool
//   #/plansettings       delivery days, costs and safety level used by every tool
// Each tool has its own file: reorder.js, forecast.js, priority.js, losses.js, count.js.
//
// The numbers come from the Google Sheet, which sees every phone's entries. The last
// answer is kept on the phone, so the tools open at once and work offline.
import { h, toast } from '../ui.js';
import { t, getLang } from '../i18n.js';
import { localYmd, localHm, shortDate, fmtNum, normalizeConfig, addDays } from '../recipes.js';
import { computeStock, planStock, forecastNeeds, wasteLosses, spotAlerts, reorderStatus, PLAN_DEFAULTS } from '../report.js';
import { icon } from '../icons.js';
import * as store from '../store.js';
import * as nav from '../nav.js';
import * as sync from '../sync.js';

let last = { ok: null, err: '' }; // how the last ask to the sheet went

// Works everything out on the phone: with no sheet (this phone's entries only), or
// from the entries the local test server sends.
function computeHere(entries, config, today, raw, own) {
  const cfg = normalizeConfig(config);
  const stock = computeStock(entries, cfg, today);
  const plan = planStock(stock, entries, today, raw || {}, own || {});
  plan.own = own || {};
  plan.raw = raw || {};
  const forecast = forecastNeeds(entries, cfg, stock, plan, today, { weeks: 8, horizon: 30 });
  return {
    today,
    stock,
    plan,
    forecast,
    losses: wasteLosses(entries, cfg, plan, today),
    alerts: spotAlerts(entries, stock, plan, forecast, today),
  };
}

// The local test server sends entries instead of answers.
function finish(data) {
  if (data && !data.plan && Array.isArray(data.entries)) {
    return Object.assign({ config: data.config }, computeHere(data.entries, data.config || store.getConfig(), data.today || localYmd(), data.planRaw, data.planOwn));
  }
  return data;
}

// { data, source: 'sheet'|'phone', at } or null while nothing has come yet.
export function planningData() {
  if (!store.sheetConnection().url) {
    return { data: computeHere(store.allEntries(), store.getConfig(), localYmd(), {}, {}), source: 'phone', at: null };
  }
  const c = store.getPlanningCache();
  return c ? { data: c.data, source: 'sheet', at: c.at } : null;
}

export async function refreshPlanning() {
  if (!store.sheetConnection().url) return;
  try {
    if (store.pendingEntries().length) await sync.syncNow();
    const data = finish(await sync.fetchPlanning());
    if (data && data.plan) store.setPlanningCache(data);
    last = { ok: true, err: '' };
  } catch (err) {
    last = { ok: false, err: String((err && err.message) || err) };
  }
}

export async function savePlanning(req) {
  const data = finish(await sync.savePlanning(req));
  if (data && data.plan) store.setPlanningCache(data);
  last = { ok: true, err: '' };
}

const oldSheet = () => last.err === 'unknown-action';

// Smart alerts to show (see alerts.js). A stock count saved on this phone in the last
// 30 days hides "time to count" even when every number matched (then nothing is saved).
export function alertList(data) {
  if (!data || !Array.isArray(data.alerts)) return null;
  const counted = store.getSettings().lastStockCount || '';
  const recent = counted && counted >= addDays(localYmd(), -29);
  return data.alerts.filter((a) => !(recent && (a.kind === 'countDue' || a.kind === 'countNever')));
}

// How many need a look soon (red and orange), for the badges on Home and Planning.
export function urgentCount(data) {
  return (alertList(data) || []).filter((a) => a.level === 'bad' || a.level === 'warn').length;
}

function when(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const ymd = localYmd(d);
  return (ymd === localYmd() ? t('today') : shortDate(ymd, getLang())) + ' ' + localHm(d);
}

export const money = (v) => '₹' + fmtNum(Math.round(Number(v) || 0));
export const qtyUnit = (v, unit) => fmtNum(v) + (unit ? ' ' + unit : '');

// A small "example value" tag next to numbers that use a demo default.
export function demoTag() {
  return h('span', { class: 'plan-demo' }, t('planDemo'));
}

// A folded box: closed by default, so extra detail never gets in the way.
export function fold(title, body, opts) {
  const o = opts || {};
  const el = h('details', { class: 'card glass plan-card' },
    h('summary', null, o.icon ? icon(o.icon, 18) : null, h('span', null, title), o.note ? h('small', null, o.note) : null, h('i', { class: 'chev' }, icon('next', 16, 2))),
    h('div', { class: 'plan-body' }, body));
  if (o.open) el.open = true;
  return el;
}

// The frame every tool uses: where the numbers come from, a Refresh button, and a
// clear message while loading, offline or when the Sheet script is too old.
//   draw(data) returns the screen's body; it is called again after each refresh.
export function toolScreen(o) {
  const source = h('div', { class: 'report-source' });
  const box = h('div', { class: 'stack' });

  function render() {
    const cur = planningData();
    if (!cur) {
      source.textContent = '';
      box.replaceChildren(oldSheet()
        ? oldSheetBox()
        : h('div', { class: 'empty' }, last.ok === false ? t('planNoData') : t('loading')));
      return;
    }
    if (cur.source === 'phone') {
      source.textContent = t('reportPhone');
      source.className = 'report-source';
    } else if (last.ok === false) {
      source.textContent = t('stockOffline', { time: when(cur.at) });
      source.className = 'report-source is-warn';
    } else {
      source.textContent = t('stockFromSheet', { time: when(cur.at) });
      source.className = 'report-source is-sheet';
    }
    box.replaceChildren(...[oldSheet() ? oldSheetBox() : null].concat(o.draw(cur.data, cur)).filter(Boolean));
  }

  async function load() {
    box.style.opacity = '0.6';
    await refreshPlanning();
    box.style.opacity = '';
    if (box.isConnected) render();
  }

  render();
  if (store.sheetConnection().url) load();
  return {
    flow: t('secPlanning'),
    tone: 'blue',
    heading: o.title,
    sub: o.sub,
    body: [
      source,
      box,
      store.sheetConnection().url ? h('button', { class: 'btn', onclick: load }, icon('refresh', 18), t('refresh')) : null,
    ],
    footer: o.footer || undefined,
  };
}

function oldSheetBox() {
  return h('div', { class: 'warn-box' }, h('b', null, t('planOldSheetTitle')), h('p', { class: 'hint' }, t('planOldSheet')));
}

// ---------------- the section ----------------

function tile(o) {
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

// How many materials need ordering now (for the Reorder tile's badge).
export { reorderStatus };

export function planningScreen() {
  const cur = planningData();
  const data = cur && cur.data;
  const now = data ? data.stock.filter((r) => reorderStatus(r, data.plan.rows[r.code]) === 'now').length : 0;
  const alerts = data && Array.isArray(data.alerts) ? urgentCount(data) : 0;
  const demo = data && data.plan && Object.keys(data.plan.rows).some((k) => data.plan.rows[k].demo.length);
  if (store.sheetConnection().url && !cur) refreshPlanning().then(() => nav.currentRoute().name === 'planning' && nav.replace('planning'));
  return {
    flow: t('secPlanning'),
    heading: t('secPlanning'),
    sub: t('planSectionHelp'),
    tone: 'blue',
    body: [
      h(
        'div',
        { class: 'actions' },
        tile({ color: '#E5484D', icon: 'sparkle', title: t('toolAlerts'), sub: alerts ? (alerts === 1 ? t('alertsTitle1') : t('alertsTitle', { n: alerts })) : t('toolAlertsSub'), badge: alerts, onclick: () => nav.go('alerts') }),
        tile({ color: '#FF6B3D', icon: 'bell', title: t('toolReorder'), sub: now ? t('toolReorderNow', { n: now }) : t('toolReorderSub'), badge: now, onclick: () => nav.go('reorder') }),
        tile({ color: '#3D8BFF', icon: 'chart', title: t('toolForecast'), sub: t('toolForecastSub'), onclick: () => nav.go('forecast') }),
        tile({ color: '#A855F7', icon: 'stack', title: t('toolPriority'), sub: t('toolPrioritySub'), onclick: () => nav.go('priority') }),
        tile({ color: '#FF9F00', icon: 'drop', title: t('toolLosses'), sub: t('toolLossesSub'), onclick: () => nav.go('losses') }),
        tile({ color: '#00F5A0', icon: 'list', title: t('toolCount'), sub: t('toolCountSub'), onclick: () => nav.go('count') })
      ),
      demo ? h('div', { class: 'warn-box' }, t('planDemoNote')) : null,
      h('button', { class: 'btn', onclick: () => nav.go('plansettings') }, icon('sliders', 18), t('planSettingsTitle')),
    ],
  };
}

// ---------------- settings for every material ----------------

export function planInput(value, placeholder, label) {
  return h('input', { class: 'input num plan-input', type: 'text', inputmode: 'decimal', maxlength: 9, autocomplete: 'off', placeholder: placeholder == null ? '' : String(placeholder), value: value === '' || value == null ? '' : String(value), 'aria-label': label });
}

export function planField(label, input, extra, help) {
  return h('label', { class: 'plan-field' }, h('span', null, label, help ? h('small', null, help) : null), input, extra || null);
}

// '' = empty, a number, or null when it isn't a number.
export const cleanNum = (s) => {
  const v = String(s).trim().replace(',', '.');
  if (v === '') return '';
  const n = Number(v);
  return n >= 0 ? n : null;
};

export function saveError(err) {
  const msg = String((err && err.message) || err);
  toast(msg === 'unknown-action' ? t('planOldSheet') : msg === 'bad-number' ? t('planBadNumber') : t('errorGeneric'), 'error', 6000);
}

export function planSettingsScreen() {
  const keys = [
    ['leadTime', 'planDefaultLead', 'planDefaultLeadHelp'],
    ['orderCost', 'planDefaultOrder', 'planDefaultOrderHelp'],
    ['unitCost', 'planDefaultUnit', 'planDefaultUnitHelp'],
    ['serviceLevel', 'planServiceLevel', 'planServiceLevelHelp'],
    ['holdingPct', 'planHolding', 'planHoldingHelp'],
    ['historyDays', 'planHistory', 'planHistoryHelp'],
  ];
  const sheet = !!store.sheetConnection().url;
  return toolScreen({
    title: t('planSettingsTitle'),
    sub: t('planSettingsHelp'),
    draw: (data) => {
      const raw = (data.plan && data.plan.raw) || {};
      const inputs = {};
      const save = h('button', { class: 'btn btn-primary' }, icon('check', 18), t('planSave'));
      save.onclick = async () => {
        const global = {};
        for (const [k] of keys) {
          const v = cleanNum(inputs[k].value);
          if (v === null || (k === 'serviceLevel' && v !== '' && (v < 50 || v >= 100))) return toast(t('planBadNumber'), 'error', 5000);
          global[k] = v;
        }
        save.disabled = true;
        try {
          await savePlanning({ global });
          toast(t('planSaved'));
          if (save.isConnected) nav.replace('plansettings');
        } catch (err) {
          save.disabled = false;
          saveError(err);
        }
      };
      return [
        h('div', { class: 'card glass plan-fields' }, keys.map(([k, label, help]) => {
          inputs[k] = planInput(raw[k], PLAN_DEFAULTS[k], t(label));
          if (!sheet) inputs[k].disabled = true;
          return planField(t(label), inputs[k], raw[k] === '' || raw[k] == null ? demoTag() : null, t(help));
        })),
        h('p', { class: 'hint' }, t('planSettingsEmpty')),
        sheet ? save : h('p', { class: 'hint' }, t('planNoSheet')),
      ];
    },
  });
}
