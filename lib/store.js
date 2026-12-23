import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve(process.env.DATA_DIR || 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

function defaults() {
  return {
    version: 1,
    // A fresh install opens on the labelled demo dataset so the panel is never blank.
    demo: true,
    settings: { telegramToken: '', telegramChatId: '', telegramUpdateOffset: 0 },
    lastCheckAt: null,
    nextCheckAt: null,
    sites: [],
    announcements: [],
  };
}

export function loadState() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(STATE_FILE)) {
    const fresh = defaults();
    saveState(fresh);
    return fresh;
  }
  try {
    const raw = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    const base = defaults();
    return {
      ...base,
      ...raw,
      settings: { ...base.settings, ...(raw.settings || {}) },
      sites: Array.isArray(raw.sites) ? raw.sites : [],
      announcements: Array.isArray(raw.announcements) ? raw.announcements : [],
    };
  } catch {
    const backup = `${STATE_FILE}.corrupt-${Date.now()}`;
    try {
      fs.copyFileSync(STATE_FILE, backup);
    } catch {}
    const fresh = defaults();
    saveState(fresh);
    return fresh;
  }
}

export function saveState(state) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${STATE_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, STATE_FILE);
}
