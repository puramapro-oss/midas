import { createHash } from 'node:crypto';
import { evaluateAgents, evaluateBackups, evaluateCircuitBreakers, evaluateDependencies, evaluateHost,
  evaluateOrders, evaluatePositions, evaluateProviders, evaluateQueues, evaluateReconciliation,
  evaluateServices } from './supervision-evaluators.mjs';

export const AGENT_NAMES = Object.freeze([
  'technical', 'sentiment', 'onchain', 'pattern', 'calendar', 'risk',
]);

export const DEFAULT_THRESHOLDS = Object.freeze({
  serviceLatencyWarningMs: 1_500,
  serviceFreshnessMs: 3 * 60_000,
  agentLatencyWarningMs: 2_000,
  providerLatencyWarningMs: 2_000,
  quoteFreshnessMs: 60_000,
  positionFreshnessMs: 60_000,
  orderFreshnessMs: 60_000,
  reconciliationFreshnessMs: 5 * 60_000,
  agentFreshnessMs: 30 * 60_000,
  queueFreshnessMs: 3 * 60_000,
  queueDepthWarning: 100,
  queueOldestWarningMs: 5 * 60_000,
  circuitBreakerFreshnessMs: 3 * 60_000,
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

const STATE_RANK = Object.freeze({ healthy: 0, degraded: 1, unknown: 2, down: 3 });

function iso(value, fallback = null) {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : fallback;
}

function worstState(states) {
  return states.reduce((worst, current) => STATE_RANK[current] > STATE_RANK[worst] ? current : worst, 'healthy');
}

function issue(id, severity, component, reason, details = {}) {
  return { id, severity, component, reason, ...details };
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
  if (parts.positions.status !== 'healthy') issues.push(issue('positions:freshness', parts.positions.status === 'down' ? 'critical' : 'warning', 'positions', parts.positions.reasons.join(',')));
  if (parts.orders.status !== 'healthy') issues.push(issue('orders:freshness', parts.orders.status === 'down' ? 'critical' : 'warning', 'orders', parts.orders.reasons.join(',')));
  if (parts.reconciliation.status !== 'healthy') issues.push(issue('reconciliation:health', parts.reconciliation.status === 'down' ? 'critical' : 'warning', 'reconciliation', parts.reconciliation.reasons.join(',')));
  for (const queue of parts.queues) {
    if (queue.status !== 'healthy') issues.push(issue(`queue:${queue.name}`, queue.status === 'down' ? 'critical' : 'warning', queue.name, queue.reasons.join(',')));
  }
  for (const circuit of parts.circuitBreakers) {
    if (circuit.status !== 'healthy') issues.push(issue(`circuit:${circuit.name}`, circuit.status === 'down' ? 'critical' : 'warning', circuit.name, circuit.reasons.join(',')));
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
  const seen = new Set();
  return (Array.isArray(tasks) ? tasks : []).filter(task => {
    const safe = task?.financial === false && task?.state === 'failed' && typeof task.id === 'string' && task.id &&
      typeof task.idempotencyKey === 'string' && task.idempotencyKey && Number.isInteger(task.attempts) &&
      task.attempts >= 0 && Number.isInteger(task.maxAttempts) && task.maxAttempts >= 0 && task.attempts < task.maxAttempts;
    if (!safe || seen.has(task.idempotencyKey)) return false;
    seen.add(task.idempotencyKey);
    return true;
  }).map(task => ({ taskId: task.id, idempotencyKey: task.idempotencyKey, nextAttempt: task.attempts + 1,
    financial: false, action: 'retry_non_financial', automaticExecution: false }));
}

export function buildSupervisionSnapshot(input, options = {}) {
  const observedAt = iso(input?.observedAt, new Date().toISOString());
  const nowMs = Date.parse(observedAt);
  const thresholds = { ...DEFAULT_THRESHOLDS, ...(options.thresholds ?? {}) };
  const parts = {
    services: evaluateServices(input?.services, nowMs, thresholds),
    agents: evaluateAgents(input?.agents, nowMs, thresholds, AGENT_NAMES),
    providers: evaluateProviders(input?.providers, nowMs, thresholds),
    positions: evaluatePositions(input?.positions, nowMs, thresholds),
    orders: evaluateOrders(input?.orders, nowMs, thresholds),
    reconciliation: evaluateReconciliation(input?.reconciliation, nowMs, thresholds),
    queues: evaluateQueues(input?.queues, nowMs, thresholds),
    circuitBreakers: evaluateCircuitBreakers(input?.circuitBreakers, nowMs, thresholds),
    host: evaluateHost(input?.host, thresholds),
    backups: evaluateBackups(input?.backups, nowMs, thresholds),
    dependencies: evaluateDependencies(input?.dependencies),
  };
  const issues = buildIssues(parts);
  const componentStates = [parts.host.status, parts.positions.status, parts.orders.status, parts.reconciliation.status,
    ...parts.services.map(x => x.status), ...parts.agents.map(x => x.status),
    ...parts.providers.map(x => x.status), ...parts.backups.map(x => x.status), ...parts.dependencies.map(x => x.status)];
  componentStates.push(...parts.queues.map(x => x.status), ...parts.circuitBreakers.map(x => x.status));
  const overall = worstState(componentStates);
  const degradedMode = overall === 'healthy' ? 'normal_observation' :
    overall === 'down' ? 'hold_observation' : 'degraded_observation';
  const fingerprint = createHash('sha256').update(JSON.stringify(issues.map(({ id, severity, reason }) => ({ id, severity, reason })))).digest('hex');
  const requiredServices = ['app', 'watchdog', 'live-worker', 'analysis-worker'];
  const readinessReasons = [];
  for (const name of requiredServices) {
    if (!parts.services.some(row => row.name === name && row.status === 'healthy')) readinessReasons.push(`service_not_ready:${name}`);
  }
  if (!parts.agents.every(row => row.status === 'healthy')) readinessReasons.push('agents_not_ready');
  if (!parts.providers.some(row => row.status === 'healthy')) readinessReasons.push('provider_not_ready');
  if (parts.positions.status !== 'healthy') readinessReasons.push('positions_not_ready');
  if (parts.orders.status !== 'healthy') readinessReasons.push('orders_not_ready');
  if (parts.reconciliation.status !== 'healthy') readinessReasons.push('reconciliation_not_ready');
  if (!parts.queues.length || !parts.queues.every(row => row.status === 'healthy')) readinessReasons.push('queues_not_ready');
  if (!parts.circuitBreakers.length || !parts.circuitBreakers.every(row => row.status === 'healthy')) readinessReasons.push('circuits_not_ready');
  if (overall !== 'healthy') readinessReasons.push('overall_not_healthy');
  const readiness = { state: readinessReasons.length === 0 ? 'READY' : 'NOT_READY',
    ready: readinessReasons.length === 0, reasons: readinessReasons };
  return {
    schema: 'midas.supervision.v2', observedAt, status: overall, degradedMode,
    financialActions: 'forbidden', automaticRestarts: 'forbidden',
    ...parts, readiness, issues, issueFingerprint: fingerprint, nonFinancialRecovery: retryPlan(input?.tasks),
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
  const seen = new Set();
  const safePlans = (Array.isArray(plans) ? plans : []).filter(plan => plan?.action === 'retry_non_financial' &&
    plan.financial === false && plan.automaticExecution === false && typeof plan.taskId === 'string' && plan.taskId &&
    typeof plan.idempotencyKey === 'string' && plan.idempotencyKey && Number.isInteger(plan.nextAttempt) &&
    plan.nextAttempt > 0 && !seen.has(plan.idempotencyKey) && seen.add(plan.idempotencyKey));
  const receipts = [];
  for (const plan of safePlans) {
    const receipt = await executor({ taskId: plan.taskId, idempotencyKey: plan.idempotencyKey, attempt: plan.nextAttempt });
    receipts.push({ taskId: plan.taskId, idempotencyKey: plan.idempotencyKey, completed: receipt?.completed === true });
  }
  return { status: receipts.every(row => row.completed) ? 'completed' : 'partial', attempted: receipts.length,
    completed: receipts.filter(row => row.completed).length, receipts };
}

export function availabilityReport(snapshots) {
  const rows = Array.isArray(snapshots) ? snapshots.filter(row => row?.schema === 'midas.supervision.v2') : [];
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
