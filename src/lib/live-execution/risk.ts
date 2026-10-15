import type { LiveExecutionIntent, RiskContext } from './types';

export function assertLiveRisk(intent: LiveExecutionIntent, risk: RiskContext): void {
  if (intent.ownerId !== intent.credentialOwnerId) throw new Error('CREDENTIAL_OWNER_MISMATCH');
  if (risk.killSwitch !== 'clear') throw new Error('KILL_SWITCH_NOT_CLEAR');
  if (risk.now - risk.killSwitchObservedAt > risk.limits.maxDataAgeMs) throw new Error('KILL_SWITCH_STALE');
  if (risk.tradingPermission !== 'enabled') throw new Error('TRADING_PERMISSION_NOT_CONFIRMED');
  if (risk.withdrawalsEnabled) throw new Error('WITHDRAWAL_PERMISSION_FORBIDDEN');
  if (risk.now - risk.marketObservedAt > risk.limits.maxDataAgeMs) throw new Error('MARKET_DATA_STALE');
  const numbers = [intent.quantity, intent.expectedPrice, intent.stopLoss, intent.takeProfit,
    risk.currentExposure, risk.dailyLoss, ...Object.values(risk.limits)];
  if (numbers.some(value => !Number.isFinite(value) || value < 0) || intent.quantity <= 0 || intent.expectedPrice <= 0) {
    throw new Error('INVALID_RISK_INPUT');
  }
  if (intent.type === 'limit' && (!intent.limitPrice || !Number.isFinite(intent.limitPrice) || intent.limitPrice <= 0)) {
    throw new Error('INVALID_LIMIT_PRICE');
  }
  if (intent.side === 'buy' && !(intent.stopLoss < intent.expectedPrice && intent.takeProfit > intent.expectedPrice)) {
    throw new Error('INVALID_PROTECTION_LEVELS');
  }
  if (intent.side === 'sell' && !(intent.takeProfit < intent.expectedPrice && intent.stopLoss > intent.expectedPrice)) {
    throw new Error('INVALID_PROTECTION_LEVELS');
  }
  const notional = intent.quantity * intent.expectedPrice;
  if (notional > risk.limits.maxOrderNotional) throw new Error('MAX_ORDER_NOTIONAL_EXCEEDED');
  if (risk.currentExposure + notional > risk.limits.maxExposure) throw new Error('MAX_EXPOSURE_EXCEEDED');
  if (risk.dailyLoss >= risk.limits.maxDailyLoss) throw new Error('MAX_DAILY_LOSS_REACHED');
  if (risk.openPositions >= risk.limits.maxOpenPositions) throw new Error('MAX_OPEN_POSITIONS_REACHED');
}
