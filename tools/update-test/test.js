// Does a phone that is already logged in move to a new version by itself?
// Real browser, real service worker, two real builds of the site. See run.sh.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { chromium, devices } = require(process.env.PLAYWRIGHT || 'playwright');

const [WORK, LIVE] = process.argv.slice(2); // WORK has v1/ and v2/; LIVE (optional) is the build on the website now
if (!WORK || !fs.existsSync(path.join(WORK, 'v1'))) throw new Error('Run this through run.sh');
const ROOT = path.resolve(__dirname, '../..');
const V1 = path.join(WORK, 'v1');
const V2 = path.join(WORK, 'v2');
let fails = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function check(name, ok, extra) {
  if (!ok) fails += 1;
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok || extra === undefined ? '' : ' -> ' + JSON.stringify(extra)));
}
async function until(fn, ms) {
  const end = Date.now() + (ms || 20000);
  for (;;) {
    let v = false;
    try {
      v = await fn();
    } catch (e) {
      /* the page is restarting */
    }
    if (v || Date.now() > end) return v;
    await sleep(200);
  }
}

async function phone(browser, name, port, first) {
  const dir = path.join(WORK, name);
  const site = path.join(dir, 'site');
  const data = path.join(dir, 'data');
  fs.mkdirSync(data, { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'app/config.json'), path.join(data, 'mock-config.json'));
  // "site" points at the build being served, so an upload swaps every file at once.
  const deploy = (from) => {
    fs.symlinkSync(from, site + '.next');
    fs.renameSync(site + '.next', site);
  };
  deploy(first);
  const server = spawn('python3', [path.join(__dirname, 'serve.py'), site, data, String(port)], { stdio: 'ignore' });
  process.on('exit', () => server.kill()); // also when a test fails early: a server left behind would answer the next run
  const url = 'http://localhost:' + port + '/';
  await until(async () => (await fetch(url)).ok);
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  // Lets a test move the phone's clock on, and put the app away and bring it back.
  await ctx.addInitScript(() => {
    const real = Date.now.bind(Date);
    Date.now = () => real() + (Number(sessionStorage.getItem('skip')) || 0);
    let vis = 'visible';
    Object.defineProperty(document, 'visibilityState', { get: () => vis });
    window.show = (v, skipMs) => {
      sessionStorage.setItem('skip', String((Number(sessionStorage.getItem('skip')) || 0) + (skipMs || 0)));
      vis = v;
      document.dispatchEvent(new Event('visibilitychange'));
    };
  });
  let page = await ctx.newPage();
  const p = {
    data,
    deploy,
    ctx,
    get page() {
      return page;
    },
    async reopen() {
      await page.close();
      page = await ctx.newPage();
      await page.goto(url);
    },
    version: () => page.evaluate(() => document.documentElement.dataset.build),
    // The version whose files are all on the phone, whether or not it is on screen yet.
    downloaded: (v) => until(() => page.evaluate(async (x) => (await (await caches.match('./js/main.js')).text()).includes("build = '" + x + "'"), v)),
    onScreen: (v) => until(async () => (await p.version()) === v && (await page.locator('.topbar').count()) > 0),
    // Comes back to the app after a while, as when a phone is taken out of a pocket.
    comeBack: (ms) =>
      page.evaluate((x) => {
        window.show('hidden');
        window.show('visible', x);
      }, ms || 61000).catch(() => {}),
    entries: () => page.evaluate(() => JSON.parse(localStorage.getItem('prism.entries.v1') || '[]')),
    text: () => page.innerText('#app'),
    loggedIn: () => until(async () => /Hello, Salimbhai/.test(await page.innerText('#app'))),
    async openForm() {
      await page.getByText('Batches made').click();
      await page.getByText('Y111').click();
    },
    async save() {
      await page.locator('.btn-big').click();
      await page.getByRole('button', { name: 'Done' }).click();
    },
    async close() {
      await ctx.close();
      server.kill();
    },
  };
  page.setDefaultTimeout(15000);
  await page.goto(url);
  // Logged in without the login screen, which differs between the live build and this one.
  await page.evaluate(async (u) => {
    const phoneId = 'update-test-phone';
    const body = JSON.stringify({ key: 'test-key', action: 'login', user: 'u1', pin: '1111', phoneId, phone: 'Test' });
    const r = await (await fetch(u + 'mock-sheet', { method: 'POST', body })).json();
    localStorage.setItem('prism.settings.v1', JSON.stringify({ sheetUrl: u + 'mock-sheet', sheetKey: 'test-key', lang: 'en', phoneId }));
    localStorage.setItem('prism.session.v1', JSON.stringify({ token: r.token, user: r.me, pinCheck: '', at: new Date().toISOString() }));
  }, url);
  await page.reload();
  await page.getByText('Batches made').waitFor();
  await until(() => page.evaluate(async () => !!navigator.serviceWorker.controller && (await caches.keys()).length === 1));
  return p;
}

const tests = {
  async 'left open on home'(p) {
    await p.ctx.route('**/mock-sheet', (r) => r.abort()); // weak signal: this entry can't go up yet
    await p.openForm();
    await p.save();
    p.deploy(V2);
    await p.comeBack();
    check('left open: moves to the new version by itself', await p.onScreen('v2'), await p.version());
    check('left open: still logged in, nothing asked', await p.loggedIn(), await p.text());
    check('left open: the unsent entry is still there', (await p.entries()).length === 1);
    await p.ctx.unroute('**/mock-sheet');
    await p.comeBack();
    check('left open: and it is sent', await until(async () => (await p.entries()).every((e) => e.sentUpdatedAt === e.updatedAt)));
    // A change in the Sheet.
    const f = path.join(p.data, 'mock-config.json');
    const cfg = JSON.parse(fs.readFileSync(f, 'utf8'));
    cfg.products.push({ name: 'NewDye9', recipe: { Y1: 1 } });
    fs.writeFileSync(f, JSON.stringify(cfg));
    await p.comeBack();
    await p.page.getByText('Batches made').click();
    check('left open: a new product in the Sheet shows up by itself', await until(async () => /NewDye9/.test(await p.text())), await p.text());
    await p.ctx.setOffline(true);
    await p.reopen();
    check('left open: the new version opens with no signal', (await p.onScreen('v2')) && (await p.loggedIn()));
  },

  async 'in the middle of an entry'(p) {
    await p.openForm();
    await p.page.getByRole('button', { name: '3', exact: true }).click();
    p.deploy(V2);
    await p.comeBack();
    check('mid-entry: the new version has arrived', await p.downloaded('v2'));
    await sleep(6500);
    check('mid-entry: but the form is left alone', (await p.version()) === 'v1' && (await p.page.inputValue('.stepper-value')) === '3');
    await p.save();
    check('mid-entry: switches once back on home', await p.onScreen('v2'), await p.version());
    check('mid-entry: the entry was saved once', (await p.entries()).map((e) => e.batches).join() === '3');
  },

  async 'put away half-way'(p) {
    await p.openForm();
    p.deploy(V2);
    await p.comeBack();
    await p.downloaded('v2');
    await sleep(1000);
    await p.comeBack(60 * 60 * 1000);
    await sleep(1500);
    check('put away for an hour: the form is still there', (await p.version()) === 'v1' && (await p.page.locator('.stepper-value').count()) === 1);
    await p.comeBack(13 * 60 * 60 * 1000);
    check('put away overnight: opens on the new version', (await p.onScreen('v2')) && (await p.loggedIn()));
  },

  async 'half an update'(p) {
    const broken = path.join(WORK, 'broken');
    fs.cpSync(V2, broken, { recursive: true });
    fs.renameSync(path.join(broken, 'js/store.js'), path.join(broken, 'js/store.js.missing'));
    p.deploy(broken);
    await p.comeBack();
    await sleep(4000);
    await p.reopen();
    check('half an update: the old version keeps working', (await p.onScreen('v1')) && (await p.loggedIn()), await p.version());
    p.deploy(V2);
    await p.comeBack();
    check('half an update: gets there once the rest arrives', await p.onScreen('v2'), await p.version());
  },

  async 'damaged copy'(p) {
    await p.page.evaluate(async () => {
      const c = await caches.open((await caches.keys())[0]);
      await c.put(new URL('./js/store.js', location.href).href, new Response('export const nothing = 1;', { headers: { 'Content-Type': 'text/javascript' } }));
    });
    await p.reopen();
    check('damaged copy: repairs itself and is still logged in', (await p.onScreen('v1')) && (await p.loggedIn()), await p.text());
  },
};

if (LIVE) {
  tests['from the version on the website now'] = async (p) => {
    p.deploy(V1);
    await p.reopen();
    await p.downloaded('v1');
    await sleep(1500);
    await p.reopen();
    check('from the live version: on the new one by the second open', await p.onScreen('v1'), await p.version());
    check('from the live version: still logged in', await p.loggedIn());
    p.deploy(V2);
    await p.comeBack();
    check('from the live version: the next update needs nothing', await p.onScreen('v2'), await p.version());
  };
}

(async () => {
  const browser = await chromium.launch();
  // Each on its own phone, server and site, so they can run side by side.
  await Promise.all(
    Object.keys(tests).map(async (name, i) => {
      let p;
      try {
        p = await phone(browser, 't' + i, 8610 + i, name.indexOf('from the') === 0 ? path.resolve(LIVE) : V1);
        await tests[name](p);
      } catch (e) {
        check(name, false, String((e && e.message) || e).slice(0, 600));
      } finally {
        if (p) await p.close();
      }
    })
  );
  await browser.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})();
