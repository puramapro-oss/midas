import { deliverWatchdogAlert, shouldDeliverWatchdogAlert } from './watchdog-alerts.mjs';
import { probeWatchdogEndpoint } from './watchdog-probe.mjs';
import { summarizeWatchdogChecks } from './watchdog-supervision.mjs';
import { writeFile } from 'node:fs/promises';

const baseUrl = process.env.MIDAS_WATCHDOG_BASE_URL || 'http://app:3000';
const intervalMs = Number(process.env.MIDAS_WATCHDOG_INTERVAL_MS || 300000);
const timeoutMs = Number(process.env.MIDAS_WATCHDOG_TIMEOUT_MS || 45000);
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
let lastDeliveredAt = null;
async function probe(path, authenticated = false) {
  return probeWatchdogEndpoint(path, { baseUrl, timeoutMs,
    cronSecret: authenticated ? cronSecret : undefined });
}

async function cycle() {
  const results = await Promise.all([probe('/api/status'), probe('/api/cron/broker-readiness', true),
    probe('/api/cron/reconciliation', true), probe('/api/cron/live-reconciliation', true)]);
  const observedAt = new Date().toISOString();
  const supervision = summarizeWatchdogChecks(results, observedAt);
  const ok = supervision.state === 'healthy';
  consecutiveFailures = ok ? 0 : consecutiveFailures + 1;
  const state = ok ? 'healthy' : 'degraded';
  const event = { component: 'midas-watchdog', state, consecutiveFailures, results,
    observedAt, supervision };
  const shouldAlert = shouldDeliverWatchdogAlert(state, previousState, Date.now(), lastDeliveredAt);
  const alertDelivery = shouldAlert ? await deliverWatchdogAlert(event, alertOptions) : 'not_due';
  process.stdout.write(`${JSON.stringify({ ...event, alertDelivery })}\n`);
  if (alertDelivery === 'delivered') lastDeliveredAt = Date.now();
  // Preserve a pending recovery notification when delivery fails.
  if (!(state === 'healthy' && previousState === 'degraded' && alertDelivery === 'failed')) previousState = state;
  await writeFile('/tmp/midas-watchdog.heartbeat', new Date().toISOString(), { mode: 0o600 });
  // Provider outages cannot be repaired by restarting the observer itself.
}

while (true) {
  await cycle();
  await new Promise(resolve => setTimeout(resolve, intervalMs));
}
