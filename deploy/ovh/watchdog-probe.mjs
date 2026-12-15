/** Bounded operational evidence only. Response bodies never leave this module. */
const PATHS = new Set(['/api/status', '/api/cron/broker-readiness',
  '/api/cron/reconciliation', '/api/cron/live-reconciliation']);
const MAX_BODY_BYTES = 65_536;
const MAX_AGE_MS = 120_000;
const count = value => Number.isSafeInteger(value) && value >= 0;

function fresh(value, now) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && time <= now && now - time <= MAX_AGE_MS;
}

export function validateWatchdogEvidence(path, body, now = Date.now()) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Number.isFinite(now)) return false;
  if (path === '/api/status') return body.app === 'midas' && body.status === 'ok' &&
    body.services?.public_market_data === 'operational' && fresh(body.timestamp, now);
  if (path === '/api/cron/broker-readiness') {
    const { kraken, metaapi } = body.providers ?? {};
    return body.success === true && body.mode === 'read_only' && body.liveTradingEnabled === false &&
      kraken?.status === 'up' && kraken.evidence === 'authenticated_read_only_request' &&
      kraken.target === 'production' && Array.isArray(kraken.checks) &&
      ['api_key_info', 'account', 'open_orders', 'closed_orders'].every(check => kraken.checks.includes(check)) &&
      kraken.permissions?.funding === 'disabled' && kraken.permissions.withdrawals === 'disabled' &&
      metaapi?.status === 'disabled' && metaapi.evidence === 'none' &&
      metaapi.reason === 'provider_disabled' && metaapi.latencyMs === 0 &&
      Array.isArray(metaapi.checks) && metaapi.checks.length === 0;
  }
  if (path === '/api/cron/reconciliation') return body.success === true && body.anomalies_found === 0 &&
    Array.isArray(body.anomalies) && body.anomalies.length === 0 && fresh(body.timestamp, now);
  // Disabled execution is the expected state; successful observation is separate.
  if (path === '/api/cron/live-reconciliation') return body.mode === 'observation_only' &&
    body.enabled === false && body.busy === false && body.unknown === 0 &&
    count(body.processed) && count(body.deferred) && body.deferred === 0 && body.error === undefined;
  return false;
}

async function boundedJson(response) {
  if (!/^application\/json(?:;|$)/i.test(response.headers.get('content-type') ?? '')) throw new Error('INVALID_EVIDENCE');
  const length = response.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > MAX_BODY_BYTES)) throw new Error('INVALID_EVIDENCE');
  if (!response.body) throw new Error('INVALID_EVIDENCE');
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) throw new Error('INVALID_EVIDENCE');
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks, size).toString('utf8'));
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

export async function probeWatchdogEndpoint(path, options = {}) {
  const startedAt = performance.now();
  let status = 0;
  const receipt = (ok, reason) => ({ path, ok, status,
    latencyMs: Math.max(0, Math.round(performance.now() - startedAt)), reason });
  if (!PATHS.has(path) || !Number.isInteger(options.timeoutMs) || options.timeoutMs < 1000) {
    return receipt(false, 'invalid_probe_configuration');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs);
  try {
    const response = await (options.fetchImpl ?? fetch)(`${options.baseUrl}${path}`, {
      method: 'GET', redirect: 'error', cache: 'no-store', signal: controller.signal,
      headers: { accept: 'application/json',
        ...(options.cronSecret ? { authorization: `Bearer ${options.cronSecret}` } : {}) },
    });
    status = response.status;
    if (!response.ok) {
      await response.body?.cancel();
      return receipt(false, 'http_failure');
    }
    const body = await boundedJson(response);
    return validateWatchdogEvidence(path, body, (options.now ?? Date.now)()) ?
      receipt(true, 'verified_observation') : receipt(false, 'invalid_or_degraded_evidence');
  } catch {
    return receipt(false, controller.signal.aborted ? 'timeout' : 'unavailable_or_invalid_evidence');
  } finally {
    clearTimeout(timer);
  }
}
