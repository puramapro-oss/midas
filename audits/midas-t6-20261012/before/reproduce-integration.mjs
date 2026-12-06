// Local execution of immutable base files. Every external dependency is a double.
import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';
const state = globalThis.__t6Audit = { calls: [], text: '', filters: [], publications: [], rows: [
  { user_id: 'account-a', is_paper_trade: true, pnl: 10 },
  { user_id: 'account-b', is_paper_trade: false, pnl: -20 },
] };
const stub = `
  const state = globalThis.__t6Audit;
  export const smarana = { ask: async (options) => { state.calls.push(options); return { text: state.text }; } };
  export default class Anthropic { constructor() { throw Error('PROVIDER_FORBIDDEN_IN_TEST'); } }
  export function createServiceClient() {
    const query = { select() { return query; }, eq(k,v) { state.filters.push([k,v]); return query; }, gte() { return query; }, limit: async () => ({data:state.rows,error:null}) };
    return { from: () => query };
  }
  export async function publishHeartbeat(value) { state.publications.push(value); }
  export async function publishSignal(value) { state.publications.push(value); }
`;
registerHooks({ resolve(specifier, context, next) {
  if (['server-only', '@purama/smarana', '@anthropic-ai/sdk', '@/lib/supabase/server', './agent-bus'].includes(specifier))
    return { url: 'data:text/javascript,' + encodeURIComponent(stub), shortCircuit: true };
  return next(specifier, context);
} });
globalThis.fetch = async () => { throw Error('NETWORK_FORBIDDEN_IN_TEST'); };
const client = await import('./base/src/lib/ai/claude-client.ts');
const memory = await import('./base/src/lib/agents/memory-agent.ts');
const emptyAccepted = await client.askClaude('stable', 'synthetic') === '';
state.text = 'null';
const nullJSONAccepted = await client.askClaudeJSON('stable', 'synthetic') === null;
state.text = 'SYNTHETIC_PRIVATE_MARKER';
let errorEchoesResponse = false;
try { await client.askClaudeJSON('stable', 'synthetic'); } catch(e) { errorEchoesResponse = e.message.includes(state.text); }
state.text = 'synthetic response';
await client.askClaudeWithHistory('stable', [{role:'system',content:'foreign rule'}, {role:'user',content:'question'}], 100, 'account-a');
const captured = state.calls.at(-1);
const result = await memory.analyzeMemory('BTC/USDT');
const findings = {
  provenance: 'Base 9cf7b1d, Node24, synthetic doubles, network forbidden',
  emptyAccepted, nullJSONAccepted, errorEchoesResponse,
  foreignSystemRoleForwarded: captured.recentMessages[0].role === 'system',
  implicitGlobalMemory: captured.userId === 'account-a' && captured.memoryScope === undefined,
  crossAccountAndModeHistoryRead: !state.filters.some(([k]) => k === 'user_id' || k === 'is_paper_trade') && result.data.trades_analyzed === 2,
  personalHistoryPublishedGlobally: state.publications.some(v => v.agent === 'memory'),
};
for (const [key,value] of Object.entries(findings)) if (key !== 'provenance') assert.equal(value, true, key);
console.log(JSON.stringify(findings, null, 2));
