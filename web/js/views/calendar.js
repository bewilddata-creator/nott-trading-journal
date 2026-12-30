// Calendar page: month grid (Sunday first) and the selected day's panel.
// The selected day lives in the URL (#/calendar/<date>), so Edit -> Save/Cancel/Delete and the
// browser back button return to it. Cells are never tinted; P/L uses only pnl-pos / pnl-neg.
import { monthGrid, calendarMonth, shiftMonth, monthTitle, calendarDate } from '../analytics/calendar.js';
import { dayPnl } from '../analytics/pnl.js';
import { toCents } from '../format.js';
import { formatDateLong } from '../dates.js';
import { compare } from '../sheet/model.js';
import { feeRows } from '../fees/model.js';
import { nameKey, typeLabel } from '../trades/model.js';
import { keyed, focusNext, captureFocus, restoreAfterRender } from '../ui/focus.js';
import { pnlSpan, signOf, signed, plural } from '../ui/pnl.js';
import { el, button } from '../ui/dom.js';
import { attachTip, tipLine, hoverCapable } from '../ui/tip.js';
import { daySides, sideLine } from '../ui/tip-text.js';
import { donutModel, donutRing } from './dashboard-cards.js';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const NOTHING = 'Nothing logged on this day';

// ---- pure builders ----

// One grid cell. P/L is omitted when nothing happened that day; the count only when n > 0.
export function dayCellModel(month, date) {
  const d = month.days[date];
  const day = String(Number(date.slice(8)));
  const long = formatDateLong(date);
  if (!d) return { day, pl: '', plSign: '', count: '', label: long };
  const pl = signed(d.plCents);
  const count = d.tradeCount > 0 ? plural(d.tradeCount, 'trade', 'trades') : '';
  return { day, pl, plSign: signOf(d.plCents), count, label: [long, pl, count].filter(Boolean).join(', ') };
}

// The selected day's panel: trades closed that day and fee entries dated that day.
export function dayPanelModel(data, date, today) {
  const d = dayPnl(data, date);
  const empty = d.trades.length === 0 && d.fees.length === 0;
  const trades = [...d.trades].sort(compare('date_sold')).map((t) => {
    const blank = t.profit_loss === '' || t.profit_loss == null;
    const c = blank ? null : toCents(t.profit_loss);
    return {
      id: t.id,
      name: `${nameKey(t)} ${typeLabel(t.type)}`.trim(),
      pl: c === null ? '' : signed(c),
      plSign: c === null ? '' : signOf(c),
      href: `#/trades/${encodeURIComponent(t.id)}`,
    };
  });
  const fees = feeRows({ ...data, fees: d.fees }, today).map((r) => ({
    id: r.id,
    text: `${r.position} · ${r.type}`,
    amount: r.amount,
    amountSign: r.amountSign,
    note: r.note,
    href: `#/fees/${encodeURIComponent(r.id)}`,
  }));
  return { date: formatDateLong(date), pl: empty ? '' : signed(d.plCents), plSign: empty ? '' : signOf(d.plCents), empty, trades, fees };
}

// ---- view ----

export function renderCalendar(root, { data, id, today, navigate }) {
  const focus = captureFocus(root);
  const selected = calendarDate(id, today);
  const ym = selected.slice(0, 7);
  const month = calendarMonth(data, ym);
  // Focus follows the clicked control across the re-render the hash change causes.
  // The same hash fires no hashchange, so a pending focus would linger: do nothing then.
  const go = (date, key) => {
    if (date === selected && id === date) return;
    focusNext(key);
    revealPanel = key.startsWith('day:');
    navigate(`#/calendar/${date}`);
  };

  const page = el('div', { className: 'calendar' });
  const tile = el('section', { className: 'tile cal-month' });
  tile.append(header(ym, month, selected, go), grid(data, ym, month, selected, today, go));
  const panel = dayPanel(data, selected, today);
  page.append(tile, panel);

  root.replaceChildren(page);
  restoreAfterRender(root, focus);
  // The day panel sits below the month: after picking a day, bring its top into view if it is off-screen.
  if (revealPanel) {
    revealPanel = false;
    if (panel.getBoundingClientRect().top > window.innerHeight - 80) panel.scrollIntoView({ block: 'nearest' });
  }
}

let revealPanel = false;

function header(ym, month, selected, go) {
  const h = el('div', { className: 'cal-header' });
  const prev = keyed(button('‹', 'cal-nav', () => go(shiftMonth(selected, -1), 'cal-prev')), 'cal-prev');
  prev.setAttribute('aria-label', 'Previous month');
  const next = keyed(button('›', 'cal-nav', () => go(shiftMonth(selected, 1), 'cal-next')), 'cal-next');
  next.setAttribute('aria-label', 'Next month');
  const title = el('h2', { className: 'cal-title' }, monthTitle(ym));
  const total = el('p', { className: 'cal-total' });
  total.append(
    pnlSpan(signed(month.monthPlCents), signOf(month.monthPlCents)),
    el('span', { className: 'cal-count' }, plural(month.monthTradeCount, 'trade', 'trades')),
  );
  h.append(prev, title, next, total);
  return h;
}

function grid(data, ym, month, selected, today, go) {
  const g = el('div', { className: 'cal-grid' });
  for (const w of WEEKDAYS) g.append(el('div', { className: 'cal-wd', 'aria-hidden': 'true' }, w));
  for (const week of monthGrid(ym)) {
    for (const date of week) {
      if (!date) {
        g.append(el('div', { className: 'cal-empty' }));
        continue;
      }
      const m = dayCellModel(month, date);
      const b = keyed(button('', 'cal-day', () => go(date, `day:${date}`)), `day:${date}`);
      b.setAttribute('aria-label', m.label);
      b.setAttribute('aria-pressed', String(date === selected));
      if (date === today) b.setAttribute('aria-current', 'date');
      b.append(el('span', { className: 'cal-num' }, m.day));
      if (m.pl) b.append(pnlSpan(m.pl, m.plSign, 'cal-pl'));
      if (m.count) b.append(el('span', { className: 'cal-day-count' }, m.count));
      // Mouse only: on touch screens a tap selects the day and its panel shows the same.
      if (m.pl) attachTip(b, () => dayTip(data, date), { tap: 'none' });
      g.append(b);
    }
  }
  return g;
}

// The day's long / short ring and lines. The day panel shows the ring on the phone only: the
// laptop has it in the pop-up (Nott, 30 Dec 2026). A fees-only day has just the Fees line.
function sidesBlock(d, withRing = true) {
  const box = el('div', { className: 'day-sides' });
  const ring = donutModel(d.long, d.short);
  if (ring && withRing) box.append(donutRing(ring, 56));
  const lines = el('div', { className: 'day-lines' });
  for (const s of d.sides) lines.append(tipLine([sideLine(s), pnlSpan(signed(s.cents), signOf(s.cents))]));
  if (d.hasFees && (d.feeCents !== 0 || !ring)) {
    const fees = el('div', { className: 'tip-line' }, 'Fees ');
    fees.append(pnlSpan(signed(d.feeCents), signOf(d.feeCents)));
    lines.append(fees);
  }
  box.append(lines);
  return box;
}

function dayTip(data, date) {
  const d = daySides(data, date);
  const box = el('div', { className: 'tip-day' });
  box.append(el('div', { className: 'tip-head' }, formatDateLong(date)), sidesBlock(d));
  if (d.sides.length) {
    const total = el('div', { className: 'tip-total' });
    total.append(el('span', {}, 'Day total'), pnlSpan(signed(d.totalCents), signOf(d.totalCents)));
    box.append(total);
  }
  return box;
}

function dayPanel(data, date, today) {
  const p = dayPanelModel(data, date, today);
  const tile = el('section', { className: 'tile cal-panel' });
  const head = el('div', { className: 'cal-panel-head' });
  head.append(el('h2', {}, p.date));
  if (p.pl) head.append(pnlSpan(p.pl, p.plSign));
  tile.append(head);
  if (p.empty) {
    tile.append(el('p', { className: 'hint' }, NOTHING));
    return tile;
  }
  if (p.trades.length) {
    tile.append(sidesBlock(daySides(data, date), !hoverCapable()));
    const ul = el('ul', { className: 'cal-list' });
    for (const t of p.trades) {
      const li = el('li');
      li.append(
        el('span', { className: 'dash-label' }, t.name),
        pnlSpan(t.pl, t.plSign),
        keyed(el('a', { href: t.href }, 'Edit'), `edit-trade:${t.id}`),
      );
      ul.append(li);
    }
    tile.append(el('h3', {}, 'Trades'), ul);
  }
  if (p.fees.length) {
    const ul = el('ul', { className: 'cal-list' });
    for (const f of p.fees) {
      const li = el('li');
      li.append(
        el('span', { className: 'dash-label' }, f.text),
        pnlSpan(f.amount, f.amountSign),
        keyed(el('a', { href: f.href }, 'Edit'), `edit-fee:${f.id}`),
      );
      ul.append(li);
    }
    tile.append(el('h3', {}, 'Fee entries'), ul);
  }
  return tile;
}
