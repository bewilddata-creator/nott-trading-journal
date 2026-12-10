var CONFIG_KEYS_ = ['size_groups_mode', 'size_groups_manual'];

// Returns the normalised value (manual boundaries joined with no spaces), or null when invalid.
function configValue_(key, raw) {
  if (typeof raw === 'number') raw = String(raw);
  if (typeof raw !== 'string') return null;
  var v = raw.trim();
  if (key === 'size_groups_mode') return v === 'auto' || v === 'manual' ? v : null;
  var parts = v.split(',');
  if (parts.length > 5) return null;
  var prev = 0;
  for (var i = 0; i < parts.length; i++) {
    var t = parts[i].trim();
    if (!/^\d+(\.\d+)?$/.test(t)) return null;
    var n = Number(t);
    if (!(n > prev)) return null;
    prev = n;
    parts[i] = t;
  }
  return parts.join(',');
}

function configSet_(payload) {
  var p = payload || {};
  if (typeof p.key !== 'string' || CONFIG_KEYS_.indexOf(p.key) === -1) fail_('invalid', 'key');
  var value = configValue_(p.key, p.value);
  if (value === null) fail_('invalid', 'value');
  var key = p.key;
  return withLock_(function () {
    var ct = loadTab_('Config');
    var ix = ct.index;
    var found = null;
    ct.rows.forEach(function (r) {
      if (!found && String(r[ix.key]).trim() === key) found = r;
    });
    if (found && String(found[ix.value]) === value) return { unchanged: true, value: { config: readConfig_() } };
    var prev = ct.rows.length;
    if (found) {
      setCells_(ct, found, { value: value });
    } else {
      var row = [];
      for (var c = 0; c < ct.width; c++) row.push('');
      setCells_(ct, row, { key: key, value: value });
      ct.rows.push(row);
    }
    saveTab_(ct, prev);
    return { config: readConfig_() };
  });
}

ROUTES_['config.set'] = { fn: configSet_ };
