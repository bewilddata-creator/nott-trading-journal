var WRITE_LOCK_WAIT_MS = 10000;

function loadTab_(tabName) {
  var spec = SCHEMA[tabName];
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(tabName);
  if (!spec || !sheet) throw new Error('schema: ' + tabName);
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow < 1 || lastCol < 1) throw new Error('schema: ' + tabName + '.' + spec.headers[0]);
  var values = sheet.getRange(1, 1, lastRow, lastCol).getValues();

  var index = {};
  for (var c = 0; c < values[0].length; c++) {
    var name = String(values[0][c]).trim();
    if (name && !(name in index)) index[name] = c;
  }
  spec.headers.forEach(function (h) {
    if (!(h in index)) throw new Error('schema: ' + tabName + '.' + h);
  });

  var rows = [];
  for (var r = 1; r < values.length; r++) {
    var blank = true;
    for (var k = 0; k < values[r].length; k++) {
      if (values[r][k] !== '' && values[r][k] !== null && values[r][k] !== undefined) { blank = false; break; }
    }
    if (!blank) rows.push(values[r]);
  }
  return { sheet: sheet, spec: spec, index: index, width: values[0].length, rows: rows, sheetRows: lastRow - 1 };
}

// In-memory rows hold unescaped text; every string cell is escaped once here, at write time.
// Writes tab.rows from row 2 in one call; rows beyond the new count are blanked in the same rectangle.
function saveTab_(tab, previousRowCount) {
  var total = Math.max(tab.rows.length, previousRowCount || 0, tab.sheetRows || 0);
  if (total < 1) return;
  var out = [];
  for (var i = 0; i < total; i++) {
    if (i < tab.rows.length) {
      out.push(tab.rows[i].map(function (v) { return typeof v === 'string' ? escapeText_(v) : v; }));
    } else {
      var blank = [];
      for (var j = 0; j < tab.width; j++) blank.push('');
      out.push(blank);
    }
  }
  tab.sheet.getRange(2, 1, total, tab.width).setValues(out);
  tab.sheetRows = total;
}

function rowObject_(tab, rawRow) {
  var obj = {};
  tab.spec.headers.forEach(function (h) {
    obj[h] = convertCell_(rawRow[tab.index[h]], h, tab.spec);
  });
  return obj;
}

function setCells_(tab, rawRow, obj) {
  tab.spec.headers.forEach(function (h) {
    if (Object.prototype.hasOwnProperty.call(obj, h)) {
      rawRow[tab.index[h]] = cellFromValue_(obj[h], h, tab.spec);
    }
  });
}

function cellFromValue_(v, header, spec) {
  if (v === null || v === undefined) return '';
  if (spec.booleans.indexOf(header) !== -1) return v === true || (typeof v === 'string' && v.trim().toUpperCase() === 'TRUE');
  if (typeof v === 'string' && v === '') return '';
  if (spec.dates.indexOf(header) !== -1 && typeof v === 'string') return dateCell_(v);
  if (spec.datetimes.indexOf(header) !== -1 && typeof v === 'string') return new Date(v);
  return v;
}

// setValues parses a plain string like typed input ("8/10" -> date, "0700" -> 700, "TRUE" -> boolean,
// "=X" -> formula, a leading ' is eaten). A leading apostrophe makes Sheets store the rest as text,
// and Sheets hides it, so every non-empty string gets one.
function escapeText_(s) {
  return s === '' ? '' : "'" + s;
}

function dateCell_(s) {
  return new Date(s + 'T00:00:00+07:00');
}

function isDateString_(s) {
  if (typeof s !== 'string') return false;
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  var y = +m[1], mo = +m[2], d = +m[3];
  var dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

// fn may return { unchanged: true, value } to skip the version bump.
function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(WRITE_LOCK_WAIT_MS);
  try {
    var result = fn();
    if (result && typeof result === 'object' && result.unchanged === true) return result.value;
    bumpVersion_();
    return result;
  } finally {
    lock.releaseLock();
  }
}
