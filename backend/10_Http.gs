// Handlers register themselves: ROUTES_['name'] = { fn: handler, open: true? }
// A handler is fn(payload, { email }) -> data.
var ROUTES_ = {};

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function fail_(code, field) {
  var err = { appError: true, code: code };
  if (field !== undefined) err.field = field;
  throw err;
}

function doGet() {
  return json_({ ok: true, data: { backendVersion: BACKEND_VERSION } });
}

function doPost(e) {
  return json_(route_(e && e.postData ? e.postData.contents : ''));
}

function route_(raw) {
  try {
    var req;
    try {
      req = JSON.parse(raw);
    } catch (parseErr) {
      fail_('invalid', 'body');
    }
    if (!req || typeof req !== 'object') fail_('invalid', 'body');

    var route = Object.prototype.hasOwnProperty.call(ROUTES_, req.action) ? ROUTES_[req.action] : null;
    var email = null;
    if (!route || !route.open) {
      // Task 3 provides verifySessionToken_(token, nowMs) -> { email } or null.
      var session = typeof verifySessionToken_ === 'function' ? verifySessionToken_(req.token, Date.now()) : null;
      if (!session) fail_('unauthorized');
      email = session.email;
    }
    if (!route) fail_('invalid', 'action');

    return { ok: true, data: route.fn(req.payload || {}, { email: email }) };
  } catch (err) {
    if (err && err.appError) {
      var res = { ok: false, error: err.code };
      if (err.field !== undefined) res.field = err.field;
      return res;
    }
    console.error(err && err.stack ? err.stack : String(err));
    return { ok: false, error: 'server' };
  }
}
