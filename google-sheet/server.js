// ===================================================================
// Prism – Google Sheet side.
// Receives entries from the phones, hands them the latest recipes,
// and sends the daily email. Functions ending in "_" are internal.
// ===================================================================

const PRISM_VERSION = '0.8.2';

const TAB = {
  materials: 'Materials',
  recipes: 'Recipes',
  workers: 'Workers', // replaced by Users in 0.4.0; kept one release so an older script still works
  users: 'Users',
  settings: 'Settings',
  entries: 'Entries',
  use: 'Material Use',
  phones: 'Phones',
  categories: 'Categories',
  stock: 'Stock',
  finished: 'Finished Stock',
  // 0.5.0: sales and prices
  sales: 'Sales',
  prices: 'Prices',
  customers: 'Customers',
  customerPrices: 'Customer Prices',
};

// [field, column header]. Phones write by position, so keep this order.
const ENTRY_COLS = [
  ['date', 'Date'],
  ['time', 'Time'],
  ['type', 'Type'],
  ['product', 'Product'],
  ['batches', 'Batches'],
  ['material', 'Material'],
  ['qty', 'Qty'],
  ['unit', 'Unit'],
  ['entered', 'Entered as'],
  ['reason', 'Reason'],
  ['note', 'Note'],
  ['worker', 'Worker'],
  ['phone', 'Phone'],
  ['status', 'Status'],
  ['rawText', 'Raw material used'],
  ['id', 'Entry ID'],
  ['createdAt', 'Created'],
  ['updatedAt', 'Updated'],
  ['linesJson', 'Raw material (data)'],
  ['madeBefore', 'Already made'], // spoiled batch already recorded as made: not taken off stock again
  // 0.4.0: who the entry belongs to, who sent it and from which phone (set by the sheet from the login)
  ['userId', 'User ID'],
  ['sentBy', 'Sent by'],
  ['phoneId', 'Phone ID'],
];
// Everything but the two number columns is written as plain text, so a value that
// starts with "=" is stored as the words it is and never runs as a formula.
const ENTRY_NUMBER_FIELDS = ['batches', 'qty'];
const ENTRY_TEXT_FIELDS = ENTRY_COLS.map((c) => c[0]).filter((f) => ENTRY_NUMBER_FIELDS.indexOf(f) < 0);
const USE_HEADERS = ['Date', 'Type', 'Material', 'Qty', 'Unit', 'Product', 'Reason', 'Worker', 'Phone', 'Entry ID', 'Qty if nothing was lost'];
const USE_TEXT_COLS = [1, 2, 3, 5, 6, 7, 8, 9, 10]; // every column but the two amounts
const USE_ID_COL = USE_HEADERS.indexOf('Entry ID') + 1;
// One row per phone. Phones on 0.4.0 and later are found by Phone ID; older ones by name.
const PHONE_HEADERS = ['Phone', 'Last sync', 'Worker', 'App version', 'Phone ID', 'User ID', 'Role', 'Token', 'Logged in', 'Revoked'];
const PHONE_TEXT_COLS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
// People who may log in. PIN, Token and Invite code are stored scrambled (see hash_).
const USER_HEADERS = ['User ID', 'Name', 'Name (Hindi)', 'Role', 'PIN', 'Active', 'Wrong tries', 'Locked until', 'Invite code', 'Invite expires'];
const USER_TEXT_COLS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const MAX_PIN_TRIES = 5; // then that person waits LOCK_MINUTES
const LOCK_MINUTES = 15;
const INVITE_HOURS = 48;
const MAX_INVITE_FAILS = 10; // wrong invite codes per hour, from all phones together
const pinLength_ = (role) => (role === 'admin' ? 6 : 4);
// 'worker' is the production role (the app calls it Production). The Users tab may say Production too.
// 'inventory' sees and changes what is in stock. One person can have several, joined with +,
// always in this order: 'worker+sales+inventory' (the tab may say "Production, Sales"). An admin can do everything anyway.
function roleOf_(text) {
  const v = String(text || '').trim();
  if (/^admin/i.test(v)) return 'admin';
  const has = [['worker', /worker|product/i], ['sales', /\bsale/i], ['inventory', /inventory/i]].filter((x) => x[1].test(v)).map((x) => x[0]);
  return has.join('+') || 'worker';
}

// Whether someone may do the work of one role: 'worker' (production), 'sales' or 'inventory'.
function can_(user, role) {
  return user.role === 'admin' || user.role.split('+').indexOf(role) >= 0;
}

// The recipes and lists one phone needs, and nothing that hints at the rest of the app.
// Nobody but the admin gets names or warnings; recipes are only for production, raw
// materials for production and inventory, their alert levels only for inventory.
function configFor_(user) {
  const c = readConfig_();
  if (user && user.role === 'admin') return c;
  c.workers = [];
  c.warnings = [];
  const makes = !user || can_(user, 'worker');
  const counts = !!user && can_(user, 'inventory');
  if (!counts) c.materials.forEach((m) => (m.lowStock = 0));
  if (makes) return c;
  if (!counts) c.materials = [];
  c.products.forEach((p) => {
    p.recipe = {};
    p.batchNote = '';
    p.batchNote_hi = '';
  });
  return c;
}
// Actions only an admin's login may use. Everything else needs any login.
const ADMIN_ACTIONS = ['report', 'setLowStock', 'planning', 'savePlanning', 'saveProduct', 'deleteProduct', 'listPeople', 'savePerson', 'makeInvite', 'revokePhone', 'prices', 'savePrice', 'saveCustomer', 'deleteCustomer'];
const MATERIAL_HEADERS = ['Code', 'Name', 'Name (Hindi)', 'Unit', 'Container', 'Container (Hindi)', 'Container size', 'Color', 'Low stock alert'];
const LOW_STOCK_COL = 9; // Materials column with the alert level
const STOCK_HEADERS = ['Material', 'Unit', 'Counted since', 'Added', 'Removed', 'Used in batches', 'Wasted', 'Left', 'Alert below', 'Status', 'Updated'];
const FINISHED_HEADERS = ['Product', 'Left now (kg) - type here to correct', 'Counted since', 'Made', 'Added by hand', 'Sold', 'Spoiled', 'Removed by hand', 'Sold, but not in kg', 'Updated'];
const FINISHED_LEFT_COL = 2;
// Entries "Type" column for each kind of entry.
const TYPE_LABELS = { production: 'Production', waste: 'Waste', stockin: 'Stock in', stockout: 'Stock out' };
// Recipes: these columns are found by their header; every other header is a raw material code.
const RECIPE_FIXED = ['Product', 'Product (Hindi)', 'Batch note', 'Batch note (Hindi)', 'Category', 'Color'];
const CATEGORY_HEADERS = ['Category', 'Color'];
// One row per sale. Price and Amount are filled in by the sheet from the Prices and
// Customer Prices tabs when the sale is saved; phones never send or see them.
const SALE_HEADERS = ['Date', 'Time', 'Product', 'Qty', 'Unit', 'Customer', 'Note', 'Sold by', 'Phone', 'Status', 'Price', 'Amount', 'Entry ID', 'Created', 'Updated', 'User ID', 'Sent by', 'Phone ID'];
const SALE_TEXT_COLS = [1, 2, 3, 5, 6, 7, 8, 9, 10, 13, 14, 15, 16, 17, 18]; // every column but Qty, Price, Amount
const SALE_ID_COL = 13;
// Kind is Product or Material. Selling price and Cost are for one Unit.
const PRICE_HEADERS = ['Kind', 'Name', 'Unit', 'Selling price', 'Cost'];
const CUSTOMER_HEADERS = ['Customer'];
const CUSTOMER_PRICE_HEADERS = ['Customer', 'Product', 'Price'];

const SETTING_ROWS = [
  ['Report email', '', 'Who gets the daily email. Separate several addresses with commas. Empty = the owner of this sheet.'],
  ['Report hour', 20, 'Hour to send the daily email, 0 to 23 (20 = 8 pm). Uses this sheet\'s time zone (File > Settings).'],
  ['Secret key', '', 'The join code. Every phone sends it; without it a phone cannot even reach the login screen. Each person then logs in with their own PIN (Users tab).'],
  ['Old phones allowed until', '', 'Until this date, phones still on an app older than 0.4.0 may send batches and waste without logging in. Clear it once every phone shows 0.4.0 in the Phones tab.'],
  ['App name', '', 'Shown in the app and the email.'],
  ['Last report sent', '', 'Filled in automatically. Clear it to send today\'s email again.'],
  ['Last backup', '', 'Filled in automatically when the weekly backup email is sent.'],
  // Stock planning (admin app: Stock > Planning). Empty = the demo value in brackets.
  ['Planning: service level %', '', 'How often stock should last until a new order arrives (95). Higher = bigger safety stock.'],
  ['Planning: holding cost % a year', '', 'Cost of keeping stock for a year, as % of its cost: space, money tied up, spoilage (25).'],
  ['Planning: usage history days', '', 'How many past days of use the averages are taken from (60).'],
  ['Planning: lead time days', '', 'Days from ordering to delivery, for materials with no lead time of their own (7).'],
  ['Planning: order cost', '', 'Cost of placing one order: delivery, paperwork (500).'],
  ['Planning: cost per unit', '', 'Cost of 1 kg (or unit) of a material that has no Cost in the Prices tab (100).'],
];
// Settings row for each planning value, and the Materials columns for each material's own.
const PLAN_SETTING_NAMES = {
  serviceLevel: 'Planning: service level %',
  holdingPct: 'Planning: holding cost % a year',
  historyDays: 'Planning: usage history days',
  leadTime: 'Planning: lead time days',
  orderCost: 'Planning: order cost',
  unitCost: 'Planning: cost per unit',
};
const PLAN_MATERIAL_COLS = { leadTime: 'Lead time (days)', orderCost: 'Order cost' };


// ---------------- helpers ----------------

function getSS_() {
  let ss = null;
  try {
    ss = SpreadsheetApp.getActiveSpreadsheet();
  } catch (e) {
    ss = null;
  }
  if (!ss) {
    const id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
    if (id) ss = SpreadsheetApp.openById(id);
  }
  if (!ss) throw new Error('Run "setup" first.');
  return ss;
}

function tz_() {
  return getSS_().getSpreadsheetTimeZone();
}

function todayText_() {
  return Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd');
}

function nowText_() {
  return Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd HH:mm');
}

function str_(v) {
  if (v == null) return '';
  if (Object.prototype.toString.call(v) === '[object Date]') return Utilities.formatDate(v, tz_(), 'yyyy-MM-dd');
  return String(v).trim();
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function ensureSheet_(ss, name, headers) {
  const sh = ss.getSheetByName(name) || ss.insertSheet(name);
  if (headers && sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold').setBackground('#e2e8f0');
    sh.setFrozenRows(1);
  }
  return sh;
}

function checkHeaders_(sh, headers) {
  const got = sh.getRange(1, 1, 1, headers.length).getValues()[0].map(String);
  for (let i = 0; i < headers.length; i++) {
    if (got[i] !== headers[i]) throw new Error('sheet-columns-changed: "' + sh.getName() + '" column ' + (i + 1) + ' should be "' + headers[i] + '"');
  }
}

// Writes rows, keeping the given columns as plain text so Sheets doesn't turn them into dates.
function writeRows_(sh, startRow, rows, textCols) {
  if (!rows.length) return;
  textCols.forEach((c) => sh.getRange(startRow, c, rows.length, 1).setNumberFormat('@'));
  sh.getRange(startRow, 1, rows.length, rows[0].length).setValues(rows);
}

// Columns added in later versions go at the end; older sheets get their header filled in.
function addEntryHeaders_(sh) {
  if (sh.getLastRow() < 1) return;
  const heads = sh.getRange(1, 1, 1, ENTRY_COLS.length).getValues()[0];
  for (let i = 0; i < ENTRY_COLS.length; i++) {
    if (str_(heads[i])) continue;
    if (i > 0 && !str_(heads[i - 1])) return; // something else is wrong; let checkHeaders_ report it
    sh.getRange(1, i + 1).setValue(ENTRY_COLS[i][1]).setFontWeight('bold').setBackground('#e2e8f0');
    heads[i] = ENTRY_COLS[i][1];
  }
}

// Fills in column headings added in later versions, at the end of an older tab.
function addMissingHeaders_(sh, headers) {
  if (!sh || sh.getLastRow() < 1) return;
  const heads = sh.getRange(1, 1, 1, headers.length).getValues()[0];
  for (let i = 0; i < headers.length; i++) {
    if (str_(heads[i])) continue;
    sh.getRange(1, i + 1).setValue(headers[i]).setFontWeight('bold').setBackground('#e2e8f0');
  }
}

function colOf_(field) {
  for (let i = 0; i < ENTRY_COLS.length; i++) if (ENTRY_COLS[i][0] === field) return i + 1;
  throw new Error('unknown column ' + field);
}

// Finds an owner-edited tab's columns by their heading, so inserting a column
// (a supplier, a price) doesn't shift what every phone reads. A heading that
// isn't there falls back to the place it used to be.
function headerMap_(sh, headers) {
  const head = sh.getRange(1, 1, 1, Math.max(headers.length, sh.getLastColumn())).getValues()[0].map(str_);
  const at = {};
  headers.forEach((name, i) => {
    const j = head.indexOf(name);
    at[name] = j >= 0 ? j : i;
  });
  return at;
}

// ---------------- settings & config ----------------

function readSettings_() {
  const sh = getSS_().getSheetByName(TAB.settings);
  const map = {};
  if (sh && sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach((r) => {
      map[String(r[0]).trim()] = r[1];
    });
  }
  let hour = parseInt(map['Report hour'], 10);
  if (!(hour >= 0 && hour <= 23)) hour = 20;
  return {
    email: str_(map['Report email']),
    hour,
    key: str_(map['Secret key']),
    oldPhonesUntil: str_(map['Old phones allowed until']),
    appName: str_(map['App name']) || 'Prism',
    lastSent: str_(map['Last report sent']),
    lastBackup: str_(map['Last backup']),
  };
}

function setSetting_(name, value) {
  const sh = getSS_().getSheetByName(TAB.settings);
  const names = sh.getRange(1, 1, sh.getLastRow(), 1).getValues();
  for (let i = 0; i < names.length; i++) {
    if (String(names[i][0]).trim() === name) {
      const cell = sh.getRange(i + 1, 2);
      cell.setNumberFormat('@');
      cell.setValue(value);
      return;
    }
  }
  writeRows_(sh, sh.getLastRow() + 1, [[name, value, '']], [2]);
}

function readConfig_() {
  const ss = getSS_();
  const s = readSettings_();
  const warnings = [];
  const num = (v) => (v === '' || v == null ? 0 : Number(v));

  const materials = [];
  const mSh = ss.getSheetByName(TAB.materials);
  if (mSh && mSh.getLastRow() > 1) {
    const width = Math.max(MATERIAL_HEADERS.length, mSh.getLastColumn());
    const at = headerMap_(mSh, MATERIAL_HEADERS);
    const head = mSh.getRange(1, 1, 1, width).getValues()[0].map(str_);
    MATERIAL_HEADERS.forEach((name) => {
      // The alert column is added later on sheets made before stock tracking.
      if (name !== 'Low stock alert' && head.indexOf(name) < 0) warnings.push('Materials: the "' + name + '" column heading is missing or renamed.');
    });
    const cell = (r, name) => (at[name] < r.length ? r[at[name]] : '');
    mSh.getRange(2, 1, mSh.getLastRow() - 1, width).getValues().forEach((r) => {
      const code = str_(cell(r, 'Code'));
      if (!code) return;
      const size = num(cell(r, 'Container size'));
      const color = str_(cell(r, 'Color'));
      const rawLow = cell(r, 'Low stock alert');
      const low = rawLow === '' || rawLow == null ? 0 : Number(rawLow);
      if (isNaN(low) || low < 0) warnings.push('Materials "' + code + '": low stock alert "' + rawLow + '" is not a number.');
      if (color && !cleanColor(color)) warnings.push('Materials "' + code + '": color "' + color + '" should look like #00F5A0.');
      materials.push({
        code,
        name: str_(cell(r, 'Name')) || code,
        name_hi: str_(cell(r, 'Name (Hindi)')),
        unit: str_(cell(r, 'Unit')) || 'kg',
        color: cleanColor(color),
        lowStock: low > 0 ? low : 0,
        containers: size > 0 ? [{ name: str_(cell(r, 'Container')) || 'Container', name_hi: str_(cell(r, 'Container (Hindi)')), size }] : [],
      });
    });
  }
  const known = {};
  materials.forEach((m) => (known[m.code] = true));

  const products = [];
  const rSh = ss.getSheetByName(TAB.recipes);
  if (rSh && rSh.getLastRow() > 1) {
    const data = rSh.getDataRange().getValues();
    const head = data[0].map((v) => str_(v));
    const at = {};
    head.forEach((hd, j) => {
      if (RECIPE_FIXED.indexOf(hd) >= 0 && !(hd in at)) at[hd] = j;
    });
    const col = (row, hd) => (hd in at ? row[at[hd]] : '');
    const codeCols = [];
    head.forEach((code, j) => {
      if (!code || RECIPE_FIXED.indexOf(code) >= 0) return;
      if (!known[code]) warnings.push('Recipes column "' + code + '" is not in the Materials tab.');
      codeCols.push(j);
    });
    const seen = {};
    for (let i = 1; i < data.length; i++) {
      const row = data[i];
      const name = str_(col(row, 'Product'));
      if (!name) continue;
      if (seen[name]) warnings.push('Product "' + name + '" is listed twice (row ' + (i + 1) + ').');
      seen[name] = true;
      const recipe = {};
      codeCols.forEach((j) => {
        const code = head[j];
        if (row[j] === '' || row[j] == null) return;
        const v = Number(row[j]);
        if (isNaN(v) || v < 0) warnings.push('Recipes row ' + (i + 1) + ' (' + name + '), ' + code + ': "' + row[j] + '" is not a number.');
        else if (v > 0) recipe[code] = v;
      });
      if (!Object.keys(recipe).length) warnings.push('Product "' + name + '" has no amounts in the Recipes tab.');
      const color = str_(col(row, 'Color'));
      if (color && !cleanColor(color)) warnings.push('Recipes "' + name + '": color "' + color + '" should look like #00F5A0.');
      products.push({
        name,
        name_hi: str_(col(row, 'Product (Hindi)')),
        batchNote: str_(col(row, 'Batch note')),
        batchNote_hi: str_(col(row, 'Batch note (Hindi)')),
        category: str_(col(row, 'Category')),
        color: cleanColor(color),
        recipe,
      });
    }
  }

  // Names of the active workers, for the reports. Logins come from readUsers_.
  let workers = [];
  const wSh = ss.getSheetByName(TAB.workers);
  if (ss.getSheetByName(TAB.users)) {
    workers = readUsers_().filter((u) => u.active && u.role !== 'admin' && can_(u, 'worker')).map((u) => u.name);
  } else if (wSh && wSh.getLastRow() > 1) {
    wSh.getRange(2, 1, wSh.getLastRow() - 1, 1).getValues().forEach((r) => {
      const n = str_(r[0]);
      if (n) workers.push(n);
    });
  }
  const categoryColors = {};
  const cSh = ss.getSheetByName(TAB.categories);
  if (cSh && cSh.getLastRow() > 1) {
    cSh.getRange(2, 1, cSh.getLastRow() - 1, 2).getValues().forEach((r) => {
      const name = str_(r[0]);
      const color = str_(r[1]);
      if (!name) return;
      if (cleanColor(color)) categoryColors[name] = cleanColor(color);
      else if (color) warnings.push('Categories "' + name + '": color "' + color + '" should look like #00F5A0.');
    });
  }
  return { appName: s.appName, categoryColors, materials, products, workers, warnings };
}

// ---------------- entries ----------------

// A phone's own clock can be wrong, and the app can only ever record today or
// yesterday. A date far outside that is treated like a broken one: the sheet's
// own today, so the entry still lands somewhere the owner will see it.
function safeDate_(value) {
  const text = String(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return todayText_();
  const today = todayText_();
  return text > addDays(today, 2) || text < addDays(today, -400) ? today : text;
}

function cleanEntry_(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').slice(0, 64);
  if (!id) return null;
  const type = raw.type === 'waste' || raw.type === 'stock' ? raw.type : 'production';
  const date = safeDate_(raw.date);
  const s = (v, max) => String(v == null ? '' : v).slice(0, max || 200);
  // Amounts are never negative: a negative waste would ADD to stock.
  const n = (v) => (v === '' || v == null || isNaN(Number(v)) ? '' : Math.max(0, Number(v)));
  const lines = (Array.isArray(raw.lines) ? raw.lines : [])
    .filter((l) => l && l.material)
    .slice(0, 50)
    .map((l) => {
      const x = { material: s(l.material, 20), qty: Math.max(0, Number(l.qty) || 0), unit: s(l.unit, 10) };
      if (n(l.ideal) !== '') x.ideal = Math.min(x.qty, n(l.ideal)); // the recipe alone, without what is lost while making
      return x;
    });
  return {
    id,
    type,
    date,
    time: s(raw.time, 5),
    product: s(raw.product, 120),
    batches: n(raw.batches),
    material: s(raw.material, 20),
    qty: n(raw.qty),
    unit: s(raw.unit, 10),
    entered: s(raw.entered, 80),
    reason: type === 'waste' ? s(raw.reason, 20) : '',
    move: type === 'stock' ? (raw.move === 'out' ? 'out' : 'in') : '',
    madeBefore: type === 'waste' && !raw.material && raw.madeBefore === true,
    note: s(raw.note, 300),
    worker: s(raw.worker, 60),
    phone: s(raw.phone, 60),
    userId: s(raw.userId, 20),
    status: raw.status === 'deleted' ? 'deleted' : 'ok',
    createdAt: s(raw.createdAt, 30),
    updatedAt: s(raw.updatedAt, 30),
    lines,
  };
}

function typeLabel_(e) {
  if (e.type === 'stock') return e.move === 'out' ? TYPE_LABELS.stockout : TYPE_LABELS.stockin;
  return e.type === 'waste' ? TYPE_LABELS.waste : TYPE_LABELS.production;
}

// The phones work the raw material out from one number: the batch count, or the
// quantity for a raw material. Storing that number beside the lines lets the sheet
// follow an owner who corrects Batches or Qty by hand in the Entries tab.
function linesBasis_(type, material, batches, qty) {
  if (type === 'production' || (type === 'waste' && !material)) return Number(batches) || 0;
  return Number(qty) || 0;
}

function linesToJson_(e) {
  return JSON.stringify({ n: linesBasis_(e.type, e.material, e.batches, e.qty), l: e.lines });
}

// Reads both shapes: the plain list written by earlier versions, and { n, l }, whose
// amounts are scaled when Batches / Qty has been edited in the sheet since.
function linesFromJson_(text, basis) {
  let raw;
  try {
    raw = JSON.parse(String(text || '[]'));
  } catch (err) {
    return [];
  }
  if (Array.isArray(raw)) return raw; // written before this version: an edit cannot be followed
  const lines = Array.isArray(raw.l) ? raw.l : [];
  const was = Number(raw.n) || 0;
  if (!(was > 0) || !(basis > 0) || basis === was) return lines;
  const factor = basis / was;
  return lines.map(function (l) {
    const x = { material: l.material, qty: round3((Number(l.qty) || 0) * factor), unit: l.unit };
    if (l.ideal != null) x.ideal = round3((Number(l.ideal) || 0) * factor);
    return x;
  });
}

function entryToRow_(e) {
  const v = {
    date: e.date,
    time: e.time,
    type: typeLabel_(e),
    product: e.product,
    batches: e.batches,
    material: e.material,
    qty: e.qty,
    unit: e.unit,
    entered: e.entered,
    reason: e.type === 'waste' ? reasonByKey(e.reason).en : '',
    note: e.note,
    worker: e.worker,
    phone: e.phone,
    status: e.status === 'deleted' ? 'DELETED' : 'OK',
    rawText: lineText(e.lines),
    id: e.id,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
    linesJson: linesToJson_(e),
    madeBefore: e.madeBefore ? 'Yes' : '',
    userId: e.userId,
    sentBy: e.sentBy,
    phoneId: e.phoneId,
  };
  return ENTRY_COLS.map((c) => (v[c[0]] == null ? '' : v[c[0]]));
}

function rowToEntry_(r) {
  const get = (field) => r[colOf_(field) - 1];
  const label = String(get('type')).trim().toLowerCase();
  const type = label === 'waste' ? 'waste' : label.indexOf('stock') === 0 ? 'stock' : 'production';
  const num = (v) => (v === '' || v == null ? null : Number(v));
  const batches = num(get('batches'));
  const qty = num(get('qty'));
  const material = str_(get('material'));
  const lines = linesFromJson_(get('linesJson'), linesBasis_(type, material, batches, qty));
  return {
    id: str_(get('id')),
    date: str_(get('date')),
    time: str_(get('time')),
    type,
    product: str_(get('product')),
    batches,
    material,
    qty,
    unit: str_(get('unit')),
    entered: str_(get('entered')),
    reason: type === 'waste' ? reasonKeyFromLabel(get('reason')) : '',
    move: type === 'stock' ? (label === 'stock out' ? 'out' : 'in') : '',
    madeBefore: type === 'waste' && /^y/i.test(str_(get('madeBefore'))),
    note: str_(get('note')),
    worker: str_(get('worker')),
    phone: str_(get('phone')),
    userId: str_(get('userId')),
    status: String(get('status')).toUpperCase() === 'DELETED' ? 'deleted' : 'ok',
    lines,
  };
}

function useRowsFor_(e) {
  if (e.status !== 'ok' || !wasteUsesRaw(e)) return [];
  const type = typeLabel_(e);
  const reason = e.type === 'waste' ? reasonByKey(e.reason).en : '';
  return e.lines.map((l) => [e.date, type, l.material, l.qty, l.unit, e.product, reason, e.worker, e.phone, e.id, l.ideal == null ? '' : l.ideal]);
}

// Why the sheet refuses one entry ('' = it may be saved).
//   who = { user, phone } from the login, or null for a phone older than 0.4.0.
//   found = what the sheet already holds for this Entry ID, or null.
function refuseEntry_(e, found, who, today) {
  if (!who) {
    // Old phones may only add and fix their own batches and waste, for a short while.
    if (e.type === 'stock' || (found && (found.type === 'stock' || found.userId))) return 'login-needed';
    return '';
  }
  if (who.user.role === 'admin') return '';
  // Stock needs the inventory role, sales the sales role, batches and waste the production role.
  // Both what is sent and what the sheet already holds count, so an entry can't change its kind.
  const kinds = [e.type].concat(found ? [found.type] : []);
  const isStock = kinds.indexOf('stock') >= 0;
  if (isStock && (!can_(who.user, 'inventory') || kinds.some((k) => k !== 'stock'))) return 'admin-only';
  if (!isStock && !can_(who.user, kinds.indexOf('sale') >= 0 ? 'sales' : 'worker')) return 'wrong-role';
  if (!found) return '';
  const mine = found.userId ? found.userId === who.user.id : found.worker === who.user.name;
  if (!mine) return 'not-yours';
  // A worker may change or delete what they recorded today; older ones only the admin.
  if (found.date !== today && createdDay_(found.createdAt) !== today) return 'too-old';
  return '';
}

function createdDay_(iso) {
  const d = new Date(String(iso || ''));
  return isNaN(d.getTime()) ? '' : Utilities.formatDate(d, tz_(), 'yyyy-MM-dd');
}

// The sheet, not the phone, says whose entry it is.
function stampEntry_(e, found, who, users) {
  if (!who) {
    e.userId = '';
    e.sentBy = '';
    e.phoneId = '';
    return;
  }
  if (who.user.role === 'admin') {
    // An admin can send entries left on a worker's phone: they keep that worker's name.
    const ownerId = e.userId || (found && found.userId);
    const owner = ownerId ? users.filter((u) => u.id === ownerId)[0] : users.filter((u) => u.name === e.worker)[0];
    e.userId = owner ? owner.id : who.user.id;
    e.worker = owner ? owner.name : e.worker || who.user.name;
  } else {
    e.userId = who.user.id;
    e.worker = who.user.name;
  }
  e.sentBy = who.user.name;
  e.phoneId = who.phone.phoneId;
}

function upsertEntries_(rawEntries, who) {
  const ss = getSS_();
  const sh = ss.getSheetByName(TAB.entries);
  const useSh = ss.getSheetByName(TAB.use);
  addEntryHeaders_(sh);
  checkHeaders_(sh, ENTRY_COLS.map((c) => c[1]));
  addMissingHeaders_(useSh, USE_HEADERS);
  checkHeaders_(useSh, USE_HEADERS);

  // Newest version of each entry in this batch.
  const incoming = {};
  rawEntries.forEach((raw) => {
    const e = cleanEntry_(raw);
    if (e && (!incoming[e.id] || incoming[e.id].updatedAt <= e.updatedAt)) incoming[e.id] = e;
  });

  const last = sh.getLastRow();
  const existing = {};
  if (last >= 2) {
    const col = (f) => sh.getRange(2, colOf_(f), last - 1, 1).getValues();
    const ids = col('id');
    const upds = col('updatedAt');
    const types = col('type');
    const owners = col('userId');
    const names = col('worker');
    const dates = col('date');
    const made = col('createdAt');
    for (let i = 0; i < ids.length; i++) {
      const id = String(ids[i][0]);
      if (!id) continue;
      existing[id] = {
        row: i + 2,
        updatedAt: String(upds[i][0]),
        type: String(types[i][0]).toLowerCase().indexOf('stock') === 0 ? 'stock' : 'other',
        userId: str_(owners[i][0]),
        worker: str_(names[i][0]),
        date: str_(dates[i][0]),
        createdAt: str_(made[i][0]),
      };
    }
  }

  const users = who ? readUsers_() : [];
  const today = todayText_();
  const textCols = ENTRY_TEXT_FIELDS.map(colOf_);
  const saved = [];
  const rejected = [];
  const toAppend = [];
  const replacedIds = {};
  let useRows = [];
  Object.keys(incoming).forEach((id) => {
    const e = incoming[id];
    const found = existing[id];
    if (found && found.updatedAt && found.updatedAt >= e.updatedAt) {
      saved.push(id); // already have this or newer
      return;
    }
    const why = refuseEntry_(e, found, who, today);
    if (why) {
      rejected.push({ id, error: why });
      return;
    }
    saved.push(id);
    stampEntry_(e, found, who, users);
    const row = entryToRow_(e);
    if (found) {
      writeRows_(sh, found.row, [row], textCols);
      replacedIds[id] = true;
    } else {
      toAppend.push(row);
    }
    useRows = useRows.concat(useRowsFor_(e));
  });
  writeRows_(sh, sh.getLastRow() + 1, toAppend, textCols);

  // Material Use: drop old rows of changed entries, then add the new ones.
  if (Object.keys(replacedIds).length && useSh.getLastRow() >= 2) {
    const ids = useSh.getRange(2, USE_ID_COL, useSh.getLastRow() - 1, 1).getValues();
    for (let i = ids.length - 1; i >= 0; i--) {
      if (replacedIds[String(ids[i][0])]) useSh.deleteRow(i + 2);
    }
  }
  writeRows_(useSh, useSh.getLastRow() + 1, useRows, USE_TEXT_COLS);
  return { saved, rejected };
}

function readAllEntries_() {
  const sh = getSS_().getSheetByName(TAB.entries);
  if (!sh || sh.getLastRow() < 2) return [];
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, ENTRY_COLS.length).getValues();
  return rows.map(rowToEntry_).filter((e) => e.id);
}

function readEntries_(monthKey, all) {
  return (all || readAllEntries_()).filter((e) => e.date.slice(0, 7) === monthKey);
}

// ---------------- stock ----------------

// Colors filled in the same way as on the phones.
function stockFor_(all, config, day) {
  return computeStock(all, normalizeConfig(config), day);
}

function stockNow_(all, config) {
  return stockFor_(all || readAllEntries_(), config || readConfig_(), todayText_());
}

// Writes the Stock tab: one row per raw material, refreshed after every sync.
function writeStockTab_(stock) {
  const ss = getSS_();
  const sh = ensureSheet_(ss, TAB.stock, STOCK_HEADERS);
  const stamp = nowText_();
  const rows = stock.map((r) => [
    r.code,
    r.unit,
    r.since || 'not counted yet',
    r.tracked ? r.added : '',
    r.tracked ? r.removed : '',
    r.tracked ? r.used : '',
    r.tracked ? r.wasted : '',
    r.tracked ? r.left : '',
    r.lowStock || '',
    !r.tracked ? '' : r.low ? 'LOW' : 'OK',
    stamp,
  ]);
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, STOCK_HEADERS.length).clearContent();
  writeRows_(sh, 2, rows, [1, 2, 3, 10, 11]); // every column but the numbers
}

// Kg left of every finished product, from the batches, sales and stock entries so far.
function finishedNow_(all, config) {
  const sales = tabRows_('sales', SALE_HEADERS).map((r) => ({
    type: 'sale',
    date: str_(r[0]),
    time: str_(r[1]),
    product: str_(r[2]),
    qty: Number(r[3]) || 0,
    unit: str_(r[4]),
    status: str_(r[9]).toUpperCase() === 'DELETED' ? 'deleted' : 'ok',
  }));
  return computeFinished((all || readAllEntries_()).concat(sales), normalizeConfig(config || readConfig_()));
}

// Writes the Finished Stock tab: one row per product. "Left now" may be typed over by
// hand; onEdit turns that into a new count, so the next refresh keeps it.
function writeFinishedTab_(finished) {
  const sh = ensureSheet_(getSS_(), TAB.finished, FINISHED_HEADERS);
  checkHeaders_(sh, FINISHED_HEADERS);
  const stamp = nowText_();
  const rows = finished.map((r) => [
    r.name,
    r.left,
    (r.since || '').slice(0, 16),
    r.made,
    r.added,
    r.sold,
    r.spoiled,
    r.removed,
    Object.keys(r.other).map((u) => r.other[u] + ' ' + u).join(', '),
    stamp,
  ]);
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, FINISHED_HEADERS.length).clearContent();
  writeRows_(sh, 2, rows, [1, 3, 9, 10]);
  if (rows.length) sh.getRange(2, FINISHED_LEFT_COL, rows.length, 1).setBackground('#fef9c3').setFontWeight('bold');
}

// Never stops what it follows (saving entries, sales or a recipe).
function refreshFinished_(all, config) {
  try {
    writeFinishedTab_(finishedNow_(all, config));
  } catch (err) {
    Logger.log('Finished Stock tab not refreshed: ' + err);
  }
}

// After a recipe is saved or deleted: its product appears, leaves, or has another batch size.
function andFinished_(out) {
  if (out && out.ok) refreshFinished_();
  return out;
}

// Google runs this by itself after someone edits the sheet by hand (never after the
// script's own changes). It may not email or open other files, and doesn't need to.
function onEdit(e) {
  if (!e || !e.range) return;
  const sh = e.range.getSheet();
  const name = sh.getName();
  if (name === TAB.finished) {
    const from = e.range.getColumn();
    const typed = from <= FINISHED_LEFT_COL && from + e.range.getNumColumns() > FINISHED_LEFT_COL;
    const done = withLock_(() => (typed ? saveTypedCounts_(sh, e.range.getRow(), e.range.getNumRows()) : { saved: [], bad: [] }));
    if (done.error) {
      getSS_().toast('The sheet was busy. Please type the number again.', 'Not saved', 10);
      return;
    }
    withLock_(() => refreshFinished_());
    if (done.bad.length) getSS_().toast('Type only the kg, such as 250 (0 is fine): ' + done.bad.join(', '), 'Not changed', 10);
    else if (done.saved.length) getSS_().toast(done.saved.join(', '), 'New count saved', 6);
    else getSS_().toast('Only the yellow column can be changed here.', 'Not changed', 6);
  } else if (name === TAB.entries || name === TAB.sales || name === TAB.recipes) {
    withLock_(() => refreshFinished_());
  }
}

// Numbers typed in "Left now": each becomes an "Opening count" entry, so counting starts
// again from it and Entries shows when it was changed. The seconds in the time keep what
// was recorded earlier in the same minute out of the new count.
function saveTypedCounts_(sh, row, count) {
  const saved = [];
  const bad = [];
  checkHeaders_(sh, FINISHED_HEADERS);
  const entries = getSS_().getSheetByName(TAB.entries);
  addEntryHeaders_(entries);
  checkHeaders_(entries, ENTRY_COLS.map((c) => c[1]));
  const products = readConfig_().products.map((p) => p.name);
  const now = new Date();
  const iso = now.toISOString();
  const add = [];
  for (let r = Math.max(2, row); r < row + count; r++) {
    const cells = sh.getRange(r, 1, 1, FINISHED_LEFT_COL).getValues()[0];
    const product = str_(cells[0]);
    if (products.indexOf(product) < 0) continue;
    const m = /^(\d+(?:\.\d+)?)\s*(?:kgs?)?$/i.exec(str_(cells[1]).replace(/,/g, ''));
    if (!m) {
      bad.push(product);
      continue;
    }
    const qty = round3(Number(m[1]));
    add.push(entryToRow_({
      id: 'count-' + Utilities.getUuid(),
      date: todayText_(),
      time: Utilities.formatDate(now, tz_(), 'HH:mm:ss'),
      type: 'stock',
      move: 'in',
      product,
      qty,
      unit: 'kg',
      entered: 'Opening count',
      note: 'Typed in the Finished Stock tab',
      worker: 'Google Sheet',
      status: 'ok',
      createdAt: iso,
      updatedAt: iso,
      lines: [],
    }));
    saved.push(product + ' ' + qty + ' kg');
  }
  writeRows_(entries, entries.getLastRow() + 1, add, ENTRY_TEXT_FIELDS.map(colOf_));
  return { saved, bad };
}

// Refreshes the Stock tab and emails once when a material falls below its alert
// level. It emails again only after that material has been back above it.
function checkStock_(all) {
  const config = readConfig_();
  const stock = stockNow_(all, config);
  writeStockTab_(stock);
  refreshFinished_(all, config);
  const props = PropertiesService.getScriptProperties();
  let alerted = {};
  try {
    alerted = JSON.parse(props.getProperty('LOW_ALERTED') || '{}') || {};
  } catch (e) {
    alerted = {};
  }
  const low = lowStockRows(stock);
  const fresh = low.filter((r) => !alerted[r.code]);
  const next = {};
  low.forEach((r) => (next[r.code] = true));
  if (fresh.length) {
    const s = readSettings_();
    MailApp.sendEmail({
      to: s.email || Session.getEffectiveUser().getEmail(),
      subject: config.appName + ': low stock – ' + fresh.map((r) => r.code).join(', '),
      htmlBody: renderLowStockHtml(low, config.appName, getSS_().getUrl()),
      body: renderLowStockText(low, config.appName),
      name: config.appName + ' tracker',
    });
  }
  props.setProperty('LOW_ALERTED', JSON.stringify(next));
  return { stock, emailed: fresh.map((r) => r.code) };
}

// ---------------- stock planning ----------------
// Days left, reorder point and order size for each raw material (admin only).
// Lead time and order cost can be set per material (Materials tab, columns added
// at the end when first saved); cost per unit comes from the Prices tab.

function readPlanSettings_() {
  const sh = getSS_().getSheetByName(TAB.settings);
  const map = {};
  if (sh && sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach((r) => (map[String(r[0]).trim()] = r[1]));
  const out = {};
  Object.keys(PLAN_SETTING_NAMES).forEach((k) => (out[k] = str_(map[PLAN_SETTING_NAMES[k]])));
  return out;
}

function planMaterialCols_(sh) {
  const head = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].map(str_);
  const at = {};
  Object.keys(PLAN_MATERIAL_COLS).forEach((k) => {
    const j = head.indexOf(PLAN_MATERIAL_COLS[k]);
    if (j >= 0) at[k] = j + 1;
  });
  return at;
}

function readPlanMaterials_() {
  const out = {};
  const sh = getSS_().getSheetByName(TAB.materials);
  if (!sh || sh.getLastRow() < 2) return out;
  const cols = planMaterialCols_(sh);
  const at = headerMap_(sh, MATERIAL_HEADERS);
  const data = sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getValues();
  const prices = readPrices_().material;
  data.forEach((r) => {
    const code = str_(r[at.Code]);
    if (!code) return;
    out[code] = {
      leadTime: cols.leadTime ? str_(r[cols.leadTime - 1]) : '',
      orderCost: cols.orderCost ? str_(r[cols.orderCost - 1]) : '',
      unitCost: prices[code] && prices[code].cost !== '' ? prices[code].cost : '',
    };
  });
  return out;
}

function plan_(all, stock) {
  const own = readPlanMaterials_();
  const plan = planStock(stock, all, todayText_(), readPlanSettings_(), own);
  plan.own = own; // what is typed in, so the app can show it in its fields
  plan.raw = readPlanSettings_();
  return plan;
}

// The admin app saves planning values. { global: { serviceLevel, ... } } and/or
// { material, leadTime, orderCost }. '' clears a value (back to the default).
function savePlanning_(req) {
  const num = (v) => {
    if (v === '' || v == null) return '';
    const n = Number(v);
    return isNaN(n) || n < 0 ? null : Math.round(n * 1000) / 1000;
  };
  if (req.global && typeof req.global === 'object') {
    for (const k of Object.keys(PLAN_SETTING_NAMES)) {
      if (!(k in req.global)) continue;
      const v = num(req.global[k]);
      if (v === null || (k === 'serviceLevel' && v !== '' && (v < 50 || v >= 100))) return { ok: false, error: 'bad-number' };
      setSetting_(PLAN_SETTING_NAMES[k], v === '' ? '' : String(v));
    }
  }
  if (req.material) {
    const code = String(req.material).trim();
    const sh = getSS_().getSheetByName(TAB.materials);
    const last = sh ? sh.getLastRow() : 0;
    if (last < 2) return { ok: false, error: 'unknown-material' };
    const at = headerMap_(sh, MATERIAL_HEADERS);
    const codes = sh.getRange(2, at.Code + 1, last - 1, 1).getValues();
    let row = 0;
    for (let i = 0; i < codes.length; i++) if (str_(codes[i][0]) === code) row = i + 2;
    if (!row) return { ok: false, error: 'unknown-material' };
    for (const k of Object.keys(PLAN_MATERIAL_COLS)) {
      if (!(k in req)) continue;
      const v = num(req[k]);
      if (v === null) return { ok: false, error: 'bad-number' };
      let col = planMaterialCols_(sh)[k];
      if (!col) {
        col = sh.getLastColumn() + 1;
        sh.getRange(1, col).setValue(PLAN_MATERIAL_COLS[k]).setFontWeight('bold').setBackground('#e2e8f0');
      }
      sh.getRange(row, col).setValue(v);
    }
  }
  return planningAnswer_();
}

// What the admin's Planning screens get: stock now, the plan (days left, reorder
// points), next month's forecast and what waste cost. All worked out here from every
// entry, so the admin's phone needs only the answers.
function planningAnswer_() {
  const all = readAllEntries_();
  const config = readConfig_();
  const stock = stockNow_(all, config);
  const today = todayText_();
  const plan = plan_(all, stock);
  const forecast = forecastNeeds(all, config, stock, plan, today, { weeks: 8, horizon: 30 });
  return {
    ok: true,
    today,
    config,
    stock,
    plan,
    forecast,
    losses: wasteLosses(all, config, plan, today),
    alerts: spotAlerts(all, stock, plan, forecast, today),
  };
}

// The admin app sets a material's alert level (empty = no alert).
function setLowStock_(req) {
  const code = String(req.material || '').trim();
  const raw = req.value === '' || req.value == null ? '' : Number(req.value);
  if (raw !== '' && (isNaN(raw) || raw < 0)) return { ok: false, error: 'bad-number' };
  const sh = getSS_().getSheetByName(TAB.materials);
  const last = sh ? sh.getLastRow() : 0;
  if (last < 2) return { ok: false, error: 'unknown-material' };
  const at = headerMap_(sh, MATERIAL_HEADERS);
  const codes = sh.getRange(2, at.Code + 1, last - 1, 1).getValues();
  for (let i = 0; i < codes.length; i++) {
    if (str_(codes[i][0]) === code) {
      ensureLowStockHeader_(sh);
      sh.getRange(i + 2, lowStockCol_(sh)).setValue(raw === 0 ? '' : raw);
      return { ok: true, config: readConfig_() };
    }
  }
  return { ok: false, error: 'unknown-material' };
}

// Where the alert level lives now, which is not column 9 once a column was inserted.
function lowStockCol_(sh) {
  return headerMap_(sh, MATERIAL_HEADERS)[MATERIAL_HEADERS[LOW_STOCK_COL - 1]] + 1;
}

// Sheets made before stock tracking have no alert column yet.
function ensureLowStockHeader_(sh) {
  if (lowStockCol_(sh) !== LOW_STOCK_COL) return; // it exists, just somewhere else
  const cell = sh.getRange(1, LOW_STOCK_COL);
  if (!str_(cell.getValue())) cell.setValue(MATERIAL_HEADERS[LOW_STOCK_COL - 1]).setFontWeight('bold').setBackground('#e2e8f0');
}

// ---------------- recipes (from the admin app) ----------------
// The Recipes tab stays editable by hand in the sheet; these two let the admin app
// do the same from a phone. Entries already recorded keep the amounts they were
// recorded with, because each entry stores its own raw material lines.

function recipeHeader_(sh) {
  return sh.getRange(1, 1, 1, Math.max(RECIPE_FIXED.length, sh.getLastColumn())).getValues()[0].map(str_);
}

// Row number of a product (0 = not there), matched without worrying about capitals.
function recipeRowOf_(sh, head, name) {
  const nameCol = head.indexOf('Product');
  if (nameCol < 0 || sh.getLastRow() < 2) return 0;
  const names = sh.getRange(2, nameCol + 1, sh.getLastRow() - 1, 1).getValues();
  const want = String(name).toLowerCase();
  for (let i = 0; i < names.length; i++) {
    if (str_(names[i][0]).toLowerCase() === want) return i + 2;
  }
  return 0;
}

function saveProduct_(req) {
  const name = String(req.name == null ? '' : req.name).trim().slice(0, 120);
  if (!name) return { ok: false, error: 'no-name' };
  const recipe = req.recipe && typeof req.recipe === 'object' ? req.recipe : {};
  const codes = Object.keys(recipe).filter((c) => str_(c));
  let any = false;
  for (let i = 0; i < codes.length; i++) {
    const v = Number(recipe[codes[i]]);
    if (isNaN(v) || v < 0) return { ok: false, error: 'bad-amount' };
    if (v > 0) any = true;
  }
  if (!any) return { ok: false, error: 'no-amounts' };

  const sh = getSS_().getSheetByName(TAB.recipes);
  if (!sh) return { ok: false, error: 'no-recipes-tab' };
  let head = recipeHeader_(sh);
  if (head.indexOf('Product') < 0) return { ok: false, error: 'no-product-column' };
  // A material with no column of its own gets one at the right-hand end.
  codes.forEach((code) => {
    if (head.indexOf(code) >= 0 || !(Number(recipe[code]) > 0)) return;
    sh.getRange(1, head.length + 1).setValue(code).setFontWeight('bold').setBackground('#e2e8f0');
    head = recipeHeader_(sh);
  });

  // Start from the row as it is, so anything the app doesn't send — a colour or a
  // column the owner added themselves — is kept exactly as it was.
  const at = recipeRowOf_(sh, head, name);
  const row = at ? sh.getRange(at, 1, 1, head.length).getValues()[0] : [];
  while (row.length < head.length) row.push('');
  const set = (heading, value) => {
    const j = head.indexOf(heading);
    if (j >= 0) row[j] = value;
  };
  const text = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
  set('Product', name);
  if ('name_hi' in req) set('Product (Hindi)', text(req.name_hi, 120));
  if ('batchNote' in req) set('Batch note', text(req.batchNote, 120));
  if ('batchNote_hi' in req) set('Batch note (Hindi)', text(req.batchNote_hi, 120));
  if ('category' in req) set('Category', text(req.category, 60));
  if ('color' in req) set('Color', cleanColor(req.color));
  // Every material column is written, so an amount cleared in the app clears here.
  head.forEach((heading, j) => {
    if (!heading || RECIPE_FIXED.indexOf(heading) >= 0) return;
    const v = Number(recipe[heading]) || 0;
    row[j] = v > 0 ? v : '';
  });

  const textCols = [];
  RECIPE_FIXED.forEach((heading) => {
    const j = head.indexOf(heading);
    if (j >= 0) textCols.push(j + 1);
  });
  writeRows_(sh, at || sh.getLastRow() + 1, [row], textCols);
  return { ok: true, created: !at, config: readConfig_() };
}

function deleteProduct_(req) {
  const name = String(req.name == null ? '' : req.name).trim();
  if (!name) return { ok: false, error: 'no-name' };
  const sh = getSS_().getSheetByName(TAB.recipes);
  if (!sh) return { ok: false, error: 'no-recipes-tab' };
  const at = recipeRowOf_(sh, recipeHeader_(sh), name);
  if (!at) return { ok: false, error: 'unknown-product' };
  sh.deleteRow(at);
  return { ok: true, config: readConfig_() };
}

// ---------------- phones ----------------

function phonesSheet_() {
  const sh = getSS_().getSheetByName(TAB.phones);
  addMissingHeaders_(sh, PHONE_HEADERS);
  return sh;
}

function readPhoneRows_() {
  const sh = phonesSheet_();
  if (sh.getLastRow() < 2) return [];
  return sh
    .getRange(2, 1, sh.getLastRow() - 1, PHONE_HEADERS.length)
    .getValues()
    .map((r, i) => ({
      row: i + 2,
      phone: str_(r[0]),
      lastSync: Object.prototype.toString.call(r[1]) === '[object Date]' ? Utilities.formatDate(r[1], tz_(), 'yyyy-MM-dd HH:mm') : str_(r[1]),
      worker: str_(r[2]),
      appVersion: str_(r[3]),
      phoneId: str_(r[4]),
      userId: str_(r[5]),
      role: str_(r[6]),
      token: str_(r[7]),
      loggedIn: str_(r[8]),
      revoked: /^y/i.test(str_(r[9])),
    }))
    .filter((p) => p.phone || p.phoneId);
}

function writePhoneRow_(p) {
  const sh = phonesSheet_();
  const row = [p.phone, p.lastSync, p.worker, p.appVersion, p.phoneId, p.userId, p.role, p.token, p.loggedIn, p.revoked ? 'Yes' : ''].map((v) => String(v == null ? '' : v).slice(0, 80));
  writeRows_(sh, p.row || sh.getLastRow() + 1, [row], PHONE_TEXT_COLS);
}

// A phone older than 0.4.0: found by its name, as before.
function touchPhone_(phone, worker, version) {
  const name = String(phone).slice(0, 60);
  const p = readPhoneRows_().filter((x) => !x.phoneId && x.phone === name)[0] || { phone: name };
  p.lastSync = nowText_();
  p.worker = String(worker || '').slice(0, 60);
  p.appVersion = String(version || '').slice(0, 20);
  writePhoneRow_(p);
}

// For the report's "last sync per phone". Revoked and logged-out phones are left out.
function readPhones_() {
  return readPhoneRows_()
    .filter((p) => !p.revoked && (!p.phoneId || p.token))
    .map((p) => ({ phone: p.phone, lastSync: p.lastSync, worker: p.worker, appVersion: p.appVersion }));
}

// ---------------- people and logins ----------------
// Nobody signs themselves up. The admin adds a person and gives them a one-time
// invite code; on their own phone they type it and choose their PIN. After that
// the phone holds a long random token, and the sheet keeps only a scrambled copy.

// The scrambling secret lives in the script's own properties, not in the sheet,
// so someone who can only read the sheet cannot work PINs, tokens or codes out.
function secret_() {
  const props = PropertiesService.getScriptProperties();
  let v = props.getProperty('PRISM_SECRET');
  if (!v) {
    v = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
    props.setProperty('PRISM_SECRET', v);
  }
  return v;
}

function hash_(text) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, secret_() + '|' + text, Utilities.Charset.UTF_8);
  return bytes.map((b) => ('0' + ((b + 256) % 256).toString(16)).slice(-2)).join('');
}

function pinHash_(userId, pin) {
  return hash_('pin|' + userId + '|' + pin);
}

function newToken_() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
}

function newInviteCode_() {
  const n = parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 12), 16) % 1000000;
  return ('00000' + n).slice(-6);
}

function usersSheet_() {
  const ss = getSS_();
  return ss.getSheetByName(TAB.users) || ensureSheet_(ss, TAB.users, USER_HEADERS);
}

function readUsers_() {
  const sh = usersSheet_();
  if (sh.getLastRow() < 2) return [];
  return sh
    .getRange(2, 1, sh.getLastRow() - 1, USER_HEADERS.length)
    .getValues()
    .map((r, i) => ({
      row: i + 2,
      id: str_(r[0]),
      name: str_(r[1]),
      name_hi: str_(r[2]),
      role: roleOf_(r[3]),
      pin: str_(r[4]),
      active: !/^n/i.test(str_(r[5])),
      tries: Number(r[6]) || 0,
      lockedUntil: str_(r[7]),
      invite: str_(r[8]),
      inviteExpires: str_(r[9]),
    }))
    .filter((u) => u.id && u.name);
}

function writeUser_(u) {
  const sh = usersSheet_();
  const row = [u.id, u.name, u.name_hi, u.role, u.pin, u.active ? 'Yes' : 'No', u.tries ? String(u.tries) : '', u.lockedUntil, u.invite, u.inviteExpires].map((v) =>
    String(v == null ? '' : v).slice(0, 80)
  );
  writeRows_(sh, u.row || sh.getLastRow() + 1, [row], USER_TEXT_COLS);
}

function nextUserId_(users) {
  let n = 0;
  users.forEach((u) => {
    const m = /^u(\d+)$/.exec(u.id);
    if (m) n = Math.max(n, Number(m[1]));
  });
  return 'u' + (n + 1);
}

// What a phone is told about the person logged in on it.
function me_(u) {
  return { id: u.id, name: u.name, name_hi: u.name_hi, role: u.role, pinLength: pinLength_(u.role) };
}

function hasInvite_(u, now) {
  return !!u.invite && Date.parse(u.inviteExpires) > now;
}

function isLocked_(u, now) {
  return !!u.lockedUntil && Date.parse(u.lockedUntil) > now;
}

// The person and phone behind a token, or null (unknown, logged out, revoked, switched off).
function session_(req) {
  const token = String(req.token || '');
  if (!token) return null;
  const h = hash_('token|' + token);
  const phone = readPhoneRows_().filter((p) => p.token === h && !p.revoked)[0];
  if (!phone) return null;
  const user = readUsers_().filter((u) => u.id === phone.userId && u.active)[0];
  return user ? { user, phone } : null;
}

// Logs this phone in as u and returns the token, once. The sheet keeps only its scramble.
function startSession_(u, req) {
  const phoneId = String(req.phoneId || '').trim().slice(0, 64);
  if (!/^[\w-]{8,64}$/.test(phoneId)) return { ok: false, error: 'no-phone-id' };
  const token = newToken_();
  const p = readPhoneRows_().filter((x) => x.phoneId === phoneId)[0] || { phoneId };
  p.phone = String(req.phone || p.phone || 'Phone').slice(0, 60);
  p.lastSync = nowText_();
  p.worker = u.name;
  p.appVersion = String(req.appVersion || '').slice(0, 20);
  p.userId = u.id;
  p.role = u.role;
  p.token = hash_('token|' + token);
  p.loggedIn = nowText_();
  p.revoked = false;
  writePhoneRow_(p);
  return { ok: true, token, me: me_(u), config: configFor_(u), version: PRISM_VERSION };
}

// Before login: the app name and how long a PIN can be on this phone. Never any names.
function hello_(req) {
  const pinLengths = [];
  loginScope_(req).forEach((u) => {
    const n = pinLength_(u.role);
    if (pinLengths.indexOf(n) < 0) pinLengths.push(n);
  });
  return { ok: true, appName: readSettings_().appName, pinLengths: pinLengths.sort(), version: PRISM_VERSION };
}

// Whose PIN may be typed on this phone: only people who have used it, so a guess (or two
// people with the same PIN) can't bring up someone else's name. A phone nobody has used
// yet takes an admin's PIN only; everyone else gets in with a code.
function loginScope_(req) {
  const phoneId = String(req.phoneId || '');
  const known = (Array.isArray(req.known) ? req.known : []).slice(-20).map(String);
  const fresh = !known.length; // never logged in on, or just connected with the secret key
  readPhoneRows_().forEach((p) => {
    if (phoneId && p.phoneId === phoneId && p.userId) known.push(p.userId);
  });
  return readUsers_().filter((u) => u.active && u.pin && (known.indexOf(u.id) >= 0 || (fresh && u.role === 'admin')));
}

// A PIN without a name: whose is it? The phone then asks "Are you …?" and logs in with
// login_. Wrong PINs count for everyone it could have been, as at a normal login.
function findPin_(req) {
  const pin = String(req.pin || '');
  const scope = loginScope_(req);
  if (!scope.length) return { ok: false, error: 'no-pin' };
  const could = scope.filter((u) => pinLength_(u.role) === pin.length);
  if (!could.length) return { ok: false, error: 'wrong-pin' };
  const now = Date.now();
  const hits = could.filter((u) => !isLocked_(u, now) && pinHash_(u.id, pin) === u.pin);
  if (hits.length) return { ok: true, people: hits.map((u) => ({ id: u.id, name: u.name, name_hi: u.name_hi })), version: PRISM_VERSION };
  const bad = could.map((u) => checkPin_(u, pin));
  return bad.filter((b) => b.error === 'locked')[0] || bad.sort((a, b) => a.triesLeft - b.triesLeft)[0];
}

function login_(req) {
  const u = readUsers_().filter((x) => x.id === String(req.user || '') && x.active)[0];
  if (!u) return { ok: false, error: 'unknown-user' };
  if (!u.pin) return { ok: false, error: 'no-pin' };
  const bad = checkPin_(u, req.pin);
  return bad || startSession_(u, req);
}

// Null when the PIN is right; otherwise the error to send back. Counts wrong tries
// and locks the person for a while after too many.
function checkPin_(u, pin) {
  const now = Date.now();
  if (isLocked_(u, now)) return { ok: false, error: 'locked', until: u.lockedUntil };
  if (pinHash_(u.id, String(pin || '')) !== u.pin) {
    u.tries += 1;
    let error = 'wrong-pin';
    if (u.tries >= MAX_PIN_TRIES) {
      u.tries = 0;
      u.lockedUntil = new Date(now + LOCK_MINUTES * 60000).toISOString();
      error = 'locked';
    }
    writeUser_(u);
    return { ok: false, error, triesLeft: error === 'locked' ? 0 : MAX_PIN_TRIES - u.tries, until: error === 'locked' ? u.lockedUntil : '' };
  }
  if (u.tries || u.lockedUntil) {
    u.tries = 0;
    u.lockedUntil = '';
    writeUser_(u);
  }
  return null;
}

// Wrong invite codes are counted for all phones together, so 6 digits can't be tried one by one.
function inviteFailsBlocked_(add) {
  const props = PropertiesService.getScriptProperties();
  let f;
  try {
    f = JSON.parse(props.getProperty('INVITE_FAILS') || '{}') || {};
  } catch (e) {
    f = {};
  }
  const now = Date.now();
  if (!(f.since > now - 3600000)) f = { n: 0, since: now };
  if (add) {
    f.n += 1;
    props.setProperty('INVITE_FAILS', JSON.stringify(f));
  }
  return f.n >= MAX_INVITE_FAILS;
}

// An invite for someone who already has a PIN only asks for that PIN (a new phone),
// unless the admin made it to reset a forgotten PIN: then it is stored as 'reset:<hash>'.
const RESET_MARK = 'reset:';

function userByInvite_(code) {
  const now = Date.now();
  const h = hash_('invite|' + String(code || '').replace(/\D/g, ''));
  return readUsers_().filter((u) => u.active && hasInvite_(u, now) && u.invite.replace(RESET_MARK, '') === h)[0] || null;
}

// True when this invite should only check the PIN the person already has.
function inviteKeepsPin_(u) {
  return !!u.pin && u.invite.indexOf(RESET_MARK) !== 0;
}

// Step 1 of using an invite: whose is it? Nothing is used up yet.
function checkInvite_(req) {
  if (inviteFailsBlocked_(false)) return { ok: false, error: 'too-many-tries' };
  const u = userByInvite_(req.code);
  if (!u) {
    inviteFailsBlocked_(true);
    return { ok: false, error: 'bad-invite' };
  }
  return { ok: true, person: Object.assign(me_(u), { keepPin: inviteKeepsPin_(u) }) };
}

// Step 2: the code plus the PIN they chose. The code then stops working.
function join_(req) {
  if (inviteFailsBlocked_(false)) return { ok: false, error: 'too-many-tries' };
  const u = userByInvite_(req.code);
  if (!u) {
    inviteFailsBlocked_(true);
    return { ok: false, error: 'bad-invite' };
  }
  const pin = String(req.pin || '');
  if (inviteKeepsPin_(u)) {
    // A new phone for someone who has a PIN: check it, never change it.
    const bad = checkPin_(u, pin);
    if (bad) return bad;
  } else {
    if (!new RegExp('^\\d{' + pinLength_(u.role) + '}$').test(pin)) return { ok: false, error: 'bad-pin', pinLength: pinLength_(u.role) };
    u.pin = pinHash_(u.id, pin);
  }
  u.invite = '';
  u.inviteExpires = '';
  u.tries = 0;
  u.lockedUntil = '';
  writeUser_(u);
  return startSession_(u, req);
}

// A phone that was already in use before 0.4.0 updates by itself: while old phones
// are still allowed, the worker name it already had logs it in, with no PIN asked.
// Never for an admin, and never once the old-phone date has passed.
function upgrade_(req, s) {
  if (!oldPhonesAllowed_(s)) return { ok: false, error: 'login-needed' };
  const name = String(req.worker || '').trim().toLowerCase();
  const u = readUsers_().filter((x) => x.active && x.role !== 'admin' && can_(x, 'worker') && x.name.toLowerCase() === name)[0];
  if (!name || !u) return { ok: false, error: 'login-needed' };
  return startSession_(u, req);
}

function logout_(who) {
  const p = who.phone;
  p.token = '';
  p.loggedIn = '';
  writePhoneRow_(p);
  return { ok: true };
}

// ---- for the admin's People screen ----

function listPeople_() {
  const now = Date.now();
  const users = readUsers_().map((u) => ({
    id: u.id,
    name: u.name,
    name_hi: u.name_hi,
    role: u.role,
    active: u.active,
    hasPin: !!u.pin,
    invitePending: hasInvite_(u, now),
    inviteExpires: hasInvite_(u, now) ? u.inviteExpires : '',
    locked: isLocked_(u, now),
  }));
  const phones = readPhoneRows_()
    .filter((p) => p.phoneId)
    .map((p) => ({ phoneId: p.phoneId, phone: p.phone, userId: p.userId, lastSync: p.lastSync, appVersion: p.appVersion, loggedIn: !!p.token && !p.revoked, revoked: p.revoked }));
  const oldPhones = readPhoneRows_()
    .filter((p) => !p.phoneId)
    .map((p) => ({ phone: p.phone, worker: p.worker, lastSync: p.lastSync, appVersion: p.appVersion }));
  return { ok: true, people: users, phones, oldPhones, oldPhonesUntil: readSettings_().oldPhonesUntil };
}

function savePerson_(req, who) {
  const users = readUsers_();
  const id = String(req.id || '');
  const u = id ? users.filter((x) => x.id === id)[0] : null;
  if (id && !u) return { ok: false, error: 'unknown-user' };
  const name = String(req.name == null ? (u ? u.name : '') : req.name).trim().slice(0, 40);
  if (!name) return { ok: false, error: 'no-name' };
  if (users.some((x) => x !== u && x.name.toLowerCase() === name.toLowerCase())) return { ok: false, error: 'name-taken' };
  const oldRole = u ? u.role : '';
  const next = u || { id: nextUserId_(users), pin: '', tries: 0, lockedUntil: '', invite: '', inviteExpires: '', active: true, role: 'worker', name_hi: '' };
  next.name = name;
  if ('name_hi' in req) next.name_hi = String(req.name_hi || '').trim().slice(0, 40);
  if ('role' in req) next.role = roleOf_(req.role);
  if ('active' in req) next.active = req.active !== false;
  // There must always be someone who can get in as admin.
  const admins = users.filter((x) => x !== u && x.role === 'admin' && x.active).length + (next.role === 'admin' && next.active ? 1 : 0);
  if (!admins) return { ok: false, error: 'last-admin' };
  // Becoming an admin, or stopping being one, asks for a new PIN of the new length. Adding or
  // removing Production, Sales or Inventory does not: the phone shows the right screens at its next sync.
  const roleChanged = !!u && oldRole !== next.role && pinLength_(oldRole) !== pinLength_(next.role);
  if (roleChanged) next.pin = '';
  writeUser_(next);
  // Switched off, or made or unmade an admin: every phone they are on stops working at once.
  if (!next.active || roleChanged) {
    readPhoneRows_()
      .filter((p) => p.userId === next.id && p.token)
      .forEach((p) => {
        if (who && p.phoneId === who.phone.phoneId) return; // the admin's own phone keeps going
        p.token = '';
        p.loggedIn = '';
        writePhoneRow_(p);
      });
  }
  return Object.assign(listPeople_(), { saved: next.id });
}

function makeInvite_(req) {
  const u = readUsers_().filter((x) => x.id === String(req.id || ''))[0];
  if (!u) return { ok: false, error: 'unknown-user' };
  if (!u.active) return { ok: false, error: 'not-active' };
  const code = newInviteCode_();
  u.invite = (req.resetPin === true && u.pin ? RESET_MARK : '') + hash_('invite|' + code);
  u.inviteExpires = new Date(Date.now() + INVITE_HOURS * 3600000).toISOString();
  u.tries = 0;
  u.lockedUntil = '';
  writeUser_(u);
  return Object.assign(listPeople_(), { code, person: me_(u), expires: u.inviteExpires });
}

function revokePhone_(req, who) {
  const p = readPhoneRows_().filter((x) => x.phoneId && x.phoneId === String(req.phoneId || ''))[0];
  if (!p) return { ok: false, error: 'unknown-phone' };
  if (p.phoneId === who.phone.phoneId) return { ok: false, error: 'own-phone' };
  p.revoked = true;
  p.token = '';
  writePhoneRow_(p);
  return listPeople_();
}

// Phones older than 0.4.0 send only the key. They may go on sending batches and
// waste until the date in Settings, so nothing is lost while phones are updated.
function oldPhonesAllowed_(s) {
  return !!s.oldPhonesUntil && /^\d{4}-\d{2}-\d{2}$/.test(s.oldPhonesUntil) && todayText_() <= s.oldPhonesUntil;
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return { ok: false, error: 'busy' };
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

// ---------------- web app (phones call this) ----------------

function doGet() {
  return json_({ ok: true, app: 'Prism sheet', version: PRISM_VERSION, note: 'Working. Phones talk to this link with POST.' });
}

function doPost(e) {
  let out;
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const s = readSettings_();
    const a = req.action;
    // A 6-digit invite code is enough to set up a phone, so nobody types the long key:
    // a code that works sends the key back. Wrong codes are counted for all phones together.
    if (a === 'checkInvite' || a === 'join') {
      if (!s.key) return json_({ ok: false, error: 'bad-key' });
      out = withLock_(() => (a === 'join' ? join_(req) : checkInvite_(req)));
      if (out && out.ok && a === 'join') out.key = s.key;
      return json_(out);
    }
    // The key is needed for everything else, even to see the login screen.
    if (!s.key || String(req.key || '') !== s.key) return json_({ ok: false, error: 'bad-key' });
    if (a === 'ping') {
      out = { ok: true, sheetName: getSS_().getName(), products: readConfig_().products.length, version: PRISM_VERSION };
    } else if (a === 'hello') {
      out = hello_(req);
    } else if (a === 'findPin') {
      out = withLock_(() => findPin_(req));
    } else if (a === 'login') {
      out = withLock_(() => login_(req));
    } else if (a === 'upgrade') {
      out = withLock_(() => upgrade_(req, s));
    } else {
      const who = session_(req);
      if (!who) {
        if (a === 'sync' && !req.token && oldPhonesAllowed_(s)) return json_(handleSync_(req, null));
        return json_({ ok: false, error: 'login-needed' });
      }
      if (ADMIN_ACTIONS.indexOf(a) >= 0 && who.user.role !== 'admin') return json_({ ok: false, error: 'admin-only', me: me_(who.user) });
      if (a === 'stock' && !can_(who.user, 'inventory')) return json_({ ok: false, error: 'admin-only', me: me_(who.user) });
      out = runAction_(a, req, who);
      if (out && out.ok) out.me = me_(who.user);
    }
  } catch (err) {
    out = { ok: false, error: String((err && err.message) || err) };
  }
  return json_(out);
}

function runAction_(a, req, who) {
  if (a === 'sync') return handleSync_(req, who);
  if (a === 'logout') return withLock_(() => logout_(who));
  if (a === 'report' && (req.period === 'month' || req.period === 'year')) return periodReport_(req);
  if (a === 'report') {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(String(req.day)) ? String(req.day) : todayText_();
    const all = readAllEntries_();
    const config = readConfig_();
    return { ok: true, entries: readEntries_(day.slice(0, 7), all), phones: readPhones_(), config, stock: stockFor_(all, config, day), today: todayText_() };
  }
  if (a === 'stock') return stockAnswer_(who);
  if (a === 'planning') return planningAnswer_();
  if (a === 'savePlanning') return withLock_(() => savePlanning_(req));
  if (a === 'setLowStock') {
    return withLock_(() => {
      const out = setLowStock_(req);
      if (out.ok) {
        out.stock = checkStock_().stock;
        out.today = todayText_();
      }
      return out;
    });
  }
  if (a === 'saveProduct') return withLock_(() => andFinished_(saveProduct_(req)));
  if (a === 'deleteProduct') return withLock_(() => andFinished_(deleteProduct_(req)));
  if (a === 'listPeople') return listPeople_();
  if (a === 'savePerson') return withLock_(() => savePerson_(req, who));
  if (a === 'makeInvite') return withLock_(() => makeInvite_(req));
  if (a === 'revokePhone') return withLock_(() => revokePhone_(req, who));
  if (a === 'prices') return prices_();
  if (a === 'savePrice') return withLock_(() => savePrice_(req));
  if (a === 'saveCustomer') return withLock_(() => saveCustomer_(req));
  if (a === 'deleteCustomer') return withLock_(() => deleteCustomer_(req));
  return { ok: false, error: 'unknown-action' };
}

// Inventory: what is left of every raw material and every finished product. Only the admin
// is told how it got there (made, sold, spoiled); others get what came in and went out.
function stockAnswer_(who) {
  const all = readAllEntries_();
  const config = readConfig_();
  let stock = stockNow_(all, config);
  let finished = finishedNow_(all, config);
  if (who.user.role !== 'admin') {
    stock = stock.map(inOutOnly);
    finished = finished.map(inOutOnly);
  }
  return { ok: true, stock, finished, config: configFor_(who.user), today: todayText_() };
}

// Month or year report (admin only: 'report' is in ADMIN_ACTIONS, checked in doPost).
// The totals are worked out here, so a year of entries never travels to the phone.
function periodReport_(req) {
  const period = req.period;
  const today = todayText_();
  const key = isPeriodKey(period, req.periodKey) ? String(req.periodKey) : period === 'year' ? today.slice(0, 4) : today.slice(0, 7);
  const all = readAllEntries_();
  const config = readConfig_();
  const report = buildPeriodReport({ entries: all, config, period, key, today, source: 'sheet' });
  report.stock = report.started ? stockFor_(all, config, report.to) : null;
  return { ok: true, period, periodKey: key, report, config, today };
}

function handleSync_(req, who) {
  const sent = Array.isArray(req.entries) ? req.entries.slice(0, 300) : [];
  // Sales go to their own tab; everything else is a batch, waste or stock entry.
  const isSale = (e) => !!e && e.type === 'sale';
  const entries = sent.filter((e) => !isSale(e));
  const sales = sent.filter(isSale);
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return { ok: false, error: 'busy' };
  let res;
  try {
    res = upsertEntries_(entries, who);
    if (sales.length) {
      const sold = upsertSales_(sales, who);
      res = { saved: res.saved.concat(sold.saved), rejected: res.rejected.concat(sold.rejected) };
    }
    if (who) {
      const p = who.phone;
      p.lastSync = nowText_();
      p.worker = who.user.name;
      p.role = who.user.role;
      if (req.phone) p.phone = String(req.phone).slice(0, 60);
      if (req.appVersion) p.appVersion = String(req.appVersion).slice(0, 20);
      writePhoneRow_(p);
    } else if (req.phone) {
      touchPhone_(req.phone, req.worker, req.appVersion);
    }
    if (entries.length) {
      try {
        checkStock_();
      } catch (err) {
        // Never let the stock check stop entries from being saved.
        Logger.log('Stock check failed: ' + err);
      }
    } else if (sales.length) refreshFinished_();
  } finally {
    lock.releaseLock();
  }
  const out = { ok: true, saved: res.saved, rejected: res.rejected, config: configFor_(who && who.user), version: PRISM_VERSION, serverTime: new Date().toISOString() };
  // Customer names and sale units for the sales screens. Never any price.
  if (who && can_(who.user, 'sales')) out.sales = salesLists_();
  return out;
}

// ---------------- sales and prices (0.5.0) ----------------
// Sales people record product, quantity, customer and date. They never send or see
// a price: the sheet looks it up (the customer's own price, else the product's
// selling price) and writes it beside the sale. Only the admin reads or sets prices.

function tabRows_(key, headers) {
  const sh = ensureSheet_(getSS_(), TAB[key], headers);
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, headers.length).getValues();
}

// A price or cost typed by the admin: '' (none) or a number that is not negative.
function money_(v) {
  if (v === '' || v == null) return '';
  const n = Number(v);
  return isNaN(n) || n < 0 ? '' : Math.round(n * 100) / 100;
}

function sameName_(a, b) {
  return String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
}

function readPrices_() {
  const out = { product: {}, material: {} };
  tabRows_('prices', PRICE_HEADERS).forEach((r, i) => {
    const name = str_(r[1]);
    if (!name) return;
    const kind = /^m/i.test(str_(r[0])) ? 'material' : 'product';
    out[kind][name] = { row: i + 2, unit: str_(r[2]), sell: money_(r[3]), cost: money_(r[4]) };
  });
  return out;
}

function readCustomers_() {
  const list = [];
  tabRows_('customers', CUSTOMER_HEADERS).forEach((r, i) => {
    const name = str_(r[0]);
    if (name && !list.some((c) => sameName_(c.name, name))) list.push({ name, row: i + 2 });
  });
  return list;
}

// { customer name (lower case): { product: price } }
function readCustomerPrices_() {
  const out = {};
  tabRows_('customerPrices', CUSTOMER_PRICE_HEADERS).forEach((r) => {
    const c = str_(r[0]).toLowerCase();
    const p = str_(r[1]);
    const v = money_(r[2]);
    if (!c || !p || v === '') return;
    (out[c] = out[c] || {})[p] = v;
  });
  return out;
}

// What a sales login may know: customer names, and the unit each product is sold in.
function salesLists_() {
  const prices = readPrices_().product;
  const units = {};
  Object.keys(prices).forEach((name) => {
    if (prices[name].unit) units[name] = prices[name].unit;
  });
  return { customers: readCustomers_().map((c) => c.name), units };
}

// Everything on the admin's Prices screen.
function prices_() {
  const config = readConfig_();
  const prices = readPrices_();
  const byCustomer = readCustomerPrices_();
  return {
    ok: true,
    products: config.products.map((p) => {
      const x = prices.product[p.name] || {};
      return { name: p.name, name_hi: p.name_hi, color: p.color, category: p.category, unit: x.unit || 'kg', sell: x.sell === undefined ? '' : x.sell, cost: x.cost === undefined ? '' : x.cost };
    }),
    materials: config.materials.map((m) => {
      const x = prices.material[m.code] || {};
      return { code: m.code, name: m.name, name_hi: m.name_hi, unit: m.unit || 'kg', cost: x.cost === undefined ? '' : x.cost };
    }),
    customers: readCustomers_().map((c) => ({ name: c.name, prices: byCustomer[c.name.toLowerCase()] || {} })),
    config,
  };
}

function savePrice_(req) {
  const kind = req.kind === 'material' ? 'material' : 'product';
  const name = String(req.name || '').trim();
  const config = readConfig_();
  const known = kind === 'material' ? config.materials.some((m) => m.code === name) : config.products.some((p) => p.name === name);
  if (!known) return { ok: false, error: 'unknown-item' };
  const old = readPrices_()[kind][name] || {};
  const material = kind === 'material' ? config.materials.filter((m) => m.code === name)[0] : null;
  const unit = material ? material.unit || 'kg' : String('unit' in req ? req.unit : old.unit || 'kg').trim().slice(0, 12) || 'kg';
  const sell = kind === 'material' ? '' : money_('sell' in req ? req.sell : old.sell);
  const cost = money_('cost' in req ? req.cost : old.cost);
  const sh = ensureSheet_(getSS_(), TAB.prices, PRICE_HEADERS);
  writeRows_(sh, old.row || sh.getLastRow() + 1, [[kind === 'material' ? 'Material' : 'Product', name, unit, sell, cost]], [1, 2, 3]);
  return prices_();
}

function addCustomer_(name) {
  const sh = ensureSheet_(getSS_(), TAB.customers, CUSTOMER_HEADERS);
  writeRows_(sh, sh.getLastRow() + 1, [[name]], [1]);
}

function dropCustomerPrices_(name) {
  const sh = ensureSheet_(getSS_(), TAB.customerPrices, CUSTOMER_PRICE_HEADERS);
  if (sh.getLastRow() < 2) return;
  const names = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (let i = names.length - 1; i >= 0; i--) if (sameName_(names[i][0], name)) sh.deleteRow(i + 2);
}

// Adds or renames a customer, and (when "prices" is given) replaces their own prices.
function saveCustomer_(req) {
  const name = String(req.name || '').trim().slice(0, 60);
  if (!name) return { ok: false, error: 'no-name' };
  const was = String(req.was || '').trim();
  const customers = readCustomers_();
  const old = was ? customers.filter((c) => sameName_(c.name, was))[0] : null;
  if (was && !old) return { ok: false, error: 'unknown-customer' };
  if (customers.some((c) => c !== old && sameName_(c.name, name))) return { ok: false, error: 'name-taken' };
  let prices = req.prices && typeof req.prices === 'object' ? req.prices : null;
  if (old) {
    if (!prices && old.name !== name) prices = readCustomerPrices_()[old.name.toLowerCase()] || {};
    if (old.name !== name) writeRows_(ensureSheet_(getSS_(), TAB.customers, CUSTOMER_HEADERS), old.row, [[name]], [1]);
  } else {
    addCustomer_(name);
  }
  if (prices) {
    if (old) dropCustomerPrices_(old.name);
    const products = readConfig_().products.map((p) => p.name);
    const rows = Object.keys(prices)
      .filter((p) => products.indexOf(p) >= 0 && money_(prices[p]) !== '')
      .map((p) => [name, p, money_(prices[p])]);
    const sh = ensureSheet_(getSS_(), TAB.customerPrices, CUSTOMER_PRICE_HEADERS);
    writeRows_(sh, sh.getLastRow() + 1, rows, [1, 2]);
  }
  return Object.assign(prices_(), { saved: name });
}

// Sales already recorded keep the customer's name and the price they were saved with.
function deleteCustomer_(req) {
  const name = String(req.name || '').trim();
  const c = readCustomers_().filter((x) => sameName_(x.name, name))[0];
  if (!c) return { ok: false, error: 'unknown-customer' };
  ensureSheet_(getSS_(), TAB.customers, CUSTOMER_HEADERS).deleteRow(c.row);
  dropCustomerPrices_(c.name);
  return prices_();
}

function cleanSale_(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').slice(0, 64);
  if (!id) return null;
  const s = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
  return {
    id,
    type: 'sale',
    date: safeDate_(raw.date),
    time: s(raw.time, 5),
    product: s(raw.product, 120),
    qty: Math.max(0, Number(raw.qty) || 0),
    customer: s(raw.customer, 60),
    note: s(raw.note, 300),
    worker: s(raw.worker, 60),
    phone: s(raw.phone, 60),
    userId: s(raw.userId, 20),
    status: raw.status === 'deleted' ? 'deleted' : 'ok',
    createdAt: s(raw.createdAt, 30),
    updatedAt: s(raw.updatedAt, 30),
  };
}

function upsertSales_(rawSales, who) {
  const saved = [];
  const rejected = [];
  const incoming = {};
  rawSales.forEach((raw) => {
    const e = cleanSale_(raw);
    if (e && (!incoming[e.id] || incoming[e.id].updatedAt <= e.updatedAt)) incoming[e.id] = e;
  });
  // A phone that has not logged in can never record a sale.
  if (!who) {
    Object.keys(incoming).forEach((id) => rejected.push({ id, error: 'login-needed' }));
    return { saved, rejected };
  }
  const sh = ensureSheet_(getSS_(), TAB.sales, SALE_HEADERS);
  checkHeaders_(sh, SALE_HEADERS);
  const existing = {};
  tabRows_('sales', SALE_HEADERS).forEach((r, i) => {
    const id = str_(r[SALE_ID_COL - 1]);
    if (id) existing[id] = { row: i + 2, type: 'sale', date: str_(r[0]), worker: str_(r[7]), createdAt: str_(r[13]), updatedAt: str_(r[14]), userId: str_(r[15]), product: str_(r[2]), customer: str_(r[5]), price: money_(r[10]) };
  });
  const users = readUsers_();
  const today = todayText_();
  const prices = readPrices_().product;
  const byCustomer = readCustomerPrices_();
  const customers = readCustomers_();
  const toAppend = [];
  Object.keys(incoming).forEach((id) => {
    const e = incoming[id];
    const found = existing[id];
    if (found && found.updatedAt && found.updatedAt >= e.updatedAt) {
      saved.push(id);
      return;
    }
    const why = refuseEntry_(e, found, who, today);
    if (why) {
      rejected.push({ id, error: why });
      return;
    }
    saved.push(id);
    stampEntry_(e, found, who, users);
    // A customer typed for the first time joins the Customers tab, spelled as first typed.
    const known = customers.filter((c) => sameName_(c.name, e.customer))[0];
    if (known) e.customer = known.name;
    else if (e.customer && e.status !== 'deleted') {
      addCustomer_(e.customer);
      customers.push({ name: e.customer });
    }
    const item = prices[e.product] || {};
    const own = (byCustomer[e.customer.toLowerCase()] || {})[e.product];
    // Changing the quantity or date of a sale keeps the price it was sold at.
    const samePrice = found && found.price !== '' && found.product === e.product && sameName_(found.customer, e.customer);
    const price = samePrice ? found.price : own !== undefined ? own : item.sell === undefined ? '' : item.sell;
    const amount = price === '' ? '' : Math.round(price * e.qty * 100) / 100;
    const row = [e.date, e.time, e.product, e.qty, item.unit || 'kg', e.customer, e.note, e.worker, e.phone, e.status === 'deleted' ? 'DELETED' : 'OK', price, amount, e.id, e.createdAt, e.updatedAt, e.userId, e.sentBy, e.phoneId];
    if (found) writeRows_(sh, found.row, [row], SALE_TEXT_COLS);
    else toAppend.push(row);
  });
  writeRows_(sh, sh.getLastRow() + 1, toAppend, SALE_TEXT_COLS);
  return { saved, rejected };
}

// ---------------- weekly backup ----------------
// This sheet is the only long-term copy of every entry: the phones keep about two
// months and cannot send them again. So once a week the tabs that cannot be worked
// out again are emailed as CSV files.
//
// On purpose this does NOT use Drive. Copying a file in Drive makes Google ask the
// owner for "see, edit, create and delete ALL of your Drive files", which is far
// more than a backup is worth. Sending email is already allowed for the daily
// report, so this asks for nothing new.

// Material Use and Stock are left out: the script works both out from Entries.
// Settings is left out as well, because it holds the secret key. Users goes without
// its PIN and Invite code columns, and Phones (which holds the tokens) not at all.
const BACKUP_TABS = ['entries', 'materials', 'recipes', 'users', 'categories', 'sales', 'prices', 'customers', 'customerPrices'];
const BACKUP_BLANK = { users: ['PIN', 'Invite code'] };

function csvCell_(v) {
  const s = str_(v);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function sheetCsv_(sh, blankHeaders) {
  const values = sh.getDataRange().getValues();
  const blank = (blankHeaders || []).map((name) => values[0].map(str_).indexOf(name)).filter((j) => j >= 0);
  return values
    .map(function (row, i) {
      if (i > 0) blank.forEach((j) => (row[j] = ''));
      return row;
    })
    .map(function (row) {
      return row.map(csvCell_).join(',');
    })
    .join('\n');
}

function weeklyBackup() {
  const ss = getSS_();
  const s = readSettings_();
  const config = readConfig_();
  const stamp = todayText_();
  const files = [];
  BACKUP_TABS.forEach(function (key) {
    const sh = ss.getSheetByName(TAB[key]);
    if (!sh || sh.getLastRow() < 1) return;
    files.push(Utilities.newBlob(sheetCsv_(sh, BACKUP_BLANK[key]), 'text/csv', TAB[key].replace(/\s+/g, '-') + '-' + stamp + '.csv'));
  });
  if (!files.length) return '';
  const entries = ss.getSheetByName(TAB.entries);
  const count = entries && entries.getLastRow() > 1 ? entries.getLastRow() - 1 : 0;
  const to = s.email || Session.getEffectiveUser().getEmail();
  const lines = [
    config.appName + ' backup - ' + stamp,
    '',
    'Attached are the tabs of your sheet that cannot be worked out again,',
    'as CSV files: ' + count + ' entries, plus the materials, recipes and people.',
    '',
    'Keep this email. To put the data back into a sheet, open the CSV file and use',
    'File > Import > Upload, or open a blank sheet and paste the text in.',
    '',
    'The secret key, PINs and phone logins are not in here, and neither are the',
    'Material Use or Stock tabs:',
    'the script works those out from the entries by itself.',
  ];
  MailApp.sendEmail({
    to: to,
    subject: config.appName + ' backup - ' + stamp + ' (' + count + ' entries)',
    body: lines.join('\n'),
    attachments: files,
    name: config.appName + ' tracker',
  });
  setSetting_('Last backup', nowText_());
  Logger.log('Backup emailed to ' + to + ' (' + files.length + ' files, ' + count + ' entries)');
  return stamp;
}

// Menu: Prism > Email a backup now
function backUpNow() {
  const stamp = weeklyBackup();
  notify_(stamp
    ? 'Backup emailed to ' + (readSettings_().email || Session.getEffectiveUser().getEmail()) +
      '.\n\nIt has the entries, materials, recipes and people as CSV files.\nOne is sent by itself every Sunday. Keep the emails.'
    : 'Nothing to back up yet.');
}

// ---------------- daily email ----------------

// Runs every hour (set up by "setup"). Sends once a day, at or after the report hour.
function hourlyCheck() {
  const s = readSettings_();
  const now = new Date();
  const tz = tz_();
  const hour = Number(Utilities.formatDate(now, tz, 'H'));
  const today = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  try {
    checkStock_();
  } catch (err) {
    Logger.log('Stock check failed: ' + err);
  }
  if (hour < s.hour || s.lastSent === today) return;
  sendReport_(today);
  setSetting_('Last report sent', today);
}

function sendReport_(day) {
  const s = readSettings_();
  const ss = getSS_();
  const config = readConfig_();
  const all = readAllEntries_();
  const model = buildReportModel({
    entries: readEntries_(day.slice(0, 7), all),
    stock: stockFor_(all, config, day),
    config,
    date: day,
    phones: readPhones_(),
    source: 'sheet',
    sheetUrl: ss.getUrl(),
  });
  const to = s.email || Session.getEffectiveUser().getEmail();
  MailApp.sendEmail({
    to,
    subject: config.appName + ' daily report – ' + prettyDate(day, 'en'),
    htmlBody: renderReportHtml(model, 'en'),
    body: renderReportText(model, 'en'),
    name: config.appName + ' tracker',
  });
  return to;
}

// Menu: Prism > Send today's report now (does not stop the scheduled one).
function sendReportNow() {
  const to = sendReport_(todayText_());
  notify_('Report sent to ' + to);
}

// A one-time code for the first active admin (one is added if there is none).
function adminInvite_() {
  const users = readUsers_();
  let admin = users.filter((u) => u.role === 'admin' && u.active)[0];
  if (!admin) {
    admin = { id: nextUserId_(users), name: 'Admin', name_hi: '', role: 'admin', pin: '', active: true, tries: 0, lockedUntil: '', invite: '', inviteExpires: '' };
    writeUser_(admin);
  }
  // From the Sheet menu this is the way back in after a forgotten PIN, so it lets them choose a new one.
  const res = makeInvite_({ id: admin.id, resetPin: true });
  return { code: res.code, name: admin.name };
}

// Menu: Prism > Make an admin invite code. For a new admin phone, or a forgotten admin PIN.
function inviteAdmin() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) throw new Error('The sheet is busy. Try again in a minute.');
  let invite;
  try {
    invite = adminInvite_();
  } finally {
    lock.releaseLock();
  }
  notify_('Admin invite code for ' + invite.name + ':\n\n' + invite.code + '\n\nValid for ' + INVITE_HOURS + ' hours, once. On the admin phone, open Prism, tap "I have an invite code", type it, then choose a new PIN.');
  return invite.code;
}

function showSecretKey() {
  notify_('Secret key for the phones:\n\n' + readSettings_().key);
}

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Prism')
    .addItem('Send today\'s report now', 'sendReportNow')
    .addItem('Email a backup now', 'backUpNow')
    .addItem('Show secret key', 'showSecretKey')
    .addItem('Make an admin invite code', 'inviteAdmin')
    .addSeparator()
    .addItem('Set up / repair this sheet', 'setup')
    .addToUi();
}

function notify_(msg) {
  Logger.log(msg);
  try {
    SpreadsheetApp.getUi().alert(msg);
  } catch (e) {
    // Run from the script editor: the message is in the Execution log instead.
  }
}

// ---------------- repair garbled text ----------------
// If this script was copied on a Mac by a tool that read it as "Mac Roman"
// instead of UTF-8, text like "·" ends up as "¬∑" and Hindi as "‡§¨‡•ã...".
// fixGarbled_ undoes exactly that, and leaves any other text untouched.

const MAC_ROMAN_ =
  'ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»… ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ';

function macRomanByte_(ch) {
  const code = ch.charCodeAt(0);
  if (code < 128) return code;
  if (ch === '¤') return 0xdb; // older Mac Roman tables
  const i = MAC_ROMAN_.indexOf(ch);
  return i < 0 ? -1 : 128 + i;
}

// Strict UTF-8 decode; returns null if the bytes are not valid UTF-8.
function utf8Decode_(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const b = bytes[i];
    let need, cp;
    if (b < 0x80) { out += String.fromCharCode(b); i++; continue; }
    else if (b >= 0xc2 && b <= 0xdf) { need = 1; cp = b & 0x1f; }
    else if (b >= 0xe0 && b <= 0xef) { need = 2; cp = b & 0x0f; }
    else if (b >= 0xf0 && b <= 0xf4) { need = 3; cp = b & 0x07; }
    else return null;
    for (let k = 1; k <= need; k++) {
      const c = bytes[i + k];
      if (c === undefined || (c & 0xc0) !== 0x80) return null;
      cp = (cp << 6) | (c & 0x3f);
    }
    if ((need === 2 && cp < 0x800) || (need === 3 && (cp < 0x10000 || cp > 0x10ffff)) || (cp >= 0xd800 && cp <= 0xdfff)) return null;
    out += String.fromCodePoint(cp);
    i += need + 1;
  }
  return out;
}

function fixGarbled_(s) {
  if (typeof s !== 'string' || !/[^\x00-\x7f]/.test(s)) return s;
  for (let round = 0; round < 3; round++) {
    const bytes = [];
    for (const ch of s) {
      const b = macRomanByte_(ch);
      if (b < 0) return s;
      bytes.push(b);
    }
    const fixed = utf8Decode_(bytes);
    if (fixed === null || fixed === s) return s;
    s = fixed;
    if (!/[^\x00-\x7f]/.test(s)) return s;
  }
  return s;
}

// Fixes garbled text in every tab. Returns how many cells changed.
function repairText_(ss) {
  let changed = 0;
  ss.getSheets().forEach((sh) => {
    const rows = sh.getLastRow();
    const cols = sh.getLastColumn();
    if (!rows || !cols) return;
    const range = sh.getRange(1, 1, rows, cols);
    const values = range.getValues();
    const formulas = range.getFormulas();
    values.forEach((row, r) =>
      row.forEach((v, c) => {
        if (formulas[r][c]) return;
        const fixed = fixGarbled_(v);
        if (fixed !== v) {
          sh.getRange(r + 1, c + 1).setValue(fixed);
          changed++;
        }
      })
    );
  });
  return changed;
}

// ---------------- one-time setup ----------------

function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  PropertiesService.getScriptProperties().setProperty('SHEET_ID', ss.getId());
  const seed = SEED_CONFIG;
  const codes = seed.materials.map((m) => m.code);

  const mSh = ensureSheet_(ss, TAB.materials, MATERIAL_HEADERS);
  if (mSh.getLastRow() < 2) {
    const rows = seed.materials.map((m) => {
      const c = (m.containers || [])[0] || {};
      return [m.code, m.name || m.code, m.name_hi || '', m.unit || 'kg', c.name || '', c.name_hi || '', c.size || '', m.color || '', m.lowStock || ''];
    });
    writeRows_(mSh, 2, rows, [1, 8]);
  }
  ensureLowStockHeader_(mSh);

  const rSh = ensureSheet_(ss, TAB.recipes, RECIPE_FIXED.concat(codes));
  if (rSh.getLastRow() < 2) {
    const rows = seed.products.map((p) =>
      [p.name, p.name_hi || '', p.batchNote || '', p.batchNote_hi || '', p.category || '', p.color || ''].concat(codes.map((c) => (p.recipe && p.recipe[c]) || ''))
    );
    if (rows.length) writeRows_(rSh, 2, rows, [1, 6]);
  }

  const cSh = ensureSheet_(ss, TAB.categories, CATEGORY_HEADERS);
  const cats = Object.keys(seed.categoryColors || {});
  if (cSh.getLastRow() < 2 && cats.length) writeRows_(cSh, 2, cats.map((k) => [k, seed.categoryColors[k]]), [1, 2]);

  // 0.4.0: people who log in. Built once from the old Workers tab (or the starting
  // names), plus one admin. The Workers tab itself is left alone for one release.
  const hadUsers = !!ss.getSheetByName(TAB.users);
  const uSh = ensureSheet_(ss, TAB.users, USER_HEADERS);
  addMissingHeaders_(uSh, USER_HEADERS);
  if (!hadUsers && uSh.getLastRow() < 2) {
    const wSh = ss.getSheetByName(TAB.workers);
    let names = [];
    if (wSh && wSh.getLastRow() > 1) names = wSh.getRange(2, 1, wSh.getLastRow() - 1, 1).getValues().map((r) => str_(r[0])).filter(Boolean);
    else names = (seed.workers || []).slice();
    const rows = names.map((n, i) => ['u' + (i + 1), n, '', 'worker', '', 'Yes', '', '', '', '']);
    rows.push(['u' + (names.length + 1), 'Admin', '', 'admin', '', 'Yes', '', '', '', '']);
    writeRows_(uSh, 2, rows, USER_TEXT_COLS);
  }

  const sSh = ensureSheet_(ss, TAB.settings, ['Setting', 'Value', 'What it means']);
  const have = {};
  if (sSh.getLastRow() > 1) sSh.getRange(2, 1, sSh.getLastRow() - 1, 2).getValues().forEach((r) => (have[String(r[0]).trim()] = r[1]));
  SETTING_ROWS.forEach((row) => {
    if (row[0] in have) return;
    let value = row[1];
    if (row[0] === 'Secret key') value = Utilities.getUuid().replace(/-/g, '').slice(0, 24);
    // A sheet that had phones before 0.4.0 gives them two weeks to update.
    if (row[0] === 'Old phones allowed until') value = 'Owner PIN' in have ? addDays(todayText_(), 14) : '';
    if (row[0] === 'App name') value = seed.appName || 'Prism';
    writeRows_(sSh, sSh.getLastRow() + 1, [[row[0], value, row[2]]], [2]);
  });
  // An empty key would let nobody in; fill it if someone cleared it.
  if ('Secret key' in have && !str_(have['Secret key'])) setSetting_('Secret key', Utilities.getUuid().replace(/-/g, '').slice(0, 24));

  addEntryHeaders_(ensureSheet_(ss, TAB.entries, ENTRY_COLS.map((c) => c[1])));
  addMissingHeaders_(ensureSheet_(ss, TAB.use, USE_HEADERS), USE_HEADERS);
  addMissingHeaders_(ensureSheet_(ss, TAB.phones, PHONE_HEADERS), PHONE_HEADERS);
  ensureSheet_(ss, TAB.stock, STOCK_HEADERS);
  ensureSheet_(ss, TAB.finished, FINISHED_HEADERS);
  ensureSheet_(ss, TAB.sales, SALE_HEADERS);
  ensureSheet_(ss, TAB.prices, PRICE_HEADERS);
  ensureSheet_(ss, TAB.customers, CUSTOMER_HEADERS);
  ensureSheet_(ss, TAB.customerPrices, CUSTOMER_PRICE_HEADERS);

  const blank = ss.getSheetByName('Sheet1');
  if (blank && blank.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(blank);

  ScriptApp.getProjectTriggers().forEach((t) => {
    const fn = t.getHandlerFunction();
    if (fn === 'hourlyCheck' || fn === 'weeklyBackup') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('hourlyCheck').timeBased().everyHours(1).create();
  ScriptApp.newTrigger('weeklyBackup').timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(3).create();

  const fixedCells = repairText_(ss);
  checkStock_();

  const s = readSettings_();
  // Until an admin has chosen a PIN, every run of setup hands out a fresh code for them.
  const invite = readUsers_().some((u) => u.role === 'admin' && u.active && u.pin) ? null : adminInvite_();
  const msg =
    'Prism sheet is ready.\n\n' +
    (fixedCells ? 'Fixed garbled text in ' + fixedCells + ' cells.\n' : '') +
    (invite ? 'Admin invite code: ' + invite.code + ' (for ' + invite.name + ', valid ' + INVITE_HOURS + ' hours). Type it in the app on the admin phone.\n' : '') +
    'Secret key: ' + s.key + '\n' +
    'Time zone: ' + ss.getSpreadsheetTimeZone() + '\n' +
    'Daily email: after ' + s.hour + ':00 to ' + (s.email || Session.getEffectiveUser().getEmail()) + '\n' +
    'Backup: emailed every Sunday, as CSV files\n\n' +
    'Next: Deploy > New deployment > Web app (see SETUP.md).';
  notify_(msg);
  return msg;
}
