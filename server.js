import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadState, saveState } from './lib/store.js';
import { FORMATS, DEFAULT_STREAM_IDLE_MS, STREAM_IDLE_MIN_MS, STREAM_IDLE_MAX_MS } from './lib/protocols.js';
import { runCycle, acknowledge, cancelSiteCheck } from './lib/checker.js';
import { createDemo } from './lib/demo.js';
import { createTelegram } from './lib/telegram.js';
import { hhmm, uid, parseModels } from './lib/util.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadDotEnv() {
  try {
    const text = fs.readFileSync(path.join(__dirname, '.env'), 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (!m || process.env[m[1]] !== undefined) continue;
      let value = m[2];
      if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
        value = value.slice(1, -1);
      }
      if (value) process.env[m[1]] = value;
    }
  } catch {
    // .env is optional.
  }
}
loadDotEnv();

const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const ACCESS_TOKEN = (process.env.ACCESS_TOKEN || '').trim();
const AUTH_ENABLED = ACCESS_TOKEN.length > 0;
const SESSION_COOKIE = 'obs_session';
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const ANNOUNCE_TTL_MS = 15 * 60 * 1000;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

const state = loadState();
let demo = createDemo();
let cycleRunning = false;
let checkAfterCycle = false;
let timer = null;

const save = async () => {
  saveState(state);
};

const telegram = createTelegram({
  getSettings: () => state.settings,
  saveSettings: () => saveState(state),
  onUpdate: async (u) => {
    if (u.type === 'ack') return acknowledge(state, u.siteId, () => saveState(state));
    return false;
  },
});

async function sendAlert(site) {
  const text = `「${site.name}」不可用（${site.lastReason || '檢查失敗'}）\n按下面的按鈕確認後，就不再通知。`;
  await telegram.sendMessage(text, {
    inline_keyboard: [[{ text: '確認不可用', callback_data: `ack:${site.id}` }]],
  });
}

async function sendRecover(ev) {
  state.announcements.push({
    id: uid(),
    siteId: ev.site.id,
    text: ev.text,
    at: Date.now(),
    expiresAt: Date.now() + ANNOUNCE_TTL_MS,
  });
  await save();
  await telegram.sendMessage(ev.text);
}

async function runNow() {
  if (cycleRunning || state.demo || !hasActiveSites()) return;
  cycleRunning = true;
  try {
    const events = await runCycle(state, save);
    for (const ev of events) {
      if (state.demo || ev.site.paused || !state.sites.includes(ev.site)) continue;
      if (ev.type === 'alert') await sendAlert(ev.site);
      else if (ev.type === 'recover') await sendRecover(ev);
    }
  } catch (err) {
    console.error('check cycle failed:', err?.message || err);
  } finally {
    cycleRunning = false;
    if (checkAfterCycle) {
      checkAfterCycle = false;
      state.nextCheckAt = hasActiveSites() && !state.demo ? Date.now() : null;
    }
    saveState(state);
  }
}

function hasActiveSites() {
  return state.sites.some((site) => !site.paused);
}

function armTimer(delay) {
  if (timer) clearTimeout(timer);
  timer = null;
  if (state.demo || !hasActiveSites()) return;
  timer = setTimeout(async () => {
    timer = null;
    await runNow();
    armTimer((state.nextCheckAt || Date.now() + 15 * 60000) - Date.now());
  }, Math.max(1000, delay));
}

function triggerNow() {
  if (timer) clearTimeout(timer);
  timer = null;
  if (state.demo) return;
  runNow().then(() => armTimer((state.nextCheckAt || Date.now() + 15 * 60000) - Date.now()));
}

function realState() {
  return {
    demo: false,
    checking: cycleRunning,
    lastCheckLabel: state.lastCheckAt ? hhmm(state.lastCheckAt) : null,
    nextCheckLabel: hasActiveSites() && state.nextCheckAt ? hhmm(state.nextCheckAt) : null,
    announcements: (state.announcements || [])
      .filter((a) => a.expiresAt > Date.now())
      .map((a) => ({ id: a.id, siteId: a.siteId, text: a.text, at: a.at })),
    settings: {
      hasTelegramToken: !!state.settings.telegramToken,
      telegramChatId: state.settings.telegramChatId || '',
    },
    sites: state.sites.map((s) => ({
      id: s.id,
      name: s.name,
      baseUrl: s.baseUrl,
      format: s.format,
      hasKey: !!s.apiKey,
      dubiasEnabled: s.dubiasEnabled !== false,
      streamIdleMs: Number(s.streamIdleMs) > 0 ? Number(s.streamIdleMs) : DEFAULT_STREAM_IDLE_MS,
      modelsConfig: s.modelsConfig || [],
      paused: s.paused === true,
      status: s.status || '未檢查',
      downSince: s.downSince || null,
      ackedAt: s.ackedAt || null,
      failureCount: s.consecutiveFailures || 0,
      checkedAtLabel: s.checkedAtLabel || (s.lastCheckedAt ? hhmm(s.lastCheckedAt) : null),
      lastReason: s.lastReason || null,
      models: (s.models || []).map((m) => ({
        id: m.id,
        status: m.status,
        latencyMs: m.latencyMs || 0,
        reason: m.reason || null,
      })),
    })),
  };
}

function currentState() {
  if (state.demo) {
    return {
      ...demo,
      authEnabled: AUTH_ENABLED,
      announcements: (demo.announcements || []).filter((a) => a.expiresAt > Date.now()),
    };
  }
  return { ...realState(), authEnabled: AUTH_ENABLED };
}

/* ---------- access protection ---------- */

const loginFails = new Map();

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function signSession(exp) {
  return crypto.createHmac('sha256', ACCESS_TOKEN).update(`obs-session:${exp}`).digest('hex');
}

function isSecureRequest(req) {
  return req.headers['x-forwarded-proto'] === 'https' || !!req.socket.encrypted;
}

function sessionCookie(req) {
  const exp = Date.now() + SESSION_MS;
  const value = `${exp}.${signSession(exp)}`;
  return `${SESSION_COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(SESSION_MS / 1000)}${isSecureRequest(req) ? '; Secure' : ''}`;
}

function clearSessionCookie(req) {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isSecureRequest(req) ? '; Secure' : ''}`;
}

function isAuthed(req) {
  if (!AUTH_ENABLED) return true;
  const header = req.headers.cookie || '';
  const match = header.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`));
  if (!match) return false;
  const raw = decodeURIComponent(match[1]);
  const dot = raw.indexOf('.');
  if (dot < 1) return false;
  const exp = Number(raw.slice(0, dot));
  if (!Number.isFinite(exp) || exp <= Date.now()) return false;
  return safeEqual(raw.slice(dot + 1), signSession(exp));
}

function loginBlocked(ip) {
  const entry = loginFails.get(ip);
  if (!entry) return false;
  if (entry.resetAt <= Date.now()) {
    loginFails.delete(ip);
    return false;
  }
  return entry.count >= 20;
}

function recordLoginFail(ip) {
  const now = Date.now();
  const entry = loginFails.get(ip);
  if (!entry || entry.resetAt <= now) loginFails.set(ip, { count: 1, resetAt: now + 10 * 60 * 1000 });
  else entry.count += 1;
}

async function handleLogin(req, res) {
  const ip = req.socket.remoteAddress || 'unknown';
  if (loginBlocked(ip)) return json(res, 429, { error: '嘗試次數太多，請 10 分鐘後再試' });
  const body = await readJson(req);
  if (body === null) return json(res, 400, { error: '請求格式錯誤' });
  if (!safeEqual(body.token ?? '', ACCESS_TOKEN)) {
    recordLoginFail(ip);
    return json(res, 401, { error: 'Token 不正確' });
  }
  loginFails.delete(ip);
  res.setHeader('set-cookie', sessionCookie(req));
  return json(res, 200, { ok: true });
}

function json(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readJson(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 100000) req.destroy();
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        const parsed = JSON.parse(raw);
        resolve(parsed && typeof parsed === 'object' ? parsed : {});
      } catch {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
}

function serveStatic(pathname, req, res) {
  const rel = pathname === '/' ? '/index.html' : pathname;
  const target = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!target.startsWith(PUBLIC_DIR + path.sep)) return json(res, 404, { error: 'Not found' });
  fs.readFile(target, (err, data) => {
    if (err) {
      if (rel !== '/index.html' && !path.extname(rel)) {
        return fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (err2, html) => {
          if (err2) return json(res, 404, { error: 'Not found' });
          res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-cache' });
          res.end(req.method === 'HEAD' ? undefined : html);
        });
      }
      return json(res, 404, { error: 'Not found' });
    }
    res.writeHead(200, {
      'content-type': MIME[path.extname(target)] || 'application/octet-stream',
      'cache-control': 'no-cache',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
}

function validateSite(body, existing) {
  const name = String(body.name ?? existing?.name ?? '').trim();
  if (!name || name.length > 40) return { error: '請填寫站台名稱（40 字以內）' };
  const baseUrl = String(body.baseUrl ?? existing?.baseUrl ?? '').trim();
  let parsed;
  try {
    parsed = new URL(baseUrl);
  } catch {
    return { error: 'Base URL 格式不正確' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { error: 'Base URL 需以 http:// 或 https:// 開頭' };
  }
  const format = String(body.format ?? existing?.format ?? '');
  if (!FORMATS[format]) return { error: '請選擇 API 格式' };
  let apiKey = existing?.apiKey || '';
  if (typeof body.apiKey === 'string' && body.apiKey.trim() !== '') apiKey = body.apiKey.trim();
  const modelsConfig = body.models !== undefined ? parseModels(body.models) : existing?.modelsConfig || [];
  const dubiasEnabled = body.dubiasEnabled !== undefined ? !!body.dubiasEnabled : (existing?.dubiasEnabled !== false);
  const rawIdle = body.streamIdleMs !== undefined
    ? Number(body.streamIdleMs)
    : Number(existing?.streamIdleMs ?? DEFAULT_STREAM_IDLE_MS);
  const streamIdleMs = Number.isFinite(rawIdle) && rawIdle > 0
    ? Math.min(Math.max(Math.round(rawIdle), STREAM_IDLE_MIN_MS), STREAM_IDLE_MAX_MS)
    : DEFAULT_STREAM_IDLE_MS;
  return { name, baseUrl, format, apiKey, modelsConfig, dubiasEnabled, streamIdleMs };
}

function exitDemo() {
  if (!state.demo) return;
  state.demo = false;
  saveState(state);
}

function demoAck(siteId) {
  const site = demo.sites.find((s) => s.id === siteId);
  if (!site || site.status !== '不可用（未確認）') return false;
  site.status = '不可用（已確認）';
  site.ackedAt = site.ackedAt || '14:31';
  site.downSince = null;
  return true;
}

async function routePost(pathname, query, body, res) {
  if (pathname === '/api/check') {
    if (query.get('wait') === '1') {
      await runNow();
      return json(res, 200, currentState());
    }
    triggerNow();
    return json(res, 202, { ok: true });
  }

  if (pathname === '/api/demo') {
    if (body.on) {
      demo = createDemo();
      state.demo = true;
      if (timer) clearTimeout(timer);
      timer = null;
      saveState(state);
    } else {
      state.demo = false;
      saveState(state);
      if (state.sites.length) triggerNow();
    }
    return json(res, 200, currentState());
  }

  if (pathname === '/api/settings') {
    if (typeof body.telegramToken === 'string' && body.telegramToken.trim()) {
      state.settings.telegramToken = body.telegramToken.trim();
    }
    if (body.clearTelegramToken) state.settings.telegramToken = '';
    if (typeof body.telegramChatId === 'string') {
      state.settings.telegramChatId = body.telegramChatId.trim();
    }
    saveState(state);
    telegram.restart();
    return json(res, 200, currentState());
  }

  if (pathname === '/api/sites') {
    const v = validateSite(body, null);
    if (v.error) return json(res, 400, { error: v.error });
    if (state.demo) exitDemo();
    state.sites.push({
      id: uid(),
      name: v.name,
      baseUrl: v.baseUrl,
      format: v.format,
      apiKey: v.apiKey,
      modelsConfig: v.modelsConfig,
      dubiasEnabled: v.dubiasEnabled !== false,
      streamIdleMs: v.streamIdleMs,
      status: '未檢查',
      models: [],
      consecutiveFailures: 0,
      downSince: null,
      ackedAt: null,
      lastReason: null,
      lastCheckedAt: null,
      checkedAtLabel: null,
      lastChangedAt: Date.now(),
      createdAt: Date.now(),
    });
    saveState(state);
    triggerNow();
    return json(res, 201, currentState());
  }

  const m = pathname.match(/^\/api\/sites\/([^/]+)(?:\/(ack|monitoring))?$/);
  if (m) {
    const id = decodeURIComponent(m[1]);
    if (m[2] === 'ack') {
      if (state.demo) {
        demoAck(id);
        return json(res, 200, currentState());
      }
      const ok = acknowledge(state, id, () => saveState(state));
      if (!ok) return json(res, 409, { error: '這個站台現在不需要確認', state: currentState() });
      return json(res, 200, currentState());
    }
    if (m[2] === 'monitoring' && state.demo) return json(res, 409, { error: '示範站台不會連網監控' });
    const site = state.sites.find((s) => s.id === id);
    if (!site) return json(res, 404, { error: '找不到這個站台' });
    if (m[2] === 'monitoring') {
      if (typeof body.paused !== 'boolean') return json(res, 400, { error: '請指定是否暫停監控' });
      const wasActive = hasActiveSites();
      site.paused = body.paused;
      if (site.paused) cancelSiteCheck(site);
      if (site.paused && site.status === '恢復中（指紋測試）') {
        site.status = site.ackedAt ? '不可用（已確認）' : '不可用（未確認）';
      }
      if (!hasActiveSites()) {
        if (timer) clearTimeout(timer);
        timer = null;
        state.nextCheckAt = null;
      }
      saveState(state);
      if (!wasActive && !site.paused) {
        if (cycleRunning) checkAfterCycle = true;
        else triggerNow();
      }
      return json(res, 200, currentState());
    }
    if (body.__method === 'DELETE' || m[2] === 'delete') {
      return deleteSite(id, res);
    }
    const v = validateSite(body, site);
    if (v.error) return json(res, 400, { error: v.error });
    const changed =
      site.baseUrl !== v.baseUrl ||
      site.format !== v.format ||
      site.apiKey !== v.apiKey ||
      JSON.stringify(site.modelsConfig) !== JSON.stringify(v.modelsConfig) ||
      v.dubiasEnabled !== (site.dubiasEnabled !== false) ||
      v.streamIdleMs !== (Number(site.streamIdleMs) || DEFAULT_STREAM_IDLE_MS);
    site.name = v.name;
    site.baseUrl = v.baseUrl;
    site.format = v.format;
    site.apiKey = v.apiKey;
    site.modelsConfig = v.modelsConfig;
    site.dubiasEnabled = v.dubiasEnabled;
    site.streamIdleMs = v.streamIdleMs;
    if (changed) {
      site.status = '未檢查';
      site.models = [];
      site.consecutiveFailures = 0;
      site.downSince = null;
      site.ackedAt = null;
      site.lastReason = null;
      site.checkedAtLabel = null;
      site.lastCheckedAt = null;
    }
    saveState(state);
    if (changed && !site.paused) triggerNow();
    return json(res, 200, currentState());
  }

  return json(res, 404, { error: '找不到這個 API' });
}

function deleteSite(id, res) {
  const idx = state.sites.findIndex((s) => s.id === id);
  if (idx < 0) return json(res, 404, { error: '找不到這個站台' });
  state.sites.splice(idx, 1);
  state.announcements = (state.announcements || []).filter((a) => a.siteId !== id);
  saveState(state);
  return json(res, 200, currentState());
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (AUTH_ENABLED) {
      if (req.method === 'POST' && url.pathname === '/api/login') return await handleLogin(req, res);
      if (req.method === 'POST' && url.pathname === '/api/logout') {
        res.setHeader('set-cookie', clearSessionCookie(req));
        return json(res, 200, { ok: true });
      }
      const isLoginPage = url.pathname === '/login' || url.pathname === '/login.html';
      if (!isAuthed(req)) {
        if ((req.method === 'GET' || req.method === 'HEAD') && isLoginPage) {
          return serveStatic('/login.html', req, res);
        }
        if (url.pathname.startsWith('/api/')) {
          return json(res, 401, { error: '請先登入' });
        }
        const next = encodeURIComponent(url.pathname + url.search);
        res.writeHead(302, { location: `/login?next=${next}`, 'cache-control': 'no-store' });
        res.end();
        return;
      }
      if ((req.method === 'GET' || req.method === 'HEAD') && isLoginPage) {
        res.writeHead(302, { location: '/', 'cache-control': 'no-store' });
        res.end();
        return;
      }
    }
    if (req.method === 'GET' && url.pathname === '/api/state') {
      return json(res, 200, currentState());
    }
    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      const body = await readJson(req);
      if (body === null) return json(res, 400, { error: '請求格式錯誤' });
      return await routePost(url.pathname, url.searchParams, body, res);
    }
    if (req.method === 'DELETE' || req.method === 'PUT') {
      const m = url.pathname.match(/^\/api\/sites\/([^/]+)$/);
      if (m && req.method === 'DELETE') {
        if (state.demo) return json(res, 409, { error: '示範資料不能刪除' });
        return deleteSite(decodeURIComponent(m[1]), res);
      }
      if (m && req.method === 'PUT') {
        const body = await readJson(req);
        if (body === null) return json(res, 400, { error: '請求格式錯誤' });
        return routePost(url.pathname, url.searchParams, body, res);
      }
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      let pathname = url.pathname;
      if (pathname === '/help' || pathname === '/telegram') pathname = '/help.html';
      return serveStatic(pathname, req, res);
    }
    return json(res, 405, { error: '不允許的方法' });
  } catch (err) {
    console.error('request failed:', err?.message || err);
    if (!res.headersSent) json(res, 500, { error: '伺服器錯誤' });
  }
});

telegram.restart();

if (!state.demo && state.sites.length) {
  if (!state.nextCheckAt || state.nextCheckAt <= Date.now()) triggerNow();
  else armTimer(state.nextCheckAt - Date.now());
}

server.listen(PORT, HOST, () => {
  console.log(`公益站觀測 started: http://${HOST}:${PORT}`);
  console.log(AUTH_ENABLED ? '存取保護：已啟用（ACCESS_TOKEN）' : '存取保護：未啟用（未設定 ACCESS_TOKEN）');
});
