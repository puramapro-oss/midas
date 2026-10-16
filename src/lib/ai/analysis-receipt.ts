import type { CoordinatorDecision } from '../agents/types';
import { admitObservations } from './scoring';

/** Bounded operational evidence. Never copies prompts, provider bodies or credentials. */
export function analysisReceipt(decision: CoordinatorDecision) {
  const admitted = new Set(admitObservations(decision.agent_results));
  return {
    available: admitted.size > 0 && decision.analysis_evidence?.availability === 'available',
    model_status: decision.analysis_evidence?.model_status ?? 'unknown',
    completion_verified: false,
    confidence_kind: 'heuristic_uncalibrated',
    local_total_ms: decision.analysis_evidence?.latency.local_total_ms ?? null,
    agents: ['technical', 'sentiment', 'onchain', 'pattern', 'calendar', 'risk'].map(name => {
      const matches = decision.agent_results.filter(r => r.agent_name === name);
      const result = matches.length === 1 ? matches[0] : undefined;
      const isAdmitted = result !== undefined && admitted.has(result);
      const reason = result?.data.unavailable_reason ?? result?.data.error;
      return { name, admitted: isAdmitted,
        role: name === 'risk' ? 'risk_control' : 'observation',
        reason: name === 'risk' ? 'independent_risk_control' : isAdmitted ? null :
          typeof reason === 'string' && /^[a-z_]{1,80}$/.test(reason) ? reason : 'not_admissible' };
    }),
  };
}
