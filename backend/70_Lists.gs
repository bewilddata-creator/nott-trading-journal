var LIST_NAMES_ = ['strategy', 'instrument', 'market'];

function listAdd_(payload) {
  var p = payload || {};
  if (typeof p.list !== 'string' || LIST_NAMES_.indexOf(p.list) === -1) fail_('invalid', 'list');
  if (typeof p.value !== 'string') fail_('invalid', 'value');
  var value = p.value.trim();
  if (value === '' || value.length > TRADE_RULES.textMax) fail_('invalid', 'value');
  var parent = '';
  if (p.list === 'instrument') {
    if (typeof p.parent !== 'string' || p.parent.trim() === '' || p.parent.trim().length > TRADE_RULES.textMax) fail_('invalid', 'parent');
    parent = p.parent.trim();
  }
  var list = p.list;
  return withLock_(function () {
    var lt = loadTab_('Lists');
    var ix = lt.index;
    var key = value.toLowerCase();
    var maxSort = 0;
    var found = null;
    lt.rows.forEach(function (r) {
      if (String(r[ix.list]) !== list) return;
      var s = r[ix.sort];
      if (typeof s === 'number' && s > maxSort) maxSort = s;
      if (!found && String(r[ix.value]).trim().toLowerCase() === key) found = r;
    });
    var prev = lt.rows.length;
    if (found) {
      if (rowObject_(lt, found).active === true) return { unchanged: true, value: { lists: listsAll_(lt) } };
      setCells_(lt, found, { active: true });
    } else {
      var row = [];
      for (var c = 0; c < lt.width; c++) row.push('');
      setCells_(lt, row, { list: list, value: value, parent: parent, active: true, sort: maxSort + 1 });
      lt.rows.push(row);
    }
    saveTab_(lt, prev);
    return { lists: listsAll_(lt) };
  });
}

function listsAll_(lt) {
  return lt.rows.map(function (r) { return rowObject_(lt, r); });
}

ROUTES_['list.add'] = { fn: listAdd_ };
