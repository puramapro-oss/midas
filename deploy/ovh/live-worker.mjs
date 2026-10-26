import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const baseUrl = process.env.MIDAS_LIVE_WORKER_BASE_URL || 'http://app:3000';
const intervalMs = Number(process.env.MIDAS_LIVE_WORKER_INTERVAL_MS || 15000);
const timeoutMs = Number(process.env.MIDAS_LIVE_WORKER_TIMEOUT_MS || 12000);
const cronSecret = process.env.CRON_SECRET;
const heartbeatPath = process.env.MIDAS_LIVE_WORKER_HEARTBEAT_PATH || '/tmp/midas-live-worker.heartbeat';
const validConfig = Boolean(cronSecret) && Number.isFinite(intervalMs) && intervalMs >= 5000 &&
  Number.isFinite(timeoutMs) && timeoutMs >= 1000 && timeoutMs <= 60000 &&
  heartbeatPath.startsWith('/tmp/') && !heartbeatPath.includes('\0');

export async function runReconciliationCycle({
  baseUrl: cycleBaseUrl,
  timeoutMs: cycleTimeoutMs,
  cronSecret: cycleCronSecret,
  heartbeatPath: cycleHeartbeatPath,
  fetchImpl = fetch,
  writeHeartbeat = writeFile,
  now = () => new Date(),
}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cycleTimeoutMs);
  try {
    const response = await fetchImpl(`${cycleBaseUrl}/api/cron/live-reconciliation`, {
      headers: { authorization: `Bearer ${cycleCronSecret}` }, signal: controller.signal,
    });
    process.stdout.write(JSON.stringify({ component: 'midas-live-worker', ok: response.ok, status: response.status,
      liveTradingEnabled: process.env.LIVE_TRADING_ENABLED === 'true', observedAt: now().toISOString() }) + '\n');
    if (!response.ok) throw new Error('live reconciliation rejected');
    await writeHeartbeat(cycleHeartbeatPath, now().toISOString(), { mode: 0o600 });
  } finally { clearTimeout(timer); }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  if (!validConfig) {
    process.stderr.write(JSON.stringify({ component: 'midas-live-worker', state: 'misconfigured' }) + '\n');
    process.exit(1);
  }
  while (true) {
    try { await runReconciliationCycle({ baseUrl, timeoutMs, cronSecret, heartbeatPath }); }
    catch { process.stderr.write(JSON.stringify({ component: 'midas-live-worker', state: 'degraded' }) + '\n'); }
    await new Promise(resolve => setTimeout(resolve, intervalMs));
  }
}
