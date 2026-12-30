// The phone Dashboard's cards (dashboard.js draws the period switch, Custom row and Review around
// them): Open positions, the hero line, stat tiles, tap bars, Long / short, Where it came from,
// Average win vs loss and Latest trades. No pop-ups: a tapped bar or a dragged line writes its
// figure on the line above. Sums are in analytics/phone-dash.js; styles in css/dashboard.css.
import {
  CARDS, NEEDS_MORE, emptyText, pnlCardModel, winLossModel, winLossHint, latestTrades, rowList,
  countPnl, boldFigures, editGroups, groupControls,
} from './dashboard-cards.js';
import { heroChart, barDelays } from './charts.js';
import { phoneBuckets, bucketTotals, periodRunning, statTiles, whereRows, shortAmount } from '../analytics/phone-dash.js';
import { periodSummary, breakdown } from '../analytics/pnl.js';
import { customLabel } from '../analytics/periods.js';
import { periodSides } from '../ui/tip-text.js';
import { typeLabel } from '../trades/model.js';
import { keyed } from '../ui/focus.js';
import { pnlSpan, signOf, signed, plural } from '../ui/pnl.js';
import { card, chips, sideTag, gradePill } from '../ui/kit.js';
import { startCard } from '../ui/motion.js';
import { el, button } from '../ui/dom.js';

const PERIOD_NAMES = { today: 'Today', week: 'This week', month: 'This month', year: 'This year' };
const BAR_TITLES = { day: 'Day by day', week: 'Week by week', month: 'Month by month' };
const WHERE = ['Day', 'Held', 'Name', 'Size', 'Adds'];
const WIDE_OVER = 7; // more bars than this scroll sideways
const WIN_LOSS_LABELS = { 'Avg win': 'Win', 'Avg loss': 'Loss' };

const hint = (text) => el('p', { className: 'hint' }, text);
const isEmpty = (ctx) => {
  const s = periodSummary(ctx.data, ctx.range.from, ctx.range.to);
  return !s.trades.length && !s.fees.length;
};
const piece = (title, className, side) => card({ title, side, className: `dash-${className}` });

function line(className, ...parts) {
  const p = el('p', { className });
  p.append(...parts);
  return p;
}
const bold = (child) => {
  const b = el('b');
  b.append(child);
  return b;
};

function heroCard(ctx) {
  const m = pnlCardModel(ctx.data, ctx.range, ctx.period, ctx.today);
  const c = card({ className: 'dash-hero' });
  const name = ctx.period === 'custom' ? customLabel(ctx.range, ctx.today) : PERIOD_NAMES[ctx.period];
  c.append(line('sub', 'Profit / loss · ', bold(name)));
  const ytd = line('sub dash-ytd', 'After fees · Year to date ', bold(pnlSpan(m.ytd.text, m.ytd.sign)));
  if (m.empty) {
    c.append(hint(m.empty), ytd, el('p', { className: 'dash-range' }, m.range));
    return c;
  }
  const count = periodSummary(ctx.data, ctx.range.from, ctx.range.to).trades.length;
  const rest = `${plural(count, 'trade', 'trades')} · after fees`;
  const read = el('p', { className: 'read', 'aria-live': 'polite' }, rest);
  c.append(countPnl(m.plCents, 'big'), read, ytd, el('p', { className: 'dash-range' }, `${m.range} · ${m.carry}`));
  const points = periodRunning(ctx.data, ctx.range);
  if (points.length > 1) {
    c.append(heroChart(points, (q) => {
      if (q) read.replaceChildren(bold(signed(q.y)), ` · ${q.tip}`);
      else read.textContent = rest;
    }));
  }
  return c;
}

// The swipeable tiles. The Days traded tile keeps the Trades card's "about X a day".
function statStrip(ctx) {
  const strip = el('div', { className: 'dash-strip' });
  const { trades, tradingDays } = periodSummary(ctx.data, ctx.range.from, ctx.range.to);
  statTiles(ctx.data, ctx.range).forEach(([label, text, sign], i) => {
    const tile = el('div', { className: 'dash-stat' });
    tile.style.animationDelay = `${i * 70}ms`;
    tile.append(el('span', {}, label), bold(pnlSpan(text, sign)));
    if (label === 'Days traded' && tradingDays) tile.append(el('small', {}, `about ${(trades.length / tradingDays).toFixed(1)} a day`));
    strip.append(tile);
  });
  return strip;
}

// Bars you tap. The picked bar's figure shows on the line above; the last one with something in it
// is picked first. The pick is kept in state, so data arriving does not move it.
function tapBars(ctx, items) {
  const box = el('div', { className: 'dash-tapbars' });
  const read = el('p', { className: 'read', 'aria-live': 'polite' });
  const wide = items.length > WIDE_OVER;
  const strip = el('div', { className: wide ? 'mbars wide' : 'mbars' });
  const up = Math.max(0, ...items.map((x) => x.v ?? 0));
  const down = Math.max(0, ...items.map((x) => -(x.v ?? 0)));
  const span = up + down || 1;
  const zero = (up / span) * 100;
  const buttons = [];

  const pick = (i) => {
    const x = items[i];
    buttons.forEach((b, j) => b.setAttribute('aria-pressed', String(i === j)));
    read.replaceChildren(
      bold(pnlSpan(signed(x.v), signOf(x.v))),
      ` · ${x.tip} · ${x.n ? plural(x.n, 'trade', 'trades') : 'No trades'}`,
    );
  };

  items.forEach((x, i) => {
    const b = keyed(button('', `mb${x.now ? ' now' : ''}`, () => {
      ctx.state.pickedBar = x.from;
      pick(i);
    }), `pbar:${x.from}`);
    b.disabled = x.v === null;
    b.setAttribute('aria-pressed', 'false');
    b.setAttribute('aria-label', `${x.tip}, ${x.v === null ? 'nothing' : signed(x.v)}`);
    const col = el('span', { className: 'col' });
    const plot = el('span', { className: 'pl' });
    const axis = el('u');
    axis.style.top = `${zero}%`;
    plot.append(axis);
    if (x.v !== null) {
      const up0 = x.v >= 0;
      const height = x.v === 0 ? 1.5 : Math.max(1.5, (Math.abs(x.v) / span) * 100);
      const bar = el('i', { className: `bar ${up0 ? 'up' : 'dn'}` });
      const [grow, wave] = barDelays(i, items.length);
      bar.style.animationDelay = `${grow}ms,${wave}ms`;
      bar.style.height = `${height}%`;
      const figure = el('em', {}, shortAmount(x.v));
      if (up0) {
        bar.style.bottom = `${100 - zero}%`;
        figure.style.bottom = `calc(${100 - zero + height}% + 7px)`;
      } else {
        bar.style.top = `${zero}%`;
        figure.style.top = `calc(${zero + height}% + 7px)`;
      }
      plot.append(bar, figure);
    }
    col.append(plot);
    b.append(col, el('small', {}, x.label));
    buttons.push(b);
    strip.append(b);
  });

  let first = items.findIndex((x) => x.from === ctx.state.pickedBar && x.v !== null);
  if (first < 0) first = items.map((x) => x.v !== null).lastIndexOf(true);
  if (first >= 0) pick(first);
  box.append(read, strip);
  return box;
}

// Once on the page: a strip that scrolls sideways starts with its picked bar in view.
export function showPickedBars(root) {
  for (const strip of root.querySelectorAll('.mbars.wide')) {
    const on = strip.querySelector('.mb[aria-pressed="true"]');
    if (on) strip.scrollLeft = on.offsetLeft + on.offsetWidth + 18 - strip.clientWidth;
  }
}

function barsCard(ctx) {
  const m = phoneBuckets(ctx.period, ctx.range, ctx.today);
  if (!m) return null;
  const c = piece(BAR_TITLES[m.by], 'bars', 'tap a bar');
  if (isEmpty(ctx)) c.append(hint(emptyText(ctx.period)));
  else c.append(tapBars(ctx, bucketTotals(ctx.data, m.buckets)));
  return c;
}

// The split bar with each side's amount. Fees linked to no side are listed under it.
function longShortCard(ctx) {
  const c = piece('Long / short', 'long-short');
  if (isEmpty(ctx)) {
    c.append(hint(emptyText(ctx.period)));
    return c;
  }
  const { from, to } = ctx.range;
  const { long, short } = periodSides(ctx.data, from, to);
  const total = long.count + short.count;
  const longPct = total ? Math.round((long.count / total) * 100) : 0;
  const bar = el('div', { className: 'split', role: 'img', 'aria-label': `${long.count} long, ${short.count} short` });
  const two = el('div', { className: 'two' });
  for (const [side, pct, cls] of [[long, longPct, 'lg'], [short, total ? 100 - longPct : 0, 'sh']]) {
    const part = el('i', { className: cls });
    part.dataset.w = String(pct);
    bar.append(part);
    const box = el('div');
    const name = el('span');
    name.append(el('i', { className: cls, 'aria-hidden': 'true' }), `${side.label} · ${pct}%`);
    box.append(name, bold(pnlSpan(signed(side.cents), signOf(side.cents))), el('small', {}, plural(side.count, 'trade', 'trades')));
    two.append(box);
  }
  c.append(bar, two);
  const shared = breakdown(ctx.data, from, to, (t) => typeLabel(t.type)).sharedCents;
  if (shared) c.append(line('sub', 'Shared fees ', bold(pnlSpan(signed(shared), signOf(shared)))));
  return c;
}

function whereCard(ctx) {
  const { state } = ctx;
  const c = piece('Where it came from', 'where');
  const body = el('div', { className: 'dash-where-body' });
  // An open Edit groups form belongs to Size.
  let by = state.whereBy || (state.editingGroups ? 'Size' : 'Day');
  const fill = () => {
    body.replaceChildren();
    if (by === 'Size' && state.editingGroups) {
      body.append(editGroups(ctx));
      return;
    }
    const rows = whereRows(ctx.data, ctx.range, by, ctx.groups);
    if (!rows) body.append(hint(NEEDS_MORE));
    else if (isEmpty(ctx)) body.append(hint(emptyText(ctx.period)));
    else body.append(rowList(rows, { countUnder: true }));
    if (by === 'Size') body.append(groupControls(ctx));
  };
  const picker = chips(WHERE, by, (value) => {
    if (value === by) return;
    by = state.whereBy = value;
    Object.assign(state, { editingGroups: false, groupDraft: null, groupError: '' });
    fill();
    body.getBoundingClientRect(); // the new bars start from nothing
    startCard(body);
  });
  [...picker.children].forEach((b, i) => keyed(b, `by:${WHERE[i]}`));
  fill();
  c.append(picker, body);
  return c;
}

function winLossCard(ctx) {
  const c = piece('Average win vs loss', 'win-loss');
  const instead = winLossHint(ctx.data, ctx.range.from, ctx.range.to, ctx.period);
  if (instead) {
    c.append(hint(instead));
    return c;
  }
  const m = winLossModel(ctx.data, ctx.range.from, ctx.range.to);
  c.append(rowList(m.rows.map((r) => ({ ...r, label: WIN_LOSS_LABELS[r.label] })), { countUnder: true }));
  if (m.sentence) c.append(boldFigures(m.sentence));
  return c;
}

function latestCard(ctx) {
  const c = piece('Latest trades', 'latest', 'last 6');
  const rows = latestTrades(ctx.data, 6);
  if (!rows.length) c.append(hint('No trades yet'));
  else {
    const ul = el('ul', { className: 'dash-latest-list' });
    for (const r of rows) {
      const trade = ctx.data.trades.find((t) => t.id === r.id);
      // A details sheet takes this over later; for now the row opens the trade.
      const a = keyed(el('a', { href: `#/trades/${encodeURIComponent(r.id)}`, className: 'dash-latest-row' }), `latest:${r.id}`);
      const name = el('span', { className: 'nm dash-label' }, r.name);
      name.append(el('small', {}, trade.strategy ? `${r.date} · ${trade.strategy}` : r.date));
      const end = el('span', { className: 'end' });
      end.append(pnlSpan(r.pl, r.plSign), gradePill(r.grade));
      a.append(sideTag(String(trade.type ?? '').toUpperCase()), name, end);
      const li = el('li');
      li.append(a);
      ul.append(li);
    }
    c.append(ul);
  }
  const all = line('dash-footer', keyed(el('a', { href: '#/sheet', className: 'btn sm' }, 'Open Sheet'), 'open-sheet'));
  c.append(all);
  return c;
}

export function phoneBody(ctx) {
  const node = el('div', { className: 'phone-body' });
  const open = CARDS.find((x) => x.id === 'open').render(ctx);
  node.append(...[
    open, heroCard(ctx), statStrip(ctx), barsCard(ctx), longShortCard(ctx), whereCard(ctx), winLossCard(ctx), latestCard(ctx),
  ].filter(Boolean));
  return node;
}
