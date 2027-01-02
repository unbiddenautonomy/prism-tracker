// Builds the daily + month-to-date report.
// Shared: the app's Report screen and the Google Sheet's daily email use this same code
// (tools/build_apps_script.py copies it into google-sheet/Code.gs).
import { reasonByKey, round3, fmtNum, prettyDate, shortDate, lineText, batchesLabel, batchYield, beforeLoss, lineLoss, findProduct, productColor, materialColor, addDays } from './recipes.js';

export const REPORT_TEXT = {
  en: {
    title: 'Daily report',
    fromSheet: 'All phones (from the Google Sheet)',
    fromPhone: 'This phone only (sheet not connected)',
    batchesToday: 'Batches today',
    wasteToday: 'Waste today',
    batchesMonth: 'Batches this month',
    today: 'Today',
    month: 'This month',
    production: 'Production',
    product: 'Product',
    batches: 'Batches',
    who: 'Who',
    kgReady: 'Ready product',
    rawMaterial: 'Raw material used',
    material: 'Material',
    inBatches: 'In batches',
    wasted: 'Wasted',
    total: 'Total',
    waste: 'Waste',
    time: 'Time',
    what: 'What',
    amount: 'Amount',
    reason: 'Reason',
    note: 'Note',
    nothing: 'Nothing recorded.',
    byReason: 'Waste by reason',
    entriesWord: 'entries',
    workers: 'By worker',
    worker: 'Worker',
    prodEntries: 'Production entries',
    wasteEntries: 'Waste entries',
    phones: 'Phones',
    phone: 'Phone',
    lastSent: 'Last sent',
    sentToday: 'sent today',
    notToday: 'NOT sent today',
    spoiled: 'spoiled batch',
    madeBefore: 'already counted in Batches made',
    warnings: 'Problems in the Recipes sheet',
    openSheet: 'Open the Google Sheet',
    footer: 'Sent automatically by the Prism tracker.',
    stock: 'Raw material stock',
    stockEnd: 'end of {date}',
    stockIn: 'In',
    stockOut: 'Out',
    stockLeft: 'Left',
    stockAlert: 'Alert below',
    stockLow: 'LOW',
    stockNotTracked: 'not counted yet',
    stockNone: 'No stock has been added yet. Add it in the Prism Admin app (Stock).',
    stockOutNote: 'Out = used in batches + wasted + removed.',
    lowStock: 'Low stock',
    lowLine: '{left} left, alert below {alert}',
    lowAction: 'Add stock in the Prism Admin app when new material arrives.',
    // Month and year reports (0.4.1)
    monthTitle: 'Monthly report',
    yearTitle: 'Yearly report',
    batchesPeriod: 'Batches',
    wastePeriod: 'Waste entries',
    perWorkDay: 'Batches per working day',
    workDays: '{n} working days',
    byDay: 'Batches by day',
    byMonth: 'Batches by month',
    stockNow: 'Raw material stock, end of {date}',
  },
  hi: {
    title: 'दैनिक रिपोर्ट',
    fromSheet: 'सभी फ़ोन (गूगल शीट से)',
    fromPhone: 'सिर्फ़ यह फ़ोन (शीट नहीं जुड़ी)',
    batchesToday: 'आज के बैच',
    wasteToday: 'आज की बर्बादी',
    batchesMonth: 'इस महीने के बैच',
    today: 'आज',
    month: 'इस महीने',
    production: 'उत्पादन',
    product: 'प्रोडक्ट',
    batches: 'बैच',
    who: 'किसने',
    kgReady: 'तैयार माल',
    rawMaterial: 'कच्चा माल लगा',
    material: 'माल',
    inBatches: 'बैच में',
    wasted: 'बर्बाद',
    total: 'कुल',
    waste: 'बर्बादी',
    time: 'समय',
    what: 'क्या',
    amount: 'मात्रा',
    reason: 'कारण',
    note: 'नोट',
    nothing: 'कुछ दर्ज नहीं हुआ।',
    byReason: 'कारण के हिसाब से बर्बादी',
    entriesWord: 'एंट्री',
    workers: 'वर्कर के हिसाब से',
    worker: 'वर्कर',
    prodEntries: 'उत्पादन एंट्री',
    wasteEntries: 'बर्बादी एंट्री',
    phones: 'फ़ोन',
    phone: 'फ़ोन',
    lastSent: 'आखिरी बार भेजा',
    sentToday: 'आज भेजा',
    notToday: 'आज नहीं भेजा',
    spoiled: 'खराब बैच',
    madeBefore: 'पहले ही "बैच बनाए" में गिना',
    warnings: 'रेसिपी शीट में गलतियाँ',
    openSheet: 'गूगल शीट खोलें',
    footer: 'Prism ट्रैकर से अपने-आप भेजा गया।',
    stock: 'कच्चे माल का स्टॉक',
    stockEnd: '{date} के अंत में',
    stockIn: 'आया',
    stockOut: 'गया',
    stockLeft: 'बचा',
    stockAlert: 'चेतावनी इससे कम पर',
    stockLow: 'कम',
    stockNotTracked: 'अभी गिना नहीं',
    stockNone: 'अभी कोई स्टॉक नहीं जोड़ा गया। Prism Admin ऐप में (स्टॉक) जोड़ें।',
    stockOutNote: 'गया = बैच में लगा + बर्बाद + घटाया।',
    lowStock: 'स्टॉक कम है',
    lowLine: '{left} बचा, चेतावनी {alert} से कम पर',
    lowAction: 'नया माल आने पर Prism Admin ऐप में स्टॉक जोड़ें।',
    // महीने और साल की रिपोर्ट (0.4.1)
    monthTitle: 'महीने की रिपोर्ट',
    yearTitle: 'साल की रिपोर्ट',
    batchesPeriod: 'बैच',
    wastePeriod: 'बर्बादी एंट्री',
    perWorkDay: 'हर काम के दिन बैच',
    workDays: '{n} काम के दिन',
    byDay: 'दिन के हिसाब से बैच',
    byMonth: 'महीने के हिसाब से बैच',
    stockNow: 'कच्चे माल का स्टॉक, {date} के अंत में',
  },
};

// opts: { entries, config, date: 'YYYY-MM-DD', phones: [{phone,lastSync,worker}], source: 'sheet'|'phone', sheetUrl }
export function buildReportModel(opts) {
  const config = opts.config || {};
  const date = opts.date;
  const monthKey = date.slice(0, 7);
  const live = (opts.entries || []).filter(
    (e) => e && e.status !== 'deleted' && /^\d{4}-\d{2}-\d{2}$/.test(String(e.date))
  );
  const dayList = live.filter((e) => e.date === date);
  const monthList = live.filter((e) => e.date.slice(0, 7) === monthKey && e.date <= date);
  // A phone that was last used months ago (an old handset, a test) should not warn
  // every single day forever, so only phones seen in the last week are warned about.
  const seenFrom = addDays(date, -7);
  const phones = (opts.phones || []).map((p) => {
    const lastSync = String(p.lastSync || '');
    const day = lastSync.slice(0, 10);
    return {
      phone: String(p.phone || ''),
      lastSync,
      worker: String(p.worker || ''),
      sentToday: day === date,
      recent: day >= seenFrom && day <= date,
    };
  });
  // Day-by-day totals from the 1st of the month up to the report date (for the trend lines).
  const days = [];
  for (let d = monthKey + '-01'; d <= date; d = addDays(d, 1)) days.push(d);
  const series = { days, batches: days.map(() => 0), waste: days.map(() => 0) };
  monthList.forEach((e) => {
    const i = days.indexOf(e.date);
    if (i < 0) return;
    if (e.type === 'production') series.batches[i] = round3(series.batches[i] + (Number(e.batches) || 0));
    else if (e.type === 'waste') series.waste[i] += 1;
  });
  return {
    appName: config.appName || 'Prism',
    date,
    source: opts.source || 'phone',
    sheetUrl: opts.sheetUrl || '',
    today: summarizePeriod(dayList, config),
    month: summarizePeriod(monthList, config),
    series,
    phones,
    warnings: config.warnings || [],
    stock: Array.isArray(opts.stock) ? opts.stock : null,
  };
}

// ---- Month and year reports ----
// period: 'month' (key 'YYYY-MM') or 'year' (key 'YYYY'). Counts up to `today` for the
// running month or year. The Sheet builds this itself and sends only the totals, so a
// year of entries never has to travel to the phone.

const MONTHS_LONG = {
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  hi: ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'],
};

export function isPeriodKey(period, key) {
  return (period === 'month' && /^\d{4}-(0[1-9]|1[0-2])$/.test(String(key))) || (period === 'year' && /^\d{4}$/.test(String(key)));
}

// 'YYYY-MM' -> 'December 2026'; 'YYYY' -> '2026'
export function periodLabel(period, key, lang) {
  if (period === 'year') return String(key);
  const p = String(key).split('-').map(Number);
  return MONTHS_LONG[lang === 'hi' ? 'hi' : 'en'][p[1] - 1] + ' ' + p[0];
}

// First and last day of a month or year, as 'YYYY-MM-DD'.
export function periodRange(period, key) {
  if (period === 'year') return { from: key + '-01-01', to: key + '-12-31' };
  const p = key.split('-').map(Number);
  const last = new Date(Date.UTC(p[0], p[1], 0)).getUTCDate();
  return { from: key + '-01', to: key + '-' + (last < 10 ? '0' : '') + last };
}

// Moves a month or year key by n.
export function shiftPeriod(period, key, n) {
  if (period === 'year') return String(Number(key) + n);
  const p = key.split('-').map(Number);
  const m = p[0] * 12 + (p[1] - 1) + n;
  const mm = (m % 12) + 1;
  return Math.floor(m / 12) + '-' + (mm < 10 ? '0' : '') + mm;
}

// opts: { entries, config, period, key, today: 'YYYY-MM-DD', stock, source }
export function buildPeriodReport(opts) {
  const config = opts.config || {};
  const period = opts.period === 'year' ? 'year' : 'month';
  const key = String(opts.key);
  const range = periodRange(period, key);
  const today = opts.today || range.to;
  const to = range.to < today ? range.to : today; // a running month/year counts up to today
  const live = (opts.entries || []).filter(
    (e) => e && e.status !== 'deleted' && /^\d{4}-\d{2}-\d{2}$/.test(String(e.date)) && e.date >= range.from && e.date <= to
  );
  const total = summarizePeriod(live, config);
  // The month and year screens show waste by reason, not one line per entry.
  total.waste = [];
  // One point per day (month) or per month (year), for the trend chart.
  const slots = [];
  if (period === 'month') {
    for (let d = range.from; d <= range.to; d = addDays(d, 1)) slots.push(d);
  } else {
    for (let m = 1; m <= 12; m++) slots.push(key + '-' + (m < 10 ? '0' : '') + m);
  }
  const slotLen = period === 'month' ? 10 : 7;
  const series = { slots, batches: slots.map(() => 0), waste: slots.map(() => 0), upTo: slots.filter((s) => s <= to.slice(0, slotLen)).length };
  const workDays = {};
  live.forEach((e) => {
    const i = slots.indexOf(e.date.slice(0, slotLen));
    if (i < 0) return;
    if (e.type === 'production') {
      series.batches[i] = round3(series.batches[i] + (Number(e.batches) || 0));
      if (Number(e.batches) > 0) workDays[e.date] = true;
    } else if (e.type === 'waste') series.waste[i] += 1;
  });
  const nWork = Object.keys(workDays).length;
  return {
    appName: config.appName || 'Prism',
    period,
    key,
    from: range.from,
    to,
    started: range.from <= today,
    source: opts.source || 'phone',
    total,
    series,
    workDays: nWork,
    perWorkDay: nWork ? Math.round((total.batches / nWork) * 10) / 10 : 0, // one decimal is plenty
    warnings: config.warnings || [],
    stock: Array.isArray(opts.stock) ? opts.stock : null,
  };
}

// Plain text for the Share button.
export function renderPeriodText(model, lang) {
  const L = REPORT_TEXT[lang] || REPORT_TEXT.en;
  const p = model.total;
  const out = [];
  out.push(model.appName + ' – ' + (model.period === 'year' ? L.yearTitle : L.monthTitle) + ' – ' + periodLabel(model.period, model.key, lang));
  out.push(shortDate(model.from, lang) + ' – ' + shortDate(model.to, lang));
  out.push('');
  out.push(L.batchesPeriod + ': ' + fmtNum(p.batches) + ' · ' + L.workDays.replace('{n}', model.workDays) + ' · ' + L.perWorkDay + ': ' + fmtNum(model.perWorkDay));
  out.push(L.wastePeriod + ': ' + p.wasteCount);
  out.push('');
  out.push(L.production + ':');
  if (!p.production.length) out.push('  ' + L.nothing);
  p.production.forEach((r) => out.push(productLine(r, lang, L)));
  if (p.kg && p.kg.made) out.push('  ' + kgText(p.kg, L));
  out.push(L.rawMaterial + ' (' + L.inBatches + ' + ' + L.wasted + ' = ' + L.total + '):');
  p.materials
    .filter((m) => m.total)
    .forEach((m) => out.push('  ' + m.code + ': ' + fmtNum(m.used) + ' + ' + fmtNum(m.wasted) + ' = ' + fmtNum(m.total) + ' ' + m.unit));
  out.push(L.waste + ':');
  if (!p.reasons.length) out.push('  ' + L.nothing);
  p.reasons.forEach((r) => out.push('  ' + reasonText(r.reason, lang) + ': ' + r.count));
  if (p.workers.length) {
    out.push(L.workers + ':');
    p.workers.forEach((w) => out.push('  ' + w.worker + ': ' + batchesLabel(w.batches, lang) + ', ' + L.waste.toLowerCase() + ' ' + w.wasteEntries));
  }
  if (model.stock) {
    const tracked = model.stock.filter((r) => r.tracked);
    if (tracked.length) {
      out.push('');
      out.push(L.stockNow.replace('{date}', shortDate(model.to, lang)) + ':');
      tracked.forEach((r) => out.push('  ' + r.code + ': ' + qtyUnit(r.left, r.unit) + (r.low ? ' ' + L.stockLow : '')));
    }
  }
  return out.join('\n');
}

// ---- Raw material stock ----
// Stock left = added - removed - used in batches - wasted.
// A material is counted from its first "stock" entry onward, so batches made
// before anyone added stock don't push it below zero.

function entryKey(e) {
  return String(e.date) + ' ' + (String(e.time || '') || '00:00');
}

function stockRow(code, unit, color, lowStock) {
  return {
    code,
    unit: unit || '',
    color: color || '',
    lowStock: Number(lowStock) > 0 ? round3(lowStock) : 0,
    tracked: false,
    since: '',
    added: 0,
    removed: 0,
    used: 0,
    wasted: 0,
    usedLoss: 0, // the part of used / wasted that was lost while making
    wastedLoss: 0,
    left: 0,
    low: false,
    day: { added: 0, removed: 0, used: 0, wasted: 0 },
  };
}

// A spoiled batch that was already recorded as made used no extra raw material.
export function wasteUsesRaw(e) {
  return !(e.type === 'waste' && !e.material && e.madeBefore === true);
}

function stockField(e) {
  if (e.type === 'stock') return e.move === 'out' ? 'removed' : 'added';
  if (e.type === 'production') return 'used';
  if (e.type === 'waste') return wasteUsesRaw(e) ? 'wasted' : '';
  return '';
}

// Recomputes left / low after the totals change.
export function finishStockRow(r) {
  r.left = round3(r.added - r.removed - r.used - r.wasted);
  r.low = r.tracked && r.lowStock > 0 && r.left < r.lowStock;
  return r;
}

// entries: every entry ever (any phone). date: stock at the end of this day ('YYYY-MM-DD').
// Returns one row per raw material, in the order of the Materials list.
export function computeStock(entries, config, date) {
  const mats = (config && config.materials) || [];
  const live = (entries || []).filter(
    (e) => e && e.status !== 'deleted' && /^\d{4}-\d{2}-\d{2}$/.test(String(e.date)) && (!date || e.date <= date)
  );
  const start = {};
  live.forEach((e) => {
    if (e.type !== 'stock') return;
    const k = entryKey(e);
    (Array.isArray(e.lines) ? e.lines : []).forEach((l) => {
      if (l && l.material && (!(l.material in start) || k < start[l.material])) start[l.material] = k;
    });
  });
  const rows = {};
  const order = [];
  mats.forEach((m) => {
    rows[m.code] = stockRow(m.code, m.unit, m.color, m.lowStock);
    order.push(m.code);
  });
  live.forEach((e) => {
    const field = stockField(e);
    if (!field) return;
    const k = entryKey(e);
    (Array.isArray(e.lines) ? e.lines : []).forEach((l) => {
      if (!l || !l.material || !(l.material in start) || k < start[l.material]) return;
      let r = rows[l.material];
      if (!r) {
        r = rows[l.material] = stockRow(l.material, l.unit, materialColor(config, l.material), 0);
        order.push(l.material);
      }
      const q = Number(l.qty) || 0;
      r[field] = round3(r[field] + q);
      if (field + 'Loss' in r) r[field + 'Loss'] = round3(r[field + 'Loss'] + lineLoss(l));
      if (e.date === date) r.day[field] = round3(r.day[field] + q);
    });
  });
  return order.map((code) => {
    const r = rows[code];
    r.tracked = code in start;
    r.since = r.tracked ? start[code].slice(0, 10) : '';
    return finishStockRow(r);
  });
}

// The same stock or report row as if nothing had been lost while making.
export function withoutLoss(r) {
  const x = Object.assign({}, r, { used: round3(r.used - (r.usedLoss || 0)), wasted: round3(r.wasted - (r.wastedLoss || 0)) });
  if ('total' in x) x.total = round3(x.used + x.wasted);
  return 'left' in x ? finishStockRow(x) : x;
}

// ---- Finished products, in kg ----
// left = made (as entered) + added by hand - sold - spoiled - removed by hand.
// A stock entry whose "Entered as" starts with "Opening count" says what was on the shelf at
// that moment: counting starts there and anything earlier is left out. Without one, every
// entry counts from the beginning.
// A spoiled batch takes kg off only if it was recorded as made. A sale in another unit than
// kg can't be taken off: it is kept apart in 'other' ({ bag: 10 }) so the admin can be told.
const isOpeningCount = (e) => e.type === 'stock' && e.move !== 'out' && /^opening count/i.test(String(e.entered || ''));

export function computeFinished(entries, config) {
  const rows = {};
  const out = ((config && config.products) || []).map((p) => (rows[p.name] = { name: p.name, product: p, made: 0, sold: 0, spoiled: 0, added: 0, removed: 0, left: 0, other: {} }));
  const live = (entries || []).filter((e) => e && e.status !== 'deleted' && !e.material && rows[e.product]);
  const start = {};
  live.forEach((e) => {
    if (isOpeningCount(e) && !(start[e.product] > entryKey(e))) start[e.product] = entryKey(e);
  });
  live.forEach((e) => {
    const r = rows[e.product];
    if (e.product in start && entryKey(e) < start[e.product]) return;
    const add = (k, kg) => (r[k] = round3(r[k] + (Number(kg) || 0)));
    if (e.type === 'production') add('made', batchYield(r.product, e.batches).made);
    else if (e.type === 'waste' && e.madeBefore === true) add('spoiled', batchYield(r.product, e.batches).made);
    else if (e.type === 'stock') add(e.move === 'out' ? 'removed' : 'added', e.qty);
    else if (e.type === 'sale') {
      const unit = String(e.unit || 'kg').trim();
      if (/^kgs?$/i.test(unit)) add('sold', e.qty);
      else r.other[unit] = round3((r.other[unit] || 0) + (Number(e.qty) || 0));
    }
  });
  out.forEach((r) => {
    delete r.product;
    if (start[r.name]) r.since = start[r.name]; // date and time of the count it starts from
    finishFinishedRow(r);
  });
  return out;
}

export function finishFinishedRow(r) {
  r.left = round3(r.made + r.added - r.sold - r.spoiled - r.removed);
  return r;
}

// A stock row (raw material or finished product) that only says what came in, what went
// out and what is left, for people who shouldn't learn about batches, waste or sales.
export function inOutOnly(r) {
  const x = Object.assign({}, r);
  const sum = (o, keys) => round3(keys.reduce((t, k) => t + (Number(o[k]) || 0), 0));
  const fold = (o) => {
    o.added = sum(o, ['added', 'made']);
    o.removed = sum(o, ['removed', 'used', 'wasted', 'sold', 'spoiled']);
    ['made', 'used', 'wasted', 'sold', 'spoiled'].forEach((k) => k in o && (o[k] = 0));
  };
  fold(x);
  if (x.day) fold((x.day = Object.assign({}, x.day)));
  if (x.other) x.other = {};
  delete x.usedLoss;
  delete x.wastedLoss;
  return x;
}

// ---- Stock planning (days left, safety stock, reorder point, order size) ----
// Standard inventory formulas, worked out from what the factory really used:
//   average daily use d and its spread s over the last `historyDays` days
//   days left       = stock left / d
//   safety stock    = z * s * sqrt(L)            (z from the service level, L = lead time in days)
//   reorder point   = d * L + safety stock       (order when stock falls to this)
//   order size (EOQ)= sqrt(2 * D * S / H)        (D = use a year, S = cost of one order,
//                                                 H = cost to keep one unit a year = cost per unit * holding %)
// Values nobody has typed in yet use these demo defaults, and are marked as such.
export const PLAN_DEFAULTS = { serviceLevel: 95, holdingPct: 25, historyDays: 60, leadTime: 7, orderCost: 500, unitCost: 100 };

// z for a service level in % (inverse normal, Acklam's approximation; good to ~1e-9).
export function zForService(pct) {
  const p = Math.min(0.9999, Math.max(0.5, Number(pct) / 100 || 0.95));
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  if (p > 0.97575) {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

const planRound1 = (x) => Math.round(x * 10) / 10;

function posNum(v) {
  const n = Number(v);
  return v === '' || v == null || isNaN(n) || n < 0 ? null : n;
}

// Global planning settings with the defaults filled in. `typed` lists what was set.
export function planSettings(raw) {
  const out = { typed: [] };
  Object.keys(PLAN_DEFAULTS).forEach((k) => {
    const v = posNum(raw && raw[k]);
    const ok = v != null && v > 0 && !(k === 'serviceLevel' && (v < 50 || v >= 100));
    out[k] = ok ? v : PLAN_DEFAULTS[k];
    if (ok) out.typed.push(k);
  });
  out.historyDays = Math.min(365, Math.max(7, Math.round(out.historyDays)));
  return out;
}

// stock: rows from computeStock. entries: every entry. today: 'YYYY-MM-DD'.
// settings: global ({ serviceLevel, holdingPct, historyDays, leadTime, orderCost, unitCost }).
// perMaterial: { code: { leadTime, orderCost, unitCost } } ('' = use the global value).
// Returns { settings, z, from, to, rows: { code: {...} } }.
export function planStock(stock, entries, today, settings, perMaterial) {
  const g = planSettings(settings);
  const z = zForService(g.serviceLevel);
  const to = addDays(today, -1); // whole days only: today isn't over yet
  let from = addDays(today, -g.historyDays);
  const live = (entries || []).filter((e) => e && e.status !== 'deleted' && /^\d{4}-\d{2}-\d{2}$/.test(String(e.date)) && e.date <= to);
  // A new sheet: count from its first batch or waste, not from days nobody worked.
  let first = '';
  live.forEach((e) => {
    if ((e.type === 'production' || e.type === 'waste') && (!first || e.date < first)) first = e.date;
  });
  if (first && first > from) from = first;
  const days = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  const index = {};
  days.forEach((d, i) => (index[d] = i));
  const use = {};
  live.forEach((e) => {
    const field = stockField(e);
    if (field !== 'used' && field !== 'wasted') return;
    const i = index[e.date];
    if (i == null) return;
    (Array.isArray(e.lines) ? e.lines : []).forEach((l) => {
      if (!l || !l.material) return;
      const arr = use[l.material] || (use[l.material] = days.map(() => 0));
      arr[i] += Number(l.qty) || 0;
    });
  });
  const rows = {};
  (stock || []).forEach((r) => {
    const own = (perMaterial && perMaterial[r.code]) || {};
    const demo = [];
    const pick = (k) => {
      const v = posNum(own[k]);
      if (v != null && v > 0) return v;
      if (g.typed.indexOf(k) < 0) demo.push(k);
      return g[k];
    };
    const leadTime = pick('leadTime');
    const orderCost = pick('orderCost');
    const unitCost = pick('unitCost');
    const arr = use[r.code] || days.map(() => 0);
    const n = arr.length;
    const mean = n ? arr.reduce((a, b) => a + b, 0) / n : 0;
    const sd = n > 1 ? Math.sqrt(arr.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (n - 1)) : 0;
    const yearly = mean * 365;
    const holding = (unitCost * g.holdingPct) / 100;
    const safety = z * sd * Math.sqrt(leadTime);
    rows[r.code] = {
      code: r.code,
      unit: r.unit,
      days: n,
      avgDaily: planRound1(mean),
      sdDaily: planRound1(sd),
      daysLeft: r.tracked && mean > 0 ? Math.max(0, Math.floor((r.left / mean) * 10) / 10) : null,
      leadTime,
      orderCost,
      unitCost,
      safetyStock: planRound1(safety),
      reorderPoint: planRound1(mean * leadTime + safety),
      orderQty: yearly > 0 && holding > 0 ? planRound1(Math.sqrt((2 * yearly * orderCost) / holding)) : 0,
      yearlyUse: planRound1(yearly),
      demo,
    };
  });
  return { settings: g, z: Math.round(z * 100) / 100, from, to, days: days.length, rows };
}

// ---- Next month: production forecast and the raw material it needs ----
// Each product's batches are forecast per weekday: the average of the same weekday over
// the last `weeks` weeks (so a Sunday off stays off). Raw material needed = forecast
// batches x today's recipe, plus the usual waste share. Stock is run down day by day to
// find when each material runs out, and "order by" = that day - delivery days.
// opts: { weeks: 8, horizon: 30 }
export function forecastNeeds(entries, config, stock, plan, today, opts) {
  const o = opts || {};
  const weeks = Math.max(2, Math.min(26, Number(o.weeks) || 8));
  const horizon = Math.max(7, Math.min(90, Number(o.horizon) || 30));
  const to = addDays(today, -1);
  let from = addDays(today, -weeks * 7);
  const live = (entries || []).filter((e) => e && e.status !== 'deleted' && /^\d{4}-\d{2}-\d{2}$/.test(String(e.date)) && e.date <= to);
  let first = '';
  live.forEach((e) => {
    if (e.type === 'production' && (!first || e.date < first)) first = e.date;
  });
  if (first && first > from) from = first;
  const dow = (ymd) => {
    const p = ymd.split('-').map(Number);
    return new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay();
  };
  const seen = [0, 0, 0, 0, 0, 0, 0]; // how many of each weekday the window has
  for (let d = from; d <= to; d = addDays(d, 1)) seen[dow(d)] += 1;
  const lastFrom = addDays(today, -horizon);
  const prods = {};
  const order = [];
  const prodOf = (name) => {
    if (!prods[name]) {
      prods[name] = { name, color: productColor(config, name), byDow: [0, 0, 0, 0, 0, 0, 0], last: 0 };
      order.push(name);
    }
    return prods[name];
  };
  ((config && config.products) || []).forEach((p) => prodOf(p.name));
  const used = {};
  const wasted = {};
  live.forEach((e) => {
    if (e.date < from) return;
    const lines = Array.isArray(e.lines) ? e.lines : [];
    if (e.type === 'production') {
      const b = Number(e.batches) || 0;
      const p = prodOf(e.product || '?');
      p.byDow[dow(e.date)] += b;
      if (e.date >= lastFrom) p.last += b;
      lines.forEach((l) => l && l.material && (used[l.material] = (used[l.material] || 0) + (Number(l.qty) || 0)));
    } else if (e.type === 'waste' && wasteUsesRaw(e)) {
      lines.forEach((l) => l && l.material && (wasted[l.material] = (wasted[l.material] || 0) + (Number(l.qty) || 0)));
    }
  });
  const days = [];
  for (let i = 1; i <= horizon; i++) days.push(addDays(today, i));
  const recipeOf = {};
  ((config && config.products) || []).forEach((p) => (recipeOf[p.name] = p.recipe || {}));
  const needByDay = {};
  const totalByDay = days.map(() => 0);
  const products = order.map((name) => {
    const p = prods[name];
    const perDow = p.byDow.map((v, i) => (seen[i] ? v / seen[i] : 0));
    const perDay = days.map((d) => perDow[dow(d)]);
    perDay.forEach((v, i) => {
      totalByDay[i] += v;
      const recipe = recipeOf[name] || {};
      Object.keys(recipe).forEach((code) => {
        const arr = needByDay[code] || (needByDay[code] = days.map(() => 0));
        arr[i] += beforeLoss(v * (Number(recipe[code]) || 0));
      });
    });
    const next = perDay.reduce((a, b) => a + b, 0);
    return { name, color: p.color, next: Math.round(next * 10) / 10, last: Math.round(p.last * 10) / 10 };
  }).filter((p) => p.next > 0 || p.last > 0).sort((a, b) => b.next - a.next);
  const materials = (stock || []).map((r) => {
    const share = used[r.code] ? (wasted[r.code] || 0) / used[r.code] : 0;
    const daily = (needByDay[r.code] || days.map(() => 0)).map((v) => v * (1 + share));
    const need = daily.reduce((a, b) => a + b, 0);
    const lead = plan && plan.rows && plan.rows[r.code] ? plan.rows[r.code].leadTime : PLAN_DEFAULTS.leadTime;
    let runOut = '';
    if (r.tracked && need > 0) {
      let left = r.left;
      for (let i = 0; i < days.length; i++) {
        left -= daily[i];
        if (left < 0) {
          runOut = days[i];
          break;
        }
      }
      if (r.left <= 0) runOut = today;
    }
    const orderBy = runOut ? addDays(runOut, -Math.ceil(lead)) : '';
    const status = !need ? 'none' : !r.tracked ? 'unknown' : !runOut ? 'ok' : orderBy <= today ? 'now' : orderBy <= addDays(today, 7) ? 'soon' : 'later';
    return {
      code: r.code,
      unit: r.unit,
      color: r.color,
      tracked: r.tracked,
      left: r.left,
      need: Math.round(need * 10) / 10,
      shortfall: r.tracked ? Math.max(0, Math.round((need - r.left) * 10) / 10) : 0,
      wasteShare: Math.round(share * 1000) / 10,
      runOut,
      orderBy: orderBy && orderBy < today ? today : orderBy,
      leadTime: lead,
      status,
    };
  });
  const rank = { now: 0, soon: 1, later: 2, unknown: 3, ok: 4, none: 5 };
  materials.sort((a, b) => rank[a.status] - rank[b.status] || (a.runOut || '9').localeCompare(b.runOut || '9') || b.need - a.need);
  const totalNext = totalByDay.reduce((a, b) => a + b, 0);
  return {
    from,
    to,
    weeks,
    horizon,
    days,
    perDay: totalByDay.map((v) => Math.round(v * 10) / 10),
    totalNext: Math.round(totalNext * 10) / 10,
    totalLast: Math.round(products.reduce((a, p) => a + p.last, 0) * 10) / 10,
    products,
    materials,
  };
}

// ---- Most important materials (ABC) ----
// Ranked by what a year of use costs. The few that make up 80% of the money are "A"
// (watch closely), the next 15% "B", the rest "C".
export function abcRank(plan) {
  const rows = Object.keys((plan && plan.rows) || {}).map((code) => {
    const r = plan.rows[code];
    return { code, unit: r.unit, yearlyUse: r.yearlyUse, unitCost: r.unitCost, value: Math.round(r.yearlyUse * r.unitCost), demoCost: r.demo.indexOf('unitCost') >= 0 };
  });
  rows.sort((a, b) => b.value - a.value);
  const total = rows.reduce((a, r) => a + r.value, 0);
  let cum = 0;
  rows.forEach((r) => {
    const before = total ? cum / total : 1;
    cum += r.value;
    r.share = total ? Math.round((r.value / total) * 1000) / 10 : 0;
    r.cls = !r.value ? 'C' : before < 0.8 ? 'A' : before < 0.95 ? 'B' : 'C';
  });
  return { total, rows };
}

// ---- What waste costs ----
// Cost of a waste entry = its raw material x cost per unit (from the plan). Totals for
// the last 30, 90 and 365 days, and one bar per month for the last 12 months.
export function wasteLosses(entries, config, plan, today) {
  const costOf = (code) => (plan && plan.rows && plan.rows[code] ? plan.rows[code].unitCost : PLAN_DEFAULTS.unitCost);
  const live = (entries || []).filter((e) => e && e.status !== 'deleted' && /^\d{4}-\d{2}-\d{2}$/.test(String(e.date)) && e.date <= today);
  const months = [];
  for (let i = 11; i >= 0; i--) {
    const p = today.slice(0, 7).split('-').map(Number);
    const m = p[0] * 12 + (p[1] - 1) - i;
    const mm = (m % 12) + 1;
    months.push({ key: Math.floor(m / 12) + '-' + (mm < 10 ? '0' : '') + mm, cost: 0, count: 0 });
  }
  const monthAt = {};
  months.forEach((m, i) => (monthAt[m.key] = i));
  const windows = {};
  [30, 90, 365].forEach((n) => {
    windows[n] = { from: addDays(today, -(n - 1)), count: 0, cost: 0, spoiled: 0, mats: {}, reasons: {}, workers: {}, usedKg: {} };
  });
  const add = (obj, key, init) => obj[key] || (obj[key] = init);
  live.forEach((e) => {
    const lines = Array.isArray(e.lines) ? e.lines : [];
    if (e.type === 'production') {
      Object.keys(windows).forEach((n) => {
        const w = windows[n];
        if (e.date < w.from) return;
        lines.forEach((l) => l && l.material && (w.usedKg[l.material] = (w.usedKg[l.material] || 0) + (Number(l.qty) || 0)));
      });
      return;
    }
    if (e.type !== 'waste') return;
    let cost = 0;
    lines.forEach((l) => {
      if (l && l.material) cost += (Number(l.qty) || 0) * costOf(l.material);
    });
    const mi = monthAt[e.date.slice(0, 7)];
    if (mi != null) {
      months[mi].cost += cost;
      months[mi].count += 1;
    }
    Object.keys(windows).forEach((n) => {
      const w = windows[n];
      if (e.date < w.from) return;
      w.count += 1;
      w.cost += cost;
      if (!e.material) w.spoiled += Number(e.batches) || 0;
      const rs = add(w.reasons, e.reason || 'other', { reason: e.reason || 'other', count: 0, cost: 0 });
      rs.count += 1;
      rs.cost += cost;
      const wk = add(w.workers, e.worker || '?', { worker: e.worker || '?', count: 0, cost: 0 });
      wk.count += 1;
      wk.cost += cost;
      lines.forEach((l) => {
        if (!l || !l.material) return;
        const q = Number(l.qty) || 0;
        const m = add(w.mats, l.material, { code: l.material, unit: l.unit || '', color: materialColor(config, l.material), kg: 0, cost: 0 });
        m.kg += q;
        m.cost += q * costOf(l.material);
      });
    });
  });
  const round = (x) => Math.round(x);
  const out = { months: months.map((m) => ({ key: m.key, cost: round(m.cost), count: m.count })), windows: {} };
  Object.keys(windows).forEach((n) => {
    const w = windows[n];
    const list = (obj) => Object.keys(obj).map((k) => obj[k]);
    out.windows[n] = {
      from: w.from,
      count: w.count,
      cost: round(w.cost),
      spoiled: Math.round(w.spoiled * 10) / 10,
      materials: list(w.mats).map((m) => {
        const usedKg = w.usedKg[m.code] || 0;
        return { code: m.code, unit: m.unit, color: m.color, kg: Math.round(m.kg * 10) / 10, cost: round(m.cost), rate: usedKg + m.kg > 0 ? Math.round((m.kg / (usedKg + m.kg)) * 1000) / 10 : 0 };
      }).sort((a, b) => b.cost - a.cost),
      reasons: list(w.reasons).map((r) => ({ reason: r.reason, count: r.count, cost: round(r.cost) })).sort((a, b) => b.cost - a.cost),
      workers: list(w.workers).map((r) => ({ worker: r.worker, count: r.count, cost: round(r.cost) })).sort((a, b) => b.cost - a.cost),
    };
  });
  return out;
}

// ---- Smart alerts (admin) ----
// Where a material stands: 'now' (order now), 'soon' (order within a week of
// delivery time), 'ok', 'idle' (not used lately) or 'unknown' (stock not tracked).
export function reorderStatus(row, p) {
  if (!row || !row.tracked) return 'unknown';
  if (!p || !(p.avgDaily > 0)) return 'idle';
  if (row.left <= p.reorderPoint) return 'now';
  if (p.daysLeft != null && p.daysLeft <= p.leadTime + 7) return 'soon';
  return 'ok';
}

function ymdNum(ymd) {
  const p = String(ymd).split('-').map(Number);
  return Math.round(Date.UTC(p[0], p[1] - 1, p[2]) / 86400000);
}

// The app checks the numbers by itself and lists what needs a look, most urgent first.
// No chat and no outside service: plain rules on the Sheet's own entries.
// Each alert: { kind, level: 'bad'|'warn'|'info', go: screen to open, ...numbers for its sentence }.
// The phone words it in its own language from the kind.
export function spotAlerts(entries, stock, plan, forecast, today) {
  const out = [];
  const rows = (plan && plan.rows) || {};
  const r1 = (x) => Math.round(x * 10) / 10;
  const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);
  const fc = {};
  ((forecast && forecast.materials) || []).forEach((m) => (fc[m.code] = m));
  const live = (entries || []).filter((e) => e && e.status !== 'deleted' && /^\d{4}-\d{2}-\d{2}$/.test(String(e.date)) && e.date <= today);
  let first = '';
  live.forEach((e) => {
    if (!first || e.date < first) first = e.date;
  });
  const age = first ? ymdNum(today) - ymdNum(first) : 0; // days of history on the sheet

  // 1. What to order. Same rules as the Reorder and Next 30 days screens.
  (stock || []).forEach((r) => {
    const p = rows[r.code];
    const f = fc[r.code];
    if (!r.tracked || !((p && p.avgDaily > 0) || (f && f.need > 0))) return;
    const st = reorderStatus(r, p);
    const go = 'reorder/' + r.code;
    const days = p && p.daysLeft != null ? p.daysLeft : null;
    const qty = p ? Math.round(p.orderQty) : 0;
    if (r.left <= 0) {
      out.push({ kind: 'out', level: 'bad', go, code: r.code, unit: r.unit, qty });
    } else if (st === 'now' || (f && f.status === 'now')) {
      out.push({ kind: 'orderNow', level: 'bad', go, code: r.code, unit: r.unit, left: r1(r.left), days, qty });
    } else if (st === 'soon' || (f && f.status === 'soon')) {
      // The earlier of: the day stock falls to the order point, and the forecast's "order by".
      let date = p && p.avgDaily > 0 ? addDays(today, Math.max(0, Math.floor((r.left - p.reorderPoint) / p.avgDaily))) : '';
      if (f && f.orderBy && (f.status === 'soon' || f.status === 'now') && (!date || f.orderBy < date)) date = f.orderBy;
      out.push({ kind: 'orderSoon', level: 'warn', go, code: r.code, unit: r.unit, left: r1(r.left), days, date });
    }
  });

  // 2. Used in recipes, but nobody has put in its stock, so no warning can come.
  const blind = ((forecast && forecast.materials) || []).filter((m) => m.status === 'unknown').map((m) => m.code);
  if (blind.length) out.push({ kind: 'notTracked', level: 'info', go: 'stock', n: blind.length, codes: blind.join(', ') });

  // 3. Waste: the last 30 days against the 5 months before, per material and per worker.
  const recentFrom = addDays(today, -29);
  const beforeFrom = addDays(today, -179);
  const mat = {};
  const who = {};
  const take = (obj, key) => obj[key] || (obj[key] = { used: 0, wasted: 0, usedBefore: 0, wastedBefore: 0, wasteLines: 0 });
  live.forEach((e) => {
    if (e.date < beforeFrom || (e.type !== 'production' && e.type !== 'waste')) return;
    const recent = e.date >= recentFrom;
    let kg = 0;
    (Array.isArray(e.lines) ? e.lines : []).forEach((l) => {
      if (!l || !l.material) return;
      const q = Number(l.qty) || 0;
      kg += q;
      const m = take(mat, l.material);
      if (e.type === 'production') recent ? (m.used += q) : (m.usedBefore += q);
      else if (recent) {
        m.wasted += q;
        m.wasteLines += 1;
      } else m.wastedBefore += q;
    });
    if (!recent || !e.worker) return;
    const w = take(who, e.worker);
    if (e.type === 'production') w.used += kg;
    else {
      w.wasted += kg;
      w.wasteLines += 1;
    }
  });
  if (age >= 60) {
    Object.keys(mat).forEach((code) => {
      const m = mat[code];
      if (m.wasteLines < 2 || m.usedBefore + m.wastedBefore <= 0) return;
      const now = pct(m.wasted, m.used + m.wasted);
      const usual = pct(m.wastedBefore, m.usedBefore + m.wastedBefore);
      if (usual > 0 ? now >= usual * 1.5 && now - usual >= 2 : now >= 3) out.push({ kind: 'wasteUp', level: 'warn', go: 'losses', code, now, usual });
    });
  }
  const makers = Object.keys(who).filter((k) => who[k].used > 0);
  if (makers.length >= 2) {
    let used = 0;
    let wasted = 0;
    makers.forEach((k) => {
      used += who[k].used;
      wasted += who[k].wasted;
    });
    // Each person against everyone else who made batches.
    makers.forEach((k) => {
      const w = who[k];
      const now = pct(w.wasted, w.used + w.wasted);
      const others = pct(wasted - w.wasted, used - w.used + wasted - w.wasted);
      if (w.wasteLines >= 3 && now >= others * 2 && now - others >= 3) out.push({ kind: 'workerWaste', level: 'info', go: 'losses', name: k, now, others });
    });
  }

  // 4. Batches: the last 7 whole days against the 4 weeks before.
  if (age >= 35) {
    let now = 0;
    let before = 0;
    const weekFrom = addDays(today, -7);
    const monthFrom = addDays(today, -35);
    live.forEach((e) => {
      if (e.type !== 'production' || e.date >= today || e.date < monthFrom) return;
      if (e.date >= weekFrom) now += Number(e.batches) || 0;
      else before += Number(e.batches) || 0;
    });
    const usual = before / 4;
    if (usual >= 5 && now <= usual * 0.6) out.push({ kind: 'batchesDown', level: 'warn', go: 'report', now: r1(now), usual: Math.round(usual) });
    else if (usual >= 5 && now >= usual * 1.5) out.push({ kind: 'batchesUp', level: 'info', go: 'forecast', now: r1(now), usual: Math.round(usual) });
  }

  // 5. The shelf hasn't been counted for a month.
  if ((stock || []).some((r) => r.tracked)) {
    let counted = '';
    live.forEach((e) => {
      if (e.type === 'stock' && String(e.entered || '').indexOf('Stock count') === 0 && e.date > counted) counted = e.date;
    });
    if (counted) {
      const days = ymdNum(today) - ymdNum(counted);
      if (days >= 30) out.push({ kind: 'countDue', level: 'info', go: 'count', days, last: counted });
    } else if (age >= 30) out.push({ kind: 'countNever', level: 'info', go: 'count' });
  }

  // 6. Materials in use with no price: rupee amounts are only examples.
  const noPrice = Object.keys(rows).filter((code) => rows[code].avgDaily > 0 && (rows[code].demo || []).indexOf('unitCost') >= 0);
  if (noPrice.length) out.push({ kind: 'noPrice', level: 'info', go: 'prices', n: noPrice.length, codes: noPrice.join(', ') });

  const rank = { bad: 0, warn: 1, info: 2 };
  return out.map((a, i) => ({ a, i })).sort((x, y) => rank[x.a.level] - rank[y.a.level] || x.i - y.i).map((x) => x.a);
}

export function lowStockRows(stock) {
  return (stock || []).filter((r) => r.low);
}

// "12 kg"
function qtyUnit(v, unit) {
  return fmtNum(v) + (unit ? ' ' + unit : '');
}

export function lowLineText(r, L) {
  return L.lowLine.replace('{left}', qtyUnit(r.left, r.unit)).replace('{alert}', qtyUnit(r.lowStock, r.unit));
}

// Adds the kg to a period's products and totals, from each product's batch size. Also
// used on month and year totals from a Sheet script that doesn't know about kg yet.
// A product no longer in the recipes has no known size, so it gets no kg.
export function addKg(p, config) {
  p.kg = { made: 0 };
  p.production.forEach((r) => {
    const product = findProduct(config, r.product);
    r.kg = product ? batchYield(product, r.batches) : null;
    if (r.kg) p.kg.made = round3(p.kg.made + r.kg.made);
  });
  return p;
}

// "Ready product: 51 kg"
function kgText(kg, L) {
  return L.kgReady + ': ' + fmtNum(kg.made) + ' kg';
}

function productLine(r, lang, L) {
  return '  ' + r.product + ': ' + batchesLabel(r.batches, lang) + (r.kg ? ' = ' + fmtNum(r.kg.made) + ' kg' : '');
}

export function summarizePeriod(list, config) {
  const materials = (config && config.materials) || [];
  const prod = {};
  const mats = {};
  const reasons = {};
  const workers = {};
  const waste = [];
  let batches = 0;
  materials.forEach((m) => {
    mats[m.code] = { code: m.code, unit: m.unit || '', color: m.color || '', used: 0, wasted: 0, total: 0, usedLoss: 0, wastedLoss: 0 };
  });
  const addLine = (l, field) => {
    if (!l || !l.material) return;
    const m = mats[l.material] ||
      (mats[l.material] = { code: l.material, unit: l.unit || '', color: materialColor(config, l.material), used: 0, wasted: 0, total: 0, usedLoss: 0, wastedLoss: 0 });
    m[field] = round3(m[field] + (Number(l.qty) || 0));
    m[field + 'Loss'] = round3(m[field + 'Loss'] + lineLoss(l));
    m.total = round3(m.used + m.wasted);
  };
  list = list.filter((e) => e.type === 'production' || e.type === 'waste');
  list.forEach((e) => {
    const w = e.worker || '?';
    const wk = workers[w] || (workers[w] = { worker: w, batches: 0, prodEntries: 0, wasteEntries: 0 });
    const lines = Array.isArray(e.lines) ? e.lines : [];
    if (e.type === 'production') {
      const b = Number(e.batches) || 0;
      batches = round3(batches + b);
      const p = prod[e.product] || (prod[e.product] = { product: e.product, color: productColor(config, e.product), batches: 0, byWorker: {} });
      p.batches = round3(p.batches + b);
      p.byWorker[w] = round3((p.byWorker[w] || 0) + b);
      wk.batches = round3(wk.batches + b);
      wk.prodEntries += 1;
      lines.forEach((l) => addLine(l, 'used'));
    } else if (e.type === 'waste') {
      wk.wasteEntries += 1;
      const r = e.reason || 'other';
      reasons[r] = (reasons[r] || 0) + 1;
      if (wasteUsesRaw(e)) lines.forEach((l) => addLine(l, 'wasted'));
      waste.push({
        date: e.date,
        time: e.time || '',
        worker: w,
        phone: e.phone || '',
        product: e.material ? '' : e.product || '',
        batches: Number(e.batches) || 0,
        material: e.material || '',
        qty: Number(e.qty) || 0,
        unit: e.unit || '',
        entered: e.entered || '',
        reason: r,
        note: e.note || '',
        madeBefore: e.madeBefore === true,
        lines,
      });
    }
  });
  waste.sort((a, b) => (a.date + a.time < b.date + b.time ? -1 : 1));
  return addKg({
    entryCount: list.length,
    batches,
    wasteCount: waste.length,
    production: Object.keys(prod).map((k) => prod[k]).sort((a, b) => b.batches - a.batches),
    materials: Object.keys(mats).map((k) => mats[k]),
    waste,
    reasons: Object.keys(reasons).map((k) => ({ reason: k, count: reasons[k] })).sort((a, b) => b.count - a.count),
    workers: Object.keys(workers).map((k) => workers[k]).sort((a, b) => b.batches - a.batches),
  }, config);
}

export function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const RS = {
  wrap: 'font-family:Arial,Helvetica,sans-serif;color:#111827;font-size:15px;line-height:1.4;max-width:720px;margin:0 auto;',
  h1: 'font-size:22px;margin:0 0 2px;',
  sub: 'color:#4b5563;margin:0 0 14px;font-size:14px;',
  h2: 'font-size:17px;margin:22px 0 8px;padding:8px 12px;background:#1e293b;color:#ffffff;border-radius:6px;',
  h3: 'font-size:15px;margin:14px 0 6px;color:#1f2937;',
  table: 'border-collapse:collapse;width:100%;font-size:14px;',
  th: 'text-align:left;padding:6px 8px;background:#f1f5f9;border:1px solid #e2e8f0;',
  thR: 'text-align:right;padding:6px 8px;background:#f1f5f9;border:1px solid #e2e8f0;',
  td: 'padding:6px 8px;border:1px solid #e2e8f0;vertical-align:top;',
  tdR: 'padding:6px 8px;border:1px solid #e2e8f0;text-align:right;white-space:nowrap;vertical-align:top;',
  tdZero: 'padding:6px 8px;border:1px solid #e2e8f0;text-align:right;white-space:nowrap;color:#9ca3af;',
  muted: 'color:#6b7280;font-size:13px;',
  tile: 'padding:10px 12px;border:1px solid #e2e8f0;border-radius:8px;background:#f8fafc;text-align:center;',
  tileNum: 'font-size:26px;font-weight:bold;display:block;',
  warn: 'padding:10px 12px;background:#fef3c7;border:1px solid #f59e0b;border-radius:6px;margin:8px 0;',
};

function tableHtml(head, rows, rightCols) {
  const right = rightCols || [];
  let s = '<table style="' + RS.table + '"><tr>';
  head.forEach((hd, i) => {
    s += '<th style="' + (right.indexOf(i) >= 0 ? RS.thR : RS.th) + '">' + escapeHtml(hd) + '</th>';
  });
  s += '</tr>';
  rows.forEach((r) => {
    s += '<tr>';
    r.forEach((cell, i) => {
      const isZero = right.indexOf(i) >= 0 && (cell === '0' || cell === '–');
      const st = right.indexOf(i) >= 0 ? (isZero ? RS.tdZero : RS.tdR) : RS.td;
      s += '<td style="' + st + '">' + escapeHtml(cell) + '</td>';
    });
    s += '</tr>';
  });
  return s + '</table>';
}

function reasonText(key, lang) {
  const r = reasonByKey(key);
  return r.icon + ' ' + (lang === 'hi' ? r.hi : r.en);
}

function wasteWhat(w, L) {
  return w.material ? w.material : w.product + ' (' + L.spoiled + ')';
}

function wasteAmount(w, lang) {
  if (w.material) return fmtNum(w.qty) + ' ' + w.unit + (w.entered ? ' (' + w.entered + ')' : '');
  const L = REPORT_TEXT[lang] || REPORT_TEXT.en;
  return batchesLabel(w.batches, lang) + ' = ' + lineText(w.lines) + (w.madeBefore ? ' (' + L.madeBefore + ')' : '');
}

function periodHtml(p, L, lang, isToday) {
  let s = '';
  s += '<h3 style="' + RS.h3 + '">' + escapeHtml(L.production) + '</h3>';
  if (p.production.length) {
    s += tableHtml(
      [L.product, L.batches, L.kgReady, L.who],
      p.production.map((r) => [
        r.product,
        fmtNum(r.batches),
        r.kg ? fmtNum(r.kg.made) + ' kg' : '–',
        Object.keys(r.byWorker).map((w) => w + ': ' + fmtNum(r.byWorker[w])).join(', '),
      ]),
      [1, 2]
    );
    if (p.kg.made) s += '<p style="margin:4px 0 0;"><b>' + escapeHtml(kgText(p.kg, L)) + '</b></p>';
  } else {
    s += '<p style="' + RS.muted + '">' + escapeHtml(L.nothing) + '</p>';
  }

  s += '<h3 style="' + RS.h3 + '">' + escapeHtml(L.rawMaterial) + '</h3>';
  s += tableHtml(
    [L.material, L.inBatches, L.wasted, L.total],
    p.materials.map((m) => {
      const u = m.unit ? ' ' + m.unit : '';
      const f = (v) => (v ? fmtNum(v) + u : '0');
      return [m.code, f(m.used), f(m.wasted), f(m.total)];
    }),
    [1, 2, 3]
  );

  s += '<h3 style="' + RS.h3 + '">' + escapeHtml(L.waste) + '</h3>';
  if (!p.waste.length) {
    s += '<p style="' + RS.muted + '">' + escapeHtml(L.nothing) + '</p>';
  } else if (isToday) {
    s += tableHtml(
      [L.time, L.what, L.amount, L.reason, L.who, L.note],
      p.waste.map((w) => [w.time, wasteWhat(w, L), wasteAmount(w, lang), reasonText(w.reason, lang), w.worker, w.note]),
      []
    );
  } else {
    s += tableHtml(
      [L.reason, L.entriesWord],
      p.reasons.map((r) => [reasonText(r.reason, lang), String(r.count)]),
      [1]
    );
  }

  if (!isToday && p.workers.length) {
    s += '<h3 style="' + RS.h3 + '">' + escapeHtml(L.workers) + '</h3>';
    s += tableHtml(
      [L.worker, L.batches, L.prodEntries, L.wasteEntries],
      p.workers.map((w) => [w.worker, fmtNum(w.batches), String(w.prodEntries), String(w.wasteEntries)]),
      [1, 2, 3]
    );
  }
  return s;
}

// Stock table with a bar per material. The bar is scaled to the biggest amount;
// the thin dark mark on it is the alert level.
export function stockHtml(stock, L) {
  const tracked = stock.filter((r) => r.tracked);
  if (!tracked.length) return '<p style="' + RS.muted + '">' + escapeHtml(L.stockNone) + '</p>';
  const max = Math.max(1, ...tracked.map((r) => Math.max(r.left, r.lowStock)));
  let s = '<table style="' + RS.table + '"><tr>';
  [[L.material, 0], [L.stockIn, 1], [L.stockOut, 1], [L.stockLeft, 1], ['', 0], [L.stockAlert, 1]].forEach((hd) => {
    s += '<th style="' + (hd[1] ? RS.thR : RS.th) + '">' + escapeHtml(hd[0]) + '</th>';
  });
  s += '</tr>';
  stock.forEach((r) => {
    const out = round3(r.day.used + r.day.wasted + r.day.removed);
    const cell = (v, st) => '<td style="' + st + '">' + escapeHtml(v) + '</td>';
    const lowSt = r.low ? 'background:#fef2f2;' : '';
    s += '<tr>';
    s += '<td style="' + RS.td + lowSt + '"><span style="display:inline-block;width:10px;height:10px;border-radius:50%;border:1px solid #94a3b8;background:' +
      escapeHtml(r.color || '#64748b') + ';margin-right:6px;"></span><b>' + escapeHtml(r.code) + '</b>' +
      (r.low ? ' <span style="color:#b91c1c;font-weight:bold;">' + escapeHtml(L.stockLow) + '</span>' : '') + '</td>';
    if (!r.tracked) {
      s += '<td colspan="5" style="' + RS.td + 'color:#9ca3af;">' + escapeHtml(L.stockNotTracked) + '</td></tr>';
      return;
    }
    s += cell(r.day.added ? '+' + qtyUnit(r.day.added, r.unit) : '0', r.day.added ? RS.tdR : RS.tdZero);
    s += cell(out ? '−' + qtyUnit(out, r.unit) : '0', out ? RS.tdR : RS.tdZero);
    s += '<td style="' + RS.tdR + lowSt + (r.low ? 'color:#b91c1c;' : '') + '"><b>' + escapeHtml(qtyUnit(r.left, r.unit)) + '</b></td>';
    const pct = Math.max(0, Math.min(100, (Math.max(0, r.left) / max) * 100));
    const mark = r.lowStock ? Math.min(100, (r.lowStock / max) * 100) : -1;
    s += '<td style="' + RS.td + 'width:34%;"><div style="position:relative;height:12px;background:#eef2f7;border-radius:6px;">' +
      '<div style="width:' + pct.toFixed(1) + '%;height:12px;border-radius:6px;background:' + (r.low ? '#dc2626' : '#16a34a') + ';"></div>' +
      (mark >= 0 ? '<div style="position:absolute;top:-3px;left:' + mark.toFixed(1) + '%;width:2px;height:18px;background:#111827;"></div>' : '') +
      '</div></td>';
    s += cell(r.lowStock ? qtyUnit(r.lowStock, r.unit) : '–', r.lowStock ? RS.tdR : RS.tdZero);
    s += '</tr>';
  });
  s += '</table>';
  return s + '<p style="' + RS.muted + 'margin:4px 0 0;">' + escapeHtml(L.stockOutNote) + '</p>';
}

// The email sent the moment a raw material falls below its alert level.
export function renderLowStockHtml(rows, appName, sheetUrl) {
  const L = REPORT_TEXT.en;
  let s = '<div style="' + RS.wrap + '">';
  s += '<h1 style="' + RS.h1 + 'color:#b91c1c;">' + escapeHtml(appName + ' – ' + L.lowStock) + '</h1>';
  s += tableHtml(
    [L.material, L.stockLeft, L.stockAlert],
    rows.map((r) => [r.code, qtyUnit(r.left, r.unit), qtyUnit(r.lowStock, r.unit)]),
    [1, 2]
  );
  s += '<p>' + escapeHtml(L.lowAction) + '</p>';
  if (sheetUrl) s += '<p><a href="' + escapeHtml(sheetUrl) + '">' + escapeHtml(L.openSheet) + '</a></p>';
  return s + '<p style="' + RS.muted + '">' + escapeHtml(L.footer) + '</p></div>';
}

export function renderLowStockText(rows, appName) {
  const L = REPORT_TEXT.en;
  return [appName + ' – ' + L.lowStock, ''].concat(rows.map((r) => r.code + ': ' + lowLineText(r, L)), ['', L.lowAction]).join('\n');
}

export function renderReportHtml(model, lang) {
  const L = REPORT_TEXT[lang] || REPORT_TEXT.en;
  const day = Number(model.date.slice(8, 10));
  const monthRange = (day === 1 ? '' : '1–') + shortDate(model.date, lang);
  let s = '<div style="' + RS.wrap + '">';
  s += '<h1 style="' + RS.h1 + '">' + escapeHtml(model.appName + ' – ' + L.title) + '</h1>';
  s += '<p style="' + RS.sub + '">' + escapeHtml(prettyDate(model.date, lang)) + ' · ' +
    escapeHtml(model.source === 'sheet' ? L.fromSheet : L.fromPhone) + '</p>';

  (model.warnings || []).forEach((w) => {
    s += '<div style="' + RS.warn + '">⚠️ ' + escapeHtml(L.warnings) + ': ' + escapeHtml(w) + '</div>';
  });
  model.phones
    .filter((p) => !p.sentToday && p.recent)
    .forEach((p) => {
      s += '<div style="' + RS.warn + '">⚠️ ' + escapeHtml(p.phone) + ': ' + escapeHtml(L.notToday) +
        (p.lastSync ? ' (' + escapeHtml(L.lastSent) + ' ' + escapeHtml(p.lastSync) + ')' : '') + '</div>';
    });

  s += '<table style="' + RS.table + 'border-collapse:separate;border-spacing:6px;"><tr>';
  [
    [fmtNum(model.today.batches), L.batchesToday],
    [String(model.today.wasteCount), L.wasteToday],
    [fmtNum(model.month.batches), L.batchesMonth],
  ].forEach((tile) => {
    s += '<td style="' + RS.tile + '"><span style="' + RS.tileNum + '">' + escapeHtml(tile[0]) + '</span>' +
      '<span style="' + RS.muted + '">' + escapeHtml(tile[1]) + '</span></td>';
  });
  s += '</tr></table>';

  lowStockRows(model.stock).forEach((r) => {
    s += '<div style="' + RS.warn + '">⚠️ <b>' + escapeHtml(L.lowStock) + ': ' + escapeHtml(r.code) + '</b> – ' + escapeHtml(lowLineText(r, L)) + '</div>';
  });

  s += '<h2 style="' + RS.h2 + '">' + escapeHtml(L.today + ' · ' + shortDate(model.date, lang)) + '</h2>';
  s += periodHtml(model.today, L, lang, true);
  if (model.stock) {
    s += '<h2 style="' + RS.h2 + '">' + escapeHtml(L.stock + ' · ' + L.stockEnd.replace('{date}', shortDate(model.date, lang))) + '</h2>';
    s += stockHtml(model.stock, L);
  }
  s += '<h2 style="' + RS.h2 + '">' + escapeHtml(L.month + ' · ' + monthRange) + '</h2>';
  s += periodHtml(model.month, L, lang, false);

  if (model.phones.length) {
    s += '<h3 style="' + RS.h3 + '">' + escapeHtml(L.phones) + '</h3>';
    s += tableHtml(
      [L.phone, L.lastSent, L.worker],
      model.phones.map((p) => [(p.sentToday ? '✅ ' : '⚠️ ') + p.phone, p.lastSync, p.worker]),
      []
    );
  }
  if (model.sheetUrl) {
    s += '<p style="margin-top:18px;"><a href="' + escapeHtml(model.sheetUrl) + '">' + escapeHtml(L.openSheet) + '</a></p>';
  }
  if (model.source === 'sheet') s += '<p style="' + RS.muted + '">' + escapeHtml(L.footer) + '</p>';
  return s + '</div>';
}

// Plain-text version (email fallback and the app's Share button).
export function renderReportText(model, lang) {
  const L = REPORT_TEXT[lang] || REPORT_TEXT.en;
  const out = [];
  out.push(model.appName + ' – ' + L.title + ' – ' + prettyDate(model.date, lang));
  out.push('');
  const period = (title, p, isToday) => {
    out.push('== ' + title + ' ==');
    out.push(L.production + ':');
    if (!p.production.length) out.push('  ' + L.nothing);
    p.production.forEach((r) => out.push(productLine(r, lang, L)));
    if (p.kg && p.kg.made) out.push('  ' + kgText(p.kg, L));
    out.push(L.rawMaterial + ' (' + L.inBatches + ' + ' + L.wasted + ' = ' + L.total + '):');
    p.materials
      .filter((m) => m.total)
      .forEach((m) => out.push('  ' + m.code + ': ' + fmtNum(m.used) + ' + ' + fmtNum(m.wasted) + ' = ' + fmtNum(m.total) + ' ' + m.unit));
    out.push(L.waste + ':');
    if (!p.waste.length) out.push('  ' + L.nothing);
    if (isToday) {
      p.waste.forEach((w) => out.push('  ' + w.time + ' ' + wasteWhat(w, L) + ' – ' + wasteAmount(w, lang) + ' – ' +
        reasonText(w.reason, lang) + ' – ' + w.worker + (w.note ? ' – ' + w.note : '')));
    } else {
      p.reasons.forEach((r) => out.push('  ' + reasonText(r.reason, lang) + ': ' + r.count));
    }
    out.push('');
  };
  lowStockRows(model.stock).forEach((r) => out.push('! ' + L.lowStock + ': ' + r.code + ' – ' + lowLineText(r, L)));
  if (lowStockRows(model.stock).length) out.push('');
  period(L.today, model.today, true);
  if (model.stock) {
    out.push('== ' + L.stock + ' (' + L.stockEnd.replace('{date}', shortDate(model.date, lang)) + ') ==');
    const tracked = model.stock.filter((r) => r.tracked);
    if (!tracked.length) out.push('  ' + L.stockNone);
    tracked.forEach((r) => out.push('  ' + r.code + ': ' + qtyUnit(r.left, r.unit) + (r.lowStock ? ' (' + L.stockAlert.toLowerCase() + ' ' + qtyUnit(r.lowStock, r.unit) + ')' : '') + (r.low ? ' ' + L.stockLow : '')));
    out.push('');
  }
  period(L.month, model.month, false);
  model.phones.filter((p) => !p.sentToday && p.recent).forEach((p) => out.push('! ' + p.phone + ': ' + L.notToday));
  return out.join('\n');
}
