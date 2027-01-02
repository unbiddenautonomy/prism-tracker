// Admin: prices and costs. Sales and production logins can never open this, and
// the sheet refuses them too.
//   #/prices                       three lists: Products, Raw materials, Customers
//   #/prices/product/<name>        selling price, manufacture cost and sale unit
//   #/prices/material/<code>       cost
//   #/prices/customer/<name|new>   a customer and their own prices
// A sale uses the customer's own price for that product when there is one, and
// the product's normal selling price otherwise.
import { h, segmented, toast, confirmDialog } from '../ui.js';
import { t, nameOf } from '../i18n.js';
import { fmtNum, batchKg, beforeLoss, BATCH_LOSS_PCT } from '../recipes.js';
import { icon } from '../icons.js';
import * as nav from '../nav.js';
import * as sync from '../sync.js';

let data = null; // last answer from the sheet
let tab = 'products';

const RUPEE = '₹';

function money(v) {
  return v === '' || v == null ? '' : RUPEE + fmtNum(v);
}

function problem(err) {
  const code = String((err && err.message) || err || '');
  const known = ['name-taken', 'no-name', 'unknown-customer', 'unknown-item'];
  return known.indexOf(code) >= 0 ? t('priceErr_' + code) : t('loginErrReach');
}

function load() {
  return sync.fetchPrices().then((d) => {
    data = d;
    return d;
  });
}

function row(o) {
  return h('button', { class: 'person glass glow', style: o.color ? { '--c': o.color } : null, onclick: o.onclick },
    o.color ? h('span', { class: 'prow-stripe' }) : null,
    h('span', { class: 'person-text' }, h('span', null, o.title), h('span', { class: 'person-status' + (o.missing ? ' is-warn' : '') }, o.sub)),
    h('span', { class: 'chev' }, icon('next', 20)));
}

function listFor(which) {
  if (which === 'materials') {
    return (data.materials || []).map((m) =>
      row({ title: m.code + (m.name && m.name !== m.code ? ' · ' + nameOf(m) : ''), sub: m.cost === '' ? t('priceNoCost') : t('priceCostPer', { v: money(m.cost), unit: m.unit }), missing: m.cost === '',
        onclick: () => nav.go('prices/material/' + encodeURIComponent(m.code)) }));
  }
  if (which === 'customers') {
    const rows = (data.customers || []).map((c) => {
      const n = Object.keys(c.prices || {}).length;
      return row({ title: c.name, sub: n ? t('priceOwnCount', { n }) : t('priceOwnNone'), onclick: () => nav.go('prices/customer/' + encodeURIComponent(c.name)) });
    });
    if (!rows.length) rows.push(h('div', { class: 'empty' }, t('priceNoCustomers')));
    rows.push(h('button', { class: 'btn btn-primary', onclick: () => nav.go('prices/customer/new') }, icon('plus', 18), t('priceAddCustomer')));
    return rows;
  }
  const rows = (data.products || []).map((p) =>
    row({ title: nameOf(p), color: p.color, missing: p.sell === '',
      sub: (p.sell === '' ? t('priceNoPrice') : t('priceSellPer', { v: money(p.sell), unit: p.unit })) + costNote(p),
      onclick: () => nav.go('prices/product/' + encodeURIComponent(p.name)) }));
  return rows.length ? rows : [h('div', { class: 'empty' }, t('noProducts'))];
}

export function pricesScreen(args) {
  const a = args || [];
  if (a[0] === 'product') return itemScreen('product', a[1]);
  if (a[0] === 'material') return itemScreen('material', a[1]);
  if (a[0] === 'customer') return customerScreen(a[1]);
  const list = h('div', { class: 'stack' }, h('div', { class: 'empty' }, t('loading')));
  const draw = () => list.replaceChildren(...listFor(tab));
  if (data) draw();
  load()
    .then(draw)
    .catch((err) => list.replaceChildren(h('div', { class: 'warn-box' }, problem(err))));
  return {
    flow: t('pricesTitle'),
    tone: 'purple',
    heading: t('pricesTitle'),
    sub: t('pricesHelp'),
    body: [
      segmented(
        [{ value: 'products', label: t('priceTabProducts') }, { value: 'materials', label: t('priceTabMaterials') }, { value: 'customers', label: t('priceTabCustomers') }],
        tab,
        (v) => {
          tab = v;
          if (data) draw();
        }
      ),
      list,
    ],
  };
}

// Opened straight from an address: fetch first, then come back to the same screen.
function waitFor(path) {
  load()
    .then(() => nav.replace(path))
    .catch(() => nav.replace('prices'));
  return { flow: t('pricesTitle'), tone: 'purple', heading: t('loading'), body: [] };
}

function moneyInput(value, placeholder) {
  const el = h('input', { class: 'input num', type: 'text', inputmode: 'decimal', maxlength: 10, autocomplete: 'off', placeholder: placeholder || '', value: value === '' || value == null ? '' : String(value) });
  el.addEventListener('input', () => {
    let v = el.value.replace(/,/g, '.').replace(/[^\d.]/g, '');
    const dot = v.indexOf('.');
    if (dot >= 0) v = v.slice(0, dot + 1) + v.slice(dot + 1).replace(/\./g, '').slice(0, 2);
    if (v !== el.value) el.value = v;
  });
  return el;
}

function moneyField(label, input) {
  return h('label', { class: 'field' }, typeof label === 'string' ? h('span', { class: 'label' }, label) : label, h('div', { class: 'sale-qty-row' }, h('span', { class: 'sale-unit' }, RUPEE), input));
}

// What a product's raw materials really cost: one batch's recipe, plus what is lost while
// making, divided by the kg one batch makes. missing = raw materials whose cost isn't typed in yet.
function realCost(name) {
  const full = ((data.config && data.config.products) || []).filter((p) => p.name === name)[0];
  const codes = Object.keys((full && full.recipe) || {});
  if (!codes.length) return null;
  const missing = [];
  let batch = 0;
  codes.forEach((code) => {
    const m = (data.materials || []).filter((x) => x.code === code)[0];
    if (!m || m.cost === '') missing.push(code);
    else batch += Number(m.cost) * Number(full.recipe[code]);
  });
  const size = batchKg(full);
  const round = (v) => Math.round(v * 100) / 100;
  return { missing, batch: round(batch), size, all: round(beforeLoss(batch)), perKg: round(beforeLoss(batch) / size) };
}

// After the selling price in the list: the cost typed in, else the raw material cost.
function costNote(p) {
  if (p.cost !== '') return ' · ' + t('priceCostShort', { v: money(p.cost) });
  const c = realCost(p.name);
  return c && !c.missing.length ? ' · ' + t('priceRawShort', { v: money(c.perKg) }) : '';
}

// The same sum written out line by line. onUse puts the answer in the cost box.
function costCard(c, onUse) {
  if (c.missing.length) return h('p', { class: 'hint' }, t('priceRawMissing', { list: c.missing.join(', ') }));
  const row = (cls, label, value, sub) => h('div', { class: 'yield-row ' + cls }, h('span', null, label, sub ? h('small', { class: 'num' }, sub) : null), h('b', { class: 'num' }, value));
  return h('div', { class: 'stack' },
    h('div', { class: 'label' }, t('priceRawTitle')),
    h('div', { class: 'yield glass' },
      row('', t('priceRawBatch'), money(c.batch)),
      row('', t('priceRawLoss', { n: BATCH_LOSS_PCT }), money(c.all), money(c.batch) + ' ÷ ' + fmtNum(1 - BATCH_LOSS_PCT / 100)),
      row('', t('priceRawMakes'), fmtNum(c.size) + ' kg'),
      row('is-ready', t('priceRawPerKg'), money(c.perKg), money(c.all) + ' ÷ ' + fmtNum(c.size) + ' kg')),
    h('p', { class: 'hint' }, t('priceRawHelp', { n: BATCH_LOSS_PCT })),
    onUse ? h('button', { class: 'btn', onclick: onUse }, t('priceRawUse', { v: money(c.perKg) })) : null);
}

function itemScreen(kind, key) {
  if (!data) return waitFor('prices/' + kind + '/' + encodeURIComponent(key));
  const isProduct = kind === 'product';
  const item = isProduct ? (data.products || []).filter((p) => p.name === key)[0] : (data.materials || []).filter((m) => m.code === key)[0];
  if (!item) {
    nav.replace('prices');
    return null;
  }
  const unitInput = h('input', { class: 'input', type: 'text', maxlength: 12, autocomplete: 'off', value: item.unit || 'kg' });
  const sellInput = moneyInput(item.sell);
  const costInput = moneyInput(item.cost);
  const msg = h('div', { class: 'test-result', role: 'status' });
  const perUnit = () => (isProduct ? unitInput.value.trim() || 'kg' : item.unit);

  async function save() {
    msg.textContent = t('saving');
    msg.className = 'test-result';
    try {
      const req = { kind, name: key, cost: costInput.value };
      if (isProduct) Object.assign(req, { unit: unitInput.value.trim() || 'kg', sell: sellInput.value });
      data = await sync.savePrice(req);
      toast(t('saved'));
      nav.back();
    } catch (err) {
      msg.textContent = problem(err);
      msg.className = 'test-result is-bad';
    }
  }

  // The two price labels say "for 1 <unit>" and follow the unit as it is typed.
  const sellLabel = h('span', { class: 'label' }, t('priceSell', { unit: perUnit() }));
  const costLabel = h('span', { class: 'label' }, isProduct ? t('priceMakeCost', { unit: perUnit() }) : t('priceCost', { unit: perUnit() }));
  unitInput.addEventListener('input', () => {
    sellLabel.textContent = t('priceSell', { unit: perUnit() });
    costLabel.textContent = t('priceMakeCost', { unit: perUnit() });
    drawRaw();
  });
  const raw = isProduct ? realCost(key) : null;
  const rawBox = h('div');
  // The sum is for 1 kg, so it can only fill the cost box of a product sold in kg.
  const drawRaw = () => raw && rawBox.replaceChildren(costCard(raw, perUnit().toLowerCase() === 'kg' ? () => (costInput.value = String(raw.perKg)) : null));
  drawRaw();
  return {
    flow: t('pricesTitle'),
    tone: 'purple',
    heading: isProduct ? nameOf(item) : item.code + (item.name && item.name !== item.code ? ' · ' + nameOf(item) : ''),
    headingColor: isProduct ? item.color : null,
    body: [
      isProduct ? h('label', { class: 'field' }, h('span', { class: 'label' }, t('priceUnit')), unitInput, h('p', { class: 'hint' }, t('priceUnitHelp'))) : null,
      isProduct ? moneyField(sellLabel, sellInput) : null,
      isProduct ? h('p', { class: 'hint' }, t('priceSellHelp')) : null,
      moneyField(costLabel, costInput),
      raw ? rawBox : null,
      msg,
    ],
    footer: h('button', { class: 'btn btn-primary btn-big', onclick: save }, icon('check', 20, 2.25), t('save')),
  };
}

function customerScreen(key) {
  const isNew = key === 'new';
  if (!data) return waitFor('prices/customer/' + encodeURIComponent(key));
  const c = isNew ? { name: '', prices: {} } : (data.customers || []).filter((x) => x.name === key)[0];
  if (!c) {
    nav.replace('prices');
    return null;
  }
  const nameInput = h('input', { class: 'input', type: 'text', maxlength: 60, autocomplete: 'off', value: c.name });
  const msg = h('div', { class: 'test-result', role: 'status' });
  // Every box starts with the normal price. Only a price that differs is kept as
  // the customer's own, so the rest keep following the normal price when it changes.
  const isOwn = (x) => x.el.value !== '' && (x.p.sell === '' || Number(x.el.value) !== Number(x.p.sell));
  const inputs = (data.products || []).map((p) => {
    const own = c.prices[p.name];
    const x = { p, el: moneyInput(own === undefined ? p.sell : own, t('priceNoPriceShort')), tag: h('span', { class: 'person-status' }) };
    const mark = () => {
      x.tag.textContent = isOwn(x) ? t('priceTagOwn') : x.p.sell === '' ? t('priceNoPriceShort') : t('priceTagNormal');
      x.tag.className = 'person-status' + (isOwn(x) ? ' is-ok' : '');
    };
    x.el.addEventListener('input', mark);
    mark();
    return x;
  });

  async function save() {
    const name = nameInput.value.trim();
    if (!name) {
      msg.textContent = t('priceErr_no-name');
      msg.className = 'test-result is-bad';
      return;
    }
    msg.textContent = t('saving');
    msg.className = 'test-result';
    const prices = {};
    inputs.forEach((x) => {
      if (isOwn(x)) prices[x.p.name] = x.el.value;
    });
    try {
      data = await sync.saveCustomer({ name, was: isNew ? undefined : c.name, prices });
      toast(t('saved'));
      tab = 'customers';
      nav.back();
    } catch (err) {
      msg.textContent = problem(err);
      msg.className = 'test-result is-bad';
    }
  }

  async function remove() {
    const ok = await confirmDialog({ title: t('priceDeleteCustomer'), message: t('priceDeleteCustomerConfirm', { name: c.name }), yes: t('yesDelete'), no: t('noKeep'), danger: true });
    if (!ok) return;
    try {
      data = await sync.deleteCustomer(c.name);
      tab = 'customers';
      nav.back();
    } catch (err) {
      toast(problem(err), 'error');
    }
  }

  return {
    flow: t('pricesTitle'),
    tone: 'purple',
    heading: isNew ? t('priceAddCustomer') : c.name,
    body: [
      h('label', { class: 'field' }, h('span', { class: 'label' }, t('priceCustomerName')), nameInput),
      h('div', { class: 'label' }, t('priceOwnTitle')),
      h('p', { class: 'hint' }, t('priceOwnHelp')),
      inputs.length
        ? h('div', { class: 'stack' }, inputs.map((x) =>
            h('label', { class: 'price-row', style: { '--c': x.p.color } },
              h('span', { class: 'price-row-name' }, h('span', { class: 'dot' }), h('span', { class: 'person-text' }, h('span', null, nameOf(x.p), h('span', { class: 'hint' }, ' / ' + x.p.unit)), x.tag)),
              h('span', { class: 'sale-qty-row' }, h('span', { class: 'sale-unit' }, RUPEE), x.el))))
        : h('div', { class: 'empty' }, t('noProducts')),
      msg,
      isNew ? null : h('button', { class: 'btn btn-danger-outline', onclick: remove }, icon('trash', 16), t('priceDeleteCustomer')),
    ],
    footer: h('button', { class: 'btn btn-primary btn-big', onclick: save }, icon('check', 20, 2.25), t('save')),
  };
}

// Forget what was fetched (after logging out).
export function clearPrices() {
  data = null;
}
