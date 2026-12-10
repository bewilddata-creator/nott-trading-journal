// Which deploy is running, and whether a newer one is live.
// Deploys serve the app from v/<version>/ (scripts/stamp-site.js); a local copy has no version.

export function versionFromUrl(url) {
  const m = /\/v\/([A-Za-z0-9._-]+)\/js\//.exec(String(url || ''));
  return m ? m[1] : null;
}

// Resolves to the live version when it differs from `current`, otherwise null. Never throws.
export async function newerVersion(current, fetchFn = globalThis.fetch, url = 'version.json') {
  if (!current) return null;
  try {
    const res = await fetchFn(`${url}?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const live = (await res.json())?.version;
    return typeof live === 'string' && live !== '' && live !== current ? live : null;
  } catch {
    return null;
  }
}
