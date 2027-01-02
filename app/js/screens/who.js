// Getting a phone in:
//   #/connect      the sheet link and the join code (once per phone)
//   #/who          "Who are you?": tap your name …
//   #/who/<id>     … and type your PIN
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

let people = null; // from the sheet: [{ id, name, name_hi, pinLength }]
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
    // Whoever has the secret key may see every name again.
    store.updateSettings({ sheetUrl: url, sheetKey: key, known: [] });
    result.textContent = t('setTesting');
    result.className = 'test-result';
    try {
      const data = await sync.hello();
      people = data.people || [];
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

// ---------------- who are you ----------------

export function whoScreen(args) {
  if (args && args[0]) return pinStep(args[0]);
  const list = h('div', { class: 'stack' });
  const show = () => {
    if (!people) {
      list.replaceChildren(h('div', { class: 'empty' }, t('loading')));
      return;
    }
    // Only people who have used this phone; everyone else comes in with a code.
    const known = store.knownPeople();
    const shown = known.length ? people.filter((p) => known.indexOf(p.id) >= 0) : people;
    if (!shown.length) {
      list.replaceChildren(h('div', { class: 'empty' }, t(known.length ? 'loginNeedCode' : 'loginNobody')));
      return;
    }
    list.replaceChildren(
      ...shown.map((p) =>
        h('button', { class: 'person glass glow', onclick: () => nav.go('who/' + encodeURIComponent(p.id)) },
          h('span', { class: 'avatar' }, icon('user', 22)), nameOf(p), h('span', { class: 'chev' }, icon('next', 20)))
      )
    );
  };
  const fetchPeople = () => {
    sync
      .hello()
      .then((data) => {
        people = data.people || [];
        show();
      })
      .catch((err) => {
        list.replaceChildren(
          h('div', { class: 'warn-box' }, problem(err)),
          h('button', { class: 'btn', onclick: () => {
            people = null;
            show();
            fetchPeople();
          } }, icon('refresh', 18), t('tryAgain'))
        );
      });
  };
  show();
  fetchPeople();
  return {
    flow: t('whoFlow'),
    tone: 'slate',
    back: false,
    heading: t('whoTitle'),
    sub: t('whoHelp'),
    body: [
      languagePicker(() => nav.replace('who')),
      list,
      h('button', { class: 'btn', onclick: () => {
        invite = { code: '', person: null, pin: '', auto: false };
        nav.go('join');
      } }, icon('key', 18), t('haveInvite')),
      store.pendingEntries().length ? h('p', { class: 'hint' }, t('loginWaiting', { n: store.pendingEntries().length })) : null,
      store.knownPeople().length ? null : h('button', { class: 'btn-link', onclick: () => nav.go('connect') }, t('connectChange')),
    ],
  };
}

function pinStep(id) {
  const p = (people || []).filter((x) => x.id === id)[0];
  if (!p) {
    nav.replace('who');
    return null;
  }
  const pad = pinPad({
    length: p.pinLength || 4,
    check: async (typed) => {
      try {
        await sync.login(p.id, typed);
      } catch (err) {
        const d = (err && err.data) || {};
        if (err.message === 'wrong-pin') return d.triesLeft ? t('pinWrongLeft', { n: d.triesLeft }) : t('pinWrong');
        if (err.message === 'locked') return t('pinLocked');
        if (err.message === 'unknown-user' || err.message === 'no-pin') {
          people = null;
          nav.replace('who');
          return true;
        }
        return problem(err);
      }
      keepUnlocked(); // the PIN was just typed: admin screens open without asking again
      nav.goHome();
      return true;
    },
  });
  return {
    flow: t('whoFlow'),
    tone: 'slate',
    heading: nameOf(p),
    sub: t('loginPinHelp'),
    body: [pad.dots, pad.msg, pad.pad],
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
