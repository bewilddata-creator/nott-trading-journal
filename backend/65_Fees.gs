
function normalizeFee_(p) {
  var R = FEE_RULES;
  function bad(field) { fail_('invalid', field); }
  if (typeof p.id !== 'string' || p.id === '' || p.id.length > R.idMax) bad('id');
  if (!isDateString_(p.date)) bad('date');
  if (typeof p.trade_id !== 'string') bad('trade_id');
  if (p.trade_id !== '') {
    var tt = loadTab_('Trades');
    var known = false;
    for (var i = 0; i < tt.rows.length; i++) {
      if (String(tt.rows[i][tt.index.id]) === p.trade_id) { known = true; break; }
    }
    if (!known) bad('trade_id');
  }
  if (typeof p.fee_type !== 'string' || R.fee_type.indexOf(p.fee_type) === -1) bad('fee_type');
  if (!isNum_(p.amount)) bad('amount');
  var amount = roundMoney_(p.amount);
  if (amount === 0) bad('amount');
  var note = p.note === undefined || p.note === null ? '' : p.note;
  if (typeof note !== 'string' || note.length > R.noteMax) bad('note');
  return { id: p.id, date: p.date, trade_id: p.trade_id, fee_type: p.fee_type, amount: amount, note: note };
}

var FEE_CLIENT_FIELDS_ = ['id', 'date', 'trade_id', 'fee_type', 'amount', 'note'];

function feeMatches_(stored, normalized) {
  for (var i = 0; i < FEE_CLIENT_FIELDS_.length; i++) {
    var f = FEE_CLIENT_FIELDS_[i];
    if (stored[f] !== normalized[f]) return false;
  }
  return true;
}

function feeSave_(payload) {
  var p = payload || {};
  return withLock_(function () {
    var n = normalizeFee_(p);
    var base = p.base_updated_at;
    var ft = loadTab_('Fees');
    var found = null;
    for (var i = 0; i < ft.rows.length; i++) {
      if (String(ft.rows[i][ft.index.id]) === n.id) { found = ft.rows[i]; break; }
    }
    // Whole seconds: the returned updated_at must equal what a later read of the Sheet gives back.
    var now = new Date(Math.floor(Date.now() / 1000) * 1000).toISOString();
    var fields = {};
    Object.keys(n).forEach(function (k) { fields[k] = n[k]; });
    fields.updated_at = now;
    var prev = ft.rows.length;
    if (!found) {
      if (base !== undefined && base !== null && base !== '') fail_('conflict');
      var row = [];
      for (var c = 0; c < ft.width; c++) row.push('');
      fields.created_at = now;
      setCells_(ft, row, fields);
      ft.rows.push(row);
      found = row;
    } else {
      var stored = rowObject_(ft, found);
      if (base !== stored.updated_at) {
        if (feeMatches_(stored, n)) return { unchanged: true, value: stored };
        fail_('conflict');
      }
      setCells_(ft, found, fields);
    }
    saveTab_(ft, prev);
    return rowObject_(ft, found);
  });
}

ROUTES_['fee.save'] = { fn: feeSave_ };

function feeDelete_(payload) {
  var p = payload || {};
  if (typeof p.id !== 'string' || p.id === '') fail_('invalid', 'id');
  var id = p.id;
  var base = p.base_updated_at;
  return withLock_(function () {
    var ft = loadTab_('Fees');
    var at = -1;
    for (var i = 0; i < ft.rows.length; i++) {
      if (String(ft.rows[i][ft.index.id]) === id) { at = i; break; }
    }
    if (at === -1) return { unchanged: true, value: { id: id } };
    if (typeof base === 'string' && base !== '' && base !== rowObject_(ft, ft.rows[at]).updated_at) fail_('conflict');
    var prev = ft.rows.length;
    ft.rows.splice(at, 1);
    saveTab_(ft, prev);
    return { id: id };
  });
}

ROUTES_['fee.delete'] = { fn: feeDelete_ };
