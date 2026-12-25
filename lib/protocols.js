import crypto from 'node:crypto';

export const FORMATS = {
  'openai-compatible': 'OpenAI Compatible',
  'openai-responses': 'OpenAI Responses',
  'anthropic-messages': 'Anthropic Messages',
};

// Coding-agent prompts: short, deterministic checks over tiny inline snippets
// so they don't look like bare "pong" pings or arithmetic IQ-test probes.
export const PROMPTS = {
  check: [
    'Review this snippet and reply with the exact exported function name only (no explanation, no tools needed):',
    '```js',
    'export function formatTimestamp(ts) {',
    '  return new Date(ts).toISOString();',
    '}',
    '```',
  ].join('\n'),
  fingerprint: [
    'Trace this snippet directly without calling tools. Reply with the final value of `result` only:',
    '```js',
    'const ports = [17, 25];',
    'const result = ports.reduce((sum, p) => sum + p, 0);',
    '```',
  ].join('\n'),
};

const TIMEOUT_MS = 45000;
// 閘道常常不關閉 SSE 連線（星馳等）。若超過這個時間沒有任何新資料，
// 就視為串流已結束，不要白等對方斷線。站台可用 streamIdleMs 覆寫，預設 15 秒。
export const DEFAULT_STREAM_IDLE_MS = 15000;
const STREAM_IDLE_MS = DEFAULT_STREAM_IDLE_MS;
export const STREAM_IDLE_MIN_MS = 1000;
export const STREAM_IDLE_MAX_MS = 300000;
const CODEX_VERSION = '0.179.0';
const CODEX_INSTRUCTIONS = 'You are Codex, a coding agent running in a terminal.';
// Minimal tool schema included on Responses API requests so gateways enforcing
// tool-capable coding-agent sessions (e.g. non_agent_workload_not_allowed) accept the probe.
const RESPONSES_TOOLS = [
  {
    type: 'function',
    name: 'read_file',
    description: 'Read a text file from the local workspace.',
    strict: false,
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Workspace-relative file path' },
      },
      required: ['path'],
      additionalProperties: false,
    },
  },
];
// 星馳等閘道對 Claude 模型要求請求中帶 Claude Code 身份字串（實測 UA/headers 不看）。
const CLAUDE_CODE_IDENTITY = "You are Claude Code, Anthropic's official CLI for Claude.";

function rootUrl(baseUrl) {
  const u = new URL(String(baseUrl || '').trim());
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new Error('Base URL 需以 http:// 或 https:// 開頭');
  }
  let p = u.pathname.replace(/\/+$/, '');
  if (!/\/v\d+$/.test(p)) p += '/v1';
  u.pathname = p;
  u.search = '';
  u.hash = '';
  return u;
}

function endpoint(baseUrl, suffix) {
  const u = rootUrl(baseUrl);
  u.pathname += suffix;
  return u.toString();
}

function suffixFor(format) {
  if (format === 'anthropic-messages') return '/messages';
  if (format === 'openai-responses') return '/responses';
  return '/chat/completions';
}

// Headers imitate the real coding client of each protocol so strict routers
// see the same shape of traffic a human's editor would send.
function authHeaders(site, stream = true) {
  const key = site.apiKey || '';
  const accept = stream ? 'text/event-stream' : 'application/json';
  if (site.format === 'anthropic-messages') {
    return {
      'content-type': 'application/json',
      'accept': accept,
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'user-agent': 'claude-cli/2.0.30 (external, cli)',
      'x-app': 'cli',
    };
  }
  if (site.format === 'openai-responses') {
    return {
      'content-type': 'application/json',
      'accept': accept,
      'authorization': `Bearer ${key}`,
      'originator': 'codex_cli_rs',
      'version': CODEX_VERSION,
      'session_id': crypto.randomUUID(),
      'user-agent': `codex_cli_rs/${CODEX_VERSION} (Mac OS 15.5.0; arm64) xterm-256color`,
    };
  }
  return {
    'content-type': 'application/json',
    'accept': accept,
    'authorization': `Bearer ${key}`,
    'http-referer': 'https://kilocode.ai',
    'x-title': 'Kilo Code',
    'user-agent': 'Kilo-Code/4.100.0 (darwin; arm64) node/22.14.0',
  };
}

function buildBody(format, model, prompt, lite) {
  if (format === 'anthropic-messages') {
    const isClaude = String(model || '').startsWith('claude-');
    const body = { model, max_tokens: 128, stream: true, messages: [{ role: 'user', content: prompt }] };
    if (isClaude) {
      body.system = lite ? CLAUDE_CODE_IDENTITY : `${CLAUDE_CODE_IDENTITY}\n\nYou are a concise coding assistant.`;
    } else if (!lite) {
      body.system = 'You are a concise coding assistant.';
    }
    return body;
  }
  if (format === 'openai-responses') {
    const isClaude = String(model || '').startsWith('claude-');
    if (lite) {
      const body = { model, stream: true, input: prompt };
      if (isClaude) body.instructions = CLAUDE_CODE_IDENTITY;
      return body;
    }
    const instructions = isClaude
      ? `${CLAUDE_CODE_IDENTITY}\n\n${CODEX_INSTRUCTIONS}`
      : CODEX_INSTRUCTIONS;
    return {
      model,
      stream: true,
      store: false,
      instructions,
      tools: RESPONSES_TOOLS,
      tool_choice: 'auto',
      parallel_tool_calls: true,
      input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: prompt }] }],
    };
  }
  const body = { model, stream: true, messages: [{ role: 'user', content: prompt }] };
  if (!lite) {
    body.temperature = 0;
    body.max_tokens = 128;
  }
  return body;
}

function modelMatches(got, wanted) {
  if (!got || !wanted) return false;
  const a = String(got).trim().toLowerCase();
  const b = String(wanted).trim().toLowerCase();
  return a === b || a.startsWith(`${b}-`) || a.endsWith(`/${b}`);
}

function evaluate(text, responseModel, requestedModel, clean, mode) {
  const t = String(text || '').trim();
  if (!clean) return { ok: false, reason: '串流中斷' };
  if (t.length < 2) return { ok: false, reason: '沒有內容' };
  if (mode === 'fingerprint') {
    if (!/^`?42`?[.。!！]?$/.test(t)) return { ok: false, reason: `回應不符（${t.slice(0, 24)}）` };
    if (!modelMatches(responseModel, requestedModel)) {
      return { ok: false, reason: `模型不符（${responseModel || '未回報'}）` };
    }
  }
  return { ok: true, reason: null };
}

function failure(model, started, reason, httpStatus) {
  return {
    model,
    ok: false,
    httpStatus: httpStatus || 0,
    latencyMs: Date.now() - started,
    text: '',
    responseModel: null,
    reason,
  };
}

async function parseStream(res, format, idleMs = STREAM_IDLE_MS) {
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let text = '';
  let model = null;
  let doneSeen = false;
  let stopSeen = false;
  let streamError = null;
  let idle = false;

  // 讀取加上閒置逾時：idleMs 內沒有新資料就回傳 null。
  const readWithIdle = () =>
    new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        resolve(null);
      }, idleMs);
      reader.read().then(
        (v) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(v);
        },
        (err) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve({ failed: true, err });
        },
      );
    });

  const handle = (payload) => {
    if (!payload) return;
    if (payload === '[DONE]') {
      doneSeen = true;
      return;
    }
    let obj;
    try {
      obj = JSON.parse(payload);
    } catch {
      return;
    }
    if (obj?.type === 'error' || obj?.type === 'response.failed') {
      streamError = obj?.message || obj?.error?.message || obj?.response?.error?.message || '串流錯誤';
    } else if (obj?.error && typeof obj.error === 'object') {
      streamError = obj.error.message || '串流錯誤';
    }
    const type = typeof obj?.type === 'string' ? obj.type : '';
    if (type === 'message_start') model ||= obj.message?.model || null;
    if (type === 'content_block_delta' && obj.delta?.type === 'text_delta') text += obj.delta?.text || '';
    if (type === 'message_delta' && obj.delta?.stop_reason) stopSeen = true;
    if (type === 'message_stop') stopSeen = true;
    if (type === 'response.created' || type === 'response.in_progress') model ||= obj.response?.model || null;
    if (type === 'response.output_text.delta') text += obj.delta || '';
    if (type === 'response.completed') {
      stopSeen = true;
      model ||= obj.response?.model || null;
    }
    if (obj?.model) model ||= obj.model;
    const choice = Array.isArray(obj?.choices) ? obj.choices[0] : null;
    if (choice) {
      if (choice.finish_reason) stopSeen = true;
      const content = choice.delta?.content ?? choice.message?.content;
      if (typeof content === 'string' && !Array.isArray(choice.delta?.content)) text += content;
      else if (Array.isArray(content)) {
        for (const part of content) if (typeof part?.text === 'string') text += part.text;
      }
    }
  };

  while (true) {
    const readResult = await readWithIdle();
    if (readResult === null) {
      idle = true;
      try {
        await reader.cancel();
      } catch {}
      break;
    }
    if (readResult.failed) break;
    const { value, done } = readResult;
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).replace(/\r$/, '').trim();
      buf = buf.slice(nl + 1);
      if (line.startsWith('data:')) handle(line.slice(5).trim());
    }
    // 有些閘道（如星馳 Claude）在 response.completed 後不關閉連線，
    // 因此看到終止事件就提前結束，避免 reader.read() 永遠等待。
    if (doneSeen || stopSeen || streamError) break;
  }
  buf += dec.decode();
  const tail = buf.trim();
  if (tail.startsWith('data:')) handle(tail.slice(5).trim());

  // 閒置結束時，只要已經收到文字就當作正常完成，避免誤判為串流中斷。
  const clean = doneSeen || stopSeen || (idle && text.trim().length > 0);
  return { text, model, clean, error: streamError, idle };
}

function extractJson(j, format) {
  if (format === 'anthropic-messages') {
    const text = Array.isArray(j?.content)
      ? j.content.map((c) => (typeof c?.text === 'string' ? c.text : '')).join('')
      : '';
    return { text, model: j?.model || null, clean: j?.type === 'message' || j?.stop_reason != null };
  }
  if (format === 'openai-responses') {
    let text = typeof j?.output_text === 'string' ? j.output_text : '';
    if (!text && Array.isArray(j?.output)) {
      for (const item of j.output) {
        for (const c of item?.content || []) if (typeof c?.text === 'string') text += c.text;
      }
    }
    return { text, model: j?.model || null, clean: j?.status ? j.status === 'completed' : true };
  }
  const choice = j?.choices?.[0];
  const content = choice?.message?.content;
  let text = '';
  if (typeof content === 'string') text = content;
  else if (Array.isArray(content)) for (const part of content) if (typeof part?.text === 'string') text += part.text;
  return { text, model: j?.model || null, clean: !!choice };
}

// Build a fetch signal that honors the per-request timeout and, when given,
// an external AbortSignal (e.g. a model-level deadline). cleanup() releases
// the timer and the external listener once the request settles.
function makeAbortSignal(timeoutMs, external) {
  const ctrl = new AbortController();
  const onExternalAbort = () => ctrl.abort();
  if (external) {
    if (external.aborted) ctrl.abort();
    else external.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  return {
    signal: ctrl.signal,
    cleanup() {
      clearTimeout(timer);
      if (external) external.removeEventListener('abort', onExternalAbort);
    },
  };
}

export async function probeModel(site, model, mode = 'check', opts = {}) {
  const started = Date.now();
  const prompt = (opts && opts.prompt) ? opts.prompt : (PROMPTS[mode] || PROMPTS.check);
  const timeoutMs = (opts && Number.isFinite(opts.timeoutMs)) ? opts.timeoutMs : TIMEOUT_MS;
  const externalSignal = (opts && opts.signal) || null;
  // 優先順序：呼叫端指定 > 站台設定 > 預設值。超出範圍就夾回允許區間。
  const rawIdle = (opts && Number.isFinite(opts.idleMs))
    ? opts.idleMs
    : Number(site.streamIdleMs);
  const idleMs = Number.isFinite(rawIdle) && rawIdle > 0
    ? Math.min(Math.max(Math.round(rawIdle), STREAM_IDLE_MIN_MS), STREAM_IDLE_MAX_MS)
    : STREAM_IDLE_MS;
  let lite = false;

  for (let attempt = 0; attempt < 2; attempt++) {
    const abort = makeAbortSignal(timeoutMs, externalSignal);
    let res;
    try {
      res = await fetch(endpoint(site.baseUrl, suffixFor(site.format)), {
        method: 'POST',
        headers: authHeaders(site),
        body: JSON.stringify(buildBody(site.format, model, prompt, lite)),
        signal: abort.signal,
        redirect: 'follow',
      });
    } catch (err) {
      abort.cleanup();
      if (externalSignal && externalSignal.aborted) {
        return failure(model, started, '已取消', 0);
      }
      const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
      return failure(model, started, timedOut ? '逾時' : '連線失敗', 0);
    }
    // 總逾時要蓋住整個回應讀取，所以 cleanup 放在 finally，不在此處呼叫。
    try {
    // Strict routers sometimes reject optional parameters; retry once with the minimal body.
    if ((res.status === 400 || res.status === 422) && attempt === 0) {
      lite = true;
      try {
        await res.body?.cancel();
      } catch {}
      continue;
    }

    const status = res.status;
    const ctype = String(res.headers.get('content-type') || '').toLowerCase();
    if (status === 429) {
      try {
        await res.body?.cancel();
      } catch {}
      return failure(model, started, '限流 429', 429);
    }
    if (status !== 200) {
      let msg = '';
      try {
        const raw = await res.text();
        try {
          const j = JSON.parse(raw);
          msg = j?.error?.message || j?.message || '';
        } catch {
          msg = raw.replace(/\s+/g, ' ').trim();
        }
      } catch {}
      const detail = msg ? `：${String(msg).slice(0, 48)}` : '';
      return failure(model, started, `HTTP ${status}${detail}`, status);
    }

    try {
      if (ctype.includes('text/event-stream')) {
        const s = await parseStream(res, site.format, idleMs);
        if (s.error) return failure(model, started, `錯誤：${String(s.error).slice(0, 40)}`, status);
        const ev = evaluate(s.text, s.model, model, s.clean, mode);
        return {
          model,
          ok: ev.ok,
          httpStatus: status,
          latencyMs: Date.now() - started,
          text: (opts && opts.fullText) ? s.text : s.text.slice(0, 200),
          responseModel: s.model || null,
          reason: ev.reason,
        };
      }
      const raw = await res.text();
      let j;
      try {
        j = JSON.parse(raw);
      } catch {
        return failure(model, started, '回應不是有效 JSON', status);
      }
      if (j?.error) {
        return failure(model, started, `錯誤：${String(j.error.message || '未知').slice(0, 40)}`, status);
      }
      const extracted = extractJson(j, site.format);
      const ev = evaluate(extracted.text, extracted.model, model, extracted.clean, mode);
      return {
        model,
        ok: ev.ok,
        httpStatus: status,
        latencyMs: Date.now() - started,
                  text: (opts && opts.fullText) ? extracted.text : extracted.text.slice(0, 200),
        responseModel: extracted.model || null,
        reason: ev.reason,
      };
    } catch (err) {
      const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
      return failure(model, started, timedOut ? '逾時' : '回應讀取失敗', status);
    }
    } finally {
      abort.cleanup();
    }
  }
  return failure(model, started, '請求失敗', 0);
}

export async function discoverModels(site, signal) {
  const abort = makeAbortSignal(20000, signal);
  try {
    const res = await fetch(endpoint(site.baseUrl, '/models'), {
      headers: authHeaders(site, false),
      signal: abort.signal,
    });
    if (!res.ok) {
      try {
        await res.body?.cancel();
      } catch {}
      return null;
    }
    const j = await res.json();
    const arr = Array.isArray(j) ? j : Array.isArray(j?.data) ? j.data : Array.isArray(j?.models) ? j.models : [];
    const ids = arr
      .map((x) => (typeof x === 'string' ? x : x?.id || x?.name || ''))
      .filter(Boolean)
      .map(String);
    return [...new Set(ids)];
  } catch {
    return null;
  } finally {
    abort.cleanup();
  }
}
