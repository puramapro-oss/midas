import { buildSupervisionSnapshot } from './supervision-core.mjs';

const PATHS = Object.freeze(['/api/status', '/api/cron/broker-readiness',
  '/api/cron/reconciliation', '/api/cron/live-reconciliation']);

/** Consume T06's service/latency contract without starting another supervisor. */
export function summarizeWatchdogChecks(results, observedAt) {
  const rows = Array.isArray(results) ? results : [];
  const services = PATHS.map(path => {
    const matches = rows.filter(row => row?.path === path);
    const row = matches.length === 1 ? matches[0] : null;
    return {
      name: path,
      status: row?.ok === true && Number.isFinite(row.latencyMs) && row.latencyMs >= 0 ? 'healthy' : 'unknown',
      checkedAt: observedAt,
      latencyMs: row?.latencyMs,
      critical: true,
    };
  });
  const snapshot = buildSupervisionSnapshot({ observedAt, services });
  const complete = rows.length === PATHS.length && Number.isFinite(Date.parse(observedAt));
  return {
    schema: snapshot.schema,
    scope: 'endpoint_observations_only',
    state: complete && snapshot.services.every(row => row.status === 'healthy') ? 'healthy' : 'degraded',
    services: snapshot.services,
    financialActions: snapshot.financialActions,
    automaticRestarts: snapshot.automaticRestarts,
    // These probes cannot certify agents, current quotes, costs or restoration.
    fullQualification: false,
  };
}
