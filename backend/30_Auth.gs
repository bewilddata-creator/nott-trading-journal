// Session tokens: base64url(JSON {email, exp}) + "." + base64url(HMAC-SHA256(payloadB64, SESSION_SECRET)).
// exp is in milliseconds; a token is valid while nowMs < exp.

function normEmail_(s) {
  return String(s === undefined || s === null ? '' : s).trim().toLowerCase();
}

function allowedEmails_() {
  var raw = PropertiesService.getScriptProperties().getProperty('ALLOWED_EMAILS');
  if (!raw) return [];
  return String(raw).split(',').map(normEmail_).filter(function (e) { return e !== ''; });
}

function isAllowed_(email) {
  var e = normEmail_(email);
  return e !== '' && allowedEmails_().indexOf(e) !== -1;
}

// Constant-time over the full length of the longer string; a length mismatch is false.
function safeEqual_(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  var diff = a.length ^ b.length;
  var n = Math.max(a.length, b.length);
  for (var i = 0; i < n; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function sessionSecret_() {
  var secret = PropertiesService.getScriptProperties().getProperty('SESSION_SECRET');
  return secret ? String(secret) : null;
}

// Real Apps Script keeps '=' padding, the test fake does not: strip it so tokens are identical.
function b64urlEncode_(input) {
  return Utilities.base64EncodeWebSafe(input).replace(/=+$/, '');
}

function b64urlToString_(s) {
  var padded = s + '===='.slice(0, (4 - (s.length % 4)) % 4);
  return Utilities.newBlob(Utilities.base64DecodeWebSafe(padded)).getDataAsString();
}

function signPayload_(payloadB64, secret) {
  return b64urlEncode_(Utilities.computeHmacSha256Signature(payloadB64, secret));
}

function createSessionToken_(email, nowMs) {
  var secret = sessionSecret_();
  if (!secret) throw new Error('SESSION_SECRET is not set');
  var payload = b64urlEncode_(JSON.stringify({
    email: normEmail_(email),
    exp: nowMs + SESSION_DAYS * 864e5
  }));
  return payload + '.' + signPayload_(payload, secret);
}

// Returns the normalised email, or null for anything not a currently valid session.
function verifySessionToken_(token, nowMs) {
  // The blanket catch is deliberate: any malformed token must fail closed (null), never throw.
  try {
    var secret = sessionSecret_();
    if (!secret || typeof token !== 'string') return null;
    var parts = token.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
    if (!safeEqual_(parts[1], signPayload_(parts[0], secret))) return null;
    var data = JSON.parse(b64urlToString_(parts[0]));
    if (!data || typeof data.email !== 'string' || typeof data.exp !== 'number') return null;
    if (!(nowMs < data.exp)) return null;
    var email = normEmail_(data.email);
    return isAllowed_(email) ? email : null;
  } catch (err) {
    return null;
  }
}

// Asks Google to validate the ID token and returns its normalised email.
// Throws fail_('unauthorized') for anything not a currently valid, verified token for our client.
// Never log idToken: a network error is rethrown without the URL, which contains it.
function verifyGoogleIdToken_(idToken) {
  var clientId = PropertiesService.getScriptProperties().getProperty('OAUTH_CLIENT_ID');
  if (!clientId) fail_('unauthorized');

  var res;
  try {
    res = UrlFetchApp.fetch(
      'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken),
      { muteHttpExceptions: true }
    );
  } catch (err) {
    throw new Error('tokeninfo request failed');
  }
  if (res.getResponseCode() !== 200) fail_('unauthorized');

  var claims;
  try {
    claims = JSON.parse(res.getContentText());
  } catch (parseErr) {
    fail_('unauthorized');
  }
  if (!claims || typeof claims !== 'object') fail_('unauthorized');

  if (claims.aud !== String(clientId)) fail_('unauthorized');
  if (claims.email_verified !== 'true' && claims.email_verified !== true) fail_('unauthorized');
  var expSec = Number(claims.exp);
  if (!isFinite(expSec) || !(expSec * 1000 > Date.now())) fail_('unauthorized');
  var email = normEmail_(claims.email);
  if (!email) fail_('unauthorized');
  return email;
}

function authLogin_(payload) {
  var idToken = payload.idToken;
  if (typeof idToken !== 'string' || idToken === '') fail_('invalid', 'idToken');
  var email = verifyGoogleIdToken_(idToken);
  if (!isAllowed_(email)) fail_('not_allowed');
  var nowMs = Date.now();
  return {
    token: createSessionToken_(email, nowMs),
    email: email,
    exp: nowMs + SESSION_DAYS * 864e5
  };
}

ROUTES_['auth.login'] = { fn: authLogin_, open: true };
