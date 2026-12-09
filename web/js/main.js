import { WEB_APP_URLS, OAUTH_CLIENT_ID, pickWebAppUrl } from './config.js';
import { createApi } from './api.js';
import { createStore } from './store.js';
import { createSync } from './sync.js';
import { createSession } from './session.js';
import { parseRoute } from './router.js';
import { renderShell, setActiveNav, setStatus } from './ui/shell.js';
import { renderLogin } from './views/login.js';
import { renderPlaceholder } from './views/placeholder.js';

const root = document.getElementById('app');
const session = createSession();
const store = createStore();

const PAGES = {
  dashboard: { title: 'Dashboard', plan: 4 },
  calendar: { title: 'Calendar', plan: 4 },
  trades: { title: 'Trade logging', plan: 2 },
  fees: { title: 'Fee logging', plan: 3 },
  sheet: { title: 'Sheet', plan: 2 },
};

// Latest data, kept in memory so later plans render without a request.
let data = null;
let main = null;

const webAppUrl = pickWebAppUrl(location.hostname, WEB_APP_URLS);

const api = createApi({
  url: webAppUrl,
  getToken: () => session.getToken(),
  onUnauthorized: () => {
    if (!main) return; // login page already showing
    session.clear();
    showLogin();
  },
});

const sync = createSync({
  api,
  store,
  source: webAppUrl,
  isActive: () => main !== null, // expiry is handled by the server's unauthorized reply
  onData: (d) => {
    data = d;
    renderRoute();
  },
  onStatus: setStatus,
  onRejected: () => {},
});

function renderRoute() {
  if (!main) return;
  const { page, id } = parseRoute(location.hash);
  setActiveNav(page);
  renderPlaceholder(main, { ...PAGES[page], id });
  if (data == null) {
    const loading = document.createElement('p');
    loading.className = 'hint';
    loading.textContent = 'Loading…';
    main.append(loading);
  }
}

function showLogin(message = null) {
  main = null;
  renderLogin(root, {
    clientId: OAUTH_CLIENT_ID,
    message,
    onSignOut: () => showLogin(),
    onIdToken: async (credential) => {
      try {
        session.set(await api.call('auth.login', { idToken: credential }));
        boot();
      } catch (err) {
        showLogin(err?.code === 'not_allowed' ? 'not_allowed' : 'failed');
      }
    },
  });
}

function signOut() {
  const n = store.queue().length;
  if (n > 0 && !confirm(`${n} change(s) not sent yet. Sign out anyway?`)) return;
  session.clear();
  store.clearCache();
  data = null;
  main = null;
  window.google?.accounts?.id?.disableAutoSelect?.();
  showLogin();
}

function boot() {
  if (!session.isValid(Date.now())) return showLogin();
  main = renderShell(root, {
    email: session.getEmail(),
    onSignOut: signOut,
    onRetry: () => sync.flush(),
  });
  data = store.applyQueue(sync.cached());
  setStatus(sync.status());
  renderRoute();
  if (store.queue().length) sync.flush();
  else sync.refresh();
}

window.addEventListener('hashchange', renderRoute);
window.addEventListener('online', () => {
  if (main) sync.flush();
});
boot();
