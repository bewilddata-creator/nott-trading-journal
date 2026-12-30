// A small modal question with a few buttons. Resolves with the chosen button's value, or
// `cancelValue` when closed with Escape. One at a time: a second ask while open gets null.
import { el, button } from './dom.js';

let open = false;

export function askChoice(message, choices, cancelValue = null) {
  if (open) return Promise.resolve(null);
  open = true;
  return new Promise((resolve) => {
    const dialog = el('dialog', { className: 'choice' });
    const text = el('p', {}, message);
    text.id = 'choice-text';
    dialog.setAttribute('aria-describedby', text.id);
    const row = el('div', { className: 'choice-actions' });
    // Finished by a button, or by the dialog closing any other way (Escape): once only.
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      if (dialog.open) dialog.close();
      dialog.remove();
      open = false;
      resolve(result);
    };
    for (const c of choices) row.append(button(c.label, c.className || '', () => finish(c.value)));
    dialog.append(text, row);
    dialog.addEventListener('close', () => finish(cancelValue));
    document.body.append(dialog);
    dialog.showModal();
    row.querySelector('button.primary')?.focus();
  });
}
