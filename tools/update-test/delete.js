// Deleting or changing an entry gives the stock back on the phone at once: without a
// refresh, without internet, and also while the entry is still being sent.
// Run by run.sh against a built site. Each check has its own pretend sheet.
// node delete.js <site folder> <empty work folder> [first port]
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { chromium, devices } = require(process.env.PLAYWRIGHT || 'playwright');
const [SITE, WORK] = process.argv.slice(2);
const PORT = Number(process.argv[4]) || 8660;
let failed = 0;
const ok = (name, good, seen) => {
  if (!good) failed++;
  console.log((good ? 'PASS ' : 'FAIL ') + 'delete: ' + name + (good ? '' : ' -> ' + JSON.stringify(seen)));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 500 kg of P2 counted. 100 batches of Y111 use 100 x 0.1 / 0.9 = 11.111 kg of it.
const FULL = 500;
const AFTER_100 = 488.889;
const AFTER_10 = 498.889;

async function open(browser, n, name) {
  const data = path.join(WORK, 'delete-' + n);
  fs.mkdirSync(data, { recursive: true });
  fs.copyFileSync(path.join(__dirname, '../../app/config.json'), path.join(data, 'mock-config.json'));
  const server = spawn('python3', [path.join(__dirname, 'serve.py'), SITE, data, String(PORT + n)], { stdio: 'ignore' });
  process.on('exit', () => server.kill());
  const U = 'http://localhost:' + (PORT + n) + '/';
  for (let i = 0; i < 50; i++) if (await fetch(U).then((r) => r.ok, () => false)) break; else await sleep(200);
  const post = (b) => fetch(U + 'mock-sheet', { method: 'POST', body: JSON.stringify({ key: 'test-key', ...b }) }).then((r) => r.json());
  const ctx = await browser.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' });
  await ctx.addInitScript(() => Object.defineProperty(navigator, 'standalone', { get: () => true }));
  // A test can make a minute short.
  await ctx.addInitScript(() => {
    const every = window.setInterval;
    window.setInterval = (fn, ms) => every(fn, ms === 60000 && sessionStorage.getItem('short') ? 1000 : ms);
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => ok(name + ': no errors', false, e.message));
  await p.goto(U);
  await p.evaluate((url) => localStorage.setItem('prism.settings.v1', JSON.stringify({ sheetUrl: url + 'mock-sheet', sheetKey: 'test-key', lang: 'en' })), U);
  await p.reload();

  // The sheet takes a while to save entries and answers other questions sooner, like the real one.
  let slow = 0;
  await p.route('**/mock-sheet', async (r) => {
    const body = r.request().postData() || '';
    await sleep(/"action":"sync"/.test(body) ? slow : slow / 4);
    await r.continue().catch(() => {});
  });
  const x = {
    p, ctx, post, name,
    slow: (ms) => (slow = ms),
    type: async (digits) => {
      for (const d of digits) await p.getByRole('button', { name: d, exact: true }).first().click();
      await sleep(500);
    },
    login: async () => {
      await p.getByText('I already have an account').first().click();
      await x.type('123456');
      await p.getByText("Yes, that's me").click();
      await p.waitForFunction(() => localStorage.getItem('prism.session.v1'));
      await sleep(500);
    },
    go: async (route, ms) => {
      await p.evaluate((r) => (location.hash = '#/' + r), route);
      await sleep(ms || 120);
    },
    sent: () => p.waitForFunction(() => JSON.parse(localStorage.getItem('prism.entries.v1') || '[]').every((e) => e.sentUpdatedAt === e.updatedAt)),
    left: (code) => p.evaluate((c) => {
      const el = [...document.querySelectorAll('.stock-card')].find((k) => k.querySelector('.stock-code').innerText.trim().startsWith(c));
      const l = el && el.querySelector('.stock-left');
      return l ? parseFloat(l.innerText.replace(/,/g, '')) : null;
    }, code),
    batch: async (count) => {
      await p.evaluate(() => (location.hash = '#/home'));
      await sleep(150);
      await x.go('production', 200);
      await p.getByText('Y111', { exact: true }).click();
      await p.locator('input.stepper-value').fill(String(count));
      await p.getByRole('button', { name: /^Save/ }).click();
      await p.locator('.saved').waitFor();
    },
    del: async () => {
      await x.go('log', 200);
      await p.locator('.entry .btn-danger-outline').first().click();
      await p.getByRole('button', { name: /^Yes, delete/i }).click();
      await sleep(120);
    },
    // What the two stock screens say right now, before the sheet has answered (wait: after it has).
    is: async (what, raw, kg, wait) => {
      await x.go('stock', wait);
      const a = await x.left('P2');
      await x.go('finished', wait);
      const b = await x.left('Y111');
      ok(name + ': ' + what, a === raw && b === kg, [a, b]);
    },
  };
  return x;
}

async function countStock(x) {
  await x.go('stock/P2', 300);
  for (const d of String(FULL)) await x.p.locator('.numkey', { hasText: d }).first().click();
  await x.p.locator('.btn-big').first().click();
  await sleep(300);
  await x.sent();
  await x.go('stock', 600);
}

// Recorded, sent and seen in the stock; then deleted, and changed without internet.
async function usual(x) {
  await x.login();
  await countStock(x);
  x.slow(1200);
  await x.batch(100);
  await x.sent();
  await x.is('a batch moves both stocks', AFTER_100, 100, 800);
  await x.del();
  await x.is('deleted, both are back at once', FULL, 0);
  await x.sent();
  await x.is('and the sheet says the same', FULL, 0, 800);

  await x.batch(100);
  await x.sent();
  await x.is('a second batch', AFTER_100, 100, 800);
  await x.ctx.setOffline(true);
  await x.go('log', 200);
  await x.p.locator('.entry .btn', { hasText: 'Change' }).first().click();
  await x.p.locator('input.stepper-value').fill('10');
  await x.p.getByRole('button', { name: /^(Save|Update)/ }).click();
  await sleep(200);
  await x.is('no internet: 100 changed to 10', AFTER_10, 10);
  await x.del();
  await x.is('no internet: deleted', FULL, 0);
  await x.ctx.setOffline(false);
  await x.sent();
  await x.is('internet back', FULL, 0, 900);
}

// Deleted before the first send has finished: the stock screen used to keep the batch until
// somebody pressed Refresh.
async function quick(x) {
  await x.login();
  await countStock(x);
  x.slow(1200);
  await x.batch(100);
  await x.del();
  await x.go('stock');
  ok(x.name + ': back at once', (await x.left('P2')) === FULL, await x.left('P2'));
  await sleep(4500);
  ok(x.name + ': still right when everything is sent', (await x.left('P2')) === FULL, await x.left('P2'));
  await x.batch(100);
  await x.sent();
  await x.del();
  await x.go('report', 3000);
  const t = (await x.p.innerText('#app')).replace(/\s+/g, ' ');
  ok(x.name + ': the report leaves it out straight away', /Report/i.test(t) && !/100 kg/.test(t), t.slice(0, 400));
  await x.is('the report did not bring it back', FULL, 0);

  // Somebody else's phone records while this one just shows the stock.
  const admin = (await x.post({ action: 'findPin', pin: '123456' })).people[0];
  const token = (await x.post({ action: 'login', user: admin.id, pin: '123456', phoneId: 'ph-other', phone: 'Other' })).token;
  const e = await x.p.evaluate(() => JSON.parse(localStorage.getItem('prism.entries.v1')).find((v) => v.type === 'production'));
  const other = (id, status, n) => x.post({ action: 'sync', token, phone: 'Other', entries: [Object.assign({}, e, { id, status, updatedAt: new Date(Date.now() + n).toISOString() })] });
  await x.sent();
  x.slow(0);
  await x.p.evaluate(() => sessionStorage.setItem('short', '1'));
  await x.go('stock', 400);
  await other('other-1', 'ok', 0);
  await sleep(1800);
  ok(x.name + ': an open stock list hears about another phone', (await x.left('P2')) === AFTER_100, await x.left('P2'));
  await other('other-1', 'deleted', 5);
  await sleep(1800);
  ok(x.name + ': and about its delete', (await x.left('P2')) === FULL, await x.left('P2'));
}

// A batch from before the first stock count never took anything off: deleting it changes
// nothing. And a person with Production and Inventory gets the sheet's numbers folded
// together (inOutOnly), which must come off the right way too.
async function early(x) {
  const admin = (await x.post({ action: 'findPin', pin: '123456' })).people[0];
  const token = (await x.post({ action: 'login', user: admin.id, pin: '123456', phoneId: 'ph-delete', phone: 'A' })).token;
  const id = (await x.post({ action: 'savePerson', token, name: 'Ravi', role: 'worker+inventory', active: true })).saved;
  const code = (await x.post({ action: 'makeInvite', token, id })).code;
  await x.p.getByText('Create account').first().click();
  for (const digits of [code, '4826', '4826']) await x.type(digits);
  await x.p.waitForFunction(() => localStorage.getItem('prism.session.v1'));
  await x.batch(100);
  await x.sent();
  await sleep(61000 - (Date.now() % 60000)); // entries are ordered by the minute
  await countStock(x);
  await x.is('counted after the batch', FULL, 100, 600);
  x.slow(1200);
  await x.go('log', 200);
  // Newest first: the stock count, then the batch.
  await x.p.locator('.entry .btn-danger-outline').nth(1).click();
  await x.p.getByRole('button', { name: /^Yes, delete/i }).click();
  await sleep(120);
  await x.is('deleting it leaves the raw material alone', FULL, 0);
  await x.sent();
  await x.is('and the sheet says the same', FULL, 0, 800);
  await x.batch(100);
  await x.sent();
  await x.is('a batch after the count', AFTER_100, 100, 800);
  await x.del();
  await x.is('deleted, both are back at once', FULL, 0);
}

(async () => {
  const browser = await chromium.launch();
  const jobs = [[usual, 'stock'], [quick, 'quick'], [early, 'before the count']];
  await Promise.all(jobs.map(async ([run, name], i) => run(await open(browser, i, name))));
  await browser.close();
  console.log(failed ? failed + ' FAILED' : 'ALL PASSED');
  process.exit(failed ? 1 : 0);
})().catch((err) => {
  console.error('FAIL delete: ' + err.message);
  process.exit(1);
});
