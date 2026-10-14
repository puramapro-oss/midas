import 'server-only';
import { BrokerValidationError } from '../errors.ts';
import { MetaApiConnector, type MetaApiConnectorOptions } from './connector.ts';

export const VANTAGE_METAAPI_IDENTITY = Object.freeze({
  name: 'MIDAS-Vantage-MT4-RO',
  server: 'VantageMarkets-Live 6',
  platform: 'mt4' as const,
});

type ServerEnvironment = Readonly<Record<string, string | undefined>>;

function required(environment: ServerEnvironment, name: string): string {
  const value = environment[name]?.trim();
  if (!value) throw new BrokerValidationError(`Missing server secret: ${name}`);
  return value;
}

export function createVantageMetaApiReadonlyConnector(
  userId: string,
  options: Omit<MetaApiConnectorOptions, 'userId' | 'baseUrl'> = {},
  environment: ServerEnvironment = process.env,
): MetaApiConnector {
  if (environment.LIVE_TRADING_ENABLED?.trim().toLowerCase() === 'true') {
    throw new BrokerValidationError('LIVE_TRADING_ENABLED must remain false');
  }
  const region = required(environment, 'METAAPI_REGION');
  if (!/^[a-z0-9-]{2,32}$/.test(region)) throw new BrokerValidationError('Invalid server secret: METAAPI_REGION');
  return new MetaApiConnector({ token: required(environment, 'METAAPI_TOKEN'),
    accountId: required(environment, 'METAAPI_ACCOUNT_ID'), region }, {
    ...options,
    userId,
    baseUrl: `https://mt-client-api-v1.${region}.agiliumtrade.ai`,
    provisioningBaseUrl: 'https://mt-provisioning-api-v1.agiliumtrade.agiliumtrade.ai',
  });
}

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
