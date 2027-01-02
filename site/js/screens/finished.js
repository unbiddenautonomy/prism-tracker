// Finished products in stock, in kg, for the admin and the inventory role.
//   #/finished          every product with what's left
//   #/finished/<name>   add or remove by hand, recent changes
// Batches made add to it and sales take off by themselves (computeFinished in report.js).
// Only the admin is told how the number came about: others don't see that batches or
// sales are recorded at all.
import { h, numpad, segmented, dayPicker, noteField, toast, dot, syncBadge } from '../ui.js';
import { t, nameOf } from '../i18n.js';
import { findProduct, fmtNum, round3, localYmd } from '../recipes.js';
import { computeFinished, finishFinishedRow } from '../report.js';
import { stockBar } from '../charts.js';
import { icon } from '../icons.js';
import * as store from '../store.js';
import * as nav from '../nav.js';
import * as sync from '../sync.js';
import { refreshStock, keepFresh, recentList, showSource, nothingYet, qtyUnit } from './stock.js';

let draft = null; // { name, move: 'in'|'out', amount, note, date }

const SUMS = ['made', 'sold', 'spoiled', 'added', 'removed'];

// The sheet's last numbers, put right for what this phone has added, changed or deleted
// since; without a sheet, this phone's own entries. null = the sheet was never reached.
function currentFinished() {
  const cfg = store.getConfig();
  if (!store.sheetConnection().url) return { rows: computeFinished(store.allEntries(), cfg), source: 'phone', at: null };
  const cache = store.getStockCache();
  if (!cache || !cache.finished) return null;
  const fromSheet = {};
  cache.finished.forEach((s) => (fromSheet[s.name] = s));
  // Anything from before a product's opening count isn't in the numbers and doesn't go in.
  const counts = (e) => e && !(e.date + ' ' + e.time < ((fromSheet[e.product] || {}).since || ''));
  const changes = store.changesSince(cache.finishedSeen);
  const rows = computeFinished(changes.map((c) => c.now).filter(counts), cfg);
  const gone = computeFinished(changes.map((c) => c.was).filter(counts), cfg);
  rows.forEach((r, i) => {
    const s = fromSheet[r.name];
    if (!s) return;
    SUMS.forEach((k) => (r[k] = round3(r[k] + (Number(s[k]) || 0) - gone[i][k])));
    const units = Object.assign({}, s.other, r.other, gone[i].other);
    Object.keys(units).forEach((u) => {
      const q = round3((r.other[u] || 0) + ((s.other || {})[u] || 0) - (gone[i].other[u] || 0));
      if (q) r.other[u] = q;
      else delete r.other[u];
    });
    finishFinishedRow(r);
  });
  return { rows, source: 'sheet', at: cache.at };
}

// The app updates before the Sheet script is pasted: until then there is nothing to show.
const oldSheet = () => !!store.sheetConnection().url && !store.sheetHasInventory();

const otherNote = (r) => {
  const units = Object.keys(r.other || {});
  return store.isAdmin() && units.length ? t('finOther', { list: units.map((u) => fmtNum(r.other[u]) + ' ' + u).join(', ') }) : '';
};

export function finishedScreen(args) {
  if (oldSheet()) return { flow: t('finTitle'), tone: 'blue', heading: t('finTitle'), body: [h('div', { class: 'warn-box' }, t('finOldSheet'))] };
  return args && args[0] ? itemScreen(args[0]) : listScreen();
}

function card(r, p, max) {
  const note = r.left < 0 ? t('finNegative') : otherNote(r);
  return h('button', { class: 'stock-card glass glow', style: { '--c': p.color }, onclick: () => nav.go('finished/' + encodeURIComponent(r.name)) },
    h('div', { class: 'stock-head' },
      h('span', { class: 'stock-code' }, dot(p.color), nameOf(p)),
      h('span', { class: 'stock-left num' }, fmtNum(r.left), h('small', null, ' kg ' + t('stockLeft'))),
      h('span', { class: 'chev' }, icon('next', 20))),
    stockBar(Math.max(0, r.left), 0, max, p.color, false),
    note ? h('div', { class: 'stock-meta' }, h('span', null, note)) : null);
}

function listScreen() {
  const source = h('div', { class: 'report-source' });
  const box = h('div', { class: 'stack' });
  function draw() {
    const cur = currentFinished();
    const cfg = store.getConfig();
    if (!cur) {
      source.textContent = '';
      box.replaceChildren(h('div', { class: 'empty' }, nothingYet()));
      return;
    }
    showSource(source, cur);
    const max = Math.max(1, ...cur.rows.map((r) => r.left));
    box.replaceChildren(...(cur.rows.length ? cur.rows.map((r) => card(r, findProduct(cfg, r.name), max)) : [h('div', { class: 'empty' }, t('noProducts'))]));
  }
  async function load(quiet) {
    if (quiet !== true) box.style.opacity = '0.6';
    await refreshStock();
    box.style.opacity = '';
    if (box.isConnected) draw();
  }
  draw();
  const online = !!store.sheetConnection().url;
  if (online) {
    load();
    keepFresh(box, load);
  }
  return {
    flow: t('finTitle'),
    tone: 'blue',
    heading: t('finTitle'),
    sub: t(store.isAdmin() ? 'finHelp' : 'finHelpUser'),
    body: [source, box, online ? h('button', { class: 'btn', onclick: load }, icon('refresh', 18), t('refresh')) : null, syncBadge()],
  };
}

function itemScreen(name) {
  const cfg = store.getConfig();
  const p = findProduct(cfg, name);
  if (!p) {
    nav.replace('finished');
    return null;
  }
  if (!draft || draft.name !== name) draft = { name, move: 'in', amount: '', note: '', date: localYmd() };
  const cur = currentFinished();
  const row = cur ? cur.rows.find((r) => r.name === name) : null;
  const howLabel = h('div', { class: 'label' });
  const display = h('div', { class: 'amount-value' });
  const warn = h('div', { class: 'hint center' });
  const saveBtn = h('button', { class: 'btn btn-primary btn-big', onclick: save });
  const qty = () => round3(parseFloat(draft.amount) || 0);
  const pad = numpad({
    value: draft.amount,
    onChange: (s) => {
      draft.amount = s;
      draw();
    },
  });

  function draw() {
    const q = qty();
    const adding = draft.move === 'in';
    howLabel.textContent = t(adding ? 'stockAddHow' : 'stockRemoveHow');
    display.textContent = draft.amount || '0';
    display.classList.toggle('is-empty', !draft.amount);
    warn.textContent = !adding && row && q > row.left ? t('stockMoreThanLeft', { qty: qtyUnit(Math.max(0, row.left), 'kg') }) : '';
    saveBtn.disabled = !(q > 0);
    saveBtn.classList.toggle('btn-danger', !adding && q > 0);
    saveBtn.replaceChildren(...(q > 0 ? [icon(adding ? 'plus' : 'minus', 20, 2.25), t(adding ? 'stockSaveAdd' : 'stockSaveRemove', { qty: qtyUnit(q, 'kg') })] : [t('enterAmount')]));
  }

  function save() {
    const q = qty();
    if (!(q > 0)) return;
    saveBtn.disabled = true;
    try {
      store.addEntry({
        type: 'stock',
        move: draft.move,
        material: '',
        product: p.name,
        batches: null,
        qty: q,
        unit: 'kg',
        entered: '',
        reason: '',
        note: draft.note.trim(),
        date: draft.date,
        lines: [], // no raw material moves
      });
      toast(t(draft.move === 'in' ? 'stockAddedToast' : 'stockRemovedToast', { qty: qtyUnit(q, 'kg'), code: nameOf(p) }));
      draft = null;
      sync.syncNow();
      nav.back();
    } catch (err) {
      console.error(err);
      saveBtn.disabled = false;
      toast(err.message === 'storage-full' ? t('storageFull') : t('errorGeneric'), 'error', 6000);
    }
  }

  const line = (label, v, sign) => (v ? h('div', { class: 'yield-row' }, h('span', null, label), h('b', { class: 'num' }, sign + fmtNum(v) + ' kg')) : null);
  const sums = row && store.isAdmin()
    ? [line(t('finMade'), row.made, '+ '), line(t('finAdded'), row.added, '+ '), line(t('finSold'), row.sold, '− '), line(t('finSpoiled'), row.spoiled, '− '), line(t('finRemoved'), row.removed, '− ')].filter(Boolean)
    : [];
  draw();
  return {
    flow: t('finTitle'),
    tone: 'blue',
    heading: nameOf(p),
    headingColor: p.color,
    body: [
      h('div', { class: 'stock-now glass' },
        h('div', { class: 'label' }, t('stockNow')),
        h('div', { class: 'stock-now-val num' }, row ? qtyUnit(row.left, 'kg') : '–'),
        row && row.left < 0 ? h('div', { class: 'hint' }, t('finNegative')) : null),
      sums.length ? h('div', { class: 'yield glass' }, sums) : null,
      row && otherNote(row) ? h('div', { class: 'warn-box' }, otherNote(row)) : null,
      segmented([{ value: 'in', label: t('stockAdd') }, { value: 'out', label: t('stockRemove') }], draft.move, (v) => {
        draft.move = v;
        draw();
      }),
      howLabel,
      h('div', { class: 'amount glass' }, display, h('div', { class: 'amount-unit' }, 'kg')),
      warn,
      pad,
      noteField(draft.note, (v) => (draft.note = v)),
      dayPicker(draft.date, (d) => (draft.date = d), t('stockWhen')),
      recentList((e) => !e.material && e.product === p.name, cfg, 'finished/' + encodeURIComponent(p.name)),
    ],
    footer: saveBtn,
  };
}
