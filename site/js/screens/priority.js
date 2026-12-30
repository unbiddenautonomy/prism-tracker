// Admin › Planning › Important materials: where most of the money goes (ABC).
// The few materials that make up 80% of a year's spend need the closest watch.
import { h, dot } from '../ui.js';
import { t, nameOf } from '../i18n.js';
import { findMaterial, materialColor, fmtNum } from '../recipes.js';
import { abcRank } from '../report.js';
import { bar } from '../charts.js';
import * as store from '../store.js';
import * as nav from '../nav.js';
import { toolScreen, fold, money, qtyUnit } from './planning.js';

const GROUPS = [
  ['A', 'prioA', 'prioASub'],
  ['B', 'prioB', 'prioBSub'],
  ['C', 'prioC', 'prioCSub'],
];

export function priorityScreen() {
  return toolScreen({
    title: t('toolPriority'),
    sub: t('prioHelp'),
    draw: (data) => {
      const cfg = store.getConfig();
      const rank = abcRank(data.plan);
      if (!rank.total) return [h('div', { class: 'empty' }, t('prioNoData'))];
      const max = Math.max(1, ...rank.rows.map((r) => r.value));
      const demo = rank.rows.some((r) => r.demoCost && r.value);
      return [
        h('div', { class: 'kpis' },
          h('div', { class: 'kpi glass' }, h('div', { class: 'kpi-label' }, t('prioTotal')), h('div', { class: 'kpi-value num' }, money(rank.total))),
          h('div', { class: 'kpi glass' }, h('div', { class: 'kpi-label' }, t('prioTopCount')), h('div', { class: 'kpi-value num' }, String(rank.rows.filter((r) => r.cls === 'A').length)))),
        demo ? h('div', { class: 'warn-box' }, t('prioDemoCost'), ' ', h('button', { class: 'link-btn', onclick: () => nav.go('prices') }, t('pricesTitle'))) : null,
        ...GROUPS.map(([cls, title, sub]) => {
          const rows = rank.rows.filter((r) => r.cls === cls);
          if (!rows.length) return null;
          return h('div', { class: 'panel glass' },
            h('div', { class: 'panel-title' }, h('span', { class: 'prio-badge is-' + cls }, cls), h('span', { class: 'grow' }, t(title)), h('small', { class: 'num' }, rows.reduce((a, r) => a + r.share, 0).toFixed(0) + '%')),
            h('p', { class: 'hint' }, t(sub)),
            rows.map((r) => {
              const m = findMaterial(cfg, r.code);
              const color = materialColor(cfg, r.code);
              return h('div', { class: 'rrow', title: qtyUnit(r.yearlyUse, r.unit) + ' × ' + money(r.unitCost) },
                h('div', { class: 'rrow-name' }, dot(color), h('span', null, r.code + (m && nameOf(m) !== r.code ? ' · ' + nameOf(m) : ''))),
                h('div', { class: 'rrow-val num' }, r.value ? money(r.value) : '–', h('small', null, r.value ? ' · ' + fmtNum(r.share) + '%' : ' · ' + t('prioUnused'))),
                bar(r.value, max, color));
            }));
        }),
        fold(t('planHowTitle'), [h('p', { class: 'hint' }, t('prioHow'))], { icon: 'note' }),
      ];
    },
  });
}
