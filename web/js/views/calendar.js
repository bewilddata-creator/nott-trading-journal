// Calendar page: month grid (Sunday first) and the selected day's panel.
// The selected day lives in the URL (#/calendar/<date>), so Edit -> Save/Cancel/Delete and the
// browser back button return to it. Days with trades are tinted by the size of their P/L.
// Laptop: the month and its daily bars, with the day and the month's figures beside them.
// Phone (under 700px): the month (swipe it sideways), the day under it, then best and worst day.
// Picking another day of the month only moves the day's card; a new month plays the page again.
import { monthGrid, calendarMonth, shiftMonth, monthTitle, calendarDate, tintPercent, monthSummary } from '../analytics/calendar.js';
import { monthRange, weekday } from '../analytics/periods.js';
import { dayPnl } from '../analytics/pnl.js';
import { toCents, formatNumber, formatMin } from '../format.js';
import { formatDateLong } from '../dates.js';
import { compare } from '../sheet/model.js';
import { feeRows } from '../fees/model.js';
import { nameKey, typeLabel } from '../trades/model.js';
import { keyed, focusNext, captureFocus, restoreAfterRender } from '../ui/focus.js';
import { pnlSpan, signOf, signed, plural } from '../ui/pnl.js';
import { el, button } from '../ui/dom.js';
import { attachTip, tipLine, hoverCapable } from '../ui/tip.js';
import { daySides, sideLine } from '../ui/tip-text.js';
import { card, sideTag, gradePill } from '../ui/kit.js';
import { watchCards, reducedMotion } from '../ui/motion.js';
import { isPhone } from '../ui/layout.js';
import { shortAmount } from '../analytics/phone-dash.js';
import { donutModel, donutRing, dailyBars, barStrip, countPnl } from './dashboard-cards.js';
import { openTradeDetails } from './trade-details.js';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const NOTHING = 'Nothing logged on this day';
const SWIPE_PX = 50;
const POP_MS = { laptop: 22, phone: 14 }; // between one day popping in and the next

// ---- pure builders ----

// One grid cell. P/L is omitted when nothing happened that day; the count only when n > 0.
export function dayCellModel(month, date) {
  const d = month.days[date];
  const day = String(Number(date.slice(8)));
  const long = formatDateLong(date);
  if (!d) return { day, pl: '', whole: '', short: '', plSign: '', count: '', label: long };
  const pl = signed(d.plCents);
  // Narrow cells: whole units on the laptop, '1.2k' on the phone.
  const whole = `${pl[0] === '+' || pl[0] === '−' ? pl[0] : ''}${formatNumber(Math.abs(d.plCents) / 100, 0)}`;
  const count = d.tradeCount > 0 ? plural(d.tradeCount, 'trade', 'trades') : '';
  return { day, pl, whole, short: shortAmount(d.plCents), plSign: signOf(d.plCents), count, label: [long, pl, count].filter(Boolean).join(', ') };
}

// The selected day's panel: trades closed that day and fee entries dated that day.
export function dayPanelModel(data, date, today) {
  const d = dayPnl(data, date);
  const empty = d.trades.length === 0 && d.fees.length === 0;
  const trades = [...d.trades].sort(compare('date_sold')).map((t) => {
    const blank = t.profit_loss === '' || t.profit_loss == null;
    const c = blank ? null : toCents(t.profit_loss);
    const size = formatMin(t.total_size, 0);
    return {
      id: t.id,
      name: nameKey(t),
      side: typeLabel(t.type).toUpperCase(),
      sub: [t.strategy, size && `size ${size}`].filter(Boolean).join(' · '),
      grade: t.grade || '',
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
  return {
    date: formatDateLong(date),
    title: `${WEEKDAYS[weekday(date)]} ${formatDateLong(date)}`,
    count: trades.length ? plural(trades.length, 'trade', 'trades') : '',
    pl: empty ? '' : signed(d.plCents),
    plSign: empty ? '' : signOf(d.plCents),
    totalCents: d.plCents,
    empty,
    trades,
    fees,
  };
}

// ---- view ----

export function renderCalendar(root, { data, id, today, navigate, animate = false }) {
  const focus = captureFocus(root);
  const selected = calendarDate(id, today);
  const ym = selected.slice(0, 7);
  const month = calendarMonth(data, ym);
  const phone = isPhone();
  // The month this page showed last, when the page is already on screen.
  const was = root.querySelector('.calendar')?.dataset.ym;
  const dayOnly = animate && was === ym;
  const move = animate && !dayOnly && !reducedMotion();
  // Focus follows the clicked control across the re-render the hash change causes.
  // The same hash fires no hashchange, so a pending focus would linger: do nothing then.
  const go = (date, key = null) => {
    if (date === selected && id === date) return;
    focusNext(key);
    revealPanel = !!key?.startsWith('day:');
    navigate(`#/calendar/${date}`);
  };
  const slide = move && was && was !== ym ? (ym > was ? 'left' : 'right') : '';
  const view = { data, ym, month, selected, today, go, phone, move, slide };

  const page = el('div', { className: phone ? 'calendar phone-cal' : 'calendar' });
  page.dataset.ym = ym;
  const panel = dayPanel(data, selected, today, phone);
  const slot = el('div');
  slot.append(panel);
  // Each card has its own box, so a change of day can leave all but the day's card still.
  const boxed = (node) => {
    const box = el('div');
    box.append(node);
    return box;
  };
  const others = [boxed(monthCard(view))];
  if (phone) {
    page.append(others[0], slot, bestAndWorst(data, ym, move));
  } else {
    others.push(boxed(barsCard(data, ym, today)), boxed(monthFigures(data, ym)));
    const hello = el('div', { className: 'hello' });
    hello.append(el('h1', {}, 'Calendar'), el('p', {}, 'Pick a day to see its trades.'));
    const left = el('div', { className: 'stack' });
    left.append(others[0], others[1]);
    const right = el('div', { className: 'stack' });
    right.append(slot, others[2]);
    const cols = el('div', { className: 'cols' });
    cols.append(left, right);
    page.append(hello, cols);
  }

  root.replaceChildren(page);
  if (dayOnly) {
    for (const box of others) watchCards(box, false);
    watchCards(slot, true);
  } else {
    watchCards(page, animate);
  }
  restoreAfterRender(root, focus);
  // The day panel can be off screen: after picking a day, bring its top into view.
  if (revealPanel) {
    revealPanel = false;
    if (panel.getBoundingClientRect().top > window.innerHeight - 80) panel.scrollIntoView({ block: 'nearest' });
  }
}

let revealPanel = false;

function monthCard(view) {
  const { data, ym, month, selected, go, phone } = view;
  const c = card({ className: 'cal-month' });
  const h = el('div', { className: 'calhead' });
  const arrow = (text, delta, key, name) => {
    const b = keyed(button(text, 'round', () => go(shiftMonth(selected, delta), key)), key);
    b.setAttribute('aria-label', name);
    return b;
  };
  const prev = arrow('‹', -1, 'cal-prev', 'Previous month');
  const next = arrow('›', 1, 'cal-next', 'Next month');
  const title = el('h2', { className: 'cal-title' }, monthTitle(ym));
  const count = plural(month.monthTradeCount, 'trade', 'trades');
  const total = el('div', { className: 'cal-total' });
  h.append(prev, title, next);
  if (phone) {
    const days = monthSummary(data, ym).daysTraded;
    total.append(countPnl(month.monthPlCents, 'mid'), el('p', { className: 'sub' }, `${count} on ${plural(days, 'day', 'days')}`));
    c.append(h, total, grid(view));
  } else {
    total.append(countPnl(month.monthPlCents, 'mid'), el('span', { className: 'sub' }, count));
    h.append(total);
    c.append(h, grid(view));
  }
  return c;
}

function grid(view) {
  const { data, ym, month, selected, today, go, phone, move, slide } = view;
  const g = el('div', { className: ['cal', move ? 'pop' : '', phone ? slide : ''].filter(Boolean).join(' ') });
  for (const w of WEEKDAYS) g.append(el('div', { className: 'wd', 'aria-hidden': 'true' }, phone ? w[0] : w));
  const weeks = monthGrid(ym);
  const lead = weeks[0].filter((d) => d === null).length;
  for (let i = 0; i < lead; i++) g.append(el('div'));
  const peak = Math.max(0, ...Object.values(month.days).filter((d) => d.tradeCount).map((d) => Math.abs(d.plCents)));
  const swipe = phone ? swipeable(g, (n) => go(shiftMonth(selected, n))) : null;
  for (const date of weeks.flat().filter(Boolean)) {
    const m = dayCellModel(month, date);
    const b = keyed(button('', 'cal-day', () => {
      if (!swipe?.swiped()) go(date, `day:${date}`);
    }), `day:${date}`);
    b.setAttribute('aria-label', m.label);
    b.setAttribute('aria-pressed', String(date === selected));
    if (date === today) b.setAttribute('aria-current', 'date');
    // A day with only fees is not a trading day: its figure shows, the cell stays plain.
    const d = month.days[date];
    const tint = d?.tradeCount ? tintPercent(d.plCents, peak, phone) : 0;
    if (tint) b.style.background = `color-mix(in oklch, var(${d.plCents > 0 ? '--green' : '--red'}) ${tint}%, #fff)`;
    if (move) b.style.animationDelay = `${(lead + Number(m.day)) * POP_MS[phone ? 'phone' : 'laptop']}ms`;
    b.append(el('span', { className: 'cal-num' }, m.day));
    if (phone) b.append(pnlSpan(m.short || '\u00a0', m.plSign, 'cal-pl'));
    else {
      if (m.pl) b.append(pnlSpan(m.whole, m.plSign, 'cal-pl'));
      if (m.count) b.append(el('span', { className: 'cal-day-count' }, m.count));
    }
    // Mouse only: on touch screens a tap selects the day and its panel shows the same.
    if (m.pl) attachTip(b, () => dayTip(data, date), { tap: 'none' });
    g.append(b);
  }
  return g;
}

// A sideways drag of more than SWIPE_PX changes the month (left: the next one). swiped() says
// whether the last press was one, so that its click does not also pick a day.
function swipeable(node, step) {
  let from = null;
  let done = false;
  node.addEventListener?.('pointerdown', (e) => {
    from = e.clientX;
    done = false;
  });
  node.addEventListener?.('pointercancel', () => { from = null; });
  node.addEventListener?.('pointerup', (e) => {
    if (from !== null && Math.abs(e.clientX - from) > SWIPE_PX) {
      done = true;
      step(e.clientX < from ? 1 : -1);
    }
    from = null;
  });
  return { swiped: () => done };
}

// The laptop's daily bars for the month, with the Profit / loss card's pop-ups.
function barsCard(data, ym, today) {
  const range = monthRange(ym);
  const c = card({ title: 'Day by day', side: monthTitle(ym), className: 'cal-bars' });
  c.append(barStrip({ unit: 'day', ...dailyBars(data, range.from, range.to, today) }, { data, today, range }));
  return c;
}

function monthFigures(data, ym) {
  const s = monthSummary(data, ym);
  const c = card({ title: 'This month', className: 'cal-figures' });
  const ul = el('ul', { className: 'cal-figure-list' });
  const row = (label, day, value) => {
    const li = el('li');
    const name = el('span', {}, label);
    if (day) name.append(el('small', {}, formatDateLong(day)));
    li.append(name, value);
    ul.append(li);
  };
  const figure = (x) => (x ? pnlSpan(signed(x.v), signOf(x.v)) : el('span', {}, '–'));
  row('Days traded', null, el('span', {}, String(s.daysTraded)));
  row('Best day', s.best?.date, figure(s.best));
  row('Worst day', s.worst?.date, figure(s.worst));
  c.append(ul);
  return c;
}

// The phone's two tiles under the day.
function bestAndWorst(data, ym, move) {
  const s = monthSummary(data, ym);
  const strip = el('div', { className: move ? 'cal-strip pop' : 'cal-strip' });
  for (const [label, x] of [['Best day', s.best], ['Worst day', s.worst]]) {
    const tile = el('div', { className: 'cal-stat' });
    const name = x ? `${label} · ${formatDateLong(x.date)}` : label;
    tile.append(el('span', {}, name), x ? pnlSpan(signed(x.v), signOf(x.v)) : el('b', {}, '–'));
    strip.append(tile);
  }
  return strip;
}

// The day's long / short ring and lines. The day panel shows the ring on the phone only: the
// laptop has it in the pop-up (and a touch screen, which has no pop-up, keeps it in the panel) (Nott, 30 Dec 2026). A fees-only day has just the Fees line.
function sidesBlock(d, withRing = true) {
  const box = el('div', { className: 'day-sides' });
  const ring = donutModel(d.long, d.short);
  if (ring && withRing) box.append(donutRing(ring, 56));
  const lines = el('div', { className: 'day-lines' });
  for (const s of d.sides) {
    const name = el('span', { className: `day-side ${s.label === 'Long' ? 'lg' : 'sh'}` }, sideLine(s));
    lines.append(tipLine([name, pnlSpan(signed(s.cents), signOf(s.cents))]));
  }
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

// The day: its total, the trades (each opens the trade; on the phone its details first),
// Long / Short / Fees and the fee entries.
function dayPanel(data, date, today, phone) {
  const p = dayPanelModel(data, date, today);
  const c = card({ title: p.title, side: p.count, className: 'cal-panel' });
  if (p.empty) {
    c.append(el('p', { className: 'sub' }, NOTHING));
    return c;
  }
  c.append(countPnl(p.totalCents, 'mid'));
  if (p.trades.length) {
    const ul = el('ul', { className: 'dash-latest-list' });
    for (const t of p.trades) {
      // The phone shows the details first; the laptop opens the trade.
      const a = keyed(phone
        ? button('', 'dash-latest-row', () => openTradeDetails(data.trades.find((x) => x.id === t.id), data, today))
        : el('a', { href: t.href, className: 'dash-latest-row' }), `edit-trade:${t.id}`);
      const name = el('span', { className: 'nm dash-label' }, t.name);
      if (t.sub) name.append(el('small', {}, t.sub));
      const figure = pnlSpan(t.pl, t.plSign);
      a.append(sideTag(t.side), name);
      if (phone) {
        const end = el('span', { className: 'end' });
        end.append(figure, gradePill(t.grade));
        a.append(end);
      } else {
        a.append(gradePill(t.grade), figure);
      }
      const li = el('li');
      li.append(a);
      ul.append(li);
    }
    c.append(ul, sidesBlock(daySides(data, date), phone || !hoverCapable()));
  }
  if (p.fees.length) {
    const ul = el('ul', { className: 'cal-fees' });
    for (const f of p.fees) {
      const a = keyed(el('a', { href: f.href }), `edit-fee:${f.id}`);
      a.append(el('span', { className: 'dash-label' }, f.text), pnlSpan(f.amount, f.amountSign));
      const li = el('li');
      li.append(a);
      ul.append(li);
    }
    c.append(el('h3', {}, 'Fee entries'), ul);
  }
  return c;
}
