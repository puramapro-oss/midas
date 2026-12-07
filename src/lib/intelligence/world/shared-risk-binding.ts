/** Binds the six existing agents to the one shared live-risk engine.
 * No second shield, no order, and a clear gate is not execution authority. */
import { EXISTING_MIDAS_AGENTS, type ExistingMidasAgent } from './contracts';
import { assertLiveRisk } from '@/lib/live-execution/risk';
import type { LiveExecutionIntent, RiskContext } from '@/lib/live-execution/types';

export type SharedRiskBinding = Readonly<{
  agents: readonly ExistingMidasAgent[];
  midas: 'education_only';
  one: 'smarana.ask';
  iao: 'orchestration_only';
  orderAuthority: 'none';
  financialAuthority: false;
  executable: false;
  sharedRisk: 'not_admitted' | 'refused' | 'gate_clear_not_executable';
  reason: string | null;
  duplicateRuntime: false;
}>;

function report(sharedRisk: SharedRiskBinding['sharedRisk'], reason: string | null): SharedRiskBinding {
  return Object.freeze({
    agents: [...EXISTING_MIDAS_AGENTS],
    midas: 'education_only',
    one: 'smarana.ask',
    iao: 'orchestration_only',
    orderAuthority: 'none',
    financialAuthority: false,
    executable: false,
    sharedRisk,
    reason,
    duplicateRuntime: false,
  });
}

export function bindSixAgentsToSharedRisk(input: {
  agents: readonly string[];
  intent?: LiveExecutionIntent;
  risk?: RiskContext;
}): SharedRiskBinding {
  const names = input?.agents ?? [];
  if (names.length !== EXISTING_MIDAS_AGENTS.length || names.some((name, index) => name !== EXISTING_MIDAS_AGENTS[index])) {
    return report('refused', 'AGENTS_CONTRACT_MISMATCH');
  }
  if (!input.intent || !input.risk) return report('not_admitted', 'NO_LIVE_INTENT');
  if (input.intent.provider === 'metaapi') return report('refused', 'METAAPI_OPERATIONAL_PATH_RETIRED');
  try {
    assertLiveRisk(input.intent, input.risk);
  } catch (error) {
    return report('refused', error instanceof Error ? error.message : 'SHARED_RISK_REFUSED');
  }
  return report('gate_clear_not_executable', null);
}
