// What each login sees: Production, Sales, both, and that nothing hints at the rest of
// the app. Run by run.sh against a built site whose sheet link is the pretend sheet.
// node roles.js <address> [folder for screenshots]
const { chromium, devices } = require(process.env.PLAYWRIGHT || 'playwright');
const U = process.argv[2];
const out = process.argv[3];
let failed = 0;
const ok = (name, good, seen) => {
  if (!good) failed++;
  console.log((good ? 'PASS ' : 'FAIL ') + name + (good ? '' : ' -> ' + JSON.stringify(seen)));
};
const post = (b) => fetch(U + 'mock-sheet', { method: 'POST', body: JSON.stringify({ key: 'test-key', ...b }) }).then((r) => r.json());
const PRODUCTION = /Batches made|Waste \/ Spill|Today's entries|raw material/i;
const SALES = /\bsales?\b|customer/i;
const ADMIN = /report|stock|inventory|recipe|price|planning|people|production|google|sheet/i;

(async () => {
  const b = await chromium.launch();
  const phone = async (lang) => {
    const c = await b.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined, locale: lang || 'en-US' });
    await c.addInitScript(() => Object.defineProperty(navigator, 'standalone', { get: () => true }));
    const p = await c.newPage();
    p.setDefaultTimeout(8000);
    return p;
  };
  const text = (p) => p.innerText('#app');
  const shot = (p, n) => (out ? p.screenshot({ path: out + '/' + n, fullPage: true }) : null);
  const settle = (p) => p.waitForTimeout(700);
  const type = async (p, digits) => {
    for (const d of digits) await p.getByRole('button', { name: d, exact: true }).first().click();
    await settle(p);
  };
  const at = async (p, route) => {
    await p.goto(U + '#/' + route);
    await settle(p);
    return text(p);
  };

  const admin = (await post({ action: 'findPin', pin: '123456' })).people[0];
  const tok = (await post({ action: 'login', user: admin.id, pin: '123456', phoneId: 'ph-roles-admin', phone: 'A' })).token;
  const cfg = (await post({ action: 'stock', token: tok })).config;
  const pName = cfg.products[cfg.products.length - 1].name;
  const mat = cfg.materials[0].code;
  const day = new Date().toISOString().slice(0, 10);
  const join = async (p, name, role) => {
    const id = (await post({ action: 'savePerson', token: tok, name, role, active: true })).saved;
    const code = (await post({ action: 'makeInvite', token: tok, id })).code;
    await p.goto(U);
    await settle(p);
    await type(p, code);
    await type(p, '4826');
    await type(p, '4826');
    return id;
  };

  // Production only
  const prod = await phone();
  const prodId = await join(prod, 'Ravi', 'worker');
  let t = await text(prod);
  ok('production: their buttons, and no word about anything else', /Hello, Ravi/.test(t) && PRODUCTION.test(t) && !SALES.test(t) && !ADMIN.test(t), t);
  for (const r of ['log', 'settings', 'waste', 'production']) {
    t = await at(prod, r);
    ok('production: #/' + r + ' has no hint', !SALES.test(t) && !ADMIN.test(t), t);
  }
  for (const r of ['sale', 'saleslog', 'sales', 'prices', 'stock', 'people', 'report']) {
    t = await at(prod, r);
    ok('production: typing #/' + r + ' just shows their home', /Hello, Ravi/.test(t), t);
  }

  // Sales only
  const sell = await phone();
  await join(sell, 'Meena', 'sales');
  t = await text(sell);
  ok('sales: their buttons, and no word about anything else', /New sale/.test(t) && !PRODUCTION.test(t) && !ADMIN.test(t), t);
  for (const r of ['saleslog', 'settings', 'sale']) {
    t = await at(sell, r);
    ok('sales: #/' + r + ' has no hint', !PRODUCTION.test(t) && !ADMIN.test(t) && !/batch/i.test(t), t);
  }
  for (const r of ['production', 'waste', 'log', 'factory', 'recipes']) {
    t = await at(sell, r);
    ok('sales: typing #/' + r + ' just shows their home', /Hello, Meena/.test(t), t);
  }
  const kept = await sell.evaluate(() => JSON.parse(localStorage.getItem('prism.sheetConfig.v1')).config);
  ok('sales: no recipes or raw materials kept on the phone', !kept.materials.length && kept.products.length && kept.products.every((x) => !Object.keys(x.recipe).length), kept);

  // The admin turns on the second role
  const boss = await phone();
  await boss.goto(U);
  await boss.evaluate(() => localStorage.setItem('prism.settings.v1', JSON.stringify({ sheetKey: 'test-key', lang: 'en' })));
  await boss.reload();
  await boss.getByText('I already have an account').click();
  await settle(boss);
  await type(boss, '123456');
  await boss.getByRole('button', { name: "Yes, that's me" }).click();
  await settle(boss);
  await at(boss, 'people');
  await boss.getByText('Ravi').click();
  const seg = (name) => boss.locator('.seg').first().getByRole('button', { name });
  const pressed = async () => (await boss.locator('.seg').first().locator('[aria-pressed=true]').allInnerTexts()).map((x) => x.trim()).join();
  await seg('Production').click();
  ok('one role always stays on', (await pressed()) === 'Production', await pressed());
  await seg('Admin').click();
  ok('Admin stands alone', (await pressed()) === 'Admin', await pressed());
  await seg('Production').click();
  await seg('Sales').click();
  ok('Production and Sales can both be on', (await pressed()) === 'Production,Sales', await pressed());
  await shot(boss, 'admin-person.png');

  // A Sheet still on the older script must not be asked: it would drop one of the two
  await boss.evaluate(() => window.scrollTo(0, 0));
  await boss.route('**/mock-sheet', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, body: (await res.text()).replace(/"version": ?"0\.\d+\.\d+"/, '"version":"0.6.0"') });
  });
  await boss.evaluate(() => window.dispatchEvent(new Event('online')));
  await settle(boss);
  await boss.getByRole('button', { name: 'Save', exact: true }).click();
  await settle(boss);
  let now = (await post({ action: 'listPeople', token: tok })).people.find((x) => x.id === prodId);
  ok('an older Sheet script: told to update, nothing saved', /new Sheet script/.test(await text(boss)) && now.role === 'worker', now);
  await boss.unroute('**/mock-sheet');
  await boss.evaluate(() => window.dispatchEvent(new Event('online')));
  await settle(boss);
  await boss.getByRole('button', { name: 'Save', exact: true }).click();
  await settle(boss);
  now = (await post({ action: 'listPeople', token: tok })).people.find((x) => x.id === prodId);
  ok('saved without a "log out" question, PIN kept', now.role === 'worker+sales' && now.hasPin, now);
  t = await text(boss);
  ok('People shows both', /Production \+ Sales/.test(t), t);
  await shot(boss, 'admin-people.png');

  // The phone follows at its next sync, still logged in
  await at(prod, 'home');
  await prod.evaluate(() => window.dispatchEvent(new Event('online')));
  await prod.waitForTimeout(1200);
  t = await text(prod);
  ok('both: one home with all five buttons, still logged in', ['Batches made', 'Waste / Spill', "Today's entries", 'New sale', "Today's sales"].every((x) => t.includes(x)) && !ADMIN.test(t), t);
  await shot(prod, 'both-home.png');
  await prod.getByText('New sale').click();
  await prod.locator('.prow').first().click();
  await prod.locator('.sale-qty').fill('5');
  await prod.locator('#sale-customer').fill('Test shop');
  await prod.getByRole('button', { name: 'Save sale' }).click();
  await prod.waitForTimeout(1000);
  ok('both: a sale is saved and sent', /Saved/.test(await text(prod)) && /Sent/.test(await text(prod)), await text(prod));
  await prod.getByRole('button', { name: 'Done' }).click();
  await prod.getByText('Batches made').click();
  await prod.locator('.prow').first().click();
  await prod.getByRole('button', { name: /^Save/ }).click();
  await prod.waitForTimeout(1000);
  ok('both: a batch is saved and sent', /Sent/.test(await text(prod)), await text(prod));

  // Sales taken away again: no trace
  await prod.getByRole('button', { name: 'Done' }).click();
  await post({ action: 'savePerson', token: tok, id: prodId, role: 'worker' });
  await prod.evaluate(() => window.dispatchEvent(new Event('online')));
  await prod.waitForTimeout(1200);
  t = await text(prod);
  ok('Sales taken away: gone from the home and the phone', !SALES.test(t) && /Batches made/.test(t) && (await prod.evaluate(() => localStorage.getItem('prism.sales.v1'))) === null, t);

  // Inventory only: what is left, and no word about how it got there
  await post({ action: 'sync', token: tok, entries: [{ id: 'open-1', type: 'stock', move: 'in', product: pName, qty: 200, unit: 'kg', entered: 'Opening count', date: day, time: '00:00', lines: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }] });
  const store = await phone();
  await join(store, 'Kiran', 'inventory');
  t = await text(store);
  const HOW = /batch|waste|spoil|sale|sold|customer|recipe|report|price|planning|people|google|sheet|admin|alert level/i;
  ok('inventory: only its two buttons', /Raw material stock/.test(t) && /Finished products/.test(t) && !HOW.test(t) && !/Today's/.test(t), t);
  await shot(store, 'inventory-home.png');
  for (const r of ['stock', 'finished', 'settings']) {
    t = await at(store, r);
    ok('inventory: #/' + r + ' has no hint', !HOW.test(t) && !/PIN/.test(t), t);
  }
  for (const r of ['inventory', 'recipes', 'log', 'sale', 'report', 'count', 'prices']) {
    t = await at(store, r);
    ok('inventory: typing #/' + r + ' just shows their home', /Hello, Kiran/.test(t), t);
  }
  t = await at(store, 'finished');
  ok('finished products show the opening count', /200 kg left/.test(t.replace(/\s+/g, ' ')), t);
  await shot(store, 'inventory-finished.png');
  await store.locator('.stock-card').filter({ hasText: '200' }).click();
  await store.getByRole('button', { name: 'Remove stock' }).click();
  for (const d of '25') await store.getByRole('button', { name: d, exact: true }).first().click();
  await store.getByRole('button', { name: 'Remove 25 kg' }).click();
  await store.waitForTimeout(1200);
  t = await text(store);
  ok('taking 25 kg out leaves 175', /175 kg left/.test(t.replace(/\s+/g, ' ')), t);
  await store.locator('.stock-card').filter({ hasText: '175' }).click();
  await settle(store);
  t = await text(store);
  ok('the change is listed, in words', /25 kg of .+ removed from stock/.test(t) && !HOW.test(t), t);
  t = await at(store, 'stock/' + encodeURIComponent(mat));
  ok('a raw material: add or remove, but no alert to set', /Add stock/.test(t) && !/Low stock alert|email/i.test(t), t);

  // The admin: Recipes has its own button, Inventory has finished products
  t = await at(boss, 'home');
  ok('admin home: Recipes is its own button', /Recipes/.test(t), t);
  await shot(boss, 'admin-home.png');
  t = await at(boss, 'inventory');
  ok('admin Inventory: raw material and finished products, no recipes', /Raw material stock/.test(t) && /Finished products/.test(t) && !/Recipes/.test(t), t);
  await at(boss, 'finished');
  await boss.locator('.stock-card').filter({ hasText: '175' }).click();
  await settle(boss);
  t = await text(boss);
  ok('the admin sees how the number came about', /Added by hand/.test(t) && /Removed by hand/.test(t), t);
  await shot(boss, 'admin-finished-item.png');

  // Logged out: only the people of this phone
  await at(prod, 'settings');
  await prod.getByRole('button', { name: 'Log out' }).click();
  await prod.locator('.dialog').getByRole('button', { name: 'Log out' }).click();
  await settle(prod);
  t = await text(prod);
  const NAMES = /Ravi|Meena|Salimbhai|Sales 1|Admin\b/;
  ok('logged out: have an account or create one, and no names', /I already have an account/.test(t) && /Create account/.test(t) && !NAMES.test(t) && !/sheet/i.test(t), t);
  await shot(prod, 'login-1-start.png');
  await prod.getByText('I already have an account').click();
  await settle(prod);
  await shot(prod, 'login-2-pin.png');
  await type(prod, '3333'); // the demo sales person's PIN
  t = await text(prod);
  ok('the PIN of someone who never used this phone is just wrong', /Wrong PIN/.test(t) && !NAMES.test(t), t);
  await type(prod, '4826'); // other people chose this PIN too
  t = await text(prod);
  ok('their PIN asks if it is them', /Are you Ravi\?/.test(t) && !/Meena/.test(t), t);
  await shot(prod, 'login-3-yes-no.png');
  await prod.getByRole('button', { name: 'No', exact: true }).click();
  await settle(prod);
  t = await text(prod);
  ok('No goes back to the PIN', /type your own PIN/.test(t) && !NAMES.test(t.replace('the admin', '')), t);
  await type(prod, '4826');
  await prod.getByRole('button', { name: "Yes, that's me" }).click();
  await settle(prod);
  t = await text(prod);
  ok('Yes logs in', /Hello, Ravi/.test(t), t);
  await prod.goBack().catch(() => {});
  await settle(prod);
  ok('going back does not return to the login', !/Are you|Type your PIN/.test(await text(prod)), await text(prod));

  // A phone shared by a worker and an admin: 4 and 6 digits on one pad
  const both = await phone('hi-IN');
  await both.goto(U);
  await both.evaluate((known) => localStorage.setItem('prism.settings.v1', JSON.stringify({ sheetKey: 'test-key', lang: 'en', known })), [prodId, admin.id]);
  await both.goto(U + '#/who/pin');
  await both.reload();
  await settle(both);
  await both.goto(U + '#/who/pin');
  await settle(both);
  await type(both, '4826');
  await both.getByRole('button', { name: 'OK', exact: true }).click();
  await settle(both);
  ok('shared phone: a 4-digit PIN with OK', /Are you Ravi\?/.test(await text(both)), await text(both));
  await both.getByRole('button', { name: 'No', exact: true }).click();
  await settle(both);
  await type(both, '123456');
  ok('shared phone: a 6-digit PIN needs no OK', /Are you Admin\?/.test(await text(both)), await text(both));

  await b.close();
  console.log(failed ? failed + ' FAILED' : 'ALL PASSED');
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
