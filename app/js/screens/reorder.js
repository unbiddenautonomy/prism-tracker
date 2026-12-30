// Admin › Planning › Reorder: what to order, and when.
//   #/reorder          every raw material, the ones to order now first
//   #/reorder/<code>   one material: the answer in words, the numbers, its own settings
import { h, dot, toast } from '../ui.js';
import { t, nameOf } from '../i18n.js';
import { findMaterial, fmtNum, round3 } from '../recipes.js';
import { icon } from '../icons.js';
import * as store from '../store.js';
import * as nav from '../nav.js';
import * as sync from '../sync.js';
import { toolScreen, reorderStatus, demoTag, fold, planInput, planField, cleanNum, saveError, savePlanning, money, qtyUnit } from './planning.js';

const ORDER = { now: 0, soon: 1, ok: 2, idle: 3, unknown: 4 };

function statusPill(status) {
  const label = { now: t('reorderNow'), soon: t('reorderSoon'), ok: t('reorderOk'), idle: t('reorderIdle'), unknown: t('reorderUnknown') }[status];
  return h('span', { class: 'status-pill is-' + status }, status === 'now' ? icon('alert', 14) : null, label);
}

export function reorderScreen(args) {
  if (args && args[0]) return itemScreen(args[0]);
  return toolScreen({
    title: t('toolReorder'),
    sub: t('reorderHelp'),
    draw: (data) => {
      const cfg = store.getConfig();
      const rows = data.stock.map((r) => ({ r, p: data.plan.rows[r.code], status: reorderStatus(r, data.plan.rows[r.code]) }));
      rows.sort((a, b) => ORDER[a.status] - ORDER[b.status] || (a.p && b.p ? (a.p.daysLeft == null ? 1e9 : a.p.daysLeft) - (b.p.daysLeft == null ? 1e9 : b.p.daysLeft) : 0));
      const now = rows.filter((x) => x.status === 'now');
      const head = now.length
        ? h('div', { class: 'answer-box is-bad' }, icon('alert', 20), h('div', null, h('b', null, t('reorderNowTitle', { n: now.length })), h('span', null, now.map((x) => x.r.code).join(', '))))
        : h('div', { class: 'answer-box is-good' }, icon('check', 20), h('div', null, h('b', null, t('reorderNoneTitle')), h('span', null, t('reorderNoneSub'))));
      return [
        head,
        ...rows.map(({ r, p, status }) => {
          const m = findMaterial(cfg, r.code);
          const line = status === 'unknown' ? t('reorderUnknownSub')
            : status === 'idle' ? t('reorderIdleSub', { n: data.plan.days })
            : t('reorderLine', { at: qtyUnit(p.reorderPoint, r.unit), qty: qtyUnit(Math.round(p.orderQty), r.unit) });
          return h('button', { class: 'plan-row glass', onclick: () => nav.go('reorder/' + encodeURIComponent(r.code)) },
            h('div', { class: 'plan-row-top' },
              h('span', { class: 'plan-row-name' }, dot(r.color), h('b', null, r.code), m && nameOf(m) !== r.code ? h('small', null, nameOf(m)) : null),
              statusPill(status)),
            r.tracked && r.left <= 0 ? h('div', { class: 'plan-row-big is-out' }, t('reorderOut'))
              : p && p.daysLeft != null ? h('div', { class: 'plan-row-big num' }, h('span', null, qtyUnit(r.left, r.unit) + ' ' + t('stockLeft')), h('small', null, t('planDaysShort', { n: fmtNum(p.daysLeft) }))) : null,
            h('div', { class: 'plan-row-sub' }, line),
            h('span', { class: 'chev' }, icon('next', 18)));
        }),
      ];
    },
  });
}

function itemScreen(code) {
  const m = findMaterial(store.getConfig(), code);
  if (!m) {
    nav.replace('reorder');
    return null;
  }
  const view = toolScreen({
    title: m.code + (nameOf(m) !== m.code ? ' · ' + nameOf(m) : ''),
    draw: (data) => {
      const r = data.stock.find((x) => x.code === code);
      const p = data.plan.rows[code];
      if (!r || !p) return [h('div', { class: 'empty' }, t('planNoData'))];
      const status = reorderStatus(r, p);
      const answer = {
        now: [r.left <= 0 ? t('reorderOutSay', { lead: fmtNum(p.leadTime) }) : t('reorderNowSay', { days: fmtNum(p.daysLeft || 0), lead: fmtNum(p.leadTime) }), 'is-bad', 'alert'],
        soon: [t('reorderSoonSay', { days: fmtNum(p.daysLeft), at: qtyUnit(p.reorderPoint, m.unit) }), 'is-warn', 'clock'],
        ok: [t('reorderOkSay', { days: fmtNum(p.daysLeft), at: qtyUnit(p.reorderPoint, m.unit) }), 'is-good', 'check'],
        idle: [t('reorderIdleSub', { n: data.plan.days }), '', 'clock'],
        unknown: [t('reorderUnknownSub'), '', 'stack'],
      }[status];
      const table = [
        [t('planStockNow'), !r.tracked ? '–' : r.left <= 0 ? t('reorderOut') : qtyUnit(r.left, m.unit)],
        [t('planAvg'), p.avgDaily > 0 ? t('planPerDay', { qty: qtyUnit(p.avgDaily, m.unit) }) : '–'],
        [t('planDaysLeftLabel'), p.daysLeft != null ? fmtNum(p.daysLeft) : '–'],
        [t('planReorder'), qtyUnit(p.reorderPoint, m.unit)],
        [t('planSafety'), qtyUnit(p.safetyStock, m.unit)],
        [t('planOrder'), p.orderQty ? qtyUnit(Math.round(p.orderQty), m.unit) : '–'],
      ];
      const out = [
        h('div', { class: 'answer-box ' + answer[1] }, icon(answer[2], 20), h('div', null, h('b', null, answer[0]))),
        h('div', { class: 'card glass' },
          h('table', { class: 'mini-table plan-table' }, table.map((l) => h('tr', null, h('td', null, l[0]), h('td', { class: 'r num' }, l[1])))),
          h('p', { class: 'hint' }, t('planBasis', { n: data.plan.days }))),
      ];
      // The low stock alert at the reorder point: the alert email then comes in time to order.
      const at = Math.ceil(p.reorderPoint);
      if (at > 0 && round3(at) !== round3(m.lowStock || 0)) {
        const useBtn = h('button', { class: 'btn' }, icon('bell', 16), t('planUseAlert', { qty: qtyUnit(at, m.unit) }));
        useBtn.onclick = async () => {
          useBtn.disabled = true;
          try {
            if (store.sheetConnection().url) await sync.setLowStock(m.code, at);
            else {
              const all = Object.assign({}, store.getSettings().lowStockLocal || {});
              all[m.code] = at;
              store.updateSettings({ lowStockLocal: all });
            }
            toast(t('stockAlertSaved', { qty: qtyUnit(at, m.unit) }));
            useBtn.replaceWith(h('p', { class: 'hint' }, t('planAlertIsSet', { qty: qtyUnit(at, m.unit) })));
          } catch (err) {
            useBtn.disabled = false;
            toast(t('stockAlertFail', { err: String((err && err.message) || err) }), 'error', 6000);
          }
        };
        out.push(useBtn);
      } else if (at > 0) {
        out.push(h('p', { class: 'hint' }, t('planAlertIsSet', { qty: qtyUnit(at, m.unit) })));
      }
      out.push(settingsFold(m, p, data), fold(t('planHowTitle'), [h('p', { class: 'hint' }, t('planHow'))], { icon: 'note' }));
      return out;
    },
  });
  view.flow = t('toolReorder');
  return view;
}

// This material's own delivery days and costs. Folded: most days nobody changes them.
function settingsFold(m, p, data) {
  const own = (data.plan.own && data.plan.own[m.code]) || {};
  const g = data.plan.settings;
  const sheet = !!store.sheetConnection().url;
  const lead = planInput(own.leadTime, g.leadTime, t('planLeadTime'));
  const order = planInput(own.orderCost, g.orderCost, t('planOrderCost'));
  const cost = planInput(own.unitCost, g.unitCost, t('planUnitCost', { unit: m.unit }));
  [lead, order, cost].forEach((i) => (i.disabled = !sheet));
  const save = h('button', { class: 'btn btn-primary' }, icon('check', 18), t('planSave'));
  save.onclick = async () => {
    const v = { leadTime: cleanNum(lead.value), orderCost: cleanNum(order.value), unitCost: cleanNum(cost.value) };
    if (Object.keys(v).some((k) => v[k] === null)) return toast(t('planBadNumber'), 'error', 5000);
    save.disabled = true;
    try {
      // Cost per unit is the material's Cost in Prices, so it is saved there.
      if (String(v.unitCost) !== String(own.unitCost == null ? '' : own.unitCost)) await sync.savePrice({ kind: 'material', name: m.code, cost: v.unitCost });
      await savePlanning({ material: m.code, leadTime: v.leadTime, orderCost: v.orderCost });
      toast(t('planSaved'));
      if (save.isConnected) nav.replace('reorder/' + encodeURIComponent(m.code));
    } catch (err) {
      save.disabled = false;
      saveError(err);
    }
  };
  const tag = (k) => (p.demo.indexOf(k) >= 0 ? demoTag() : null);
  return fold(t('planOwnTitle'), [
    h('div', { class: 'plan-fields' },
      planField(t('planLeadTime'), lead, tag('leadTime')),
      planField(t('planOrderCost'), order, tag('orderCost')),
      planField(t('planUnitCost', { unit: m.unit }), cost, tag('unitCost'))),
    h('p', { class: 'hint' }, t('planFieldsHelp')),
    sheet ? save : h('p', { class: 'hint' }, t('planNoSheet')),
  ], { icon: 'sliders', note: p.demo.length ? t('planDemo') : money(p.unitCost) + '/' + m.unit });
}
