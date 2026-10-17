import { randomUUID } from 'node:crypto';

const DEFAULT_TIMEOUT_MS = 5000;

function validDestination(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || (url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname));
  } catch {
    return false;
  }
}

function sentryDestination(dsn) {
  try {
    const url = new URL(dsn);
    if (!(url.protocol === 'https:' || (url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname)))) return null;
    const projectId = url.pathname.split('/').filter(Boolean).at(-1);
    if (!url.username || !projectId || !/^\d+$/.test(projectId)) return null;
    return { endpoint: `${url.origin}/api/${projectId}/store/`, publicKey: decodeURIComponent(url.username) };
  } catch {
    return null;
  }
}

export function shouldDeliverWatchdogAlert(state, previousState, now = Date.now(), lastDeliveredAt = null) {
  if (state === 'healthy') return previousState === 'degraded';
  if (state !== 'degraded') return false;
  return previousState !== 'degraded' || lastDeliveredAt === null ||
    (Number.isFinite(now) && Number.isFinite(lastDeliveredAt) && now - lastDeliveredAt >= 3600000);
}

export async function deliverWatchdogAlert(event, options = {}) {
  const destination = options.destination?.trim();
  const token = options.token?.trim();
  const dsn = options.sentryDsn?.trim();
  if (!destination && !token && !dsn) return 'not_configured';
  if (dsn && (destination || token)) return 'misconfigured';
  const sentry = dsn ? sentryDestination(dsn) : null;
  if ((!dsn && (!destination || !token || !validDestination(destination))) || (dsn && !sentry)) return 'misconfigured';

  const timeoutMs = Number(options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1000 || timeoutMs > 15000) return 'misconfigured';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const eventId = randomUUID().replaceAll('-', '');
    const response = await (options.fetchImpl ?? fetch)(sentry?.endpoint ?? destination, {
      method: 'POST',
      signal: controller.signal,
      headers: sentry ? {
        'x-sentry-auth': `Sentry sentry_version=7, sentry_client=midas-watchdog/1.0, sentry_key=${sentry.publicKey}`,
        'content-type': 'application/json',
      } : { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(sentry ? { event_id: eventId, timestamp: event.observedAt, level: event.state === 'degraded' ? 'error' : 'info',
        platform: 'node', logger: 'midas.watchdog', message: `MIDAS watchdog ${event.state}`,
        tags: { component: event.component, state: event.state },
        extra: { consecutiveFailures: event.consecutiveFailures, results: event.results } } : event),
    });
    if (!response.ok) return 'failed';
    if (!sentry) return 'delivered';
    // A proxy login page or unrelated receipt must not suppress retries.
    const reader = response.body?.getReader();
    if (!reader) return 'failed';
    const chunks = [];
    let bytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > 4096) { await reader.cancel(); return 'failed'; }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    const receipt = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    // Sentry uses id; the existing production GlitchTip collector uses event_id.
    // If both are supplied they must agree, never hide a conflicting receipt.
    const ids = [receipt?.id, receipt?.event_id].filter(id => id !== undefined);
    return ids.length > 0 && ids.every(id => id === eventId) ? 'delivered' : 'failed';
  } catch {
    return 'failed';
  } finally {
    clearTimeout(timer);
  }
}
