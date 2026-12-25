import { probeModel, discoverModels } from './protocols.js';
import { hhmm, sleep } from './util.js';

export const MAX_MODELS = 20;
export const UNAVAILABLE = new Set(['不可用（未確認）', '不可用（已確認）', '恢復中（指紋測試）']);

function modelRow(r, fingerprinted = false) {
  const row = { id: r.model, status: r.ok ? '可用' : '不可用', latencyMs: r.latencyMs, reason: r.ok ? null : r.reason };
  if (fingerprinted) row.fingerprint = true;
  return row;
}

const activeChecks = new WeakMap();

export function cancelSiteCheck(site) {
  activeChecks.get(site)?.abort();
}

async function resolveModels(site, signal) {
  let ids = Array.isArray(site.modelsConfig) && site.modelsConfig.length ? site.modelsConfig.slice() : null;
  if (!ids) {
    const found = await discoverModels(site, signal);
    if (found && found.length) ids = found;
    else if (Array.isArray(site.models) && site.models.length) ids = site.models.map((m) => m.id);
  }
  if (!ids || !ids.length) return [];
  return [...new Set(ids.map((s) => String(s).trim()).filter(Boolean))].slice(0, MAX_MODELS);
}

// Sequential per site, one request per model with a human gap, stop the sweep on 429.
async function probeAll(site, models, mode, signal) {
  const results = [];
  for (let i = 0; i < models.length; i++) {
    if (signal?.aborted) break;
    const r = await probeModel(site, models[i], mode, { signal });
    results.push(r);
    if (signal?.aborted || r.httpStatus === 429) break;
    if (i < models.length - 1) await sleep(900 + Math.random() * 1200);
  }
  return results;
}

function registerFailure(site, now, reason, events) {
  site.consecutiveFailures = (site.consecutiveFailures || 0) + 1;
  site.lastReason = reason;
  if (site.consecutiveFailures >= 2 && site.status !== '不可用（未確認）') {
    site.status = '不可用（未確認）';
    site.downSince = hhmm(now);
    site.lastChangedAt = now;
    events.push({ type: 'alert', site });
  }
}

export async function checkSite(site, save, signal) {
  const events = [];
  const now = Date.now();
  const prev = site.status || '未檢查';
  site.lastCheckedAt = now;

  if (UNAVAILABLE.has(prev)) {
    // Recovery path: run the model fingerprint test and list only the models that passed.
    const fallback = prev === '恢復中（指紋測試）' ? (site.ackedAt ? '不可用（已確認）' : '不可用（未確認）') : prev;
    site.status = '恢復中（指紋測試）';
    await save();
    const models = await resolveModels(site, signal);
    if (signal?.aborted) return events;
    if (!models.length) {
      site.status = fallback;
      site.consecutiveFailures = (site.consecutiveFailures || 0) + 1;
      site.lastReason = '無法取得模型清單';
      site.checkedAtLabel = hhmm(now);
      return events;
    }
    const results = await probeAll(site, models, 'fingerprint', signal);
    if (signal?.aborted) return events;
    const passed = results.filter((r) => r.ok);
    site.checkedAtLabel = hhmm(Date.now());
    site.fingerprint = { at: hhmm(Date.now()), passed: passed.length, total: results.length };
    if (passed.length) {
      site.models = passed.map((r) => modelRow(r, true));
      // Deep identity verification via dubias (hybrid), only for models that passed the canary.
      // Delegates to the reusable manual dubias helper (lib/dubias-manual).
      try {
        const manual = await import('./dubias-manual.js');
        if (signal?.aborted) return events;
        if (site.dubiasEnabled === false) {
          // Per-site toggle: strict gateways (e.g. KEY RUO) skip dubias.
          site.fingerprint.dubias = false;
          site.fingerprint.dubiasError = 'dubias 已關閉';
        } else if (manual.isDubiasBlocked(site)) {
          // 403/429 cooldown: skip dubias for 24h after a gateway rejection.
          site.fingerprint.dubias = false;
          site.fingerprint.dubiasError = 'dubias 已因閸道冷卻';
        } else {
          const dubiasResults = await manual.runManualDubiasForModels(site, passed.map((r) => r.model), { signal });
          if (signal?.aborted) return events;
          const byModel = new Map(dubiasResults.map((d) => [d.model, d]));
          for (const m of site.models) {
            const d = byModel.get(m.id);
            if (d) {
              m.dubias = {
                prediction: d.prediction,
                name: d.predictionName,
                family: d.familyPrediction,
                probability: d.probability,
                decision: d.decision,
                score: d.rankingScore,
                top: d.top,
                error: d.error,
              };
            }
          }
          site.fingerprint.dubias = true;
          site.fingerprint.dubiasModels = dubiasResults.length;
        }
      } catch (err) {
        site.fingerprint.dubias = false;
        site.fingerprint.dubiasError = String(err?.message || err).slice(0, 80);
      }
      site.status = '可用';
      site.consecutiveFailures = 0;
      site.lastReason = null;
      site.ackedAt = null;
      site.downSince = null;
      site.lastChangedAt = Date.now();
      const time = hhmm(Date.now());
      events.push({ type: 'recover', site, text: `${site.name} 已於 ${time} 可用` });
    } else {
      const last = results[results.length - 1];
      site.models = results.map((r) => modelRow(r, true));
      site.status = fallback;
      site.consecutiveFailures = (site.consecutiveFailures || 0) + 1;
      site.lastReason = last?.reason || '指紋測試失敗';
    }
    return events;
  }

  // Normal check for 可用 / 未檢查.
  const models = await resolveModels(site, signal);
  if (signal?.aborted) return events;
  if (!models.length) {
    site.checkedAtLabel = hhmm(now);
    registerFailure(site, now, '無法取得模型清單', events);
    return events;
  }
  const results = await probeAll(site, models, 'check', signal);
  if (signal?.aborted) return events;
  const passed = results.filter((r) => r.ok);
  site.checkedAtLabel = hhmm(now);
  if (passed.length) {
    site.models = results.map(modelRow);
    site.status = '可用';
    site.consecutiveFailures = 0;
    site.lastReason = null;
    site.downSince = null;
    site.ackedAt = null;
    if (prev !== '可用') site.lastChangedAt = now;
  } else {
    site.models = results.map(modelRow);
    const last = results[results.length - 1];
    const reason = results.length === 1 ? last?.reason : `全部模型失敗（${last?.reason || '無回應'}）`;
    registerFailure(site, now, reason, events);
  }
  return events;
}

export async function runCycle(state, save) {
  if (state.demo) return [];
  const events = [];
  state.announcements = (state.announcements || []).filter((a) => a.expiresAt > Date.now());
  for (const site of state.sites.slice()) {
    if (state.demo || site.paused || !state.sites.includes(site)) continue;
    const ctrl = new AbortController();
    activeChecks.set(site, ctrl);
    const draft = { ...site };
    try {
      const ev = await checkSite(draft, () => {
        if (ctrl.signal.aborted) return;
        site.status = draft.status;
        return save();
      }, ctrl.signal);
      if (!ctrl.signal.aborted && !state.demo && state.sites.includes(site)) {
        const { status, models, fingerprint, dubiasCooldownUntil, consecutiveFailures, lastReason,
          lastCheckedAt, checkedAtLabel, lastChangedAt, ackedAt, downSince } = draft;
        Object.assign(site, { status, models, fingerprint, dubiasCooldownUntil, consecutiveFailures, lastReason,
          lastCheckedAt, checkedAtLabel, lastChangedAt, ackedAt, downSince });
        events.push(...ev.map((event) => ({ ...event, site })));
        await save();
      }
    } finally {
      activeChecks.delete(site);
    }
    await sleep(600 + Math.random() * 900);
  }
  const now = Date.now();
  const minutes = Number(process.env.CHECK_INTERVAL_MINUTES || 15);
  state.lastCheckAt = now;
  state.nextCheckAt = state.sites.some((site) => !site.paused)
    ? now + Math.max(1, minutes) * 60000 + Math.floor(Math.random() * 120000)
    : null;
  await save();
  return events;
}

export function acknowledge(state, siteId, save) {
  const site = state.sites.find((s) => s.id === siteId);
  if (!site || site.paused) return false;
  if (site.status !== '不可用（未確認）') return false;
  site.status = '不可用（已確認）';
  site.ackedAt = hhmm(Date.now());
  site.lastChangedAt = Date.now();
  save();
  return true;
}
