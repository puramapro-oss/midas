import { writeFile } from 'node:fs/promises';

const baseUrl = process.env.MIDAS_ANALYSIS_WORKER_BASE_URL || 'http://app:3000';
const intervalMs = Number(process.env.MIDAS_ANALYSIS_WORKER_INTERVAL_MS || 900000);
const timeoutMs = Number(process.env.MIDAS_ANALYSIS_WORKER_TIMEOUT_MS || 120000);
const cronSecret = process.env.CRON_SECRET;
const heartbeatPath = '/tmp/midas-analysis-worker.heartbeat';

if (!cronSecret || !Number.isFinite(intervalMs) || intervalMs < 60000 ||
    !Number.isFinite(timeoutMs) || timeoutMs < 5000 || timeoutMs > 180000) {
  process.stderr.write(`${JSON.stringify({ component: 'midas-analysis-worker', state: 'misconfigured' })}\n`);
  process.exit(1);
}

async function request(path) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${baseUrl}${path}`, {
      headers: { authorization: `Bearer ${cronSecret}` }, signal: controller.signal,
    });
    const body = await response.json().catch(() => null);
    if (!response.ok || !body || typeof body !== 'object') throw new Error('analysis request failed');
    return body;
  } finally { clearTimeout(timer); }
}

async function cycle() {
  const market = await request('/api/cron/analyze-markets');
  const analysis = await request('/api/cron/educational-analysis');
  if (market.success !== true || !Array.isArray(analysis.decisions) || analysis.decisions.length === 0 ||
      analysis.decisions.some(decision => !decision || decision.action !== 'hold')) {
    throw new Error('analysis evidence invalid');
  }
  const observedAt = new Date().toISOString();
  await writeFile(heartbeatPath, observedAt, { mode: 0o600 });
  process.stdout.write(`${JSON.stringify({ component: 'midas-analysis-worker', state: 'healthy',
    marketsAnalyzed: market.analyzed, decisions: analysis.decisions.length,
    errors: Array.isArray(analysis.errors) ? analysis.errors.length : null, observedAt })}\n`);
}

while (true) {
  try { await cycle(); }
  catch { process.stderr.write(`${JSON.stringify({ component: 'midas-analysis-worker', state: 'degraded' })}\n`); }
  await new Promise(resolve => setTimeout(resolve, intervalMs));
}
