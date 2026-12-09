export const ROUTES = ['dashboard', 'calendar', 'trades', 'fees', 'sheet'];

export function parseRoute(hash) {
  const [page, id] = String(hash || '').replace(/^#\/?/, '').split('/');
  if (!ROUTES.includes(page)) return { page: 'dashboard', id: null };
  return { page, id: id || null };
}
