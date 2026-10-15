const DEFAULT_TIMEOUT_MS = 5000;

function validDestination(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || (url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname));
  } catch {
    return false;
  }
}

export function shouldDeliverWatchdogAlert(state, previousState) {
  return state === 'degraded' || (state === 'healthy' && previousState === 'degraded');
}

export async function deliverWatchdogAlert(event, options = {}) {
  const destination = options.destination?.trim();
  const token = options.token?.trim();
  if (!destination && !token) return 'not_configured';
  if (!destination || !token || !validDestination(destination)) return 'misconfigured';

  const timeoutMs = Number(options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1000 || timeoutMs > 15000) return 'misconfigured';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await (options.fetchImpl ?? fetch)(destination, {
      method: 'POST',
      signal: controller.signal,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(event),
    });
    return response.ok ? 'delivered' : 'failed';
  } catch {
    return 'failed';
  } finally {
    clearTimeout(timer);
  }
}
