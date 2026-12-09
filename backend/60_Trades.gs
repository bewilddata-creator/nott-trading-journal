function isNum_(v) {
  return typeof v === 'number' && isFinite(v);
}

// Half away from zero to 2 decimals.
function roundMoney_(n) {
  var abs = Math.abs(n);
  var r = abs >= 1e15 || String(abs).indexOf('e') !== -1 ? Math.round(abs * 100) / 100 : Number(Math.round(abs + 'e2') + 'e-2');
  return n < 0 ? -r : r;
}

function normalizeTrade_(p) {
  var R = TRADE_RULES;
  function bad(field) { fail_('invalid', field); }
  function oneOf(v, list, field) { if (typeof v !== 'string' || list.indexOf(v) === -1) bad(field); return v; }
  function text(v, field, max, allowEmpty) {
    if (typeof v !== 'string') bad(field);
    var t = v.trim();
    if ((!allowEmpty && t === '') || t.length > max) bad(field);
    return t;
  }

  if (typeof p.id !== 'string' || p.id === '' || p.id.length > R.idMax) bad('id');
  var status = oneOf(p.status, R.status, 'status');
  if (!isDateString_(p.date_opened)) bad('date_opened');
  var opened = p.date_opened;
  var type = oneOf(p.type, R.type, 'type');
  var market = text(p.market, 'market', R.textMax);
  var instrument = text(p.instrument, 'instrument', R.textMax);
  var strategy = text(p.strategy, 'strategy', R.textMax);
  var ruleBreak = oneOf(p.rule_break, R.rule_break, 'rule_break');
  if (!isNum_(p.entry_price) || p.entry_price <= 0) bad('entry_price');
  if (!(p.total_vol === '' || (isNum_(p.total_vol) && p.total_vol >= 0))) bad('total_vol');

  var inSizes = p.sizes;
  if (!Array.isArray(inSizes) || inSizes.length < 1 || inSizes.length > R.sizesMax) bad('sizes');
  var sizes = inSizes.map(function (s, i) {
    if (!s || typeof s !== 'object' || !isNum_(s.size) || s.size <= 0 || !isDateString_(s.date) || s.date < opened) bad('sizes');
    return { seq: i + 1, date: s.date, size: s.size };
  });

  var dateSold = '', exitPrice = '', profitLoss = '';
  if (status === 'closed') {
    if (!isDateString_(p.date_sold) || p.date_sold < opened) bad('date_sold');
    dateSold = p.date_sold;
    if (!isNum_(p.exit_price) || p.exit_price <= 0) bad('exit_price');
    exitPrice = p.exit_price;
    if (!isNum_(p.profit_loss)) bad('profit_loss');
    profitLoss = roundMoney_(p.profit_loss);
  }

  var grade = oneOf(p.grade, R.grade, 'grade');
  var gradeNote = text(p.grade_note, 'grade_note', R.noteMax, true);
  var fb = text(p.feeling_before, 'feeling_before', R.feelingMax, true);
  var fd = text(p.feeling_during, 'feeling_during', R.feelingMax, true);
  var fa = text(p.feeling_after, 'feeling_after', R.feelingMax, true);

  return {
    trade: {
      id: p.id, status: status, date_opened: opened, date_sold: dateSold, market: market, instrument: instrument, type: type,
      total_vol: p.total_vol, strategy: strategy, rule_break: ruleBreak, entry_price: p.entry_price, exit_price: exitPrice,
      profit_loss: profitLoss, feeling_before: fb, feeling_during: fd, feeling_after: fa, grade: grade, grade_note: gradeNote
    },
    sizes: sizes
  };
}

var TRADE_CLIENT_FIELDS_ = ['id', 'status', 'date_opened', 'date_sold', 'market', 'instrument', 'type', 'total_vol', 'strategy', 'rule_break', 'entry_price', 'exit_price', 'profit_loss', 'feeling_before', 'feeling_during', 'feeling_after', 'grade', 'grade_note'];

function tradeMatches_(storedTrade, storedSizes, normalized) {
  for (var i = 0; i < TRADE_CLIENT_FIELDS_.length; i++) {
    var f = TRADE_CLIENT_FIELDS_[i];
    if (storedTrade[f] !== normalized.trade[f]) return false;
  }
  if (storedSizes.length !== normalized.sizes.length) return false;
  for (var k = 0; k < storedSizes.length; k++) {
    var a = storedSizes[k], b = normalized.sizes[k];
    if (a.seq !== b.seq || a.date !== b.date || a.size !== b.size) return false;
  }
  return true;
}

function tradeSizesFor_(sizeTab, id) {
  return sizeTab.rows
    .filter(function (r) { return String(r[sizeTab.index.trade_id]) === id; })
    .map(function (r) { return rowObject_(sizeTab, r); })
    .sort(function (a, b) { return a.seq - b.seq; });
}

function tradeSave_(payload) {
  var n = normalizeTrade_(payload);
  var id = n.trade.id;
  var base = payload.base_updated_at;
  return withLock_(function () {
    var tt = loadTab_('Trades');
    var st = loadTab_('Sizes');
    var found = null;
    for (var i = 0; i < tt.rows.length; i++) {
      if (String(tt.rows[i][tt.index.id]) === id) { found = tt.rows[i]; break; }
    }
    // Whole seconds: the returned updated_at must equal what a later read of the Sheet gives back.
    var now = new Date(Math.floor(Date.now() / 1000) * 1000).toISOString();
    var totalSize = 0;
    n.sizes.forEach(function (s) { totalSize += s.size; });
    var fields = {};
    Object.keys(n.trade).forEach(function (k) { fields[k] = n.trade[k]; });
    fields.total_size = totalSize;
    fields.size_count = n.sizes.length;
    fields.updated_at = now;

    var prevTrades = tt.rows.length;
    if (!found) {
      if (base !== undefined && base !== null && base !== '') fail_('conflict');
      var row = [];
      for (var c = 0; c < tt.width; c++) row.push('');
      fields.source = 'app';
      fields.created_at = now;
      setCells_(tt, row, fields);
      tt.rows.push(row);
      found = row;
    } else {
      var stored = rowObject_(tt, found);
      if (base !== stored.updated_at) {
        if (tradeMatches_(stored, tradeSizesFor_(st, id), n)) {
          return { unchanged: true, value: tradeResult_(tt, found, st, id) };
        }
        fail_('conflict');
      }
      setCells_(tt, found, fields);
    }

    var prevSizes = st.rows.length;
    st.rows = st.rows.filter(function (r) { return String(r[st.index.trade_id]) !== id; });
    n.sizes.forEach(function (s) {
      var r = [];
      for (var c2 = 0; c2 < st.width; c2++) r.push('');
      setCells_(st, r, { trade_id: id, seq: s.seq, date: s.date, size: s.size });
      st.rows.push(r);
    });
    // Sizes first: if the Trades write then fails, the trade row is unchanged and a retry still matches its base.
    saveTab_(st, prevSizes);
    saveTab_(tt, prevTrades);
    return tradeResult_(tt, found, st, id);
  });
}

function tradeResult_(tt, row, st, id) {
  var out = rowObject_(tt, row);
  out.sizes = tradeSizesFor_(st, id);
  return out;
}

ROUTES_['trade.save'] = { fn: tradeSave_ };

function tradeDelete_(payload) {
  var p = payload || {};
  if (typeof p.id !== 'string' || p.id === '') fail_('invalid', 'id');
  var id = p.id;
  var base = p.base_updated_at;
  return withLock_(function () {
    var tt = loadTab_('Trades');
    var st = loadTab_('Sizes');
    var ft = loadTab_('Fees');
    var at = -1;
    for (var i = 0; i < tt.rows.length; i++) {
      if (String(tt.rows[i][tt.index.id]) === id) { at = i; break; }
    }
    if (at === -1) return { unchanged: true, value: { id: id } };
    for (var f = 0; f < ft.rows.length; f++) {
      if (String(ft.rows[f][ft.index.trade_id]) === id) fail_('has_fees');
    }
    if (typeof base === 'string' && base !== '' && base !== rowObject_(tt, tt.rows[at]).updated_at) fail_('conflict');
    var prevTrades = tt.rows.length;
    var prevSizes = st.rows.length;
    tt.rows.splice(at, 1);
    st.rows = st.rows.filter(function (r) { return String(r[st.index.trade_id]) !== id; });
    // Sizes first: if the Trades write then fails, the trade is still there and a retry deletes it.
    saveTab_(st, prevSizes);
    saveTab_(tt, prevTrades);
    return { id: id };
  });
}

ROUTES_['trade.delete'] = { fn: tradeDelete_ };
