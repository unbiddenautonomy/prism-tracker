// Admin: who may log in.
//   #/people         everyone, with their phones and what each still needs
//   #/people/new     add a person
//   #/people/<id>    change a person, make an invite code, revoke a phone
// Nobody can sign themselves up: a person only gets in with an invite code made
// here, and chooses their own PIN with it. The admin never sees anyone's PIN.
import { h, segmented, toast, confirmDialog } from '../ui.js';
import { t, nameOf, getLang } from '../i18n.js';
import { shortDate, localYmd, localHm } from '../recipes.js';
import { icon } from '../icons.js';
import * as store from '../store.js';
import * as nav from '../nav.js';
import * as sync from '../sync.js';

let data = null; // last answer from listPeople
let lastInvite = null; // { id, code, expires } – shown once, right after it is made
let draft = null; // the person being edited

function problem(err) {
  const code = String((err && err.message) || err || '');
  const known = ['name-taken', 'no-name', 'last-admin', 'not-active', 'own-phone', 'unknown-user', 'unknown-phone'];
  if (known.indexOf(code) >= 0) return t('peopleErr_' + code);
  // Say what really went wrong: "no internet" only when the phone is really offline.
  if (code === 'timeout') return t('errSlow');
  if (code === 'login-needed') return t('errLoggedOut');
  if (code === 'admin-only') return t('stErrAdmin');
  if (code === 'bad-key') return t('stErrKey');
  if (code.indexOf('sheet-columns') === 0) return t('stErrColumns');
  if (navigator.onLine === false) return t('loginErrReach');
  if (/fetch|network|load failed/i.test(code)) return t('stErrReach');
  return t('errSheet', { code });
}

function load() {
  return sync.listPeople().then((d) => {
    data = d;
    return d;
  });
}

function when(text) {
  if (!text) return t('never');
  // The sheet writes "YYYY-MM-DD HH:mm" in India time; ISO times come from invites.
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(text)) {
    const ymd = text.slice(0, 10);
    return (ymd === localYmd() ? t('today') : shortDate(ymd, getLang())) + ' ' + text.slice(11);
  }
  const d = new Date(text);
  if (isNaN(d.getTime())) return text;
  const ymd = localYmd(d);
  return (ymd === localYmd() ? t('today') : shortDate(ymd, getLang())) + ' ' + localHm(d);
}

function phonesOf(id) {
  return ((data && data.phones) || []).filter((p) => p.userId === id);
}

function status(p) {
  if (!p.active) return { cls: 'is-off', text: t('peopleOff') };
  if (p.locked) return { cls: 'is-warn', text: t('peopleLocked') };
  const on = phonesOf(p.id).filter((x) => x.loggedIn).length;
  if (p.invitePending) return { cls: 'is-warn', text: t('peopleInvitePending') };
  // Logged in by the silent update from before 0.4.0: fine until they need to log in again.
  if (!p.hasPin && on) return { cls: 'is-ok', text: t('peoplePhonesNoPin', { n: on }) };
  if (!p.hasPin) return { cls: 'is-warn', text: t('peopleNoPin') };
  return { cls: on ? 'is-ok' : '', text: on ? t('peoplePhones', { n: on }) : t('peopleNoPhone') };
}

const ROLE_WORDS = { worker: 'roleWorker', sales: 'roleSales', inventory: 'secInventory', admin: 'roleAdmin' };
const roleNames = (role) => role.split('+').map((r) => t(ROLE_WORDS[r] || 'roleWorker')).join(' + ');

// Production, Sales and Inventory can be on together. Admin stands alone: it opens everything.
function rolePicker(current, onPick) {
  let on = current.split('+');
  const wrap = h('div', { class: 'seg seg-many', role: 'group', 'aria-label': t('peopleRole') });
  const buttons = Object.keys(ROLE_WORDS).map((r) => h('button', { class: 'seg-btn', onclick: () => tap(r) }));
  function tap(r) {
    if (r === 'admin') on = ['admin'];
    else if (on.indexOf(r) < 0) on = on.filter((x) => x !== 'admin').concat([r]);
    else if (on.length > 1) on = on.filter((x) => x !== r); // at least one stays on
    draw();
    onPick(Object.keys(ROLE_WORDS).filter((x) => on.indexOf(x) >= 0).join('+'));
  }
  function draw() {
    Object.keys(ROLE_WORDS).forEach((r, i) => {
      const yes = on.indexOf(r) >= 0;
      buttons[i].classList.toggle('is-selected', yes);
      buttons[i].setAttribute('aria-pressed', String(yes));
      buttons[i].replaceChildren(...(yes ? [icon('check', 16, 2.25)] : []), t(ROLE_WORDS[r]));
    });
  }
  draw();
  wrap.append(...buttons);
  return wrap;
}

export function peopleScreen(args) {
  const which = args && args[0];
  if (which) return personScreen(which);
  const list = h('div', { class: 'stack' }, h('div', { class: 'empty' }, t('loading')));
  const draw = () => {
    const people = data.people || [];
    const old = data.oldPhones || [];
    const items = [
      ...people.map((p) => {
        const st = status(p);
        return h('button', { class: 'person glass glow' + (p.active ? '' : ' is-dim'), onclick: () => nav.go('people/' + encodeURIComponent(p.id)) },
          h('span', { class: 'avatar' }, icon('user', 22)),
          h('span', { class: 'person-text' },
            h('span', null, nameOf(p), h('span', { class: 'role-badge' }, roleNames(p.role))),
            h('small', { class: 'person-status ' + st.cls }, st.text)),
          h('span', { class: 'chev' }, icon('next', 20)));
      }),
      old.length
        ? h('div', { class: 'warn-box' },
            h('b', null, t('peopleOldPhones')),
            h('ul', null, old.map((o) => h('li', null, o.phone + ' · ' + (o.worker || '–') + ' · ' + (o.appVersion || '?') + ' · ' + when(o.lastSync)))),
            h('p', null, data.oldPhonesUntil ? t('peopleOldUntil', { date: shortDate(data.oldPhonesUntil, getLang()) }) : t('peopleOldBlocked')))
        : null,
    ];
    list.replaceChildren(...items.filter(Boolean));
  };
  if (data) draw();
  load()
    .then(draw)
    .catch((err) => list.replaceChildren(h('div', { class: 'warn-box' }, problem(err))));
  return {
    flow: t('peopleTitle'),
    tone: 'purple',
    heading: t('peopleTitle'),
    sub: t('peopleHelp'),
    body: [
      list,
      h('button', { class: 'btn btn-primary', onclick: () => {
        draft = { id: '', name: '', name_hi: '', role: 'worker', active: true };
        nav.go('people/new');
      } }, icon('plus', 18), t('peopleAdd')),
    ],
  };
}

function inviteLink(code) {
  const conn = store.sheetConnection();
  const base = new URL('./', location.href).href;
  // No key in the link: the 6-digit code is enough, and the sheet sends the key back.
  // The website knows its own sheet link; only a phone on another sheet has to add it.
  return base + '?' + ('sheetUrl' in store.getSettings() ? 's=' + encodeURIComponent(conn.url) + '&' : '') + 'i=' + code;
}

async function shareInvite(p, inv) {
  const link = inviteLink(inv.code);
  const text = t('inviteShareText', { name: nameOf(p), code: inv.code.slice(0, 3) + ' ' + inv.code.slice(3), link });
  try {
    if (navigator.share) {
      await navigator.share({ title: t('inviteFlow'), text });
      return;
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return;
  }
  try {
    await navigator.clipboard.writeText(text);
    toast(t('inviteCopied'));
  } catch (e) {
    location.href = 'https://wa.me/?text=' + encodeURIComponent(text);
  }
}

function personScreen(id) {
  const isNew = id === 'new';
  const p = isNew ? null : data && (data.people || []).filter((x) => x.id === id)[0];
  if (!isNew && !p) {
    // Opened straight from an address: fetch, then come back.
    if (!data)
      load()
        .then(() => nav.replace('people/' + encodeURIComponent(id)))
        .catch(() => nav.replace('people'));
    else nav.replace('people');
    return isNew || data ? null : { flow: t('peopleTitle'), tone: 'purple', heading: t('loading'), body: [] };
  }
  if (!draft || (p && draft.id !== p.id) || (isNew && draft.id)) {
    draft = p ? { id: p.id, name: p.name, name_hi: p.name_hi, role: p.role, active: p.active } : { id: '', name: '', name_hi: '', role: 'worker', active: true };
  }
  const nameInput = h('input', { class: 'input', type: 'text', maxlength: 40, value: draft.name, autocomplete: 'off' });
  nameInput.addEventListener('input', () => (draft.name = nameInput.value));
  const hiInput = h('input', { class: 'input', type: 'text', maxlength: 40, value: draft.name_hi, autocomplete: 'off' });
  hiInput.addEventListener('input', () => (draft.name_hi = hiInput.value));
  const msg = h('div', { class: 'test-result', role: 'status' });

  async function save() {
    if (!draft.name.trim()) {
      msg.textContent = t('peopleErr_no-name');
      msg.className = 'test-result is-bad';
      return;
    }
    if (!/^(worker|sales|admin)$/.test(draft.role) && !store.sheetHasInventory()) {
      msg.textContent = t('peopleBothOldSheet');
      msg.className = 'test-result is-bad';
      return;
    }
    // Only becoming (or no longer being) an admin needs a new PIN. A Sheet script before 0.7.0 asks for one every time.
    if (p && p.role !== draft.role && (!store.sheetHasInventory() || p.role === 'admin' || draft.role === 'admin')) {
      const ok = await confirmDialog({ title: t('peopleRoleTitle'), message: t('peopleRoleConfirm'), yes: t('save'), no: t('cancel') });
      if (!ok) return;
    }
    msg.textContent = t('saving');
    msg.className = 'test-result';
    try {
      const res = await sync.savePerson({ id: draft.id || undefined, name: draft.name.trim(), name_hi: draft.name_hi.trim(), role: draft.role, active: draft.active });
      data = res;
      toast(t('saved'));
      draft = null;
      if (isNew) nav.replace('people/' + encodeURIComponent(res.saved));
      else nav.back();
    } catch (err) {
      msg.textContent = problem(err);
      msg.className = 'test-result is-bad';
    }
  }

  const body = [
    h('label', { class: 'field' }, h('span', { class: 'label' }, t('peopleName')), nameInput),
    h('label', { class: 'field' }, h('span', { class: 'label' }, t('peopleNameHi')), hiInput),
    h('div', { class: 'field' }, h('div', { class: 'label' }, t('peopleRole')),
      rolePicker(draft.role, (v) => (draft.role = v)),
      h('p', { class: 'hint' }, t('peopleRoleHelp'))),
    isNew ? null : h('div', { class: 'field' }, h('div', { class: 'label' }, t('peopleActive')),
      segmented([{ value: true, label: t('peopleOn') }, { value: false, label: t('peopleOffShort') }], draft.active, (v) => (draft.active = v))),
    msg,
    h('button', { class: 'btn btn-primary', onclick: save }, icon('check', 18), isNew ? t('peopleAdd') : t('save')),
  ];

  if (!isNew) {
    const inv = lastInvite && lastInvite.id === p.id ? lastInvite : null;
    const makeInvite = async (resetPin) => {
      try {
        const res = await sync.makeInvite(p.id, resetPin);
        data = res;
        lastInvite = { id: p.id, code: res.code, expires: res.expires };
        nav.replace('people/' + encodeURIComponent(p.id));
      } catch (err) {
        toast(problem(err), 'error');
      }
    };
    body.push(
      h('section', { class: 'card glass' },
        h('h2', { class: 'card-title' }, icon('key', 18), t('inviteTitleAdmin')),
        inv
          ? [
              h('div', { class: 'invite-code num' }, inv.code.slice(0, 3) + ' ' + inv.code.slice(3)),
              h('p', { class: 'hint' }, t('inviteValid', { time: when(inv.expires) })),
              h('button', { class: 'btn btn-primary', onclick: () => shareInvite(p, inv) }, icon('share', 18), t('inviteShare')),
            ]
          : [
              h('p', { class: 'hint' }, p.invitePending ? t('invitePendingHint', { time: when(p.inviteExpires) }) : p.hasPin ? t('invitePhoneHint') : t('inviteFirstHint')),
              p.active ? h('button', { class: 'btn', onclick: () => makeInvite(false) }, icon('key', 18), p.hasPin ? t('invitePhone') : p.invitePending ? t('inviteNew') : t('inviteMake')) : null,
              p.active && p.hasPin ? h('button', { class: 'btn', onclick: () => makeInvite(true) }, icon('key', 18), t('inviteResetPin')) : null,
            ])
    );
    const phones = phonesOf(p.id);
    body.push(
      h('section', { class: 'card glass' },
        h('h2', { class: 'card-title' }, icon('phone', 18), t('peoplePhonesTitle')),
        phones.length
          ? phones.map((ph) => {
              const mine = ph.phoneId === store.phoneId();
              return h('div', { class: 'phone-row' },
                h('div', null,
                  h('b', null, ph.phone || '–'), mine ? h('span', { class: 'role-badge' }, t('peopleThisPhone')) : null,
                  h('div', { class: 'hint' }, (ph.loggedIn ? t('peopleLoggedIn') : ph.revoked ? t('peopleRevoked') : t('peopleLoggedOut')) + ' · ' + t('setLastSync', { time: when(ph.lastSync) }) + (ph.appVersion ? ' · ' + ph.appVersion : ''))),
                ph.loggedIn && !mine
                  ? h('button', { class: 'btn btn-danger-outline btn-small', onclick: async () => {
                      const ok = await confirmDialog({ title: t('revokeTitle'), message: t('revokeConfirm', { phone: ph.phone, name: nameOf(p) }), yes: t('revoke'), no: t('cancel'), danger: true });
                      if (!ok) return;
                      try {
                        data = await sync.revokePhone(ph.phoneId);
                        toast(t('revoked'));
                        nav.replace('people/' + encodeURIComponent(p.id));
                      } catch (err) {
                        toast(problem(err), 'error');
                      }
                    } }, t('revoke'))
                  : null);
            })
          : h('p', { class: 'hint' }, t('peopleNoPhone')))
    );
  }

  return {
    flow: t('peopleTitle'),
    tone: 'purple',
    heading: isNew ? t('peopleAdd') : nameOf(p),
    sub: isNew ? t('peopleAddHelp') : null,
    body,
  };
}
