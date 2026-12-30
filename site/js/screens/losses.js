// Admin › Planning › Waste cost: what waste costs in rupees, by material, reason
// and worker, for the last 30 days, 90 days or year.
import { h, dot, segmented } from '../ui.js';
import { t, getLang, nameOf } from '../i18n.js';
import { findMaterial, fmtNum, reasonByKey } from '../recipes.js';
import { columns, bar } from '../charts.js';
import { icon, REASON_ICONS } from '../icons.js';
import { periodLabel } from '../report.js';
import * as store from '../store.js';
import * as nav from '../nav.js';
import { toolScreen, fold, money, qtyUnit } from './planning.js';

let span = '30';
const cssVar = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

export function lossesScreen() {
  return toolScreen({
    title: t('toolLosses'),
    sub: t('lossHelp'),
    draw: (data) => {
      const lang = getLang();
      const cfg = store.getConfig();
      const L = data.losses;
      if (!L) return [h('div', { class: 'empty' }, t('planNoData'))];
      const w = L.windows[span];
      const demo = Object.keys(data.plan.rows).some((k) => data.plan.rows[k].demo.indexOf('unitCost') >= 0);
      const readout = h('div', { class: 'chart-readout-text' });
      const show = (i) => {
        const m = L.months[i];
        readout.replaceChildren(h('b', null, periodLabel('month', m.key, lang)), h('small', { class: 'num' }, money(m.cost) + ' · ' + t('lossEntries', { n: m.count })));
      };
      const chart = columns(L.months.map((m) => m.cost), L.months.map((m) => (lang === 'hi' ? String(Number(m.key.slice(5, 7))) : periodLabel('month', m.key, 'en').slice(0, 1))), {
        color: cssVar('--viz-waste', '#e76624'),
        titles: L.months.map((m) => periodLabel('month', m.key, lang)),
        label: t('lossByMonth'),
        onPick: show,
      });
      chart.pick(11);
      const maxMat = Math.max(1, ...w.materials.map((m) => m.cost));
      return [
        h('div', { class: 'report-mode' }, segmented([
          { value: '30', label: t('loss30') },
          { value: '90', label: t('loss90') },
          { value: '365', label: t('loss365') },
        ], span, (v) => {
          span = v;
          nav.replace('losses');
        })),
        h('div', { class: 'kpis kpis-3' },
          h('div', { class: 'kpi glass' }, h('div', { class: 'kpi-label' }, t('lossCost')), h('div', { class: 'kpi-value num' }, money(w.cost))),
          h('div', { class: 'kpi glass' }, h('div', { class: 'kpi-label' }, t('lossCount')), h('div', { class: 'kpi-value num' }, String(w.count))),
          h('div', { class: 'kpi glass' }, h('div', { class: 'kpi-label' }, t('lossSpoiled')), h('div', { class: 'kpi-value num' }, fmtNum(w.spoiled)))),
        demo ? h('div', { class: 'warn-box' }, t('lossDemoCost'), ' ', h('button', { class: 'link-btn', onclick: () => nav.go('prices') }, t('pricesTitle'))) : null,
        !w.count ? h('div', { class: 'answer-box is-good' }, icon('check', 20), h('div', null, h('b', null, t('lossNone')))) : null,
        w.materials.length ? h('div', { class: 'panel glass' },
          h('div', { class: 'panel-title' }, t('lossByMaterial'), h('small', null, t('lossRateNote'))),
          w.materials.map((m) => {
            const mat = findMaterial(cfg, m.code);
            return h('div', { class: 'rrow' },
              h('div', { class: 'rrow-name' }, dot(m.color), h('span', null, m.code + (mat && nameOf(mat) !== m.code ? ' · ' + nameOf(mat) : ''))),
              h('div', { class: 'rrow-val num' }, money(m.cost), h('small', null, ' · ' + qtyUnit(m.kg, m.unit) + ' · ' + fmtNum(m.rate) + '%')),
              bar(m.cost, maxMat, cssVar('--viz-waste', '#e76624')));
          })) : null,
        w.reasons.length ? h('div', { class: 'panel glass' },
          h('div', { class: 'panel-title' }, t('lossByReason')),
          h('div', { class: 'pills' }, w.reasons.map((r) => {
            const rs = reasonByKey(r.reason);
            return h('span', { class: 'pill' }, icon(REASON_ICONS[r.reason] || 'dots', 15), lang === 'hi' ? rs.hi : rs.en, h('b', { class: 'num' }, money(r.cost)), h('small', { class: 'num' }, '× ' + r.count));
          }))) : null,
        w.workers.length ? h('div', { class: 'panel glass' },
          h('div', { class: 'panel-title' }, t('lossByWorker')),
          h('table', { class: 'mini-table' },
            h('tr', null, h('th', null, t('lossWorker')), h('th', { class: 'r' }, t('lossCount')), h('th', { class: 'r' }, t('lossCost'))),
            w.workers.map((r) => h('tr', null, h('td', null, r.worker), h('td', { class: 'r num' }, String(r.count)), h('td', { class: 'r num' }, money(r.cost))))),
          h('p', { class: 'hint' }, t('lossWorkerNote'))) : null,
        h('div', { class: 'panel glass' },
          h('div', { class: 'panel-title' }, t('lossByMonth')),
          h('div', { class: 'chart-readout' }, readout),
          chart),
        fold(t('planHowTitle'), [h('p', { class: 'hint' }, t('lossHow'))], { icon: 'note' }),
      ];
    },
  });
}
