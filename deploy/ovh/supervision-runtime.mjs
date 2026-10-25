import { lstat, readFile, statfs } from 'node:fs/promises';
import os from 'node:os';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { buildSupervisionSnapshot, structuredLog, transitionAlerts } from './supervision-core.mjs';

const SENSITIVE_KEY = /(secret|token|password|api[_-]?key|authorization|cookie)/i;

function rejectSensitiveKeys(value, path = 'config') {
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (SENSITIVE_KEY.test(key)) throw new Error(`${path}.${key}: sensitive keys are forbidden`);
    rejectSensitiveKeys(child, `${path}.${key}`);
  }
}

function safeProbeUrl(raw) {
  const url = new URL(raw);
  if (url.username || url.password || url.search || url.hash) throw new Error('probe URL must not contain credentials, query or fragment');
  const internal = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '::1' || !url.hostname.includes('.');
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && internal)) throw new Error('probe URL must use HTTPS or an internal HTTP hostname');
  return url;
}

export function validateRuntimeConfig(config) {
  rejectSensitiveKeys(config);
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('configuration object required');
  const probes = Array.isArray(config.serviceProbes) ? config.serviceProbes : [];
  if (probes.length === 0) throw new Error('at least one service probe required');
  for (const probe of probes) {
    if (!probe || typeof probe.name !== 'string' || !probe.name) throw new Error('service probe name required');
    safeProbeUrl(probe.url);
  }
  const intervalMs = config.intervalMs ?? 60_000;
  if (!Number.isInteger(intervalMs) || intervalMs < 1_000) throw new Error('intervalMs must be an integer >= 1000');
  const timeoutMs = config.timeoutMs ?? 5_000;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 30_000) throw new Error('timeoutMs must be between 100 and 30000');
  if (typeof config.stateFile !== 'string' || !config.stateFile.startsWith('/')) throw new Error('absolute stateFile required');
  const dependencyChecks = Array.isArray(config.dependencyChecks) ? config.dependencyChecks : [];
  for (const check of dependencyChecks) {
    if (!check || typeof check.name !== 'string' || !['node_major', 'file', 'platform'].includes(check.kind)) throw new Error('invalid dependency check');
    if (typeof check.expected !== 'string' || !check.expected) throw new Error('dependency expected value required');
    if (check.kind === 'file' && (typeof check.path !== 'string' || !check.path.startsWith('/'))) throw new Error('absolute dependency file path required');
  }
  return { stateFile: config.stateFile, serviceProbes: probes.map(probe => ({
    name: probe.name, url: safeProbeUrl(probe.url).toString(), critical: probe.critical !== false,
  })), dependencyChecks: dependencyChecks.map(check => ({ name: check.name, kind: check.kind,
    expected: check.expected, path: check.kind === 'file' ? check.path : undefined })),
    intervalMs, timeoutMs, diskPath: typeof config.diskPath === 'string' ? config.diskPath : '/',
    thresholds: config.thresholds && typeof config.thresholds === 'object' ? config.thresholds : {} };
}

export async function verifyDependencies(checks, adapters = {}) {
  const stat = adapters.lstat ?? lstat;
  const versions = adapters.versions ?? process.versions;
  const platform = adapters.platform ?? process.platform;
  return Promise.all(checks.map(async check => {
    if (check.kind === 'node_major') {
      const actual = String(versions.node ?? '').split('.')[0];
      return { name: check.name, expected: check.expected, actual, ok: actual === check.expected };
    }
    if (check.kind === 'platform') return { name: check.name, expected: check.expected, actual: platform, ok: platform === check.expected };
    try {
      const metadata = await stat(check.path);
      const actual = metadata.isFile() || metadata.isDirectory() ? 'present' : 'unsupported';
      return { name: check.name, expected: check.expected, actual, ok: actual === check.expected };
    } catch {
      return { name: check.name, expected: check.expected, actual: 'missing', ok: false };
    }
  }));
}

export async function probeHttp(probe, timeoutMs, fetchImpl = fetch) {
  const started = performance.now();
  try {
    const response = await fetchImpl(probe.url, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: 'application/json' } });
    await response.body?.cancel();
    return { name: probe.name, critical: probe.critical, status: response.ok ? 'healthy' : 'down',
      latencyMs: Math.round((performance.now() - started) * 100) / 100, consecutiveFailures: response.ok ? 0 : 1,
      checkedAt: new Date().toISOString(), httpStatus: response.status };
  } catch {
    return { name: probe.name, critical: probe.critical, status: 'down',
      latencyMs: Math.round((performance.now() - started) * 100) / 100, consecutiveFailures: 1,
      checkedAt: new Date().toISOString(), httpStatus: null };
  }
}

async function networkMetrics(read = readFile) {
  try {
    const content = await read('/proc/net/dev', 'utf8');
    let rxBytes = 0; let txBytes = 0; let errors = 0;
    for (const line of content.split('\n').slice(2)) {
      const match = line.match(/^\s*[^:]+:\s*(\d+)\s+\d+\s+(\d+)\s+\d+\s+\d+\s+\d+\s+\d+\s+\d+\s+(\d+)\s+\d+\s+(\d+)/);
      if (!match) continue;
      rxBytes += Number(match[1]); errors += Number(match[2]); txBytes += Number(match[3]); errors += Number(match[4]);
    }
    return { rxBytes, txBytes, errors };
  } catch {
    return { rxBytes: null, txBytes: null, errors: null };
  }
}

export async function hostMetrics(diskPath = '/', adapters = {}) {
  const osApi = adapters.os ?? os;
  const statfsApi = adapters.statfs ?? statfs;
  const cores = Math.max(1, osApi.cpus().length);
  const totalMemory = osApi.totalmem();
  const disk = await statfsApi(diskPath);
  const diskTotal = Number(disk.blocks) * Number(disk.bsize);
  const diskFree = Number(disk.bavail) * Number(disk.bsize);
  return {
    cpuPercent: Math.min(100, Math.max(0, osApi.loadavg()[0] / cores * 100)),
    memoryPercent: totalMemory > 0 ? (totalMemory - osApi.freemem()) / totalMemory * 100 : null,
    diskPercent: diskTotal > 0 ? (diskTotal - diskFree) / diskTotal * 100 : null,
    network: await networkMetrics(adapters.readFile ?? readFile),
  };
}

export async function collectSnapshot(config, adapters = {}, failureCounts = new Map()) {
  const read = adapters.readFile ?? readFile;
  const fetchImpl = adapters.fetch ?? fetch;
  const raw = JSON.parse(await read(config.stateFile, 'utf8'));
  rejectSensitiveKeys(raw, 'state');
  const probes = await Promise.all(config.serviceProbes.map(probe => probeHttp(probe, config.timeoutMs, fetchImpl)));
  for (const probe of probes) {
    const failures = probe.status === 'healthy' ? 0 : (failureCounts.get(probe.name) ?? 0) + 1;
    failureCounts.set(probe.name, failures);
    probe.consecutiveFailures = failures;
  }
  const host = await hostMetrics(config.diskPath, adapters);
  const verifiedDependencies = await verifyDependencies(config.dependencyChecks, adapters);
  const snapshot = buildSupervisionSnapshot({ ...raw, observedAt: new Date().toISOString(), services: probes, host,
    dependencies: [...(Array.isArray(raw.dependencies) ? raw.dependencies : []), ...verifiedDependencies] },
    { thresholds: config.thresholds });
  return snapshot;
}

export async function runSupervisor(config, options = {}) {
  const write = options.write ?? (line => process.stdout.write(`${line}\n`));
  const once = options.once === true;
  let previous = null;
  const failureCounts = new Map();
  let stopped = false;
  const stop = () => { stopped = true; };
  if (!once) { process.once('SIGINT', stop); process.once('SIGTERM', stop); }
  try {
    do {
      const started = performance.now();
      try {
        const snapshot = await collectSnapshot(config, options.adapters, failureCounts);
        const alerts = transitionAlerts(previous, snapshot);
        write(structuredLog('snapshot', { durationMs: Math.round((performance.now() - started) * 100) / 100, snapshot }));
        for (const alert of alerts) write(structuredLog('alert', alert));
        previous = snapshot;
      } catch (error) {
        write(structuredLog('collector_failure', { error: error instanceof Error ? error.message : 'unknown_error',
          financialActions: 'forbidden', automaticRestarts: 'forbidden' }));
      }
      if (!once && !stopped) await new Promise(resolve => setTimeout(resolve, config.intervalMs));
    } while (!once && !stopped);
  } finally {
    if (!once) { process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop); }
  }
}

async function main() {
  const args = process.argv.slice(2);
  const once = args.includes('--once');
  const configIndex = args.indexOf('--config');
  if (configIndex < 0 || !args[configIndex + 1]) throw new Error('usage: node supervision-runtime.mjs --config /absolute/config.json [--once]');
  const raw = JSON.parse(await readFile(args[configIndex + 1], 'utf8'));
  await runSupervisor(validateRuntimeConfig(raw), { once });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch(error => {
    process.stderr.write(`${structuredLog('fatal', { error: error instanceof Error ? error.message : 'unknown_error' })}\n`);
    process.exitCode = 1;
  });
}
