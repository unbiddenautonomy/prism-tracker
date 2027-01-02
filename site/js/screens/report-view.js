// Report screen: a dashboard built from the same numbers as the daily email.
import { h, dot, segmented, lossSwitch } from '../ui.js';
import { t, getLang, nameOf } from '../i18n.js';
import { localYmd, addDays, prettyDate, shortDate, fmtNum, round3, materialColor, batchesLabel, batchesKgLabel, BATCH_LOSS_PCT, findProduct, lineText, reasonByKey, normalizeConfig } from '../recipes.js';
import { buildReportModel, renderReportText, REPORT_TEXT, computeStock, buildPeriodReport, renderPeriodText, periodLabel, shiftPeriod, addKg, withoutLoss } from '../report.js';
import { icon, REASON_ICONS } from '../icons.js';
import { sparkline, bar, usedWastedBar, stockBar, columns } from '../charts.js';
import { currentStock, lowStockBox } from './stock.js';
import * as store from '../store.js';
import * as nav from '../nav.js';
import * as sync from '../sync.js';

// Chart colours come from app.css (--viz-*), one set for dark and one for light,
// checked so batches and waste stay apart for colour-blind eyes too.
const cssVar = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
const BATCHES = () => cssVar('--viz-batches', '#00a888');
const WASTE = () => cssVar('--viz-waste', '#e76624');
const AVG = () => cssVar('--viz-avg', '#9887ef');

let day = null;
let mode = 'day'; // 'day' | 'month' | 'year'
let monthKey = null; // 'YYYY-MM'
let yearKey = null; // 'YYYY'
let lastModel = null;

export function openReport() {
  day = localYmd();
  mode = 'day';
  monthKey = day.slice(0, 7);
  yearKey = day.slice(0, 4);
  nav.go('report');
}

// From the search box: a day ('YYYY-MM-DD'), month ('YYYY-MM') or year ('YYYY').
export function openReportAt(m, key) {
  const today = localYmd();
  mode = m === 'month' || m === 'year' ? m : 'day';
  day = mode === 'day' ? key : today;
  monthKey = mode === 'month' ? key : day.slice(0, 7);
  yearKey = mode === 'year' ? key : day.slice(0, 4);
  nav.go('report');
}

// From a chart column: show that day, or that month.
function openDay(ymd) {
  day = ymd;
  mode = 'day';
  nav.replace('report');
}
function openMonth(key) {
  monthKey = key;
  mode = 'month';
  nav.replace('report');
}

const MONTHS_SHORT = {
  en: ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'],
  hi: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'], // Hindi month initials repeat (अ x3), so numbers
};

// Stock without a fresh answer from the sheet: today's best guess on this phone.
function localStock(cfg) {
  if (day === localYmd()) {
    const cur = currentStock();
    if (cur) return cur.rows;
  }
  return store.sheetConnection().url ? null : computeStock(store.allEntries(), cfg, day);
}

function localModel(cfg) {
  return buildReportModel({ entries: store.allEntries(), config: cfg, date: day, phones: [], source: 'phone', stock: localStock(cfg) });
}

function stockPanel(stock, L, lang, endDay, noMoves) {
  const tracked = stock.filter((r) => r.tracked);
  const head = h('div', { class: 'panel-title' }, L.stock, h('small', null, L.stockEnd.replace('{date}', shortDate(endDay || day, lang))));
  if (!tracked.length) return h('div', { class: 'panel glass' }, head, h('p', { class: 'hint' }, L.stockNone));
  const max = Math.max(1, ...tracked.map((r) => Math.max(r.left, r.lowStock)));
  const notYet = stock.filter((r) => !r.tracked).map((r) => r.code);
  return h('div', { class: 'panel glass' },
    head,
    tracked.map((r) => {
      const out = round3(r.day.used + r.day.wasted + r.day.removed);
      const moves = noMoves ? '' : [r.day.added ? '+' + fmtNum(r.day.added) : '', out ? '−' + fmtNum(out) : ''].filter(Boolean).join(' ');
      return h('div', { class: 'rrow' + (r.low ? ' is-low' : ''), title: r.lowStock ? L.stockAlert + ' ' + fmtNum(r.lowStock) + ' ' + r.unit : '' },
        h('div', { class: 'rrow-name' }, dot(r.color), h('span', null, r.code), r.low ? h('b', { class: 'low-badge' }, L.stockLow) : null),
        h('div', { class: 'rrow-val num' }, fmtNum(r.left), h('small', null, ' ' + r.unit), moves ? h('small', null, ' · ' + moves) : null),
        stockBar(r.left, r.lowStock, max, r.color, r.low));
    }),
    notYet.length ? h('p', { class: 'hint' }, L.stockNotTracked + ': ' + notYet.join(', ')) : null);
}

function kpi(label, value, series, color) {
  return h('div', { class: 'kpi glass' },
    h('div', { class: 'kpi-label' }, label),
    h('div', { class: 'kpi-value num' }, value),
    series ? sparkline(series, { color, width: 92, height: 26, label: label }) : null);
}

function productPanel(p, cfg, L, lang) {
  if (!p.production.length) return h('div', { class: 'panel glass' }, h('div', { class: 'panel-title' }, L.production), h('p', { class: 'hint' }, L.nothing));
  const max = Math.max(...p.production.map((r) => r.batches));
  return h('div', { class: 'panel glass' },
    h('div', { class: 'panel-title' }, L.production, h('small', { class: 'num' }, batchesLabel(p.batches, lang))),
    p.production.map((r) => {
      const prod = findProduct(cfg, r.product);
      const name = prod ? nameOf(prod) : r.product;
      // Tap a product to see who made how many.
      const detail = h('div', { class: 'rrow-detail num', hidden: true },
        Object.keys(r.byWorker).sort((a, b) => r.byWorker[b] - r.byWorker[a]).map((w) => h('span', null, w + ' ' + fmtNum(r.byWorker[w]))));
      const row = h('button', { type: 'button', class: 'rrow rrow-btn', 'aria-expanded': 'false', onclick: () => {
        const open = detail.hidden;
        detail.hidden = !open;
        row.classList.toggle('is-open', open);
        row.setAttribute('aria-expanded', open ? 'true' : 'false');
      } },
        h('div', { class: 'rrow-name' }, dot(r.color), h('span', null, name), h('i', { class: 'chev' }, icon('next', 14, 2))),
        h('div', { class: 'rrow-val num' }, batchesLabel(r.batches, lang), r.kg ? h('small', null, ' · ' + fmtNum(r.kg.made) + ' kg') : null),
        bar(r.batches, max, r.color),
        detail);
      return row;
    }),
    p.kg && p.kg.made ? h('div', { class: 'yield is-plain' },
      h('div', { class: 'yield-row is-ready' }, h('span', null, L.kgReady), h('b', { class: 'num' }, fmtNum(p.kg.made) + ' kg'))) : null);
}

function materialPanel(p, L) {
  const real = p.materials.filter((m) => m.total > 0);
  const head = h('div', { class: 'panel-title' }, L.rawMaterial);
  if (!real.length) return h('div', { class: 'panel glass' }, head, h('p', { class: 'hint' }, L.nothing));
  const max = Math.max(...real.map((m) => m.total));
  const hint = h('p', { class: 'hint' });
  const list = h('div');
  const draw = (ideal) => {
    hint.textContent = t(ideal ? 'rawIdealHint' : 'rawRealHint', { n: BATCH_LOSS_PCT });
    list.replaceChildren(...real.map((m) => materialRow(m, ideal, max, L)));
  };
  draw(false);
  // A Sheet script before 0.8.1 doesn't send both numbers.
  const both = store.isAdmin() && real.every((m) => 'usedLoss' in m);
  return h('div', { class: 'panel glass' },
    head,
    both ? lossSwitch(false, draw) : null,
    both ? hint : null,
    h('div', { class: 'legend' }, h('span', null, h('i'), t('legendUsed')), h('span', null, h('i', { class: 'hatch' }), t('legendWasted'))),
    list);
}

function materialRow(real, ideal, max, L) {
  const m = ideal ? withoutLoss(real) : real;
  const less = round3(real.total - m.total);
  return h('div', { class: 'rrow', title: m.code + ': ' + fmtNum(m.used) + ' + ' + fmtNum(m.wasted) + ' ' + m.unit },
        h('div', { class: 'rrow-name' }, dot(m.color), h('span', null, m.code)),
        h('div', { class: 'rrow-val num' }, fmtNum(m.total), h('small', null, ' ' + m.unit),
          m.wasted ? h('small', null, ' · ' + L.wasted + ' ' + fmtNum(m.wasted)) : null,
          ideal ? h('small', null, ' · ' + t('rawLess', { qty: fmtNum(less) + ' ' + m.unit })) : null),
        usedWastedBar(m.used, m.wasted, max, m.color));
}

function wastePanel(p, cfg, L, lang, isToday) {
  const head = h('div', { class: 'panel-title' }, L.waste, h('small', { class: 'num' }, p.wasteCount + ' ' + L.entriesWord));
  if (!p.wasteCount) return h('div', { class: 'panel glass' }, head, h('p', { class: 'hint' }, L.nothing));
  if (!isToday) {
    return h('div', { class: 'panel glass' }, head,
      h('div', { class: 'pills' }, p.reasons.map((r) => {
        const rs = reasonByKey(r.reason);
        return h('span', { class: 'pill' }, icon(REASON_ICONS[r.reason] || 'dots', 15), lang === 'hi' ? rs.hi : rs.en, h('b', { class: 'num' }, String(r.count)));
      })));
  }
  return h('div', { class: 'panel glass' }, head,
    h('div', null, p.waste.map((w) => {
      const rs = reasonByKey(w.reason);
      const prod = findProduct(cfg, w.product);
      const what = w.material
        ? w.material + ' · ' + fmtNum(w.qty) + ' ' + w.unit
        : (prod ? nameOf(prod) : w.product) + ' · ' + batchesKgLabel(w.batches, prod, lang);
      return h('div', { class: 'wrow' },
        h('span', { class: 'action-icon' }, icon(REASON_ICONS[w.reason] || 'dots', 18)),
        h('div', null,
          h('div', { class: 'wrow-main' }, what),
          h('div', { class: 'wrow-meta num' }, [w.time, lang === 'hi' ? rs.hi : rs.en, w.worker, w.note].filter(Boolean).join(' · ')),
          !w.material && w.lines.length ? h('div', { class: 'wrow-meta num' }, lineText(w.lines) + (w.madeBefore ? ' · ' + L.madeBefore : '')) : null));
    })));
}

function workersPanel(p, L) {
  if (!p.workers.length) return null;
  return h('div', { class: 'panel glass' },
    h('div', { class: 'panel-title' }, L.workers),
    h('table', { class: 'mini-table' },
      h('tr', null, h('th', null, L.worker), h('th', { class: 'r' }, L.batches), h('th', { class: 'r' }, L.waste)),
      p.workers.map((w) => h('tr', null, h('td', null, w.worker), h('td', { class: 'r' }, fmtNum(w.batches)), h('td', { class: 'r' }, String(w.wasteEntries))))));
}

function phonesPanel(model, L) {
  if (!model.phones.length) return null;
  return h('div', { class: 'panel glass' },
    h('div', { class: 'panel-title' }, L.phones),
    model.phones.map((p) => h('div', { class: 'rrow' },
      // Grey, with no warning, for a phone nobody has used for over a week.
      h('div', { class: 'rrow-name' }, h('span', { class: 'dot', style: { '--c': p.sentToday ? 'var(--emerald)' : p.recent ? 'var(--amber)' : 'var(--text-3)' } }), h('span', null, p.phone)),
      h('div', { class: 'rrow-val num' }, h('small', null, friendlyTime(p.lastSync) + (!p.sentToday && p.recent ? ' · ' + L.notToday : ''))))));
}

// "2026-11-03 01:09" -> "Today 01:09" / "2 Nov 18:40"
function friendlyTime(stamp) {
  const d = String(stamp || '').slice(0, 10);
  const time = String(stamp || '').slice(11, 16);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return stamp || '';
  return (d === localYmd() ? t('today') : shortDate(d, getLang())) + (time ? ' ' + time : '');
}

function dashboard(model, cfg) {
  const lang = getLang();
  const L = REPORT_TEXT[lang] || REPORT_TEXT.en;
  const d = Number(model.date.slice(8, 10));
  return [
    model.warnings.length ? h('div', { class: 'warn-box' }, h('b', null, L.warnings), h('ul', null, model.warnings.map((w) => h('li', null, w)))) : null,
    model.stock ? lowStockBox(model.stock.filter((r) => r.low), store.isAdmin()) : null,
    h('div', { class: 'kpis kpis-3' },
      kpi(L.batchesToday, fmtNum(model.today.batches), model.series.batches, BATCHES()),
      kpi(L.wasteToday, String(model.today.wasteCount), model.series.waste, WASTE()),
      kpi(L.batchesMonth, fmtNum(model.month.batches), null, AVG())),
    h('div', { class: 'section-title' }, L.today, h('small', null, shortDate(model.date, lang))),
    productPanel(model.today, cfg, L, lang),
    materialPanel(model.today, L),
    wastePanel(model.today, cfg, L, lang, true),
    model.stock ? stockPanel(model.stock, L, lang) : null,
    h('div', { class: 'section-title' }, L.month, h('small', null, (d === 1 ? '' : '1–') + shortDate(model.date, lang))),
    trendPanel({
      title: L.byDay,
      slots: model.series.days,
      labels: dayLabels(model.series.days),
      titles: model.series.days.map((s) => prettyDate(s, lang)),
      upTo: model.series.days.length,
      batches: model.series.batches,
      waste: model.series.waste,
      openLabel: t('openDay'),
      onOpen: openDay,
    }, L, lang),
    productPanel(model.month, cfg, L, lang),
    materialPanel(model.month, L),
    wastePanel(model.month, cfg, L, lang, false),
    workersPanel(model.month, L),
    phonesPanel(model, L),
  ];
}

// Batches as columns, one per day (or month). Tap, hover or focus a column to read
// its numbers; "Open" goes to that day (or month).
function trendPanel(opts, L, lang) {
  const { title, sub, slots, batches, waste, labels, titles, upTo, openLabel, onOpen } = opts;
  const text = h('div', { class: 'chart-readout-text' });
  const open = h('button', { type: 'button', class: 'btn' }, openLabel, icon('next', 16, 2));
  const readout = h('div', { class: 'chart-readout', 'aria-live': 'polite' }, text, open);
  let picked = null;
  open.onclick = () => picked != null && onOpen(slots[picked]);
  const show = (i) => {
    if (i == null) return;
    picked = i;
    text.replaceChildren(
      h('b', null, titles[i]),
      h('small', { class: 'num' },
        h('span', null, h('i', { class: 'key', style: { '--c': BATCHES() } }), batchesLabel(batches[i], lang)),
        h('span', null, h('i', { class: 'key', style: { '--c': WASTE() } }), L.waste + ' ' + waste[i])));
  };
  // Start on the latest day (or month) that has something, else the latest one.
  let start = Math.max(0, upTo - 1);
  for (let i = upTo - 1; i >= 0; i--) if (batches[i] || waste[i]) { start = i; break; }
  const chart = columns(batches, labels, { color: BATCHES(), upTo, titles, label: title, onPick: show });
  chart.pick(start);
  return h('div', { class: 'panel glass' },
    h('div', { class: 'panel-title' }, title, sub ? h('small', { class: 'num' }, sub) : null),
    readout,
    chart);
}

function dayLabels(slots) {
  return slots.map((s) => {
    const d = Number(s.slice(8, 10));
    return d === 1 || d % 5 === 0 ? String(d) : '';
  });
}

// Local month/year totals from the entries on this phone (about two months are kept).
function localPeriod(cfg) {
  const key = mode === 'year' ? yearKey : monthKey;
  return buildPeriodReport({ entries: store.allEntries(), config: cfg, period: mode, key, today: localYmd(), source: 'phone' });
}

function periodDashboard(model, cfg) {
  const lang = getLang();
  const L = REPORT_TEXT[lang] || REPORT_TEXT.en;
  const p = model.total;
  const isYear = model.period === 'year';
  const slots = model.series.slots;
  const labels = isYear ? MONTHS_SHORT[lang === 'hi' ? 'hi' : 'en'].slice() : dayLabels(slots);
  const titles = slots.map((s) => (isYear ? periodLabel('month', s, lang) : prettyDate(s, lang)));
  const upTo = model.series.upTo;
  const trend = (arr) => arr.slice(0, Math.max(1, upTo));
  return [
    model.warnings.length ? h('div', { class: 'warn-box' }, h('b', null, L.warnings), h('ul', null, model.warnings.map((w) => h('li', null, w)))) : null,
    h('div', { class: 'kpis kpis-3' },
      kpi(L.batchesPeriod, fmtNum(p.batches), trend(model.series.batches), BATCHES()),
      kpi(L.wastePeriod, String(p.wasteCount), trend(model.series.waste), WASTE()),
      kpi(L.perWorkDay, fmtNum(model.perWorkDay), null, AVG())),
    trendPanel({
      title: isYear ? L.byMonth : L.byDay,
      sub: L.workDays.replace('{n}', model.workDays),
      slots, labels, titles, upTo,
      batches: model.series.batches,
      waste: model.series.waste,
      openLabel: isYear ? t('openMonth') : t('openDay'),
      onOpen: isYear ? openMonth : openDay,
    }, L, lang),
    productPanel(p, cfg, L, lang),
    materialPanel(p, L),
    wastePanel(p, cfg, L, lang, false),
    workersPanel(p, L),
    model.stock ? stockPanel(model.stock, L, lang, model.to, true) : null,
  ];
}

export function reportScreen() {
  if (!day) day = localYmd();
  const today = localYmd();
  const lang = getLang();
  const cfg = store.getConfig();
  const source = h('div', { class: 'report-source' }, t('loading'));
  const out = h('div', { class: 'stack', style: { gap: '14px' } }, h('div', { class: 'empty' }, t('loading')));

  if (!monthKey) monthKey = today.slice(0, 7);
  if (!yearKey) yearKey = today.slice(0, 4);

  const shift = (n) => {
    if (mode === 'month') {
      const next = shiftPeriod('month', monthKey, n);
      monthKey = next > today.slice(0, 7) ? today.slice(0, 7) : next;
    } else if (mode === 'year') {
      const next = shiftPeriod('year', yearKey, n);
      yearKey = next > today.slice(0, 4) ? today.slice(0, 4) : next;
    } else {
      const next = addDays(day, n);
      day = next > today ? today : next;
    }
    nav.replace('report');
  };
  const pickMode = (m) => {
    mode = m;
    // Keep the place: the month or year of the day being looked at, and back.
    if (m === 'month') monthKey = day.slice(0, 7);
    if (m === 'year') yearKey = day.slice(0, 4);
    nav.replace('report');
  };

  async function loadPeriod() {
    const { url } = store.sheetConnection();
    const key = mode === 'year' ? yearKey : monthKey;
    let model = null;
    let useCfg = cfg;
    if (url) {
      try {
        const data = await sync.fetchPeriodReport(mode, key);
        if (data.config) useCfg = normalizeConfig(Object.assign({}, cfg, data.config));
        if (data.period === mode && data.report) {
          model = data.report;
          addKg(model.total, useCfg);
        } else if (data.period === mode && Array.isArray(data.entries)) {
          // The local test server sends the entries and lets the phone add them up.
          model = buildPeriodReport({ entries: data.entries, config: useCfg, period: mode, key, today: data.today || today, source: 'sheet', stock: data.stock || null });
        }
        if (model) {
          (model.stock || []).forEach((r) => (r.color = materialColor(useCfg, r.code)));
          source.textContent = t('reportAll');
          source.className = 'report-source is-sheet';
        } else {
          // A Sheet script from before 0.4.1 answers with the daily report instead.
          model = localPeriod(cfg);
          source.textContent = t('reportOldSheet');
          source.className = 'report-source is-warn';
        }
      } catch (err) {
        console.warn('Report from sheet failed:', err);
        model = localPeriod(cfg);
        source.textContent = t('reportOffline');
        source.className = 'report-source is-warn';
      }
    } else {
      model = localPeriod(cfg);
      source.textContent = t('reportPhone');
      source.className = 'report-source';
    }
    lastModel = model;
    out.replaceChildren(...periodDashboard(model, useCfg).filter(Boolean));
  }

  async function load() {
    if (mode !== 'day') return loadPeriod();
    const { url } = store.sheetConnection();
    let model;
    let useCfg = cfg;
    if (url) {
      try {
        const data = await sync.fetchReport(day);
        if (data.config) useCfg = normalizeConfig(Object.assign({}, cfg, data.config));
        (data.stock || []).forEach((r) => (r.color = materialColor(useCfg, r.code)));
        if (data.stock && day === data.today) store.setStockCache(data.stock, data.today);
        model = buildReportModel({ entries: data.entries, config: useCfg, date: day, phones: data.phones, source: 'sheet', stock: data.stock || null });
        source.textContent = t('reportAll');
        source.className = 'report-source is-sheet';
      } catch (err) {
        console.warn('Report from sheet failed:', err);
        model = localModel(cfg);
        source.textContent = t('reportOffline');
        source.className = 'report-source is-warn';
      }
    } else {
      model = localModel(cfg);
      source.textContent = t('reportPhone');
      source.className = 'report-source';
    }
    lastModel = model;
    out.replaceChildren(...dashboard(model, useCfg).filter(Boolean));
  }

  async function share() {
    if (!lastModel) return;
    const isPeriod = !!lastModel.period;
    const text = isPeriod ? renderPeriodText(lastModel, getLang()) : renderReportText(lastModel, getLang());
    const title = lastModel.appName + ' – ' + (isPeriod ? periodLabel(lastModel.period, lastModel.key, getLang()) : prettyDate(lastModel.date, getLang()));
    try {
      if (navigator.share) {
        await navigator.share({ title, text });
        return;
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return;
    }
    location.href = 'mailto:?subject=' + encodeURIComponent(title) + '&body=' + encodeURIComponent(text);
  }

  const navWords = mode === 'month' ? ['prevMonth', 'nextMonth'] : mode === 'year' ? ['prevYear', 'nextYear'] : ['prevDay', 'nextDay'];
  const navLabel = mode === 'day' ? prettyDate(day, lang) : periodLabel(mode, mode === 'year' ? yearKey : monthKey, lang);
  const atEnd = mode === 'month' ? monthKey >= today.slice(0, 7) : mode === 'year' ? yearKey >= today.slice(0, 4) : day >= today;

  load();
  return {
    flow: t('report'),
    tone: 'purple',
    body: [
      h('button', { class: 'btn btn-primary btn-stock', onclick: () => nav.go('stock') }, icon('stack', 20), t('stockTitle')),
      h('div', { class: 'report-mode' }, segmented(
        [{ value: 'day', label: t('modeDay') }, { value: 'month', label: t('modeMonth') }, { value: 'year', label: t('modeYear') }],
        mode,
        pickMode)),
      h(
        'div',
        { class: 'report-nav glass' },
        h('button', { class: 'icon-btn', 'aria-label': t(navWords[0]), onclick: () => shift(-1) }, icon('back', 20, 2)),
        h('div', { class: 'report-date' }, navLabel),
        h('button', { class: 'icon-btn', 'aria-label': t(navWords[1]), disabled: atEnd, onclick: () => shift(1) }, icon('next', 20, 2))
      ),
      source,
      out,
      h(
        'div',
        { class: 'duo' },
        h('button', { class: 'btn', onclick: () => {
          out.style.opacity = '0.5';
          load().then(() => (out.style.opacity = ''));
        } }, icon('refresh', 18), t('refresh')),
        h('button', { class: 'btn', onclick: share }, icon('share', 18), t('share'))
      ),
    ],
  };
}
