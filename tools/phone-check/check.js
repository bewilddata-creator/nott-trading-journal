// Phone-width check: loads every route at 390 px in an iframe, offline, from seeded storage,
// and lists in #report the routes whose page is wider than 390 px.
// The iframes load /web/index.html?phone=1, for which scripts/serve.js replaces fetch with an
// offline stub, so the fake session token never leaves this machine.
import { pickWebAppUrl } from '/web/js/config.js';
import { tradingDate, addDays } from '/web/js/dates.js';

const WIDTH = 390;
const KEYS = ['tj.session', 'tj.cache', 'tj.queue'];
const APP = '/web/index.html?phone=1';

const MARKETS = ['Crypto', 'US', 'TH'];
const INSTRUMENTS = [
  ['BTCUSDT', 'Crypto'], ['ETHUSDT', 'Crypto'], ['SOLUSDT', 'Crypto'], ['DOGEUSDT', 'Crypto'],
  ['AAPL', 'US'], ['NVDA', 'US'], ['PTT', 'TH'], ['CPALL', 'TH'],
];
const STRATEGIES = ['Trend following', 'Candle reversal', 'EMA / SMA line', 'Trend checking', 'Intuition',
  'Overnight with stop loss', 'Trust chat group', 'Scalping', 'Other'];
const GRADES = ['green', 'yellow', 'red', ''];
const RULE_BREAKS = ['No', 'Yes', 'Yes and No', 'No'];
const FEELING = 'Calm before the open, watched the 15m chart closely and waited for confirmation before adding size';

// A fixed dataset of 40 trades (3 still open) and 10 fees, dated relative to today so the
// Today / This month views have something to show.
export function dataset(today) {
  const trades = [];
  const sizes = [];
  for (let i = 0; i < 40; i++) {
    const open = i >= 37;
    const id = `pc-trade-${String(i + 1).padStart(2, '0')}`;
    const [instrument, market] = INSTRUMENTS[i % INSTRUMENTS.length];
    const sold = open ? '' : addDays(today, -Math.floor(i * 1.6));
    const opened = open ? addDays(today, -(i - 37)) : addDays(sold, -(i % 3));
    const n = (i % 4) + 1;
    let total = 0;
    for (let s = 1; s <= n; s++) {
      const size = 100 * s + (i % 7) * 25;
      total += size;
      sizes.push({ trade_id: id, seq: s, date: opened, size });
    }
    const pl = open ? '' : Math.round(((i % 5) - 2.3) * (137.45 + i * 11.3) * 100) / 100;
    trades.push({
      id, status: open ? 'open' : 'closed', date_opened: opened, date_sold: sold, market, instrument,
      type: i % 3 === 0 ? 'SHORT' : 'LONG', total_size: total, size_count: n,
      total_vol: i % 4 === 0 ? '' : total * 12.5, strategy: STRATEGIES[i % STRATEGIES.length],
      rule_break: RULE_BREAKS[i % RULE_BREAKS.length], entry_price: 1234.5678 + i, exit_price: open ? '' : 1250.125 + i,
      profit_loss: pl, feeling_before: i % 2 ? FEELING : '', feeling_during: i % 3 ? 'Nervous when it pulled back' : '',
      feeling_after: i % 4 ? FEELING : '', grade: open ? '' : GRADES[i % GRADES.length],
      grade_note: i % 5 === 0 ? 'Good patience, but exited a little early on the second leg' : '',
      source: i < 20 ? 'import' : 'manual', created_at: `${opened}T03:00:00.000Z`, updated_at: `${opened}T03:00:00.000Z`,
    });
  }
  const fees = [];
  for (let i = 0; i < 10; i++) {
    const t = trades[i * 3];
    fees.push({
      id: `pc-fee-${i + 1}`, date: addDays(today, -i * 3), trade_id: i % 2 ? t.id : '',
      fee_type: ['funding', 'trading', 'both'][i % 3], amount: -Math.round((3.21 + i * 1.7) * 100) / 100,
      note: i % 2 ? '' : 'Funding fee charged overnight on the open BTC position',
      created_at: `${addDays(today, -i * 3)}T03:00:00.000Z`, updated_at: `${addDays(today, -i * 3)}T03:00:00.000Z`,
    });
  }
  const lists = [
    ...MARKETS.map((value, i) => ({ list: 'market', value, parent: '', active: true, sort: i + 1 })),
    ...INSTRUMENTS.map(([value, parent], i) => ({ list: 'instrument', value, parent, active: true, sort: i + 1 })),
    ...STRATEGIES.map((value, i) => ({ list: 'strategy', value, parent: '', active: true, sort: i + 1 })),
  ];
  // Long names and unbroken notes, which must wrap rather than widen the page.
  const LONG_NAME = 'VERYLONGINSTRUMENTNAMEWITHNOSPACESPERPETUAL';
  Object.assign(trades[0], { instrument: LONG_NAME, grade_note: 'x'.repeat(120), feeling_before: 'y'.repeat(160) });
  Object.assign(trades[39], { instrument: LONG_NAME, strategy: 'Averagingdownintoaveryextendedbreakoutretest' });
  fees[0].note = 'z'.repeat(140);
  lists.push({ list: 'instrument', value: LONG_NAME, parent: trades[0].market, active: true, sort: 99 });

  return { trades, sizes, fees, lists, config: { size_groups_mode: 'auto' }, version: 1 };
}

function routes(data) {
  const openId = data.trades.find((t) => t.status === 'open').id;
  return [
    { label: 'dashboard (Today)', hash: '#/dashboard' },
    { label: 'dashboard (Month)', hash: '#/dashboard', click: 'Month' },
    { label: 'dashboard (Year)', hash: '#/dashboard', click: 'Year' },
    { label: 'calendar', hash: '#/calendar' },
    { label: 'trades', hash: '#/trades' },
    { label: `trades/${openId}`, hash: `#/trades/${openId}` },
    { label: 'fees', hash: '#/fees' },
    { label: 'sheet', hash: '#/sheet' },
    { label: 'fortune', hash: '#/fortune' },
    { label: 'settings', hash: '#/settings' },
  ];
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Resolves once the app has rendered a page from the cache (not the "Loading…" tile).
async function rendered(frame) {
  for (let i = 0; i < 100; i++) {
    const page = frame.contentDocument?.getElementById('page');
    if (page && page.children.length && !page.textContent.includes('Loading…')) return;
    await sleep(50);
  }
  throw new Error('the app did not render');
}

function loadFrame(frame, src) {
  return new Promise((resolve) => {
    frame.addEventListener('load', resolve, { once: true });
    frame.src = src;
  });
}

async function measure(route, figure, full) {
  const frame = figure.querySelector('iframe');
  await loadFrame(frame, `${APP}${route.hash}`);
  await rendered(frame);
  const doc = frame.contentDocument;
  if (route.click) {
    const button = [...doc.querySelectorAll('button')].find((b) => b.textContent.trim() === route.click);
    button.click();
    await sleep(50);
  }
  await doc.fonts?.ready;
  await sleep(300);
  const scrollWidth = doc.documentElement.scrollWidth;
  if (full) frame.style.height = `${doc.documentElement.scrollHeight + 2}px`;
  return { route: route.label, scrollWidth };
}

async function run() {
  const only = new URLSearchParams(location.search).get('only');
  const saved = Object.fromEntries(KEYS.map((k) => [k, localStorage.getItem(k)]));
  const today = tradingDate();
  const data = dataset(today);
  const report = document.getElementById('report');
  const tbody = document.querySelector('#results tbody');
  // Put the user's own storage back once: when the run ends, or if the page is left mid-run.
  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    for (const [k, v] of Object.entries(saved)) {
      if (v === null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    }
  };
  window.addEventListener('pagehide', restore);
  try {
    localStorage.setItem('tj.session', JSON.stringify({ token: 'phone-check-fake-token', email: 'phone.check@example.com', exp: Date.UTC(2099, 0, 1) }));
    // The app ignores a cache stamped for another backend, so stamp it with the one it will pick.
    localStorage.setItem('tj.cache', JSON.stringify({ ...data, source: pickWebAppUrl(location.hostname) }));
    localStorage.removeItem('tj.queue');

    const results = [];
    const list = routes(data).filter((r) => !only || r.label === only);
    for (const route of list) {
      const figure = document.createElement('figure');
      figure.innerHTML = '<figcaption></figcaption><iframe></iframe>';
      figure.firstChild.textContent = route.label;
      document.getElementById('frames').append(figure);
      let r;
      try {
        r = await measure(route, figure, !!only);
      } catch (err) {
        r = { route: route.label, scrollWidth: NaN, error: String(err.message || err) };
      }
      results.push(r);
      const tr = document.createElement('tr');
      tr.innerHTML = '<td></td><td></td>';
      tr.cells[0].textContent = r.route;
      tr.cells[1].textContent = r.error ? `error: ${r.error}` : String(r.scrollWidth);
      if (!(r.scrollWidth <= WIDTH)) tr.className = 'over';
      tbody.append(tr);
    }
    window.phoneCheck = results;
    // An error counts as a failure: a route that cannot be measured has not passed.
    report.textContent = results.filter((r) => !(r.scrollWidth <= WIDTH)).map((r) => r.route).join('\n');
  } finally {
    // Nothing in the frames may write tj.* storage once the user's own is back. The full run
    // unloads them, which stops the app's scripts. The ?only= view is there to be looked at,
    // so its frame stays loaded but can no longer be used.
    for (const frame of document.querySelectorAll('#frames iframe')) {
      if (only) {
        frame.style.pointerEvents = 'none';
        frame.inert = true;
      } else {
        await loadFrame(frame, 'about:blank');
      }
    }
    restore();
    document.body.dataset.done = '1';
  }
}

run();
