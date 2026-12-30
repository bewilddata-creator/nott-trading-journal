// Gold coins on one canvas over the whole window: the Good fortune page, a burst from a button,
// and on the laptop an optional trail behind the cursor. Drawing copied from the mock-ups.
import { isPhone } from './layout.js';
import { reducedMotion } from './motion.js';

const MAX_COINS = 260;
const TRAIL_STEP = 28; // px travelled per trail coin

let canvas = null;
let ctx = null;
let list = [];
let running = false;
let prev = 0;
let trail = false;
let watching = false;
let last = null;

function size() {
  const d = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = window.innerWidth * d;
  canvas.height = window.innerHeight * d;
  ctx.setTransform(d, 0, 0, d, 0, 0);
}

// On <body>, outside #app: it stays through page changes.
function ready() {
  if (canvas) return;
  canvas = document.createElement('canvas');
  canvas.id = 'coins';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.append(canvas);
  ctx = canvas.getContext('2d');
  size();
  window.addEventListener('resize', size);
}

export function spawn(x, y, o = {}) {
  if (reducedMotion()) return;
  ready();
  if (list.length > MAX_COINS) list.shift();
  list.push({
    x, y,
    vx: o.vx ?? (Math.random() - 0.5) * 1.6,
    vy: o.vy ?? -1.2 - Math.random() * 1.8,
    r: o.r ?? 5.5 + Math.random() * 4,
    a: Math.random() * 6.3,
    spin: 0.16 + Math.random() * 0.16,
    tilt: (Math.random() - 0.5) * 0.7,
    life: 1,
    fade: o.fade ?? 0.012 + Math.random() * 0.008,
  });
  if (running) return;
  running = true;
  prev = performance.now();
  requestAnimationFrame(frame);
}

// n coins thrown up from the top edge of a box (getBoundingClientRect), e.g. a Save button.
export function burst(rect, n) {
  for (let i = 0; i < n; i++) {
    spawn(rect.left + rect.width / 2 + (Math.random() - 0.5) * 80, rect.top, {
      vx: (Math.random() - 0.5) * 9,
      vy: -7 - Math.random() * 8,
      r: 6 + Math.random() * 5,
      fade: 0.01,
    });
  }
}

function move(ev) {
  if (!trail || isPhone()) return;
  if (!last) {
    last = { x: ev.clientX, y: ev.clientY };
    return;
  }
  if (Math.hypot(ev.clientX - last.x, ev.clientY - last.y) < TRAIL_STEP) return;
  last = { x: ev.clientX, y: ev.clientY };
  spawn(ev.clientX, ev.clientY);
}

export function setTrail(on) {
  trail = !!on;
  last = null;
  if (trail && !watching) {
    watching = true;
    window.addEventListener('pointermove', move, { passive: true });
  }
}

export const trailOn = () => trail;

function frame(now) {
  const dt = Math.max(0, Math.min(2.5, (now - prev) / 16.7));
  prev = now;
  const height = window.innerHeight;
  ctx.clearRect(0, 0, window.innerWidth, height);
  list = list.filter((c) => c.life > 0 && c.y < height + 30);
  for (const c of list) {
    c.vy += 0.18 * dt;
    c.x += c.vx * dt;
    c.y += c.vy * dt;
    c.a += c.spin * dt;
    c.life -= c.fade * dt;
    const k = Math.cos(c.a);
    const w = Math.max(0.14, Math.abs(k)) * c.r;
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(c.tilt);
    ctx.globalAlpha = Math.max(0, Math.min(1, c.life * 2.2));
    const g = ctx.createLinearGradient(-w, -c.r, w, c.r);
    g.addColorStop(0, '#FFF0B0');
    g.addColorStop(0.45, '#F2C14E');
    g.addColorStop(1, '#C48E26');
    ctx.beginPath();
    ctx.ellipse(0, 0, w, c.r, 0, 0, 6.3);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#B07E1E';
    ctx.stroke();
    if (Math.abs(k) > 0.4) {
      ctx.beginPath();
      ctx.ellipse(0, 0, w * 0.6, c.r * 0.6, 0, 0, 6.3);
      ctx.strokeStyle = 'rgba(255,255,255,.7)';
      ctx.stroke();
    }
    ctx.restore();
  }
  if (list.length) {
    requestAnimationFrame(frame);
  } else {
    running = false;
    ctx.clearRect(0, 0, window.innerWidth, height);
  }
}
