// Apps Script web app URLs (Deploy > Manage deployments > Web app URL).
// The URL stays the same as long as you redeploy with "Edit > New version", not "New deployment".
export const WEB_APP_URLS = {
  prod: 'https://script.google.com/macros/s/AKfycbzgx-jmpZTBWVTAxLI_JEuKDQ4kl3i8pOau4ONxC5GxN6ZaOtrzuQ8SnyNCDizbBv1K/exec',
  dev: '',
};

// Google OAuth client ID for Sign in with Google (filled in Task 10).
export const OAUTH_CLIENT_ID = '893865037968-r2cda1qkdeiigqli24n6ducqcgdg4pvk.apps.googleusercontent.com';

// The dev backend is used only when the site is served from this machine and a dev URL is set.
export function usingDev(hostname, urls = WEB_APP_URLS) {
  const local = hostname === 'localhost' || hostname === '127.0.0.1';
  return local && !!urls.dev;
}

export function pickWebAppUrl(hostname, urls = WEB_APP_URLS) {
  return usingDev(hostname, urls) ? urls.dev : urls.prod;
}
