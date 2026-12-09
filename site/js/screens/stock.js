// Admin: raw material stock.
//   #/stock          every raw material with what's left, low ones first in a warning box
//   #/stock/<code>   add or remove stock, set the low stock alert, recent changes
import { h, numpad, segmented, dayPicker, noteField, toast, confirmDialog, entryBadge, dot, describeEntry, syncBadge } from '../ui.js';
import { t, getLang, nameOf } from '../i18n.js';
import { findMaterial, fmtNum, round3, localYmd, localHm, shortDate } from '../recipes.js';
import { computeStock, finishStockRow, wasteUsesRaw, planStock, PLAN_DEFAULTS } from '../report.js';
import { stockBar } from '../charts.js';
import { icon } from '../icons.js';
import * as store from '../store.js';
import * as nav from '../nav.js';
import * as sync from '../sync.js';

let draft = null; // { code, move: 'in'|'out', amount, unitMode, note, date }
let lastFetch = { ok: null, err: '' };

const qtyUnit = (v, unit) => fmtNum(v) + (unit ? ' ' + unit : '');

function when(iso) {
  if (!iso) return t('never');
  const d = new Date(iso);
  const ymd = localYmd(d);
  return (ymd === localYmd() ? t('today') : shortDate(ymd, getLang())) + ' ' + localHm(d);
}

// Without a sheet, alert levels are kept on this phone.
function configWithLocalAlerts(cfg) {
  if (store.sheetConnection().url) return cfg;
  const local = store.getSettings().lowStockLocal || {};
  return Object.assign({}, cfg, {
    materials: cfg.materials.map((m) => (m.code in local ? Object.assign({}, m, { lowStock: Number(local[m.code]) || 0 }) : m)),
  });
}

function fieldOf(e) {
  if (e.type === 'stock') return e.move === 'out' ? 'removed' : 'added';
  if (e.type === 'production') return 'used';
  // A spoiled batch already recorded as made used no extra raw material: the same
  // rule the sheet uses, so the offline guess matches what comes back online.
  if (e.type === 'waste') return wasteUsesRaw(e) ? 'wasted' : '';
  return '';
}

// Stock as this phone knows it right now:
//  - sheet connected: the sheet's last numbers + entries this phone hasn't sent yet
//  - no sheet: worked out from the entries on this phone
// Returns { rows, source: 'sheet'|'phone', at } or null if the sheet was never reached.
export function currentStock() {
  const cfg = configWithLocalAlerts(store.getConfig());
  const today = localYmd();
  if (!store.sheetConnection().url) return { rows: computeStock(store.allEntries(), cfg, today), source: 'phone', at: null };
  const cache = store.getStockCache();
  if (!cache) return null;
  const fromSheet = {};
  cache.stock.forEach((r) => (fromSheet[r.code] = r));
  // Start from today's materials list (names, colors, alert levels), filled with the sheet's numbers.
  const rows = computeStock([], cfg, today).map((r) => {
    const s = fromSheet[r.code];
    if (!s) return r;
    ['tracked', 'since', 'added', 'removed', 'used', 'wasted'].forEach((k) => (r[k] = s[k]));
    if (cache.date === today && s.day) r.day = Object.assign({}, s.day);
    return r;
  });
  const byCode = {};
  rows.forEach((r) => (byCode[r.code] = r));
  store
    .allEntries()
    .filter((e) => !e.sentUpdatedAt && e.status !== 'deleted' && fieldOf(e))
    .sort((a, b) => (a.date + a.time < b.date + b.time ? -1 : 1))
    .forEach((e) => {
      const field = fieldOf(e);
      (e.lines || []).forEach((l) => {
        const r = byCode[l.material];
        if (!r) return;
        if (!r.tracked) {
          if (e.type !== 'stock') return;
          r.tracked = true;
          r.since = e.date;
        }
        const q = Number(l.qty) || 0;
        r[field] = round3(r[field] + q);
        if (e.date === today) r.day[field] = round3(r.day[field] + q);
      });
    });
  rows.forEach(finishStockRow);
  return { rows, source: 'sheet', at: cache.at };
}

// Asks the sheet for fresh numbers (after sending anything waiting).
export async function refreshStock() {
  if (!store.sheetConnection().url) return;
  try {
    if (store.pendingEntries().length) await sync.syncNow();
    await sync.fetchStock();
    lastFetch = { ok: true, err: '' };
  } catch (err) {
    lastFetch = { ok: false, err: String((err && err.message) || err) };
  }
}

export function lowStockBox(rows, withButton) {
  if (!rows.length) return null;
  return h(
    'div',
    { class: 'warn-box low-box' },
    h('b', { class: 'row' }, icon('alert', 16), t('stockLowTitle')),
    h('ul', null, rows.map((r) => h('li', null, t('stockLowLine', { code: r.code, left: qtyUnit(r.left, r.unit), alert: qtyUnit(r.lowStock, r.unit) })))),
    withButton ? h('button', { class: 'btn btn-mini-wide', onclick: () => nav.go('stock') }, icon('stack', 16), t('stockOpen')) : null
  );
}

export function stockScreen(args) {
  if (args && args[0]) return itemScreen(args[0]);
  return listScreen();
}

// ---------------- list ----------------

function stockCard(r, m, max, p) {
  return h(
    'button',
    { class: 'stock-card glass glow' + (r.low ? ' is-low' : ''), style: { '--c': r.color }, onclick: () => nav.go('stock/' + encodeURIComponent(r.code)) },
    h(
      'div',
      { class: 'stock-head' },
      h('span', { class: 'stock-code' }, dot(r.color), r.code, m && nameOf(m) !== r.code ? h('small', null, nameOf(m)) : null),
      r.tracked ? h('span', { class: 'stock-left num' }, fmtNum(r.left), h('small', null, ' ' + r.unit + ' ' + t('stockLeft'))) : null,
      h('span', { class: 'chev' }, icon('next', 20))
    ),
    r.tracked ? stockBar(r.left, r.lowStock, max, r.color, r.low) : null,
    h(
      'div',
      { class: 'stock-meta' },
      r.low ? h('span', { class: 'low-badge' }, icon('alert', 14), t('stockLowBadge')) : null,
      h('span', null, !r.tracked ? t('stockNotTracked') : r.lowStock ? t('stockAlertAt', { qty: qtyUnit(r.lowStock, r.unit) }) : t('stockNoAlert')),
      p && p.daysLeft != null ? h('span', { class: 'plan-days' + (p.leadTime && p.daysLeft <= p.leadTime ? ' is-short' : '') }, t('planDaysLeft', { n: fmtNum(p.daysLeft) })) : null
    )
  );
}

function listScreen() {
  const source = h('div', { class: 'report-source' });
  const box = h('div', { class: 'stack' });

  function draw() {
    const cfg = store.getConfig();
    const cur = currentStock();
    if (!cur) {
      source.textContent = '';
      box.replaceChildren(h('div', { class: 'empty' }, lastFetch.ok === false ? t('stockNoData') : t('loading')));
      return;
    }
    if (cur.source === 'phone') {
      source.textContent = t('reportPhone');
      source.className = 'report-source';
    } else if (lastFetch.ok === false) {
      source.textContent = t('stockOffline', { time: when(cur.at) });
      source.className = 'report-source is-warn';
    } else {
      source.textContent = t('stockFromSheet', { time: when(cur.at) });
      source.className = 'report-source is-sheet';
    }
    const plan = currentPlan(cur);
    const tracked = cur.rows.filter((r) => r.tracked);
    const max = Math.max(1, ...tracked.map((r) => Math.max(r.left, r.lowStock)));
    box.replaceChildren(
      ...[lowStockBox(cur.rows.filter((r) => r.low), false)].filter(Boolean),
      ...cur.rows.map((r) => stockCard(r, findMaterial(cfg, r.code), max, plan && plan.rows[r.code])),
      planSettingsCard(plan)
    );
  }

  async function load() {
    box.style.opacity = '0.6';
    await refreshStock();
    box.style.opacity = '';
    if (box.isConnected) draw();
  }

  draw();
  if (store.sheetConnection().url) load();
  return {
    flow: t('stock'),
    tone: 'blue',
    heading: t('stockTitle'),
    sub: t('stockHelp'),
    body: [
      source,
      box,
      store.sheetConnection().url ? h('button', { class: 'btn', onclick: load }, icon('refresh', 18), t('refresh')) : null,
      syncBadge(),
    ],
  };
}

// ---------------- one material ----------------

function qtyOf(m) {
  const n = parseFloat(draft.amount);
  if (!(n > 0)) return 0;
  const c = draft.unitMode >= 0 ? (m.containers || [])[draft.unitMode] : null;
  return round3(c ? n * c.size : n);
}

function itemScreen(code) {
  const cfg = store.getConfig();
  const m = findMaterial(cfg, code);
  if (!m) {
    nav.replace('stock');
    return null;
  }
  if (!draft || draft.code !== code) draft = { code, move: 'in', amount: '', unitMode: -1, note: '', date: localYmd() };
  const cur = currentStock();
  const row = cur ? cur.rows.find((r) => r.code === code) : null;
  const containers = m.containers || [];

  const howLabel = h('div', { class: 'label' });
  const display = h('div', { class: 'amount-value' });
  const unitLabel = h('div', { class: 'amount-unit' });
  const convert = h('div', { class: 'amount-convert' });
  const warn = h('div', { class: 'hint center' });
  const saveBtn = h('button', { class: 'btn btn-primary btn-big', onclick: save });
  const pad = numpad({
    value: draft.amount,
    onChange: (s) => {
      draft.amount = s;
      draw();
    },
  });

  function draw() {
    const c = draft.unitMode >= 0 ? containers[draft.unitMode] : null;
    const qty = qtyOf(m);
    howLabel.textContent = draft.move === 'in' ? t('stockAddHow') : t('stockRemoveHow');
    display.textContent = draft.amount || '0';
    display.classList.toggle('is-empty', !draft.amount);
    unitLabel.textContent = c ? nameOf(c) : m.unit;
    convert.textContent = c && qty ? '= ' + qtyUnit(qty, m.unit) : '';
    let w = '';
    if (draft.move === 'in' && row && !row.tracked) w = t('stockFirstAdd');
    if (draft.move === 'out' && row && row.tracked && qty > row.left) w = t('stockMoreThanLeft', { qty: qtyUnit(Math.max(0, row.left), m.unit) });
    warn.textContent = w;
    saveBtn.disabled = !(qty > 0);
    saveBtn.classList.toggle('btn-danger', draft.move === 'out' && qty > 0);
    saveBtn.replaceChildren(
      ...(qty > 0 ? [icon(draft.move === 'in' ? 'plus' : 'minus', 20, 2.25)] : []),
      qty > 0 ? t(draft.move === 'in' ? 'stockSaveAdd' : 'stockSaveRemove', { qty: qtyUnit(qty, m.unit) }) : t('enterAmount')
    );
  }

  function save() {
    const qty = qtyOf(m);
    if (!(qty > 0)) return;
    saveBtn.disabled = true;
    const c = draft.unitMode >= 0 ? containers[draft.unitMode] : null;
    const count = parseFloat(draft.amount);
    try {
      store.addEntry({
        type: 'stock',
        move: draft.move,
        material: m.code,
        qty,
        unit: m.unit,
        entered: c ? fmtNum(count) + ' × ' + c.name + ' (' + fmtNum(c.size) + ' ' + m.unit + ')' : '',
        enteredCount: c ? count : null,
        enteredContainer: c ? c.name : '',
        product: '',
        batches: null,
        reason: '',
        note: draft.note.trim(),
        date: draft.date,
        worker: (store.currentUser() || {}).name || 'Admin',
        lines: [{ material: m.code, qty, unit: m.unit }],
      });
      toast(t(draft.move === 'in' ? 'stockAddedToast' : 'stockRemovedToast', { qty: qtyUnit(qty, m.unit), code: m.code }));
      draft = null;
      sync.syncNow();
      nav.back();
    } catch (err) {
      console.error(err);
      saveBtn.disabled = false;
      toast(err.message === 'storage-full' ? t('storageFull') : t('errorGeneric'), 'error', 6000);
    }
  }

  const body = [
    h(
      'div',
      { class: 'stock-now glass' + (row && row.low ? ' is-low' : '') },
      h('div', { class: 'label' }, t('stockNow')),
      h('div', { class: 'stock-now-val num' }, row && row.tracked ? qtyUnit(row.left, m.unit) : '–'),
      row && row.low ? h('span', { class: 'low-badge' }, icon('alert', 14), t('stockLowBadge')) : null,
      h('div', { class: 'hint' }, row && row.tracked ? (m.lowStock ? t('stockAlertAt', { qty: qtyUnit(m.lowStock, m.unit) }) : t('stockNoAlert')) : t('stockNotTracked').split(' · ')[0])
    ),
    segmented(
      [
        { value: 'in', label: t('stockAdd') },
        { value: 'out', label: t('stockRemove') },
      ],
      draft.move,
      (v) => {
        draft.move = v;
        draw();
      }
    ),
  ];
  if (containers.length) {
    const opts = [{ value: -1, label: m.unit }].concat(containers.map((c, i) => ({ value: i, label: nameOf(c) + ' (' + fmtNum(c.size) + ' ' + m.unit + ')' })));
    body.push(h('div', { class: 'field' }, h('div', { class: 'label' }, t('countIn')), segmented(opts, draft.unitMode, (v) => {
      draft.unitMode = v;
      draw();
    })));
  }
  body.push(
    howLabel,
    h('div', { class: 'amount glass' }, display, unitLabel),
    convert,
    warn,
    pad,
    noteField(draft.note, (v) => (draft.note = v)),
    dayPicker(draft.date, (d) => (draft.date = d), t('stockWhen')),
    alertCard(m),
    planCard(m, row),
    recentList(m, cfg)
  );
  draw();
  return {
    flow: t('stock'),
    tone: 'blue',
    heading: m.code + (nameOf(m) !== m.code ? ' · ' + nameOf(m) : ''),
    headingColor: m.color,
    body,
    footer: saveBtn,
  };
}

function alertCard(m) {
  const local = !store.sheetConnection().url;
  const current = local ? Number((store.getSettings().lowStockLocal || {})[m.code]) || 0 : m.lowStock;
  const input = h('input', { class: 'input num alert-input', type: 'text', inputmode: 'decimal', maxlength: 9, placeholder: '0', value: current ? String(current) : '', 'aria-label': t('stockAlertTitle') });
  const btn = h('button', { class: 'btn', onclick: saveAlert }, icon('check', 18), t('stockAlertSave'));

  async function saveAlert() {
    const text = input.value.trim().replace(',', '.');
    const n = Number(text);
    if (text !== '' && !(n >= 0)) {
      toast(t('stockAlertFail', { err: text }), 'error', 5000);
      return;
    }
    const value = text === '' || n === 0 ? '' : round3(n);
    const done = () => toast(value === '' ? t('stockAlertCleared') : t('stockAlertSaved', { qty: qtyUnit(value, m.unit) }));
    if (local) {
      const all = Object.assign({}, store.getSettings().lowStockLocal || {});
      if (value === '') delete all[m.code];
      else all[m.code] = value;
      store.updateSettings({ lowStockLocal: all });
      done();
      nav.replace('stock/' + encodeURIComponent(m.code));
      return;
    }
    btn.disabled = true;
    try {
      await sync.setLowStock(m.code, value);
      lastFetch = { ok: true, err: '' };
      done();
      if (btn.isConnected) nav.replace('stock/' + encodeURIComponent(m.code));
    } catch (err) {
      btn.disabled = false;
      toast(t('stockAlertFail', { err: String((err && err.message) || err) }), 'error', 6000);
    }
  }

  return h(
    'section',
    { class: 'card glass' },
    h('h2', { class: 'card-title' }, icon('bell', 18), t('stockAlertTitle')),
    h('p', { class: 'hint' }, t('stockAlertHelp', { code: m.code })),
    h('div', { class: 'alert-row' }, input, h('span', { class: 'alert-unit' }, m.unit), btn)
  );
}

function recentList(m, cfg) {
  const list = store
    .allEntries()
    .filter((e) => e.type === 'stock' && e.material === m.code && e.status !== 'deleted')
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .slice(0, 5);
  if (!list.length) return null;
  return h(
    'div',
    { class: 'stack' },
    h('div', { class: 'label' }, t('stockRecent')),
    list.map((e) =>
      h(
        'div',
        { class: 'entry glass', style: { '--c': e.move === 'out' ? 'var(--red)' : 'var(--emerald)' } },
        h('div', { class: 'entry-top' },
          h('span', { class: 'entry-type' }, icon(e.move === 'out' ? 'minus' : 'plus', 16)),
          h('span', { class: 'num' }, shortDate(e.date, getLang()) + ' · ' + e.time),
          h('span', { class: 'entry-worker' }, e.worker)),
        h('div', { class: 'entry-text' }, describeEntry(e, cfg)),
        e.entered || e.note ? h('div', { class: 'entry-reason' }, [e.entered, e.note].filter(Boolean).join(' · ')) : null,
        entryBadge(e.id),
        h('button', { class: 'btn btn-danger-outline', onclick: async () => {
          const ok = await confirmDialog({ title: t('confirmDelete'), message: describeEntry(e, cfg), yes: t('yesDelete'), no: t('noKeep'), danger: true });
          if (!ok) return;
          store.deleteEntry(e.id);
          sync.syncNow();
          toast(t('deletedToast'));
          nav.replace('stock/' + encodeURIComponent(m.code));
        } }, icon('trash', 16), t('delete'))
      )
    )
  );
}

// ---------------- stock planning ----------------
// Days left, safety stock, reorder point and order size. Not part of everyday stock
// work, so it sits folded away at the bottom of the screens.

// The sheet's plan (it sees every phone's entries), or this phone's own without a sheet.
function currentPlan(cur) {
  if (!store.sheetConnection().url) {
    return cur ? planStock(cur.rows, store.allEntries(), localYmd(), {}, {}) : null;
  }
  const cache = store.getStockCache();
  return cache && cache.plan ? cache.plan : null;
}

const money = (v) => '₹' + fmtNum(v);

function demoTag(p, key) {
  return p.demo.indexOf(key) >= 0 ? h('span', { class: 'plan-demo' }, t('planDemo')) : null;
}

function planInput(value, placeholder, label) {
  return h('input', { class: 'input num plan-input', type: 'text', inputmode: 'decimal', maxlength: 9, autocomplete: 'off', placeholder: placeholder == null ? '' : String(placeholder), value: value === '' || value == null ? '' : String(value), 'aria-label': label });
}

function planField(label, input, extra) {
  return h('label', { class: 'plan-field' }, h('span', null, label), input, extra || null);
}

const cleanNum = (s) => {
  const v = String(s).trim().replace(',', '.');
  if (v === '') return '';
  const n = Number(v);
  return n >= 0 ? n : null;
};

function planCard(m, row) {
  const cur = currentPlan(currentStock());
  const p = cur && cur.rows[m.code];
  const sheet = !!store.sheetConnection().url;
  const summaryText = !p
    ? t('planTitle')
    : p.daysLeft != null
      ? t('planDaysLeft', { n: fmtNum(p.daysLeft) }) + ' · ' + t('planReorderAt', { qty: qtyUnit(p.reorderPoint, m.unit) })
      : t('planTitle');
  const body = h('div', { class: 'plan-body' });
  const details = h('details', { class: 'card glass plan-card' },
    h('summary', null, icon('chart', 18), h('span', null, t('planTitle')), h('small', { class: 'num' }, p ? summaryText : ''), h('i', { class: 'chev' }, icon('next', 16, 2))),
    body);

  if (!p) {
    body.append(h('p', { class: 'hint' }, sheet ? t('planOldSheet') : t('loading')));
    if (sheet) refreshStock().then(() => details.isConnected && nav.replace('stock/' + encodeURIComponent(m.code)));
    return details;
  }

  const lines = [
    [t('planAvg'), p.avgDaily > 0 ? t('planPerDay', { qty: qtyUnit(p.avgDaily, m.unit) }) : t('planNoUse', { n: cur.days })],
    [t('planDaysLeftLabel'), p.daysLeft != null ? fmtNum(p.daysLeft) : '–'],
    [t('planSafety'), qtyUnit(p.safetyStock, m.unit)],
    [t('planReorder'), qtyUnit(p.reorderPoint, m.unit)],
    [t('planOrder'), p.orderQty ? qtyUnit(p.orderQty, m.unit) : '–'],
  ];
  body.append(
    h('table', { class: 'mini-table plan-table' }, lines.map((l) => h('tr', null, h('td', null, l[0]), h('td', { class: 'r num' }, l[1])))),
    h('p', { class: 'hint' }, t('planBasis', { n: cur.days, z: cur.z, sl: cur.settings.serviceLevel })),
  );

  // Use the reorder point as the low stock alert, so the alert email comes in time.
  if (p.reorderPoint > 0 && round3(p.reorderPoint) !== round3(m.lowStock || 0)) {
    const useBtn = h('button', { class: 'btn', onclick: async () => {
      useBtn.disabled = true;
      try {
        if (sheet) await sync.setLowStock(m.code, Math.ceil(p.reorderPoint));
        else {
          const all = Object.assign({}, store.getSettings().lowStockLocal || {});
          all[m.code] = Math.ceil(p.reorderPoint);
          store.updateSettings({ lowStockLocal: all });
        }
        toast(t('stockAlertSaved', { qty: qtyUnit(Math.ceil(p.reorderPoint), m.unit) }));
        nav.replace('stock/' + encodeURIComponent(m.code));
      } catch (err) {
        useBtn.disabled = false;
        toast(t('stockAlertFail', { err: String((err && err.message) || err) }), 'error', 6000);
      }
    } }, icon('bell', 16), t('planUseAlert', { qty: qtyUnit(Math.ceil(p.reorderPoint), m.unit) }));
    body.append(useBtn);
  }

  if (!sheet) {
    body.append(h('p', { class: 'hint' }, t('planNoSheet')));
    return details;
  }
  const own = (cur.own && cur.own[m.code]) || {};
  const lead = planInput(own.leadTime, cur.settings.leadTime, t('planLeadTime'));
  const order = planInput(own.orderCost, cur.settings.orderCost, t('planOrderCost'));
  const cost = planInput(own.unitCost, cur.settings.unitCost, t('planUnitCost', { unit: m.unit }));
  const save = h('button', { class: 'btn' }, icon('check', 18), t('planSave'));
  save.onclick = async () => {
    const v = { leadTime: cleanNum(lead.value), orderCost: cleanNum(order.value), unitCost: cleanNum(cost.value) };
    if (Object.keys(v).some((k) => v[k] === null)) return toast(t('planBadNumber'), 'error', 5000);
    save.disabled = true;
    try {
      await sync.savePlanning({ material: m.code, leadTime: v.leadTime, orderCost: v.orderCost });
      if (String(v.unitCost) !== String(own.unitCost === undefined ? '' : own.unitCost)) {
        await sync.savePrice({ kind: 'material', name: m.code, cost: v.unitCost });
        await refreshStock();
      }
      toast(t('planSaved'));
      if (save.isConnected) nav.replace('stock/' + encodeURIComponent(m.code));
    } catch (err) {
      save.disabled = false;
      toast(String((err && err.message) || err) === 'unknown-action' ? t('planOldSheet') : t('errorGeneric'), 'error', 6000);
    }
  };
  body.append(
    h('div', { class: 'plan-fields' },
      planField(t('planLeadTime'), lead, demoTag(p, 'leadTime')),
      planField(t('planOrderCost'), order, demoTag(p, 'orderCost')),
      planField(t('planUnitCost', { unit: m.unit }), cost, demoTag(p, 'unitCost'))),
    h('p', { class: 'hint' }, t('planFieldsHelp')),
    save,
    h('p', { class: 'hint plan-how' }, t('planHow')));
  // Opened after a save, so the person sees the new numbers.
  if (sessionStorage.getItem('prism.planOpen') === m.code) details.open = true;
  details.addEventListener('toggle', () => (details.open ? sessionStorage.setItem('prism.planOpen', m.code) : sessionStorage.removeItem('prism.planOpen')));
  return details;
}

// The values every material uses unless it has its own.
function planSettingsCard(plan) {
  if (!store.sheetConnection().url || !plan || !plan.settings) return null;
  const raw = plan.raw || {};
  const keys = [
    ['serviceLevel', 'planServiceLevel'],
    ['holdingPct', 'planHolding'],
    ['historyDays', 'planHistory'],
    ['leadTime', 'planDefaultLead'],
    ['orderCost', 'planDefaultOrder'],
    ['unitCost', 'planDefaultUnit'],
  ];
  const inputs = {};
  const save = h('button', { class: 'btn' }, icon('check', 18), t('planSave'));
  save.onclick = async () => {
    const global = {};
    for (const [k] of keys) {
      const v = cleanNum(inputs[k].value);
      if (v === null || (k === 'serviceLevel' && v !== '' && (v < 50 || v >= 100))) return toast(t('planBadNumber'), 'error', 5000);
      global[k] = v;
    }
    save.disabled = true;
    try {
      await sync.savePlanning({ global });
      toast(t('planSaved'));
      if (save.isConnected) nav.replace('stock');
    } catch (err) {
      save.disabled = false;
      toast(String((err && err.message) || err) === 'unknown-action' ? t('planOldSheet') : t('errorGeneric'), 'error', 6000);
    }
  };
  const details = h('details', { class: 'card glass plan-card' },
    h('summary', null, icon('sliders', 18), h('span', null, t('planSettingsTitle')), h('small', null, t('planSettingsSub')), h('i', { class: 'chev' }, icon('next', 16, 2))),
    h('div', { class: 'plan-body' },
      h('p', { class: 'hint' }, t('planSettingsHelp')),
      h('div', { class: 'plan-fields' }, keys.map(([k, label]) => {
        inputs[k] = planInput(raw[k], PLAN_DEFAULTS[k], t(label));
        return planField(t(label), inputs[k], raw[k] === '' || raw[k] == null ? h('span', { class: 'plan-demo' }, t('planDemo')) : null);
      })),
      save,
      h('p', { class: 'hint plan-how' }, t('planHow'))));
  if (sessionStorage.getItem('prism.planOpen') === '*') details.open = true;
  details.addEventListener('toggle', () => (details.open ? sessionStorage.setItem('prism.planOpen', '*') : sessionStorage.removeItem('prism.planOpen')));
  return details;
}
