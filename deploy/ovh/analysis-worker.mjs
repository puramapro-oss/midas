import { writeFile } from 'node:fs/promises';
import { summarizeAnalysisCycle } from './analysis-cycle-evidence.mjs';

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
  const evidence = summarizeAnalysisCycle(market, analysis);
  const observedAt = new Date().toISOString();
  await writeFile(heartbeatPath, observedAt, { mode: 0o600 });
  process.stdout.write(`${JSON.stringify({ component: 'midas-analysis-worker', ...evidence,
    marketsAnalyzed: market.analyzed, observedAt })}\n`);
}

while (true) {
  try { await cycle(); }
  catch { process.stderr.write(`${JSON.stringify({ component: 'midas-analysis-worker', state: 'degraded' })}\n`); }
  await new Promise(resolve => setTimeout(resolve, intervalMs));
}
