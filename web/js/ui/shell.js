// Shell helpers. statusText is pure; DOM functions are added to this file later.

export function statusText({ state, pending }) {
  if (state === 'saving') return 'Saving…';
  if (state === 'pending') {
    return `${pending} ${pending === 1 ? 'change' : 'changes'} not sent — Retry`;
  }
  return 'Saved';
}
