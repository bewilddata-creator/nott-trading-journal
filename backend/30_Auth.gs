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
