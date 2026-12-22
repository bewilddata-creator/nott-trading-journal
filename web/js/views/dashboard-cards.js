// Dashboard cards: pure row builders (tested) and the CARDS list the view renders in order.
// Reordering or removing a card means editing CARDS only.
// Emotional rules: no win rate, streaks, year or all-time figures on these cards (Review only).
import { periodRange } from '../analytics/periods.js';
import { periodSummary, breakdown } from '../analytics/pnl.js';
import { groupIndex, validateBoundaries } from '../analytics/size-groups.js';
import { reviewStats, reviewScopes } from '../analytics/review.js';
import { toCents, formatNumber, parseNumber } from '../format.js';
import { formatDateLong } from '../dates.js';
import { compare } from '../sheet/model.js';
import { openPositions, openLabel, nameKey, typeLabel, GRADE_NAMES } from '../trades/model.js';
import { bindNumberInput } from '../ui/number-input.js';
import { keyed, focusNext, takePendingFocus } from '../ui/focus.js';
import { pnlSpan, signOf, signed, plural } from '../ui/pnl.js';
import { el, button } from '../ui/dom.js';

const EMPTY = { today: 'No trades today', week: 'No trades this week', month: 'No trades this month' };
const NEEDS_MORE = 'Needs a few more trades first';
const SHARED = 'Shared fees';
const MAX_BOUNDARIES = 5;
const GRADE_ORDER = ['Good', 'Medium', 'Bad', 'No grade'];

const str = (v) => (v == null ? '' : String(v));
const blank = (v) => v === '' || v == null;

// ---- focus after removing a boundary ----

// newLength: inputs left after removing input i.
export function focusAfterRemove(i, newLength) {
  return `boundary:${Math.min(i, newLength - 1)}`;
}

// ---- pure builders ----

export function emptyText(period) {
  return EMPTY[period] || EMPTY.today;
}

function hasActivity(summary) {
  return summary.trades.length > 0 || summary.fees.length > 0;
}

export function pnlCardModel(data, period, today) {
  const range = periodRange(period, today);
  const s = periodSummary(data, range.from, range.to);
  return {
    empty: hasActivity(s) ? '' : emptyText(period),
    pl: signed(s.plCents),
    plSign: signOf(s.plCents),
    range: range.label,
    carry: `of which carry fees ${signed(s.carryCents)}`,
  };
}

const typeOf = (t) => str(t.type).toUpperCase();

export function countsModel(data, from, to) {
  const s = periodSummary(data, from, to);
  const long = s.trades.filter((t) => typeOf(t) === 'LONG').length;
  const short = s.trades.filter((t) => typeOf(t) === 'SHORT').length;
  return {
    empty: !hasActivity(s),
    trades: plural(s.trades.length, 'trade', 'trades'),
    days: plural(s.tradingDays, 'trading day', 'trading days'),
    longShort: `${long} long · ${short} short`,
    long,
    short,
  };
}

// The Long / short donut: one ring, long from 12 o'clock clockwise, then short.
// Lengths are along a circle of radius DONUT_R; a small gap separates two segments.
export const DONUT_R = 54;
export function donutModel(long, short) {
  const total = long + short;
  if (!(total > 0)) return null;
  const c = 2 * Math.PI * DONUT_R;
  const gap = long > 0 && short > 0 ? 2 : 0;
  const longLen = (c * long) / total;
  const pct = (n) => `${Math.round((n / total) * 100)}%`;
  return {
    total,
    circumference: c,
    long: { count: long, pct: pct(long), dash: Math.max(longLen - gap, 0), offset: 0 },
    short: { count: short, pct: pct(short), dash: Math.max(c - longLen - gap, 0), offset: -longLen },
  };
}

export function addsOf(t) {
  const n = Number(t.size_count) - 1;
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function addsLabel(n) {
  return n === 0 ? 'No adds' : plural(n, 'add', 'adds');
}

export function byCountThenLabel(a, b) {
  if (a.count !== b.count) return b.count - a.count;
  const x = str(a.key);
  const y = str(b.key);
  return x < y ? -1 : x > y ? 1 : 0;
}

// Rows of { label, pl, plSign, count }, ordered by `order` (raw rows), then Shared fees
// (count null) last when non-zero.
export function breakdownRows(b, labelOf, order) {
  const raw = order ? [...b.rows].sort(order) : b.rows;
  const rows = raw.map((r) => ({ label: labelOf(r.key), pl: signed(r.plCents), plSign: signOf(r.plCents), count: r.count }));
  if (b.sharedCents !== 0) rows.push({ label: SHARED, pl: signed(b.sharedCents), plSign: signOf(b.sharedCents), count: null });
  return rows;
}

export function latestTrades(data, n = 6) {
  return ((data && data.trades) || [])
    .filter((t) => t.status === 'closed' && !blank(t.date_sold))
    .sort(compare('date_sold'))
    .slice(0, n)
    .map((t) => {
      const c = blank(t.profit_loss) ? null : toCents(t.profit_loss);
      return {
        id: t.id,
        grade: str(t.grade),
        name: `${nameKey(t)} ${typeLabel(t.type)}`.trim(),
        date: formatDateLong(t.date_sold),
        dateSold: t.date_sold,
        pl: c === null ? '' : signed(c),
        plSign: c === null ? '' : signOf(c),
      };
    });
}

function winRateText(s) {
  if (s.winRate === null) return 'Win rate —';
  const pct = Math.round(s.winRate * 100);
  return `Win rate ${pct}% (${plural(s.wins, 'win', 'wins')}, ${plural(s.losses, 'loss', 'losses')})`;
}

const byGrade = (a, b) => GRADE_ORDER.indexOf(a.key) - GRADE_ORDER.indexOf(b.key);
const same = (k) => k;

// Review sections: this year, then all time.
export function reviewModel(data, today) {
  return reviewScopes(today).map((scope) => {
    const s = reviewStats(data, scope);
    return {
      title: scope.title,
      pl: signed(s.plCents),
      plSign: signOf(s.plCents),
      carry: signed(s.carry.totalCents),
      carrySign: signOf(s.carry.totalCents),
      carryLines: [
        ['Funding', s.carry.fundingCents],
        ['Trading', s.carry.tradingCents],
        ['Not sure', s.carry.notSureCents],
      ].map(([label, c]) => ({ label, value: signed(c), sign: signOf(c) })),
      winRate: winRateText(s),
      avgWin: s.avgWinCents === null ? '—' : signed(s.avgWinCents),
      avgWinSign: s.avgWinCents === null ? '' : signOf(s.avgWinCents),
      avgLoss: s.avgLossCents === null ? '—' : signed(s.avgLossCents),
      avgLossSign: s.avgLossCents === null ? '' : signOf(s.avgLossCents),
      breakdowns: [
        { title: 'By strategy', rows: breakdownRows(s.byStrategy, same, byCountThenLabel) },
        { title: 'By rule break', rows: breakdownRows(s.byRuleBreak, same, byCountThenLabel) },
        { title: 'By grade', rows: breakdownRows(s.byGrade, same, byGrade) },
        { title: 'By market', rows: breakdownRows(s.byMarket, same, byCountThenLabel) },
      ],
    };
  });
}

// ---- DOM helpers (used by the cards and the Review panel) ----

export function rowList(rows) {
  const ul = el('ul', { className: 'dash-rows' });
  for (const r of rows) {
    const li = el('li');
    li.append(
      el('span', { className: 'dash-label' }, r.label),
      pnlSpan(r.pl, r.plSign),
      el('span', { className: 'dash-count' }, r.count == null ? '' : String(r.count)),
    );
    ul.append(li);
  }
  return ul;
}

function card(id, title) {
  const c = el('section', { className: `tile dash-card dash-${id}` });
  c.append(el('h2', {}, title));
  return c;
}

function wrap(tag, className, child) {
  const node = el(tag, { className });
  node.append(child);
  return node;
}

const hint = (text) => el('p', { className: 'hint' }, text);

const SVG = 'http://www.w3.org/2000/svg';
function svgEl(tag, attrs) {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

// Ring with the trade count in the middle; colours come from CSS (.donut-long / .donut-short).
function donut(d, tradesText) {
  const size = 2 * DONUT_R + 24;
  const mid = size / 2;
  const box = el('div', { className: 'donut', role: 'img', 'aria-label': `${d.long.count} long, ${d.short.count} short, ${tradesText}` });
  const svg = svgEl('svg', { width: size, height: size, viewBox: `0 0 ${size} ${size}`, 'aria-hidden': 'true' });
  const ring = (cls, seg) => svgEl('circle', {
    class: cls, cx: mid, cy: mid, r: DONUT_R, fill: 'none', 'stroke-width': 16,
    'stroke-dasharray': `${seg.dash.toFixed(2)} ${d.circumference.toFixed(2)}`,
    'stroke-dashoffset': seg.offset.toFixed(2), transform: `rotate(-90 ${mid} ${mid})`,
  });
  svg.append(svgEl('circle', { class: 'donut-track', cx: mid, cy: mid, r: DONUT_R, fill: 'none', 'stroke-width': 16 }));
  if (d.long.dash > 0) svg.append(ring('donut-long', d.long));
  if (d.short.dash > 0) svg.append(ring('donut-short', d.short));
  const centre = el('div', { className: 'donut-centre' });
  centre.append(el('span', { className: 'donut-total' }, String(d.total)), el('span', { className: 'donut-unit' }, d.total === 1 ? 'trade' : 'trades'));
  box.append(svg, centre);
  return box;
}

// The key under the donut: which colour is long and which is short.
function donutKey(d) {
  const ul = el('ul', { className: 'donut-key' });
  for (const [label, seg, cls] of [['Long', d.long, 'donut-long'], ['Short', d.short, 'donut-short']]) {
    const li = el('li');
    li.append(
      el('span', { className: `donut-swatch ${cls}`, 'aria-hidden': 'true' }),
      el('span', {}, label),
      el('span', { className: 'dash-line' }, String(seg.count)),
      el('span', { className: 'dash-count' }, seg.pct),
    );
    ul.append(li);
  }
  return ul;
}

function isEmpty(ctx) {
  return !hasActivity(periodSummary(ctx.data, ctx.range.from, ctx.range.to));
}

function breakdownCard(id, title, keyOf, labelOf, order) {
  return {
    id,
    render(ctx) {
      const c = card(id, title);
      if (isEmpty(ctx)) c.append(hint(emptyText(ctx.period)));
      else c.append(rowList(breakdownRows(breakdown(ctx.data, ctx.range.from, ctx.range.to, keyOf), labelOf, order)));
      return c;
    },
  };
}

// ---- position-size card with Edit groups ----

const closeEdit = { editingGroups: false, groupDraft: null, groupError: '' };

// Size-group index for a trade (on a boundary goes to the upper group); -1 = No size.
export const NO_SIZE = -1;
export function sizeKeyOf(boundaries) {
  return (t) => {
    const size = Number(t.total_size);
    return blank(t.total_size) || !Number.isFinite(size) ? NO_SIZE : groupIndex(size, boundaries);
  };
}

// The size card's rows: groups in size order, No size last, then Shared fees.
export function sizeRows(b, labels) {
  const order = (x, y) => (x.key === NO_SIZE ? 1 : y.key === NO_SIZE ? -1 : x.key - y.key);
  return breakdownRows(b, (k) => (k === NO_SIZE ? 'No size' : labels[k]), order);
}

function editGroups(ctx) {
  const { state, setState } = ctx;
  const draft = state.groupDraft || [''];
  const box = el('div', { className: 'dash-edit-groups' });
  const list = el('div', { className: 'dash-boundaries' });
  draft.forEach((value, i) => {
    const row = el('div', { className: 'dash-boundary' });
    const input = el('input', { type: 'text', value, 'aria-label': `Boundary ${i + 1}` });
    keyed(input, `boundary:${i}`);
    bindNumberInput(input, { decimals: 0 });
    // Kept in state (not the DOM) so a background re-render does not lose what is typed.
    input.addEventListener('input', () => { draft[i] = input.value; });
    row.append(input);
    if (draft.length > 1) {
      row.append(keyed(button('Remove', 'small', () => {
        const next = draft.filter((_, j) => j !== i);
        focusNext(focusAfterRemove(i, next.length));
        setState({ groupDraft: next, groupError: '' });
      }), `group-remove:${i}`));
    }
    list.append(row);
  });
  box.append(list);
  if (draft.length < MAX_BOUNDARIES) {
    box.append(keyed(button('Add boundary', 'small', () => {
      focusNext(`boundary:${draft.length}`);
      setState({ groupDraft: [...draft, ''], groupError: '' });
    }), 'group-add'));
  }
  box.append(el('p', { className: 'field-error', role: 'alert' }, state.groupError || ''));
  const actions = el('div', { className: 'dash-actions' });
  actions.append(
    keyed(button('Save groups', 'primary', () => {
      const values = draft.map((v) => {
        const n = parseNumber(v);
        return typeof n === 'number' && Number.isInteger(n) ? n : NaN;
      });
      const error = validateBoundaries(values);
      if (error) {
        setState({ groupError: error });
        return;
      }
      if (!ctx.enqueue('config.set', { key: 'size_groups_manual', value: values.join(',') })) return;
      if (!ctx.enqueue('config.set', { key: 'size_groups_mode', value: 'manual' })) return;
      focusNext('group-edit');
      setState(closeEdit);
    }), 'group-save'),
    keyed(button('Cancel', '', () => {
      focusNext('group-edit');
      setState(closeEdit);
    }), 'group-cancel'),
  );
  box.append(actions);
  return box;
}

const sizeCard = {
  id: 'by-size',
  render(ctx) {
    const c = card('by-size', 'By position size');
    const g = ctx.groups;
    if (ctx.state.editingGroups) {
      c.append(editGroups(ctx));
      return c;
    }
    if (g.status !== 'ok') c.append(hint(NEEDS_MORE));
    else if (isEmpty(ctx)) c.append(hint(emptyText(ctx.period)));
    else {
      const b = breakdown(ctx.data, ctx.range.from, ctx.range.to, sizeKeyOf(g.boundaries));
      c.append(rowList(sizeRows(b, g.labels)));
    }
    const controls = el('div', { className: 'dash-actions' });
    controls.append(keyed(button('Edit groups', 'link', () => {
      focusNext('boundary:0');
      ctx.setState({
        editingGroups: true,
        groupDraft: g.boundaries.length ? g.boundaries.map((x) => formatNumber(x, 0)) : [''],
        groupError: '',
      });
    }), 'group-edit'));
    if (g.mode === 'manual') {
      controls.append(keyed(button('Back to automatic', 'link', () => {
        // Set before the write: saving re-renders at once, and this button then goes away.
        focusNext('group-edit');
        if (!ctx.enqueue('config.set', { key: 'size_groups_mode', value: 'auto' })) takePendingFocus();
      }), 'back-auto'));
    }
    c.append(controls);
    return c;
  },
};

// ---- the cards, in display order ----

export const CARDS = [
  {
    id: 'pnl',
    render(ctx) {
      const m = pnlCardModel(ctx.data, ctx.period, ctx.today);
      const c = card('pnl', 'Profit / loss');
      if (m.empty) {
        c.append(hint(m.empty), el('p', { className: 'dash-range' }, m.range));
        return c;
      }
      c.append(
        wrap('p', 'dash-big', pnlSpan(m.pl, m.plSign)),
        el('p', { className: 'dash-range' }, m.range),
        el('p', { className: 'dash-carry' }, m.carry),
      );
      return c;
    },
  },
  {
    id: 'trades',
    render(ctx) {
      const m = countsModel(ctx.data, ctx.range.from, ctx.range.to);
      const c = card('trades', 'Trades');
      if (m.empty) c.append(hint(emptyText(ctx.period)));
      else c.append(el('p', { className: 'dash-line' }, m.trades), el('p', { className: 'dash-line' }, m.days));
      return c;
    },
  },
  {
    id: 'long-short',
    render(ctx) {
      const m = countsModel(ctx.data, ctx.range.from, ctx.range.to);
      const c = card('long-short', 'Long / short');
      const d = donutModel(m.long, m.short);
      if (m.empty) c.append(hint(emptyText(ctx.period)));
      else if (!d) c.append(el('p', { className: 'dash-line' }, m.longShort));
      else c.append(donut(d, m.trades), donutKey(d));
      return c;
    },
  },
  {
    id: 'open',
    render(ctx) {
      const positions = openPositions(ctx.data, ctx.today);
      if (!positions.length) return null;
      const c = card('open', 'Open positions');
      const ul = el('ul', { className: 'panel-list' });
      for (const { trade, daysHeld } of positions) {
        const li = el('li');
        li.append(
          el('span', { className: 'panel-text' }, openLabel(trade, daysHeld, ctx.today)),
          keyed(button('Open', 'small', () => ctx.navigate(`#/trades/${encodeURIComponent(trade.id)}`)), `open:${trade.id}`),
        );
        ul.append(li);
      }
      c.append(ul);
      return c;
    },
  },
  breakdownCard('by-name', 'By name', nameKey, same, byCountThenLabel),
  breakdownCard('by-type', 'Long against short', (t) => typeLabel(t.type), same, (a, b) => {
    const rank = (k) => (k === 'Long' ? 0 : k === 'Short' ? 1 : 2);
    return rank(a.key) - rank(b.key) || byCountThenLabel(a, b);
  }),
  sizeCard,
  breakdownCard('by-adds', 'By number of adds', addsOf, addsLabel, (a, b) => a.key - b.key),
  {
    id: 'latest',
    render(ctx) {
      const c = card('latest', 'Latest trades');
      const rows = latestTrades(ctx.data, 6);
      if (!rows.length) {
        c.append(hint('No trades yet'));
      } else {
        const ul = el('ul', { className: 'dash-latest' });
        for (const r of rows) {
          const a = keyed(el('a', { href: `#/calendar/${r.dateSold}`, className: 'dash-latest-row' }), `latest:${r.id}`);
          const dot = el('span', { className: `grade${r.grade ? ` grade-${r.grade}` : ''}` });
          dot.append(el('span', { className: 'swatch', role: 'img', 'aria-label': GRADE_NAMES[r.grade] || 'No grade' }));
          a.append(
            dot,
            el('span', { className: 'dash-label' }, r.name),
            el('span', { className: 'dash-date' }, r.date),
            pnlSpan(r.pl, r.plSign),
          );
          const li = el('li');
          li.append(a);
          ul.append(li);
        }
        c.append(ul);
      }
      c.append(wrap('p', 'dash-footer', keyed(el('a', { href: '#/sheet' }, 'Open Sheet'), 'open-sheet')));
      return c;
    },
  },
];
