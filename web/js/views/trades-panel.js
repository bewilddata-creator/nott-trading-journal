// Side panel of the Trade logging page: open positions and trades closed on one day.
import { openPositions, closedOn, positionFacts, nameKey } from '../trades/model.js';
import { formatSigned } from '../format.js';
import { formatDateLong } from '../dates.js';
import { el, button } from '../ui/dom.js';
import { card, sideTag } from '../ui/kit.js';

export const editHash = (id) => `#/trades/${encodeURIComponent(id)}`;

function pnlClass(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || Math.round(Math.abs(n) * 100) === 0) return 'pnl';
  return n > 0 ? 'pnl pnl-pos' : 'pnl pnl-neg';
}

// One row: side tag, name over a small line, then whatever goes on the right.
function row(trade, sub, ...end) {
  const li = el('li');
  const name = el('span', { className: 'nm' }, nameKey(trade));
  if (sub) name.append(el('small', {}, sub));
  li.append(sideTag(trade.type), name, ...end);
  return li;
}

function block(title, rows, empty) {
  const node = card({ title, side: rows.length ? String(rows.length) : '' });
  if (!rows.length) {
    node.append(el('p', { className: 'hint' }, empty));
    return node;
  }
  const list = el('ul', { className: 'panel-list' });
  list.append(...rows);
  node.append(list);
  return node;
}

// date: the day shown under "Logged on" ('yyyy-MM-dd').
function loggedBlock({ data, date, navigate }) {
  const logged = closedOn(data, date).map((t) =>
    row(t, t.strategy, el('b', { className: pnlClass(t.profit_loss) }, formatSigned(t.profit_loss)),
      button('Edit', 'btn sm', () => navigate(editHash(t.id)))));
  return block(`Logged on ${formatDateLong(date)}`, logged, 'Nothing logged on this day');
}

// The phone shows only this list (open positions are chips in its first step).
export function renderLogged(panel, opts) {
  panel.replaceChildren(loggedBlock(opts));
}

export function renderTradesPanel(panel, { data, today, date, navigate }) {
  const open = openPositions(data, today).map(({ trade, daysHeld }) =>
    row(trade, positionFacts(trade, daysHeld, today), button('Open', 'btn sm', () => navigate(editHash(trade.id)))));
  panel.replaceChildren(
    block('Open positions', open, 'No open positions'),
    loggedBlock({ data, date, navigate }));
}
