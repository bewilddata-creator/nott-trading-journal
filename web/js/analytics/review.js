import { periodSummary, breakdown, centsOf } from './pnl.js';
import { winLossStats } from './insights.js';
import { GRADE_NAMES } from '../trades/model.js';

function blank(v) {
  return v === '' || v === null || v === undefined;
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

  const carry = { totalCents: summary.carryCents, fundingCents: 0, tradingCents: 0, notSureCents: 0 };
  for (const f of summary.fees) {
    const c = centsOf(f.amount);
    if (f.fee_type === 'funding') carry.fundingCents += c;
    else if (f.fee_type === 'trading') carry.tradingCents += c;
    else carry.notSureCents += c;
  }

  const { wins, losses, winRate, avgWinCents, avgLossCents } = winLossStats(data, from, to);

  const by = (keyOf) => breakdown(data, from, to, keyOf);
  return {
    plCents: summary.plCents,
    carry,
    wins,
    losses,
    winRate,
    avgWinCents,
    avgLossCents,
    byStrategy: by((t) => (blank(t.strategy) ? 'No strategy' : t.strategy)),
    byRuleBreak: by((t) => (blank(t.rule_break) ? 'No' : t.rule_break)),
    byGrade: by((t) => GRADE_NAMES[t.grade] || 'No grade'),
    byMarket: by((t) => (blank(t.market) ? 'No market' : t.market)),
  };
}
