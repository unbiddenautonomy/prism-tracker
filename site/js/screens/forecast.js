// Admin › Planning › Next 30 days: the batches likely to be made, and the raw
// material they need compared with what's in stock.
import { h, dot } from '../ui.js';
import { t, getLang, nameOf } from '../i18n.js';
import { findProduct, findMaterial, fmtNum, prettyDate, shortDate, batchesLabel } from '../recipes.js';
import { columns } from '../charts.js';
import { icon } from '../icons.js';
import * as store from '../store.js';
import { toolScreen, fold, qtyUnit } from './planning.js';

const cssVar = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

function statusText(m, lang) {
  if (m.status === 'now') return [m.left <= 0 ? t('fcOut') : t('fcOrderNow', { date: shortDate(m.runOut, lang) }), 'is-now'];
  if (m.status === 'soon' || m.status === 'later') return [t('fcOrderBy', { date: shortDate(m.orderBy, lang), out: shortDate(m.runOut, lang) }), m.status === 'soon' ? 'is-soon' : 'is-ok'];
  if (m.status === 'unknown') return [t('fcUnknown'), 'is-unknown'];
  return [t('fcEnough'), 'is-ok'];
}

export function forecastScreen() {
  return toolScreen({
    title: t('toolForecast'),
    sub: t('fcHelp'),
    draw: (data) => {
      const f = data.forecast;
      const lang = getLang();
      const cfg = store.getConfig();
      if (!f || !f.products.length) return [h('div', { class: 'empty' }, t('fcNoData'))];
      const change = f.totalLast ? Math.round(((f.totalNext - f.totalLast) / f.totalLast) * 100) : 0;
      const trend = !f.totalLast ? '' : Math.abs(change) < 5 ? t('fcSame') : change > 0 ? t('fcMore', { n: change }) : t('fcLess', { n: -change });

      // Tap a day to read it.
      const readout = h('div', { class: 'chart-readout-text' });
      const show = (i) => readout.replaceChildren(h('b', null, prettyDate(f.days[i], lang)), h('small', { class: 'num' }, batchesLabel(f.perDay[i], lang)));
      const labels = f.days.map((d, i) => (i === 0 || Number(d.slice(8, 10)) % 5 === 0 ? String(Number(d.slice(8, 10))) : ''));
      const chart = columns(f.perDay, labels, { color: cssVar('--viz-batches', '#00a888'), titles: f.days.map((d) => prettyDate(d, lang)), label: t('fcChart'), onPick: show });
      chart.pick(f.perDay.findIndex((v) => v > 0) >= 0 ? f.perDay.findIndex((v) => v > 0) : 0);

      const needs = f.materials.filter((m) => m.status !== 'none');
      const toOrder = needs.filter((m) => m.status === 'now' || m.status === 'soon');
      return [
        h('div', { class: 'kpis' },
          h('div', { class: 'kpi glass' }, h('div', { class: 'kpi-label' }, t('fcBatches')), h('div', { class: 'kpi-value num' }, fmtNum(Math.round(f.totalNext))), trend ? h('div', { class: 'hint' }, trend) : null),
          h('div', { class: 'kpi glass' }, h('div', { class: 'kpi-label' }, t('fcToOrder')), h('div', { class: 'kpi-value num' }, String(toOrder.length)), h('div', { class: 'hint' }, toOrder.length ? toOrder.map((m) => m.code).join(', ') : t('fcNothingToOrder')))),
        h('div', { class: 'panel glass' },
          h('div', { class: 'panel-title' }, t('fcChart')),
          h('div', { class: 'chart-readout' }, readout),
          chart),
        h('div', { class: 'panel glass' },
          h('div', { class: 'panel-title' }, t('fcMaterials'), h('small', null, t('fcMaterialsSub'))),
          needs.map((m) => {
            const mat = findMaterial(cfg, m.code);
            const [text, cls] = statusText(m, lang);
            return h('div', { class: 'fc-row' },
              h('div', { class: 'rrow-name' }, dot(m.color), h('span', null, m.code + (mat && nameOf(mat) !== m.code ? ' · ' + nameOf(mat) : ''))),
              h('div', { class: 'fc-row-nums num' }, t('fcNeedHave', { need: qtyUnit(Math.ceil(m.need), m.unit), have: m.tracked ? qtyUnit(Math.max(0, m.left), m.unit) : '–' })),
              h('div', { class: 'fc-row-status ' + cls }, cls === 'is-now' ? icon('alert', 14) : null, text));
          })),
        h('div', { class: 'panel glass' },
          h('div', { class: 'panel-title' }, t('fcProducts'), h('small', null, t('fcProductsSub'))),
          h('table', { class: 'mini-table' },
            h('tr', null, h('th', null, t('fcProduct')), h('th', { class: 'r' }, t('fcNext')), h('th', { class: 'r' }, t('fcLast'))),
            f.products.map((p) => {
              const prod = findProduct(cfg, p.name);
              return h('tr', null, h('td', null, dot(p.color), ' ', prod ? nameOf(prod) : p.name), h('td', { class: 'r num' }, fmtNum(Math.round(p.next))), h('td', { class: 'r num' }, fmtNum(p.last)));
            }))),
        fold(t('planHowTitle'), [h('p', { class: 'hint' }, t('fcHow', { weeks: f.weeks }))], { icon: 'note' }),
      ];
    },
  });
}
