// Reusable helper for the "manual" dubias flow: uses the SDK's generateChallenges()
// and analyze() (so lib/dubias.js stays on the original SDK detect()), but sends
// each challenge through our coding-agent request path (probeModel) so strict
// gateways do not flag it as an IQ-test / data-distillation bot.
import { generateChallenges, loadDetector, parseNumbers } from 'lmfpd-sdk';
import { probeModel } from './protocols.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const CACHE_FILE = path.join(ROOT, 'data', 'lmfpd-cache.bin');

// 收到 403/429 後暫時冷卻（24 小時），避免持續撞閘道。
export const DUBIAS_COOLDOWN_MS = 24 * 60 * 60 * 1000;

let detectorPromise = null;

async function getDetector() {
  if (detectorPromise) return detectorPromise;
  detectorPromise = loadDetector({ cache: CACHE_FILE }).catch((err) => {
    detectorPromise = null;
    throw err;
  });
  return detectorPromise;
}

export function isDubiasBlocked(site) {
  return !!(site && site.dubiasCooldownUntil && site.dubiasCooldownUntil > Date.now());
}

function blockDubias(site) {
  if (site) site.dubiasCooldownUntil = Date.now() + DUBIAS_COOLDOWN_MS;
}

function minNumbers(expectedCount) {
  return Math.max(80, Math.ceil((expectedCount || 0) * 0.55));
}

function emptyResult(model) {
  return {
    model,
    prediction: null,
    predictionName: null,
    familyPrediction: null,
    familyName: null,
    probability: null,
    decision: null,
    rankingScore: null,
    top: [],
    error: null,
  };
}

export async function runManualDubias(site, model, { signal } = {}) {
  const out = emptyResult(model);
  try {
    const detector = await getDetector();
    const outputs = [];
    let sent = 0;
    // Cap the total number of challenge requests per model: at most 5.
    // Invalid / refused replies do not count toward the 3 required outputs.
    const MAX_REQUESTS = 5;
    while (outputs.length < 3 && sent < MAX_REQUESTS) {
      if (signal?.aborted) {
        out.error = '已取消';
        return out;
      }
      const batch = generateChallenges(1);
      const ch = batch[0];
      if (!ch) break;
      if (signal?.aborted) {
        out.error = '已取消';
        return out;
      }
      // Send through the coding-agent request path (tool schema + client
      // headers + prompt override), and forward the abort signal.
      const r = await probeModel(site, model, 'check', {
        prompt: ch.prompt,
        timeoutMs: 120000,
        fullText: true,
        signal,
      });
      // Stop immediately on gateway rejections: 403 / 429.
      if (r && (r.httpStatus === 403 || r.httpStatus === 429)) {
        blockDubias(site);
        out.error = `HTTP ${r.httpStatus}（閸道拒絕，已啟用冷卻 ${Math.round(DUBIAS_COOLDOWN_MS / 3600000)} 小時）`;
        return out;
      }
      // Validate the reply: request must succeed and contain enough integers.
      if (r && r.ok && typeof r.text === 'string') {
        const nums = parseNumbers(r.text);
        if (nums.length >= minNumbers(ch.expected_count)) {
          outputs.push({ text: r.text, expected_count: ch.expected_count });
        }
      }
      sent++;
      if (signal?.aborted) {
        out.error = '已取消';
        return out;
      }
      await new Promise((res) => setTimeout(res, 1500 + Math.random() * 1500));
    }
    if (!outputs.length) {
      out.error = '所有挑戰請求失敗';
      return out;
    }
    const analysis = detector.analyze(outputs, { strict: false });
    if (analysis) {
      out.decision = analysis.decision || null;
      out.prediction = analysis.prediction || null;
      out.predictionName = analysis.prediction_name || null;
      out.familyPrediction = analysis.family_prediction || null;
      out.familyName = analysis.family_prediction_name || null;
      out.probability = typeof analysis.probability === 'number' ? analysis.probability : null;
      out.rankingScore = typeof analysis.ranking_score === 'number' ? analysis.ranking_score : null;
      if (Array.isArray(analysis.results)) {
        out.top = analysis.results.slice(0, 3).map((x) => ({
          model: x.model,
          name: x.display_name,
          score: x.score,
          probability: x.probability,
        }));
      }
    } else {
      out.error = '無分析結果';
    }
    return out;
  } catch (err) {
    out.error = String(err?.message || err).slice(0, 120);
    return out;
  }
}

export async function runManualDubiasForModels(site, models, { maxModels = 3, perModelTimeoutMs = 90000 } = {}) {
  const out = [];
  const list = Array.isArray(models) ? models.slice(0, maxModels) : [];
  for (const m of list) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), perModelTimeoutMs);
    try {
      out.push(await runManualDubias(site, m, { signal: ctrl.signal }));
    } finally {
      clearTimeout(timer);
    }
  }
  return out;
}
