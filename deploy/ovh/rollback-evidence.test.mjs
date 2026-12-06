import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

test('isolated restore measurements stay distinct from production RTO', () => {
  const measured = JSON.parse(fs.readFileSync(path.join(here, 'fixtures/restore-dec05-measured.json'), 'utf8'));
  assert.equal(measured.lot, '20261205T220346Z');
  assert.equal(measured.rows, 24421);
  assert.equal(measured.restore_rc, 0);
  assert.deepEqual(measured.isolated_pg_restore_seconds, [4.941, 2.02]);
  assert.equal(measured.transaction_rpo, 'NOT_MEASURED');
  assert.equal(measured.production_rto, 'NOT_MEASURED');
  assert.equal(measured.directory_gap_is_not_rpo, true);
  assert.equal(measured.satya, false);
  assert.equal(measured.financialAuthority, false);
  assert.equal(measured.orders, 0);
  const procedure = fs.readFileSync(path.join(here, 'ROLLBACK-PRODUCTION-PREP.md'), 'utf8');
  assert.match(procedure, new RegExp(measured.production_image_kept));
  assert.match(procedure, /non exécuté/);
  assert.match(procedure, /NOT_MEASURED/);
  const merge = fs.readFileSync(path.join(here, 'PR-44-MERGE-PREP.md'), 'utf8');
  assert.match(merge, /non fusionnée/);
  assert.match(merge, /n'exécute pas `gh pr merge`/);
  const deploy = fs.readFileSync(path.join(here, 'OVH-DEPLOY-PREP.md'), 'utf8');
  assert.match(deploy, /non exécuté/);
  assert.match(deploy, /6356c2b9478bc730523c72c98f6a9f53a164e825/);
  assert.match(deploy, /ne se connecte pas à OVH/);
});
