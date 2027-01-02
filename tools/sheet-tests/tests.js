// Tests for google-sheet/Code.gs against the fake spreadsheet in fakes.js.
// Run with:  bash tools/sheet-tests/run.sh
var __fails = 0;
function check(name, cond, extra) {
  if (cond) console.log('PASS ' + name);
  else { __fails++; console.log('FAIL ' + name + (extra !== undefined ? ' -> ' + JSON.stringify(extra) : '')); }
}
function post(obj) {
  return JSON.parse(doPost({ postData: { contents: JSON.stringify(obj) } }).getContent());
}
function sheet(n) { return __ss.getSheetByName(n); }
function rows(n) { var s = sheet(n); return s.getLastRow() < 2 ? [] : s.getRange(2, 1, s.getLastRow() - 1, s.getLastColumn()).getValues(); }

var today = Utilities.formatDate(new Date(), 'x', 'yyyy-MM-dd');
var yesterday = addDays(today, -1);

// 1. setup
var setupMsg = setup();
check('tabs created', ['Materials', 'Recipes', 'Users', 'Settings', 'Entries', 'Material Use', 'Phones', 'Categories'].every(function (n) { return !!sheet(n); }));
check('blank Sheet1 removed', !sheet('Sheet1'));
check('9 materials seeded', rows('Materials').length === 9, rows('Materials').length);
check('recipes header has codes', sheet('Recipes').getRange(1, 1, 1, 15).getValues()[0].slice(6).join(',') === 'R1,R5,Y1,Y5,Y8,S1,S2,S3,P2');
check('3 sample products', rows('Recipes').length === 3);
var s = readSettings_();
check('secret key generated', s.key.length >= 16, s.key);
check('a new sheet has no old-phone window', s.oldPhonesUntil === '', s.oldPhonesUntil);
var adminCode = (/Admin invite code: (\d{6})/.exec(setupMsg) || [])[1];
check('setup hands out an admin invite code', !!adminCode, setupMsg);
check('hourly + weekly triggers', __triggers.length === 2 && __triggers.some(function (t) { return t.fn === 'hourlyCheck'; }) && __triggers.some(function (t) { return t.fn === 'weeklyBackup'; }), __triggers.map(function (t) { return t.fn; }));
var setupMsg2 = setup(); // running again must not duplicate anything
check('setup is safe to re-run', rows('Materials').length === 9 && rows('Recipes').length === 3 && __triggers.length === 2 && rows('Settings').length === SETTING_ROWS.length, [rows('Settings').length, __triggers.length]);

var seeded = readConfig_().products;
check('sample products seeded with recipes',
  seeded.map(function (p) { return p.name; }).join(',') === 'Y111,Y48,Pink7' && seeded[0].recipe.Y1 === 0.8 && seeded[0].recipe.Y5 === 0.3 && seeded[0].recipe.P2 === 0.1 &&
  seeded[1].recipe.Y1 === 0.5 && seeded[1].recipe.P2 === 0.2 && seeded[2].recipe.R1 === 0.6 && seeded[2].recipe.S2 === 0.4,
  seeded.map(function (p) { return p.name + JSON.stringify(p.recipe); }));
check('sample product colors seeded', seeded[0].color === '#FFD23F' && seeded[2].color === '#FF4D8D', seeded.map(function (p) { return p.color; }));
check('Hindi batch note seeded', seeded[0].batchNote_hi === 'नमूना · 1 बैच = 1 kg', seeded[0].batchNote_hi);
check('2 workers + 1 admin seeded in Users', rows('Users').length === 3 && rows('Users')[0][1] === 'Salimbhai' && rows('Users')[0][3] === 'worker' && rows('Users')[2][3] === 'admin', rows('Users'));
var adminCode2 = (/Admin invite code: (\d{6})/.exec(setupMsg2) || [])[1];
check('re-running setup before the admin joined gives a fresh code, and the old one stops', adminCode2 && adminCode2 !== adminCode && post({ key: s.key, action: 'checkInvite', code: adminCode }).error === 'bad-invite');
var adminJoin = post({ key: s.key, action: 'join', code: adminCode2, pin: '135790', phoneId: 'admin-phone-0001', phone: 'Admin iPhone', appVersion: '0.4.0' });
check('the admin joins with the invite and a 6-digit PIN', adminJoin.ok && adminJoin.token && adminJoin.me.role === 'admin', adminJoin);
var adminTok = adminJoin.token;
check('setup gives no new code once the admin has a PIN', !/Admin invite code/.test(setup()));
check('setup is still safe to re-run with Users', rows('Users').length === 3);

// 2. auth
check('wrong key rejected', post({ key: 'nope', action: 'ping' }).error === 'bad-key');
var ping = post({ key: s.key, action: 'ping' });
check('a key alone cannot sync on a new sheet', post({ key: s.key, action: 'sync', entries: [] }).error === 'login-needed');
check('ping ok', ping.ok && ping.products === 3, ping);

// 3. sync
function mk(id, fields) {
  return Object.assign({ id: id, date: today, time: '09:00', worker: 'Salimbhai', phone: 'Phone A', status: 'ok', createdAt: '2026-11-03T03:00:00.000Z', updatedAt: '2026-11-03T03:00:00.000Z' }, fields);
}
var e1 = mk('e1', { type: 'production', product: 'Y111', batches: 3, lines: [{ material: 'Y1', qty: 2.4, unit: 'kg' }, { material: 'Y5', qty: 0.9, unit: 'kg' }, { material: 'P2', qty: 0.3, unit: 'kg' }] });
var e2 = mk('e2', { type: 'waste', material: 'R1', qty: 50, unit: 'kg', entered: '2 × Bag (25 kg)', reason: 'spill', note: 'drum tipped', lines: [{ material: 'R1', qty: 50, unit: 'kg' }] });
var e3 = mk('e3', { type: 'waste', date: yesterday, product: 'Y48', batches: 0.5, reason: 'failed', lines: [{ material: 'Y1', qty: 0.25, unit: 'kg' }, { material: 'P2', qty: 0.1, unit: 'kg' }] });
var e4 = mk('e4', { type: 'production', product: 'Pink7', batches: 1, status: 'deleted', lines: [{ material: 'R1', qty: 0.6, unit: 'kg' }] });
var res = post({ key: s.key, token: adminTok, action: 'sync', phone: 'Phone A', worker: 'Salimbhai', appVersion: '0.1.0', entries: [e1, e2, e3, e4] });
check('sync ok', res.ok, res);
check('all ids acknowledged', res.saved.sort().join() === 'e1,e2,e3,e4', res.saved);
check('config returned', res.config && res.config.products.length === 3 && res.config.materials.length === 9);
check('4 entry rows', rows('Entries').length === 4, rows('Entries').length);
check('material use rows only for live entries (3+1+2)', rows('Material Use').length === 6, rows('Material Use').length);
var r0 = rows('Entries')[0];
check('date stays text, not a Date', typeof r0[0] === 'string' && r0[0] === today, String(r0[0]));
check('updated stays text', typeof r0[colOf_('updatedAt') - 1] === 'string');
check('reason label written', rows('Entries')[1][colOf_('reason') - 1] === 'Spill');
check('deleted shown as DELETED', rows('Entries')[3][colOf_('status') - 1] === 'DELETED');
check('readable raw text', r0[colOf_('rawText') - 1] === 'Y1 2.4 kg, Y5 0.9 kg, P2 0.3 kg', r0[colOf_('rawText') - 1]);
check('phone recorded under its Phone ID, renamed by the sync', rows('Phones').length === 1 && rows('Phones')[0][0] === 'Phone A' && rows('Phones')[0][4] === 'admin-phone-0001', rows('Phones'));

// 4. resend -> no duplicates
post({ key: s.key, token: adminTok, action: 'sync', phone: 'Phone A', entries: [e1, e2, e3, e4] });
check('resend makes no duplicates', rows('Entries').length === 4 && rows('Material Use').length === 6);

// 5. newer edit replaces row + material use
var e1b = Object.assign({}, e1, { batches: 5, updatedAt: '2026-11-03T03:10:00.000Z', lines: [{ material: 'Y1', qty: 4, unit: 'kg' }, { material: 'Y5', qty: 1.5, unit: 'kg' }, { material: 'P2', qty: 0.5, unit: 'kg' }] });
post({ key: s.key, token: adminTok, action: 'sync', phone: 'Phone A', entries: [e1b] });
var batchesNow = rows('Entries').filter(function (r) { return r[colOf_('id') - 1] === 'e1'; })[0][colOf_('batches') - 1];
check('edit updated batches', batchesNow === 5, batchesNow);
var y1Use = rows('Material Use').filter(function (r) { return r[9] === 'e1' && r[2] === 'Y1'; });
check('material use replaced, not doubled', y1Use.length === 1 && y1Use[0][3] === 4, y1Use);

// 6. older version ignored
post({ key: s.key, token: adminTok, action: 'sync', phone: 'Phone A', entries: [e1] });
batchesNow = rows('Entries').filter(function (r) { return r[colOf_('id') - 1] === 'e1'; })[0][colOf_('batches') - 1];
check('older version ignored', batchesNow === 5, batchesNow);

// 7. delete later
var e2del = Object.assign({}, e2, { status: 'deleted', updatedAt: '2026-11-03T03:20:00.000Z' });
post({ key: s.key, token: adminTok, action: 'sync', phone: 'Phone A', entries: [e2del] });
check('deleting removes its material use rows', rows('Material Use').filter(function (r) { return r[9] === 'e2'; }).length === 0);

// 8. second phone
var b1 = mk('b1', { phone: 'Phone B', worker: 'Son', type: 'production', product: 'Y48', batches: 2, time: '11:30', lines: [{ material: 'Y1', qty: 1, unit: 'kg' }, { material: 'Y5', qty: 1, unit: 'kg' }, { material: 'P2', qty: 0.4, unit: 'kg' }] });
post({ key: s.key, token: adminTok, action: 'sync', phone: 'Phone B', worker: 'Son', entries: [b1] });
check('still one phone row for the one logged-in phone', rows('Phones').length === 1);

// 9. owner edits recipes badly -> warnings (Recipes columns: 1-6 fixed, R1 = column 7)
var rec = sheet('Recipes');
rec.getRange(2, 7).setValue('12 kg');
rec.getRange(1, 16).setValue('Z9');
var cfg = readConfig_();
check('bad recipe value warned', cfg.warnings.some(function (w) { return w.indexOf('"12 kg" is not a number') >= 0; }), cfg.warnings);
check('unknown column warned', cfg.warnings.some(function (w) { return w.indexOf('"Z9"') >= 0; }), cfg.warnings);
rec.getRange(2, 7).setValue('');
rec.getRange(1, 16).setValue('');

// 9b. colors + categories
check('4 categories seeded', rows('Categories').length === 4, rows('Categories').length);
sheet('Materials').getRange(2, 8).setValue('#123abc');      // R1 color
sheet('Materials').getRange(3, 8).setValue('blue');         // R5 bad color
rec.getRange(2, 6).setValue(''); rec.getRange(3, 6).setValue(''); // clear own colors of products 1 and 2
rec.getRange(3, 5).setValue('Industrial Solvents');         // product 2 category
rec.getRange(4, 6).setValue('#ff00aa');                     // product 3 own color
cfg = readConfig_();
check('material color read', cfg.materials[0].color === '#123ABC', cfg.materials[0].color);
check('bad color warned', cfg.warnings.some(function (w) { return w.indexOf('"blue"') >= 0; }), cfg.warnings);
check('category read', cfg.products[1].category === 'Industrial Solvents' && cfg.categoryColors['Industrial Solvents'] === '#FF9F00');
var norm = normalizeConfig(cfg);
check('category color applied', norm.products[1].color === '#FF9F00', norm.products[1].color);
check('own color wins', norm.products[2].color === '#FF00AA', norm.products[2].color);
check('blank color gets palette', norm.products[0].color === PRODUCT_COLORS[0], norm.products[0].color);
check('material shades from config (S1 white, P2 purple)', norm.materials[5].color === '#FFFFFF' && norm.materials[8].color === '#A855F7', norm.materials.map(function (m) { return m.code + ' ' + m.color; }));
var fam = normalizeConfig({ materials: [{ code: 'R1' }, { code: 'R7' }, { code: 'Y2' }, { code: 'S9' }, { code: 'P4' }, { code: 'Z1' }] });
check('blank material colors follow R/Y/S/P families',
  fam.materials[0].color === MATERIAL_FAMILIES.R[0] && fam.materials[1].color === MATERIAL_FAMILIES.R[1] && fam.materials[2].color === MATERIAL_FAMILIES.Y[0] &&
  fam.materials[3].color === MATERIAL_FAMILIES.S[0] && fam.materials[4].color === MATERIAL_FAMILIES.P[0],
  fam.materials.map(function (m) { return m.code + ' ' + m.color; }));
sheet('Materials').getRange(3, 8).setValue('');
// owner moves the Color column to the end: still read by name
var data = rec.getDataRange().getValues();
var reordered = data.map(function (r) { var c = r.slice(); var color = c.splice(5, 1)[0]; c.push(color); return c; });
rec.getRange(1, 1, reordered.length, reordered[0].length).setValues(reordered);
cfg = readConfig_();
check('recipe columns found by name after moving', cfg.products[2].color === '#FF00AA' && cfg.products[0].recipe.Y1 === 0.8, [cfg.products[2].color, cfg.products[0].recipe]);

// 10. report action
var rep = post({ key: s.key, token: adminTok, action: 'report', day: today });
check('report returns month entries', rep.ok && rep.entries.length === 5, rep.entries && rep.entries.length);
var model = buildReportModel({ entries: rep.entries, config: rep.config, date: today, phones: rep.phones, source: 'sheet' });
check('today batches = 5 + 2', model.today.batches === 7, model.today.batches);
var y1 = model.today.materials.filter(function (m) { return m.code === 'Y1'; })[0];
check('Y1 today: 4 + 1 used', y1.used === 5 && y1.wasted === 0, y1);
var r1 = model.today.materials.filter(function (m) { return m.code === 'R1'; })[0];
check('R1 spill was deleted, so nothing wasted', r1.wasted === 0, r1);
var p2m = model.month.materials.filter(function (m) { return m.code === 'P2'; })[0];
check('P2 month: 0.5 + 0.4 used, 0.1 wasted', p2m.used === 0.9 && p2m.wasted === 0.1 && p2m.total === 1, p2m);
check('reason read back as key', model.month.reasons.length === 1 && model.month.reasons[0].reason === 'failed', model.month.reasons);

// 10b. month and year reports: totals worked out by the sheet, no entries sent
var mrep = post({ key: s.key, token: adminTok, action: 'report', period: 'month', periodKey: today.slice(0, 7) });
check('month report answers with totals, not entries', mrep.ok && mrep.period === 'month' && mrep.report && !mrep.entries, mrep);
check('month totals match the daily report\'s month', mrep.report.total.batches === model.month.batches && mrep.report.total.wasteCount === model.month.wasteCount, mrep.report && mrep.report.total);
check('month has one column per day, counted up to today', mrep.report.series.slots.length >= 28 && mrep.report.series.upTo === Number(today.slice(8, 10)) && mrep.report.to === today, mrep.report.series.upTo);
check('month report carries stock at its end', Array.isArray(mrep.report.stock));
var yrep = post({ key: s.key, token: adminTok, action: 'report', period: 'year', periodKey: today.slice(0, 4) });
check('year report: 12 months, same batches as this month', yrep.ok && yrep.report.series.slots.length === 12 && yrep.report.total.batches === model.month.batches && yrep.report.series.batches[Number(today.slice(5, 7)) - 1] === model.month.batches, yrep.report && yrep.report.series);
check('year report leaves out the per-entry waste list', yrep.report.total.waste.length === 0 && yrep.report.total.wasteCount === model.month.wasteCount);
var lastYear = post({ key: s.key, token: adminTok, action: 'report', period: 'year', periodKey: String(Number(today.slice(0, 4)) - 1) });
check('an empty year is zero, not an error', lastYear.ok && lastYear.report.total.batches === 0 && lastYear.report.workDays === 0, lastYear.report && lastYear.report.total);
var junk = post({ key: s.key, token: adminTok, action: 'report', period: 'month', periodKey: '2026-13' });
check('a bad month falls back to this month', junk.ok && junk.periodKey === today.slice(0, 7), junk.periodKey);
check('the daily report is unchanged without a period', post({ key: s.key, token: adminTok, action: 'report', day: today }).entries.length === 5);

// 11. sheet-column guard
var en = sheet('Entries');
en.getRange(1, 1).setValue('Day');
var bad = post({ key: s.key, token: adminTok, action: 'sync', phone: 'Phone A', entries: [mk('zz', { type: 'production', product: 'x', batches: 1, lines: [] })] });
check('renamed column is caught, not written', !bad.ok && bad.error.indexOf('sheet-columns-changed') === 0 && rows('Entries').length === 5, bad);
en.getRange(1, 1).setValue('Date');

// 12. daily email
setSetting_('Report hour', 0);
hourlyCheck();
check('email sent once', __mail.length === 1, __mail.length);
check('email to owner by default', __mail[0] && __mail[0].to === 'owner@example.com');
check('email subject', __mail[0] && __mail[0].subject.indexOf('Prism daily report') === 0, __mail[0] && __mail[0].subject);
check('email has html + text', __mail[0] && __mail[0].htmlBody.indexOf('<table') >= 0 && __mail[0].body.indexOf('== Today ==') >= 0);
check('last sent recorded as text', readSettings_().lastSent === today, readSettings_().lastSent);
hourlyCheck();
check('not sent twice in a day', __mail.length === 1, __mail.length);
setSetting_('Report email', 'boss@example.com, plant@example.com');
sendReportNow();
check('send-now uses Report email', __mail.length === 2 && __mail[1].to === 'boss@example.com, plant@example.com', __mail[1] && __mail[1].to);

// 13. doGet
check('doGet works', JSON.parse(doGet().getContent()).ok === true);

// 14. garbled text (Mac Roman copy) is repaired; good text is left alone
var garbled = [
  ['Sample \u00b7 1 batch = 1 kg', 'Sample \u00ac\u2211 1 batch = 1 kg'],
  ['\u0928\u092e\u0942\u0928\u093e \u00b7 1 \u092c\u0948\u091a = 1 kg', '\u2021\u00a7\u00ae\u2021\u00a7\u00c6\u2021\u2022\u00c7\u2021\u00a7\u00ae\u2021\u00a7\u00e6 \u00ac\u2211 1 \u2021\u00a7\u00a8\u2021\u2022\u00e0\u2021\u00a7\u00f6 = 1 kg'],
  ['\u092c\u094b\u0930\u0940', '\u2021\u00a7\u00a8\u2021\u2022\u00e3\u2021\u00a7\u221e\u2021\u2022\u00c4'],
  ['Prism \u2014 Daily report', 'Prism \u201a\u00c4\u00ee Daily report'],
  ['1\u201312 Nov', '1\u201a\u00c4\u00ec12 Nov'],
  ['caf\u00e9 \u270f\ufe0f \ud83d\udca7', 'caf\u221a\u00a9 \u201a\u00fa\u00e8\u00d4\u220f\u00e8 \uf8ff\u00fc\u00ed\u00df']
];
garbled.forEach(function (p) { check('fixes garbled ' + p[0], fixGarbled_(p[1]) === p[0], fixGarbled_(p[1])); });
check('fixes text garbled twice', fixGarbled_(garbled[1][1].split('').map(function (ch) {
  var b = []; unescape(encodeURIComponent(ch)).split('').forEach(function (c) { b.push(c.charCodeAt(0)); });
  return b.map(function (x) { return x < 128 ? String.fromCharCode(x) : MAC_ROMAN_.charAt(x - 128); }).join('');
}).join('')) === garbled[1][0]);
garbled.forEach(function (p) { check('leaves good text alone: ' + p[0], fixGarbled_(p[0]) === p[0]); });
check('leaves numbers and dates alone', fixGarbled_(25) === 25 && fixGarbled_('') === '');
check('leaves odd but real text alone', fixGarbled_('¬ 5 ∑') === '¬ 5 ∑' && fixGarbled_('Ä') === 'Ä');
sheet('Recipes').getRange(2, 3).setValue(garbled[0][1]);
sheet('Materials').getRange(2, 6).setValue(garbled[2][1]);
setup();
check('setup repairs garbled cells', sheet('Recipes').getRange(2, 3).getValue() === garbled[0][0] && sheet('Materials').getRange(2, 6).getValue() === garbled[2][0],
  [sheet('Recipes').getRange(2, 3).getValue(), sheet('Materials').getRange(2, 6).getValue()]);
check('repair leaves the rest of the sheet alone', rows('Recipes').length === 3 && rows('Materials').length === 9 && repairText_(__ss) === 0);

// 15. raw material stock
function sRow(code) { return rows('Stock').filter(function (r) { return r[0] === code; })[0]; }
function stockOf(list, code) { return list.filter(function (r) { return r.code === code; })[0]; }
var mailBefore = __mail.length;
var st = [
  mk('p0', { type: 'production', product: 'Y111', batches: 1, date: yesterday, time: '08:00', lines: [{ material: 'S2', qty: 5, unit: 'kg' }] }),
  mk('st1', { type: 'stock', move: 'in', material: 'S2', qty: 100, unit: 'kg', date: yesterday, time: '10:00', worker: 'Owner', phone: 'Admin', note: 'delivery', lines: [{ material: 'S2', qty: 100, unit: 'kg' }] }),
  mk('p1', { type: 'production', product: 'Y111', batches: 1, time: '09:00', lines: [{ material: 'S2', qty: 30, unit: 'kg' }] }),
  mk('w1', { type: 'waste', material: 'S2', qty: 10, unit: 'kg', reason: 'spill', lines: [{ material: 'S2', qty: 10, unit: 'kg' }] }),
  mk('st2', { type: 'stock', move: 'out', material: 'S2', qty: 5, unit: 'kg', time: '12:00', worker: 'Owner', phone: 'Admin', lines: [{ material: 'S2', qty: 5, unit: 'kg' }] }),
];
res = post({ key: s.key, token: adminTok, action: 'sync', phone: 'Admin', worker: 'Owner', entries: st });
check('stock entries sync', res.ok && res.saved.length === 5, res);
var stRows = rows('Entries').filter(function (r) { return r[colOf_('id') - 1] === 'st1' || r[colOf_('id') - 1] === 'st2'; });
check('stock rows labelled Stock in / Stock out', stRows.length === 2 && stRows[0][colOf_('type') - 1] === 'Stock in' && stRows[1][colOf_('type') - 1] === 'Stock out', stRows.map(function (r) { return r[colOf_('type') - 1]; }));
check('stock in Material Use', rows('Material Use').filter(function (r) { return r[9] === 'st1' && r[1] === 'Stock in' && r[3] === 100; }).length === 1);
var back = readAllEntries_().filter(function (e) { return e.id === 'st2'; })[0];
check('stock entry read back with direction', back.type === 'stock' && back.move === 'out' && back.qty === 5, back);
var stockNow = stockNow_();
var s2 = stockOf(stockNow, 'S2');
check('S2 left = 100 - 5 removed - 30 used - 10 wasted (batch before first stock ignored)', s2.tracked && s2.left === 55 && s2.used === 30 && s2.wasted === 10 && s2.removed === 5, s2);
check('S2 today: 5 removed, 30 used, 10 wasted', s2.day.removed === 5 && s2.day.used === 30 && s2.day.wasted === 10 && s2.day.added === 0, s2.day);
check('S2 counted since yesterday', s2.since === yesterday, s2.since);
check('materials without stock are not tracked', !stockOf(stockNow, 'Y1').tracked && stockOf(stockNow, 'Y1').left === 0);
check('stock yesterday = 100', stockOf(computeStock(readAllEntries_(), readConfig_(), yesterday), 'S2').left === 100);
check('Stock tab written', sRow('S2') && sRow('S2')[7] === 55 && sRow('S2')[9] === 'OK' && sRow('S2')[2] === yesterday, sRow('S2'));
check('Stock tab: untracked shown as not counted', sRow('Y1')[2] === 'not counted yet' && sRow('Y1')[7] === '', sRow('Y1'));
check('no alert email without an alert level', __mail.length === mailBefore, __mail.length - mailBefore);
var model2 = buildReportModel({ entries: readAllEntries_(), config: readConfig_(), date: today, source: 'sheet' });
check('stock entries are not counted as production or a worker', model2.today.workers.every(function (w) { return w.worker !== 'Owner'; }) && model2.today.entryCount === model.today.entryCount + 2, model2.today.workers);

// alert level from the admin app
var bad1 = post({ key: s.key, token: adminTok, action: 'setLowStock', material: 'S2', value: 'lots' });
check('bad alert level rejected', !bad1.ok && bad1.error === 'bad-number', bad1);
var bad2 = post({ key: s.key, token: adminTok, action: 'setLowStock', material: 'Q9', value: 5 });
check('unknown material rejected', !bad2.ok && bad2.error === 'unknown-material', bad2);
var setRes = post({ key: s.key, token: adminTok, action: 'setLowStock', material: 'S2', value: 60 });
check('alert level saved', setRes.ok && stockOf(setRes.config.materials, 'S2').lowStock === 60 && sheet('Materials').getRange(8, 9).getValue() === 60, setRes);
check('Materials has the alert column', sheet('Materials').getRange(1, 9).getValue() === 'Low stock alert');
check('S2 now low (55 < 60)', stockOf(setRes.stock, 'S2').low && sRow('S2')[9] === 'LOW');
check('low stock email sent at once', __mail.length === mailBefore + 1 && __mail[__mail.length - 1].subject.indexOf('low stock') >= 0 && __mail[__mail.length - 1].subject.indexOf('S2') >= 0, __mail[__mail.length - 1] && __mail[__mail.length - 1].subject);
check('low stock email lists left + alert level', __mail[__mail.length - 1].htmlBody.indexOf('55 kg') >= 0 && __mail[__mail.length - 1].htmlBody.indexOf('60 kg') >= 0);
post({ key: s.key, token: adminTok, action: 'sync', phone: 'Admin', entries: [mk('p2', { type: 'production', product: 'Y111', batches: 1, time: '13:00', lines: [{ material: 'S2', qty: 1, unit: 'kg' }] })] });
hourlyCheck();
check('no repeat email while still low', __mail.length === mailBefore + 1, __mail.length - mailBefore);
post({ key: s.key, token: adminTok, action: 'sync', phone: 'Admin', entries: [mk('st3', { type: 'stock', move: 'in', material: 'S2', qty: 50, unit: 'kg', time: '14:00', lines: [{ material: 'S2', qty: 50, unit: 'kg' }] })] });
check('back above the alert level after a delivery', stockOf(stockNow_(), 'S2').left === 104 && !stockOf(stockNow_(), 'S2').low && sRow('S2')[9] === 'OK');
post({ key: s.key, token: adminTok, action: 'sync', phone: 'Admin', entries: [mk('p3', { type: 'production', product: 'Y111', batches: 1, time: '15:00', lines: [{ material: 'S2', qty: 50, unit: 'kg' }] })] });
check('falling low again emails again', __mail.length === mailBefore + 2, __mail.length - mailBefore);
var del3 = Object.assign({}, st[4], { status: 'deleted', updatedAt: '2026-11-03T04:00:00.000Z' });
post({ key: s.key, token: adminTok, action: 'sync', phone: 'Admin', entries: [del3] });
check('deleting a stock entry undoes it', stockOf(stockNow_(), 'S2').left === 59, stockOf(stockNow_(), 'S2').left);

// stock + report actions, daily email
var stockRes = post({ key: s.key, token: adminTok, action: 'stock' });
check('stock action', stockRes.ok && stockOf(stockRes.stock, 'S2').left === 59 && stockRes.today === today, stockRes);

// stock planning: days left, safety stock, reorder point, order size
check('z for 95% / 99% service', Math.abs(zForService(95) - 1.6449) < 0.001 && Math.abs(zForService(99) - 2.3263) < 0.001, [zForService(95), zForService(99)]);
var pe = [];
for (var pi = 1; pi <= 30; pi++) pe.push({ date: addDays('2026-11-01', pi - 1), type: 'production', batches: 1, lines: [{ material: 'Y1', qty: pi % 2 ? 10 : 20, unit: 'kg' }] });
pe.push({ date: '2026-10-20', time: '08:00', type: 'stock', move: 'in', lines: [{ material: 'Y1', qty: 1000, unit: 'kg' }] });
var pst = computeStock(pe, { materials: [{ code: 'Y1', unit: 'kg' }] }, '2026-12-01');
var pl = planStock(pst, pe, '2026-12-01', {}, { Y1: { leadTime: 10 } }).rows.Y1;
check('plan: average use 15 a day, 36.6 days left', pl.avgDaily === 15 && pl.daysLeft === 36.6, pl);
check('plan: reorder point = 15 x 10 + 1.645 x s x sqrt(10)', pl.reorderPoint === 176.5 && pl.safetyStock === 26.5, pl);
check('plan: order size = sqrt(2 x 5475 x 500 / 25)', pl.orderQty === 468, pl.orderQty);
check('plan: untyped values are marked demo, typed ones not', pl.demo.join() === 'orderCost,unitCost' && pl.leadTime === 10, pl.demo);
check('plan: nothing used = no days left and no order size', planStock(pst, [], '2026-12-01', {}, {}).rows.Y1.daysLeft === null && planStock(pst, [], '2026-12-01', {}, {}).rows.Y1.orderQty === 0);
check('the plain stock action stays light (no plan)', !stockRes.plan && !stockRes.forecast);
var planRes = post({ key: s.key, token: adminTok, action: 'planning' });
check('planning action carries the plan', planRes.ok && planRes.plan && planRes.plan.rows.S2 && planRes.plan.settings.serviceLevel === 95 && planRes.plan.rows.S2.demo.indexOf('leadTime') >= 0, planRes.plan && planRes.plan.settings);
check('planning action carries the forecast and waste cost', planRes.forecast && planRes.forecast.days.length === 30 && planRes.losses && planRes.losses.months.length === 12 && planRes.losses.windows['30'], planRes.forecast && planRes.forecast.days.length);

// forecast: two Mondays of 3 batches of Y111 (2 kg Y1 each), Sundays off
var fcfg = { products: [{ name: 'Y111', recipe: { Y1: 2 } }], materials: [{ code: 'Y1', unit: 'kg' }] };
var fe = [{ date: '2026-11-30', type: 'production', product: 'Y111', batches: 3, lines: [{ material: 'Y1', qty: 6, unit: 'kg' }] },
  { date: '2026-12-07', type: 'production', product: 'Y111', batches: 3, lines: [{ material: 'Y1', qty: 6, unit: 'kg' }] },
  { date: '2026-11-25', time: '08:00', type: 'stock', move: 'in', lines: [{ material: 'Y1', qty: 20, unit: 'kg' }] }];
var fst = computeStock(fe, fcfg, '2026-12-09');
var fpl = planStock(fst, fe, '2026-12-09', {}, { Y1: { leadTime: 3 } });
var fc = forecastNeeds(fe, fcfg, fst, fpl, '2026-12-09', { weeks: 2, horizon: 30 });
check('forecast: Mondays only, 3 batches each', fc.products[0].name === 'Y111' && fc.perDay.filter(function (v) { return v > 0; }).length === 4 && fc.perDay[4] === 3 && fc.totalNext === 12, fc.perDay);
var fy1 = fc.materials.filter(function (m) { return m.code === 'Y1'; })[0];
check('forecast: 24 kg Y1 in the recipes is 26.7 with the loss, 8 left, runs out the 2nd Monday, order 3 days before', fy1.need === 26.7 && fy1.left === 8 && fy1.shortfall === 18.7 && fy1.runOut === '2026-12-21' && fy1.orderBy === '2026-12-18' && fy1.status === 'later', fy1);
check('forecast: a material nobody uses is "none"', forecastNeeds(fe, { products: [], materials: [{ code: 'Y1' }] }, fst, fpl, '2026-12-09', {}).materials[0].status === 'none');

// most important materials (ABC)
var ab = abcRank({ rows: { A1: { unit: 'kg', yearlyUse: 1000, unitCost: 80, demo: [] }, B1: { unit: 'kg', yearlyUse: 100, unitCost: 100, demo: ['unitCost'] }, C1: { unit: 'kg', yearlyUse: 10, unitCost: 10, demo: [] }, Z1: { unit: 'kg', yearlyUse: 0, unitCost: 10, demo: [] } } });
check('ABC: 80% of the money is A, next B, rest C', ab.rows.map(function (r) { return r.code + r.cls; }).join() === 'A1A,B1B,C1C,Z1C' && ab.total === 90100 && ab.rows[1].demoCost, ab.rows);

// waste cost
var we = [{ date: '2026-12-08', type: 'waste', reason: 'spill', worker: 'Son', material: 'S1', lines: [{ material: 'S1', qty: 2, unit: 'kg' }] },
  { date: '2026-12-01', type: 'production', product: 'Y111', batches: 1, lines: [{ material: 'S1', qty: 8, unit: 'kg' }] },
  { date: '2026-06-01', type: 'waste', reason: 'failed', worker: 'Son', product: 'Y111', batches: 1, lines: [{ material: 'S1', qty: 4, unit: 'kg' }] }];
var wl = wasteLosses(we, {}, { rows: { S1: { unitCost: 50 } } }, '2026-12-09');
check('waste cost: last 30 days = 2 kg x 50', wl.windows['30'].cost === 100 && wl.windows['30'].materials[0].rate === 20 && wl.windows['30'].reasons[0].reason === 'spill', wl.windows['30']);
check('waste cost: a year counts the June batch too, and its month', wl.windows['365'].cost === 300 && wl.windows['365'].spoiled === 1 && wl.months[11].cost === 100 && wl.months[5].key === '2026-06' && wl.months[5].cost === 200, wl.months);
// smart alerts
var al = spotAlerts(pe, pst, planStock(pst, pe, '2026-12-01', {}, { Y1: { leadTime: 40 } }), null, '2026-12-01');
check('alerts: order now, never counted, no price; most urgent first', al.map(function (a) { return a.kind; }).join() === 'orderNow,countNever,noPrice' && al[0].code === 'Y1' && al[0].go === 'reorder/Y1' && al[0].level === 'bad' && al[0].left === pst[0].left && al[2].codes === 'Y1', al);
check('alerts: nothing to order with a short delivery time', spotAlerts(pe, pst, planStock(pst, pe, '2026-12-01', {}, { Y1: { leadTime: 3 } }), null, '2026-12-01').filter(function (a) { return a.code; }).length === 0);
var outE = pe.slice(0, 30).concat([{ date: '2026-10-20', time: '08:00', type: 'stock', move: 'in', lines: [{ material: 'Y1', qty: 450, unit: 'kg' }] }]);
var outSt = computeStock(outE, { materials: [{ code: 'Y1', unit: 'kg' }] }, '2026-12-01');
var outAl = spotAlerts(outE, outSt, planStock(outSt, outE, '2026-12-01', {}, {}), null, '2026-12-01');
check('alerts: out of stock says how much to order', outAl[0].kind === 'out' && outAl[0].qty > 0, outAl[0]);
var ae = [];
for (var ad = '2026-07-01'; ad <= '2026-12-22'; ad = addDays(ad, 1)) ae.push({ date: ad, type: 'production', product: 'Y111', batches: 1, worker: ae.length % 2 ? 'Ravi' : 'Asha', lines: [{ material: 'Y1', qty: 10, unit: 'kg' }] });
for (var aw = '2026-07-05'; aw <= '2026-11-30'; aw = addDays(aw, 10)) ae.push({ date: aw, type: 'waste', reason: 'spill', worker: 'Asha', material: 'Y1', lines: [{ material: 'Y1', qty: 1, unit: 'kg' }] });
['2026-12-05', '2026-12-10', '2026-12-15'].forEach(function (d) { ae.push({ date: d, type: 'waste', reason: 'spill', worker: 'Ravi', material: 'Y1', lines: [{ material: 'Y1', qty: 4, unit: 'kg' }] }); });
ae.push({ date: '2026-11-15', time: '09:00', type: 'stock', move: 'in', entered: 'Stock count: 5000 kg counted, app had 0', lines: [{ material: 'Y1', qty: 5000, unit: 'kg' }] });
var aSt = computeStock(ae, { materials: [{ code: 'Y1', unit: 'kg' }] }, '2026-12-30');
var al2 = spotAlerts(ae, aSt, planStock(aSt, ae, '2026-12-30', {}, {}), null, '2026-12-30');
check('alerts: waste up, fewer batches, one person\'s waste, count due, no price', al2.map(function (a) { return a.kind; }).join() === 'wasteUp,batchesDown,workerWaste,countDue,noPrice', al2);
check('alerts: Y1 waste 5.2% against 1% usual', al2[0].code === 'Y1' && al2[0].now === 5.2 && al2[0].usual === 1, al2[0]);
check('alerts: no batches in 7 days, usually 7', al2[1].now === 0 && al2[1].usual === 7 && al2[1].go === 'report', al2[1]);
check('alerts: Ravi wasted 9.8%, everyone else 0%', al2[2].name === 'Ravi' && al2[2].now === 9.8 && al2[2].others === 0, al2[2]);
check('alerts: last count 45 days ago', al2[3].days === 45 && al2[3].last === '2026-11-15', al2[3]);
check('planning action carries the alerts', Array.isArray(planRes.alerts), planRes.alerts);
var sp = post({ key: s.key, token: adminTok, action: 'savePlanning', global: { serviceLevel: 99, leadTime: 5 } });
check('global planning saved in Settings', sp.ok && readSettings_() && sp.plan.settings.serviceLevel === 99 && sp.plan.settings.leadTime === 5 && sp.plan.raw.serviceLevel === '99', sp.plan && sp.plan.settings);
check('a service level of 100% is refused', post({ key: s.key, token: adminTok, action: 'savePlanning', global: { serviceLevel: 100 } }).error === 'bad-number');
var spm = post({ key: s.key, token: adminTok, action: 'savePlanning', material: 'S2', leadTime: 12, orderCost: 800 });
var mHead = sheet('Materials').getRange(1, 1, 1, sheet('Materials').getLastColumn()).getValues()[0];
check('a material\'s own lead time goes in new Materials columns', spm.ok && mHead.indexOf('Lead time (days)') >= 9 && mHead.indexOf('Order cost') >= 9 && spm.plan.rows.S2.leadTime === 12 && spm.plan.rows.S2.orderCost === 800 && spm.plan.own.S2.leadTime === '12', mHead);
check('other materials keep the global lead time', spm.plan.rows.S1.leadTime === 5);
check('phones still read the Materials tab after the new columns', readConfig_().materials.length === 9 && readConfig_().warnings.filter(function (w) { return w.indexOf('Materials') === 0; }).length === 0, readConfig_().warnings);
check('clearing a material value goes back to the global one', post({ key: s.key, token: adminTok, action: 'savePlanning', material: 'S2', leadTime: '' }).plan.rows.S2.leadTime === 5);
post({ key: s.key, token: adminTok, action: 'savePlanning', global: { serviceLevel: '', leadTime: '' } });
var repRes = post({ key: s.key, token: adminTok, action: 'report', day: today });
check('report action includes stock', repRes.ok && stockOf(repRes.stock, 'S2').left === 59);
sendReportNow();
var daily = __mail[__mail.length - 1];
check('daily email has the stock section', daily.htmlBody.indexOf('Raw material stock') >= 0 && daily.htmlBody.indexOf('59 kg') >= 0 && daily.body.indexOf('== Raw material stock') >= 0, daily.body);
check('daily email warns about low stock at the top', daily.htmlBody.indexOf('Low stock: S2') >= 0 && daily.htmlBody.indexOf('Low stock: S2') < daily.htmlBody.indexOf('Raw material stock'));
var clr = post({ key: s.key, token: adminTok, action: 'setLowStock', material: 'S2', value: '' });
check('alert level cleared', clr.ok && stockOf(clr.config.materials, 'S2').lowStock === 0 && !stockOf(clr.stock, 'S2').low && sheet('Materials').getRange(8, 9).getValue() === '');
setup();
check('setup keeps stock tab + alert column', sheet('Stock') && sRow('S2')[7] === 59 && sheet('Materials').getRange(1, 9).getValue() === 'Low stock alert');

// 16. spoiled batch that was already recorded as made
var oldSheetHead = sheet('Entries').getRange(1, colOf_('madeBefore')).getValue();
check('Entries has the Already made column', oldSheetHead === 'Already made', oldSheetHead);
[colOf_('madeBefore'), colOf_('userId'), colOf_('sentBy'), colOf_('phoneId')].forEach(function (c) { sheet('Entries').getRange(1, c).setValue(''); });
var spoilA = mk('sp1', { type: 'waste', product: 'Y111', batches: 1, reason: 'failed', madeBefore: true, time: '16:00', lines: [{ material: 'S2', qty: 7, unit: 'kg' }] });
var spoilB = mk('sp2', { type: 'waste', product: 'Y111', batches: 1, reason: 'failed', madeBefore: false, time: '16:05', lines: [{ material: 'S2', qty: 3, unit: 'kg' }] });
var before16 = stockOf(stockNow_(), 'S2').left;
res = post({ key: s.key, token: adminTok, action: 'sync', phone: 'Phone A', entries: [spoilA, spoilB] });
check('older sheet gets the new column headers by itself', res.ok && sheet('Entries').getRange(1, colOf_('madeBefore')).getValue() === 'Already made' && sheet('Entries').getRange(1, colOf_('phoneId')).getValue() === 'Phone ID', res);
var spRow = rows('Entries').filter(function (r) { return r[colOf_('id') - 1] === 'sp1'; })[0];
check('Already made written as Yes', spRow[colOf_('madeBefore') - 1] === 'Yes', spRow[colOf_('madeBefore') - 1]);
var spBack = readAllEntries_().filter(function (e) { return e.id === 'sp1' || e.id === 'sp2'; });
check('Already made read back', spBack[0].madeBefore === true && spBack[1].madeBefore === false, spBack);
check('only the not-recorded spoiled batch is taken off stock (3 kg, not 7)', stockOf(stockNow_(), 'S2').left === before16 - 3, [before16, stockOf(stockNow_(), 'S2').left]);
check('no Material Use rows for the already-made batch', rows('Material Use').filter(function (r) { return r[9] === 'sp1'; }).length === 0 && rows('Material Use').filter(function (r) { return r[9] === 'sp2'; }).length === 1);
var m16 = buildReportModel({ entries: readAllEntries_(), config: readConfig_(), date: today, source: 'sheet' });
var s2w = m16.today.materials.filter(function (m) { return m.code === 'S2'; })[0];
check('report: already-made batch is listed as waste but its raw material is not counted again', s2w.wasted === 13 && m16.today.waste.some(function (w) { return w.madeBefore; }), s2w);
check('email text marks it', renderReportText(m16, 'en').indexOf('already counted in Batches made') >= 0);
var matWaste = cleanEntry_({ id: 'x', type: 'waste', material: 'S2', qty: 1, madeBefore: true, lines: [] });
check('raw material waste can never be marked already made', matWaste.madeBefore === false);

// 17. the owner corrects a number by hand in the Entries tab
function rowNum(id) { return rows('Entries').findIndex(function (r) { return r[colOf_('id') - 1] === id; }) + 2; }
function entryBack(id) { return readAllEntries_().filter(function (e) { return e.id === id; })[0]; }
post({ key: s.key, token: adminTok, action: 'sync', phone: 'Phone A', entries: [
  mk('h0', { type: 'stock', move: 'in', material: 'S3', qty: 100, unit: 'kg', time: '16:00', lines: [{ material: 'S3', qty: 100, unit: 'kg' }] }),
  mk('h1', { type: 'production', product: 'Y111', batches: 4, time: '17:00', lines: [{ material: 'S3', qty: 8, unit: 'kg' }] }),
] });
check('S3 before any hand edit: 100 in, 8 used', stockOf(stockNow_(), 'S3').left === 92, stockOf(stockNow_(), 'S3').left);
sheet('Entries').getRange(rowNum('h1'), colOf_('batches')).setValue(1); // 4 batches -> 1
check('hand-edited Batches scales the raw material (8 -> 2)', entryBack('h1').lines[0].qty === 2, entryBack('h1').lines);
check('hand-edited Batches moves the stock with it (92 -> 98)', stockOf(stockNow_(), 'S3').left === 98, stockOf(stockNow_(), 'S3').left);
var handModel = buildReportModel({ entries: readAllEntries_(), config: readConfig_(), date: today, source: 'sheet' });
check('the report follows the hand edit', handModel.today.materials.filter(function (m) { return m.code === 'S3'; })[0].used === 2);

post({ key: s.key, token: adminTok, action: 'sync', phone: 'Phone A', entries: [
  mk('h2', { type: 'waste', material: 'S3', qty: 10, unit: 'kg', reason: 'spill', time: '18:00', lines: [{ material: 'S3', qty: 10, unit: 'kg' }] }) ] });
check('waste of 10 kg takes S3 to 88', stockOf(stockNow_(), 'S3').left === 88, stockOf(stockNow_(), 'S3').left);
sheet('Entries').getRange(rowNum('h2'), colOf_('qty')).setValue(4); // 10 kg -> 4
check('hand-edited Qty scales the waste too (88 -> 94)', stockOf(stockNow_(), 'S3').left === 94, stockOf(stockNow_(), 'S3').left);
sheet('Entries').getRange(rowNum('h2'), colOf_('linesJson')).setValue('[{"material":"S3","qty":4,"unit":"kg"}]');
sheet('Entries').getRange(rowNum('h2'), colOf_('qty')).setValue(2);
check('a row written by an older version is read, but cannot follow the edit', entryBack('h2').lines[0].qty === 4, entryBack('h2').lines);

// 18. the owner inserts a column in the Materials tab
var mSheet = sheet('Materials');
mSheet.data = mSheet.data.map(function (r, i) { var c = r.slice(); c.splice(2, 0, i === 0 ? 'Supplier' : 'ACME'); return c; });
var cfgIns = readConfig_();
check('an inserted Materials column does not scramble the materials',
  cfgIns.materials[0].code === 'R1' && cfgIns.materials[0].unit === 'kg' && cfgIns.materials[0].containers.length === 1 && cfgIns.materials[0].containers[0].size === 25,
  cfgIns.materials[0]);
check('and raises no false warnings', !cfgIns.warnings.some(function (w) { return w.indexOf('Materials') === 0; }), cfgIns.warnings);
var lowIns = post({ key: s.key, token: adminTok, action: 'setLowStock', material: 'S3', value: 7 });
check('the alert level still goes into the right column', lowIns.ok && stockOf(lowIns.config.materials, 'S3').lowStock === 7, lowIns.error || lowIns.config);
mSheet.data = mSheet.data.map(function (r) { var c = r.slice(); c.splice(2, 1); return c; });
check('and is still there once the extra column goes', stockOf(readConfig_().materials, 'S3').lowStock === 7);
mSheet.getRange(1, 2).setValue('Naam');
check('a renamed heading is reported', readConfig_().warnings.some(function (w) { return w.indexOf('"Name" column heading') >= 0; }), readConfig_().warnings);
mSheet.getRange(1, 2).setValue('Name');

// 19. text that starts with "=" must never become a live formula
function fmtOf(tab, dataRow, col0) { return (sheet(tab).formats[dataRow] || {})[col0] || ''; }
post({ key: s.key, token: adminTok, action: 'sync', phone: '=2+2', worker: '=1+1', entries: [
  mk('fz', { type: 'waste', material: '=A1', qty: 1, unit: '=B2', reason: 'spill', worker: '=IMPORTDATA("http://x.co")', phone: '=2+2', lines: [{ material: '=A1', qty: 1, unit: 'kg' }] }) ] });
var fzRow = rowNum('fz') - 1; // 0-based into the fake sheet's data
check('every text column of Entries is stored as plain text',
  ['material', 'unit', 'rawText', 'worker', 'phone', 'reason', 'type', 'status'].every(function (f) { return fmtOf('Entries', fzRow, colOf_(f) - 1) === '@'; }));
check('the two number columns of Entries are left as numbers',
  ['batches', 'qty'].every(function (f) { return fmtOf('Entries', fzRow, colOf_(f) - 1) !== '@'; }));
var useRow = sheet('Material Use').data.findIndex(function (r) { return r[9] === 'fz'; });
check('Material Use: every column but Qty is plain text',
  USE_TEXT_COLS.every(function (c) { return fmtOf('Material Use', useRow, c - 1) === '@'; }) && fmtOf('Material Use', useRow, 3) !== '@');
var phoneRow = sheet('Phones').data.findIndex(function (r) { return r[0] === '=2+2'; });
check('Phones: every column is plain text', [0, 1, 2, 3].every(function (c) { return fmtOf('Phones', phoneRow, c) === '@'; }));
check('Stock: the name and date columns are plain text', fmtOf('Stock', 1, 0) === '@' && fmtOf('Stock', 1, 1) === '@' && fmtOf('Stock', 1, 2) === '@');

// 20. impossible amounts and dates
var s3Before = stockOf(stockNow_(), 'S3').left;
post({ key: s.key, token: adminTok, action: 'sync', phone: 'Phone A', entries: [
  mk('neg', { type: 'waste', material: 'S3', qty: -500, unit: 'kg', reason: 'spill', time: '19:00', lines: [{ material: 'S3', qty: -500, unit: 'kg' }] }) ] });
check('a negative waste can never ADD to stock', stockOf(stockNow_(), 'S3').left === s3Before, [s3Before, stockOf(stockNow_(), 'S3').left]);
check('a phone clock years out lands on the sheet\'s today', cleanEntry_({ id: 'd1', type: 'production', date: '2031-01-01' }).date === today);
check('a date years in the past lands on today too', cleanEntry_({ id: 'd2', type: 'production', date: '2019-05-05' }).date === today);
check('yesterday is still kept', cleanEntry_({ id: 'd3', type: 'production', date: yesterday }).date === yesterday);

// 21. phones that stopped being used
var phoneModel = buildReportModel({ entries: [], config: readConfig_(), date: today, source: 'sheet', phones: [
  { phone: 'Old phone', lastSync: addDays(today, -40) + ' 10:00', worker: 'X' },
  { phone: 'Today phone', lastSync: today + ' 08:00', worker: 'Y' },
  { phone: 'Quiet phone', lastSync: addDays(today, -2) + ' 08:00', worker: 'Z' },
] });
var phoneHtml = renderReportHtml(phoneModel, 'en');
check('only a phone seen in the last week is warned about', (phoneHtml.match(/NOT sent today/g) || []).length === 1, (phoneHtml.match(/NOT sent today/g) || []).length);
check('the long-gone phone is still listed, just not warned about', phoneHtml.indexOf('Old phone') >= 0);
check('the plain-text report warns about the same one only', (renderReportText(phoneModel, 'en').match(/NOT sent today/g) || []).length === 1);

// 22. the weekly backup, emailed as CSV so it needs no Drive permission
var mailBeforeBackup = __mail.length;
var bStamp = weeklyBackup();
check('a backup is sent', bStamp === today && __mail.length === mailBeforeBackup + 1, [bStamp, __mail.length - mailBeforeBackup]);
var backupMail = __mail[__mail.length - 1];
check('its subject says the day and how many entries', /backup - \d{4}-\d{2}-\d{2} \(\d+ entries\)$/.test(backupMail.subject), backupMail.subject);
var attached = (backupMail.attachments || []).map(function (f) { return f.getName(); });
check('the tabs that cannot be worked out again are attached',
  attached.length === 9 && attached.some(function (n) { return n.indexOf('Sales-') === 0; }) && attached.some(function (n) { return n.indexOf('Entries-') === 0; }) && attached.some(function (n) { return n.indexOf('Recipes-') === 0; }) &&
  attached.some(function (n) { return n.indexOf('Materials-') === 0; }) && attached.some(function (n) { return n.indexOf('Users-') === 0; }) &&
  attached.some(function (n) { return n.indexOf('Categories-') === 0; }), attached);
check('the derived tabs are NOT attached', !attached.some(function (n) { return /^(Material-Use|Stock|Finished-Stock)-/.test(n); }), attached);
check('the secret key is nowhere in the backup',
  !attached.some(function (n) { return n.indexOf('Settings-') === 0; }) &&
  (backupMail.attachments || []).every(function (f) { return f.getDataAsString().indexOf(s.key) < 0; }) &&
  backupMail.body.indexOf(s.key) < 0);
var entriesCsv = (backupMail.attachments || []).filter(function (f) { return f.getName().indexOf('Entries-') === 0; })[0].getDataAsString();
check('the entries CSV has a header row and one line per entry',
  entriesCsv.split('\n')[0].indexOf('Date,Time,Type') === 0 && entriesCsv.split('\n').length === sheet('Entries').getLastRow(),
  [entriesCsv.split('\n')[0].slice(0, 20), entriesCsv.split('\n').length, sheet('Entries').getLastRow()]);
check('a comma or a quote in a note cannot break the columns',
  csvCell_('spill, then "mopped"') === '"spill, then ""mopped"""', csvCell_('spill, then "mopped"'));
check('a note with a comma survives the round trip', (function () {
  var row = ['x,y', 'he said "hi"', 'plain'];
  return row.map(csvCell_).join(',') === '"x,y","he said ""hi""",plain';
})());
check('the backup time is recorded in Settings', /^\d{4}-\d{2}-\d{2} /.test(readSettings_().lastBackup || ''), readSettings_().lastBackup);
check('the backup asks for no Drive access', typeof DriveApp === 'undefined');
setup();
check('setup keeps one of each trigger', __triggers.filter(function (t) { return t.fn === 'weeklyBackup'; }).length === 1 && __triggers.filter(function (t) { return t.fn === 'hourlyCheck'; }).length === 1, __triggers.map(function (t) { return t.fn; }));
var usersCsv = (backupMail.attachments || []).filter(function (f) { return f.getName().indexOf('Users-') === 0; })[0].getDataAsString();
check('the people CSV has no PINs or invite codes', usersCsv.indexOf('Admin') >= 0 && !rows('Users').some(function (r) { return r[4] && usersCsv.indexOf(r[4]) >= 0; }), usersCsv);
check('the backup runs on a Sunday', __triggers.filter(function (t) { return t.fn === 'weeklyBackup'; })[0].day === 'SUNDAY');

// 23. the admin app adding, changing and removing products
function productIn(res, name) { return (res.config.products || []).filter(function (p) { return p.name === name; })[0]; }
function recipeRows(name) { return rows('Recipes').filter(function (r) { return r[0] === name; }); }
function recipeHead() { var sh = sheet('Recipes'); return sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String); }

var addRes = post({ key: s.key, token: adminTok, action: 'saveProduct', name: 'Blue9', name_hi: 'ब्लू9', batchNote: '1 batch = 20 kg', recipe: { S1: 1.5, P2: 0.25 } });
check('a new product is added', addRes.ok && addRes.created === true, addRes);
check('with its recipe', (productIn(addRes, 'Blue9') || {}).recipe && productIn(addRes, 'Blue9').recipe.S1 === 1.5 && productIn(addRes, 'Blue9').recipe.P2 === 0.25, productIn(addRes, 'Blue9'));
check('with its Hindi name and note', productIn(addRes, 'Blue9').batchNote === '1 batch = 20 kg' && productIn(addRes, 'Blue9').name_hi.length > 0, productIn(addRes, 'Blue9'));
check('as exactly one row in the Recipes tab', recipeRows('Blue9').length === 1, recipeRows('Blue9').length);

var chg = post({ key: s.key, token: adminTok, action: 'saveProduct', name: 'Blue9', recipe: { S1: 2 } });
check('changing it does not add a second row', chg.ok && chg.created === false && recipeRows('Blue9').length === 1, [chg.created, recipeRows('Blue9').length]);
check('an amount cleared in the app is cleared in the sheet', productIn(chg, 'Blue9').recipe.S1 === 2 && !('P2' in productIn(chg, 'Blue9').recipe), productIn(chg, 'Blue9').recipe);

// a colour the owner typed into the sheet must survive an edit from the app
var colorCol = recipeHead().indexOf('Color') + 1;
var blueRow = rows('Recipes').findIndex(function (r) { return r[0] === 'Blue9'; }) + 2;
sheet('Recipes').getRange(blueRow, colorCol).setValue('#123456');
post({ key: s.key, token: adminTok, action: 'saveProduct', name: 'Blue9', recipe: { S1: 2 } });
check('a colour set in the sheet is not wiped by the app', readConfig_().products.filter(function (p) { return p.name === 'Blue9'; })[0].color === '#123456',
  readConfig_().products.filter(function (p) { return p.name === 'Blue9'; })[0].color);

var withY8 = post({ key: s.key, token: adminTok, action: 'saveProduct', name: 'Blue9', recipe: { S1: 2, Y8: 0.4 } });
check('a material that had no amount before is written', productIn(withY8, 'Blue9').recipe.Y8 === 0.4, productIn(withY8, 'Blue9').recipe);

// the owner adds a brand new raw material, so Recipes has no column for it yet
var mTab = sheet('Materials');
writeRows_(mTab, mTab.getLastRow() + 1, [['Q1', 'Q1', '', 'kg', '', '', '', '', '']], [1, 8]);
check('the new raw material is read from the Materials tab', readConfig_().materials.some(function (m) { return m.code === 'Q1'; }));
check('Recipes has no column for it yet', recipeHead().indexOf('Q1') < 0, recipeHead());
var withQ = post({ key: s.key, token: adminTok, action: 'saveProduct', name: 'Blue9', recipe: { S1: 2, Q1: 0.75 } });
check('saving a recipe that uses it adds the column', recipeHead().indexOf('Q1') >= 0, recipeHead());
check('and the amount reads back', productIn(withQ, 'Blue9').recipe.Q1 === 0.75, productIn(withQ, 'Blue9').recipe);
check('adding the column raises no warning', !readConfig_().warnings.some(function (w) { return w.indexOf('Q1') >= 0; }), readConfig_().warnings);

check('a product with no name is refused', post({ key: s.key, token: adminTok, action: 'saveProduct', name: '   ', recipe: { S1: 1 } }).error === 'no-name');
check('a product with no amounts is refused', post({ key: s.key, token: adminTok, action: 'saveProduct', name: 'Empty', recipe: {} }).error === 'no-amounts');
check('a negative amount is refused', post({ key: s.key, token: adminTok, action: 'saveProduct', name: 'Neg', recipe: { S1: -1 } }).error === 'bad-amount');
check('neither was written to the sheet', recipeRows('Empty').length === 0 && recipeRows('Neg').length === 0);

// an entry recorded with this product must survive the product being removed
post({ key: s.key, token: adminTok, action: 'sync', phone: 'Phone A', entries: [
  mk('b9', { type: 'production', product: 'Blue9', batches: 2, time: '20:00', lines: [{ material: 'S1', qty: 4, unit: 'kg' }] }) ] });
var delRes = post({ key: s.key, token: adminTok, action: 'deleteProduct', name: 'blue9' }); // capitals don't matter
check('a product is removed', delRes.ok && !productIn(delRes, 'Blue9'), delRes.error || 'still there');
check('its row is gone from the Recipes tab', recipeRows('Blue9').length === 0);
check('removing an unknown product is refused', post({ key: s.key, token: adminTok, action: 'deleteProduct', name: 'Nope' }).error === 'unknown-product');
var afterDel = buildReportModel({ entries: readAllEntries_(), config: readConfig_(), date: today, source: 'sheet' });
check('an entry recorded with it keeps its raw material', afterDel.today.production.some(function (r) { return r.product === 'Blue9' && r.batches === 2; }) &&
  afterDel.today.materials.filter(function (m) { return m.code === 'S1'; })[0].used >= 4,
  afterDel.today.production.map(function (r) { return r.product; }));

// 23b. kg made, lost and ready, from the batch size in the product's note
function kgOf(note) { return batchKg({ batchNote: note }); }
check('batch size is read from the note', [kgOf('1 batch = 16.5 kg'), kgOf('Sample \u00b7 1 batch = 1 kg'), kgOf('1 batch = 16,5kg'), kgOf('(20 KG)'), kgOf(''), kgOf('1 batch = 2 drums')].join() === '16.5,1,16.5,20,1,1');
var y2 = batchYield({ batchNote: '1 batch = 16.5 kg' }, 2);
check('2 batches of 16.5 kg: 33 kg made, raw material for 33 / 0.9', y2.made === 33 && y2.used === 36.667, y2);
var l100 = linesForBatches({ recipe: { P2: 0.6, Y1: 0.28 } }, 100, [{ code: 'Y1', unit: 'kg' }]);
check('raw material for 100 kg made is the recipe / 0.9, with the recipe amount kept beside it', JSON.stringify(l100) === '[{"material":"Y1","qty":31.111,"unit":"kg","ideal":28},{"material":"P2","qty":66.667,"unit":"","ideal":60}]', l100);
check('the label says the kg', batchesKgLabel(2, { batchNote: '1 batch = 16.5 kg' }, 'en') === '2 batches (33 kg)' && batchesKgLabel(2, null, 'en') === '2 batches');
var kgModel = buildReportModel({ date: today, source: 'sheet', config: { products: [{ name: 'Pink', batchNote: '1 batch = 16.5 kg' }, { name: 'Yellow', batchNote: '1 batch = 1 kg' }] }, entries: [
  { date: today, type: 'production', product: 'Pink', batches: 2, lines: [] }, { date: today, type: 'production', product: 'Yellow', batches: 3, lines: [] }, { date: today, type: 'production', product: 'Gone', batches: 1, lines: [] }] });
check('report adds up kg, and a removed product has none', kgModel.today.kg.made === 36 && kgModel.today.production.filter(function (r) { return r.product === 'Gone'; })[0].kg === null, kgModel.today.kg);
check('the email and the shared text say it', /33 kg/.test(renderReportHtml(kgModel, 'en')) && /Pink: 2 batches = 33 kg\n/.test(renderReportText(kgModel, 'en')) && /Ready product: 36 kg/.test(renderReportText(kgModel, 'en')), renderReportText(kgModel, 'en'));

// 24. people, invites, logins and what each role may do
function as(tok, obj) { return post(Object.assign({ key: s.key, token: tok }, obj)); }
function userRow(id) { return rows('Users').filter(function (r) { return r[0] === id; })[0]; }
function entryRow(id) { return rows('Entries').filter(function (r) { return r[colOf_('id') - 1] === id; })[0]; }
function cell(r, f) { return r[colOf_(f) - 1]; }
var adminPin = userRow('u3')[4];
check('a PIN is stored scrambled, never as typed', adminPin && adminPin !== '135790' && adminPin.length === 64, adminPin);
check('phone tokens are stored scrambled too', rows('Phones')[0][7].length === 64 && rows('Phones')[0][7] !== adminTok);
var hello = post({ key: s.key, action: 'hello' });
check('the login screen gets no names, only how long an admin PIN is', hello.ok && !('people' in hello) && hello.pinLengths.join() === '6', hello);
check('hello needs the key', post({ key: 'nope', action: 'hello' }).error === 'bad-key');
check('a wrong token is a login-needed', as('not-a-token', { action: 'stock' }).error === 'login-needed');

var renamed = as(adminTok, { action: 'savePerson', id: 'u2', name: 'Worker Two', name_hi: 'वर्कर दो' });
check('the admin renames a person', renamed.ok && userRow('u2')[1] === 'Worker Two' && userRow('u2')[2] === 'वर्कर दो', renamed);
check('two people cannot share a name', as(adminTok, { action: 'savePerson', name: 'worker two' }).error === 'name-taken');
check('the only admin cannot be made a worker', as(adminTok, { action: 'savePerson', id: 'u3', role: 'worker' }).error === 'last-admin' && userRow('u3')[3] === 'admin');
check('or switched off', as(adminTok, { action: 'savePerson', id: 'u3', active: false }).error === 'last-admin');
var added = as(adminTok, { action: 'savePerson', name: 'Helper', role: 'worker' });
check('the admin adds a person', added.ok && added.saved === 'u4' && userRow('u4')[1] === 'Helper' && userRow('u4')[5] === 'Yes', added);

var inv = as(adminTok, { action: 'makeInvite', id: 'u1' });
check('an invite is a 6-digit code', inv.ok && /^\d{6}$/.test(inv.code) && inv.person.name === 'Salimbhai', inv);
check('the code is stored scrambled', userRow('u1')[8] && userRow('u1')[8] !== inv.code && userRow('u1')[8].length === 64);
check('People shows the invite waiting', inv.people.filter(function (p) { return p.id === 'u1'; })[0].invitePending === true);
check('a wrong code is refused', post({ key: s.key, action: 'checkInvite', code: '000000' === inv.code ? '000001' : '000000' }).error === 'bad-invite');
var peek = post({ key: s.key, action: 'checkInvite', code: inv.code });
check('the right code says whose it is and the PIN length', peek.ok && peek.person.name === 'Salimbhai' && peek.person.pinLength === 4, peek);
check('a worker PIN must be 4 digits', post({ key: s.key, action: 'join', code: inv.code, pin: '123456', phoneId: 'salim-phone-0001' }).error === 'bad-pin');
var sj = post({ key: s.key, action: 'join', code: inv.code, pin: '2468', phoneId: 'salim-phone-0001', phone: 'Salim phone', appVersion: '0.4.0' });
check('the worker joins', sj.ok && sj.token && sj.me.name === 'Salimbhai' && sj.me.role === 'worker' && sj.config.products.length > 0, sj);
var wTok = sj.token;
check('a used code stops working', post({ key: s.key, action: 'checkInvite', code: inv.code }).error === 'bad-invite');
function findPin(o) { return post(Object.assign({ key: s.key, action: 'findPin' }, o)); }
function tries(id) { return Number(userRow(id)[6]) || 0; }
check('a PIN alone finds its owner on a phone they use', findPin({ pin: '2468', known: ['u1'] }).people.map(function (p) { return p.name; }).join() === 'Salimbhai');
check('also when only the Sheet remembers who used the phone', findPin({ pin: '2468', known: [], phoneId: 'salim-phone-0001' }).people.length === 1);
check('finding a PIN gives no login, role or PIN', Object.keys(findPin({ pin: '2468', known: ['u1'] }).people[0]).sort().join() === 'id,name,name_hi' && !findPin({ pin: '2468', known: ['u1'] }).token);
check('a PIN on a phone its owner never used says nothing', findPin({ pin: '2468', known: [], phoneId: 'new-phone-0001' }).error === 'wrong-pin' && findPin({ pin: '2468', known: ['u3'] }).error === 'wrong-pin');
check('an admin PIN opens a phone connected with the key', findPin({ pin: '135790', known: [], phoneId: 'new-phone-0001' }).people[0].name === 'Admin');
check('a short PIN is not a wrong try for the admin', tries('u3') === 0, userRow('u3'));
check('a shared phone is told both PIN lengths', post({ key: s.key, action: 'hello', known: ['u1', 'u3'] }).pinLengths.join() === '4,6');
check('nobody known with a PIN: a code is needed', post({ key: s.key, action: 'hello', known: ['u2'] }).pinLengths.length === 0 && findPin({ pin: '1111', known: ['u2'] }).error === 'no-pin');
check('findPin needs the key', post({ action: 'findPin', pin: '2468', known: ['u1'] }).error === 'bad-key');
var fp; for (var fi = 0; fi < 5; fi++) fp = findPin({ pin: '9999', known: ['u1'] });
check('five wrong PINs lock, and then the right one is refused too', fp.error === 'locked' && findPin({ pin: '2468', known: ['u1'] }).error === 'locked', fp);
var unlocked = readUsers_().filter(function (u) { return u.id === 'u1'; })[0]; unlocked.lockedUntil = ''; writeUser_(unlocked);
var twin = readUsers_().filter(function (u) { return u.id === 'u4'; })[0]; twin.pin = pinHash_('u4', '2468'); writeUser_(twin);
check('two people with the same PIN: only the ones of this phone', findPin({ pin: '2468', known: ['u1'] }).people.length === 1 && findPin({ pin: '2468', known: ['u1', 'u4'] }).people.length === 2);
twin.pin = ''; writeUser_(twin);

['report', 'stock', 'setLowStock', 'saveProduct', 'deleteProduct', 'listPeople', 'savePerson', 'makeInvite', 'revokePhone'].forEach(function (a) {
  check('a worker cannot ' + a, as(wTok, { action: a, name: 'X', id: 'u1', material: 'S2', value: 1, recipe: { S1: 1 } }).error === 'admin-only');
});
check('a worker cannot see planning', as(wTok, { action: 'planning' }).error === 'admin-only');
check('a worker cannot change planning', as(wTok, { action: 'savePlanning', global: { leadTime: 1 } }).error === 'admin-only');
['month', 'year'].forEach(function (period) {
  var r = as(wTok, { action: 'report', period: period, periodKey: period === 'year' ? today.slice(0, 4) : today.slice(0, 7) });
  check('a worker cannot see the ' + period + ' report', r.error === 'admin-only' && !r.report, r);
});

var wres = as(wTok, { action: 'sync', phone: 'Salim phone', appVersion: '0.4.0', entries: [
  mk('w-new', { type: 'production', product: 'Y111', batches: 1, worker: 'Worker Two', time: '21:00', lines: [{ material: 'S1', qty: 1, unit: 'kg' }] }),
  mk('w-stock', { type: 'stock', move: 'in', material: 'S1', qty: 999, unit: 'kg', lines: [{ material: 'S1', qty: 999, unit: 'kg' }] }),
  Object.assign({}, b1, { batches: 9, updatedAt: '2026-11-03T05:00:00.000Z' }),
  Object.assign({}, e3, { batches: 9, updatedAt: '2026-11-03T05:00:00.000Z' }),
] });
check('a worker sync answers saved and refused separately', wres.ok && wres.saved.join() === 'w-new' && wres.rejected.length === 3, wres.saved);
function why(id) { return (wres.rejected.filter(function (r) { return r.id === id; })[0] || {}).error; }
check('a worker cannot add or remove stock', why('w-stock') === 'admin-only' && !entryRow('w-stock'));
check('a worker cannot change someone else\'s entry', why('b1') === 'not-yours' && cell(entryRow('b1'), 'batches') === 2);
check('a worker cannot change their own entry from an earlier day', why('e3') === 'too-old' && cell(entryRow('e3'), 'batches') === 0.5, why('e3'));
var wn = entryRow('w-new');
check('the sheet writes the worker from the login, not from the phone', cell(wn, 'worker') === 'Salimbhai' && cell(wn, 'userId') === 'u1' && cell(wn, 'sentBy') === 'Salimbhai' && cell(wn, 'phoneId') === 'salim-phone-0001', wn);
check('the reply says who is logged in', wres.me && wres.me.name === 'Salimbhai' && wres.me.role === 'worker');
var wfix = as(wTok, { action: 'sync', entries: [Object.assign({}, mk('w-new', { type: 'production', product: 'Y111', batches: 2, time: '21:00', lines: [{ material: 'S1', qty: 2, unit: 'kg' }] }), { updatedAt: '2026-11-03T06:00:00.000Z' })] });
check('a worker can change their own entry from today', wfix.saved.join() === 'w-new' && cell(entryRow('w-new'), 'batches') === 2, wfix);
var resend = as(wTok, { action: 'sync', entries: [b1] });
check('an entry the sheet already has is just acknowledged, even if not theirs', resend.saved.join() === 'b1' && !resend.rejected.length);
var afix = as(adminTok, { action: 'sync', entries: [Object.assign({}, e3, { batches: 0.75, updatedAt: '2026-11-03T07:00:00.000Z' })] });
check('the admin can change anyone\'s entry from any day', afix.saved.join() === 'e3' && cell(entryRow('e3'), 'batches') === 0.75 && cell(entryRow('e3'), 'worker') === 'Salimbhai' && cell(entryRow('e3'), 'userId') === 'u1', entryRow('e3'));
var rescue = as(adminTok, { action: 'sync', entries: [mk('rescued', { type: 'waste', material: 'S1', qty: 1, unit: 'kg', reason: 'spill', worker: 'Salimbhai', userId: 'u1', lines: [{ material: 'S1', qty: 1, unit: 'kg' }] })] });
check('entries the admin sends from a worker\'s phone keep that worker', rescue.ok && cell(entryRow('rescued'), 'worker') === 'Salimbhai' && cell(entryRow('rescued'), 'userId') === 'u1' && cell(entryRow('rescued'), 'sentBy') === 'Admin');

// PIN tries
for (var k = 0; k < 4; k++) post({ key: s.key, action: 'login', user: 'u1', pin: '0000', phoneId: 'salim-phone-0002' });
var fifth = post({ key: s.key, action: 'login', user: 'u1', pin: '0000', phoneId: 'salim-phone-0002' });
check('the fifth wrong PIN locks that person', fifth.error === 'locked' && fifth.until, fifth);
check('while locked even the right PIN is refused', post({ key: s.key, action: 'login', user: 'u1', pin: '2468', phoneId: 'salim-phone-0002' }).error === 'locked');
check('the lock is shown on People', as(adminTok, { action: 'listPeople' }).people.filter(function (p) { return p.id === 'u1'; })[0].locked === true);
check('the phone already logged in keeps working', as(wTok, { action: 'sync', entries: [] }).ok);
sheet('Users').getRange(userRow('u1') ? rows('Users').findIndex(function (r) { return r[0] === 'u1'; }) + 2 : 2, 8).setValue(''); // the admin clears "Locked until"
var second = post({ key: s.key, action: 'login', user: 'u1', pin: '2468', phoneId: 'salim-phone-0002', phone: 'Salim tablet' });
check('after the lock the right PIN logs a second phone in', second.ok && second.token && second.token !== wTok, second);
check('a wrong PIN says how many tries are left', post({ key: s.key, action: 'login', user: 'u1', pin: '1111', phoneId: 'x-phone-0003' }).triesLeft === 4);
check('an unknown person cannot log in', post({ key: s.key, action: 'login', user: 'u99', pin: '1', phoneId: 'x-phone-0003' }).error === 'unknown-user');
check('nor someone who never chose a PIN', post({ key: s.key, action: 'login', user: 'u4', pin: '1234', phoneId: 'x-phone-0003' }).error === 'no-pin');
check('a login needs a Phone ID', post({ key: s.key, action: 'login', user: 'u1', pin: '2468' }).error === 'no-phone-id');

// an invite for someone who already has a PIN: a new phone only checks that PIN
var np = as(adminTok, { action: 'makeInvite', id: 'u1' });
var npPeek = post({ key: s.key, action: 'checkInvite', code: np.code });
check('a new-phone invite says to type the PIN they have', npPeek.ok && npPeek.person.keepPin === true, npPeek);
var npBad = post({ key: s.key, action: 'join', code: np.code, pin: '1357', phoneId: 'salim-phone-0009' });
check('a new-phone invite refuses a different PIN', npBad.error === 'wrong-pin' && npBad.triesLeft === 4, npBad);
var npOk = post({ key: s.key, action: 'join', code: np.code, pin: '2468', phoneId: 'salim-phone-0009' });
check('and logs in with the PIN they have', npOk.ok && npOk.token && npOk.me.id === 'u1', npOk);
check('the PIN is unchanged after a new-phone invite', post({ key: s.key, action: 'login', user: 'u1', pin: '2468', phoneId: 'salim-phone-0010' }).ok);
check('a new-phone invite works once', post({ key: s.key, action: 'checkInvite', code: np.code }).error === 'bad-invite');
var rp = as(adminTok, { action: 'makeInvite', id: 'u1', resetPin: true });
check('a reset invite lets them choose a new PIN', post({ key: s.key, action: 'checkInvite', code: rp.code }).person.keepPin === false);
check('the old PIN works until the reset invite is used', post({ key: s.key, action: 'login', user: 'u1', pin: '2468', phoneId: 'salim-phone-0011' }).ok);
check('the reset invite sets the new PIN', post({ key: s.key, action: 'join', code: rp.code, pin: '8642', phoneId: 'salim-phone-0012' }).ok &&
  post({ key: s.key, action: 'login', user: 'u1', pin: '8642', phoneId: 'salim-phone-0013' }).ok &&
  post({ key: s.key, action: 'login', user: 'u1', pin: '2468', phoneId: 'salim-phone-0013' }).error === 'wrong-pin');
var rp2 = as(adminTok, { action: 'makeInvite', id: 'u1', resetPin: true });
post({ key: s.key, action: 'join', code: rp2.code, pin: '2468', phoneId: 'salim-phone-0012' }); // back to the PIN the later checks use
check('someone with no PIN chooses one even without resetPin', post({ key: s.key, action: 'checkInvite', code: as(adminTok, { action: 'makeInvite', id: 'u4' }).code }).person.keepPin === false);
['salim-phone-0009', 'salim-phone-0010', 'salim-phone-0011', 'salim-phone-0012', 'salim-phone-0013'].forEach(function (id) {
  var r = readPhoneRows_().filter(function (p) { return p.phoneId === id; })[0];
  if (r) { r.token = ''; writePhoneRow_(r); } // log those test phones out again
});

// a 6-digit code alone sets up a phone: no key typed, the sheet sends it back
var kc = as(adminTok, { action: 'makeInvite', id: 'u2' });
check('checkInvite works without the key', post({ action: 'checkInvite', code: kc.code }).ok);
check('a wrong code without the key is refused', post({ action: 'checkInvite', code: '000000' }).error === 'bad-invite');
var kj = post({ action: 'join', code: kc.code, pin: '5555', phoneId: 'w2-code-only-phone' });
check('join without the key logs in and sends the key back', kj.ok && kj.token && kj.key === s.key, kj);
check('the key from join works for the next request', as(kj.token, { action: 'sync', entries: [] }).ok);
check('without the key nothing else works', post({ action: 'hello' }).error === 'bad-key' && post({ token: kj.token, action: 'sync', entries: [] }).error === 'bad-key');
check('a failed join does not send the key', !post({ action: 'join', code: '111111', pin: '5555', phoneId: 'x' }).key);
var kr = readPhoneRows_().filter(function (p) { return p.phoneId === 'w2-code-only-phone'; })[0];
kr.token = ''; writePhoneRow_(kr);
var ku = readUsers_().filter(function (u) { return u.id === 'u2'; })[0];
ku.pin = ''; writeUser_(ku); // the later checks expect Worker Two to have no PIN yet

// revoke, log out, switch off
var people = as(adminTok, { action: 'listPeople' });
check('People lists the logged-in phones', people.phones.filter(function (p) { return p.userId === 'u1' && p.loggedIn; }).length === 2, people.phones);
check('the admin cannot revoke their own phone', as(adminTok, { action: 'revokePhone', phoneId: 'admin-phone-0001' }).error === 'own-phone');
var rv = as(adminTok, { action: 'revokePhone', phoneId: 'salim-phone-0002' });
check('the admin revokes a phone', rv.ok && rv.phones.filter(function (p) { return p.phoneId === 'salim-phone-0002'; })[0].revoked === true);
check('a revoked phone must log in again', as(second.token, { action: 'sync', entries: [] }).error === 'login-needed');
check('the other phone of that person keeps working', as(wTok, { action: 'sync', entries: [] }).ok);
check('a revoked phone is left out of the report', !readPhones_().some(function (p) { return p.phone === 'Salim tablet'; }));
var back2 = post({ key: s.key, action: 'login', user: 'u1', pin: '2468', phoneId: 'salim-phone-0002' });
check('logging in again on a revoked phone clears Revoked', back2.ok && !readPhoneRows_().filter(function (p) { return p.phoneId === 'salim-phone-0002'; })[0].revoked);
check('log out', as(back2.token, { action: 'logout' }).ok && as(back2.token, { action: 'sync', entries: [] }).error === 'login-needed');
var off = as(adminTok, { action: 'savePerson', id: 'u1', active: false });
check('switching a person off logs out all their phones', off.ok && as(wTok, { action: 'sync', entries: [] }).error === 'login-needed');
check('and their PIN finds nobody', findPin({ pin: '2468', known: ['u1'] }).error === 'no-pin');
check('and out of the worker list for reports', readConfig_().workers.indexOf('Salimbhai') < 0 && readConfig_().workers.indexOf('Worker Two') >= 0, readConfig_().workers);
check('a switched-off person cannot get an invite', as(adminTok, { action: 'makeInvite', id: 'u1' }).error === 'not-active');
as(adminTok, { action: 'savePerson', id: 'u1', active: true });
var promote = as(adminTok, { action: 'savePerson', id: 'u4', role: 'admin' });
check('a second admin can be added', promote.ok && userRow('u4')[3] === 'admin');
var inv4 = as(adminTok, { action: 'makeInvite', id: 'u4' });
check('an admin PIN must be 6 digits', post({ key: s.key, action: 'join', code: inv4.code, pin: '1234', phoneId: 'helper-phone-01' }).error === 'bad-pin');
var hj = post({ key: s.key, action: 'join', code: inv4.code, pin: '112233', phoneId: 'helper-phone-01' });
check('the second admin joins', hj.ok && hj.me.role === 'admin');
check('with two admins, one may become a worker; their phone is logged out and needs a new PIN', as(adminTok, { action: 'savePerson', id: 'u4', role: 'worker' }).ok &&
  as(hj.token, { action: 'sync', entries: [] }).error === 'login-needed' && userRow('u4')[4] === '');

// wrong invite codes from everyone together are limited
for (var q = 0; q < 12; q++) post({ key: s.key, action: 'checkInvite', code: '99999' + (q % 10) });
var inv1 = as(adminTok, { action: 'makeInvite', id: 'u1' });
check('after 10 wrong invite codes in an hour, even a right one waits', post({ key: s.key, action: 'checkInvite', code: inv1.code }).error === 'too-many-tries');
__props.INVITE_FAILS = '';

// phones still on 0.3.x
var oldSync = function (entries) { return post({ key: s.key, action: 'sync', phone: 'Old phone', worker: 'Worker Two', appVersion: '0.3.1', entries: entries }); };
check('with no date set, an old phone is told to log in', oldSync([]).error === 'login-needed');
setSetting_('Old phones allowed until', addDays(today, 3));
var old1 = oldSync([
  mk('old-p', { type: 'production', product: 'Y111', batches: 1, worker: 'Worker Two', time: '22:00', lines: [{ material: 'S1', qty: 1, unit: 'kg' }] }),
  mk('old-s', { type: 'stock', move: 'in', material: 'S1', qty: 10, unit: 'kg', lines: [{ material: 'S1', qty: 10, unit: 'kg' }] }),
  Object.assign({}, mk('w-new', { type: 'production', product: 'Y111', batches: 7, lines: [] }), { updatedAt: '2026-11-03T09:00:00.000Z' }),
]);
check('until the date, an old phone may still send batches', old1.ok && old1.saved.join() === 'old-p' && cell(entryRow('old-p'), 'worker') === 'Worker Two' && cell(entryRow('old-p'), 'userId') === '', old1);
check('but never stock', old1.rejected.some(function (r) { return r.id === 'old-s' && r.error === 'login-needed'; }) && !entryRow('old-s'));
check('nor change an entry made by someone logged in', old1.rejected.some(function (r) { return r.id === 'w-new'; }) && cell(entryRow('w-new'), 'batches') === 2);
check('and it is listed as an old phone', as(adminTok, { action: 'listPeople' }).oldPhones.some(function (p) { return p.phone === 'Old phone' && p.appVersion === '0.3.1'; }));
check('an old phone still cannot use admin actions', post({ key: s.key, action: 'stock' }).error === 'login-needed');
var up = post({ key: s.key, action: 'upgrade', worker: 'worker two', phoneId: 'w2-old-phone-1', phone: 'Old phone', appVersion: '0.4.0' });
check('an old phone that updates is logged in by itself as its worker, no PIN asked', up.ok && up.token && up.me.name === 'Worker Two' && up.me.role === 'worker', up);
check('and keeps working with that login', as(up.token, { action: 'sync', entries: [] }).ok);
check('the silent update never makes an admin', post({ key: s.key, action: 'upgrade', worker: 'Admin', phoneId: 'sneaky-phone-001' }).error === 'login-needed');
check('nor a name that is not in Users', post({ key: s.key, action: 'upgrade', worker: 'Stranger', phoneId: 'sneaky-phone-002' }).error === 'login-needed');
check('nor without the key', post({ key: 'nope', action: 'upgrade', worker: 'Worker Two', phoneId: 'sneaky-phone-003' }).error === 'bad-key');
setSetting_('Old phones allowed until', addDays(today, -1));
check('after the date, an old phone must log in', oldSync([]).error === 'login-needed');
check('and the silent update stops too', post({ key: s.key, action: 'upgrade', worker: 'Worker Two', phoneId: 'w2-old-phone-2' }).error === 'login-needed');
check('a phone that updated in time stays logged in after the date', as(up.token, { action: 'sync', entries: [] }).ok);

// a sales login: its own role, and it cannot log batches or waste
var sp = as(adminTok, { action: 'savePerson', name: 'Seller', role: 'sales' });
check('the admin adds a sales person', sp.ok && userRow(sp.saved)[3] === 'sales', sp);
var sinv = as(adminTok, { action: 'makeInvite', id: sp.saved });
var sjoin = post({ key: s.key, action: 'join', code: sinv.code, pin: '8642', phoneId: 'sales-phone-0001', phone: 'Sales phone', appVersion: '0.5.0' });
check('a sales person joins with a 4-digit PIN', sjoin.ok && sjoin.me.role === 'sales' && sjoin.me.pinLength === 4, sjoin);
check('a sales person cannot open reports or stock', as(sjoin.token, { action: 'report' }).error === 'admin-only' && as(sjoin.token, { action: 'stock' }).error === 'admin-only');
var sres = as(sjoin.token, { action: 'sync', entries: [mk('s-batch', { type: 'production', product: 'Y111', batches: 1, time: '21:30', lines: [{ material: 'S1', qty: 1, unit: 'kg' }] })] });
check('a sales person cannot log a batch', sres.ok && sres.rejected.length === 1 && sres.rejected[0].error === 'wrong-role' && !entryRow('s-batch'), sres);
// sales and prices (0.5.0)
var w2inv = as(adminTok, { action: 'makeInvite', id: 'u2' });
var w2Tok = post({ key: s.key, action: 'join', code: w2inv.code, pin: '1357', phoneId: 'w2-sales-test-01', phone: 'W2', appVersion: '0.5.0' }).token;
function saleRow(id) { return rows('Sales').filter(function (r) { return r[12] === id; })[0]; }
function sale(id, o) { return Object.assign({ id: id, type: 'sale', date: today, time: '12:00', product: 'Y111', qty: 10, customer: 'Acme Paints', createdAt: today + 'T06:30:00.000Z', updatedAt: today + 'T06:30:00.000Z' }, o || {}); }
['prices', 'savePrice', 'saveCustomer', 'deleteCustomer'].forEach(function (a) {
  check('a sales person cannot ' + a, as(sjoin.token, { action: a, name: 'Y111', kind: 'product', sell: 1 }).error === 'admin-only');
  check('a worker cannot ' + a, as(w2Tok, { action: a, name: 'Y111', kind: 'product', sell: 1 }).error === 'admin-only');
});
var pr0 = as(adminTok, { action: 'prices' });
check('the admin sees every product and raw material, with no prices yet', pr0.ok && pr0.products.length === readConfig_().products.length && pr0.materials.length === readConfig_().materials.length && pr0.products[0].sell === '' && pr0.products[0].unit === 'kg', pr0.products && pr0.products[0]);
var pr1 = as(adminTok, { action: 'savePrice', kind: 'product', name: 'Y111', unit: 'bag', sell: 120.5, cost: 80 });
var y111 = pr1.products.filter(function (p) { return p.name === 'Y111'; })[0];
check('the admin sets a product\'s selling price, cost and unit', pr1.ok && y111.sell === 120.5 && y111.cost === 80 && y111.unit === 'bag' && rows('Prices').length === 1, y111);
as(adminTok, { action: 'savePrice', kind: 'product', name: 'Y111', sell: 125 });
check('changing one number keeps the others and the same row', rows('Prices').length === 1 && rows('Prices')[0].join() === 'Product,Y111,bag,125,80', rows('Prices'));
check('a negative price is not kept', as(adminTok, { action: 'savePrice', kind: 'product', name: 'Y111', sell: 125, cost: -5 }).products.filter(function (p) { return p.name === 'Y111'; })[0].cost === '');
as(adminTok, { action: 'savePrice', kind: 'product', name: 'Y111', cost: 80 });
var pm = as(adminTok, { action: 'savePrice', kind: 'material', name: 'S1', cost: 42, sell: 99, unit: 'ton' });
var s1 = pm.materials.filter(function (m) { return m.code === 'S1'; })[0];
check('a raw material gets a cost only, in its own unit', pm.ok && s1.cost === 42 && rows('Prices')[1].join() === 'Material,S1,' + s1.unit + ',,42', rows('Prices')[1]);
check('a price for an unknown product is refused', as(adminTok, { action: 'savePrice', kind: 'product', name: 'Nope', sell: 1 }).error === 'unknown-item');
var c1 = as(adminTok, { action: 'saveCustomer', name: 'Acme Paints', prices: { Y111: 110, Nope: 5 } });
check('the admin adds a customer with their own price', c1.ok && c1.customers.length === 1 && c1.customers[0].prices.Y111 === 110 && rows('Customer Prices').length === 1, c1.customers);
check('two customers cannot share a name', as(adminTok, { action: 'saveCustomer', name: 'acme paints' }).error === 'name-taken');

var ss1 = as(sjoin.token, { action: 'sync', entries: [sale('sale-1'), sale('sale-2', { customer: 'New Shop', qty: 4 }), sale('sale-3', { customer: 'ACME PAINTS', product: 'Pink7', qty: 2 })] });
check('a sales person records sales', ss1.ok && ss1.saved.length === 3 && !ss1.rejected.length && rows('Sales').length === 3, ss1);
check('sales never land in the Entries tab', !entryRow('sale-1'));
check('the sheet fills in the customer\'s own price and the amount', saleRow('sale-1')[10] === 110 && saleRow('sale-1')[11] === 1100 && saleRow('sale-1')[4] === 'bag', saleRow('sale-1'));
check('another customer gets the normal selling price', saleRow('sale-2')[10] === 125 && saleRow('sale-2')[11] === 500, saleRow('sale-2'));
check('a product with no price is saved with the price left empty', saleRow('sale-3')[10] === '' && saleRow('sale-3')[11] === '' && saleRow('sale-3')[5] === 'Acme Paints', saleRow('sale-3'));
check('a new customer name joins the Customers tab', rows('Customers').map(function (r) { return r[0]; }).join() === 'Acme Paints,New Shop');
check('the sale is in the sales person\'s name', saleRow('sale-1')[7] === 'Seller' && saleRow('sale-1')[15] === sp.saved && saleRow('sale-1')[17] === 'sales-phone-0001');
check('a sales reply carries customer names and units but no price', ss1.sales && ss1.sales.customers.join() === 'Acme Paints,New Shop' && ss1.sales.units.Y111 === 'bag' && JSON.stringify(ss1).indexOf('110') < 0 && JSON.stringify(ss1).indexOf('125') < 0, ss1.sales);
check('a worker\'s reply has no customer list', !('sales' in as(w2Tok, { action: 'sync', entries: [] })));
check('a worker cannot record a sale', as(w2Tok, { action: 'sync', entries: [sale('sale-w')] }).rejected[0].error === 'wrong-role' && !saleRow('sale-w'));
check('a phone that is not logged in cannot record a sale', oldSyncSale().error === 'login-needed' || oldSyncSale().rejected[0].error === 'login-needed');
function oldSyncSale() { return post({ key: s.key, action: 'sync', phone: 'Old', worker: 'Worker Two', entries: [sale('sale-old')] }); }
as(adminTok, { action: 'savePrice', kind: 'product', name: 'Y111', sell: 200 });
as(adminTok, { action: 'saveCustomer', name: 'Acme Paints', was: 'Acme Paints', prices: { Y111: 150 } });
var ss2 = as(sjoin.token, { action: 'sync', entries: [sale('sale-1', { qty: 20, updatedAt: today + 'T07:00:00.000Z' }), sale('sale-2', { status: 'deleted', updatedAt: today + 'T07:00:00.000Z' }), sale('sale-4')] });
check('changing a sale\'s quantity keeps the price it was sold at', ss2.saved.length === 3 && saleRow('sale-1')[3] === 20 && saleRow('sale-1')[10] === 110 && saleRow('sale-1')[11] === 2200 && rows('Sales').length === 4, saleRow('sale-1'));
check('a new sale uses the new price', saleRow('sale-4')[10] === 150);
check('a deleted sale is marked, not removed', saleRow('sale-2')[9] === 'DELETED');
var adminSale = as(adminTok, { action: 'sync', entries: [sale('sale-1', { qty: 30, updatedAt: today + 'T08:00:00.000Z' }), sale('sale-a', { customer: 'New Shop' })] });
check('the admin can change anyone\'s sale and record their own', adminSale.saved.length === 2 && saleRow('sale-1')[3] === 30 && saleRow('sale-1')[7] === 'Seller' && saleRow('sale-a')[7] === 'Admin', saleRow('sale-a'));
var ren = as(adminTok, { action: 'saveCustomer', name: 'Acme Paints Ltd', was: 'Acme Paints' });
check('renaming a customer keeps their prices', ren.ok && ren.customers[0].name === 'Acme Paints Ltd' && ren.customers[0].prices.Y111 === 150 && rows('Customer Prices')[0][0] === 'Acme Paints Ltd', ren.customers);
var delc = as(adminTok, { action: 'deleteCustomer', name: 'New Shop' });
check('deleting a customer leaves their past sales alone', delc.ok && delc.customers.length === 1 && saleRow('sale-a')[5] === 'New Shop');
check('stock is not touched by sales', !rows('Material Use').some(function (r) { return /^sale-/.test(r[9]); }));

check('"Production" in the Users tab means the worker role', roleOf_('Production') === 'worker' && roleOf_('Sales') === 'sales' && roleOf_('Admin') === 'admin');
check('the Users tab may name both roles, in any way', ['worker+sales', 'Production, Sales', 'Sales and Production', 'production + sales'].every(function (v) { return roleOf_(v) === 'worker+sales'; }) && roleOf_('') === 'worker');

// one person with Production and Sales (0.7.0)
function syncAs(tok, entries) { return as(tok, { action: 'sync', entries: entries || [] }); }
function batch(id) { return mk(id, { type: 'production', product: 'Y111', batches: 1, time: '21:40', lines: [{ material: 'S1', qty: 1, unit: 'kg' }] }); }
var only = syncAs(w2Tok).config;
check('a production phone gets recipes, but no alert levels, names or warnings', only.products.some(function (p) { return Object.keys(p.recipe).length; }) && only.materials.length && only.materials.every(function (m) { return !m.lowStock; }) && !only.workers.length && !only.warnings.length, only);
var onlyS = syncAs(sjoin.token).config;
check('a sales phone gets product names, but no recipes or raw materials', onlyS.products.length === readConfig_().products.length && onlyS.products.every(function (p) { return !Object.keys(p.recipe).length && !p.batchNote; }) && !onlyS.materials.length && !onlyS.workers.length, onlyS);
check('the admin still gets everything', syncAs(adminTok).config.workers.length > 0 && syncAs(adminTok).config.materials.length > 0);
var pinWas = userRow('u2')[4];
var both = as(adminTok, { action: 'savePerson', id: 'u2', role: 'worker+sales' });
check('the admin gives a production person Sales too', both.ok && userRow('u2')[3] === 'worker+sales' && both.people.filter(function (p) { return p.id === 'u2'; })[0].role === 'worker+sales', both);
var b0 = syncAs(w2Tok, [batch('both-b'), sale('both-s')]);
check('they stay logged in with the same PIN', b0.ok && userRow('u2')[4] === pinWas && b0.me.role === 'worker+sales' && b0.me.pinLength === 4, b0);
check('they can record a batch and a sale', b0.saved.length === 2 && !b0.rejected.length && !!entryRow('both-b') && saleRow('both-s')[7] === 'Worker Two', b0);
check('they get the customer list and the recipes, but never a price', b0.sales.customers.length > 0 && b0.config.materials.length > 0 && !/"(price|sell|cost)"/.test(JSON.stringify(b0)), b0.sales);
check('the Phones tab shows the new role', rows('Phones').some(function (r) { return r[5] === 'u2' && r[6] === 'worker+sales'; }));
check('they are still no admin', ['report', 'stock', 'prices', 'listPeople', 'planning'].every(function (a) { return as(w2Tok, { action: a }).error === 'admin-only'; }) && syncAs(w2Tok, [mk('both-st', { type: 'stock', move: 'in', material: 'S1', qty: 5, unit: 'kg', lines: [{ material: 'S1', qty: 5, unit: 'kg' }] })]).rejected[0].error === 'admin-only');
check('they count as a production worker in reports', readConfig_().workers.indexOf('Worker Two') >= 0 && readConfig_().workers.indexOf('Seller') < 0);
as(adminTok, { action: 'savePerson', id: 'u2', role: 'sales' });
var b1x = syncAs(w2Tok, [batch('both-b2'), sale('both-s2')]);
check('taking Production away works at once, without logging them out', b1x.saved.join() === 'both-s2' && b1x.rejected[0].error === 'wrong-role' && !b1x.config.materials.length, b1x);
as(adminTok, { action: 'savePerson', id: 'u2', role: 'worker' });
check('and taking Sales away stops the customer list', !('sales' in syncAs(w2Tok)) && syncAs(w2Tok, [sale('both-s3')]).rejected[0].error === 'wrong-role');

// both raw material numbers: with what is lost while making, and without (0.8.1)
function rawS1() { return as(adminTok, { action: 'stock' }).stock.filter(function (r) { return r.code === 'S1'; })[0]; }
syncAs(adminTok, [mk('both-in', { type: 'stock', move: 'in', material: 'S1', qty: 500, unit: 'kg', time: '05:00', lines: [{ material: 'S1', qty: 500, unit: 'kg' }] })]);
sheet('Material Use').getRange(1, 11).setValue(''); // a tab from before this version
var s1a = rawS1();
syncAs(adminTok, [mk('both', { type: 'production', product: 'Y111', batches: 100, time: '23:00', lines: [{ material: 'S1', qty: 66.667, unit: 'kg', ideal: 60 }] })]);
var s1b = rawS1();
check('stock goes down by what was really used', round3(s1a.left - s1b.left) === 66.667 && round3(s1b.usedLoss - s1a.usedLoss) === 6.667, [s1a, s1b]);
check('and the admin can see it as if nothing was lost', round3(withoutLoss(s1a).left - withoutLoss(s1b).left) === 60 && round3(withoutLoss(s1b).used - withoutLoss(s1a).used) === 60, withoutLoss(s1b));
var useRow = rows('Material Use').filter(function (r) { return r[9] === 'both'; })[0];
check('Material Use has both numbers', useRow[3] === 66.667 && useRow[10] === 60 && sheet('Material Use').getRange(1, 11).getValue() === 'Qty if nothing was lost', useRow);
var bothRep = as(adminTok, { action: 'report', period: 'month', periodKey: today.slice(0, 7) }).report.total.materials.filter(function (m) { return m.code === 'S1'; })[0];
check('so does the month report', bothRep.usedLoss >= 6.667 && withoutLoss(bothRep).total < bothRep.total, bothRep);
var bothAt = rows('Entries').findIndex(function (r) { return r[colOf_('id') - 1] === 'both'; }) + 2;
sheet('Entries').getRange(bothAt, colOf_('batches')).setValue(50);
var s1c = rawS1();
check('correcting Batches in the sheet changes both', Math.abs(s1a.left - s1c.left - 33.334) < 0.002 && Math.abs(s1c.usedLoss - s1a.usedLoss - 3.334) < 0.002, s1c);
syncAs(adminTok, [mk('both', { type: 'production', product: 'Y111', batches: 100, time: '23:00', status: 'deleted', updatedAt: '2099-01-01T00:00:00.000Z', lines: [] })]);
check('deleting the batch gives all of it back, and clears Material Use', rawS1().left === s1a.left && rawS1().usedLoss === s1a.usedLoss && !rows('Material Use').some(function (r) { return r[9] === 'both'; }));

// inventory: its own role, and finished products in kg (0.7.0)
check('roles are read in any order and any mix', roleOf_('Inventory') === 'inventory' && roleOf_('inventory, sales & production') === 'worker+sales+inventory' && roleOf_('Admin, Inventory') === 'admin');
function fin(tok, name) { return as(tok, { action: 'stock' }).finished.filter(function (r) { return r.name === name; })[0]; }
function pstock(id, move, qty, o) { return mk(id, Object.assign({ type: 'stock', move: move, product: 'Pink7', qty: qty, unit: 'kg', time: '10:00', lines: [] }, o || {})); }
var size7 = batchKg(findProduct(readConfig_(), 'Pink7'));
var f0 = fin(adminTok, 'Pink7');
var rawBefore = JSON.stringify(stockNow_().map(function (r) { return r.left; }));
syncAs(adminTok, [mk('fin-made', { type: 'production', product: 'Pink7', batches: 2, time: '09:00', lines: [] })]);
var f1 = fin(adminTok, 'Pink7');
check('batches made add the kg that was entered', Math.abs(f1.left - f0.left - size7 * 2) < 0.002 && f1.made > f0.made, [f0, f1, size7]);
syncAs(adminTok, [mk('fin-sp1', { type: 'waste', product: 'Pink7', batches: 1, reason: 'failed', madeBefore: true, time: '09:10', lines: [] }), mk('fin-sp2', { type: 'waste', product: 'Pink7', batches: 1, reason: 'failed', madeBefore: false, time: '09:11', lines: [] })]);
var f2 = fin(adminTok, 'Pink7');
check('a spoiled batch comes off only if it was recorded as made', Math.abs(f1.left - f2.left - size7) < 0.002, [f1, f2]);
syncAs(adminTok, [sale('fin-sale', { product: 'Pink7', qty: 3 })]);
check('a sale in kg comes off', Math.abs(f2.left - fin(adminTok, 'Pink7').left - 3) < 0.002);
syncAs(adminTok, [sale('fin-sale', { product: 'Pink7', qty: 3, status: 'deleted', updatedAt: today + 'T09:00:00.000Z' })]);
check('a deleted sale comes back', Math.abs(fin(adminTok, 'Pink7').left - f2.left) < 0.002);
check('a sale in bags is kept apart, not taken off as kg', fin(adminTok, 'Y111').other.bag > 0 && fin(adminTok, 'Y111').sold === 0, fin(adminTok, 'Y111'));
syncAs(adminTok, [pstock('fin-open', 'in', 1375, { entered: 'Opening count', time: '13:00' })]);
check('an opening count starts the counting: earlier batches are left out', fin(adminTok, 'Pink7').left === 1375, fin(adminTok, 'Pink7'));
syncAs(adminTok, [pstock('fin-open0', 'in', 0, { product: 'Y48', entered: 'Opening count', time: '13:00' })]);
check('an opening count of 0 works', fin(adminTok, 'Y48').left === 0);
as(adminTok, { action: 'savePerson', id: 'u2', role: 'inventory' });
var iv = syncAs(w2Tok, [pstock('fin-out', 'out', 75, { time: '14:00' }), batch('inv-b'), sale('inv-s'), mk('inv-raw', { type: 'stock', move: 'in', material: 'S1', qty: 5, unit: 'kg', time: '12:05', lines: [{ material: 'S1', qty: 5, unit: 'kg' }] })]);
check('an inventory person changes finished and raw stock, and nothing else', iv.saved.slice().sort().join() === 'fin-out,inv-raw' && iv.rejected.length === 2 && iv.rejected.every(function (r) { return r.error === 'wrong-role'; }), iv);
check('they stay logged in when the role changes', iv.me.role === 'inventory');
check('they get no recipes, names, customers or prices', !('sales' in iv) && iv.config.materials.length > 0 && !iv.config.workers.length && iv.config.products.every(function (p) { return !Object.keys(p.recipe).length; }), iv.config);
var is = as(w2Tok, { action: 'stock' });
var ip = is.finished.filter(function (r) { return r.name === 'Pink7'; })[0];
check('they see what is left', is.ok && ip.left === 1300 && is.stock.length > 0 && is.me.role === 'inventory', ip);
check('but not that batches or sales are recorded', is.finished.every(function (r) { return !r.made && !r.sold && !r.spoiled && !Object.keys(r.other).length; }) && is.stock.every(function (r) { return !r.used && !r.wasted; }) && is.config.products.every(function (p) { return !Object.keys(p.recipe).length; }));
check('nor what was lost while making', is.stock.every(function (r) { return !('usedLoss' in r) && !('wastedLoss' in r); }) && as(adminTok, { action: 'stock' }).stock.every(function (r) { return 'usedLoss' in r; }));
var adminStock = as(adminTok, { action: 'stock' });
check('their numbers match the admin\'s', is.stock.every(function (r, i) { return r.left === adminStock.stock[i].left; }) && is.finished.every(function (r, i) { return Math.abs(r.left - adminStock.finished[i].left) < 0.002; }));
check('they cannot do admin things', ['report', 'setLowStock', 'planning', 'prices', 'listPeople', 'saveProduct'].every(function (a) { return as(w2Tok, { action: a }).error === 'admin-only'; }));
check('a stock entry cannot be turned into a batch, nor someone else\'s be changed', syncAs(w2Tok, [Object.assign({}, batch('fin-out'), { updatedAt: '2099-01-01T00:00:00.000Z' })]).rejected[0].error === 'admin-only' && syncAs(w2Tok, [pstock('fin-open', 'in', 1, { updatedAt: '2099-01-01T00:00:00.000Z' })]).rejected[0].error === 'not-yours');
check('finished products never touch raw material', !rows('Material Use').some(function (r) { return /^fin-o/.test(r[9]); }) && rawBefore.length > 2);
// the Finished Stock tab, and typing a count into it
function finRow(name) { var i = rows('Finished Stock').findIndex(function (r) { return r[0] === name; }); return { at: i + 2, r: rows('Finished Stock')[i] }; }
function typeIn(tab, row, col, values) { var g = sheet(tab).getRange(row, col, values.length, values[0].length); g.setValues(values); onEdit({ range: g }); }
var fAll = as(adminTok, { action: 'stock' }).finished;
check('the Finished Stock tab matches the app', fAll.every(function (r) { return finRow(r.name).r[1] === r.left; }) && rows('Finished Stock').length === fAll.length, rows('Finished Stock'));
check('it says since when it counts', finRow('Pink7').r[2] === today + ' 13:00', finRow('Pink7').r);
var nEntries = rows('Entries').length;
typeIn('Finished Stock', finRow('Pink7').at, 2, [[250]]);
var typedRow = rows('Entries')[rows('Entries').length - 1];
check('a number typed over Left becomes a new count in Entries', rows('Entries').length === nEntries + 1 && cell(typedRow, 'product') === 'Pink7' && cell(typedRow, 'qty') === 250 && cell(typedRow, 'entered') === 'Opening count' && cell(typedRow, 'type') === 'Stock in', typedRow);
var typedTime = cell(typedRow, 'time');
// moved a day on, so it is the newest count whatever time of day the tests run
var countTomorrow = function (q) { var c = rows('Entries').length + 1; sheet("Entries").getRange(c, colOf_("date")).setValue(addDays(today, 1)); return q; };
countTomorrow(); refreshFinished_();
check('and the tab keeps it at every refresh', finRow('Pink7').r[1] === 250 && fin(adminTok, 'Pink7').left === 250, finRow('Pink7').r);
var t1 = addDays(today, 1);
syncAs(adminTok, [pstock('ft-before', 'in', 9, { date: t1, time: typedTime.slice(0, 5) })]);
check('what was recorded earlier in that minute is not added on top', typedTime.slice(6) === '00' || finRow('Pink7').r[1] === 250, [typedTime, finRow('Pink7').r]);
syncAs(adminTok, [pstock('ft-after', 'out', 50, { date: addDays(today, 2), time: '09:00' })]);
check('later entries count on from it, in the tab too', finRow('Pink7').r[1] === 200 && finRow('Pink7').r[7] === 50, finRow('Pink7').r);
syncAs(adminTok, [sale('ft-sale', { product: 'Pink7', qty: 20, date: addDays(today, 2) })]);
check('a sale alone refreshes the tab', finRow('Pink7').r[1] === 180, finRow('Pink7').r);
nEntries = rows('Entries').length;
typeIn('Finished Stock', finRow('Pink7').at, 2, [['lots']]);
typeIn('Finished Stock', finRow('Pink7').at, 2, [['']]);
typeIn('Finished Stock', finRow('Pink7').at, 2, [[-5]]);
typeIn('Finished Stock', finRow('Pink7').at, 5, [[999]]);
check('words, nothing, less than zero or another column change nothing and are put back', rows('Entries').length === nEntries && finRow('Pink7').r[1] === 180 && finRow('Pink7').r[4] !== 999 && /^Not changed/.test(__toasts[__toasts.length - 1]), [finRow('Pink7').r, __toasts]);
typeIn('Finished Stock', 2, 2, [['1,250 kg'], [0]]);
check('several at once, with commas or kg, and 0', rows('Entries').length === nEntries + 2 && rows('Entries').slice(-2).map(function (r) { return cell(r, 'qty'); }).join() === '1250,0', __toasts);
var typedIds = rows('Entries').slice(-2).map(function (r) { return cell(r, 'id'); });
check('each has its own id, and raw material is untouched', typedIds[0] !== typedIds[1] && !rows('Material Use').some(function (r) { return /^count-/.test(r[9]); }));
var openAt = rows('Entries').findIndex(function (r) { return cell(r, 'id') === 'fin-open0'; }) + 2;
sheet('Entries').getRange(openAt, colOf_('date')).setValue(addDays(today, 5));
typeIn('Entries', openAt, colOf_('qty'), [[77]]);
check('changing a count in Entries by hand shows in the tab at once', finRow('Y48').r[1] === 77, finRow('Y48').r);
check('an edit elsewhere is ignored', onEdit({ range: sheet('Users').getRange(2, 2) }) === undefined);
sheet('Finished Stock').getRange(1, 2).setValue('Something else');
check('a changed heading never stops entries from being saved', syncAs(adminTok, [pstock('ft-head', 'in', 1, { product: 'Y111' })]).saved.length === 1);
sheet('Finished Stock').getRange(1, 2).setValue(FINISHED_HEADERS[1]);
as(adminTok, { action: 'savePerson', id: 'u2', role: 'worker' });
check('without the role, stock is refused', as(w2Tok, { action: 'stock' }).error === 'admin-only' && as(sjoin.token, { action: 'stock' }).error === 'admin-only');

// an existing sheet from before 0.4.0 is moved over by "Set up / repair"
var keepSs = __ss.sheets;
__ss.sheets = [new FakeSheet('Sheet1')];
__props.PRISM_SECRET = '';
var w0 = ensureSheet_(__ss, 'Workers', ['Name']);
writeRows_(w0, 2, [['Salimbhai'], ['Son']], [1]);
var st0 = ensureSheet_(__ss, 'Settings', ['Setting', 'Value', 'What it means']);
writeRows_(st0, 2, [['Secret key', 'old-key-123456789', ''], ['Owner PIN', '4321', '']], [2]);
var p0 = ensureSheet_(__ss, 'Phones', ['Phone', 'Last sync', 'Worker', 'App version']);
writeRows_(p0, 2, [['Phone A', '2026-12-01 10:00', 'Son', '0.3.1']], [1, 2, 3, 4]);
var oldMsg = setup();
check('the old sheet keeps its key', readSettings_().key === 'old-key-123456789');
check('Users is built from the old Workers tab, plus an admin', rows('Users').map(function (r) { return r[1] + ':' + r[3]; }).join() === 'Salimbhai:worker,Son:worker,Admin:admin', rows('Users'));
check('the Workers tab is left alone', rows('Workers').length === 2);
check('old phones get two weeks', readSettings_().oldPhonesUntil === addDays(today, 14), readSettings_().oldPhonesUntil);
check('the Phones tab gets the new columns', sheet('Phones').getRange(1, 1, 1, 10).getValues()[0].join() === PHONE_HEADERS.join() && rows('Phones')[0][0] === 'Phone A');
check('and an admin invite is shown', /Admin invite code: \d{6}/.test(oldMsg));
check('an old phone keeps syncing right after the update', post({ key: 'old-key-123456789', action: 'sync', phone: 'Phone A', worker: 'Son', entries: [] }).ok);
__ss.sheets = keepSs;

console.log(__fails ? ('\n' + __fails + ' FAILED') : '\nALL PASSED');
