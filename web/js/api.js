export class ApiError extends Error {
  constructor(code, field) {
    super(code);
    this.name = 'ApiError';
    this.code = code;
    this.field = field;
  }
}

export function createApi({ url, fetchFn = (...a) => fetch(...a), getToken, onUnauthorized }) {
  async function call(action, payload) {
    const body = JSON.stringify({ token: getToken?.() ?? null, action, payload });
    let text;
    try {
      // text/plain avoids a CORS preflight, which Apps Script cannot answer.
      const res = await fetchFn(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body,
      });
      text = await res.text();
    } catch {
      throw new ApiError('network');
    }
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new ApiError('server');
    }
    if (!parsed || typeof parsed.ok !== 'boolean') throw new ApiError('server');
    if (parsed.ok) return parsed.data;
    const err = new ApiError(parsed.error || 'server', parsed.field);
    if (err.code === 'unauthorized') onUnauthorized?.();
    throw err;
  }
  return { call };
}
