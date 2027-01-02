// Keeps the app up to date by itself, so nobody is ever asked to do anything.
//
// Looking: when the app opens, comes back to the screen or regains signal, and every
// half hour while open. A new version is fetched whole in the background (sw.js).
// Switching: the app restarts itself on the new version, but never under someone's
// fingers. main.js says what is on screen:
//   'free'  a home screen: switch once nobody has touched it for a few seconds
//   'view'  something being read (saved, today's entries, a report): switch while
//           the app is in the background
//   'busy'  a form, a PIN or a code: wait, unless the phone was put away for hours
// The login, settings and entries live in the phone's storage and are not touched.
const CHECK_EVERY_MS = 30 * 60 * 1000;
const CHECK_GAP_MS = 60 * 1000;
const IDLE_MS = 4000;
const PUT_AWAY_MS = 12 * 60 * 60 * 1000;
const RESTART_GAP_MS = 60 * 1000; // never restart in a loop
const RESTART_KEY = 'prism.restart.v1';

let registration = null;
let ready = false;
let lastCheck = 0;
let lastTouch = Date.now();
let hiddenAt = 0;
let screenState = () => 'busy';

function look() {
  if (!registration || navigator.onLine === false || Date.now() - lastCheck < CHECK_GAP_MS) return;
  lastCheck = Date.now();
  registration.update().catch(() => {
    lastCheck = 0; // no signal: look again at the next chance
  });
}

function lastRestart() {
  try {
    return Number(sessionStorage.getItem(RESTART_KEY)) || 0;
  } catch (e) {
    return 0;
  }
}

function restart() {
  if (Date.now() - lastRestart() < RESTART_GAP_MS) return;
  try {
    sessionStorage.setItem(RESTART_KEY, String(Date.now()));
  } catch (e) {
    return; // can't tell a loop from a first restart: leave it for the next open
  }
  ready = false;
  location.reload();
}

// away: how long the app has been off the screen, or -1 while someone is looking at it.
function trySwitch(away) {
  if (!ready) return;
  const now = screenState();
  if (now === 'busy') {
    if (away >= PUT_AWAY_MS) restart();
  } else if (away >= 0) restart();
  else if (now === 'free' && Date.now() - lastTouch >= IDLE_MS) restart();
}

export function startAutoUpdate(getScreenState) {
  if (!('serviceWorker' in navigator)) return;
  screenState = getScreenState;
  const sw = navigator.serviceWorker;
  // The first version ever installed on this phone is the one already on screen.
  let hadVersion = !!sw.controller;
  sw.addEventListener('controllerchange', () => {
    if (hadVersion) ready = true;
    hadVersion = true;
    if (document.visibilityState === 'hidden') trySwitch(0);
  });
  ['pointerdown', 'keydown', 'scroll'].forEach((ev) =>
    window.addEventListener(ev, () => (lastTouch = Date.now()), { capture: true, passive: true })
  );
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      trySwitch(0);
      return;
    }
    trySwitch(hiddenAt ? Date.now() - hiddenAt : 0);
    hiddenAt = 0;
    lastTouch = Date.now();
    look();
  });
  window.addEventListener('online', look);
  setInterval(look, CHECK_EVERY_MS);
  setInterval(() => document.visibilityState === 'visible' && trySwitch(-1), 1000);
  // 'none': always ask the website itself, never a copy the browser kept.
  lastCheck = Date.now();
  sw.register('sw.js', { updateViaCache: 'none' })
    .then((reg) => (registration = reg))
    .catch((err) => {
      lastCheck = 0;
      console.warn('Offline support unavailable:', err);
    });
}
