// The Account card: who is signed in, and Sign out. On Settings, and on the Settings tile that
// shows while the data is loading or could not be loaded, so signing out is always possible.
import { el, button } from '../ui/dom.js';
import { card } from '../ui/kit.js';
import { accountInfo } from '../ui/shell.js';

export function accountCard() {
  const { email } = accountInfo();
  const node = card({ title: 'Account', className: 'account-card' });
  const who = el('span', { className: 'nm' }, email || 'Signed in');
  if (email) who.append(el('small', {}, 'Signed in with Google'));
  const out = button('Sign out', 'btn sm sign-out', () => accountInfo().onSignOut());
  out.dataset.focus = 'sign-out';
  const row = el('li');
  row.append(el('span', { className: 'tag lg', 'aria-hidden': 'true' }, (email[0] || '?').toUpperCase()), who, out);
  const list = el('ul', { className: 'list' });
  list.append(row);
  node.append(list);
  return node;
}
