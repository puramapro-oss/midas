import { deliverWatchdogAlert, shouldDeliverWatchdogAlert } from './watchdog-alerts.mjs';

const baseUrl = process.env.MIDAS_WATCHDOG_BASE_URL || 'http://app:3000';
const intervalMs = Number(process.env.MIDAS_WATCHDOG_INTERVAL_MS || 300000);
const timeoutMs = Number(process.env.MIDAS_WATCHDOG_TIMEOUT_MS || 15000);
const cronSecret = process.env.CRON_SECRET;
const alertOptions = {
  destination: process.env.MIDAS_ALERT_WEBHOOK_URL,
  token: process.env.MIDAS_ALERT_WEBHOOK_TOKEN,
  sentryDsn: process.env.MIDAS_ALERT_SENTRY_DSN,
  timeoutMs: Number(process.env.MIDAS_ALERT_WEBHOOK_TIMEOUT_MS || 5000),
};

if (!cronSecret || !Number.isFinite(intervalMs) || intervalMs < 30000 || !Number.isFinite(timeoutMs) || timeoutMs < 1000) {
  console.error(JSON.stringify({ component: 'midas-watchdog', state: 'misconfigured' }));
  process.exit(1);
}

let consecutiveFailures = 0;
let previousState = 'initial';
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
    probe('/api/cron/reconciliation', true), probe('/api/cron/live-reconciliation', true)]);
  const ok = results.every(result => result.ok);
  consecutiveFailures = ok ? 0 : consecutiveFailures + 1;
  const state = ok ? 'healthy' : 'degraded';
  const event = { component: 'midas-watchdog', state, consecutiveFailures, results,
    observedAt: new Date().toISOString() };
  const shouldAlert = shouldDeliverWatchdogAlert(state, previousState);
  const alertDelivery = shouldAlert ? await deliverWatchdogAlert(event, alertOptions) : 'not_due';
  process.stdout.write(`${JSON.stringify({ ...event, alertDelivery })}\n`);
  previousState = state;
  if (consecutiveFailures >= 3) process.exit(1);
}

while (true) {
  await cycle();
  await new Promise(resolve => setTimeout(resolve, intervalMs));
}
