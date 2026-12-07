import { describe, expect, it } from 'vitest';
import { EXISTING_MIDAS_AGENTS } from './contracts';
import { bindSixAgentsToSharedRisk } from './shared-risk-binding';
import { intent, NOW, risk } from '@/lib/live-execution/own-funds-fixture';
import { provenCashOwnFunds } from '@/lib/live-execution/reference-capital-cash';

describe('six agents share one risk engine', () => {
  it('stays non-executable without a live intent', () => {
    const bound = bindSixAgentsToSharedRisk({ agents: EXISTING_MIDAS_AGENTS });
    expect(bound).toMatchObject({
      agents: [...EXISTING_MIDAS_AGENTS], midas: 'education_only', one: 'smarana.ask', iao: 'orchestration_only',
      orderAuthority: 'none', financialAuthority: false, executable: false, sharedRisk: 'not_admitted',
      reason: 'NO_LIVE_INTENT', duplicateRuntime: false,
    });
    expect(bindSixAgentsToSharedRisk({ agents: ['execution', ...EXISTING_MIDAS_AGENTS.slice(1)] }).reason).toBe('AGENTS_CONTRACT_MISMATCH');
  });

  it('refuses MetaApi, the emergency stop, and a position over 1% without becoming an order', () => {
    expect(bindSixAgentsToSharedRisk({
      agents: EXISTING_MIDAS_AGENTS, intent: intent({ provider: 'metaapi' }), risk: risk(),
    }).reason).toBe('METAAPI_OPERATIONAL_PATH_RETIRED');
    expect(bindSixAgentsToSharedRisk({
      agents: EXISTING_MIDAS_AGENTS, intent: intent(), risk: risk({ killSwitch: 'armed' }),
    }).reason).toBe('KILL_SWITCH_NOT_CLEAR');
    expect(bindSixAgentsToSharedRisk({
      agents: EXISTING_MIDAS_AGENTS, intent: intent(), risk: risk({ userEmergencyStop: true }),
    }).reason).toBe('USER_EMERGENCY_STOP_ACTIVE');
    const capped = bindSixAgentsToSharedRisk({
      agents: EXISTING_MIDAS_AGENTS, intent: intent(), risk: risk({ ownFunds: provenCashOwnFunds(NOW, '99999', '0') }),
    });
    expect(capped).toMatchObject({ sharedRisk: 'refused', reason: 'POSITION_RISK_CAP', executable: false, financialAuthority: false });
  });

  it('admits a proven reducing close during an armed stop and still refuses a new opening', () => {
    const close = intent({ operation: 'close', side: 'buy', stopLoss: 0, takeProfit: 0 });
    const book = risk({
      killSwitch: 'armed', positionSignedQuantity: -0.01,
      ownFunds: undefined, ownFundsFault: 'REFERENCE_CAPITAL_UNAVAILABLE', siblingBooks: undefined,
    });
    expect(bindSixAgentsToSharedRisk({ agents: EXISTING_MIDAS_AGENTS, intent: close, risk: book })).toMatchObject({
      sharedRisk: 'gate_clear_not_executable', reason: null, executable: false, financialAuthority: false, orderAuthority: 'none',
    });
    expect(bindSixAgentsToSharedRisk({
      agents: EXISTING_MIDAS_AGENTS, intent: intent(), risk: risk({ userEmergencyStop: true }),
    }).reason).toBe('USER_EMERGENCY_STOP_ACTIVE');
  });

  it('does not turn a clear shared gate into execution authority', () => {
    const clear = bindSixAgentsToSharedRisk({ agents: EXISTING_MIDAS_AGENTS, intent: intent(), risk: risk() });
    expect(clear).toMatchObject({
      sharedRisk: 'gate_clear_not_executable', reason: null, executable: false, orderAuthority: 'none', financialAuthority: false,
    });
  });
});
