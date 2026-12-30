function line(className, text) {
  const p = document.createElement('p');
  p.className = className;
  p.textContent = text;
  return p;
}

// Google sign-in is initialised once per page load; later renders only draw the button,
// and the callback always goes to the onIdToken of the latest render.
let initialized = false;
let currentHandler = () => {};

function whenGisReady(callback, tries = 100) {
  const gis = window.google?.accounts?.id;
  if (gis) return callback(gis);
  if (tries > 0) setTimeout(() => whenGisReady(callback, tries - 1), 100);
  else callback(null);
}

// message: 'not_allowed' | 'failed' | null. onSignOut re-renders login without a message.
export function renderLogin(root, { clientId, onIdToken, message = null, onSignOut = () => {} }) {
  const tile = document.createElement('section');
  tile.className = 'tile login';
  const h = document.createElement('h2');
  h.textContent = 'Trading Journal';
  const coin = line('coin', '$');
  coin.setAttribute('aria-hidden', 'true');
  tile.append(coin, h);

  if (message === 'not_allowed') {
    tile.append(line('error', 'This account does not have access'));
    const out = document.createElement('button');
    out.type = 'button';
    out.className = 'link';
    out.textContent = 'Sign out';
    out.onclick = () => {
      window.google?.accounts?.id?.disableAutoSelect?.();
      onSignOut();
    };
    tile.append(out);
  } else if (message) {
    tile.append(line('error', 'Sign-in failed, try again'));
  }

  const slot = document.createElement('div');
  slot.className = 'gsi-slot';
  if (!clientId) {
    tile.append(line('error', 'OAuth client ID not set'));
  } else if (message !== 'not_allowed') {
    currentHandler = onIdToken;
    tile.append(line('hint', 'Sign in with the Google account that owns this journal.'), slot);
    whenGisReady((gis) => {
      if (!gis) {
        slot.replaceChildren(line('error', 'Could not load Google sign-in'));
        return;
      }
      if (!initialized) {
        gis.initialize({ client_id: clientId, callback: (res) => currentHandler(res.credential) });
        initialized = true;
      }
      gis.renderButton(slot, { theme: 'outline', size: 'large', text: 'signin_with' });
    });
  }
  root.replaceChildren(tile);
}
