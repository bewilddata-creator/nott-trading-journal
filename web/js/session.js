const KEY = 'tj.session';

export function createSession(storage = globalThis.localStorage) {
  function read() {
    try {
      const s = JSON.parse(storage.getItem(KEY));
      return s && typeof s === 'object' ? s : null;
    } catch {
      return null;
    }
  }
  return {
    getToken: () => read()?.token ?? null,
    getEmail: () => read()?.email ?? null,
    set({ token, email, exp }) {
      storage.setItem(KEY, JSON.stringify({ token, email, exp }));
    },
    clear() {
      storage.removeItem(KEY);
    },
    isValid(nowMs) {
      const s = read();
      return !!(s && s.token && typeof s.exp === 'number' && s.exp > nowMs);
    },
  };
}
