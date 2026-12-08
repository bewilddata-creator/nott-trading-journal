import { WEB_APP_URL } from './config.js';

const $results = document.getElementById('results');
const $raw = document.getElementById('raw');
const $btnRead = document.getElementById('btn-read');
const $btnWrite = document.getElementById('btn-write');

/** Trading date: Bangkok date, minus one day before 07:00 (PRD section 5). */
function tradingDate(now = new Date()) {
  const shifted = new Date(now.getTime() - 7 * 3600 * 1000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(shifted); // en-CA gives yyyy-mm-dd
}

/** POST as text/plain so the browser sends no preflight (PRD section 5). */
async function call(action, payload = {}) {
  const t0 = performance.now();
  const res = await fetch(WEB_APP_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action, payload }),
  });
  const text = await res.text();
  const ms = Math.round(performance.now() - t0);
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`Response was not JSON (HTTP ${res.status}). Is the deployment set to "Anyone"?`);
  }
  return { body, ms };
}

function line(state, label, detail = '') {
  const li = document.createElement('li');
  const icon = document.createElement('span');
  icon.className = state;
  icon.textContent = state === 'ok' ? '✓' : state === 'fail' ? '✗' : '…';
  const text = document.createElement('span');
  text.textContent = label;
  if (detail) {
    const d = document.createElement('span');
    d.className = 'detail';
    d.textContent = ` — ${detail}`;
    text.append(d);
  }
  li.append(icon, text);
  $results.append(li);
}

function configured() {
  if (!WEB_APP_URL || WEB_APP_URL.startsWith('PASTE_')) {
    line('fail', 'Web app URL not set', 'put it in web/config.js');
    return false;
  }
  return true;
}

async function run(action) {
  $results.replaceChildren();
  $raw.textContent = '–';
  line('ok', 'Page served', location.host || 'local file');
  if (!configured()) return;

  $btnRead.disabled = $btnWrite.disabled = true;
  try {
    const { body, ms } = await call(action);
    $raw.textContent = JSON.stringify(body, null, 2);
    line('ok', 'Backend reachable', `${ms} ms`);

    if (!body.ok) {
      line('fail', 'Backend returned an error', body.error + (body.field ? ` (${body.field})` : ''));
      return;
    }
    const d = body.data;

    if (action === 'ping') {
      line('ok', 'Backend version', d.backendVersion);
      line('ok', 'Sheet connected', d.sheetName);
      line(d.scriptTimeZone === 'Asia/Bangkok' ? 'ok' : 'fail', 'Script time zone', d.scriptTimeZone);
      line(d.sheetTimeZone === 'Asia/Bangkok' ? 'ok' : 'fail', 'Sheet time zone', d.sheetTimeZone);
      for (const t of d.tabs) {
        if (!t.exists) line('fail', `Tab ${t.name}`, 'missing');
        else if (!t.headersOk) line('fail', `Tab ${t.name}`, `missing headers: ${t.missing.join(', ')}`);
        else line('ok', `Tab ${t.name}`, `headers OK, ${t.rows} rows`);
      }
      const mine = tradingDate();
      line(mine === d.tradingDate ? 'ok' : 'fail', 'Trading date matches',
        `browser ${mine}, backend ${d.tradingDate} (backend time ${d.serverTime})`);
    } else {
      line('ok', 'Written to Sheet', `Config › last_ping = ${d.written}`);
    }
  } catch (err) {
    line('fail', 'Request failed', err.message);
  } finally {
    $btnRead.disabled = $btnWrite.disabled = false;
  }
}

$btnRead.addEventListener('click', () => run('ping'));
$btnWrite.addEventListener('click', () => run('ping.write'));
