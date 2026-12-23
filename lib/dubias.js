// Local-only wrapper around the dubias SDK (lmfpd-sdk, installed in node_modules).
// Used as the "deep" half of the hybrid fingerprint: the canary test stays the
// fast gate; this runs only on the recovery path for models that passed it.
import { loadDetector } from 'lmfpd-sdk';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const CACHE_FILE = path.join(ROOT, 'data', 'lmfpd-cache.bin');

let detectorPromise = null;

function apiForFormat(format) {
  if (format === 'anthropic-messages') return 'messages';
  if (format === 'openai-responses') return 'responses';
  return 'chat_completions';
}

async function getDetector() {
  if (detectorPromise) return detectorPromise;
  detectorPromise = loadDetector({ cache: CACHE_FILE }).catch((err) => {
    detectorPromise = null;
    throw err;
  });
  return detectorPromise;
}

export async function runDubias(site, model, { signal } = {}) {
  const out = {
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
  try {
    const detector = await getDetector();
    const res = await detector.detect(
      {
        baseUrl: String(site.baseUrl || '').trim().replace(/\/+$/, ''),
        apiKey: site.apiKey || '',
        model,
        api: apiForFormat(site.format),
        stream: true,
        count: 3,
        parallel: 3,
        timeout: 60,
      },
      { signal }
    );
    if (res?.error) {
      out.error = String(res.error).slice(0, 120);
      return out;
    }
    const a = res?.analysis;
    if (!a) {
      out.error = '無分析結果';
      return out;
    }
    out.prediction = a.prediction || null;
    out.predictionName = a.prediction_name || null;
    out.familyPrediction = a.family_prediction || null;
    out.familyName = a.family_prediction_name || null;
    out.probability = typeof a.probability === 'number' ? a.probability : null;
    out.decision = a.decision || null;
    out.rankingScore = typeof a.ranking_score === 'number' ? a.ranking_score : null;
    if (Array.isArray(a.results)) {
      out.top = a.results.slice(0, 3).map((r) => ({
        model: r.model,
        name: r.display_name,
        score: r.score,
        probability: r.probability,
      }));
    }
    return out;
  } catch (err) {
    out.error = String(err?.message || err).slice(0, 120);
    detectorPromise = null;
    return out;
  }
}

export async function runDubiasForModels(site, models, { maxModels = 3, perModelTimeoutMs = 90000 } = {}) {
  const out = [];
  const list = Array.isArray(models) ? models.slice(0, maxModels) : [];
  for (const m of list) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), perModelTimeoutMs);
    try {
      out.push(await runDubias(site, m, { signal: ctrl.signal }));
    } finally {
      clearTimeout(timer);
    }
  }
  return out;
}
