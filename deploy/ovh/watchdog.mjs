const baseUrl = process.env.MIDAS_WATCHDOG_BASE_URL || 'http://app:3000';
const intervalMs = Number(process.env.MIDAS_WATCHDOG_INTERVAL_MS || 300000);
const timeoutMs = Number(process.env.MIDAS_WATCHDOG_TIMEOUT_MS || 15000);
const cronSecret = process.env.CRON_SECRET;

if (!cronSecret || !Number.isFinite(intervalMs) || intervalMs < 30000 || !Number.isFinite(timeoutMs) || timeoutMs < 1000) {
  console.error(JSON.stringify({ component: 'midas-watchdog', state: 'misconfigured' }));
  process.exit(1);
}

let consecutiveFailures = 0;
async function probe(path, authenticated = false) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();
  try {
    const response = await fetch(`${baseUrl}${path}`, { signal: controller.signal,
      headers: authenticated ? { authorization: `Bearer ${cronSecret}` } : {} });
    return { path, ok: response.ok, status: response.status, latencyMs: Date.now() - startedAt };
  } catch {
    return { path, ok: false, status: 0, latencyMs: Date.now() - startedAt };
  } finally {
    clearTimeout(timer);
  }
}

async function cycle() {
  const results = await Promise.all([probe('/api/status'), probe('/api/cron/broker-readiness', true),
    probe('/api/cron/reconciliation', true)]);
  const ok = results.every(result => result.ok);
  consecutiveFailures = ok ? 0 : consecutiveFailures + 1;
  console.log(JSON.stringify({ component: 'midas-watchdog', state: ok ? 'healthy' : 'degraded',
    consecutiveFailures, results, observedAt: new Date().toISOString() }));
  if (consecutiveFailures >= 3) process.exit(1);
}

while (true) {
  await cycle();
  await new Promise(resolve => setTimeout(resolve, intervalMs));
}
