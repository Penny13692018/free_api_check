import crypto from 'node:crypto';

export function hhmm(ts) {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function uid() {
  return crypto.randomBytes(6).toString('hex');
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function parseModels(input) {
  if (Array.isArray(input)) {
    return [...new Set(input.map((m) => String(m).trim()).filter(Boolean))];
  }
  const raw = String(input ?? '').replace(/\r?\n/g, ',');
  return [...new Set(raw.split(',').map((m) => m.trim()).filter(Boolean))];
}
