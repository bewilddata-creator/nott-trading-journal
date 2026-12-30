// One trade's every field in a bottom sheet, with Close and Edit trade. Used by the phone's Sheet,
// Dashboard Latest trades and Calendar day panel. Styles in css/pages.css.
import { tradeRow, tradeDetails } from '../sheet/model.js';
import { pnlSpan } from '../ui/pnl.js';
import { openSheet, closeSheet, sideTag, gradePill } from '../ui/kit.js';
import { el, button } from '../ui/dom.js';

const SIDE_NAMES = { LONG: 'Long', SHORT: 'Short' };
const WIDE = new Set(['Sizes', 'Days held', 'Before going in', 'During the position', 'After closing', 'Grade note']);

export function openTradeDetails(trade, data, today) {
  const r = tradeRow(trade, data, today);
  const type = String(r.type ?? '').toUpperCase();

  const title = el('h2', { id: 'bsheet-title', className: 'detail-title' });
  title.append(sideTag(type), el('span', { className: 'detail-name' }, String(r.name ?? '')));
  if (r.net) title.append(pnlSpan(r.net, r.netSign, 'detail-net'));

  const sub = el('p', { className: 'sub' });
  const when = r.status === 'open' ? 'open' : `sold ${r.dateSold}`;
  sub.append(`${SIDE_NAMES[type] ?? r.type} · ${when} · `, gradePill(r.grade));

  const facts = el('div', { className: 'facts' });
  for (const [label, text, sign] of tradeDetails(r)) {
    const box = el('div', { className: WIDE.has(label) ? 'wide' : '' });
    const value = el('b');
    value.append(sign ? pnlSpan(text, sign) : text);
    box.append(el('span', {}, label), value);
    facts.append(box);
  }

  const actions = el('div', { className: 'detail-actions' });
  // Leaving for the trade closes the sheet (main.js, on the route change).
  actions.append(
    button('Close', 'btn', () => closeSheet()),
    el('a', { className: 'btn pri', href: `#/trades/${encodeURIComponent(r.id)}` }, 'Edit trade'),
  );
  const opener = document.activeElement;
  openSheet([title, sub, facts, actions], {
    // New data may have redrawn the list underneath, the opening row with it.
    onClose: ({ byRoute }) => {
      if (!byRoute && opener && !opener.isConnected) focusRow(String(r.id));
    },
  });
}

// The row of the same trade (Sheet, Latest trades, the Calendar's day), else its list.
function focusRow(id) {
  const key = CSS.escape(id);
  const row = document.querySelector(
    `.sheet-list [data-id="${key}"], [data-focus="latest:${key}"], [data-focus="edit-trade:${key}"]`);
  const target = row ?? document.querySelector('.sheet-list ul, .dash-latest-list');
  if (!target) return;
  if (!row) target.tabIndex = -1;
  target.focus({ preventScroll: true });
}
