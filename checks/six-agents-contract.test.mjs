import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const agents = ['technical', 'sentiment', 'onchain', 'calendar', 'pattern', 'risk'];

test('the six canonical agents stay present and financially inert', () => {
  const contracts = fs.readFileSync(path.join(root, 'src/lib/intelligence/world/contracts.ts'), 'utf8');
  assert.match(contracts, /export const EXISTING_MIDAS_AGENTS = \[\s*'technical',\s*'sentiment',\s*'onchain',\s*'calendar',\s*'pattern',\s*'risk',\s*\] as const;/);
  for (const agent of agents) {
    assert.equal(fs.existsSync(path.join(root, 'src/lib/agents', `${agent}-agent.ts`)), true, agent);
  }
  const directory = path.join(root, 'src/lib/agents');
  const files = fs.readdirSync(directory).filter(name => name.endsWith('.ts'));
  const combined = files.map(name => fs.readFileSync(path.join(directory, name), 'utf8')).join('\n');
  assert.equal(/financialAuthority\s*:\s*true/.test(combined), false);
  assert.match(fs.readFileSync(path.join(directory, 'risk-agent.ts'), 'utf8'), /approved_by_shield|criticalFailures/);
});
