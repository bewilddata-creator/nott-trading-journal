// One-off import of the old tracker (PRD 12). This part turns one source row into a trade; it does not touch any Sheet.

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
function parseOldDate_(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? null : Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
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

function importRow_(values, background, rowNumber, nowIso) {
  var C = IMPORT_COL_;
  var blocking = [];
  var notes = [];
  function block(msg) { blocking.push('Row ' + rowNumber + ': ' + msg); }
  function number(col, field) {
    var n = parseOldNumber_(values[col]);
    if (n === null) block(field + ' "' + importText_(values[col]) + '" is not a number');
    return n;
  }

  var date = parseOldDate_(values[C.date]);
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
