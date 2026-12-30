// Good fortune: the words, the rub sums and the "coins follow the cursor" choice. No DOM here.

const PREF = 'tj.coins';
const PER_COIN = 16; // px of rubbing

export const CHARMS = { cat: 'Lucky cat', ingot: 'Gold ingot', bag: 'Money bag' };

export const FORTUNES = [
  'Patience pays. Wait for your setup.',
  'Small losses, long life.',
  'A plan made in calm beats an idea made in a rush.',
  'Take the win you planned, not the one you hoped for.',
  'No trade is also a position.',
  'Cut it early, sleep well.',
  'When unsure, size small.',
  'A good grade matters more than a green day.',
  'The market opens again tomorrow. So can you.',
];

// Off unless switched on. A browser that refuses storage leaves it off.
export function readTrailPref(storage) {
  try {
    return storage.getItem(PREF) === '1';
  } catch {
    return false;
  }
}

export function writeTrailPref(storage, on) {
  try {
    storage.setItem(PREF, on ? '1' : '0');
  } catch {
    // Not kept for next time; the switch still works now.
  }
}

// One pointer move of `dist` px; perLuck px of rubbing fill the bar.
export function rubStep({ luck, carry }, dist, perLuck) {
  let left = carry + dist;
  let coins = 0;
  while (left > PER_COIN) {
    left -= PER_COIN;
    coins += 1;
  }
  const filled = luck + dist / perLuck;
  const jackpot = filled >= 1;
  return { luck: jackpot ? 0 : filled, carry: left, coins, jackpot };
}
