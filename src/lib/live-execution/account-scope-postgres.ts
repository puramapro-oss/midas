import type { Pool, PoolClient } from 'pg';
import { isDeepStrictEqual } from 'node:util';
import { accountLedgerKey, accountScopeKey, sameAccount } from './account-scope';
import { demoAccountRejection, type DemoAccountAuthorization } from './account-demo-authorization';
import type { AccountDemoAdapter } from './account-demo';
import { assertLiveRisk, clampRiskLimits } from './risk';
import type { ExecutionAccountScope, LiveExecutionIntent, LiveExecutionLedger, LiveExecutionRecord, ProviderReceipt, RiskContext } from './types';

type MarketRisk = Pick<RiskContext, 'marketObservedAt' | 'referencePrice' | 'tradingPermission' | 'withdrawalsEnabled' |
  'quantityMultiplier' | 'observedSpreadBps' | 'estimatedSlippageBps'>;
type Position = { symbol: string; position_id: string; quantity: number; entry_price: number; multiplier: number };
type AccountRow = { emergency_stop: boolean; limits: RiskContext['limits']; ceilings: RiskContext['limits'];
  execution_authorization: DemoAccountAuthorization; opening_count: number; revision: string };
type Journal = { intent: LiveExecutionIntent; state: LiveExecutionRecord['state']; receipt: ProviderReceipt | null;
  multiplier: number; updated_at: Date };

function identity(scope: ExecutionAccountScope) { return [scope.ownerId, scope.provider, scope.accountId]; }
function record(row: Journal): LiveExecutionRecord {
  return { intent: row.intent, state: row.state, receipt: row.receipt ?? undefined,
    providerOrderId: row.receipt?.providerOrderId, updatedAt: row.updated_at.getTime() };
}

/** A separate demo journal. It never queries/writes the MT4 live tables or settings. */
export class PostgresAccountDemoLedger implements LiveExecutionLedger {
  readonly accountScope: ExecutionAccountScope;
  constructor(private readonly pool: Pool, scope: ExecutionAccountScope, private readonly market: MarketRisk,
    private readonly environment: Readonly<Record<string, string | undefined>>, private readonly now = Date.now) {
    accountScopeKey(scope);
    if (scope.environment !== 'demo' || scope.provider !== 'metaapi') throw new Error('MT5_DEMO_SCOPE_REQUIRED');
    this.accountScope = Object.freeze({ ...scope });
  }

  private async transaction<T>(action: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SET LOCAL lock_timeout = '3s'");
      await client.query("SET LOCAL statement_timeout = '5s'");
      const result = await action(client);
      await client.query('COMMIT');
      return result;
    } catch (error) { await client.query('ROLLBACK').catch(() => undefined); throw error; }
    finally { client.release(); }
  }

  private async snapshot(client: PoolClient, symbol: string) {
    const ids = identity(this.accountScope);
    const account = (await client.query<AccountRow>(`SELECT * FROM midas.demo_execution_accounts
      WHERE owner_id=$1 AND provider=$2 AND account_id=$3 FOR UPDATE`, ids)).rows[0];
    if (!account) throw new Error('DEMO_ACCOUNT_NOT_PROVISIONED');
    const halt = (await client.query<{ trading_halted: boolean }>('SELECT trading_halted FROM public.system_settings WHERE id=1 FOR SHARE')).rows[0];
    const positions = (await client.query<Position>(`SELECT * FROM midas.demo_execution_positions
      WHERE owner_id=$1 AND provider=$2 AND account_id=$3`, ids)).rows;
    const pending = (await client.query<Journal>(`SELECT * FROM midas.demo_execution_intents
      WHERE owner_id=$1 AND provider=$2 AND account_id=$3 AND state IN ('prepared','submitted','unknown')`, ids)).rows;
    const time = this.now();
    const loss = (await client.query<{ loss: number }>(`SELECT loss FROM midas.demo_execution_losses
      WHERE owner_id=$1 AND provider=$2 AND account_id=$3 AND risk_day=$4`, [...ids, new Date(time).toISOString().slice(0, 10)])).rows[0];
    const position = positions.find(row => row.symbol === symbol);
    const reserved = pending.filter(row => (row.intent.operation ?? 'open') === 'open');
    // Quote state cannot smuggle capital. Demo journal columns for own funds are not migrated here.
    const quote = { ...this.market } as RiskContext;
    delete quote.ownFunds;
    delete quote.ownFundsFault;
    delete quote.siblingBooks;
    const risk: RiskContext = { ...quote, accountScope: this.accountScope, now: time,
      credentialProvider: this.accountScope.provider, killSwitch: halt?.trading_halted === false ? 'clear' : halt ? 'armed' : 'unavailable',
      killSwitchObservedAt: time, userEmergencyStop: account.emergency_stop !== false,
      positionSignedQuantity: position?.quantity ?? 0, providerPositionId: position?.position_id,
      currentExposure: positions.reduce((total, row) => total + Math.abs(row.quantity) * row.entry_price * row.multiplier, 0) +
        reserved.reduce((total, row) => total + Math.max(0, row.intent.quantity - (row.receipt?.filledQuantity ?? 0)) *
          row.multiplier * Math.max(row.intent.expectedPrice, row.intent.limitPrice ?? 0), 0),
      dailyLoss: loss?.loss ?? 0, openPositions: positions.length + reserved.filter(row => !positions.some(p => p.symbol === row.intent.symbol)).length,
      limits: account.limits };
    return { risk, authorization: account.execution_authorization, ceilings: account.ceilings, account, pending };
  }

  async admission(symbol: string) { return this.transaction(client => this.snapshot(client, symbol)); }

  async mutationGuard(intent: LiveExecutionIntent) {
    return this.transaction(async client => {
      const snapshot = await this.snapshot(client, intent.symbol);
      let authorized = !demoAccountRejection({ ...snapshot, intent, environment: this.environment });
      let limits: RiskContext['limits'];
      try { limits = clampRiskLimits(snapshot.risk, snapshot.ceilings); }
      catch { return { globalHalt: snapshot.risk.killSwitch !== 'clear', accountEmergencyStop: snapshot.risk.userEmergencyStop,
        authorizationValid: false, observedAt: snapshot.risk.now }; }
      const key = accountLedgerKey(intent);
      const pending = snapshot.pending.find(row => accountLedgerKey(row.intent) === key);
      if (pending && pending.state === 'prepared' && !pending.receipt && isDeepStrictEqual(pending.intent, intent)) {
        // Remove this intent's reservation, then recheck the current limits and
        // quote age. Other reservations still count against this account.
        const opening = (intent.operation ?? 'open') === 'open';
        const ownReservation = opening ? intent.quantity * pending.multiplier * Math.max(intent.expectedPrice, intent.limitPrice ?? 0) : 0;
        const risk = { ...snapshot.risk, currentExposure: Math.max(0, snapshot.risk.currentExposure - ownReservation),
          openPositions: snapshot.risk.openPositions - (opening && snapshot.risk.positionSignedQuantity === 0 ? 1 : 0),
          limits };
        try { assertLiveRisk(intent, risk); } catch { authorized = false; }
      } else {
        const command = (await client.query<{ state: string; intent: LiveExecutionIntent }>(`SELECT state,intent FROM midas.demo_execution_commands
          WHERE owner_id=$1 AND provider=$2 AND account_id=$3 AND durable_key=$4`, [...identity(this.accountScope), `modify:${key}`])).rows[0];
        authorized = authorized && command?.state === 'prepared' && isDeepStrictEqual(command.intent, intent) &&
          snapshot.risk.providerPositionId === intent.providerPositionId && snapshot.risk.positionSignedQuantity !== 0 &&
          Number.isFinite(snapshot.risk.marketObservedAt) && snapshot.risk.marketObservedAt <= snapshot.risk.now &&
          snapshot.risk.now - snapshot.risk.marketObservedAt <= limits.maxDataAgeMs &&
          snapshot.risk.dailyLoss < limits.maxDailyLoss;
      }
      return { globalHalt: snapshot.risk.killSwitch !== 'clear', accountEmergencyStop: snapshot.risk.userEmergencyStop,
        authorizationValid: authorized, observedAt: snapshot.risk.now };
    });
  }

  async prepare(key: string, intent: LiveExecutionIntent) {
    if (!sameAccount(this.accountScope, intent.accountScope) || intent.ownerId !== this.accountScope.ownerId ||
        intent.provider !== this.accountScope.provider || key !== accountLedgerKey(intent)) throw new Error('EXECUTION_ACCOUNT_MISMATCH');
    return this.transaction(async client => {
      const ids = identity(this.accountScope);
      const snapshot = await this.snapshot(client, intent.symbol);
      const reason = demoAccountRejection({ ...snapshot, intent, environment: this.environment });
      if (reason) throw new Error(reason);
      const risk = { ...snapshot.risk, limits: clampRiskLimits(snapshot.risk, snapshot.ceilings) };
      // Openings and amendments stay stopped. A close reaches assertLiveRisk, which admits only a proven reduction.
      if (intent.operation !== 'close' && (risk.killSwitch !== 'clear' || risk.userEmergencyStop)) {
        throw new Error('ACCOUNT_OR_GLOBAL_STOP_ACTIVE');
      }
      const previous = (await client.query<Journal>(`SELECT * FROM midas.demo_execution_intents
        WHERE owner_id=$1 AND provider=$2 AND account_id=$3 AND durable_key=$4`, [...ids, key])).rows[0];
      if (previous) {
        if (!isDeepStrictEqual(previous.intent, intent)) throw new Error('IDEMPOTENCY_PAYLOAD_MISMATCH');
        return { inserted: false, record: record(previous) };
      }
      assertLiveRisk(intent, risk);
      if (snapshot.pending.some(row => row.intent.symbol === intent.symbol)) throw new Error('ACCOUNT_SYMBOL_OUTCOME_UNRESOLVED');
      const unresolved = await client.query(`SELECT 1 FROM midas.demo_execution_commands WHERE owner_id=$1 AND provider=$2 AND account_id=$3
        AND intent->>'symbol'=$4 AND state IN ('prepared','unknown')`, [...ids, intent.symbol]);
      if (unresolved.rowCount) throw new Error('ACCOUNT_SYMBOL_OUTCOME_UNRESOLVED');
      const opening = (intent.operation ?? 'open') === 'open';
      if (opening && snapshot.account.opening_count >= snapshot.authorization.maxOpeningOrders) throw new Error('DEMO_OPENING_BUDGET_EXHAUSTED');
      await client.query(`INSERT INTO midas.demo_execution_intents
        (owner_id,provider,account_id,durable_key,idempotency_key,intent,multiplier,state)
        VALUES ($1,$2,$3,$4,$5,$6,$7,'prepared')`, [...ids, key, intent.idempotencyKey, intent, risk.quantityMultiplier]);
      await client.query(`UPDATE midas.demo_execution_accounts SET opening_count=opening_count+$4, revision=revision+1
        WHERE owner_id=$1 AND provider=$2 AND account_id=$3`, [...ids, opening ? 1 : 0]);
      await this.event(client, key, { state: 'prepared' });
      return { inserted: true, record: { intent, state: 'prepared' as const, updatedAt: this.now() } };
    });
  }

  private async event(client: PoolClient, key: string, event: unknown) {
    await client.query(`INSERT INTO midas.demo_execution_events (owner_id,provider,account_id,durable_key,event)
      VALUES ($1,$2,$3,$4,$5)`, [...identity(this.accountScope), key, event]);
  }

  async modifyProtection(intent: LiveExecutionIntent, adapter: AccountDemoAdapter) {
    if (!sameAccount(this.accountScope, intent.accountScope) || !sameAccount(this.accountScope, adapter.accountScope) ||
        intent.ownerId !== this.accountScope.ownerId || intent.provider !== this.accountScope.provider) throw new Error('EXECUTION_ACCOUNT_MISMATCH');
    const key = `modify:${accountLedgerKey(intent)}`;
    const existing = await this.transaction(async client => {
      const snapshot = await this.snapshot(client, intent.symbol);
      const denied = demoAccountRejection({ ...snapshot, intent, environment: this.environment });
      if (denied || snapshot.risk.killSwitch !== 'clear' || snapshot.risk.userEmergencyStop) throw new Error(denied ?? 'ACCOUNT_OR_GLOBAL_STOP_ACTIVE');
      const previous = (await client.query<{ state: string; intent: LiveExecutionIntent }>(`SELECT * FROM midas.demo_execution_commands
        WHERE owner_id=$1 AND provider=$2 AND account_id=$3 AND durable_key=$4`, [...identity(this.accountScope), key])).rows[0];
      if (previous) {
        if (!isDeepStrictEqual(previous.intent, intent)) throw new Error('IDEMPOTENCY_PAYLOAD_MISMATCH');
        return { state: previous.state, replayed: true };
      }
      const risk = { ...snapshot.risk, limits: clampRiskLimits(snapshot.risk, snapshot.ceilings) };
      if (!intent.providerPositionId || intent.providerPositionId !== risk.providerPositionId ||
          intent.quantity !== Math.abs(risk.positionSignedQuantity) ||
          intent.side !== (risk.positionSignedQuantity > 0 ? 'buy' : 'sell') ||
          !Number.isFinite(intent.stopLoss) || intent.stopLoss <= 0 ||
          risk.dailyLoss >= risk.limits.maxDailyLoss) throw new Error('POSITION_PROTECTION_MISMATCH');
      if (snapshot.pending.some(row => row.intent.symbol === intent.symbol)) throw new Error('ACCOUNT_SYMBOL_OUTCOME_UNRESOLVED');
      const unresolved = await client.query(`SELECT 1 FROM midas.demo_execution_commands WHERE owner_id=$1 AND provider=$2 AND account_id=$3
        AND intent->>'symbol'=$4 AND state IN ('prepared','unknown')`, [...identity(this.accountScope), intent.symbol]);
      if (unresolved.rowCount) throw new Error('ACCOUNT_SYMBOL_OUTCOME_UNRESOLVED');
      await client.query(`INSERT INTO midas.demo_execution_commands (owner_id,provider,account_id,durable_key,intent,state)
        VALUES ($1,$2,$3,$4,$5,'prepared')`, [...identity(this.accountScope), key, intent]);
      await this.event(client, key, { operation: 'modify', state: 'prepared' });
      return null;
    });
    if (existing) return existing; // Unknown/prepared => observation only, never repeat a mutation.
    let result: unknown;
    let state = 'confirmed';
    try { result = await adapter.modifyProtection(intent); }
    catch { state = 'unknown'; result = null; }
    await this.transaction(async client => {
      await client.query(`SELECT revision FROM midas.demo_execution_accounts WHERE owner_id=$1 AND provider=$2 AND account_id=$3 FOR UPDATE`, identity(this.accountScope));
      await client.query(`UPDATE midas.demo_execution_commands SET state=$5,result=$6
        WHERE owner_id=$1 AND provider=$2 AND account_id=$3 AND durable_key=$4`, [...identity(this.accountScope), key, state, result]);
      await this.event(client, key, { operation: 'modify', state, result });
    });
    return { state, replayed: false };
  }

  async mark(key: string, state: LiveExecutionRecord['state'], receipt?: ProviderReceipt) {
    return this.transaction(async client => {
      const ids = identity(this.accountScope);
      // One lock order for prepare, fills and risk state; no lost-update races.
      await client.query(`SELECT revision FROM midas.demo_execution_accounts WHERE owner_id=$1 AND provider=$2 AND account_id=$3 FOR UPDATE`, ids);
      const row = (await client.query<Journal>(`SELECT * FROM midas.demo_execution_intents
        WHERE owner_id=$1 AND provider=$2 AND account_id=$3 AND durable_key=$4 FOR UPDATE`, [...ids, key])).rows[0];
      if (!row || !sameAccount(this.accountScope, row.intent.accountScope)) throw new Error('EXECUTION_ACCOUNT_MISMATCH');
      if (['confirmed', 'rejected', 'canceled'].includes(row.state)) {
        if (state !== row.state || (receipt && !isDeepStrictEqual(receipt, row.receipt))) throw new Error('TERMINAL_RECORD_IMMUTABLE');
        return record(row);
      }
      if (state === 'prepared') throw new Error('EXECUTION_STATE_REGRESSION');
      const observed = receipt ?? row.receipt;
      const before = row.receipt?.filledQuantity ?? 0, after = observed?.filledQuantity ?? before;
      const feeBefore = row.receipt?.fees ?? 0, feeAfter = observed?.fees ?? feeBefore;
      if ((state === 'confirmed' && (!observed || observed.status !== 'filled' || after !== row.intent.quantity)) ||
          (state === 'rejected' && after > 0) || (state === 'canceled' && observed?.status !== 'canceled')) throw new Error('INVALID_PROVIDER_STATE');
      if (![before, after, feeBefore, feeAfter].every(Number.isFinite) || after < before || after > row.intent.quantity || feeAfter < feeBefore ||
          (row.receipt?.providerOrderId && observed?.providerOrderId !== row.receipt.providerOrderId) ||
          (row.receipt?.providerPositionId && observed?.providerPositionId !== row.receipt.providerPositionId)) throw new Error('INVALID_PROVIDER_FILL');
      if (after > 0 && (!observed?.providerPositionId || !Number.isFinite(observed.averagePrice) || observed.averagePrice! <= 0)) throw new Error('INVALID_PROVIDER_FILL');
      const position = (await client.query<Position>(`SELECT * FROM midas.demo_execution_positions
        WHERE owner_id=$1 AND provider=$2 AND account_id=$3 AND symbol=$4`, [...ids, row.intent.symbol])).rows[0];
      const delta = after - before;
      // Cumulative average can change; compute the price of the additional fill.
      const fillPrice = delta > 0 ? (after * observed!.averagePrice! - before * (row.receipt?.averagePrice ?? 0)) / delta : 0;
      if (delta > 0 && (!Number.isFinite(fillPrice) || fillPrice <= 0)) throw new Error('INVALID_PROVIDER_FILL');
      let realizedLoss = 0;
      if (delta > 0) {
        if ((row.intent.operation ?? 'open') === 'open') {
          if (position && position.position_id !== observed!.providerPositionId) throw new Error('POSITION_ID_MISMATCH');
          const sign = row.intent.side === 'buy' ? 1 : -1;
          if (position && Math.sign(position.quantity) !== sign) throw new Error('POSITION_SIDE_MISMATCH');
          const amount = Math.abs(position?.quantity ?? 0) + delta;
          const price = ((Math.abs(position?.quantity ?? 0) * (position?.entry_price ?? 0)) + delta * fillPrice) / amount;
          await client.query(`INSERT INTO midas.demo_execution_positions
            (owner_id,provider,account_id,symbol,position_id,quantity,entry_price,multiplier) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
            ON CONFLICT (owner_id,provider,account_id,symbol) DO UPDATE SET quantity=EXCLUDED.quantity,entry_price=EXCLUDED.entry_price`,
          [...ids, row.intent.symbol, observed!.providerPositionId, sign * amount, price, row.multiplier]);
        } else {
          if (!position || position.position_id !== row.intent.providerPositionId || delta > Math.abs(position.quantity)) throw new Error('POSITION_ID_MISMATCH');
          realizedLoss = Math.max(0, (position.entry_price - fillPrice) * Math.sign(position.quantity) * delta * position.multiplier);
          const remaining = Math.abs(position.quantity) - delta;
          if (remaining <= row.intent.quantity * 1e-9) await client.query(`DELETE FROM midas.demo_execution_positions
            WHERE owner_id=$1 AND provider=$2 AND account_id=$3 AND symbol=$4`, [...ids, row.intent.symbol]);
          else await client.query(`UPDATE midas.demo_execution_positions SET quantity=$5
            WHERE owner_id=$1 AND provider=$2 AND account_id=$3 AND symbol=$4`, [...ids, row.intent.symbol, Math.sign(position.quantity) * remaining]);
        }
      }
      const cost = realizedLoss + feeAfter - feeBefore;
      if (cost > 0) await client.query(`INSERT INTO midas.demo_execution_losses (owner_id,provider,account_id,risk_day,loss)
        VALUES ($1,$2,$3,$4,$5) ON CONFLICT (owner_id,provider,account_id,risk_day)
        DO UPDATE SET loss=midas.demo_execution_losses.loss+EXCLUDED.loss`, [...ids, new Date(this.now()).toISOString().slice(0, 10), cost]);
      const updated = (await client.query<Journal>(`UPDATE midas.demo_execution_intents SET state=$5,receipt=$6,updated_at=now()
        WHERE owner_id=$1 AND provider=$2 AND account_id=$3 AND durable_key=$4 RETURNING *`, [...ids, key, state, observed])).rows[0];
      await client.query(`UPDATE midas.demo_execution_accounts SET revision=revision+1 WHERE owner_id=$1 AND provider=$2 AND account_id=$3`, ids);
      await this.event(client, key, { state, receipt: observed });
      return record(updated);
    });
  }
}
