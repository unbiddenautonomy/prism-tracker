// Prism - start from scratch (one-time).
// Deletes the history: Entries, Material Use and Sales. Stock goes back to "not counted yet".
// Keeps: Materials, Recipes, Categories, Users, Phones, Settings, Prices, Customers.
// It emails a backup first. If that email fails, nothing is deleted.
//
// How to use: Apps Script > + > Script > paste this > Save > choose startFresh > Run.
// No new deployment is needed. Delete this file from Apps Script afterwards.
function startFresh() {
  const result = withLock_(function () {
    weeklyBackup();
    const ss = getSS_();
    const done = [];
    ['Entries', 'Material Use', 'Sales'].forEach(function (name) {
      const sh = ss.getSheetByName(name);
      const count = sh ? Math.max(0, sh.getLastRow() - 1) : 0;
      if (count) sh.getRange(2, 1, count, sh.getLastColumn()).clearContent();
      done.push(name + ': ' + count + ' rows deleted');
    });
    checkStock_();
    return { ok: true, done: done };
  });
  if (!result.ok) throw new Error('The sheet is busy. Nothing was deleted. Run it again in a minute.');
  Logger.log('Done. ' + result.done.join(', ') + '. A backup was emailed first.');
  return result.done;
}
