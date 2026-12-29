// One-off import of the old tracker (PRD 12). importRow_ turns one source row into a trade; runImport_ reads the source,
// writes the Import report (dry run) or the trades (real runs).

// Zero-based positions in the source row: column A is 0.
var IMPORT_COL_ = {
  name: 1, date: 2, type: 3, sizes: [4, 5, 6, 7, 8], total_vol: 10, strategy: 11, rule_break: 12, entry_price: 13, exit_price: 14,
  profit_loss: 15, feeling_before: 19, feeling_during: 20, feeling_after: 21, grade_note: 22
};

var IMPORT_MONTHS_ = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

var IMPORT_STRATEGIES_ = {
  'Technical - Trend following': 'Trend following',
  'Technical - Candle reversal': 'Candle reversal',
  'Technical - EMA SMA line': 'EMA / SMA line',
  'Trend Checking': 'Trend checking',
  'Intuition': 'Intuition',
  'Intuition ETH graph': 'Intuition',
  'Overnight with stoploss': 'Overnight with stop loss',
  'Trust chatgroup': 'Trust chat group',
  'Scalping': 'Scalping',
  'Trendline': 'Trendline',
  'Overnight': 'Overnight',
  'Reverse last position': 'Reverse last position',
  'Against trend': 'Against trend',
  'Emotion': 'Emotion'
};

function importText_(v) {
  return v === undefined || v === null ? '' : String(v).trim();
}

// 'yyyy-MM-dd' from a date cell or a 'D Mon YYYY' text; null for anything else.
// A date cell is a midnight in the source's own time zone (tz, Bangkok by default).
function parseOldDate_(v, tz) {
  if (v instanceof Date) return isNaN(v.getTime()) ? null : Utilities.formatDate(v, tz || TZ, 'yyyy-MM-dd');
  var m = /^(\d{1,2})\s+([a-z]+)\s+(\d{4})$/i.exec(importText_(v));
  if (!m) return null;
  var name = m[2].toLowerCase();
  var month = 0;
  IMPORT_MONTHS_.forEach(function (full, i) {
    if (name === full || name === full.slice(0, 3) || (name === 'sept' && full === 'september')) month = i + 1;
  });
  if (!month) return null;
  var out = m[3] + '-' + ('0' + month).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  return isDateString_(out) ? out : null;
}

// A number, '' for an empty cell, or null when it is not a number. Commas are only accepted as thousands separators.
function parseOldNumber_(v) {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') return null;
  var t = v.replace(/\s/g, '');
  if (t === '') return '';
  if (!/^[+-]?((\d+|\d{1,3}(,\d{3})+)(\.\d*)?|\.\d+)$/.test(t)) return null;
  return Number(t.replace(/,/g, ''));
}

// prefix is the original text when it had no mapping, so it can be kept in feeling_before.
function mapStrategy_(text) {
  var t = importText_(text);
  if (Object.prototype.hasOwnProperty.call(IMPORT_STRATEGIES_, t)) return { strategy: IMPORT_STRATEGIES_[t], prefix: '' };
  return { strategy: 'Other', prefix: t };
}

function importRow_(values, background, rowNumber, nowIso, tz) {
  var C = IMPORT_COL_;
  var blocking = [];
  var notes = [];
  function block(msg) { blocking.push('Row ' + rowNumber + ': ' + msg); }
  function number(col, field) {
    var n = parseOldNumber_(values[col]);
    if (n === null) block(field + ' "' + importText_(values[col]) + '" is not a number');
    return n;
  }

  var date = parseOldDate_(values[C.date], tz);
  if (date === null) {
    var rawDate = importText_(values[C.date]);
    block(rawDate === '' ? 'date is empty' : 'date "' + rawDate + '" could not be read');
  }

  var rawType = importText_(values[C.type]);
  var type = rawType.toUpperCase();
  if (TRADE_RULES.type.indexOf(type) === -1) block(rawType === '' ? 'type is empty' : 'type "' + rawType + '" is not LONG or SHORT');

  var ruleBreak = importText_(values[C.rule_break]);
  if (TRADE_RULES.rule_break.indexOf(ruleBreak) === -1) block('rule_break "' + ruleBreak + '" is not No, Yes or Yes and No');

  var sizes = [];
  var badSize = false;
  C.sizes.forEach(function (col, i) {
    var size = number(col, 'size ' + (i + 1));
    if (size === null) badSize = true;
    else if (size !== '') sizes.push({ seq: sizes.length + 1, date: date, size: size });
  });
  if (!sizes.length && !badSize) block('no sizes');

  var totalVol = number(C.total_vol, 'total_vol');
  var entryPrice = number(C.entry_price, 'entry_price');
  var exitPrice = number(C.exit_price, 'exit_price');
  var profitLoss = number(C.profit_loss, 'profit_loss');

  var mapped = mapStrategy_(values[C.strategy]);
  var feelingBefore = importText_(values[C.feeling_before]);
  if (mapped.prefix) {
    feelingBefore = feelingBefore ? mapped.prefix + ' — ' + feelingBefore : mapped.prefix;
    notes.push('Row ' + rowNumber + ': strategy "' + mapped.prefix + '" became Other');
  }

  var trade = {
    id: Utilities.getUuid(), status: 'closed', date_opened: date, date_sold: date, market: 'Crypto',
    instrument: importText_(values[C.name]), type: type, total_vol: totalVol, strategy: mapped.strategy, rule_break: ruleBreak,
    entry_price: entryPrice, exit_price: exitPrice, profit_loss: profitLoss, feeling_before: feelingBefore,
    feeling_during: importText_(values[C.feeling_during]), feeling_after: importText_(values[C.feeling_after]),
    grade: '', grade_note: importText_(values[C.grade_note])
  };

  // Only rows that passed the checks above, so one bad cell is not reported twice.
  if (!blocking.length) {
    var payload = { sizes: sizes };
    Object.keys(trade).forEach(function (k) { payload[k] = trade[k]; });
    try {
      var n = normalizeTrade_(payload);
      trade = n.trade;
      sizes = n.sizes;
    } catch (err) {
      if (!err || !err.appError || err.code !== 'invalid') throw err;
      block(err.field + ' is not valid');
    }
  }

  var totalSize = 0;
  sizes.forEach(function (s) { totalSize += s.size; });
  trade.total_size = totalSize;
  trade.size_count = sizes.length;
  trade.source = 'import';
  trade.created_at = nowIso;
  trade.updated_at = nowIso;

  return { trade: trade, sizes: sizes, blocking: blocking, notes: notes, colour: importText_(background).toLowerCase() };
}

// ---- Runner (menu items in 80_Menu.gs) ----

var IMPORT_SOURCE_TAB = 'New FUTURE Trading';
var IMPORT_FIRST_ROW = 22;
var IMPORT_LAST_COL = 25; // A..Y
// Rows dated before the first real trade are tests in the old tracker: skipped, not blocking.
var IMPORT_FROM_DATE = '2026-08-10';
var IMPORT_FROM_LABEL = '10 Aug 2026';
var IMPORT_REPORT_TAB = 'Import report';
var IMPORT_TITLE = 'Import old tracker';
var IMPORT_PROMPT = 'Paste the link to the old tracker (opened as a Google Sheet)';
var IMPORT_NO_GRADE_COLOURS_ = ['', '#ffffff'];

function importDryRun() { return importFromMenu_('dry'); }
function importRun() { return importFromMenu_('import'); }
function importReplace() { return importFromMenu_('replace'); }

function importFromMenu_(mode) {
  var ui = SpreadsheetApp.getUi();
  var props = PropertiesService.getScriptProperties();
  var last = props.getProperty('IMPORT_SOURCE_ID') || '';
  var message = IMPORT_PROMPT + (last ? '\n\nLeave it empty to use the last one: ' + last : '');
  var answer = ui.prompt(IMPORT_TITLE, message, ui.ButtonSet.OK_CANCEL);
  if (answer.getSelectedButton() !== ui.Button.OK) return null;
  var text = String(answer.getResponseText() || '').trim();
  var id = importSourceId_(text || last);
  if (!id) {
    ui.alert(IMPORT_TITLE, 'That is not a link to a Google Sheet. Open the old tracker as a Google Sheet and copy its link.', ui.ButtonSet.OK);
    return null;
  }
  return runImport_(id, mode);
}

// The id from a Sheets link (…/d/<id>/…) or a bare id; '' when it is neither.
function importSourceId_(text) {
  var t = String(text || '').trim();
  var m = /\/d\/([A-Za-z0-9_-]{20,})/.exec(t);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{20,}$/.test(t) ? t : '';
}

// { '#rrggbb': 'green' | 'yellow' | 'red' | '' } from the Grade colours table of the Import report tab.
function readGradeTable_() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(IMPORT_REPORT_TAB);
  var out = {};
  if (!sheet || sheet.getLastRow() < 1) return out;
  var values = sheet.getRange(1, 1, sheet.getLastRow(), 3).getValues();
  var r = 0;
  while (r < values.length && importText_(values[r][0]) !== 'Grade colours') r++;
  for (r += 2; r < values.length; r++) {
    var colour = importText_(values[r][0]).toLowerCase();
    if (!colour) break;
    var grade = importText_(values[r][2]).toLowerCase();
    out[colour] = TRADE_RULES.grade.indexOf(grade) === -1 ? '' : grade;
  }
  return out;
}

// '1,224.51' / '−10.15' from whole cents, the way the app shows money.
function importMoney_(cents) {
  var abs = Math.abs(cents);
  var whole = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  var body = whole + '.' + ('0' + (abs % 100)).slice(-2);
  return cents < 0 ? '−' + body : body;
}

function importResult_(ok, scan) {
  scan = scan || {};
  return {
    ok: ok, count: scan.count || 0, plCents: scan.plCents || 0, blocking: scan.blocking || [],
    notes: scan.notes || [], colours: scan.colours || []
  };
}

// Reads the source and the Sheet; writes nothing.
function importScan_(source, nowIso) {
  var sheet = source.getSheetByName(IMPORT_SOURCE_TAB);
  if (!sheet) return null;
  var tz = source.getSpreadsheetTimeZone() || TZ;
  var lastRow = sheet.getLastRow();
  var n = lastRow - IMPORT_FIRST_ROW + 1;
  var values = n > 0 ? sheet.getRange(IMPORT_FIRST_ROW, 1, n, IMPORT_LAST_COL).getValues() : [];
  var fills = n > 0 ? sheet.getRange(IMPORT_FIRST_ROW, 1, n, IMPORT_LAST_COL).getBackgrounds() : [];

  var rows = [];
  var blocking = [];
  var rowNotes = [];
  var skipped = [];
  for (var i = 0; i < values.length; i++) {
    // An empty Name is a gap in the data (the tracker has one), not its end.
    if (importText_(values[i][IMPORT_COL_.name]) === '') continue;
    var date = parseOldDate_(values[i][IMPORT_COL_.date], tz);
    if (date !== null && date < IMPORT_FROM_DATE) {
      skipped.push('Row ' + (IMPORT_FIRST_ROW + i) + ' (' + date + ')');
      continue;
    }
    var r = importRow_(values[i], fills[i][IMPORT_COL_.grade_note], IMPORT_FIRST_ROW + i, nowIso, tz);
    rows.push(r);
    blocking = blocking.concat(r.blocking);
    rowNotes = rowNotes.concat(r.notes);
  }

  var grades = readGradeTable_();
  var colours = [];
  var byColour = {};
  var plCents = 0;
  rows.forEach(function (r) {
    if (!byColour[r.colour]) {
      byColour[r.colour] = { colour: r.colour, rows: 0, grade: grades[r.colour] || '' };
      colours.push(byColour[r.colour]);
    }
    byColour[r.colour].rows++;
    var gradeable = IMPORT_NO_GRADE_COLOURS_.indexOf(r.colour) === -1;
    r.trade.grade = gradeable ? byColour[r.colour].grade : '';
    if (isNum_(r.trade.profit_loss)) plCents += Math.round(r.trade.profit_loss * 100);
  });

  var trades = loadTab_('Trades');
  var importIds = [];
  trades.rows.forEach(function (row) {
    if (String(row[trades.index.source]) === 'import') importIds.push(String(row[trades.index.id]));
  });
  var others = trades.rows.length - importIds.length;
  var linkedFees = importLinkedFees_(loadTab_('Fees'), importIds);
  var ungraded = 0;
  rows.forEach(function (r) { if (!r.trade.grade) ungraded++; });

  var notes = [];
  if (skipped.length) notes.push(skipped.length + ' rows dated before ' + IMPORT_FROM_LABEL + ' were skipped: ' + skipped.join(', '));
  if (others) notes.push(others + ' trades not from the import are in the Sheet');
  notes = notes.concat(rowNotes);
  colours.forEach(function (c) {
    if (IMPORT_NO_GRADE_COLOURS_.indexOf(c.colour) === -1 && !c.grade) {
      notes.push('Colour ' + c.colour + ' (' + c.rows + ' rows) has no grade; those trades get no grade');
    }
  });

  return {
    sourceName: source.getName(), rows: rows, count: rows.length, plCents: plCents, blocking: blocking, notes: notes,
    colours: colours, others: others, importIds: importIds, linkedFees: linkedFees, ungraded: ungraded
  };
}

function writeImportReport_(scan, nowIso) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(IMPORT_REPORT_TAB) || ss.insertSheet(IMPORT_REPORT_TAB);
  var out = [
    ['Import report', '', ''],
    ['Source', scan.sourceName, ''],
    ['Run at', Utilities.formatDate(new Date(nowIso), TZ, 'yyyy-MM-dd HH:mm:ss'), ''],
    ['Trades', scan.count, ''],
    ['P/L total', importMoney_(scan.plCents), ''],
    ['Blocking problems', scan.blocking.length, ''],
    ['Notes', scan.notes.length, ''],
    ['', '', ''],
    ['Grade colours', 'Type green, yellow or red in the grade column, then run the dry run or the import again.', ''],
    ['colour', 'rows', 'grade']
  ];
  scan.colours.forEach(function (c) { out.push([c.colour, c.rows, c.grade]); });
  out.push(['', '', '']);
  out.push(['Blocking problems', scan.blocking.length ? 'The import will not run until these are fixed in the old tracker.' : 'None', '']);
  scan.blocking.forEach(function (b) { out.push([b, '', '']); });
  out.push(['', '', '']);
  out.push(['Notes', scan.notes.length ? '' : 'None', '']);
  scan.notes.forEach(function (n) { out.push([n, '', '']); });
  sheet.clear();
  sheet.getRange(1, 1, out.length, 3).setValues(out.map(function (row) {
    return row.map(function (v) { return typeof v === 'string' ? escapeText_(v) : v; });
  }));
}

function importAppendLists_(lt, rows) {
  var ix = lt.index;
  function add(list, value, parent) {
    var key = value.toLowerCase();
    var maxSort = 0;
    for (var i = 0; i < lt.rows.length; i++) {
      var r = lt.rows[i];
      if (String(r[ix.list]) !== list) continue;
      if (String(r[ix.value]).trim().toLowerCase() === key) return;
      if (typeof r[ix.sort] === 'number' && r[ix.sort] > maxSort) maxSort = r[ix.sort];
    }
    var row = [];
    for (var c = 0; c < lt.width; c++) row.push('');
    setCells_(lt, row, { list: list, value: value, parent: parent, active: true, sort: maxSort + 1 });
    lt.rows.push(row);
  }
  add('market', 'Crypto', '');
  rows.forEach(function (r) { add('instrument', r.trade.instrument, 'Crypto'); });
  rows.forEach(function (r) { add('strategy', r.trade.strategy, ''); });
}

// Inside the lock. Returns a refusal message, or '' after writing.
function importWrite_(scan, mode) {
  var tt = loadTab_('Trades');
  var st = loadTab_('Sizes');
  var lt = loadTab_('Lists');
  var isImport = function (row) { return String(row[tt.index.source]) === 'import'; };
  var oldIds = {};
  tt.rows.forEach(function (row) { if (isImport(row)) oldIds[String(row[tt.index.id])] = true; });
  var oldCount = Object.keys(oldIds).length;
  if (mode === 'import' && oldCount) return importRefusals_.already;
  if (mode === 'replace' && oldCount) {
    var k = importLinkedFees_(loadTab_('Fees'), Object.keys(oldIds));
    if (k) return importRefusals_.fees(k);
  }

  var prevTrades = tt.rows.length;
  var prevSizes = st.rows.length;
  var prevLists = lt.rows.length;
  tt.rows = tt.rows.filter(function (row) { return !isImport(row); });
  st.rows = st.rows.filter(function (row) { return !oldIds[String(row[st.index.trade_id])]; });
  scan.rows.forEach(function (r) {
    var row = [];
    for (var c = 0; c < tt.width; c++) row.push('');
    setCells_(tt, row, r.trade);
    tt.rows.push(row);
    r.sizes.forEach(function (s) {
      var sr = [];
      for (var c2 = 0; c2 < st.width; c2++) sr.push('');
      setCells_(st, sr, { trade_id: r.trade.id, seq: s.seq, date: s.date, size: s.size });
      st.rows.push(sr);
    });
  });
  importAppendLists_(lt, scan.rows);
  // Sizes first, as trade.save does: a trade row never points at missing sizes.
  saveTab_(st, prevSizes);
  saveTab_(tt, prevTrades);
  saveTab_(lt, prevLists);
  return '';
}

// How many of the given trade ids have at least one Fees row.
function importLinkedFees_(ft, ids) {
  var wanted = {};
  ids.forEach(function (id) { wanted[id] = true; });
  var linked = {};
  ft.rows.forEach(function (row) {
    var id = String(row[ft.index.trade_id]);
    if (wanted[id]) linked[id] = true;
  });
  return Object.keys(linked).length;
}

var importRefusals_ = {
  already: 'This Sheet already has imported trades, so the import did not run. To import again, use "Import old tracker: replace imported rows".',
  fees: function (k) {
    return k + ' imported trades have fees linked to them, so nothing was replaced. Delete or move those fees first, then replace again.';
  }
};

// mode: 'dry' | 'import' | 'replace'. Shows its own alerts and toast.
function runImport_(sourceId, mode) {
  var ui = SpreadsheetApp.getUi();
  function tell(message) { ui.alert(IMPORT_TITLE, message, ui.ButtonSet.OK); }

  var source;
  try {
    source = SpreadsheetApp.openById(sourceId);
  } catch (err) {
    tell('Could not open that Sheet. Check the link, and that this account can open it.');
    return importResult_(false);
  }
  // Remembered only once it opens, so a bad link never becomes the suggestion.
  PropertiesService.getScriptProperties().setProperty('IMPORT_SOURCE_ID', sourceId);
  var nowIso = new Date(Math.floor(Date.now() / 1000) * 1000).toISOString();
  var scan = importScan_(source, nowIso);
  if (!scan) {
    tell('The old tracker has no tab named "' + IMPORT_SOURCE_TAB + '".');
    return importResult_(false);
  }
  var total = importMoney_(scan.plCents);

  if (mode === 'dry') {
    writeImportReport_(scan, nowIso);
    tell('Dry run: ' + scan.count + ' trades, P/L total ' + total + '. Blocking problems: ' + scan.blocking.length +
      '. Notes: ' + scan.notes.length + '. Nothing was imported; the details are in the ' + IMPORT_REPORT_TAB + ' tab.');
    return importResult_(!scan.blocking.length, scan);
  }

  if (scan.blocking.length) {
    var shown = scan.blocking.slice(0, 10).join('\n');
    var more = scan.blocking.length > 10 ? '\n…and ' + (scan.blocking.length - 10) + ' more (run the dry run to see them all).' : '';
    tell('The import did not run: ' + scan.blocking.length + ' problems must be fixed in the old tracker first.\n\n' + shown + more);
    return importResult_(false, scan);
  }
  if (!scan.count) {
    tell('No trades were found in "' + IMPORT_SOURCE_TAB + '", so nothing was imported.');
    return importResult_(false, scan);
  }
  if (mode === 'import' && scan.importIds.length) {
    tell(importRefusals_.already);
    return importResult_(false, scan);
  }
  if (mode === 'replace' && scan.linkedFees) {
    tell(importRefusals_.fees(scan.linkedFees));
    return importResult_(false, scan);
  }

  var question = (mode === 'replace' && scan.importIds.length ? 'Delete the ' + scan.importIds.length + ' imported trades, then import ' : 'Import ') +
    scan.count + ' trades (P/L total ' + total + ') from "' + scan.sourceName + '"?\n\n' +
    'This Sheet already has ' + scan.others + ' other trades (not from the import). They will stay.\n\n' +
    (scan.ungraded ? scan.ungraded + ' trades will be imported with no grade.\n\n' : '') + 'Continue?';
  if (ui.alert(IMPORT_TITLE, question, ui.ButtonSet.YES_NO) !== ui.Button.YES) return importResult_(false, scan);

  var refusal = withLock_(function () {
    var message = importWrite_(scan, mode);
    return message ? { unchanged: true, value: message } : '';
  });
  if (refusal) {
    tell(refusal);
    return importResult_(false, scan);
  }
  SpreadsheetApp.getActiveSpreadsheet().toast('Imported ' + scan.count + ' trades. P/L total ' + total + '.', 'Trading Journal');
  return importResult_(true, scan);
}
