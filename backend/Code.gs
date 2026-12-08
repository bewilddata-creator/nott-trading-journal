/**
 * Trading Journal backend — smoke test.
 *
 * Proves the full path works: GitHub Pages -> this web app -> the bound Sheet -> back.
 * No login yet (PRD step 1 adds auth.login and session tokens). Returns no trade data,
 * only tab names, header checks and row counts.
 *
 * Bump BACKEND_VERSION on every change, so the page shows whether a redeploy took effect.
 */

const BACKEND_VERSION = 'smoke-1';
const TZ = 'Asia/Bangkok';
const TRADING_DAY_START_HOUR = 7; // PRD section 5: trading day runs 07:00 to 06:59 Bangkok

const EXPECTED_TABS = {
  Trades: ['id', 'status', 'date_opened', 'date_sold', 'market', 'instrument', 'type',
    'total_size', 'size_count', 'total_vol', 'strategy', 'rule_break', 'entry_price',
    'exit_price', 'profit_loss', 'feeling_before', 'feeling_during', 'feeling_after',
    'grade', 'grade_note', 'source', 'created_at', 'updated_at'],
  Sizes: ['trade_id', 'seq', 'date', 'size'],
  Fees: ['id', 'date', 'trade_id', 'fee_type', 'amount', 'note', 'created_at', 'updated_at'],
  Lists: ['list', 'value', 'parent', 'active', 'sort'],
  Config: ['key', 'value'],
};

/** Opening the web app URL in a browser runs the read check. */
function doGet() {
  return json_(handle_({ action: 'ping' }));
}

/** The site sends POST with Content-Type text/plain and a JSON string body (PRD section 5). */
function doPost(e) {
  let req;
  try {
    req = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: 'invalid', field: 'body' });
  }
  return json_(handle_(req));
}

function handle_(req) {
  try {
    switch (req && req.action) {
      case 'ping':
        return { ok: true, data: ping_() };
      case 'ping.write':
        return { ok: true, data: pingWrite_() };
      default:
        return { ok: false, error: 'invalid', field: 'action' };
    }
  } catch (err) {
    console.error(err && err.stack ? err.stack : err); // see Apps Script > Executions
    return { ok: false, error: 'server' };
  }
}

/** Read check: Sheet reachable, every tab present with the right headers. */
function ping_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const tabs = Object.keys(EXPECTED_TABS).map(function (name) {
    const sh = ss.getSheetByName(name);
    if (!sh) return { name: name, exists: false, headersOk: false, rows: 0 };
    const lastCol = Math.max(sh.getLastColumn(), 1);
    const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
    const expected = EXPECTED_TABS[name];
    const missing = expected.filter(function (h) { return headers.indexOf(h) === -1; });
    return {
      name: name,
      exists: true,
      headersOk: missing.length === 0,
      missing: missing,
      rows: Math.max(sh.getLastRow() - 1, 0),
    };
  });

  const now = new Date();
  return {
    backendVersion: BACKEND_VERSION,
    serverTime: Utilities.formatDate(now, TZ, 'yyyy-MM-dd HH:mm:ss'),
    tradingDate: tradingDate_(now),
    scriptTimeZone: Session.getScriptTimeZone(),
    sheetTimeZone: ss.getSpreadsheetTimeZone(),
    sheetName: ss.getName(),
    tabs: tabs,
  };
}

/** Write check: writes the current time to Config key `last_ping`, under a lock. */
function pingWrite_() {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Config');
    if (!sh) throw new Error('Config tab missing');
    const stamp = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss');
    const last = sh.getLastRow();
    const keys = last > 1 ? sh.getRange(2, 1, last - 1, 1).getValues() : [];
    let row = -1;
    for (let i = 0; i < keys.length; i++) {
      if (keys[i][0] === 'last_ping') { row = i + 2; break; }
    }
    if (row === -1) row = last + 1;
    // Leading apostrophe keeps it as text, so the Sheet does not turn it into a date.
    sh.getRange(row, 1, 1, 2).setValues([['last_ping', "'" + stamp]]);
    return { written: stamp };
  } finally {
    lock.releaseLock();
  }
}

/** Trading date: Bangkok date, minus one day before 07:00 (PRD section 5). */
function tradingDate_(now) {
  const shifted = new Date(now.getTime() - TRADING_DAY_START_HOUR * 3600 * 1000);
  return Utilities.formatDate(shifted, TZ, 'yyyy-MM-dd');
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
