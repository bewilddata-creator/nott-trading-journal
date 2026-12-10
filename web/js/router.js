export const ROUTES = ['dashboard', 'calendar', 'trades', 'fees', 'sheet', 'settings'];

// Where a saved, cancelled or deleted edit goes back to: the exact Sheet, Calendar or
// Dashboard hash it was opened from, otherwise `fallback` (its own list page).
// parseRoute maps empty and unknown hashes to the dashboard, so that case checks the raw hash.
export function returnRoute(previousHash, fallback) {
  const hash = String(previousHash || '');
  const { page } = parseRoute(hash);
  if (page === 'sheet' || page === 'calendar') return hash;
  if (page === 'dashboard' && /^#\/dashboard(\/|$)/.test(hash)) return hash;
  return fallback;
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
