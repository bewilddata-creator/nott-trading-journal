// Side panel of the Trade logging page: open positions and trades closed on one day.
import { openPositions, closedOn, openLabel } from '../trades/model.js';
import { formatSigned } from '../format.js';
import { formatDateLong } from '../dates.js';
import { el, button } from '../ui/dom.js';

function goButton(label, hash, navigate) {
  return button(label, 'small', () => navigate(hash));
}

const editHash = (id) => `#/trades/${encodeURIComponent(id)}`;

function pnlClass(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || Math.round(Math.abs(n) * 100) === 0) return 'pnl';
  return n > 0 ? 'pnl pnl-pos' : 'pnl pnl-neg';
}

// date: the day shown under "Logged on" ('yyyy-MM-dd').
export function renderTradesPanel(panel, { data, today, date, navigate }) {
  const open = el('section', { className: 'tile panel-block' });
  open.append(el('h2', {}, 'Open positions'));
  const positions = openPositions(data, today);
  if (!positions.length) open.append(el('p', { className: 'hint' }, 'No open positions'));
  const openList = el('ul', { className: 'panel-list' });
  for (const { trade, daysHeld } of positions) {
    const li = el('li');
    li.append(el('span', { className: 'panel-text' }, openLabel(trade, daysHeld, today)), goButton('Open', editHash(trade.id), navigate));
    openList.append(li);
  }
  if (positions.length) open.append(openList);

  const logged = el('section', { className: 'tile panel-block' });
  logged.append(el('h2', {}, `Logged on ${formatDateLong(date)}`));
  const rows = closedOn(data, date);
  if (!rows.length) logged.append(el('p', { className: 'hint' }, 'Nothing logged on this day'));
  const list = el('ul', { className: 'panel-list' });
  for (const t of rows) {
    const li = el('li');
    const text = el('span', { className: 'panel-text' });
    const type = t.type === 'SHORT' ? 'Short' : t.type === 'LONG' ? 'Long' : String(t.type ?? '');
    text.append(document.createTextNode(`${t.instrument ?? ''} ${type} `), el('span', { className: pnlClass(t.profit_loss) }, formatSigned(t.profit_loss)));
    li.append(text, goButton('Edit', editHash(t.id), navigate));
    list.append(li);
  }
  if (rows.length) logged.append(list);

  panel.replaceChildren(open, logged);
}
