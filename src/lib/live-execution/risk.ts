import { assertOwnFundsCaps } from './reference-capital-gate';
import type { LiveExecutionIntent, RiskContext } from './types';

function assertRiskContract(risk: RiskContext): void {
  // Missing limits and unknown safety indicators must never become permission.
  if (!risk?.limits || typeof risk.userEmergencyStop !== 'boolean' || typeof risk.withdrawalsEnabled !== 'boolean' ||
      ![risk.limits.maxOrderNotional, risk.limits.maxExposure, risk.limits.maxDailyLoss, risk.limits.maxOpenPositions,
        risk.limits.maxLeverage, risk.limits.maxDataAgeMs, risk.limits.maxSpreadBps, risk.limits.maxSlippageBps]
        .every(value => Number.isFinite(value) && value >= 0)) {
    throw new Error('INVALID_RISK_INPUT');
  }
}

/** Validate raw inputs before Math.min can coerce strings/null or conceal infinity. */
export function clampRiskLimits(risk: RiskContext, ceilings: RiskContext['limits']): RiskContext['limits'] {
  assertRiskContract(risk);
  assertRiskContract({ ...risk, limits: ceilings });
  const limits = Object.fromEntries(Object.entries(risk.limits).map(([name, value]) =>
    [name, Math.min(value, ceilings[name as keyof RiskContext['limits']])])) as RiskContext['limits'];
  if (!Object.values(limits).every(value => Number.isFinite(value) && value >= 0)) throw new Error('INVALID_RISK_INPUT');
  return limits;
}

export function assertLiveRisk(intent: LiveExecutionIntent, risk: RiskContext): void {
  assertRiskContract(risk);
  if (![risk.now, risk.marketObservedAt, risk.killSwitchObservedAt].every(value => Number.isFinite(value) && value >= 0) ||
      risk.marketObservedAt > risk.now + 5000 || risk.killSwitchObservedAt > risk.now + 5000 ||
      !Number.isInteger(risk.openPositions) || risk.openPositions < 0 || !(risk.quantityMultiplier > 0)) {
    throw new Error('INVALID_RISK_INPUT');
  }
  if ((intent.operation !== undefined && intent.operation !== 'open' && intent.operation !== 'close') ||
      !Number.isFinite(risk.positionSignedQuantity)) throw new Error('INVALID_RISK_INPUT');
  if (intent.ownerId !== intent.credentialOwnerId) throw new Error('CREDENTIAL_OWNER_MISMATCH');
  if (intent.provider !== risk.credentialProvider) throw new Error('CREDENTIAL_PROVIDER_MISMATCH');
  // Openings stay fail-closed. A close may continue only when later checks prove it reduces.
  if (intent.operation !== 'close' && risk.killSwitch !== 'clear') throw new Error('KILL_SWITCH_NOT_CLEAR');
  if (intent.operation !== 'close' && risk.userEmergencyStop) throw new Error('USER_EMERGENCY_STOP_ACTIVE');
  if (intent.operation === 'close' && risk.killSwitch !== 'clear' && risk.killSwitch !== 'armed') throw new Error('KILL_SWITCH_NOT_CLEAR');
  if (risk.now - risk.killSwitchObservedAt > risk.limits.maxDataAgeMs) throw new Error('KILL_SWITCH_STALE');
  if (risk.tradingPermission !== 'enabled') throw new Error('TRADING_PERMISSION_NOT_CONFIRMED');
  if (risk.withdrawalsEnabled) throw new Error('WITHDRAWAL_PERMISSION_FORBIDDEN');
  if (risk.now - risk.marketObservedAt > risk.limits.maxDataAgeMs) throw new Error('MARKET_DATA_STALE');
  const leverage = intent.leverage ?? 1;
  const numbers = [intent.quantity, leverage, intent.expectedPrice, intent.stopLoss, intent.takeProfit,
    risk.quantityMultiplier, risk.referencePrice, Math.abs(risk.positionSignedQuantity), risk.currentExposure, risk.dailyLoss,
    risk.observedSpreadBps, risk.estimatedSlippageBps,
    ...Object.values(risk.limits)];
  if (numbers.some(value => !Number.isFinite(value) || value < 0) || intent.quantity <= 0 || leverage <= 0 ||
      intent.expectedPrice <= 0 || risk.referencePrice <= 0) {
    throw new Error('INVALID_RISK_INPUT');
  }
  if (intent.type === 'limit' && (!intent.limitPrice || !Number.isFinite(intent.limitPrice) || intent.limitPrice <= 0)) {
    throw new Error('INVALID_LIMIT_PRICE');
  }
  if ((intent.operation ?? 'open') === 'open' && intent.side === 'buy' &&
      !(intent.stopLoss < intent.expectedPrice && intent.takeProfit > intent.expectedPrice)) {
    throw new Error('INVALID_PROTECTION_LEVELS');
  }
  if ((intent.operation ?? 'open') === 'open' && intent.side === 'sell' &&
      !(intent.takeProfit < intent.expectedPrice && intent.stopLoss > intent.expectedPrice)) {
    throw new Error('INVALID_PROTECTION_LEVELS');
  }
  if (intent.operation === 'close') {
    let refusal: string | null = null;
    if (intent.provider === 'metaapi' &&
        (!intent.providerPositionId || !/^[A-Za-z0-9._:-]{1,128}$/.test(intent.providerPositionId))) {
      refusal = 'POSITION_ID_REQUIRED';
    } else if (risk.positionSignedQuantity === 0) refusal = 'POSITION_NOT_FOUND';
    else if (intent.side !== (risk.positionSignedQuantity > 0 ? 'sell' : 'buy')) refusal = 'CLOSE_SIDE_NOT_REDUCING';
    else if (intent.quantity > Math.abs(risk.positionSignedQuantity)) refusal = 'CLOSE_QUANTITY_EXCEEDS_POSITION';
    else if (intent.provider === 'metaapi' && risk.providerPositionId !== intent.providerPositionId) refusal = 'POSITION_ID_MISMATCH';
    else if (intent.closeMode === 'full' && intent.quantity !== Math.abs(risk.positionSignedQuantity)) refusal = 'FULL_CLOSE_QUANTITY_MISMATCH';
    else if (intent.closeMode === 'partial' && intent.quantity >= Math.abs(risk.positionSignedQuantity)) refusal = 'PARTIAL_CLOSE_QUANTITY_INVALID';
    if (refusal) {
      if (risk.killSwitch !== 'clear') throw new Error('KILL_SWITCH_NOT_CLEAR');
      if (risk.userEmergencyStop) throw new Error('USER_EMERGENCY_STOP_ACTIVE');
      throw new Error(refusal);
    }
    if (intent.provider !== 'kraken') return;
  }
  // The current durable journal has one position per owner/provider/symbol.
  // MT4 can open another ticket instead of increasing that same position.
  // Refuse another opening until this representation can reconcile all tickets.
  if (intent.provider === 'metaapi' && risk.positionSignedQuantity !== 0) {
    throw new Error('METAAPI_POSITION_ALREADY_EXISTS');
  }
  // Neither the caller's expectation nor its limit can replace the server's
  // observed price. Keep the intent intact for durable idempotency checks.
  const riskPrice = Math.max(risk.referencePrice, intent.expectedPrice, intent.type === 'limit' ? intent.limitPrice! : 0);
  const notional = intent.quantity * risk.quantityMultiplier * riskPrice;
  if (leverage > risk.limits.maxLeverage) throw new Error('MAX_LEVERAGE_EXCEEDED');
  if (notional > risk.limits.maxOrderNotional) throw new Error('MAX_ORDER_NOTIONAL_EXCEEDED');
  if (risk.observedSpreadBps > risk.limits.maxSpreadBps) throw new Error('MAX_SPREAD_EXCEEDED');
  if (risk.estimatedSlippageBps > risk.limits.maxSlippageBps) throw new Error('MAX_SLIPPAGE_EXCEEDED');
  // A proven Kraken reduction keeps execution limits even under a stop.
  if (intent.operation === 'close') return;
  if (risk.currentExposure + notional > risk.limits.maxExposure) {
    throw new Error('MAX_EXPOSURE_EXCEEDED');
  }
  if (risk.dailyLoss >= risk.limits.maxDailyLoss) throw new Error('MAX_DAILY_LOSS_REACHED');
  if (risk.openPositions >= risk.limits.maxOpenPositions) {
    throw new Error('MAX_OPEN_POSITIONS_REACHED');
  }
  assertOwnFundsCaps(intent, risk);
}
