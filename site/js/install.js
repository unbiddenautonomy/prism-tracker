// Getting Prism onto the home screen before an invite code is used.
// A browser, WhatsApp's own browser and the home-screen app can each keep their own
// storage, so a code used in one leaves the others asking for a code again. On a phone,
// the invite screen therefore starts with "put Prism on your home screen".
let promptEvent = null; // Chrome on Android offers a real "Install" button
let installed = false;
let skipped = false;
const listeners = new Set();
const tell = () => listeners.forEach((fn) => fn());

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  promptEvent = e;
  tell();
});
window.addEventListener('appinstalled', () => {
  installed = true;
  promptEvent = null;
  tell();
});

export function onInstallChange(fn) {
  listeners.clear(); // only the screen that is open now
  listeners.add(fn);
}

function isIphone() {
  // An iPad says it is a Mac, but a Mac has no touch screen.
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
}

function fromIcon() {
  return navigator.standalone === true || ['standalone', 'fullscreen', 'minimal-ui'].some((m) => window.matchMedia('(display-mode: ' + m + ')').matches);
}

// 'iphone' or 'android' when this is a phone's browser and Prism should be installed
// first; '' when opened from the icon, on a computer, or after "use the browser anyway".
export function installFirst() {
  if (skipped || fromIcon()) return '';
  if (isIphone()) return 'iphone';
  return /Android/.test(navigator.userAgent) ? 'android' : '';
}

export function skipInstall() {
  skipped = true;
}

export function installState() {
  return installed ? 'done' : promptEvent ? 'button' : 'steps';
}

export async function askInstall() {
  const e = promptEvent;
  if (!e) return;
  promptEvent = null; // the phone allows each offer to be used once
  e.prompt();
  await e.userChoice.catch(() => {});
  tell();
}
