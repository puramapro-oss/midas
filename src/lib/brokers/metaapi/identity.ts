import { BrokerValidationError } from '../errors.ts';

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
