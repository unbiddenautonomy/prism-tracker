// Getting a phone in:
//   #/connect      the sheet link and the join code (once per phone)
//   #/who          "I already have an account" or "Create account"
//   #/who/pin      type your PIN …
//   #/who/yes      … and say whether that name is you
//   #/join         an invite code from the admin (in a phone's browser: install first) …
//   #/join/pin     … choose a PIN …
//   #/join/again   … and type it again
// Logging in needs signal once. After that the phone stays logged in.
import { h, syncBadge } from '../ui.js';
import { t, getLang, setLang, nameOf } from '../i18n.js';
import { icon } from '../icons.js';
import * as store from '../store.js';
import * as nav from '../nav.js';
import * as sync from '../sync.js';
import { pinPad, keepUnlocked } from '../lock.js';
import { installFirst, installState, askInstall, skipInstall, onInstallChange } from '../install.js';

let found = { pin: '', people: [] }; // who the typed PIN belongs to, until they say yes
let invite = { code: '', person: null, pin: '', auto: false };

export function languagePicker(onChange) {
  const cur = getLang();
  const pick = (l) => {
    setLang(l);
    store.updateSettings({ lang: l });
    onChange();
  };
  return h(
    'div',
    { class: 'lang-pick' },
    h('button', { class: 'btn btn-lang' + (cur === 'en' ? ' is-selected' : ''), onclick: () => pick('en') }, 'English'),
    h('button', { class: 'btn btn-lang' + (cur === 'hi' ? ' is-selected' : ''), onclick: () => pick('hi') }, 'हिंदी')
  );
}

// A code from an invite link: the join screen uses it straight away.
export function useInviteCode(code) {
  invite = { code: String(code || '').replace(/\D/g, '').slice(0, 6), person: null, pin: '', auto: true };
}

// What went wrong, in words a worker can act on.
function problem(err) {
  const code = String((err && err.message) || err || '');
  if (code === 'bad-key') return t('loginErrKey');
  if (code === 'not-a-prism-sheet' || code === 'no-link' || code.indexOf('http-') === 0) return t('stErrLink');
  if (code === 'unknown-action') return t('loginErrOldSheet');
  return t('loginErrReach');
}

// ---------------- connect ----------------

export function connectScreen() {
  const conn = store.sheetConnection();
  const urlInput = h('input', { class: 'input mono', type: 'url', placeholder: 'https://script.google.com/macros/s/…/exec', value: conn.url, autocomplete: 'off' });
  const keyInput = h('input', { class: 'input mono', type: 'text', value: store.knownPeople().length ? '' : conn.key, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
  const result = h('div', { class: 'test-result', role: 'status' });
  const go = async (url, key) => {
    if (!url || !key) {
      result.textContent = t('connectNeedBoth');
      result.className = 'test-result is-bad';
      return;
    }
    // A 6-digit number is an invite code: that is all a phone needs.
    if (/^\d{6}$/.test(key)) {
      store.updateSettings({ sheetUrl: url });
      useInviteCode(key);
      nav.go('join');
      return;
    }
    // Connecting by key makes this a new phone: it takes an admin's PIN, or a code.
    store.updateSettings({ sheetUrl: url, sheetKey: key, known: [] });
    result.textContent = t('setTesting');
    result.className = 'test-result';
    try {
      await sync.hello();
      nav.replace('who');
    } catch (err) {
      result.textContent = problem(err);
      result.className = 'test-result is-bad';
    }
  };
  const buttons = [h('button', { class: 'btn btn-primary btn-big', onclick: () => go(urlInput.value.trim(), keyInput.value.trim()) }, t('connectGo'))];
  // The pretend sheet only exists while testing on the computer (dev_server.py).
  if (location.protocol === 'http:') {
    buttons.push(h('button', { class: 'btn', onclick: () => go(location.origin + '/mock-sheet', 'test-key') }, icon('flask', 18), t('setUseTest')));
  }
  return {
    flow: t('whoFlow'),
    tone: 'slate',
    back: false,
    heading: t('connectTitle'),
    sub: t('connectHelp'),
    body: [
      languagePicker(() => nav.replace('connect')),
      h('label', { class: 'field' }, h('span', { class: 'label' }, t('setSheetUrl')), urlInput),
      h('label', { class: 'field' }, h('span', { class: 'label' }, t('joinCode')), keyInput),
      result,
      h('div', { class: 'stack' }, buttons),
      h('button', { class: 'btn-link', onclick: () => { if (urlInput.value.trim()) store.updateSettings({ sheetUrl: urlInput.value.trim() }); nav.go('join'); } }, t('haveInvite')),
    ],
  };
}

// ---------------- log in ----------------
// No screen here lists names: a PIN is typed first, and only then does the phone ask
// "Are you …?" about the person it belongs to.

export function whoScreen(args) {
  const step = args && args[0];
  if (step === 'pin') return pinStep();
  if (step === 'yes') return confirmStep();
  found = { pin: '', people: [] };
  const choice = (name, title, sub, go) =>
    h('button', { class: 'person glass glow', onclick: go },
      h('span', { class: 'avatar' }, icon(name, 22)),
      h('span', { class: 'person-text' }, h('span', null, title), h('span', { class: 'person-status' }, sub)),
      h('span', { class: 'chev' }, icon('next', 20)));
  return {
    flow: t('whoFlow'),
    tone: 'slate',
    back: false,
    heading: t('startTitle'),
    body: [
      languagePicker(() => nav.replace('who')),
      h('div', { class: 'stack' },
        choice('user', t('startHave'), t('startHaveSub'), () => nav.go('who/pin')),
        choice('key', t('startNew'), t('startNewSub'), () => {
          invite = { code: '', person: null, pin: '', auto: false };
          nav.go('join');
        })),
      store.pendingEntries().length ? h('p', { class: 'hint' }, t('loginWaiting', { n: store.pendingEntries().length })) : null,
      store.knownPeople().length ? null : h('button', { class: 'btn-link', onclick: () => nav.go('connect') }, t('connectChange')),
    ],
  };
}

function pinProblem(err) {
  const d = (err && err.data) || {};
  if (err.message === 'wrong-pin') return d.triesLeft ? t('pinWrongLeft', { n: d.triesLeft }) : t('pinWrong');
  if (err.message === 'locked') return t('pinLocked');
  if (err.message === 'unknown-user' || err.message === 'no-pin') return t('loginNeedCode');
  return problem(err);
}

async function enter(id, pin) {
  await sync.login(id, pin);
  found = { pin: '', people: [] };
  keepUnlocked(); // the PIN was just typed: admin screens open without asking again
  nav.goHome();
}

function pinStep() {
  const box = h('div', { class: 'stack' }, h('div', { class: 'empty' }, t('loading')));
  const needCode = () => box.replaceChildren(
    h('div', { class: 'empty' }, t('loginNeedCode')),
    h('button', { class: 'btn', onclick: () => nav.go('join') }, icon('key', 18), t('haveInvite')));
  const showPad = (lengths, check) => {
    const pad = pinPad({
      length: lengths[lengths.length - 1],
      shorter: lengths.length > 1 ? lengths[0] : 0,
      message: found.no ? t('loginNotYou') : '',
      check: async (typed) => {
        try {
          await check(typed);
          return true;
        } catch (err) {
          return pinProblem(err);
        }
      },
    });
    box.replaceChildren(pad.dots, pad.msg, pad.pad);
  };
  // A Sheet script before 0.8.0 can't look a PIN up. It sends names: only those of this
  // phone are used, and with just one of them no name has to be shown.
  const older = (list) => {
    const known = store.knownPeople();
    const mine = list.filter((p) => (known.length ? known.indexOf(p.id) >= 0 : p.pinLength === 6));
    const padFor = (p) => showPad([p.pinLength || 4], (typed) => enter(p.id, typed));
    if (!mine.length) needCode();
    else if (mine.length === 1) padFor(mine[0]);
    else box.replaceChildren(...mine.map((p) => h('button', { class: 'person glass glow', onclick: () => padFor(p) },
      h('span', { class: 'avatar' }, icon('user', 22)), nameOf(p), h('span', { class: 'chev' }, icon('next', 20)))));
  };
  const start = () => {
    sync
      .hello()
      .then((data) => {
        if (!data.pinLengths) older(data.people || []);
        else if (!data.pinLengths.length) needCode();
        else {
          showPad(data.pinLengths, async (typed) => {
            const res = await sync.findPin(typed);
            found = { pin: typed, people: res.people };
            nav.go('who/yes');
          });
        }
      })
      .catch((err) => {
        box.replaceChildren(
          h('div', { class: 'warn-box' }, problem(err)),
          h('button', { class: 'btn', onclick: () => {
            box.replaceChildren(h('div', { class: 'empty' }, t('loading')));
            start();
          } }, icon('refresh', 18), t('tryAgain')));
      });
  };
  start();
  return { flow: t('whoFlow'), tone: 'slate', heading: t('loginPinHelp'), body: [box] };
}

// The PIN was right: is this the person holding the phone?
function confirmStep() {
  const p = found.people[0];
  if (!p) {
    nav.replace('who');
    return null;
  }
  const msg = h('div', { class: 'pin-msg', role: 'alert' });
  let busy = false;
  const yes = async () => {
    if (busy) return;
    busy = true;
    msg.textContent = t('loading');
    try {
      await enter(p.id, found.pin);
    } catch (err) {
      msg.textContent = pinProblem(err);
    }
    busy = false;
  };
  const no = () => {
    if (busy) return;
    // Two people of this phone with the same PIN: ask about the other one.
    if (found.people.length > 1) {
      found.people = found.people.slice(1);
      nav.replace('who/yes');
      return;
    }
    found = { pin: '', people: [], no: true };
    nav.back();
  };
  return {
    flow: t('whoFlow'),
    tone: 'slate',
    heading: t('loginAreYou', { name: nameOf(p) }),
    body: [
      h('div', { class: 'stack' },
        h('button', { class: 'btn btn-primary btn-big', onclick: yes }, icon('check', 20), t('loginYes')),
        h('button', { class: 'btn btn-big', onclick: no }, t('loginNo'))),
      msg,
    ],
  };
}

// ---------------- install first ----------------

// Shown instead of the code pad in a phone's browser. The code is not used up here:
// it is typed inside the installed app, where the login has to live.
function installScreen(kind) {
  const list = (keys) => h('ol', { class: 'steps-list' }, keys.map((k) => h('li', null, t(k))));
  const box = h('section', { class: 'card glass' });
  const draw = () => {
    const state = kind === 'android' ? installState() : 'steps';
    if (state === 'done') box.replaceChildren(h('h2', { class: 'card-title' }, icon('check', 18), t('installDone')), h('p', null, t('installOpenIcon')));
    else if (state === 'button') {
      box.replaceChildren(
        h('button', { class: 'btn btn-primary btn-big', onclick: askInstall }, icon('phone', 20), t('installButton')),
        h('p', null, t('installOpenIcon')));
    } else if (kind === 'iphone') box.replaceChildren(list(['installIos1', 'installIos2', 'installOpenIcon']), h('p', { class: 'hint' }, t('installIosHint')));
    else box.replaceChildren(list(['installAndroid1', 'installAndroid2', 'installOpenIcon']));
  };
  draw();
  onInstallChange(draw);
  const code = invite.code;
  return {
    flow: t('inviteFlow'),
    tone: 'slate',
    back: false,
    heading: t('installTitle'),
    sub: t('installSub'),
    body: [
      box,
      code ? h('section', { class: 'card glass' }, h('h2', { class: 'card-title' }, icon('key', 18), t('installCode')), h('div', { class: 'invite-code num' }, code.slice(0, 3) + ' ' + code.slice(3))) : null,
      h('div', { class: 'warn-box' }, h('b', null, t('installHave')), h('p', null, t('installHaveHelp'))),
      h('button', { class: 'btn-link', onclick: () => {
        skipInstall();
        nav.replace('join');
      } }, t('installSkip')),
    ],
  };
}

// ---------------- invite ----------------

export function joinScreen(args) {
  const step = args && args[0];
  if (step === 'pin' || step === 'again') {
    if (!invite.person) {
      nav.replace('join');
      return null;
    }
    const length = invite.person.pinLength || 4;
    const again = step === 'again';
    const keepPin = !!invite.person.keepPin;
    const pad = pinPad({
      length,
      check: async (typed) => {
        if (keepPin) {
          // They already have a PIN: a new phone only checks it.
          try {
            await sync.join(invite.code, typed);
          } catch (err) {
            const d = (err && err.data) || {};
            if (err.message === 'wrong-pin') return d.triesLeft ? t('pinWrongLeft', { n: d.triesLeft }) : t('pinWrong');
            if (err.message === 'locked') return t('pinLocked');
            if (err.message === 'bad-invite') return t('inviteBad');
            if (err.message === 'too-many-tries') return t('inviteWait');
            return problem(err);
          }
          invite = { code: '', person: null, pin: '', auto: false };
          keepUnlocked();
          nav.goHome();
          return true;
        }
        if (!again) {
          invite.pin = typed;
          nav.go('join/again');
          return true;
        }
        if (typed !== invite.pin) return t('pinMismatch');
        try {
          await sync.join(invite.code, typed);
        } catch (err) {
          if (err.message === 'bad-invite') return t('inviteBad');
          if (err.message === 'too-many-tries') return t('inviteWait');
          return problem(err);
        }
        invite = { code: '', person: null, pin: '', auto: false };
        keepUnlocked();
        nav.goHome();
        return true;
      },
    });
    return {
      flow: t('inviteFlow'),
      tone: 'slate',
      heading: keepPin ? t('pinEnterTitle') : again ? t('pinAgainTitle') : t('pinChooseTitle', { n: length }),
      sub: keepPin ? t('pinEnterSub', { name: nameOf(invite.person) }) : again ? t('pinAgainSub') : t('pinChooseSub', { name: nameOf(invite.person) }),
      body: [pad.dots, pad.msg, pad.pad],
    };
  }

  const first = installFirst();
  if (first) return installScreen(first);

  const check = async (code) => {
    try {
      const data = await sync.checkInvite(code);
      invite = { code, person: data.person, pin: '', auto: false };
    } catch (err) {
      if (err.message === 'bad-invite') return t('inviteBad');
      if (err.message === 'too-many-tries') return t('inviteWait');
      // Only a Sheet still on an older script asks for the key here.
      if (err.message === 'bad-key') return t('loginErrOldSheet');
      return problem(err);
    }
    nav.go('join/pin');
    return true;
  };
  const pad = pinPad({ length: 6, check });
  if (invite.auto && invite.code.length === 6) {
    // Opened from an invite link: no typing needed.
    const code = invite.code;
    invite.auto = false;
    pad.msg.textContent = t('setTesting');
    check(code).then((res) => {
      if (res !== true) pad.msg.textContent = res;
    });
  }
  return {
    flow: t('inviteFlow'),
    tone: 'slate',
    back: !!store.sheetConnection().key,
    heading: t('inviteTitle'),
    sub: t('inviteHelp'),
    body: [
      pad.dots, pad.msg, pad.pad,
      h('p', { class: 'hint center' }, t('inviteHavePin')),
      h('button', { class: 'btn-link', onclick: () => nav.go('connect') }, t('useKeyInstead')),
      syncBadge(),
    ],
  };
}
