import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

test('public contract, middleware and compose keep automated trading unauthorized', () => {
  assert.match(read('src/app/page.tsx'), /ne déclenche aucune opération/);
  assert.match(read('src/app/legal/disclaimer/page.tsx'), /exécution d&apos;ordre/);
  assert.match(read('src/app/legal/mentions/page.tsx'), /aucun conseil en investissement/);
  assert.match(read('src/middleware.ts'), /simulation éducative/);
  assert.ok(read('deploy/ovh/compose.yaml').match(/LIVE_TRADING_ENABLED: "false"/g).length >= 4);
  const route = read('src/app/api/analysis/coordinator/route.ts');
  assert.match(route, /bindSixAgentsToSharedRisk/);
  assert.match(route, /AUTOMATED_TRADING_NOT_QUALIFIED/);
  assert.equal(read('src/lib/intelligence/world/shared-risk-binding.ts').includes('financialAuthority: true'), false);
});
