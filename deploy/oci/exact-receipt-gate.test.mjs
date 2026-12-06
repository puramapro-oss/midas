import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'exact-receipt-gate.mjs');

function run(receipt) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'midas-oci-gate-'));
  const file = path.join(dir, 'receipt.json');
  if (receipt !== undefined) fs.writeFileSync(file, JSON.stringify(receipt));
  return spawnSync(process.execPath, [script], {
    env: { ...process.env, MIDAS_OCI_RECEIPT: receipt === undefined ? '' : file },
    encoding: 'utf8',
  });
}

const ready = {
  derivedMatched: true,
  derivedMatchedReason: 'INSPECT_ID_EQUALS_4e45305d',
  nixStoreMode: '1755',
  migrations: 'APPLIED_ISOLATED:56',
  network: 'none',
  isolatedRollback: 'SCHEMA_RESTORED:4',
  satya: false,
};

test('a partial receipt does not confirm digest 3fafd370', () => {
  const result = run({ ...ready, derivedMatched: false, nixStoreMode: '1775', migrations: 'NOT_RUN' });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /EXACT_DIGEST_UNCONFIRMED/);
});

test('migrations without the isolated schema restore do not confirm the receipt', () => {
  const result = run({ ...ready, isolatedRollback: 'NOT_RUN' });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /EXACT_DIGEST_UNCONFIRMED/);
});

test('the gate reads only a complete isolated receipt and keeps satya false', () => {
  const result = run(ready);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /EXACT_RUNTIME_RECEIPT_READ/);
  const forced = run({ ...ready, satya: true });
  assert.equal(forced.status, 1);
});
