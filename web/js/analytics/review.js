import { toCents } from '../format.js';
import { periodSummary, netResultCents, breakdown } from './pnl.js';

const GRADES = { green: 'Good', yellow: 'Medium', red: 'Bad' };

function blank(v) {
  return v === '' || v === null || v === undefined;
}

function cents(v) {
  return blank(v) ? 0 : toCents(v) ?? 0;
}

export function reviewScopes(today) {
  const year = today.slice(0, 4);
  return [
    { title: `This year (${year})`, from: `${year}-01-01`, to: `${year}-12-31` },
    { title: 'All time', from: null, to: null },
  ];
}

export function reviewStats(data, { from, to }) {
  const summary = periodSummary(data, from, to);

  const carry = { totalCents: 0, fundingCents: 0, tradingCents: 0, notSureCents: 0 };
  for (const f of summary.fees) {
    const c = cents(f.amount);
    carry.totalCents += c;
    if (f.fee_type === 'funding') carry.fundingCents += c;
    else if (f.fee_type === 'trading') carry.tradingCents += c;
    else carry.notSureCents += c;
  }

  const wins = [];
  const losses = [];
  for (const t of summary.trades) {
    if (blank(t.profit_loss)) continue;
    const net = netResultCents(t, data.fees);
    if (net > 0) wins.push(net);
    else if (net < 0) losses.push(net);
  }
  const mean = (a) => (a.length ? Math.round(a.reduce((n, x) => n + x, 0) / a.length) : null);
  const decided = wins.length + losses.length;

  const by = (keyOf) => breakdown(data, from, to, keyOf);
  return {
    plCents: summary.plCents,
    carry,
    wins: wins.length,
    losses: losses.length,
    winRate: decided ? wins.length / decided : null,
    avgWinCents: mean(wins),
    avgLossCents: mean(losses),
    byStrategy: by((t) => (blank(t.strategy) ? 'No strategy' : t.strategy)),
    byRuleBreak: by((t) => (blank(t.rule_break) ? 'No' : t.rule_break)),
    byGrade: by((t) => GRADES[t.grade] || 'No grade'),
    byMarket: by((t) => (blank(t.market) ? 'No market' : t.market)),
  };
}
