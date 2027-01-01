// Admin › Planning › Count stock: type what is really on the shelf, and the app
// records the difference as a stock correction (a normal stock in/out entry marked
// "Stock count"), so the app and the shelf agree again. Corrections can be deleted
// on the material's Stock page like any other stock change.
import { h, dot, toast, confirmDialog, syncBadge } from '../ui.js';
import { t, getLang, nameOf } from '../i18n.js';
import { findMaterial, fmtNum, round3, localYmd, shortDate } from '../recipes.js';
import { icon } from '../icons.js';
import * as store from '../store.js';
import * as nav from '../nav.js';
import * as sync from '../sync.js';
import { currentStock, refreshStock } from './stock.js';
import { qtyUnit } from './planning.js';

const COUNT_MARK = 'Stock count'; // start of "Entered as" on a correction (the Sheet is in English)
let typed = {}; // code -> text typed, kept while the screen is redrawn

export function countScreen() {
  const box = h('div', { class: 'stack' });
  const saveBtn = h('button', { class: 'btn btn-primary btn-big', onclick: save });
  let rows = [];

  function diffs() {
    return rows
      .map((r) => {
        const text = String(typed[r.code] || '').trim().replace(',', '.');
        if (text === '') return null;
        const n = Number(text);
        if (!(n >= 0)) return { r, bad: true };
        return { r, counted: round3(n), diff: round3(n - r.left) };
      })
      .filter(Boolean);
  }

  function updateButton() {
    const d = diffs();
    const bad = d.some((x) => x.bad);
    const changes = d.filter((x) => !x.bad && x.diff !== 0);
    saveBtn.disabled = bad || !d.length;
    saveBtn.replaceChildren(icon('check', 20, 2.25), bad ? t('planBadNumber') : !d.length ? t('countTypeFirst') : t('countSave', { n: d.length, c: changes.length }));
  }

  function draw() {
    const cur = currentStock();
    if (!cur) {
      box.replaceChildren(h('div', { class: 'empty' }, t('loading')));
      return;
    }
    const cfg = store.getConfig();
    rows = cur.rows.filter((r) => r.tracked);
    if (!rows.length) {
      box.replaceChildren(h('div', { class: 'empty' }, t('countNothing')));
      return;
    }
    box.replaceChildren(
      ...rows.map((r) => {
        const m = findMaterial(cfg, r.code) || {};
        const diffEl = h('div', { class: 'count-diff num' });
        const showDiff = () => {
          const text = String(typed[r.code] || '').trim().replace(',', '.');
          const n = Number(text);
          diffEl.className = 'count-diff num';
          if (text === '') diffEl.textContent = '';
          else if (!(n >= 0)) {
            diffEl.textContent = t('planBadNumber');
            diffEl.classList.add('is-bad');
          } else {
            const d = round3(n - r.left);
            diffEl.textContent = d === 0 ? t('countSame') : (d > 0 ? '+' : '−') + qtyUnit(Math.abs(d), r.unit) + ' ' + (d > 0 ? t('countMore') : t('countLess'));
            diffEl.classList.add(d === 0 ? 'is-same' : d > 0 ? 'is-more' : 'is-less');
          }
        };
        const input = h('input', {
          class: 'input num count-input', type: 'text', inputmode: 'decimal', maxlength: 9, autocomplete: 'off',
          placeholder: '–', value: typed[r.code] || '', 'aria-label': t('countCounted') + ' ' + r.code,
          oninput: (e) => {
            typed[r.code] = e.target.value;
            showDiff();
            updateButton();
          },
        });
        showDiff();
        const c = (m.containers || [])[0];
        return h('div', { class: 'count-row glass' },
          h('div', { class: 'count-name' }, dot(r.color), h('b', null, r.code), nameOf(m) && nameOf(m) !== r.code ? h('small', null, nameOf(m)) : null),
          h('div', { class: 'count-book' }, t('countBook', { qty: qtyUnit(r.left, r.unit) }), c ? h('small', null, t('countContainer', { name: nameOf(c), qty: qtyUnit(c.size, r.unit) })) : null),
          h('label', { class: 'count-field' }, h('span', null, t('countCounted')), input, h('span', { class: 'alert-unit' }, r.unit)),
          diffEl);
      }),
      ...[history(cfg)].filter(Boolean)
    );
    updateButton();
  }

  async function save() {
    const d = diffs();
    if (!d.length || d.some((x) => x.bad)) return;
    const changes = d.filter((x) => x.diff !== 0);
    const lines = d.map((x) => x.r.code + ': ' + (x.diff === 0 ? t('countSame') : (x.diff > 0 ? '+' : '−') + qtyUnit(Math.abs(x.diff), x.r.unit)));
    const ok = await confirmDialog({ title: t('countConfirmTitle'), message: lines.join('\n'), yes: t('countConfirmYes'), no: t('noKeep') });
    if (!ok) return;
    const me = (store.currentUser() || {}).name || 'Admin';
    try {
      changes.forEach((x) => {
        const q = Math.abs(x.diff);
        store.addEntry({
          type: 'stock',
          move: x.diff > 0 ? 'in' : 'out',
          material: x.r.code,
          qty: q,
          unit: x.r.unit,
          entered: COUNT_MARK + ': ' + fmtNum(x.counted) + ' ' + x.r.unit + ' counted, app had ' + fmtNum(x.r.left),
          enteredCount: null,
          enteredContainer: '',
          product: '',
          batches: null,
          reason: '',
          note: '',
          date: localYmd(),
          worker: me,
          lines: [{ material: x.r.code, qty: q, unit: x.r.unit }],
        });
      });
      typed = {};
      store.updateSettings({ lastStockCount: localYmd() }); // hides "time to count" for 30 days
      toast(changes.length ? t('countSaved', { n: changes.length }) : t('countAllSame'));
      sync.syncNow();
      nav.replace('count');
    } catch (err) {
      console.error(err);
      toast(err.message === 'storage-full' ? t('storageFull') : t('errorGeneric'), 'error', 6000);
    }
  }

  draw();
  if (store.sheetConnection().url) {
    box.style.opacity = '0.6';
    refreshStock().then(() => {
      box.style.opacity = '';
      if (box.isConnected) draw();
    });
  }
  return {
    flow: t('secPlanning'),
    tone: 'blue',
    heading: t('toolCount'),
    sub: t('countHelp'),
    body: [box, syncBadge()],
    footer: saveBtn,
  };
}

// The last corrections, so the admin can see what a count changed.
function history(cfg) {
  const list = store
    .allEntries()
    .filter((e) => e.type === 'stock' && e.status !== 'deleted' && String(e.entered || '').indexOf(COUNT_MARK) === 0)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .slice(0, 6);
  if (!list.length) return null;
  return h('div', { class: 'panel glass' },
    h('div', { class: 'panel-title' }, t('countHistory')),
    list.map((e) => h('div', { class: 'rrow' },
      h('div', { class: 'rrow-name' }, dot((findMaterial(cfg, e.material) || {}).color || ''), h('span', null, e.material + ' · ' + shortDate(e.date, getLang()))),
      h('div', { class: 'rrow-val num' }, (e.move === 'out' ? '−' : '+') + qtyUnit(e.qty, e.unit)))),
    h('p', { class: 'hint' }, t('countHistoryNote')));
}
