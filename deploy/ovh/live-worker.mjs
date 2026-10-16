const baseUrl = process.env.MIDAS_LIVE_WORKER_BASE_URL || 'http://app:3000';
const intervalMs = Number(process.env.MIDAS_LIVE_WORKER_INTERVAL_MS || 15000);
const timeoutMs = Number(process.env.MIDAS_LIVE_WORKER_TIMEOUT_MS || 12000);
const cronSecret = process.env.CRON_SECRET;
if (!cronSecret || !Number.isFinite(intervalMs) || intervalMs < 5000 || !Number.isFinite(timeoutMs) || timeoutMs < 1000) {
  process.stderr.write(JSON.stringify({ component: 'midas-live-worker', state: 'misconfigured' }) + '\n');
  process.exit(1);
}
async function cycle() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${baseUrl}/api/cron/live-reconciliation`, {
      headers: { authorization: `Bearer ${cronSecret}` }, signal: controller.signal,
    });
    process.stdout.write(JSON.stringify({ component: 'midas-live-worker', ok: response.ok, status: response.status,
      liveTradingEnabled: process.env.LIVE_TRADING_ENABLED === 'true', observedAt: new Date().toISOString() }) + '\n');
    if (!response.ok) throw new Error('live reconciliation rejected');
  } finally { clearTimeout(timer); }
}
while (true) {
  try { await cycle(); } catch { process.stderr.write(JSON.stringify({ component: 'midas-live-worker', state: 'degraded' }) + '\n'); }
  await new Promise(resolve => setTimeout(resolve, intervalMs));
}
