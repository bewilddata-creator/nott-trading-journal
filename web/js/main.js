import { WEB_APP_URLS, OAUTH_CLIENT_ID, pickWebAppUrl, usingDev } from './config.js';
import { createApi } from './api.js';
import { createStore } from './store.js';
import { createSync } from './sync.js';
import { createSession } from './session.js';
import { parseRoute, returnRoute, normalizeHash } from './router.js';
import { renderShell, setActiveNav, setStatus } from './ui/shell.js';
import { renderLogin } from './views/login.js';
import { renderTrades, leaveTrades, tradesRejected } from './views/trades.js';
import { renderFees, leaveFees, feesRejected } from './views/fees.js';
import { renderSheet } from './views/sheet.js';
import { renderSettings, settingsPending, saveSettings, discardSettings } from './views/settings.js';
import { askChoice } from './ui/choice.js';
import { renderDashboard } from './views/dashboard.js';
import { renderCalendar } from './views/calendar.js';
import { showNotice, clearNotice, NOTICE_COPY } from './ui/notice.js';
import { clearPendingFocus } from './ui/focus.js';
import { hideTip } from './ui/tip.js';
import { tradingDate } from './dates.js';
import { versionFromUrl, newerVersion } from './version.js';
import { onLayoutChange } from './ui/layout.js';
import { visitKey, shouldAnimate, watchCards } from './ui/motion.js';
import { accountCard } from './views/account-card.js';
import { renderFortune } from './views/fortune.js';
import { setTrail } from './ui/coins.js';
import { closeSheet } from './ui/kit.js';
import { readTrailPref } from './fortune/model.js';

const root = document.getElementById('app');
const session = createSession();
const store = createStore();

const PAGES = {
  dashboard: { title: 'Dashboard' },
  calendar: { title: 'Calendar' },
  trades: { title: 'Trade logging' },
  fees: { title: 'Fee logging' },
  sheet: { title: 'Sheet' },
  fortune: { title: 'Good fortune' },
  settings: { title: 'Settings' },
};

// Latest data, kept in memory so later plans render without a request.
let data = null;
let main = null;
// The page last rendered: a focus key queued on one page must not apply on another.
let renderedPage = null;
// The first load failed and there is no cached copy to show.
let loadFailed = false;
// Sheet filters, kept in memory so they survive page switches.
const sheetState = { period: 'year', from: '', to: '', year: Number(tradingDate().slice(0, 4)), search: '', market: '', instrument: '', grade: '', type: '', result: '', month: '' };
function setSheetState(patch) {
  Object.assign(sheetState, patch);
  redraw();
}
// Dashboard period (and its custom dates), Review and Edit groups state. Review closes on reload and when leaving.
const dashState = { period: 'today', custom: null, customOpen: false, reviewOpen: false, reviewAsk: false, editingGroups: false, groupDraft: null, groupError: '' };
function setDashState(patch) {
  settle(); // only what the patch changes may animate
  Object.assign(dashState, patch);
  renderRoute();
}
function closeDashExtras() {
  Object.assign(dashState, { reviewOpen: false, reviewAsk: false, editingGroups: false, groupDraft: null, groupError: '' });
}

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
    loadFailed = false;
    redraw();
  },
  onStatus: setStatus,
  onRejected: (item, code, field) => {
    if (code === 'conflict') {
      showNotice(NOTICE_COPY.conflict, {
        actionLabel: 'Reload',
        onAction: () => {
          sync.refresh();
          clearNotice();
        },
      });
    } else if (code === 'has_fees') {
      showNotice(NOTICE_COPY.has_fees);
    } else {
      showNotice(NOTICE_COPY.invalid(field));
    }
    // The open edit form must not adopt what the server holds after its write was refused.
    tradesRejected(item, code);
    feesRejected(item, code);
  },
  onRefreshError: () => {
    if (data != null || loadFailed) return;
    loadFailed = true;
    redraw();
  },
});

// An empty or unknown hash shows the Dashboard; write '#/dashboard' in its place (no new
// history entry) so the route an edit came from is always a real one.
function normalizeLocation() {
  const hash = normalizeHash(location.hash);
  if (hash !== location.hash) history.replaceState(null, '', `${location.pathname}${location.search}${hash}`);
}

// The route before the current one, so an edit can go back where it came from.
normalizeLocation();
let currentHash = location.hash;
let previousHash = '';
function routeChanged() {
  normalizeLocation();
  closeSheet({ byRoute: true }); // before the next page draws, which may open its own
  if (location.hash !== currentHash && leavingUnsavedSettings()) return;
  if (location.hash !== currentHash) {
    previousHash = currentHash;
    currentHash = location.hash;
  }
  renderRoute();
}

// Leaving Settings with unsaved changes: Settings stays on screen (the address already shows
// where the user was heading, by a tap or by Back) while Save / Discard / Stay is asked.
// Save or Discard goes on there; Stay sets the address back to Settings, a new history entry,
// so Back and Forward still work.
let askingLeave = false;
function leavingUnsavedSettings() {
  if (askingLeave) return true;
  if (parseRoute(currentHash).page !== 'settings' || parseRoute(location.hash).page === 'settings') return false;
  if (!settingsPending()) return false;
  askingLeave = true;
  askChoice('You have unsaved changes in Settings.', [
    { label: 'Save', value: 'save', className: 'primary' },
    { label: 'Discard', value: 'discard', className: 'danger' },
    { label: 'Stay', value: 'stay' },
  ], 'stay').then((choice) => {
    askingLeave = false;
    if (choice === 'discard') discardSettings();
    if (choice === 'discard' || (choice === 'save' && saveSettings())) routeChanged();
    else location.hash = currentHash; // Stay, or a Save with an error to fix
  });
  return true;
}

const navigate = (hash) => {
  location.hash = hash;
};

// The visit last drawn (page, id, Dashboard period): its motion plays once, when it is opened.
let lastVisit = null;
// While Save / Discard / Stay is asked, Settings stays on screen whatever the address says.
const shownHash = () => (askingLeave ? currentHash : location.hash);
// What is on screen counts as seen (dates typed into Custom change it without a render here),
// so a redraw that nobody asked for never animates.
function settle() {
  if (lastVisit !== null) lastVisit = visitKey(shownHash(), dashState);
}
function redraw() {
  settle();
  renderRoute();
}

// "Loading…" until the first data arrives, or "Couldn't load your data — Retry".
function loadLine() {
  const p = document.createElement('p');
  p.className = loadFailed ? 'error' : 'hint';
  if (!loadFailed) {
    p.textContent = 'Loading…';
    return p;
  }
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'link';
  retry.textContent = 'Retry';
  retry.onclick = () => {
    loadFailed = false;
    renderRoute();
    sync.refresh();
  };
  p.append(document.createTextNode("Couldn't load your data — "), retry);
  return p;
}

function renderRoute() {
  if (!main) return;
  hideTip(); // its target is about to be redrawn
  drawnDay = tradingDate();
  const { page, id } = parseRoute(shownHash());
  if (page !== renderedPage) clearPendingFocus();
  renderedPage = page;
  setActiveNav(page, id);
  if (page !== 'trades' || data == null) leaveTrades();
  if (page !== 'fees' || data == null) leaveFees();
  if (page !== 'dashboard') closeDashExtras();
  // Good fortune needs no data.
  if (data == null && page !== 'fortune') {
    const tile = document.createElement('section');
    tile.className = 'tile';
    const h = document.createElement('h2');
    h.textContent = PAGES[page].title;
    tile.append(h, loadLine());
    // Sign out stays reachable even when nothing could be loaded.
    main.replaceChildren(tile, ...(page === 'settings' ? [accountCard()] : []));
    watchCards(main, false);
    return;
  }
  const visit = visitKey(shownHash(), dashState);
  const animate = shouldAnimate(lastVisit, visit);
  lastVisit = visit;
  if (page === 'fortune') {
    renderFortune(main, { animate });
    return;
  }
  if (page === 'trades') {
    renderTrades(main, { data, id, today: tradingDate(), save: sync.save, store, navigate, returnTo: returnRoute(previousHash, '#/trades'), animate });
    return;
  }
  if (page === 'fees') {
    renderFees(main, { data, id, today: tradingDate(), save: sync.save, store, navigate, returnTo: returnRoute(previousHash, '#/fees'), animate });
    return;
  }
  if (page === 'sheet') {
    renderSheet(main, { data, today: tradingDate(), state: sheetState, setState: setSheetState, animate });
    return;
  }
  if (page === 'dashboard') {
    renderDashboard(main, { data, today: tradingDate(), save: sync.save, store, navigate, state: dashState, setState: setDashState, animate });
    return;
  }
  if (page === 'calendar') {
    renderCalendar(main, { data, id, today: tradingDate(), navigate, animate });
    return;
  }
  renderSettings(main, { data, save: sync.save, store, animate });
}

function showLogin(message = null) {
  hideTip();
  closeSheet({ byRoute: true }); // never leave the page behind inert
  discardSettings(); // signed out (or the session ended): unsaved Settings changes go
  closeDashExtras();
  clearPendingFocus();
  renderedPage = null;
  lastVisit = null;
  leaveTrades();
  leaveFees();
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
  if (settingsPending() && !confirm('You have unsaved changes in Settings. Sign out and lose them?')) return;
  discardSettings();
  session.clear();
  store.clearCache();
  data = null;
  main = null;
  loadFailed = false;
  window.google?.accounts?.id?.disableAutoSelect?.();
  showLogin();
}

function boot() {
  if (!session.isValid(Date.now())) return showLogin();
  main = renderShell(root, {
    email: session.getEmail(),
    onSignOut: signOut,
    onRetry: () => sync.flush(),
    dev: usingDev(location.hostname, WEB_APP_URLS),
  });
  data = store.applyQueue(sync.cached());
  setStatus(sync.status());
  renderRoute();
  if (store.queue().length) {
    sync.flush();
    // With nothing cached, a flush that fails offline never refreshes; ask anyway so the
    // load error line can show.
    if (data == null) sync.refresh();
  } else {
    sync.refresh();
  }
}

// A newer deploy is live: offer a reload (drafts and unsent changes are kept on this device).
const APP_VERSION = versionFromUrl(import.meta.url);
let updateOffered = false;
function checkForUpdate() {
  if (updateOffered) return;
  newerVersion(APP_VERSION).then((live) => {
    if (!live || updateOffered) return;
    updateOffered = true;
    showNotice('A new version of the app is available.', { actionLabel: 'Reload', onAction: () => location.reload() });
  });
}
// Coming back to a long-open tab: re-render so "today" (Dashboard, Calendar) is current.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  checkForUpdate();
  redraw();
});
// A tab that never goes hidden (its own window, a second screen) still hears about new versions,
// and re-renders when the trading day has changed since it last drew (new-entry dates follow).
let drawnDay = tradingDate();
window.addEventListener('focus', () => {
  checkForUpdate();
  if (tradingDate() !== drawnDay) redraw();
});
// And a window that stays in front past 07:00 moves to the new trading day within a minute.
setInterval(() => {
  if (document.visibilityState === 'visible' && tradingDate() !== drawnDay) redraw();
}, 60 * 1000);
setInterval(checkForUpdate, 5 * 60 * 1000);

// The slow colour washes behind every page, the sign-in page too.
function addWash() {
  const wash = document.createElement('div');
  wash.className = 'wash';
  wash.setAttribute('aria-hidden', 'true');
  wash.append(...[0, 1, 2].map(() => document.createElement('i')));
  document.body.prepend(wash);
}
addWash();
// Coins follow the cursor only if that was switched on (laptop).
setTrail(readTrailPref(localStorage));
// A window resized (or an iPad turned) across 700px redraws the page in the other layout. An open
// bottom sheet belongs to the layout being left, so it closes first (byRoute: nobody dismissed it).
// Fees and Settings bring their own back from what they keep.
onLayoutChange(() => {
  closeSheet({ byRoute: true });
  redraw();
});

window.addEventListener('hashchange', routeChanged);
window.addEventListener('online', () => {
  if (main) sync.flush();
});
boot();
checkForUpdate();
