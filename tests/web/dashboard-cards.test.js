import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  pnlCardModel, countsModel, donutModel, DONUT_R, barPercents, dailyBars, DAILY_H, breakdownRows, latestTrades, emptyText, addsOf, addsLabel,
  byCountThenLabel, reviewModel, CARDS, focusAfterRemove, sizeKeyOf, sizeRows, NO_SIZE,
  winLossModel, streakModel, showByType, fixedRows, winLossHint, monthlyBars, stripModel,
} from '../../web/js/views/dashboard-cards.js';
import { periodRange } from '../../web/js/analytics/periods.js';
import { nameKey, typeLabel } from '../../web/js/trades/model.js';
import { focusNext, takePendingFocus, clearPendingFocus } from '../../web/js/ui/focus.js';
import { breakdown, breakdownTotal, periodSummary } from '../../web/js/analytics/pnl.js';
import { WEEKDAYS, weekdayKey } from '../../web/js/analytics/insights.js';
import { groupLabels } from '../../web/js/analytics/size-groups.js';

function trade(id, o = {}) {
  return {
    id, status: 'closed', date_opened: '2026-12-01', date_sold: '2026-12-10', profit_loss: 0, type: 'LONG',
    instrument: 'SOL', market: 'Crypto', grade: '', size_count: 1, total_size: 1000, created_at: '2026-12-10T01:00:00Z', ...o,
  };
}
function fee(id, o = {}) {
  return { id, date: '2026-12-10', trade_id: '', fee_type: 'funding', amount: 0, ...o };
}
const TODAY = '2026-12-10'; // a Thursday

test('P/L card: signed total, range label and carry line', () => {
  const data = {
    trades: [trade('a', { profit_loss: 15.6 }), trade('b', { profit_loss: 0.1, date_sold: '2026-12-09' })],
    fees: [fee('f1', { trade_id: 'a', amount: -3.2 }), fee('f2', { amount: 0.2, date: '2026-12-08' })],
  };
  assert.deepEqual(pnlCardModel(data, periodRange('today', TODAY), 'today', TODAY), {
    empty: '', pl: '+12.40', plSign: 'pos', plCents: 1240, range: '10 Dec 2026', carry: 'of which carry fees −3.20',
    ytd: { text: '+12.70', sign: 'pos' },
  });
  const week = pnlCardModel(data, periodRange('week', TODAY), 'week', TODAY);
  assert.equal(week.pl, '+12.70');
  assert.equal(week.range, '6 Dec 2026 – 12 Dec 2026');
  assert.equal(week.carry, 'of which carry fees −3.00');
});

test('P/L card: negative total and zero carry', () => {
  const data = { trades: [trade('a', { profit_loss: -5 })], fees: [] };
  const m = pnlCardModel(data, periodRange('today', TODAY), 'today', TODAY);
  assert.equal(m.pl, '−5.00');
  assert.equal(m.plSign, 'neg');
  assert.equal(m.carry, 'of which carry fees 0.00');
});

test('empty-state copy per period', () => {
  assert.equal(emptyText('today'), 'No trades today');
  assert.equal(emptyText('week'), 'No trades this week');
  assert.equal(emptyText('month'), 'No trades this month');
  const m = pnlCardModel({ trades: [trade('a', { date_sold: '2026-11-01' })], fees: [] }, periodRange('month', TODAY), 'month', TODAY);
  assert.equal(m.empty, 'No trades this month');
  assert.equal(m.range, '1 Dec 2026 – 31 Dec 2026');
});

test('a fee-only period is not empty', () => {
  const m = pnlCardModel({ trades: [], fees: [fee('f', { amount: -1 })] }, periodRange('today', TODAY), 'today', TODAY);
  assert.equal(m.empty, '');
  assert.equal(m.pl, '−1.00');
});

test('counts: singular and plural', () => {
  const one = countsModel({ trades: [trade('a', { type: 'SHORT' })], fees: [] }, TODAY, TODAY);
  assert.deepEqual(one, { empty: false, trades: '1 trade', days: '1 trading day', longShort: '0 long · 1 short', long: 0, short: 1 });
  const many = countsModel({
    trades: [trade('a'), trade('b', { date_sold: '2026-12-09' }), trade('c', { type: 'SHORT', date_sold: '2026-12-09' }), trade('o', { status: 'open', date_sold: '' })],
    fees: [],
  }, '2026-12-06', '2026-12-12');
  assert.deepEqual(many, { empty: false, trades: '3 trades', days: '2 trading days', longShort: '2 long · 1 short', long: 2, short: 1 });
  const none = countsModel({ trades: [], fees: [] }, TODAY, TODAY);
  assert.deepEqual(none, { empty: true, trades: '0 trades', days: '0 trading days', longShort: '0 long · 0 short', long: 0, short: 0 });
});

test('adds labels and adds of a trade', () => {
  assert.equal(addsLabel(0), 'No adds');
  assert.equal(addsLabel(1), '1 add');
  assert.equal(addsLabel(2), '2 adds');
  assert.equal(addsOf({ size_count: 3 }), 2);
  assert.equal(addsOf({ size_count: 1 }), 0);
  assert.equal(addsOf({ size_count: 0 }), 0);
  assert.equal(addsOf({ size_count: '' }), 0);
  assert.equal(addsOf({}), 0);
});

test('name key falls back to market; type labels', () => {
  assert.equal(nameKey({ instrument: 'SOL', market: 'Crypto' }), 'SOL');
  assert.equal(nameKey({ instrument: '', market: 'Crypto' }), 'Crypto');
  assert.equal(typeLabel('LONG'), 'Long');
  assert.equal(typeLabel('SHORT'), 'Short');
});

test('breakdownRows: Shared fees last and only when non-zero; adds labels in natural order', () => {
  const data = {
    trades: [
      trade('a', { size_count: 3, profit_loss: 1 }),
      trade('b', { size_count: 1, profit_loss: -2 }),
      trade('c', { size_count: 2, profit_loss: 0.1 }),
    ],
    fees: [fee('s', { amount: 0.2 })],
  };
  const b = breakdown(data, TODAY, TODAY, addsOf);
  const rows = breakdownRows(b, addsLabel, (x, y) => x.key - y.key);
  assert.deepEqual(rows, [
    { label: 'No adds', pl: '−2.00', plSign: 'neg', count: 1, cents: -200 },
    { label: '1 add', pl: '+0.10', plSign: 'pos', count: 1, cents: 10 },
    { label: '2 adds', pl: '+1.00', plSign: 'pos', count: 1, cents: 100 },
    { label: 'Shared fees', pl: '+0.20', plSign: 'pos', count: null, cents: 20 },
  ]);
  assert.equal(breakdownTotal(b), -70);

  const noShared = breakdownRows(breakdown({ trades: data.trades, fees: [] }, TODAY, TODAY, addsOf), addsLabel, (x, y) => x.key - y.key);
  assert.ok(!noShared.some((r) => r.label === 'Shared fees'));
  // Shared fees that cancel out to zero are not shown.
  const zero = breakdownRows(breakdown({ trades: [], fees: [fee('x', { amount: 1 }), fee('y', { amount: -1 })] }, TODAY, TODAY, addsOf), addsLabel);
  assert.deepEqual(zero, []);
});

test('breakdownRows: by name is count descending then name; fee-only group has count 0', () => {
  const data = {
    trades: [trade('a', { instrument: 'BTC' }), trade('b', { instrument: 'SOL' }), trade('c', { instrument: 'SOL' }), trade('d', { instrument: 'ADA' }),
      trade('old', { instrument: 'ETH', date_sold: '2026-11-01' })],
    fees: [fee('f', { trade_id: 'old', amount: -1 })],
  };
  const rows = breakdownRows(breakdown(data, TODAY, TODAY, nameKey), (k) => k, byCountThenLabel);
  assert.deepEqual(rows.map((r) => [r.label, r.count, r.pl]), [['SOL', 2, '0.00'], ['ADA', 1, '0.00'], ['BTC', 1, '0.00'], ['ETH', 0, '−1.00']]);
  assert.equal(rows[0].plSign, '');
});

test('latestTrades: newest date_sold first, then created_at, queued first, max n, closed only', () => {
  const data = {
    trades: [
      trade('old', { date_sold: '2026-12-01', created_at: '2026-12-01T01:00:00Z' }),
      trade('t1', { date_sold: '2026-12-05', created_at: '2026-12-05T01:00:00Z' }),
      trade('t2', { date_sold: '2026-12-05', created_at: '2026-12-05T03:00:00Z' }),
      trade('q', { date_sold: '2026-12-05', created_at: undefined }),
      trade('t3', { date_sold: '2026-12-07', created_at: '2026-12-07T01:00:00Z', grade: 'green', instrument: 'BTC', type: 'SHORT', profit_loss: -3.2 }),
      trade('open', { status: 'open', date_sold: '' }),
    ],
    fees: [],
  };
  const rows = latestTrades(data, 3);
  assert.deepEqual(rows.map((r) => r.id), ['t3', 'q', 't2']);
  assert.deepEqual(rows[0], {
    id: 't3', grade: 'green', name: 'BTC Short', date: '7 Dec 2026', dateSold: '2026-12-07', pl: '−3.20', plSign: 'neg',
  });
  assert.equal(latestTrades(data, 6).length, 5);
  assert.deepEqual(latestTrades({ trades: [], fees: [] }, 6), []);
});

test('reviewModel: win rate copy, singular, dashes and carry lines', () => {
  const data = {
    trades: [
      trade('w', { profit_loss: 5, date_sold: '2026-03-01' }),
      trade('l', { profit_loss: -2, date_sold: '2025-03-01', grade: 'red' }),
    ],
    fees: [fee('f1', { fee_type: 'trading', amount: -1, date: '2026-04-01' }), fee('f2', { fee_type: 'both', amount: -0.5, date: '2026-04-02' })],
  };
  const [year, all] = reviewModel(data, TODAY);
  assert.equal(year.title, 'This year (2026)');
  assert.equal(year.pl, '+3.50');
  assert.equal(year.carry, '−1.50');
  assert.deepEqual(year.carryLines.map((l) => [l.label, l.value]), [['Funding', '0.00'], ['Trading', '−1.00'], ['Not sure', '−0.50']]);
  assert.equal(year.winRate, 'Win rate 100% (1 win, 0 losses)');
  assert.equal(year.avgWin, '+5.00');
  assert.equal(year.avgLoss, '—');
  assert.equal(all.title, 'All time');
  assert.equal(all.winRate, 'Win rate 50% (1 win, 1 loss)');
  assert.equal(all.avgLoss, '−2.00');
  assert.deepEqual(all.breakdowns.map((b) => b.title), ['By strategy', 'By rule break', 'By grade', 'By market']);
  const grade = all.breakdowns[2].rows;
  assert.deepEqual(grade.map((r) => r.label), ['Bad', 'No grade', 'Shared fees']);

  const none = reviewModel({ trades: [], fees: [] }, TODAY)[0];
  assert.equal(none.winRate, 'Win rate —');
  assert.equal(none.winPct, '');
  assert.deepEqual([all.wins, all.losses, all.winPct], [1, 1, '50%']);
  assert.equal(none.avgWin, '—');
});

test('reviewModel rounds the win-rate percent', () => {
  const trades = [];
  for (let i = 0; i < 7; i++) trades.push(trade(`w${i}`, { profit_loss: 1 }));
  for (let i = 0; i < 5; i++) trades.push(trade(`l${i}`, { profit_loss: -1 }));
  assert.equal(reviewModel({ trades, fees: [] }, TODAY)[0].winRate, 'Win rate 58% (7 wins, 5 losses)');
});

test('CARDS lists the cards in order', () => {
  assert.deepEqual(CARDS.map((c) => c.id), ['open', 'pnl', 'latest', 'trades', 'long-short', 'by-type', 'by-weekday', 'by-held', 'win-loss', 'by-name', 'by-size', 'by-adds']);
  for (const c of CARDS) assert.equal(typeof c.render, 'function');
});

test('pending focus is one-shot', () => {
  assert.equal(takePendingFocus(), null);
  focusNext('review-open');
  assert.equal(takePendingFocus(), 'review-open');
  assert.equal(takePendingFocus(), null);
});

test('a pending focus key can be cleared (main.js does so on every page switch)', () => {
  focusNext('day:2026-12-05');
  clearPendingFocus();
  assert.equal(takePendingFocus(), null);
});

test('size key: a size on a boundary goes to the upper group; missing or unreadable size is No size', () => {
  const key = sizeKeyOf([1000, 5000]);
  assert.equal(key({ total_size: 999 }), 0);
  assert.equal(key({ total_size: 1000 }), 1);
  assert.equal(key({ total_size: 4999 }), 1);
  assert.equal(key({ total_size: 5000 }), 2);
  assert.equal(key({ total_size: '5000' }), 2);
  assert.equal(key({ total_size: '' }), NO_SIZE);
  assert.equal(key({ total_size: null }), NO_SIZE);
  assert.equal(key({}), NO_SIZE);
  assert.equal(key({ total_size: 'abc' }), NO_SIZE);
});

test('size card rows: groups in size order, No size last, Shared fees after; they total the period P/L', () => {
  const boundaries = [1000, 5000];
  const data = {
    trades: [
      trade('none', { total_size: '', profit_loss: 4 }),
      trade('big', { total_size: 5000, profit_loss: -2.5 }),
      trade('small', { total_size: 500, profit_loss: 1.25 }),
      trade('mid', { total_size: 1000, profit_loss: 3 }),
      trade('mid2', { total_size: 2000, profit_loss: -1 }),
    ],
    fees: [fee('f1', { trade_id: 'big', amount: -0.5 }), fee('f2', { amount: -0.75 })],
  };
  const b = breakdown(data, TODAY, TODAY, sizeKeyOf(boundaries));
  const rows = sizeRows(b, groupLabels(boundaries));
  assert.deepEqual(rows.map((r) => [r.label, r.pl, r.count]), [
    ['Up to 1,000', '+1.25', 1],
    ['1,000 to 5,000', '+2.00', 2],
    ['Over 5,000', '−3.00', 1],
    ['No size', '+4.00', 1],
    ['Shared fees', '−0.75', null],
  ]);
  // +1.25 +2.00 −3.00 +4.00 −0.75 = +3.50, the period P/L.
  assert.equal(periodSummary(data, TODAY, TODAY).plCents, 350);
  assert.equal(breakdownTotal(b), 350);
});

test('after Remove, focus goes to the input now at that place, or the one before it', () => {
  assert.equal(focusAfterRemove(0, 2), 'boundary:0');
  assert.equal(focusAfterRemove(1, 3), 'boundary:1');
  assert.equal(focusAfterRemove(2, 2), 'boundary:1');
});

test('donutModel: long then short around the ring, with percentages', () => {
  assert.equal(donutModel(0, 0), null);
  const c = 2 * Math.PI * DONUT_R;
  const d = donutModel(9, 5);
  assert.equal(d.total, 14);
  assert.equal(d.long.pct, '64%');
  assert.equal(d.short.pct, '36%');
  assert.ok(Math.abs(d.long.dash + d.short.dash + 4 - c) < 1e-9);
  assert.ok(Math.abs(d.short.offset + (c * 9) / 14) < 1e-9);
  const onlyLong = donutModel(3, 0);
  assert.equal(onlyLong.long.dash, c);
  assert.equal(onlyLong.short.dash, 0);
  assert.equal(onlyLong.long.pct, '100%');
});

test('barPercents: lengths relative to the largest |P/L|, all zero when nothing moved', () => {
  assert.deepEqual(barPercents([{ cents: 42430 }, { cents: -10520 }, { cents: 1280 }, { cents: -410 }]), [100, 25, 3, 1]);
  assert.deepEqual(barPercents([{ cents: 0 }, { cents: 0 }]), [0, 0]);
  assert.deepEqual(barPercents([]), []);
});

test('dailyBars: a week is 7 lettered days on one scale; future days have no bar', () => {
  const data = {
    trades: [
      trade('m', { date_sold: '2026-12-14', profit_loss: 140.2 }),
      trade('t', { date_sold: '2026-12-15', profit_loss: -62.5 }),
      trade('w', { date_sold: '2026-12-16', profit_loss: 198.6 }),
    ],
    fees: [fee('f', { date: '2026-12-16', amount: -0.6 })],
  };
  const m = dailyBars(data, '2026-12-13', '2026-12-19', '2026-12-17');
  assert.deepEqual(m.days.map((d) => d.label), ['S', 'M', 'T', 'W', 'T', 'F', 'S']);
  assert.deepEqual(m.days.map((d) => d.cents), [0, 14020, -6250, 19800, 0, 0, 0]);
  assert.deepEqual(m.days.map((d) => d.future), [false, false, false, false, false, true, true]);
  assert.equal(m.upPx + m.downPx, DAILY_H);
  assert.equal(m.days[3].px, m.upPx); // the biggest profit day fills the top area
  assert.ok(m.days[2].px <= m.downPx);
  assert.deepEqual([m.days[3].pl, m.days[3].sign, m.days[0].pl], ['+198.00', 'pos', '']);

  const month = dailyBars({ trades: [], fees: [] }, '2026-12-01', '2026-12-31', '2026-12-31');
  assert.equal(month.days.length, 31);
  assert.deepEqual(month.days.filter((d) => d.label).map((d) => d.label), ['1', '8', '15', '22', '29']);
  assert.deepEqual([month.upPx, month.downPx], [0, 0]);
});

test('winLossModel: average and biggest rows, and the sentence', () => {
  const data = {
    trades: [
      trade('a', { profit_loss: 10 }), trade('b', { profit_loss: 20 }), trade('c', { profit_loss: -90 }),
      trade('z', { profit_loss: 0 }), trade('blank', { profit_loss: '' }),
    ],
    fees: [],
  };
  const m = winLossModel(data, TODAY, TODAY);
  assert.equal(m.empty, false);
  assert.deepEqual(m.rows, [
    { label: 'Avg win', pl: '+15.00', plSign: 'pos', cents: 1500 },
    { label: 'Avg loss', pl: '−90.00', plSign: 'neg', cents: -9000 },
  ]);
  assert.deepEqual(m.bigRows.map((r) => [r.label, r.pl]), [['Biggest win', '+20.00'], ['Biggest loss', '−90.00']]);
  assert.equal(m.sentence, 'You won 67% of trades (2 of 3), but a typical loss was 6.0× a typical win.');
});

test('winLossModel: only wins or only losses shows those bars and no sentence; an empty period is empty', () => {
  const wins = winLossModel({ trades: [trade('a', { profit_loss: 10 })], fees: [] }, TODAY, TODAY);
  assert.deepEqual(wins.rows.map((r) => r.label), ['Avg win']);
  assert.deepEqual(wins.bigRows.map((r) => r.label), ['Biggest win']);
  assert.equal(wins.sentence, '');
  const losses = winLossModel({ trades: [trade('a', { profit_loss: -10 })], fees: [] }, TODAY, TODAY);
  assert.deepEqual(losses.rows.map((r) => r.label), ['Avg loss']);
  assert.deepEqual(losses.bigRows.map((r) => r.label), ['Biggest loss']);
  assert.equal(losses.sentence, '');
  const none = winLossModel({ trades: [], fees: [] }, TODAY, TODAY);
  assert.deepEqual(none, { empty: true, rows: [], bigRows: [], sentence: '' });
});

test('winLossModel: a typical loss smaller than the typical win is worded the other way round', () => {
  const sentence = (...pls) => winLossModel({ trades: pls.map((pl, i) => trade(`t${i}`, { profit_loss: pl })), fees: [] }, TODAY, TODAY).sentence;
  assert.equal(sentence(30, -20), 'You won 50% of trades (1 of 2), and a typical win was 1.5× a typical loss.');
  assert.equal(sentence(20, -20), 'You won 50% of trades (1 of 2), but a typical loss was 1.0× a typical win.');
});

test('winLossHint: no trades says so; trades with no win or loss say that; otherwise no hint', () => {
  const hintFor = (...pls) => winLossHint({ trades: pls.map((pl, i) => trade(`t${i}`, { profit_loss: pl })), fees: [] }, TODAY, TODAY, 'month');
  assert.equal(hintFor(), 'No trades this month');
  assert.equal(hintFor(0, ''), 'No wins or losses yet');
  assert.equal(hintFor(0, -5), '');
});

test('streakModel: now, best and worst runs; empty without a decided trade', () => {
  const data = {
    trades: [1, 1, -1, 1, 1, 1].map((pl, i) => trade(`t${i}`, { profit_loss: pl, date_sold: `2026-12-0${i + 1}` })),
    fees: [],
  };
  assert.deepEqual(streakModel(data),
    { empty: false, now: '3 W', nowSign: 'pos', best: '3 W', worst: '1 L', bestRun: 3, worstRun: 1, winRate: 83 });
  assert.deepEqual(streakModel({ trades: [trade('a', { profit_loss: -1 })], fees: [] }),
    { empty: false, now: '1 L', nowSign: 'neg', best: '—', worst: '1 L', bestRun: 0, worstRun: 1, winRate: 0 });
  assert.deepEqual(streakModel({ trades: [], fees: [] }), { empty: true, now: '—', nowSign: '', best: '—', worst: '—', bestRun: 0, worstRun: 0, winRate: null });
});

test('fixedRows: every key in order, zeros for keys with no trades, Shared fees last', () => {
  const data = { trades: [trade('a', { profit_loss: 5 })], fees: [] };
  const rows = fixedRows(breakdown(data, TODAY, TODAY, weekdayKey), WEEKDAYS);
  assert.deepEqual(rows.map((r) => r.label), WEEKDAYS);
  assert.deepEqual(rows[3], { label: 'Thu', pl: '+5.00', plSign: 'pos', count: 1, cents: 500 });
  assert.deepEqual(rows[0], { label: 'Mon', pl: '0.00', plSign: '', count: 0, cents: 0 });
  assert.deepEqual(rows.map((r) => r.count), [0, 0, 0, 1, 0, 0, 0]);
  const shared = fixedRows(breakdown({ ...data, fees: [fee('s', { amount: -1 })] }, TODAY, TODAY, weekdayKey), WEEKDAYS);
  assert.equal(shared.length, 8);
  assert.deepEqual(shared[7], { label: 'Shared fees', pl: '−1.00', plSign: 'neg', count: null, cents: -100 });
});

test('emptyText and pnlCardModel: this year and custom', () => {
  assert.equal(emptyText('year'), 'No trades this year');
  assert.equal(emptyText('custom'), 'No trades in this period');
  const range = periodRange('custom', '2026-12-30', { from: '2026-10-01', to: '2026-10-31' });
  const data = { trades: [trade('a', { date_sold: '2026-10-05', profit_loss: 5 })], fees: [] };
  assert.equal(pnlCardModel(data, range, 'custom', TODAY).pl, '+5.00');
  assert.equal(pnlCardModel(data, range, 'custom', TODAY).range, '1 Oct 2026 – 31 Oct 2026');
  assert.equal(pnlCardModel({ trades: [], fees: [] }, range, 'custom', TODAY).empty, 'No trades in this period');
});

test('stripModel: daily bars up to 62 days, monthly bars beyond', () => {
  const data = { trades: [], fees: [] };
  const daily = stripModel(data, '2026-10-01', '2026-12-01', '2026-12-30');
  assert.equal(daily.unit, 'day');
  assert.equal(daily.days.length, 62);
  const monthly = stripModel(data, '2026-10-01', '2026-12-02', '2026-12-30');
  assert.equal(monthly.unit, 'month');
  assert.equal(monthly.days.length, 3);
});

test('monthlyBars: one bar per month, clipped to the range, future months without a bar', () => {
  const data = {
    trades: [
      trade('before', { date_sold: '2026-01-10', profit_loss: 999 }),
      trade('a', { date_sold: '2026-01-20', profit_loss: 100 }),
      trade('b', { date_sold: '2026-03-02', profit_loss: -50 }),
      trade('later', { date_sold: '2026-05-01', profit_loss: 70 }),
    ],
    fees: [fee('f', { date: '2026-01-25', amount: -1 })],
  };
  const m = monthlyBars(data, '2026-01-15', '2026-12-31', '2026-04-10');
  assert.equal(m.days.length, 12);
  assert.deepEqual(m.days.slice(0, 5).map((d) => d.cents), [9900, 0, -5000, 0, 0]);
  assert.deepEqual(m.days.map((d) => d.future), [false, false, false, false, true, true, true, true, true, true, true, true]);
  assert.deepEqual(m.days.map((d) => d.label), ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
  assert.equal(m.days[0].name, 'Jan 2026');
  assert.equal(m.days[0].pl, '+99.00');
  assert.equal(m.days[4].pl, '');
  assert.equal(m.upPx + m.downPx, DAILY_H);
  assert.equal(m.days[0].px, m.upPx);
  assert.equal(m.days[2].px, m.downPx);
});

test('monthlyBars: across years, labels carry the year and are thinned to fit', () => {
  const labels = (from, to) => monthlyBars({ trades: [], fees: [] }, from, to, to).days.map((d) => d.label);
  assert.deepEqual(labels('2025-11-01', '2026-02-28'), ['Nov 25', 'Dec 25', 'Jan 26', 'Feb 26']);
  assert.deepEqual(labels('2025-11-01', '2026-10-31').filter(Boolean), ['Jan 26', 'Apr 26', 'Jul 26', 'Oct 26']);
  assert.deepEqual(labels('2024-01-01', '2026-12-31').filter(Boolean), ['Jan 24', 'Jul 24', 'Jan 25', 'Jul 25', 'Jan 26', 'Jul 26']);
  assert.deepEqual(labels('2021-03-01', '2026-12-31').filter(Boolean), ['Jan 22', 'Jan 23', 'Jan 24', 'Jan 25', 'Jan 26']);
  assert.ok(labels('1900-01-01', '2100-12-31').filter(Boolean).length <= 6);
});

test('monthlyBars: labels near the right edge of a long range end at their bar', () => {
  const m = monthlyBars({ trades: [], fees: [] }, '2024-01-01', '2026-12-31', '2026-12-31');
  assert.equal(m.days[0].labelEnd, false);
  assert.equal(m.days[30].labelEnd, true);
});

test('P/L card: year to date is this year only, after fees, on every period', () => {
  const data = {
    trades: [
      trade('now', { profit_loss: 10, date_sold: TODAY }),
      trade('jan', { profit_loss: 5, date_sold: '2026-01-01' }),
      trade('last', { profit_loss: 100, date_sold: '2025-12-31' }),
      trade('future', { profit_loss: 1000, date_sold: '2026-12-11' }),
    ],
    fees: [fee('f', { amount: -2, date: '2026-03-01' })],
  };
  for (const period of ['today', 'week', 'month', 'year', 'custom']) {
    const m = pnlCardModel(data, periodRange(period, TODAY, { from: '2025-01-01', to: '2025-01-31' }), period, TODAY);
    assert.deepEqual(m.ytd, { text: '+13.00', sign: 'pos' }, period);
  }
});

test('streakModel: longest runs and win rate over all trades', () => {
  const results = [1, 1, -1, 1, 1, 1, -1, -1];
  const data = { trades: results.map((pl, i) => trade(`t${i}`, { profit_loss: pl, date_sold: `2026-12-0${i + 1}` })), fees: [] };
  const m = streakModel(data);
  assert.deepEqual([m.bestRun, m.worstRun, m.winRate], [3, 2, 63]);
});

test('Long against short is hidden only on the laptop layout with a mouse', () => {
  assert.equal(showByType({ phone: true, hover: true }), true);
  assert.equal(showByType({ phone: true, hover: false }), true);
  assert.equal(showByType({ phone: false, hover: true }), false);
  assert.equal(showByType({ phone: false, hover: false }), true); // iPad
});
