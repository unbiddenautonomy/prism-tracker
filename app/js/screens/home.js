// Home: a greeting and three big actions. An admin also gets Reports, Stock,
// Recipes and People. Numbers and charts live in Report.
import { h, syncBadge } from '../ui.js';
import { t, getLang, nameOf } from '../i18n.js';
import { prettyDate, localYmd } from '../recipes.js';
import { icon } from '../icons.js';
import * as store from '../store.js';
import * as nav from '../nav.js';
import { startProduction } from './production.js';
import { startWaste } from './waste.js';
import { openReport } from './report-view.js';

function action(o) {
  return h(
    'button',
    { class: 'action glass glow', style: { '--a': o.color }, onclick: o.onclick },
    h('span', { class: 'action-icon' }, icon(o.icon, 26)),
    h('span', null,
      h('div', { class: 'action-title' }, o.title, o.badge ? h('span', { class: 'action-badge num' }, String(o.badge)) : null),
      h('div', { class: 'action-sub' }, o.sub)),
    h('span', { class: 'chev' }, icon('next', 22))
  );
}

export function homeScreen() {
  const me = store.currentUser() || { name: '' };
  const admin = store.isAdmin();
  const n = store.todayEntries().length;
  return {
    flow: store.getConfig().appName,
    tone: 'slate',
    back: false,
    body: [
      h(
        'div',
        { class: 'hello' },
        h('div', { class: 'avatar' }, icon('user', 22)),
        h('div', { class: 'hello-text' },
          h('div', { class: 'eyebrow' }, prettyDate(localYmd(), getLang())),
          h('div', { class: 'hello-name' }, t('hello', { name: nameOf(me) }))),
        admin ? h('span', { class: 'role-badge' }, t('roleAdmin')) : null
      ),
      h(
        'div',
        { class: 'actions' },
        action({ color: '#00F5A0', icon: 'flask', title: t('tileProduction'), sub: t('tileProductionSub'), onclick: startProduction }),
        action({ color: '#FF9F00', icon: 'drop', title: t('tileWaste'), sub: t('tileWasteSub'), onclick: startWaste }),
        action({ color: '#3D8BFF', icon: 'list', title: t('tileLog'), sub: n ? t('todayCount', { n }) : t('tileLogSub'), badge: n, onclick: () => nav.go('log') })
      ),
      syncBadge(),
      admin
        ? h(
            'div',
            { class: 'admin-grid' },
            h('button', { class: 'btn', onclick: openReport }, icon('chart', 18), t('report')),
            h('button', { class: 'btn', onclick: () => nav.go('stock') }, icon('stack', 18), t('stockTitle')),
            h('button', { class: 'btn', onclick: () => nav.go('recipes') }, icon('flask', 18), t('setRecipes')),
            h('button', { class: 'btn', onclick: () => nav.go('people') }, icon('users', 18), t('peopleTitle'))
          )
        : null,
      h('button', { class: 'btn', onclick: () => nav.go('settings') }, icon('sliders', 18), t('settings')),
    ],
  };
}
