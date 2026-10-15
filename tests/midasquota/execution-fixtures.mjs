import { sourceLoader } from '../../audits/midas-t4-20261012/source-loader.mjs';
import { parsePaperReceipt } from '../../src/lib/trading/paper-outcome.ts';

const operationId = '11111111-1111-4111-8111-111111111111';
const options = { operationId, dailyLimit: 4, maxPositions: 5 };
const notHalted = { trading_halted: false, halted_reason: null };
const decision = { action: 'buy', pair: 'BTC/USDT', entry_price: 100, stop_loss: 90, take_profit: 130,
  confidence: 0.8, composite_score: 0.75, position_size_pct: 1, strategy: 'test', reasoning: 'test',
  agent_results: [{}], risk_reward_ratio: 3, approved_by_shield: false };
const freshDecision = () => ({ ...decision, created_at: Date.now() });
const receipt = () => parsePaperReceipt({ success: true, trade_id: 'paper-1', order_id: 'PAPER-' + operationId,
  operation_id: operationId, executed_price: 100, executed_quantity: 1, fees: 0.1, slippage_pct: 0,
  is_paper: true, error: null, timestamp: Date.now(), state: 'paper_executed', audit_status: 'recorded' }, operationId);
const guards = { checkIdempotency: async () => ({ duplicate: false, token: 'pair-lock-token' }),
  clearIdempotency: async () => {}, acquireUserDecisionLock: async () => 'decision-lock-token',
  releaseUserDecisionLock: async () => {} };

function source(file, mocks = {}, env = {}) {
  return sourceLoader(mocks, env)(file);
}
function db(respond) {
  const answer = state => {
    const result = respond(state);
    return Array.isArray(result?.data) ? { count: result.data.length, ...result } : result;
  };
  return {
    rpc: (name, args) => Promise.resolve().then(() => answer({ rpc: name, args, filters: [] })),
    from(table) {
      const state = { table, filters: [] };
      const q = {};
      for (const method of ['select', 'eq', 'lt', 'gte', 'limit', 'order', 'update', 'insert']) {
        q[method] = (...args) => {
          state.filters.push([method, ...args]);
          if (method === 'insert' || method === 'update') state.patch = args[0];
          return q;
        };
      }
      q.single = q.maybeSingle = () => Promise.resolve().then(() => answer(state));
      q.then = (resolve, reject) => Promise.resolve().then(() => answer(state)).then(resolve, reject);
      return q;
    },
  };
}
function paper(respond) {
  return source('src/lib/trading/paper-trading-engine.ts', { '@/lib/supabase/server': { createServiceClient: () => db(respond) } });
}
function executor(mocks = {}) {
  return source('src/lib/trading/trade-executor.ts', {
    '@/lib/supabase/server': { createServiceClient: () => db(() => ({ error: null })) },
    './pre-trade-simulation': { simulate: async () => ({ passed: true, reasons: [] }) },
    './paper-trading-engine': { findPaperExecution: async () => null, executePaperTrade: async () => receipt() },
    './idempotency': guards,
    ...mocks,
  });
}
function riskEvidence(state) {
  if (state.table === 'system_settings') return { data: notHalted };
  if (state.table === 'profiles') return { data: { plan: 'free' } };
  if (state.table === 'trading_settings') return { data: { paper_capital: 10000 } };
  if (state.table === 'trade_execution_intents') return { data: null, error: null };
  return { data: [], error: null };
}
function simulation(respond = riskEvidence) {
  return source('src/lib/trading/pre-trade-simulation.ts', {
    '@/lib/supabase/server': { createServiceClient: () => db(respond) },
    '@/lib/exchange/kraken-public': { fetchKlines: async () => {
      const now = Date.now();
      return Array.from({ length: 61 }, (_, i) => ({ timestamp: now - (60 - i) * 60000, close: 100 }));
    } },
  });
}

export { operationId, options, decision, freshDecision, receipt, guards, source, db, paper, executor, riskEvidence, simulation };
