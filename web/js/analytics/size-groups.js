import { formatNumber } from '../format.js';
import { addDays } from '../dates.js';

const MIN_TRADES = 4;
const FULL_QUARTILES = 20;
const MAX_MANUAL = 5;
const BAD_ORDER = 'Each boundary must be above the one before';

function roundTo500(x) {
  return Math.floor(x / 500 + 0.5) * 500;
}

function windowSizes(data, today) {
  const from = addDays(today, -365);
  return ((data && data.trades) || [])
    .filter(t => t.status === 'closed' && t.date_sold >= from && t.date_sold <= today)
    .filter(t => t.total_size !== '' && t.total_size != null)
    .map(t => Number(t.total_size))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
}

export function autoBoundaries(data, today) {
  const sorted = windowSizes(data, today);
  const n = sorted.length;
  if (n < MIN_TRADES) return { status: 'needs_more' };
  const picks = n >= FULL_QUARTILES
    ? [1, 2, 3].map(k => sorted[Math.floor((n * k) / 4)])
    : [sorted[Math.floor(n / 2)]];
  const boundaries = [];
  for (const v of picks) {
    const r = roundTo500(v);
    if (r > 0 && !boundaries.includes(r)) boundaries.push(r);
  }
  return { status: 'ok', boundaries };
}

export function groupIndex(size, boundaries) {
  const i = boundaries.findIndex(b => b > size);
  return i === -1 ? boundaries.length : i;
}

export function groupLabels(boundaries) {
  if (boundaries.length === 0) return ['All sizes'];
  const f = x => formatNumber(x, 0);
  const labels = [`Up to ${f(boundaries[0])}`];
  for (let i = 1; i < boundaries.length; i++) labels.push(`${f(boundaries[i - 1])} to ${f(boundaries[i])}`);
  labels.push(`Over ${f(boundaries[boundaries.length - 1])}`);
  return labels;
}

export function parseManual(text) {
  if (typeof text !== 'string' || !/^\d+(\.\d+)?(,\d+(\.\d+)?)*$/.test(text)) return null;
  const values = text.split(',').map(Number);
  if (values.length > MAX_MANUAL) return null;
  return validateBoundaries(values) === '' ? values : null;
}

export function sizeGroups(data, config, today) {
  const cfg = config || {};
  if (cfg.size_groups_mode === 'manual') {
    const boundaries = parseManual(cfg.size_groups_manual);
    if (boundaries) return { mode: 'manual', status: 'ok', boundaries, labels: groupLabels(boundaries) };
  }
  const auto = autoBoundaries(data, today);
  if (auto.status !== 'ok') return { mode: 'auto', status: auto.status, boundaries: [], labels: [] };
  return { mode: 'auto', status: 'ok', boundaries: auto.boundaries, labels: groupLabels(auto.boundaries) };
}

export function validateBoundaries(values) {
  if (!Array.isArray(values) || values.length === 0) return BAD_ORDER;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!Number.isFinite(v) || v <= 0) return BAD_ORDER;
    if (i > 0 && v <= values[i - 1]) return BAD_ORDER;
  }
  return '';
}
