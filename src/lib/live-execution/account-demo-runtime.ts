import type { Pool } from 'pg';
import { accountScopeKey, sameAccount } from './account-scope';
import { createIsolatedMetaApiDemoAdapter } from './account-demo';
import { PostgresAccountDemoLedger } from './account-scope-postgres';
import { executeAccountDemoIntent } from './engine';
import type { ExecutionAccountScope, LiveExecutionIntent } from './types';
import { createMetaApiDemoMarketReader, type DemoMarketContext, type DemoMarketOptions } from './account-demo-market';

type Market = ConstructorParameters<typeof PostgresAccountDemoLedger>[2];
type Connection = Omit<Parameters<typeof createIsolatedMetaApiDemoAdapter>[0], 'scope' | 'readGuard' | 'now'>;

/** Server composition only. Does not provision accounts, schedule orders,
 * enable execution, alter stops, or install itself in the production worker.
 * Its pool, credentials and market reader must come from trusted server config. */
export function createAccountDemoRuntime(options: {
  pool: Pool;
  scope: ExecutionAccountScope;
  environment: Readonly<Record<string, string | undefined>>;
  connection: Connection;
  readMarket(symbol: string, scope: ExecutionAccountScope, context: DemoMarketContext): Promise<Market & { referencePrice?: number }>;
  now?: () => number;
}) {
  const scope = Object.freeze({ ...options.scope });
  accountScopeKey(scope);
  if (scope.environment !== 'demo' || scope.provider !== 'metaapi') throw new Error('MT5_DEMO_SCOPE_REQUIRED');
  const environment = Object.freeze({ ...options.environment });
  const connection = Object.freeze({ ...options.connection });
  const { pool, readMarket } = options;
  const now = options.now ?? Date.now;

  async function prepare(value: LiveExecutionIntent, purpose: DemoMarketContext['purpose']) {
    // Detach before the first await: no later caller mutation can target MT4.
    const intent = structuredClone(value);
    if (!sameAccount(scope, intent.accountScope) || intent.ownerId !== scope.ownerId || intent.provider !== scope.provider) {
      throw new Error('EXECUTION_ACCOUNT_MISMATCH');
    }
    const market = structuredClone(await readMarket(intent.symbol, scope, { intent: structuredClone(intent), purpose }));
    const time = now();
    if (!Number.isFinite(time) || time < 0 || !Number.isFinite(market.marketObservedAt) ||
        market.marketObservedAt < 0 || market.marketObservedAt > time) throw new Error('MARKET_TIMESTAMP_INVALID');
    if (market.referencePrice !== undefined) {
      if (!Number.isFinite(market.referencePrice) || market.referencePrice <= 0) throw new Error('MARKET_REFERENCE_PRICE_INVALID');
      // Refuse understated exposure. Do not rewrite the durable intent price:
      // changing its payload on retry would conflict with its idempotency key.
      if (intent.operation !== 'close' && intent.expectedPrice < market.referencePrice) {
        throw new Error('MARKET_REFERENCE_PRICE_UNDERSTATED');
      }
    }
    const ledger = new PostgresAccountDemoLedger(pool, scope, market, environment, now);
    const adapter = createIsolatedMetaApiDemoAdapter({ ...connection, scope, now,
      readGuard: boundIntent => ledger.mutationGuard(boundIntent) });
    return { intent, ledger, adapter };
  }

  return Object.freeze({
    accountScope: scope,
    async execute(value: LiveExecutionIntent) {
      const input = await prepare(value, 'execute');
      const admission = await input.ledger.admission(input.intent.symbol);
      return executeAccountDemoIntent({ ...input, ...admission, environment });
    },
    async modifyProtection(value: LiveExecutionIntent) {
      const { intent, ledger, adapter } = await prepare(value, 'modifyProtection');
      return ledger.modifyProtection(intent, adapter);
    },
  });
}

/** Explicit server composition. Installation/scheduling and the isolated pool
 * remain infrastructure-owned; constructing this value enables no execution. */
export function createMetaApiAccountDemoRuntime(options: {
  pool: Pool; scope: ExecutionAccountScope; environment: Readonly<Record<string, string | undefined>>;
  connection: Connection; market: Pick<DemoMarketOptions, 'symbols' | 'maxAgeMs' | 'maxSpreadBps' |
    'maxSlippageBps' | 'minimumFreeMarginAfterOrder' | 'minReadIntervalMs'>;
}) {
  const readMarket = createMetaApiDemoMarketReader({ ...options.connection, ...options.market, scope: options.scope });
  return createAccountDemoRuntime({ ...options, readMarket });
}
