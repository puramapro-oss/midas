const VALID_STATES = new Set(['healthy', 'degraded', 'down', 'unknown']);

function finite(value) { return Number.isFinite(value) ? value : null; }
function iso(value) { const parsed = Date.parse(value); return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null; }
function ageMs(nowMs, value) { const parsed = Date.parse(value); return Number.isFinite(parsed) && parsed <= nowMs ? nowMs - parsed : null; }
function ratio(used, limit) { return Number.isFinite(used) && Number.isFinite(limit) && limit > 0 ? used / limit : null; }
function state(value) { return VALID_STATES.has(value) ? value : 'unknown'; }

export function evaluateServices(services, nowMs, thresholds) {
  return (Array.isArray(services) ? services : []).map((row, index) => {
    const name = typeof row?.name === 'string' && row.name ? row.name : `service-${index}`;
    const latencyMs = finite(row?.latencyMs);
    const checkedAgeMs = ageMs(nowMs, row?.checkedAt);
    const consecutiveFailures = Math.max(0, Math.trunc(finite(row?.consecutiveFailures) ?? 0));
    let current = state(row?.status);
    const reasons = [];
    if (latencyMs === null) { current = 'unknown'; reasons.push('latency_unknown'); }
    if (checkedAgeMs === null) { current = 'unknown'; reasons.push('missing_check_time'); }
    else if (checkedAgeMs > thresholds.serviceFreshnessMs && current !== 'down') {
      current = 'degraded'; reasons.push('service_check_stale');
    }
    if (latencyMs !== null && latencyMs > thresholds.serviceLatencyWarningMs && current === 'healthy') {
      current = 'degraded'; reasons.push('latency_high');
    }
    if (consecutiveFailures >= thresholds.consecutiveFailureAlert) {
      current = row?.critical === false ? 'degraded' : 'down'; reasons.push('repeated_failure');
    }
    if (current !== 'healthy' && reasons.length === 0) reasons.push(`reported_${current}`);
    return { name, status: current, critical: row?.critical !== false, latencyMs, consecutiveFailures,
      checkedAt: iso(row?.checkedAt), checkedAgeMs, reasons };
  });
}

export function evaluateAgents(agents, nowMs, thresholds, agentNames) {
  const byName = new Map();
  for (const row of Array.isArray(agents) ? agents : []) {
    if (row && agentNames.includes(row.name) && !byName.has(row.name)) byName.set(row.name, row);
  }
  return agentNames.map(name => {
    const row = byName.get(name);
    const observedAgeMs = ageMs(nowMs, row?.observedAt);
    const latencyMs = finite(row?.latencyMs);
    let current = row ? state(row.status) : 'unknown';
    const reasons = [];
    if (!row) reasons.push('missing_agent_receipt');
    if (latencyMs === null) { current = 'unknown'; reasons.push('latency_unknown'); }
    if (observedAgeMs === null) { current = 'unknown'; reasons.push('missing_observation_time'); }
    else if (observedAgeMs > thresholds.agentFreshnessMs && current !== 'down') {
      current = 'degraded'; reasons.push('agent_receipt_stale');
    }
    if (latencyMs !== null && latencyMs > thresholds.agentLatencyWarningMs && current === 'healthy') {
      current = 'degraded'; reasons.push('latency_high');
    }
    if (current !== 'healthy' && reasons.length === 0) reasons.push(`reported_${current}`);
    return { name, role: name === 'risk' ? 'risk_control' : 'observation', status: current,
      observedAt: iso(row?.observedAt), ageMs: observedAgeMs, latencyMs, reasons };
  });
}

export function evaluatePositions(observation, nowMs, thresholds) {
  const observedAgeMs = ageMs(nowMs, observation?.observedAt);
  const count = Number.isInteger(observation?.count) && observation.count >= 0 ? observation.count : null;
  const source = typeof observation?.source === 'string' && observation.source ? observation.source : null;
  const reasons = [];
  let current = state(observation?.status);
  if (!observation || observedAgeMs === null || count === null || source === null) {
    current = 'unknown'; reasons.push('position_freshness_unknown');
  } else if (observedAgeMs > thresholds.positionFreshnessMs && current !== 'down') {
    current = 'degraded'; reasons.push('positions_stale');
  }
  if (current !== 'healthy' && reasons.length === 0) reasons.push(`reported_${current}`);
  return { status: current, observedAt: iso(observation?.observedAt), ageMs: observedAgeMs, count, source, reasons };
}

export function evaluateOrders(observation, nowMs, thresholds) {
  const observedAgeMs = ageMs(nowMs, observation?.observedAt);
  const count = Number.isInteger(observation?.count) && observation.count >= 0 ? observation.count : null;
  const source = typeof observation?.source === 'string' && observation.source ? observation.source : null;
  const reasons = [];
  let current = state(observation?.status);
  if (!observation || observedAgeMs === null || count === null || source === null) {
    current = 'unknown'; reasons.push('order_freshness_unknown');
  } else if (observedAgeMs > thresholds.orderFreshnessMs && current !== 'down') {
    current = 'degraded'; reasons.push('orders_stale');
  }
  if (current !== 'healthy' && reasons.length === 0) reasons.push(`reported_${current}`);
  return { status: current, observedAt: iso(observation?.observedAt), ageMs: observedAgeMs, count, source, reasons };
}

export function evaluateReconciliation(observation, nowMs, thresholds) {
  const observedAgeMs = ageMs(nowMs, observation?.observedAt);
  const completedAgeMs = ageMs(nowMs, observation?.lastCompletedAt);
  const pendingCount = Number.isInteger(observation?.pendingCount) && observation.pendingCount >= 0 ? observation.pendingCount : null;
  const failedCount = Number.isInteger(observation?.failedCount) && observation.failedCount >= 0 ? observation.failedCount : null;
  const source = typeof observation?.source === 'string' && observation.source ? observation.source : null;
  const reasons = [];
  let current = state(observation?.status);
  if (!observation || [observedAgeMs, completedAgeMs, pendingCount, failedCount].some(value => value === null) || source === null) {
    current = 'unknown'; reasons.push('reconciliation_evidence_missing');
  } else {
    if (observedAgeMs > thresholds.reconciliationFreshnessMs && current !== 'down') {
      current = 'degraded'; reasons.push('reconciliation_observation_stale');
    }
    if (completedAgeMs > thresholds.reconciliationFreshnessMs && current !== 'down') {
      current = 'degraded'; reasons.push('reconciliation_completion_stale');
    }
    if (failedCount > 0) { current = 'down'; reasons.push('reconciliation_failures_present'); }
  }
  if (current !== 'healthy' && reasons.length === 0) reasons.push(`reported_${current}`);
  return { status: current, observedAt: iso(observation?.observedAt), ageMs: observedAgeMs,
    lastCompletedAt: iso(observation?.lastCompletedAt), completedAgeMs, pendingCount, failedCount, source, reasons };
}

export function evaluateQueues(queues, nowMs, thresholds) {
  const rows = (Array.isArray(queues) ? queues : []).map((row, index) => {
    const name = typeof row?.name === 'string' && row.name ? row.name : `queue-${index}`;
    const observedAgeMs = ageMs(nowMs, row?.observedAt);
    const depth = Number.isInteger(row?.depth) && row.depth >= 0 ? row.depth : null;
    const rawOldestMessageAgeMs = finite(row?.oldestMessageAgeMs);
    const oldestMessageAgeMs = rawOldestMessageAgeMs !== null && rawOldestMessageAgeMs >= 0 ? rawOldestMessageAgeMs : null;
    const deadLetterDepth = Number.isInteger(row?.deadLetterDepth) && row.deadLetterDepth >= 0 ? row.deadLetterDepth : null;
    const consumerCount = Number.isInteger(row?.consumerCount) && row.consumerCount >= 0 ? row.consumerCount : null;
    const reasons = [];
    let current = 'healthy';
    if (!(typeof row?.name === 'string' && row.name)) { current = 'unknown'; reasons.push('queue_name_missing'); }
    if ([observedAgeMs, depth, oldestMessageAgeMs, deadLetterDepth, consumerCount].some(value => value === null)) {
      current = 'unknown'; reasons.push('queue_evidence_missing');
    } else if (observedAgeMs > thresholds.queueFreshnessMs) {
      current = 'degraded'; reasons.push('queue_observation_stale');
    }
    if (depth !== null && depth > 0 && consumerCount === 0) { current = 'down'; reasons.push('queue_without_consumer'); }
    if (deadLetterDepth !== null && deadLetterDepth > 0) { current = 'down'; reasons.push('dead_letters_present'); }
    if (current === 'healthy' && depth > thresholds.queueDepthWarning) { current = 'degraded'; reasons.push('queue_depth_high'); }
    if (current === 'healthy' && oldestMessageAgeMs > thresholds.queueOldestWarningMs) {
      current = 'degraded'; reasons.push('queue_message_stale');
    }
    return { name, status: current, observedAt: iso(row?.observedAt), ageMs: observedAgeMs, depth,
      oldestMessageAgeMs, deadLetterDepth, consumerCount, reasons };
  });
  if (rows.length === 0) rows.push({ name: 'queue-evidence', status: 'unknown', observedAt: null, ageMs: null,
    depth: null, oldestMessageAgeMs: null, deadLetterDepth: null, consumerCount: null,
    reasons: ['queue_evidence_missing'] });
  return rows;
}

export function evaluateCircuitBreakers(circuitBreakers, nowMs, thresholds) {
  const rows = (Array.isArray(circuitBreakers) ? circuitBreakers : []).map((row, index) => {
    const name = typeof row?.name === 'string' && row.name ? row.name : `circuit-${index}`;
    const observedAgeMs = ageMs(nowMs, row?.observedAt);
    const failureCount = Number.isInteger(row?.failureCount) && row.failureCount >= 0 ? row.failureCount : null;
    const circuitState = ['closed', 'half_open', 'open'].includes(row?.state) ? row.state : 'unknown';
    const reasons = [];
    let current = circuitState === 'closed' ? 'healthy' : circuitState === 'half_open' ? 'degraded' :
      circuitState === 'open' ? 'down' : 'unknown';
    if (!(typeof row?.name === 'string' && row.name)) { current = 'unknown'; reasons.push('circuit_name_missing'); }
    if (observedAgeMs === null || failureCount === null) { current = 'unknown'; reasons.push('circuit_evidence_missing'); }
    else if (observedAgeMs > thresholds.circuitBreakerFreshnessMs && current !== 'down') {
      current = 'degraded'; reasons.push('circuit_observation_stale');
    }
    if (circuitState !== 'closed') reasons.push(`circuit_${circuitState}`);
    return { name, status: current, state: circuitState, observedAt: iso(row?.observedAt), ageMs: observedAgeMs,
      failureCount, reasons };
  });
  if (rows.length === 0) rows.push({ name: 'circuit-evidence', status: 'unknown', state: 'unknown',
    observedAt: null, ageMs: null, failureCount: null, reasons: ['circuit_evidence_missing'] });
  return rows;
}

export function evaluateProviders(providers, nowMs, thresholds) {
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
    if (latencyMs === null && current === 'healthy') { current = 'unknown'; reasons.push('latency_unknown'); }
    if (latencyMs !== null && latencyMs > thresholds.providerLatencyWarningMs && current === 'healthy') {
      current = 'degraded'; reasons.push('latency_high');
    }
    if (quoteAgeMs === null) { if (current === 'healthy') current = 'unknown'; reasons.push('quote_freshness_unknown'); }
    else if (quoteAgeMs > thresholds.quoteFreshnessMs && current !== 'down') {
      current = 'degraded'; reasons.push('quote_stale');
    }
    if (quotaRatio !== null && quotaRatio >= thresholds.quotaWarningRatio) {
      if (current === 'healthy') current = 'degraded'; reasons.push('quota_near_limit');
    }
    if (costRatio !== null && costRatio >= thresholds.costWarningRatio) {
      if (current === 'healthy') current = 'degraded'; reasons.push('cost_near_budget');
    }
    return { name, status: current, configured, reachable, authenticated, latencyMs,
      quoteObservedAt: iso(row?.quoteObservedAt), quoteAgeMs, quotaRatio, costRatio, reasons };
  });
}

export function evaluateHost(host, thresholds) {
  const cpuPercent = finite(host?.cpuPercent);
  const memoryPercent = finite(host?.memoryPercent);
  const diskPercent = finite(host?.diskPercent);
  const network = { rxBytes: finite(host?.network?.rxBytes), txBytes: finite(host?.network?.txBytes),
    errors: finite(host?.network?.errors) };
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

export function evaluateBackups(backups, nowMs, thresholds) {
  const rows = (Array.isArray(backups) ? backups : []).map((row, index) => {
    const createdAgeMs = ageMs(nowMs, row?.createdAt);
    const restoreAgeMs = ageMs(nowMs, row?.restoreTestedAt);
    const reasons = [];
    if (createdAgeMs === null || createdAgeMs > thresholds.backupFreshnessMs) reasons.push('backup_stale_or_unknown');
    if (row?.checksumVerified !== true) reasons.push('checksum_unverified');
    if (restoreAgeMs === null || restoreAgeMs > thresholds.restoreTestFreshnessMs) reasons.push('restore_test_stale_or_unknown');
    return { name: typeof row?.name === 'string' ? row.name : `backup-${index}`,
      status: reasons.length ? 'degraded' : 'healthy', createdAt: iso(row?.createdAt), createdAgeMs,
      checksumVerified: row?.checksumVerified === true, restoreTestedAt: iso(row?.restoreTestedAt), restoreAgeMs, reasons };
  });
  if (rows.length === 0) rows.push({ name: 'production-backup', status: 'unknown', createdAt: null,
    createdAgeMs: null, checksumVerified: false, restoreTestedAt: null, restoreAgeMs: null,
    reasons: ['backup_evidence_missing'] });
  return rows;
}

export function evaluateDependencies(dependencies) {
  return (Array.isArray(dependencies) ? dependencies : []).map((row, index) => ({
    name: typeof row?.name === 'string' ? row.name : `dependency-${index}`,
    status: row?.ok === true ? 'healthy' : row?.ok === false ? 'down' : 'unknown',
    expected: typeof row?.expected === 'string' ? row.expected : null,
    actual: typeof row?.actual === 'string' ? row.actual : null,
    reason: row?.ok === true ? null : row?.ok === false ? 'dependency_mismatch' : 'dependency_unverified',
  }));
}
