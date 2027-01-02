// Admin home: the search box. Type a word in English, Hindi or Hinglish ("order",
// "कचरा", "kitna bacha", "Y1", "December") and it lists the screens that fit, best
// first. Tap one, or press Enter/Search for the first.
// No chat and no outside service: a word list for each screen, the materials and
// products from the recipes, month names for reports, and room for small typos.
import { h } from '../ui.js';
import { t, getLang, nameOf } from '../i18n.js';
import { localYmd, addDays, prettyDate, fmtNum } from '../recipes.js';
import { periodLabel, reorderStatus } from '../report.js';
import { icon } from '../icons.js';
import * as store from '../store.js';
import * as nav from '../nav.js';
import { openReport, openReportAt } from './report-view.js';
import { startProduction } from './production.js';
import { startWaste } from './waste.js';
import { startSale } from './sale.js';
import { planningData, qtyUnit } from './planning.js';

// Every screen an admin can open, with the words people might use for it.
// en: English and Hinglish; hi: Hindi. Commas separate phrases.
const PLACES = [
  { icon: 'sparkle', color: '#E5484D', title: 'toolAlerts', sub: 'toolAlertsSub', go: 'alerts',
    en: 'alerts, alert, smart alerts, warning, warnings, problem, problems, issue, issues, attention, smart, ai, insights, suggestions, dhyan', hi: 'अलर्ट, चेतावनी, समस्या, दिक्कत, ध्यान, सुझाव' },
  { icon: 'bell', color: '#E5484D', title: 'toolReorder', sub: 'toolReorderSub', go: 'reorder',
    en: 'order, reorder, buy, purchase, supplier, run out, running out, finish, finished, low, low stock, days left, when to order, how much to order, mangana, mangwana, mangao, kharid, kharidna, khatam, kam', hi: 'ऑर्डर, मँगाना, मँगाएँ, मँगवाना, खरीद, खरीदना, खत्म, कम, कितने दिन' },
  { icon: 'stack', color: '#3D8BFF', title: 'stockTitle', sub: 'invStockSub', go: 'stock',
    en: 'stock, left, remaining, balance, how much left, material, materials, raw material, kg, add stock, stock in, stock out, received, delivery came, kitna, bacha, maal', hi: 'स्टॉक, बचा, कितना बचा, माल, कच्चा माल, आया, स्टॉक जोड़ें' },
  { icon: 'box', color: '#22D3EE', title: 'finTitle', sub: 'finSub', go: 'finished',
    en: 'finished products, finished goods, finished stock, ready product, ready stock, product stock, products left, taiyar maal', hi: 'तैयार माल, तैयार प्रोडक्ट, प्रोडक्ट स्टॉक' },
  { icon: 'flask', color: '#00F5A0', title: 'tileProduction', sub: 'tileProductionSub', run: () => startProduction(),
    en: 'add batch, new batch, record batch, log batch, enter batch, batch, batches, made, make, produce, banaya, banana', hi: 'बैच, नया बैच, बैच जोड़ें, बैच लिखें, बनाया, बनाना' },
  { icon: 'drop', color: '#FF9F00', title: 'tileWaste', sub: 'tileWasteSub', run: () => startWaste(),
    en: 'waste, spill, spilled, spoiled, dropped, damage, damaged, leak, record waste, kachra, gira, kharab, barbad', hi: 'बर्बादी, बर्बाद, गिरा, कचरा, खराब, लीक' },
  { icon: 'chart', color: '#A855F7', title: 'secReports', sub: 'secReportsSub', run: () => openReport(),
    en: 'report, reports, summary, total, totals, chart, graph, email, daily, monthly, yearly, dashboard, hisab, hisaab', hi: 'रिपोर्ट, हिसाब, कुल, सारांश, ग्राफ' },
  { icon: 'drop', color: '#FF9F00', title: 'toolLosses', sub: 'toolLossesSub', go: 'losses',
    en: 'waste cost, loss, losses, lost, money lost, rupees lost, wastage, waste report, nuksan, nuksaan', hi: 'नुकसान, बर्बादी का खर्च, घाटा' },
  { icon: 'chart', color: '#3D8BFF', title: 'toolForecast', sub: 'toolForecastSub', go: 'forecast',
    en: 'forecast, next month, next 30 days, future, predict, prediction, upcoming, coming, need, demand, agle, aage', hi: 'अगले 30 दिन, अगला महीना, अनुमान, आने वाले, ज़रूरत' },
  { icon: 'list', color: '#00F5A0', title: 'toolCount', sub: 'toolCountSub', go: 'count',
    en: 'count, counting, count stock, physical, shelf, audit, check stock, correct stock, fix stock, weigh, stock take, ginti, ginna', hi: 'गिनती, गिनें, गिनना, स्टॉक गिनें, स्टॉक गिनती, जाँच, मिलान, तौल' },
  { icon: 'stack', color: '#A855F7', title: 'toolPriority', sub: 'toolPrioritySub', go: 'priority',
    en: 'important, abc, expensive, costly, spend, spending, money, priority, valuable, mehenga, kharcha', hi: 'ज़रूरी, महँगा, खर्च, पैसा' },
  { icon: 'tag', color: '#F5B700', title: 'pricesTitle', sub: 'findPricesSub', go: 'prices',
    en: 'price, prices, cost, rate, rates, selling price, buying price, customer, customers, rupees, daam, dam, keemat, bhav', hi: 'दाम, कीमत, रेट, भाव, रुपये, ग्राहक' },
  { icon: 'users', color: '#3D8BFF', title: 'peopleTitle', sub: 'findPeopleSub', go: 'people',
    en: 'people, worker, workers, staff, employee, employees, team, pin, login, invite, phone, phones, new worker, add worker, remove worker, karmchari', hi: 'लोग, कर्मचारी, स्टाफ, पिन, लॉगिन, फ़ोन, नया कर्मचारी' },
  { icon: 'box', color: '#22D3EE', title: 'tileSale', sub: 'tileSaleSub', run: () => startSale(),
    en: 'new sale, add sale, record sale, sale, sales, sell, sold, bill, bikri, becha', hi: 'नई बिक्री, बिक्री, बेचा, बेचना, बिल' },
  { icon: 'list', color: '#3D8BFF', title: 'tileLog', sub: 'tileLogSub', go: 'log',
    en: 'today entries, entries, entry, today, log, history, edit entry, delete entry, mistake, undo, aaj, galti', hi: 'आज, एंट्री, आज की एंट्री, गलती, मिटाएँ' },
  { icon: 'list', color: '#22D3EE', title: 'tileSalesLog', sub: 'tileLogSub', go: 'saleslog',
    en: 'today sales, sales list, sales entries, sales history', hi: 'आज की बिक्री' },
  { icon: 'flask', color: '#00F5A0', title: 'setRecipes', sub: 'invRecipesSub', go: 'recipes',
    en: 'recipe, recipes, formula, mix, ingredients, product, products, new product, nuskha', hi: 'रेसिपी, नुस्खा, फार्मूला, प्रोडक्ट, नया प्रोडक्ट' },
  { icon: 'flask', color: '#00F5A0', title: 'secProduction', sub: 'secProductionSub', go: 'factory',
    en: 'production, factory, manufacturing, worker screen, utpadan', hi: 'प्रोडक्शन, उत्पादन, फैक्ट्री' },
  { icon: 'stack', color: '#3D8BFF', title: 'secInventory', sub: 'secInventorySub', go: 'inventory',
    en: 'inventory, godown, store room, raw material, finished products', hi: 'इन्वेंटरी, गोदाम, कच्चा माल' },
  { icon: 'box', color: '#22D3EE', title: 'secSales', sub: 'secSalesSub', go: 'sales',
    en: 'sales, sales section, customers', hi: 'सेल्स, बिक्री' },
  { icon: 'bell', color: '#E5484D', title: 'secPlanning', sub: 'secPlanningSub', go: 'planning',
    en: 'planning, plan, tools', hi: 'प्लानिंग, योजना' },
  { icon: 'sliders', color: '#8B95A7', title: 'planSettingsTitle', sub: 'findPlanSetSub', go: 'plansettings',
    en: 'delivery, delivery days, lead time, safety, safety stock, holding, order cost, supplier days, look back', hi: 'डिलीवरी, माल आने के दिन, सेफ़्टी' },
  { icon: 'sliders', color: '#8B95A7', title: 'settings', sub: 'findSettingsSub', go: 'settings',
    en: 'settings, setting, language, hindi, english, dark, light, theme, sheet, google sheet, logout, log out, sign out, update, version', hi: 'सेटिंग, सेटिंग्स, भाषा, हिंदी, अंग्रेज़ी, लॉग आउट' },
];

// Words that say nothing about where to go.
const STOP = new Set(('the a an of to for in on at is are was be i me my we our you your it that what which where how do does did can could ' +
  'should would please show open go see view find get want tell much many page screen app ka ki ke ko hai hain mein se kya kaise ' +
  'dikhao dikha kholo batao chahiye aur ya का की के को है हैं में से क्या कैसे दिखाओ दिखाएँ बताओ खोलो चाहिए और या').split(' '));

// Lower case, no punctuation; Hindi spellings that differ only by a dot or a
// moon-dot (ज़/ज, मँ/मं) count as the same.
export function norm(s) {
  return String(s || '').toLowerCase().normalize('NFC')
    .replace(/\u093C/g, '').replace(/\u0901/g, '\u0902')
    .replace(/[^\p{L}\p{N}\p{M}\s]+/gu, ' ').replace(/\s+/g, ' ').trim();
}

// Typo distance between two words, giving up past `max`.
function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < best) best = cur[j];
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

// How well one typed word fits one known word.
function wordScore(q, w) {
  if (q === w) return 3;
  if (q.length >= 2 && w.indexOf(q) === 0) return 2;
  if (w.length >= 3 && q.length - w.length <= 2 && q.indexOf(w) === 0) return 2.5; // "orders" -> "order"
  const max = q.length >= 8 ? 2 : q.length >= 5 ? 1 : 0;
  if (max && distance(q, w, max) <= max) return 1.5;
  if (q.length >= 3 && w.indexOf(q) > 0) return 1;
  return 0;
}

function prepare(phrases) {
  const list = phrases.map(norm).filter(Boolean);
  const words = new Set();
  list.forEach((p) => p.split(' ').forEach((w) => words.add(w)));
  return { phrases: list, words: [...words] };
}

// The score of a place for the typed words: the best fit for each word, added up,
// plus a bonus when the words make one of its phrases ("waste cost").
function scorePlace(tokens, whole, known, anchor) {
  let score = 0;
  let anchored = !anchor;
  tokens.forEach((q) => {
    let best = 0;
    known.words.forEach((w) => (best = Math.max(best, wordScore(q, w))));
    if (anchor) {
      let a = 0;
      anchor.words.forEach((w) => (a = Math.max(a, w === q ? 5 : q.length >= 2 && w.indexOf(q) === 0 ? 2 : 0)));
      if (a) anchored = true;
      best = Math.max(best, a);
    }
    score += best;
  });
  if (!anchored) return 0;
  if (tokens.length > 1 && known.phrases.some((p) => p === whole || (p.indexOf(whole) >= 0 && whole.length >= 5))) score += 2;
  return score;
}

const PREPARED = new Map();
function placeWords(p) {
  if (!PREPARED.has(p)) PREPARED.set(p, prepare(String(p.en + ',' + p.hi).split(',')));
  return PREPARED.get(p);
}

// ---- report periods: "December", "दिसंबर 2025", "last month", "आज" ----
const MONTHS = [
  'january jan जनवरी', 'february feb फरवरी', 'march mar मार्च', 'april apr अप्रैल', 'may मई', 'june jun जून',
  'july jul जुलाई', 'august aug अगस्त', 'september sep sept सितंबर सितम्बर', 'october oct अक्टूबर अक्तूबर', 'november nov नवंबर नवम्बर', 'december dec दिसंबर दिसम्बर',
].map((s) => norm(s).split(' '));
const has = (tokens, words) => tokens.some((x) => words.indexOf(x) >= 0);
const LAST = ['last', 'previous', 'pichhle', 'pichle', 'pichla', 'pichhla', norm('पिछले'), norm('पिछला')];

function periodHits(tokens) {
  const today = localYmd();
  const lang = getLang();
  const hits = [];
  const report = (mode, key, label) => hits.push({ icon: 'chart', color: '#A855F7', title: t('findReport', { what: label }), sub: t('findReportSub'), run: () => openReportAt(mode, key), score: 6 });
  let month = -1;
  tokens.forEach((x) => MONTHS.forEach((names, i) => {
    if (month < 0 && (names.indexOf(x) >= 0 || (x.length >= 4 && names[0].indexOf(x) === 0))) month = i;
  }));
  const yearTok = tokens.find((x) => /^20\d\d$/.test(x));
  const year = yearTok ? Number(yearTok) : 0;
  const thisYear = Number(today.slice(0, 4));
  const thisMonth = Number(today.slice(5, 7)) - 1;
  const last = has(tokens, LAST);
  if (month >= 0) {
    const y = year || (month <= thisMonth ? thisYear : thisYear - 1);
    const key = y + '-' + String(month + 1).padStart(2, '0');
    if (key <= today.slice(0, 7)) report('month', key, periodLabel('month', key, lang));
  } else if (has(tokens, ['month', 'monthly', 'mahina', 'mahine', norm('महीना'), norm('महीने')])) {
    const m = last ? (thisMonth === 0 ? (thisYear - 1) + '-12' : thisYear + '-' + String(thisMonth).padStart(2, '0')) : today.slice(0, 7);
    report('month', m, periodLabel('month', m, lang));
  } else if (year && year <= thisYear) {
    report('year', String(year), periodLabel('year', String(year), lang));
  } else if (has(tokens, ['year', 'yearly', 'annual', 'saal', norm('साल'), norm('वर्ष')])) {
    const y = String(last ? thisYear - 1 : thisYear);
    report('year', y, periodLabel('year', y, lang));
  } else if (has(tokens, ['yesterday', 'kal', norm('कल')])) {
    const d = addDays(today, -1);
    report('day', d, prettyDate(d, lang));
  } else if (has(tokens, ['today', 'aaj', norm('आज')]) && has(tokens, ['report', 'reports', 'hisab', 'hisaab', norm('रिपोर्ट'), norm('हिसाब')])) {
    report('day', today, prettyDate(today, lang));
  }
  return hits;
}

// ---- materials and products from the recipes ----
// A material or product only shows when its code or name is typed; these words then
// say which of its screens fits best ("Y1 stock" -> its stock page).
const MAT_ORDER = prepare('order, reorder, buy, left, days, how much, kitna, bacha, mangana, ऑर्डर, मँगाना, बचा, कितना'.split(','));
const MAT_STOCK = prepare('stock, in, out, history, add, received, came, स्टॉक, आया, जोड़ें'.split(','));
const PROD_RECIPE = prepare('recipe, formula, mix, nuskha, रेसिपी, नुस्खा'.split(','));
const PROD_PRICE = prepare('price, rate, cost, daam, bhav, दाम, कीमत, भाव'.split(','));

function materialHits(tokens, whole) {
  const cfg = store.getConfig();
  const cur = planningData();
  const data = cur && cur.data;
  const out = [];
  (cfg.materials || []).forEach((m, i) => {
    const anchor = prepare([m.code, m.name, m.name_hi]);
    const r = data && (data.stock || []).find((x) => x.code === m.code);
    const p = data && data.plan && data.plan.rows[m.code];
    let sub = t('findMatSub');
    if (r && r.tracked) {
      sub = r.left <= 0 ? t('reorderOut') : p && p.daysLeft != null ? t('findMatLeft', { left: qtyUnit(r.left, r.unit), days: fmtNum(p.daysLeft) }) : qtyUnit(r.left, r.unit) + ' ' + t('stockLeft');
      if (reorderStatus(r, p) === 'now') sub += ' · ' + t('findOrderNow');
    }
    const title = m.code + (nameOf(m) && nameOf(m) !== m.code ? ' · ' + nameOf(m) : '');
    const code = encodeURIComponent(m.code);
    const a = scorePlace(tokens, whole, MAT_ORDER, anchor);
    if (a) out.push({ icon: 'bell', color: '#FF6B3D', title, sub, run: () => nav.go('reorder/' + code), score: a + 0.2, order: i });
    const s = scorePlace(tokens, whole, MAT_STOCK, anchor);
    if (s) out.push({ icon: 'stack', color: '#3D8BFF', title: t('findStockOf', { code: m.code }), sub: t('findStockOfSub'), run: () => nav.go('stock/' + code), score: s, order: i });
  });
  (cfg.products || []).forEach((p, i) => {
    const anchor = prepare([p.name, p.name_hi]);
    const rs = scorePlace(tokens, whole, PROD_RECIPE, anchor);
    if (rs) out.push({ icon: 'flask', color: '#00F5A0', title: t('findRecipeOf', { name: nameOf(p) }), sub: t('invRecipesSub'), run: () => nav.go('recipes'), score: rs, order: 100 + i });
    const ps = scorePlace(tokens, whole, PROD_PRICE, anchor);
    if (ps) out.push({ icon: 'tag', color: '#F5B700', title: t('findPriceOf', { name: nameOf(p) }), sub: t('findPricesSub'), run: () => nav.go('prices/product/' + encodeURIComponent(p.name)), score: ps - 0.1, order: 100 + i });
  });
  return out;
}

// Best places first. Exported for the tests in the browser console.
export function search(text) {
  const whole = norm(text);
  if (!whole) return [];
  const all = whole.split(' ');
  const tokens = all.filter((x) => !STOP.has(x));
  if (!tokens.length) return [];
  const hits = periodHits(all).concat(materialHits(tokens, whole));
  PLACES.forEach((p, i) => {
    const score = scorePlace(tokens, whole, placeWords(p), null);
    if (score) hits.push({ icon: p.icon, color: p.color, title: t(p.title), sub: t(p.sub), run: p.run || (() => nav.go(p.go)), score, order: 200 + i });
  });
  hits.sort((a, b) => b.score - a.score || (a.order || 0) - (b.order || 0));
  const top = hits.length ? hits[0].score : 0;
  return hits.filter((x) => x.score >= Math.max(1.5, top * 0.4)).slice(0, 6);
}

let busy = false; // someone is typing: Home should not redraw under them

export function findBusy() {
  return busy;
}

const EXAMPLES = ['findEx1', 'findEx2', 'findEx3', 'findEx4', 'findEx5'];

// The box for the admin's Home. `rest` is the rest of Home, hidden while results show.
export function findBox(rest) {
  busy = false;
  const input = h('input', {
    class: 'find-input', type: 'text', enterkeyhint: 'search', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false',
    placeholder: t('findPlaceholder'), 'aria-label': t('findLabel'),
  });
  const clear = h('button', { class: 'find-clear', type: 'button', 'aria-label': t('findClear'), hidden: true }, icon('xcircle', 20));
  const list = h('div', { class: 'find-results' });
  let hits = [];

  const pick = (hit) => {
    busy = false;
    input.blur();
    hit.run();
  };
  const row = (hit, i) => h('button', { class: 'find-hit glass' + (i === 0 ? ' is-first' : ''), onclick: () => pick(hit) },
    h('span', { class: 'find-ic', style: { '--a': hit.color || '#8B95A7' } }, icon(hit.icon, 20)),
    h('span', { class: 'find-text' }, h('b', null, hit.title), h('span', null, hit.sub)),
    h('span', { class: 'chev' }, icon('next', 18)));
  const update = () => {
    const q = input.value.trim();
    busy = !!q;
    clear.hidden = !q;
    if (rest) rest.hidden = !!q;
    if (!q) {
      list.replaceChildren();
      return;
    }
    hits = search(q);
    list.replaceChildren(...(hits.length ? hits.map(row) : [
      h('div', { class: 'find-none' },
        h('p', null, t('findNone', { q })),
        h('p', { class: 'hint' }, t('findTry')),
        h('div', { class: 'find-chips' }, ...EXAMPLES.map((k) => h('button', { class: 'chip', type: 'button', onclick: () => {
          input.value = t(k);
          update();
        } }, t(k))))),
    ]));
  };
  input.addEventListener('input', update);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && hits[0]) {
      e.preventDefault();
      pick(hits[0]);
    } else if (e.key === 'Escape') {
      input.value = '';
      update();
    }
  });
  clear.addEventListener('click', () => {
    input.value = '';
    update();
    input.focus();
  });
  return h('div', { class: 'find' }, h('label', { class: 'find-box glass' }, icon('search', 20), input, clear), list);
}
