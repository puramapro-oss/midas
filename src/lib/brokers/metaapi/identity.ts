import { BrokerValidationError } from '../errors.ts';
import type { MtAccountRead } from '../../data/mt-read-contract.ts';

/** Canonical read-only identity for the installed Vantage account. */
export const VANTAGE_METAAPI_IDENTITY = Object.freeze({
  name: 'MIDAS-Vantage-MT4-RO',
  server: 'VantageMarkets-Live 6',
  platform: 'mt4' as const,
});

export function assertVantageMetaApiIdentity(status: {
  name: string; server: string; platform: 'mt4' | 'mt5'; state: string; connectionStatus: string;
}): void {
  if (status.name !== VANTAGE_METAAPI_IDENTITY.name || status.server !== VANTAGE_METAAPI_IDENTITY.server ||
      status.platform !== VANTAGE_METAAPI_IDENTITY.platform) {
    throw new BrokerValidationError('MetaApi account identity mismatch');
  }
  if (status.state !== 'DEPLOYED' || status.connectionStatus !== 'CONNECTED') {
    throw new BrokerValidationError('MetaApi account is not connected');
  }
}

export function assertVantageMetaApiTradingAccount(account: MtAccountRead): void {
  if (account.server !== VANTAGE_METAAPI_IDENTITY.server ||
      account.platform !== VANTAGE_METAAPI_IDENTITY.platform ||
      account.type !== 'ACCOUNT_TRADE_MODE_REAL') {
    throw new BrokerValidationError('MetaApi trading account identity mismatch');
  }
  if (account.tradeAllowed !== true || account.investorMode !== false) {
    throw new BrokerValidationError('MetaApi account trading is disabled');
  }
}
