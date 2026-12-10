export const ROUTES = ['dashboard', 'calendar', 'trades', 'fees', 'sheet', 'settings'];

// Where a saved, cancelled or deleted edit goes back to: the Sheet if it was opened from there.
export function returnRoute(previousHash) {
  return parseRoute(previousHash).page === 'sheet' ? '#/sheet' : '#/trades';
}

export function parseRoute(hash) {
  const [page, id] = String(hash || '').replace(/^#\/?/, '').split('/');
  if (!ROUTES.includes(page)) return { page: 'dashboard', id: null };
  if (!id) return { page, id: null };
  try {
    return { page, id: decodeURIComponent(id) };
  } catch {
    return { page, id }; // a malformed escape keeps the raw text
  }
}
