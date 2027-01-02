// The PIN pad, used to log in, to choose a PIN from an invite, and to ask the
// admin for their own PIN again after a while without use. Admin screens are
// the only ones that ask again: a logged-in phone is otherwise always open.
import { h } from './ui.js';
import { t } from './i18n.js';
import { icon } from './icons.js';
import * as store from './store.js';
import { pinCheckOf } from './sync.js';

const UNLOCK_MINUTES = 30;
const UNLOCK_KEY = 'prism.unlock.v1'; // kept across restarts, so reopening the app soon after doesn't ask
const MAX_TRIES = 5; // then the pad waits, so the PIN can't be guessed by trying every number
const WAIT_SECONDS = 30;

let wrongTries = 0;
let waitUntil = 0;

function unlockedUntil() {
  try {
    return Number(localStorage.getItem(UNLOCK_KEY)) || 0;
  } catch (e) {
    return 0;
  }
}

// No scramble of the PIN on this phone (an older browser): nothing to check against.
export function isUnlocked() {
  const ses = store.getSession();
  if (!ses || !ses.pinCheck) return true;
  return Date.now() <= unlockedUntil();
}

export function keepUnlocked() {
  try {
    localStorage.setItem(UNLOCK_KEY, String(Date.now() + UNLOCK_MINUTES * 60 * 1000));
  } catch (e) {
    /* ignore */
  }
}

export function lock() {
  try {
    localStorage.removeItem(UNLOCK_KEY);
  } catch (e) {
    /* ignore */
  }
}

// A row of dots and a number pad. When `length` digits are typed, check(typed) runs:
// it resolves true (done), or a message to show before the pad clears for another try.
// `shorter`: a phone used by people with a 4-digit and a 6-digit PIN also gets an OK key for the short one.
export function pinPad(opts) {
  const length = opts.length || 4;
  let typed = '';
  let busy = false;
  const dots = h('div', { class: 'pin-dots' });
  const msg = h('div', { class: 'pin-msg', role: 'alert' }, opts.message || '');
  const draw = () =>
    dots.replaceChildren(...Array.from({ length }, (_, i) => h('span', { class: 'pin-dot' + (i < typed.length ? ' on' : '') })));

  const press = async (k) => {
    if (busy || (opts.blocked && opts.blocked())) return;
    const ok = k === 'OK';
    if (ok && typed.length !== opts.shorter) return;
    if (k === '⌫') typed = typed.slice(0, -1);
    else if (!ok && typed.length < length) typed += k;
    draw();
    if (typed.length < length && !ok) return;
    busy = true;
    let res;
    try {
      res = await opts.check(typed);
    } catch (err) {
      res = (err && err.message) || String(err);
    }
    busy = false;
    if (res === true) return;
    msg.textContent = res || '';
    dots.classList.add('shake');
    setTimeout(() => {
      typed = '';
      dots.classList.remove('shake');
      draw();
    }, 450);
  };

  draw();
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', opts.shorter ? 'OK' : '', '0', '⌫'];
  const pad = h('div', { class: 'numpad numpad-pin' }, keys.map((k) =>
    k ? h('button', { class: 'numkey' + (k === '⌫' ? ' numkey-back' : k === 'OK' ? ' numkey-ok' : ''), 'aria-label': k === '⌫' ? t('backspace') : k, onclick: () => press(k) },
      k === '⌫' ? icon('backspace', 24) : k) : h('span')
  ));
  return { dots, msg, pad };
}

// Admin screens after 30 minutes without use: the admin's own PIN, checked on the phone.
export function recheckScreen(goTo, onOk) {
  const ses = store.getSession();
  const length = (ses && ses.user.pinLength) || 6;
  const secondsLeft = () => Math.ceil((waitUntil - Date.now()) / 1000);
  let pad;
  function countDown() {
    const left = secondsLeft();
    if (left <= 0) {
      pad.msg.textContent = '';
      return;
    }
    pad.msg.textContent = t('pinWait', { s: left });
    if (pad.msg.isConnected) setTimeout(countDown, 1000);
  }
  pad = pinPad({
    length,
    blocked: () => secondsLeft() > 0,
    check: async (typed) => {
      if ((await pinCheckOf(typed)) === store.getSession().pinCheck) {
        wrongTries = 0;
        keepUnlocked();
        onOk(goTo);
        return true;
      }
      wrongTries += 1;
      if (wrongTries >= MAX_TRIES) {
        wrongTries = 0;
        waitUntil = Date.now() + WAIT_SECONDS * 1000;
        setTimeout(countDown, 500);
        return t('pinWait', { s: WAIT_SECONDS });
      }
      return t('pinWrong');
    },
  });
  if (secondsLeft() > 0) setTimeout(countDown, 0);
  return {
    flow: t('adminFlow'),
    tone: 'slate',
    heading: t('pinTitle'),
    sub: t('pinAgainHelp'),
    body: [pad.dots, pad.msg, pad.pad],
  };
}
