function readTable_(tabName) {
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
    var row = values[r];
    var blank = true;
    for (var k = 0; k < row.length; k++) {
      if (row[k] !== '' && row[k] !== null && row[k] !== undefined) { blank = false; break; }
    }
    if (blank) continue;
    var obj = {};
    spec.headers.forEach(function (h) {
      obj[h] = convertCell_(row[index[h]], h, spec);
    });
    rows.push(obj);
  }
  return rows;
}

function convertCell_(v, header, spec) {
  if (v === null || v === undefined) v = '';
  if (spec.booleans.indexOf(header) !== -1) {
    return v === true || (typeof v === 'string' && v.trim().toUpperCase() === 'TRUE');
  }
  if (spec.dates.indexOf(header) !== -1) {
    if (v instanceof Date) return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
    return typeof v === 'string' ? v.trim() : v;
  }
  if (spec.datetimes.indexOf(header) !== -1) {
    if (v instanceof Date) return v.toISOString();
    return typeof v === 'string' ? v.trim() : v;
  }
  return v;
}

function readConfig_() {
  var config = {};
  readTable_('Config').forEach(function (row) {
    var key = String(row.key).trim();
    if (key) config[key] = row.value instanceof Date ? Utilities.formatDate(row.value, TZ, 'yyyy-MM-dd') : String(row.value);
  });
  return config;
}

function getVersion_() {
  var n = parseInt(PropertiesService.getScriptProperties().getProperty('DATA_VERSION'), 10);
  return n >= 1 ? n : 1;
}

// The caller holds the script lock.
function bumpVersion_() {
  var next = getVersion_() + 1;
  PropertiesService.getScriptProperties().setProperty('DATA_VERSION', String(next));
  return next;
}
