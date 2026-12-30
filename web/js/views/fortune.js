// Good fortune: rub the charm and coins come out; a full luck bar gives a fortune. Just for fun,
// it reads and writes no trading data.
import { el, button } from '../ui/dom.js';
import { card } from '../ui/kit.js';
import { watchCards } from '../ui/motion.js';
import { isPhone } from '../ui/layout.js';
import { spawn } from '../ui/coins.js';
import { CHARMS, FORTUNES, rubStep } from '../fortune/model.js';
import { formatNumber } from '../format.js';

const LAYOUTS = {
  laptop: { perLuck: 2600, jackpot: 70, vx: 7, jackpotVx: 16, fade: 0.008, vy: 11, hint: 'Press and rub, or just sweep the cursor over it.' },
  phone: { perLuck: 2400, jackpot: 60, vx: 6, jackpotVx: 11, fade: 0.009, vy: 10, hint: 'Fill the luck bar for a fortune.' },
};

// The charms' shapes, from the mock-ups: [tag, attributes, children]. {gold} and {red} stand
// for this drawing's own gradients.
const outline = (stroke, width = 3) => ({ stroke, 'stroke-width': width });
const GOLD_EDGE = '#B07E1E';
const SHAPES = {
  cat: [
    ['g', { ...outline('#E2CDA4'), fill: '#FFF9EE' }, [
      ['rect', { class: 'paw', x: 140, y: 34, width: 32, height: 78, rx: 16 }],
      ['ellipse', { cx: 100, cy: 156, rx: 64, ry: 56 }],
      ['path', { d: 'M52 66 60 20 90 44Z' }],
      ['path', { d: 'M148 66 140 20 110 44Z' }],
      ['circle', { cx: 100, cy: 80, r: 52 }],
    ]],
    ['path', { d: 'M60 52 63 32 76 43Z M140 52 137 32 124 43Z', fill: '#F4A9A0' }],
    ['g', { fill: 'none', ...outline('#3A2E22', 3.5), 'stroke-linecap': 'round' }, [
      ['path', { d: 'M70 78q9-11 18 0' }],
      ['path', { d: 'M112 78q9-11 18 0' }],
      ['path', { d: 'M92 96q8 8 8 0q0 8 8 0' }],
      ['path', { d: 'M50 88h-16M52 97l-15 5M150 88h16M148 97l15 5', 'stroke-width': 2 }],
    ]],
    ['ellipse', { cx: 100, cy: 91, rx: 5, ry: 3.5, fill: '#F08F86' }],
    ['circle', { cx: 66, cy: 96, r: 7, fill: '#F9C9C2', opacity: 0.8 }],
    ['circle', { cx: 134, cy: 96, r: 7, fill: '#F9C9C2', opacity: 0.8 }],
    ['path', { d: 'M58 118q42 26 84 0', fill: 'none', ...outline('#D9584A', 10), 'stroke-linecap': 'round' }],
    ['circle', { cx: 100, cy: 136, r: 12, fill: '{gold}', ...outline(GOLD_EDGE, 2) }],
    ['path', { d: 'M92 137h16M100 137v8', ...outline('#8A5E0C', 2) }],
    ['ellipse', { cx: 72, cy: 174, rx: 22, ry: 27, fill: '{gold}', ...outline(GOLD_EDGE, 2.5) }],
    ['ellipse', { cx: 72, cy: 174, rx: 13, ry: 17, fill: 'none', ...outline('#fff', 2), 'stroke-opacity': 0.7 }],
  ],
  ingot: [
    ['path', { d: 'M14 96C24 150 58 184 100 184s76-34 86-88c-18 14-42 12-52-10-12-28-56-28-68 0-10 22-34 24-52 10Z', fill: '{gold}', ...outline(GOLD_EDGE), 'stroke-linejoin': 'round' }],
    ['ellipse', { cx: 100, cy: 92, rx: 38, ry: 30, fill: '#FFE9A0', ...outline(GOLD_EDGE) }],
    ['path', { d: 'M78 84q22-18 44 0', fill: 'none', ...outline('#fff', 5), 'stroke-linecap': 'round', opacity: 0.8 }],
    ['path', { d: 'M40 132q60 44 120 0', fill: 'none', ...outline('#fff', 4), 'stroke-linecap': 'round', opacity: 0.5 }],
  ],
  bag: [
    ['path', { d: 'M72 40q28 14 56 0l-10 30h-36Z', fill: '{red}', ...outline('#A53A2F'), 'stroke-linejoin': 'round' }],
    ['path', { d: 'M74 70C42 98 26 130 32 164c6 30 36 40 68 40s62-10 68-40c6-34-10-66-42-94Z', fill: '{red}', ...outline('#A53A2F') }],
    ['rect', { x: 66, y: 64, width: 68, height: 13, rx: 6.5, fill: '{gold}', ...outline(GOLD_EDGE, 2) }],
    ['circle', { cx: 100, cy: 142, r: 30, fill: '{gold}', ...outline(GOLD_EDGE) }],
    ['circle', { cx: 100, cy: 142, r: 20, fill: 'none', ...outline('#fff', 2.5), 'stroke-opacity': 0.7 }],
    ['rect', { x: 93, y: 135, width: 14, height: 14, rx: 2, fill: 'none', ...outline('#8A5E0C') }],
  ],
};
const GRADIENTS = {
  gold: [['0', '#FFF0B0'], ['.5', '#F2C14E'], ['1', '#C48E26']],
  red: [['0', '#EE8A7C'], ['1', '#C9483B']],
};

let drawings = 0;

function charmSvg(id) {
  const n = ++drawings; // the same charm is on screen twice (stage and picker)
  const node = (tag, attrs, children = []) => {
    const out = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) out.setAttribute(k, String(v).replace(/^\{(\w+)\}$/, `url(#$1-${n})`));
    out.append(...children.map((child) => node(...child)));
    return out;
  };
  const defs = ['defs', {}, Object.entries(GRADIENTS).map(([name, stops]) => [
    'linearGradient',
    { id: `${name}-${n}`, x1: 0, y1: 0, x2: 1, y2: 1 },
    stops.map(([offset, color]) => ['stop', { offset, 'stop-color': color }]),
  ])];
  return node('svg', { viewBox: '0 0 200 220', 'aria-hidden': 'true', focusable: 'false' }, [defs, ...SHAPES[id]]);
}

// Kept for the session.
let pocket = 0;
let chosen = 'cat';

export function renderFortune(root, { animate }) {
  const phone = isPhone();
  const layout = phone ? 'phone' : 'laptop';
  // A redraw of the same visit (data arriving) leaves the page alone, so a rub is not cut off.
  if (!animate && root.querySelector(`.fortune-page[data-layout="${layout}"]`)) return;
  const set = LAYOUTS[layout];
  const page = el('div', { className: 'fortune-page' });
  page.dataset.layout = layout;

  const count = el('span', { className: phone ? 'pocket' : 'big' }, formatNumber(pocket, 0));
  const paid = (n) => {
    pocket += n;
    count.textContent = formatNumber(pocket, 0);
  };

  const stage = card({ className: 'stage' });
  const charm = el('div', { className: 'charm', role: 'img' });
  const hint = el('p', { className: 'sub' }, set.hint);
  const fortune = el('p', { className: 'fortune', role: 'status' });
  const meter = el('div', { className: 'meter', 'aria-hidden': 'true' });
  meter.append(el('i'));
  stage.append(el('div', { className: 'rays', 'aria-hidden': 'true' }), charm, meter, hint, fortune);

  const picker = card({ title: 'Pick your charm' });
  const choices = el('div', { className: 'charms' });
  const buttons = Object.entries(CHARMS).map(([id, name]) => {
    const b = button('', '', () => show(id));
    b.dataset.charm = id;
    b.append(charmSvg(id), name);
    return b;
  });
  choices.append(...buttons);
  picker.append(choices);

  function show(id) {
    chosen = id;
    charm.setAttribute('aria-label', CHARMS[id]);
    charm.replaceChildren(charmSvg(id));
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.charm === id));
  }
  show(chosen);

  let state = { luck: 0, carry: 0 };
  let last = null;
  let down = false;
  let calm = null;

  const showLuck = (luck) => stage.style.setProperty('--luck', luck);
  const tilt = (deg, squash) => {
    const art = charm.firstElementChild;
    art.style.setProperty('--tilt', `${deg}deg`);
    art.style.setProperty('--squash', squash);
  };

  function jackpot() {
    const box = charm.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height * 0.45;
    for (let i = 0; i < set.jackpot; i++) {
      setTimeout(() => spawn(x + (Math.random() - 0.5) * 60, y, {
        vx: (Math.random() - 0.5) * set.jackpotVx,
        vy: -6 - Math.random() * set.vy,
        r: 7 + Math.random() * 7,
        fade: 0.006,
      }), i * 12);
    }
    paid(set.jackpot);
    if (phone) navigator.vibrate?.([30, 40, 30]);
    fortune.textContent = `“${FORTUNES[Math.floor(Math.random() * FORTUNES.length)]}”`;
    fortune.classList.remove('new');
    void fortune.offsetWidth; // so the reveal plays again
    fortune.classList.add('new');
    hint.textContent = 'Keep rubbing for another fortune.';
    setTimeout(() => showLuck(state.luck), 900); // the bar stays full for a moment
  }

  function rub(ev) {
    if (ev.pointerType !== 'mouse' && !down) return;
    const from = last;
    last = { x: ev.clientX, y: ev.clientY };
    if (!from) return;
    const dx = last.x - from.x;
    const dist = Math.hypot(dx, last.y - from.y);
    state = rubStep(state, dist, set.perLuck);
    showLuck(state.jackpot ? 1 : state.luck);
    tilt(Math.max(-9, Math.min(9, dx * 0.6)), 1 + Math.min(0.06, dist / 400));
    clearTimeout(calm);
    calm = setTimeout(() => tilt(0, 1), 120);
    for (let i = 0; i < state.coins; i++) {
      spawn(ev.clientX, ev.clientY, {
        vx: (Math.random() - 0.5) * set.vx,
        vy: -4 - Math.random() * 6,
        r: 7 + Math.random() * 5,
        fade: set.fade,
      });
    }
    paid(state.coins);
    if (state.jackpot) jackpot();
  }

  const lift = () => {
    down = false;
    last = null;
  };
  charm.addEventListener('pointerdown', (ev) => {
    down = true;
    last = null;
    charm.setPointerCapture(ev.pointerId);
  });
  charm.addEventListener('pointerup', lift);
  charm.addEventListener('pointercancel', lift);
  charm.addEventListener('pointerleave', () => {
    if (!down) last = null;
  });
  charm.addEventListener('pointermove', rub);

  const fun = el('p', { className: 'sub' }, 'Just for fun. Luck does not move the market.');
  if (phone) {
    const top = el('div', { className: 'pocket-row' });
    count.title = 'Coins in your pocket';
    top.append(el('p', { className: 'lede' }, 'Rub the charm with your finger.'), count);
    picker.append(fun);
    page.append(top, stage, picker);
  } else {
    const hello = el('div', { className: 'hello' });
    const words = el('div');
    words.append(el('h1', {}, 'Good fortune'), el('p', {}, 'Rub the charm and the coins come out. Fill the luck bar for a fortune.'));
    hello.append(words);
    const purse = card({ title: 'Coins in your pocket' });
    purse.append(count, fun);
    const cols = el('div', { className: 'cols' });
    const side = el('div', { className: 'stack' });
    side.append(purse, picker);
    cols.append(stage, side);
    page.append(hello, cols);
  }
  root.replaceChildren(page);
  watchCards(root, animate);
}
