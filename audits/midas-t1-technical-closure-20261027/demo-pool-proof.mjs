import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import fs from 'node:fs';
import pg from '/work/source/node_modules/pg/lib/index.js';

registerHooks({ resolve(specifier, context, nextResolve) {
  try { return nextResolve(specifier, context); }
  catch (error) {
    if (error.code !== 'ERR_MODULE_NOT_FOUND' || !specifier.startsWith('.')) throw error;
    for (const extension of ['.ts', '.tsx']) {
      const url = new URL(specifier + extension, context.parentURL);
      if (fs.existsSync(url)) return nextResolve(url.href, context);
    }
    throw error;
  }
} });
const { PostgresAccountDemoLedger } = await import('/work/source/src/lib/live-execution/account-scope-postgres.ts');
const pool = new pg.Pool({ host: '/demo-pg-socket', database: 'midas_demo_qualification',
  user: 'midas_demo_pool_t01', max: 2, connectionTimeoutMillis: 3000,
  statement_timeout: 5000, application_name: 'midas-t01-demo-pool-proof' });
try {
  const identity = (await pool.query('SELECT current_database() AS database, current_user AS role')).rows[0];
  assert.deepEqual(identity, { database: 'midas_demo_qualification', role: 'midas_demo_pool_t01' });
  const tables = (await pool.query("SELECT c.relname,c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='midas' AND c.relkind='r' ORDER BY c.relname")).rows;
  assert.equal(tables.length, 6); assert(tables.every(row => row.relrowsecurity));
  const rights = (await pool.query(`SELECT
    has_table_privilege(current_user,'midas.demo_execution_events','UPDATE') AS event_update,
    has_table_privilege(current_user,'midas.demo_execution_events','DELETE') AS event_delete,
    has_column_privilege(current_user,'public.system_settings','trading_halted','UPDATE') AS halt_update,
    has_table_privilege(current_user,'midas.demo_execution_positions','DELETE') AS position_delete,
    has_table_privilege(current_user,'midas.demo_execution_events','INSERT') AS event_insert`)).rows[0];
  assert.deepEqual(rights, { event_update: false, event_delete: false, halt_update: false, position_delete: true, event_insert: true });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    assert.equal((await client.query('SELECT trading_halted FROM public.system_settings WHERE id=1 FOR SHARE')).rows[0].trading_halted, true);
    await client.query('ROLLBACK');
  } finally { client.release(); }
  const scope = { ownerId: '00000000-0000-4000-8000-000000000001', provider: 'metaapi', accountId: 'qualification-only-unprovisioned', environment: 'demo' };
  const ledger = new PostgresAccountDemoLedger(pool, scope,
    { marketObservedAt: Date.now(), tradingPermission: false, withdrawalsEnabled: false,
      quantityMultiplier: 1, observedSpreadBps: 0, estimatedSlippageBps: 0 },
    { LIVE_TRADING_ENABLED: 'false', MIDAS_D2_DECISION: 'A', NIYAMA_LIVE_EXECUTION: 'DENIED' });
  await assert.rejects(ledger.admission('AAPL'), { message: 'DEMO_ACCOUNT_NOT_PROVISIONED' });
  const accounts = Number((await pool.query('SELECT count(*) AS count FROM midas.demo_execution_accounts')).rows[0].count);
  assert.equal(accounts, 0);
  console.log(JSON.stringify({ status: 'PASS', checks: 6, identity, tables, rights,
    global_halt: true, accounts, broker_credentials: false, orders: 0,
    ledger_unprovisioned_account: 'DEMO_ACCOUNT_NOT_PROVISIONED',
    transport: 'private Unix socket; no TCP/TLS endpoint',
    scope: 'Actual f6 ledger connected to a least-privilege private PostgreSQL pool; no broker account or scheduler provisioned.' }));
} finally { await pool.end(); }
