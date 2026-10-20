import { createHash } from 'node:crypto';

export const AGENT_NAMES = Object.freeze([
  'technical', 'sentiment', 'onchain', 'pattern', 'calendar', 'risk',
]);

export const DEFAULT_THRESHOLDS = Object.freeze({
  serviceLatencyWarningMs: 1_500,
  providerLatencyWarningMs: 2_000,
  quoteFreshnessMs: 60_000,
  agentFreshnessMs: 30 * 60_000,
  backupFreshnessMs: 26 * 60 * 60_000,
  restoreTestFreshnessMs: 31 * 24 * 60 * 60_000,
  cpuWarningPercent: 85,
  memoryWarningPercent: 90,
  diskWarningPercent: 90,
  diskCriticalPercent: 95,
  quotaWarningRatio: 0.8,
  costWarningRatio: 0.8,
  consecutiveFailureAlert: 3,
});

const VALID_STATES = new Set(['healthy', 'degraded', 'down', 'unknown']);
const STATE_RANK = Object.freeze({ healthy: 0, degraded: 1, unknown: 2, down: 3 });

function finite(value) {
  return Number.isFinite(value) ? value : null;
}

function iso(value, fallback = null) {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : fallback;
}

function ageMs(nowMs, value) {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && parsed <= nowMs ? nowMs - parsed : null;
}

function ratio(used, limit) {
  return Number.isFinite(used) && Number.isFinite(limit) && limit > 0 ? used / limit : null;
}

function state(value) {
  return VALID_STATES.has(value) ? value : 'unknown';
}

function worstState(states) {
  return states.reduce((worst, current) => STATE_RANK[current] > STATE_RANK[worst] ? current : worst, 'healthy');
}

function issue(id, severity, component, reason, details = {}) {
  return { id, severity, component, reason, ...details };
}

function evaluateServices(services, thresholds) {
  return (Array.isArray(services) ? services : []).map((row, index) => {
    const name = typeof row?.name === 'string' && row.name ? row.name : `service-${index}`;
    const latencyMs = finite(row?.latencyMs);
    const consecutiveFailures = Math.max(0, Math.trunc(finite(row?.consecutiveFailures) ?? 0));
    let current = state(row?.status);
    const reasons = [];
    if (latencyMs !== null && latencyMs > thresholds.serviceLatencyWarningMs && current === 'healthy') {
      current = 'degraded';
      reasons.push('latency_high');
    }
    if (consecutiveFailures >= thresholds.consecutiveFailureAlert) {
      current = row?.critical === false ? 'degraded' : 'down';
      reasons.push('repeated_failure');
    }
    if (current !== 'healthy' && reasons.length === 0) reasons.push(`reported_${current}`);
    return { name, status: current, critical: row?.critical !== false, latencyMs,
      consecutiveFailures, checkedAt: iso(row?.checkedAt), reasons };
  });
}

function evaluateAgents(agents, nowMs, thresholds) {
  const byName = new Map();
  for (const row of Array.isArray(agents) ? agents : []) {
    if (row && AGENT_NAMES.includes(row.name) && !byName.has(row.name)) byName.set(row.name, row);
  }
  return AGENT_NAMES.map(name => {
    const row = byName.get(name);
    const observedAgeMs = ageMs(nowMs, row?.observedAt);
    let current = row ? state(row.status) : 'unknown';
    const reasons = [];
    if (!row) reasons.push('missing_agent_receipt');
    if (observedAgeMs === null) {
      current = 'unknown';
      reasons.push('missing_observation_time');
    } else if (observedAgeMs > thresholds.agentFreshnessMs && current !== 'down') {
      current = 'degraded';
      reasons.push('agent_receipt_stale');
    }
    if (current !== 'healthy' && reasons.length === 0) reasons.push(`reported_${current}`);
    return { name, role: name === 'risk' ? 'risk_control' : 'observation', status: current,
      observedAt: iso(row?.observedAt), ageMs: observedAgeMs, latencyMs: finite(row?.latencyMs), reasons };
  });
}

function evaluateProviders(providers, nowMs, thresholds) {
  return (Array.isArray(providers) ? providers : []).map((row, index) => {
    const name = typeof row?.name === 'string' && row.name ? row.name : `provider-${index}`;
    const configured = row?.configured === true;
    const reachable = row?.reachable === true;
    const authenticated = row?.authenticated === true;
    const latencyMs = finite(row?.latencyMs);
    const quoteAgeMs = ageMs(nowMs, row?.quoteObservedAt);
    const quotaRatio = ratio(row?.quota?.used, row?.quota?.limit);
    const costRatio = ratio(row?.cost?.spentMicros, row?.cost?.budgetMicros);
    const reasons = [];
    let current = 'healthy';
    if (!configured) { current = 'unknown'; reasons.push('not_configured'); }
    else if (!reachable) { current = 'down'; reasons.push('unreachable'); }
    else if (!authenticated) { current = 'down'; reasons.push('authentication_failed'); }
    if (latencyMs !== null && latencyMs > thresholds.providerLatencyWarningMs && current === 'healthy') {
      current = 'degraded'; reasons.push('latency_high');
    }
    if (quoteAgeMs === null) {
      if (current === 'healthy') current = 'unknown';
      reasons.push('quote_freshness_unknown');
    } else if (quoteAgeMs > thresholds.quoteFreshnessMs && current !== 'down') {
      current = 'degraded'; reasons.push('quote_stale');
    }
    if (quotaRatio !== null && quotaRatio >= thresholds.quotaWarningRatio) {
      if (current === 'healthy') current = 'degraded';
      reasons.push('quota_near_limit');
    }
    if (costRatio !== null && costRatio >= thresholds.costWarningRatio) {
      if (current === 'healthy') current = 'degraded';
      reasons.push('cost_near_budget');
    }
    return { name, status: current, configured, reachable, authenticated, latencyMs,
      quoteObservedAt: iso(row?.quoteObservedAt), quoteAgeMs, quotaRatio, costRatio, reasons };
  });
}

function evaluateHost(host, thresholds) {
  const cpuPercent = finite(host?.cpuPercent);
  const memoryPercent = finite(host?.memoryPercent);
  const diskPercent = finite(host?.diskPercent);
  const network = {
    rxBytes: finite(host?.network?.rxBytes), txBytes: finite(host?.network?.txBytes),
    errors: finite(host?.network?.errors),
  };
  const reasons = [];
  let current = 'healthy';
  if ([cpuPercent, memoryPercent, diskPercent, network.rxBytes, network.txBytes, network.errors].some(value => value === null)) {
    current = 'unknown'; reasons.push('resource_metric_missing');
  }
  if (cpuPercent !== null && cpuPercent >= thresholds.cpuWarningPercent) reasons.push('cpu_high');
  if (memoryPercent !== null && memoryPercent >= thresholds.memoryWarningPercent) reasons.push('memory_high');
  if (diskPercent !== null && diskPercent >= thresholds.diskWarningPercent) reasons.push('disk_high');
  if (network.errors !== null && network.errors > 0) reasons.push('network_errors');
  if (reasons.some(reason => reason !== 'resource_metric_missing') && current === 'healthy') current = 'degraded';
  if (diskPercent !== null && diskPercent >= thresholds.diskCriticalPercent) current = 'down';
  return { status: current, cpuPercent, memoryPercent, diskPercent, network, reasons };
}

function evaluateBackups(backups, nowMs, thresholds) {
  const rows = (Array.isArray(backups) ? backups : []).map((row, index) => {
    const createdAgeMs = ageMs(nowMs, row?.createdAt);
    const restoreAgeMs = ageMs(nowMs, row?.restoreTestedAt);
    const reasons = [];
    let current = 'healthy';
    if (createdAgeMs === null || createdAgeMs > thresholds.backupFreshnessMs) reasons.push('backup_stale_or_unknown');
    if (row?.checksumVerified !== true) reasons.push('checksum_unverified');
    if (restoreAgeMs === null || restoreAgeMs > thresholds.restoreTestFreshnessMs) reasons.push('restore_test_stale_or_unknown');
    if (reasons.length) current = 'degraded';
    return { name: typeof row?.name === 'string' ? row.name : `backup-${index}`, status: current,
      createdAt: iso(row?.createdAt), createdAgeMs, checksumVerified: row?.checksumVerified === true,
      restoreTestedAt: iso(row?.restoreTestedAt), restoreAgeMs, reasons };
  });
  if (rows.length === 0) rows.push({ name: 'production-backup', status: 'unknown', createdAt: null,
    createdAgeMs: null, checksumVerified: false, restoreTestedAt: null, restoreAgeMs: null,
    reasons: ['backup_evidence_missing'] });
  return rows;
}

function evaluateDependencies(dependencies) {
  return (Array.isArray(dependencies) ? dependencies : []).map((row, index) => ({
    name: typeof row?.name === 'string' ? row.name : `dependency-${index}`,
    status: row?.ok === true ? 'healthy' : row?.ok === false ? 'down' : 'unknown',
    expected: typeof row?.expected === 'string' ? row.expected : null,
    actual: typeof row?.actual === 'string' ? row.actual : null,
    reason: row?.ok === true ? null : row?.ok === false ? 'dependency_mismatch' : 'dependency_unverified',
  }));
}

function buildIssues(parts) {
  const issues = [];
  for (const service of parts.services) {
    if (service.status !== 'healthy') issues.push(issue(`service:${service.name}`, service.status === 'down' ? 'critical' : 'warning', service.name, service.reasons.join(',')));
  }
  for (const agent of parts.agents) {
    if (agent.status !== 'healthy') issues.push(issue(`agent:${agent.name}`, agent.status === 'down' ? 'critical' : 'warning', agent.name, agent.reasons.join(',')));
  }
  for (const provider of parts.providers) {
    if (provider.status !== 'healthy') issues.push(issue(`provider:${provider.name}`, provider.status === 'down' ? 'critical' : 'warning', provider.name, provider.reasons.join(',')));
  }
  if (parts.host.status !== 'healthy') issues.push(issue('host:resources', parts.host.status === 'down' ? 'critical' : 'warning', 'host', parts.host.reasons.join(',')));
  for (const backup of parts.backups) {
    if (backup.status !== 'healthy') issues.push(issue(`backup:${backup.name}`, 'warning', backup.name, backup.reasons.join(',')));
  }
  for (const dependency of parts.dependencies) {
    if (dependency.status !== 'healthy') issues.push(issue(`dependency:${dependency.name}`, dependency.status === 'down' ? 'critical' : 'warning', dependency.name, dependency.reason));
  }
  return issues.sort((a, b) => a.id.localeCompare(b.id));
}

function retryPlan(tasks) {
  return (Array.isArray(tasks) ? tasks : []).filter(task => task?.financial === false && task?.state === 'failed' &&
    typeof task.id === 'string' && typeof task.idempotencyKey === 'string' && task.idempotencyKey &&
    Number.isInteger(task.attempts) && Number.isInteger(task.maxAttempts) && task.attempts < task.maxAttempts)
    .map(task => ({ taskId: task.id, idempotencyKey: task.idempotencyKey, nextAttempt: task.attempts + 1,
      financial: false,
      action: 'retry_non_financial', automaticExecution: false }));
}

export function buildSupervisionSnapshot(input, options = {}) {
  const observedAt = iso(input?.observedAt, new Date().toISOString());
  const nowMs = Date.parse(observedAt);
  const thresholds = { ...DEFAULT_THRESHOLDS, ...(options.thresholds ?? {}) };
  const parts = {
    services: evaluateServices(input?.services, thresholds),
    agents: evaluateAgents(input?.agents, nowMs, thresholds),
    providers: evaluateProviders(input?.providers, nowMs, thresholds),
    host: evaluateHost(input?.host, thresholds),
    backups: evaluateBackups(input?.backups, nowMs, thresholds),
    dependencies: evaluateDependencies(input?.dependencies),
  };
  const issues = buildIssues(parts);
  const componentStates = [parts.host.status, ...parts.services.map(x => x.status), ...parts.agents.map(x => x.status),
    ...parts.providers.map(x => x.status), ...parts.backups.map(x => x.status), ...parts.dependencies.map(x => x.status)];
  const overall = worstState(componentStates);
  const degradedMode = overall === 'healthy' ? 'normal_observation' :
    overall === 'down' ? 'hold_observation' : 'degraded_observation';
  const fingerprint = createHash('sha256').update(JSON.stringify(issues.map(({ id, severity, reason }) => ({ id, severity, reason })))).digest('hex');
  return {
    schema: 'midas.supervision.v1', observedAt, status: overall, degradedMode,
    financialActions: 'forbidden', automaticRestarts: 'forbidden',
    ...parts, issues, issueFingerprint: fingerprint, nonFinancialRecovery: retryPlan(input?.tasks),
  };
}

export function transitionAlerts(previous, current) {
  const before = new Map((previous?.issues ?? []).map(row => [row.id, row]));
  const after = new Map((current?.issues ?? []).map(row => [row.id, row]));
  const events = [];
  for (const [id, row] of after) {
    const old = before.get(id);
    if (!old || old.reason !== row.reason || old.severity !== row.severity) {
      events.push({ event: old ? 'changed' : 'opened', id, severity: row.severity, component: row.component,
        reason: row.reason, observedAt: current.observedAt });
    }
  }
  for (const [id, row] of before) {
    if (!after.has(id)) events.push({ event: 'resolved', id, severity: 'info', component: row.component,
      reason: 'recovered', observedAt: current.observedAt });
  }
  return events.sort((a, b) => a.id.localeCompare(b.id));
}

export async function notifyAlerts(events, notifier) {
  if (typeof notifier !== 'function') return { status: 'not_configured', attempted: 0, delivered: 0 };
  let delivered = 0;
  for (const event of events) {
    const receipt = await notifier({ schema: 'midas.supervision.alert.v1', ...event });
    if (receipt?.delivered !== true) return { status: 'failed', attempted: delivered + 1, delivered };
    delivered += 1;
  }
  return { status: 'delivered', attempted: events.length, delivered };
}

export async function executeNonFinancialRecovery(plans, executor) {
  if (typeof executor !== 'function') return { status: 'not_configured', attempted: 0, completed: 0, receipts: [] };
  const safePlans = (Array.isArray(plans) ? plans : []).filter(plan => plan?.action === 'retry_non_financial' &&
    plan.financial === false && plan.automaticExecution === false && typeof plan.taskId === 'string' &&
    typeof plan.idempotencyKey === 'string');
  const receipts = [];
  for (const plan of safePlans) {
    const receipt = await executor({ taskId: plan.taskId, idempotencyKey: plan.idempotencyKey, attempt: plan.nextAttempt });
    receipts.push({ taskId: plan.taskId, idempotencyKey: plan.idempotencyKey, completed: receipt?.completed === true });
  }
  return { status: receipts.every(row => row.completed) ? 'completed' : 'partial', attempted: receipts.length,
    completed: receipts.filter(row => row.completed).length, receipts };
}

export function availabilityReport(snapshots) {
  const rows = Array.isArray(snapshots) ? snapshots.filter(row => row?.schema === 'midas.supervision.v1') : [];
  const total = rows.length;
  const healthy = rows.filter(row => row.status === 'healthy').length;
  const observable = rows.filter(row => row.status !== 'unknown').length;
  const services = new Map();
  for (const row of rows) for (const service of row.services ?? []) {
    const stats = services.get(service.name) ?? { samples: 0, healthy: 0 };
    stats.samples += 1;
    if (service.status === 'healthy') stats.healthy += 1;
    services.set(service.name, stats);
  }
  return {
    schema: 'midas.availability.v1', samples: total,
    availabilityPercent: total ? Math.round(healthy / total * 10000) / 100 : null,
    observabilityPercent: total ? Math.round(observable / total * 10000) / 100 : null,
    services: [...services].sort(([a], [b]) => a.localeCompare(b)).map(([name, stats]) => ({
      name, samples: stats.samples,
      availabilityPercent: Math.round(stats.healthy / stats.samples * 10000) / 100,
    })),
  };
}

export function structuredLog(event, payload = {}) {
  return JSON.stringify({ timestamp: new Date().toISOString(), component: 'midas-supervision', event, ...payload });
}
