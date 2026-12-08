// Screen switching. Each screen is a "#/name/arg" address in the browser history,
// so the Android back button steps back one screen at a time.
let renderFn = () => {};

export function setRenderer(fn) {
  renderFn = fn;
}

export function currentRoute() {
  const raw = location.hash.replace(/^#\/?/, '');
  const parts = raw.split('/').filter(Boolean).map(decodeURIComponent);
  return { name: parts[0] || 'home', args: parts.slice(1) };
}

function depth() {
  return (history.state && history.state.depth) || 0;
}

export function go(path) {
  history.pushState({ depth: depth() + 1 }, '', '#/' + path);
  renderFn();
}

export function replace(path) {
  history.replaceState({ depth: depth() }, '', '#/' + path);
  renderFn();
}

export function back() {
  if (depth() > 0) history.back();
  else replace('home');
}

// Jump back to a screen N steps from home (0 = home itself).
export function backToDepth(target) {
  const d = depth();
  if (d > target) history.go(target - d);
  else if (target === 0) replace('home');
}

// "Home" for a flow is where it started: the app's home, or the section an admin
// opened (Production or Sales), which sits one step in.
let homeDepth = 0;

export function setHomeDepth() {
  homeDepth = depth();
}

export function goHome() {
  if (depth() > homeDepth) backToDepth(homeDepth);
  else if (homeDepth === 0) replace('home');
}

// Back to the first screen of the flow that is open now.
export function backToFlowStart() {
  backToDepth(homeDepth + 1);
}

export function initNav(start) {
  // Open on home (or reports for the admin link). Half-filled forms are not kept after a restart.
  history.replaceState({ depth: 0 }, '', '#/' + (start || 'home'));
  window.addEventListener('popstate', () => renderFn());
}

// Start again from one screen, as if the app had just opened there (after logging out).
export function reset(path) {
  homeDepth = 0;
  history.replaceState({ depth: 0 }, '', '#/' + path);
  renderFn();
}
