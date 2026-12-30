// Admin: Smart alerts (#/alerts). The app checks the numbers by itself and lists what
// needs a look, most urgent first: what to order, waste going up, fewer batches,
// a shelf not counted for a month, materials with no price. No chat and no outside
// service: the rules are spotAlerts() in report.js, run by the Sheet on every
// phone's entries. Each alert opens the screen where it can be dealt with.
import { h } from '../ui.js';
import { t, getLang } from '../i18n.js';
import { localYmd, shortDate, fmtNum } from '../recipes.js';
import { icon } from '../icons.js';
import * as nav from '../nav.js';
import { toolScreen, fold, qtyUnit, planningData, alertList, urgentCount } from './planning.js';
import { openReport } from './report-view.js';

const ICONS = { out: 'alert', orderNow: 'alert', orderSoon: 'clock', notTracked: 'stack', wasteUp: 'drop', workerWaste: 'user', batchesDown: 'chart', batchesUp: 'chart', countDue: 'list', countNever: 'list', noPrice: 'tag' };

export function alertCountNow() {
  const cur = planningData();
  return cur ? urgentCount(cur.data) : 0;
}

export function alertWords(a) {
  const lang = getLang();
  const p = {
    code: a.code,
    name: a.name,
    n: a.n,
    codes: a.codes,
    qty: qtyUnit(a.qty || 0, a.unit),
    left: qtyUnit(a.left || 0, a.unit),
    days: fmtNum(a.days || 0),
    date: a.date ? (a.date === localYmd() ? t('today').toLowerCase() : shortDate(a.date, lang)) : '',
    now: fmtNum(a.now || 0),
    usual: fmtNum(a.usual || 0),
    others: fmtNum(a.others || 0),
  };
  let sub = 'al_' + a.kind + 'Sub';
  if ((a.kind === 'orderNow' || a.kind === 'orderSoon') && a.days == null) sub = 'al_leftOnly';
  return { title: t('al_' + a.kind, p), sub: t(sub, p) };
}

export function openAlert(a) {
  const go = String(a.go || '');
  if (go === 'report') return openReport();
  const i = go.indexOf('/');
  nav.go(i < 0 ? go : go.slice(0, i) + '/' + encodeURIComponent(go.slice(i + 1)));
}

function alertRow(a) {
  const w = alertWords(a);
  return h('button', { class: 'alert-row glass is-' + a.level, onclick: () => openAlert(a) },
    h('span', { class: 'alert-ic' }, icon(ICONS[a.kind] || 'alert', 20)),
    h('span', { class: 'alert-text' }, h('b', null, w.title), h('span', null, w.sub)),
    h('span', { class: 'chev' }, icon('next', 18)));
}

export function alertsScreen() {
  return toolScreen({
    title: t('toolAlerts'),
    sub: t('alertsHelp'),
    draw: (data) => {
      const list = alertList(data);
      if (!list) return [h('div', { class: 'empty' }, t('loading'))];
      // Red and orange first, under the same count as the badge on Home; blue ones after.
      const urgent = list.filter((a) => a.level !== 'info');
      const info = list.filter((a) => a.level === 'info');
      const head = !urgent.length
        ? h('div', { class: 'answer-box is-good' }, icon('check', 20), h('div', null, h('b', null, t('alertsNoneTitle')), h('span', null, info.length ? t('alertsNoneSubInfo') : t('alertsNoneSub'))))
        : h('div', { class: 'answer-box is-warn' }, icon('alert', 20),
          h('div', null, h('b', null, urgent.length === 1 ? t('alertsTitle1') : t('alertsTitle', { n: urgent.length })), h('span', null, t('alertsTapHint'))));
      return [
        head,
        ...urgent.map(alertRow),
        info.length ? h('h2', { class: 'section-label' }, t('alertsInfoTitle')) : null,
        ...info.map(alertRow),
        fold(t('alertsHowTitle'), [h('ul', { class: 'how-list hint' }, ...t('alertsHow').split('\n').map((line) => h('li', null, line)))], { icon: 'note' }),
      ];
    },
  });
}
