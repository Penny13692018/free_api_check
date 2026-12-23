import crypto from 'node:crypto';

export function hhmm(ts) {
  const tz = process.env.TIMEZONE || process.env.DISPLAY_TZ || 'Asia/Taipei';
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(new Date(ts));
    const h = parts.find((p) => p.type === 'hour')?.value ?? '00';
    const m = parts.find((p) => p.type === 'minute')?.value ?? '00';
    return `${h}:${m}`;
  } catch {
    const d = new Date(ts);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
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
