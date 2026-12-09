function cachePutJson_(version, jsonString) {
  var entries = {};
  var count = 0;
  var i = 0;
  while (i < jsonString.length) {
    var end = Math.min(i + CACHE_CHUNK_CHARS, jsonString.length);
    // Never end a chunk on a high surrogate: that would split an astral character.
    var last = jsonString.charCodeAt(end - 1);
    if (end < jsonString.length && last >= 0xD800 && last <= 0xDBFF) end--;
    entries['boot_' + version + '_' + count] = jsonString.substring(i, end);
    count++;
    i = end;
  }
  entries['boot_' + version + '_n'] = String(count);
  CacheService.getScriptCache().putAll(entries, CACHE_TTL_SECONDS);
}

function cacheGetJson_(version) {
  var cache = CacheService.getScriptCache();
  var count = parseInt(cache.get('boot_' + version + '_n'), 10);
  if (!(count >= 1)) return null;
  var keys = [];
  for (var i = 0; i < count; i++) keys.push('boot_' + version + '_' + i);
  var found = cache.getAll(keys);
  var parts = [];
  for (var j = 0; j < keys.length; j++) {
    if (typeof found[keys[j]] !== 'string') return null;
    parts.push(found[keys[j]]);
  }
  return parts.join('');
}

function bootstrap_(payload) {
  var version = getVersion_();
  if (payload && Number(payload.since) === version) return { unchanged: true, version: version };

  var cached = null;
  try {
    cached = cacheGetJson_(version);
  } catch (e) {
    cached = null;
  }
  if (cached !== null) {
    try {
      return JSON.parse(cached);
    } catch (e2) {
      // corrupt cache entry: rebuild from the Sheet
    }
  }

  var data = {
    version: version,
    lists: readTable_('Lists'),
    config: readConfig_(),
    trades: readTable_('Trades'),
    sizes: readTable_('Sizes'),
    fees: readTable_('Fees')
  };
  try {
    cachePutJson_(version, JSON.stringify(data));
  } catch (e3) {
    console.warn('bootstrap cache write failed');
  }
  return data;
}

ROUTES_['bootstrap'] = { fn: bootstrap_ };
