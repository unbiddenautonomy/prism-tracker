// Minimal fake of the Google Apps Script services used by Code.gs, so the Sheet
// script can be tested on this Mac (run.sh). Like real Sheets, it turns
// date-looking text into Date objects unless the cell is formatted as text ('@').
var __mail = [];
var __props = {};
var __triggers = [];

function FakeRange(sheet, row, col, nr, nc) {
  this.sheet = sheet; this.row = row; this.col = col; this.nr = nr; this.nc = nc;
}
FakeRange.prototype.getValue = function () { return this.getValues()[0][0]; };
FakeRange.prototype.getFormulas = function () {
  return this.getValues().map(function (line) { return line.map(function () { return ''; }); });
};
FakeRange.prototype.getValues = function () {
  var out = [];
  for (var r = 0; r < this.nr; r++) {
    var line = [];
    for (var c = 0; c < this.nc; c++) {
      var rowArr = this.sheet.data[this.row - 1 + r] || [];
      var v = rowArr[this.col - 1 + c];
      line.push(v === undefined || v === null ? '' : v);
    }
    out.push(line);
  }
  return out;
};
FakeRange.prototype.setValues = function (vals) {
  if (vals.length !== this.nr || vals[0].length !== this.nc) throw new Error('setValues size mismatch ' + vals.length + 'x' + vals[0].length + ' vs ' + this.nr + 'x' + this.nc);
  for (var r = 0; r < this.nr; r++) {
    var ri = this.row - 1 + r;
    while (this.sheet.data.length <= ri) this.sheet.data.push([]);
    for (var c = 0; c < this.nc; c++) {
      var ci = this.col - 1 + c;
      var v = vals[r][c];
      var fmt = (this.sheet.formats[ri] || {})[ci];
      if (fmt !== '@' && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) {
        v = new Date(v.length === 10 ? v + 'T00:00:00' : v.replace(' ', 'T')); // what Sheets would do
      }
      if (fmt === '@' && typeof v === 'number') v = String(v);
      this.sheet.data[ri][ci] = v;
    }
  }
  return this;
};
FakeRange.prototype.setValue = function (v) { return this.setValues([[v]]); };
FakeRange.prototype.setNumberFormat = function (f) {
  for (var r = 0; r < this.nr; r++) {
    var ri = this.row - 1 + r;
    this.sheet.formats[ri] = this.sheet.formats[ri] || {};
    for (var c = 0; c < this.nc; c++) this.sheet.formats[ri][this.col - 1 + c] = f;
  }
  return this;
};
FakeRange.prototype.clearContent = function () {
  for (var r = 0; r < this.nr; r++) {
    var rowArr = this.sheet.data[this.row - 1 + r];
    if (rowArr) for (var c = 0; c < this.nc; c++) rowArr[this.col - 1 + c] = '';
  }
  return this;
};
FakeRange.prototype.setFontWeight = function () { return this; };
FakeRange.prototype.getSheet = function () { return this.sheet; };
FakeRange.prototype.getRow = function () { return this.row; };
FakeRange.prototype.getColumn = function () { return this.col; };
FakeRange.prototype.getNumRows = function () { return this.nr; };
FakeRange.prototype.getNumColumns = function () { return this.nc; };
FakeRange.prototype.setBackground = function () { return this; };

function FakeSheet(name) { this.name = name; this.data = []; this.formats = {}; }
FakeSheet.prototype.getName = function () { return this.name; };
FakeSheet.prototype.getLastRow = function () {
  for (var i = this.data.length - 1; i >= 0; i--) {
    if ((this.data[i] || []).some(function (v) { return v !== '' && v != null; })) return i + 1;
  }
  return 0;
};
FakeSheet.prototype.getLastColumn = function () {
  var m = 0;
  this.data.forEach(function (r) { for (var i = r.length - 1; i >= 0; i--) if (r[i] !== '' && r[i] != null) { m = Math.max(m, i + 1); break; } });
  return m;
};
FakeSheet.prototype.getRange = function (row, col, nr, nc) {
  if (typeof row === 'string') throw new Error('A1 notation not supported in fake');
  if (row < 1 || col < 1) throw new Error('bad range ' + row + ',' + col);
  return new FakeRange(this, row, col, nr || 1, nc || 1);
};
FakeSheet.prototype.getDataRange = function () { return new FakeRange(this, 1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); };
FakeSheet.prototype.setFrozenRows = function () { return this; };
FakeSheet.prototype.deleteRow = function (i) {
  this.data.splice(i - 1, 1);
  var f = {};
  var self = this;
  Object.keys(this.formats).forEach(function (k) { var n = Number(k); if (n < i - 1) f[n] = self.formats[k]; else if (n > i - 1) f[n - 1] = self.formats[k]; });
  this.formats = f;
};

var __toasts = [];
var __ss = {
  sheets: [new FakeSheet('Sheet1')],
  getSheetByName: function (n) { return this.sheets.find(function (s) { return s.name === n; }) || null; },
  insertSheet: function (n) { var s = new FakeSheet(n); this.sheets.push(s); return s; },
  getSheets: function () { return this.sheets.slice(); },
  deleteSheet: function (s) { this.sheets = this.sheets.filter(function (x) { return x !== s; }); },
  toast: function (msg, title) { __toasts.push(title + ': ' + msg); },
  getId: function () { return 'fake-id'; },
  getName: function () { return 'Prism Production'; },
  getUrl: function () { return 'https://docs.google.com/spreadsheets/d/fake-id'; },
  getSpreadsheetTimeZone: function () { return 'Asia/Kolkata'; },
};

var SpreadsheetApp = {
  getActiveSpreadsheet: function () { return __ss; },
  openById: function () { return __ss; },
  getUi: function () { throw new Error('Cannot call SpreadsheetApp.getUi() from this context.'); },
};
var ContentService = {
  MimeType: { JSON: 'json' },
  createTextOutput: function (s) { return { content: s, setMimeType: function () { return this; }, getContent: function () { return this.content; } }; },
};
var LockService = { getScriptLock: function () { return { tryLock: function () { return true; }, waitLock: function () {}, releaseLock: function () {} }; } };
function __pad(n) { return (n < 10 ? '0' : '') + n; }
var Utilities = {
  formatDate: function (d, tz, pattern) {
    // the fake ignores tz and uses the Mac's local time
    var y = d.getFullYear(), M = __pad(d.getMonth() + 1), D = __pad(d.getDate()), H = d.getHours(), m = __pad(d.getMinutes());
    if (pattern === 'yyyy-MM-dd') return y + '-' + M + '-' + D;
    if (pattern === 'H') return String(H);
    if (pattern === 'HH:mm:ss') return __pad(H) + ':' + m + ':' + __pad(d.getSeconds());
    if (pattern === 'yyyy-MM-dd HH:mm') return y + '-' + M + '-' + D + ' ' + __pad(H) + ':' + m;
    throw new Error('pattern ' + pattern);
  },
  getUuid: function () {
    var h = '';
    for (var i = 0; i < 32; i++) h += Math.floor(Math.random() * 16).toString(16);
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-4' + h.slice(13, 16) + '-a' + h.slice(17, 20) + '-' + h.slice(20);
  },
  DigestAlgorithm: { SHA_256: 'SHA_256' },
  Charset: { UTF_8: 'UTF_8' },
  // Like the real one: signed bytes (-128..127) of the SHA-256 of the UTF-8 text.
  computeDigest: function (alg, text) {
    if (alg !== 'SHA_256') throw new Error('digest ' + alg);
    return __sha256(unescape(encodeURIComponent(String(text)))).map(function (b) { return b > 127 ? b - 256 : b; });
  },
  newBlob: function (content, type, name) {
    return { content: content, type: type, name: name, getName: function () { return this.name; }, getDataAsString: function () { return this.content; } };
  },
};
var PropertiesService = { getScriptProperties: function () { return { setProperty: function (k, v) { __props[k] = v; }, getProperty: function (k) { return __props[k] || null; } }; } };
var ScriptApp = {
  WeekDay: { SUNDAY: 'SUNDAY' },
  getProjectTriggers: function () { return __triggers.slice(); },
  deleteTrigger: function (t) { __triggers = __triggers.filter(function (x) { return x !== t; }); },
  newTrigger: function (fn) {
    var push = function (extra) {
      var t = Object.assign({ fn: fn, getHandlerFunction: function () { return fn; } }, extra);
      __triggers.push(t);
      return t;
    };
    return {
      timeBased: function () {
        return {
          everyHours: function (h) { return { create: function () { return push({ h: h }); } }; },
          onWeekDay: function (d) { return { atHour: function (h) { return { create: function () { return push({ day: d, h: h }); } }; } }; },
        };
      },
    };
  },
};

var MailApp = { sendEmail: function (o) { __mail.push(o); } };
var Session = { getEffectiveUser: function () { return { getEmail: function () { return 'owner@example.com'; } }; } };
var Logger = { log: function (m) { console.log('[Logger] ' + m); } };

// Plain SHA-256 of a byte string (each char 0..255), so the fake needs no Node modules.
function __sha256(msg) {
  var K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
  var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  var bytes = [];
  for (var i = 0; i < msg.length; i++) bytes.push(msg.charCodeAt(i) & 255);
  var bitLen = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  for (i = 7; i >= 0; i--) bytes.push(i >= 4 ? 0 : (bitLen >>> (i * 8)) & 255);
  function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }
  for (var off = 0; off < bytes.length; off += 64) {
    var w = [];
    for (i = 0; i < 16; i++) w[i] = (bytes[off + 4 * i] << 24) | (bytes[off + 4 * i + 1] << 16) | (bytes[off + 4 * i + 2] << 8) | bytes[off + 4 * i + 3];
    for (i = 16; i < 64; i++) {
      var s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      var s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
    for (i = 0; i < 64; i++) {
      var t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      var t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
  }
  var out = [];
  H.forEach(function (x) { out.push((x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255); });
  return out;
}
