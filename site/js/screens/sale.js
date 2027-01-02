// Sales: pick product -> quantity, customer and day -> save. Also today's sales.
// There are no prices here on purpose. A sales person never types or sees one:
// the sheet looks the price up when the sale arrives, and only the admin's
// Prices screen can read it.
import { h, dayPicker, noteField, toast, describeEntry, entryBadge, confirmDialog, syncBadge } from '../ui.js';
import { t, getLang, nameOf } from '../i18n.js';
import { findProduct, localYmd, shortDate, productColor, fmtNum } from '../recipes.js';
import { icon } from '../icons.js';
import * as store from '../store.js';
import * as nav from '../nav.js';
import * as sync from '../sync.js';
import { productGrid } from './production.js';

let draft = null;

function fresh() {
  return { product: null, qty: '', customer: '', date: localYmd(), note: '', editId: null };
}

export function startSale() {
  draft = fresh();
  nav.go('sale');
}

export function resetSaleDraft() {
  draft = fresh();
}

export function openSaleFromEntry(entry, opts) {
  const o = opts || {};
  draft = {
    product: entry.product,
    qty: entry.qty ? String(entry.qty) : '',
    customer: entry.customer || '',
    date: entry.date,
    note: entry.note || '',
    editId: o.asNew ? null : entry.id,
  };
  if (o.replace) nav.replace('sale/qty');
  else nav.go('sale/qty');
}

// Shown while the Sheet script is older than 0.5.0: sales stay on the phone until it is updated.
export function oldSheetNote() {
  const s = store.getSettings();
  if (!store.sheetConnection().url || !s.lastSyncAt || store.sheetTakesSales()) return null;
  return h('div', { class: 'warn-box' }, t(store.isAdmin() ? 'saleOldSheet' : 'saleWaiting'));
}

export function salePickScreen() {
  if (!draft) draft = fresh();
  const cfg = store.getConfig();
  return {
    flow: t('tileSale'),
    tone: 'blue',
    heading: t('saleWhichProduct'),
    body: cfg.products.length
      ? productGrid(cfg.products, (p) => {
          draft.product = p.name;
          nav.go('sale/qty');
        }, draft.product, true)
      : [h('div', { class: 'empty' }, t('noProducts'))],
  };
}

export function saleQtyScreen() {
  const cfg = store.getConfig();
  const product = draft && findProduct(cfg, draft.product);
  if (!product) {
    nav.replace('sale');
    return null;
  }
  const unit = store.saleUnit(product.name);
  const known = store.getSalesLists().customers;
  const saveBtn = h('button', { class: 'btn btn-primary btn-big', onclick: save }, icon('check', 20, 2.25), draft.editId ? t('saveChanges') : t('saleSave'));

  const qtyInput = h('input', { class: 'input sale-qty num', type: 'text', inputmode: 'decimal', maxlength: 9, placeholder: '0', autocomplete: 'off', value: draft.qty });
  qtyInput.addEventListener('input', () => {
    // Digits and one decimal point only, however the keyboard is set.
    let v = qtyInput.value.replace(/,/g, '.').replace(/[^\d.]/g, '');
    const dot = v.indexOf('.');
    if (dot >= 0) v = v.slice(0, dot + 1) + v.slice(dot + 1).replace(/\./g, '').slice(0, 3);
    if (v !== qtyInput.value) qtyInput.value = v;
    draft.qty = v;
    refresh();
  });

  const customerInput = h('input', { class: 'input', type: 'text', maxlength: 60, placeholder: t('saleCustomerPlaceholder'), autocomplete: 'off', value: draft.customer, id: 'sale-customer' });
  const matches = h('div', { class: 'customer-list' });
  function drawMatches() {
    const f = draft.customer.trim().toLowerCase();
    const exact = known.some((c) => c.toLowerCase() === f);
    const list = exact ? [] : known.filter((c) => !f || c.toLowerCase().includes(f)).slice(0, 8);
    matches.replaceChildren(
      ...list.map((c) =>
        h('button', { class: 'btn customer-pick', onclick: () => {
          draft.customer = c;
          customerInput.value = c;
          drawMatches();
          refresh();
        } }, icon('user', 16), c))
    );
  }
  customerInput.addEventListener('input', () => {
    draft.customer = customerInput.value;
    drawMatches();
    refresh();
  });

  function refresh() {
    saveBtn.disabled = !(Number(draft.qty) > 0) || !draft.customer.trim();
  }

  function save() {
    saveBtn.disabled = true;
    try {
      const fields = {
        type: 'sale',
        product: product.name,
        qty: Number(draft.qty),
        unit,
        customer: draft.customer.trim(),
        date: draft.date,
        note: draft.note.trim(),
      };
      const isEdit = !!draft.editId;
      const entry = isEdit ? store.updateEntry(draft.editId, fields) : store.addEntry(fields);
      draft = null;
      sync.syncNow();
      nav.replace('saved/' + entry.id + (isEdit ? '/edit' : '/new'));
    } catch (err) {
      console.error(err);
      saveBtn.disabled = false;
      toast(err.message === 'storage-full' ? t('storageFull') : t('errorGeneric'), 'error', 6000);
    }
  }

  drawMatches();
  refresh();
  return {
    flow: t('tileSale'),
    tone: 'blue',
    heading: nameOf(product),
    headingColor: product.color,
    body: [
      oldSheetNote(),
      h('label', { class: 'field' }, h('span', { class: 'label' }, t('saleHowMuch')),
        h('div', { class: 'sale-qty-row' }, qtyInput, h('span', { class: 'sale-unit' }, unit))),
      h('div', { class: 'field' }, h('label', { class: 'label', for: 'sale-customer' }, t('saleCustomer')), customerInput, matches),
      dayPicker(draft.date, (d) => (draft.date = d), t('saleWhen')),
      noteField(draft.note, (v) => (draft.note = v)),
    ],
    footer: saveBtn,
  };
}

function saleCard(e, cfg) {
  const today = localYmd();
  const del = async () => {
    const ok = await confirmDialog({ title: t('confirmDelete'), message: describeEntry(e, cfg), yes: t('yesDelete'), no: t('noKeep'), danger: true });
    if (!ok) return;
    store.deleteEntry(e.id);
    sync.syncNow();
    toast(t('deletedToast'));
    nav.replace('saleslog');
  };
  const product = findProduct(cfg, e.product);
  return h(
    'div',
    { class: 'entry glass', style: { '--c': productColor(cfg, e.product) } },
    h(
      'div',
      { class: 'entry-top' },
      h('span', { class: 'entry-type', style: { color: 'var(--blue)' } }, icon('box', 16)),
      h('span', { class: 'num' }, e.time, e.date !== today ? ' · ' + t('forDate', { date: shortDate(e.date, getLang()) }) : ''),
      h('span', { class: 'entry-worker' }, e.worker)
    ),
    h('div', { class: 'entry-text' }, fmtNum(e.qty) + ' ' + (e.unit || '') + ' · ' + (product ? nameOf(product) : e.product)),
    h('div', { class: 'entry-reason' }, icon('user', 16), (e.customer || '–') + (e.note ? ' · ' + e.note : '')),
    entryBadge(e.id),
    h(
      'div',
      { class: 'entry-actions' },
      h('button', { class: 'btn', onclick: () => openSaleFromEntry(e) }, icon('edit', 16), t('change')),
      h('button', { class: 'btn btn-danger-outline', onclick: del }, icon('trash', 16), t('delete'))
    )
  );
}

export function salesLogScreen() {
  const cfg = store.getConfig();
  const list = store.todayEntries('sale');
  return {
    flow: t('tileSalesLog'),
    tone: 'blue',
    heading: t('tileSalesLog'),
    sub: t('salesLogHelp'),
    body: [
      oldSheetNote(),
      list.length ? h('div', { class: 'stack' }, list.map((e) => saleCard(e, cfg))) : h('div', { class: 'empty' }, t('salesLogEmpty')),
      h('p', { class: 'hint row' }, icon('lock', 14), t('logLocked')),
      syncBadge(),
    ],
  };
}
