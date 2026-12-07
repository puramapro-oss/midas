import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { planNextProductionRestore } from './next-production-restore.mjs';

test('the next production restore stays unlaunched and keeps both images', () => {
  const source = fs.readFileSync(new URL('./next-production-restore.mjs', import.meta.url), 'utf8');
  assert.equal(source.includes('ssh '), false);
  assert.equal(source.includes('docker rmi'), false);
  assert.equal(source.includes('rm -rf'), false);
  const plan = planNextProductionRestore();
  assert.equal(plan.launch, false);
  assert.equal(plan.loadsImage, false);
  assert.equal(plan.deletesBackups, false);
  assert.equal(plan.touchesUnstableSsd, false);
  assert.equal(plan.measuresProductionRto, false);
  assert.equal(plan.transaction_rpo, 'NOT_MEASURED');
  assert.equal(plan.production_rto, 'NOT_MEASURED');
  assert.equal(plan.satya, false);
  assert.equal(plan.financialAuthority, false);
  assert.equal(plan.liveTradingEnabled, false);
  assert.equal(plan.successor, 'NOT_AUTHORIZED');
  assert.equal(plan.running.commit, 'a35fd50694b0acc6b2b4dae35642bd2aecdd6f10');
  assert.equal(plan.running.image, 'sha256:3adab62a5384b0416c4fa8cbfd1ffafd45925bfb2665f56e22d5077ed6aea085');
  assert.equal(plan.rollback.image, 'sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3');
  assert.match(plan.rollback.command, /6356c2b9478bc730523c72c98f6a9f53a164e825/);
  assert.equal(plan.preserved.length, 3);
});
