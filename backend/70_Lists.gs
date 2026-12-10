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

// list.update rules (the browser mirrors these):
// - value is matched case-insensitively after trimming; the first matching row in that list wins.
// - order is sort ascending, then row order.
// - rename: invalid if another value in the list matches case-insensitively (a case-only change of itself is fine).
//   Renaming a market also renames the parent of its instruments. Trades are never touched.
// - sort is a 1-based target position (clamped to the list length): move the value there, renumber the list 1..n.
// - if nothing differs afterwards the call is unchanged (no version bump).
function listUpdate_(payload) {
  var p = payload || {};
  if (typeof p.list !== 'string' || LIST_NAMES_.indexOf(p.list) === -1) fail_('invalid', 'list');
  if (typeof p.value !== 'string' || p.value.trim() === '') fail_('invalid', 'value');
  var has = function (k) { return p[k] !== undefined && p[k] !== null; };
  var newValue = null;
  if (has('new_value')) {
    if (typeof p.new_value !== 'string') fail_('invalid', 'new_value');
    newValue = p.new_value.trim();
    if (newValue === '' || newValue.length > TRADE_RULES.textMax) fail_('invalid', 'new_value');
  }
  if (has('active') && typeof p.active !== 'boolean') fail_('invalid', 'active');
  if (has('sort') && !(typeof p.sort === 'number' && p.sort % 1 === 0 && p.sort >= 1)) fail_('invalid', 'sort');
  if (newValue === null && !has('active') && !has('sort')) fail_('invalid', 'value');
  var list = p.list;
  var key = p.value.trim().toLowerCase();
  return withLock_(function () {
    var lt = loadTab_('Lists');
    var ix = lt.index;
    var inList = lt.rows.filter(function (r) { return String(r[ix.list]) === list; });
    var target = null;
    inList.forEach(function (r) {
      if (!target && String(r[ix.value]).trim().toLowerCase() === key) target = r;
    });
    if (!target) fail_('invalid', 'value');
    var before = JSON.stringify(lt.rows);
    if (newValue !== null) {
      var newKey = newValue.toLowerCase();
      inList.forEach(function (r) {
        if (r !== target && String(r[ix.value]).trim().toLowerCase() === newKey) fail_('invalid', 'new_value');
      });
      var oldName = String(target[ix.value]).trim();
      if (list === 'market' && oldName !== newValue) {
        lt.rows.forEach(function (r) {
          if (String(r[ix.list]) === 'instrument' && String(r[ix.parent]).trim().toLowerCase() === oldName.toLowerCase()) setCells_(lt, r, { parent: newValue });
        });
      }
      setCells_(lt, target, { value: newValue });
    }
    if (has('active')) setCells_(lt, target, { active: p.active });
    if (has('sort')) {
      var ordered = inList
        .map(function (r, i) { return { r: r, i: i }; })
        .sort(function (a, b) {
          var sa = typeof a.r[ix.sort] === 'number' ? a.r[ix.sort] : Infinity;
          var sb = typeof b.r[ix.sort] === 'number' ? b.r[ix.sort] : Infinity;
          return sa === sb ? a.i - b.i : sa < sb ? -1 : 1;
        })
        .map(function (o) { return o.r; })
        .filter(function (r) { return r !== target; });
      ordered.splice(Math.min(p.sort, ordered.length + 1) - 1, 0, target);
      ordered.forEach(function (r, i) { setCells_(lt, r, { sort: i + 1 }); });
    }
    if (JSON.stringify(lt.rows) === before) return { unchanged: true, value: { lists: listsAll_(lt) } };
    saveTab_(lt, lt.rows.length);
    return { lists: listsAll_(lt) };
  });
}

function listsAll_(lt) {
  return lt.rows.map(function (r) { return rowObject_(lt, r); });
}

ROUTES_['list.add'] = { fn: listAdd_ };
ROUTES_['list.update'] = { fn: listUpdate_ };
