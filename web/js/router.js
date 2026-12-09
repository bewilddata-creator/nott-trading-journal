export const ROUTES = ['dashboard', 'calendar', 'trades', 'fees', 'sheet'];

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
