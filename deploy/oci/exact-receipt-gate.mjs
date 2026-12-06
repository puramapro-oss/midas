import fs from 'node:fs';

const receiptPath = process.env.MIDAS_OCI_RECEIPT ?? '';
if (!receiptPath || /purama-midas|6356c2b9/.test(receiptPath)) {
  process.stdout.write('REFUSED_RECEIPT_PATH\n');
  process.exit(2);
}

let receipt;
try {
  receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
} catch {
  process.stdout.write('EXACT_RECEIPT_UNREADABLE\n');
  process.exit(1);
}

const migrations = String(receipt.migrations ?? '');
const rollback = String(receipt.isolatedRollback ?? '');
const reasons = new Set([
  'INSPECT_ID_EQUALS_4e45305d',
  'INSPECT_ID_EQUALS_3fafd370',
  'INSPECT_CONTAINS_3fafd370_AND_4e45305d',
]);
const ok = receipt.derivedMatched === true
  && reasons.has(receipt.derivedMatchedReason)
  && receipt.nixStoreMode === '1755'
  && /^APPLIED_ISOLATED:[1-9][0-9]*$/.test(migrations)
  && /^SCHEMA_RESTORED:[1-9][0-9]*$/.test(rollback)
  && receipt.network === 'none'
  && receipt.satya === false;

if (!ok) {
  process.stdout.write('EXACT_DIGEST_UNCONFIRMED\n');
  process.exit(1);
}

process.stdout.write('EXACT_RUNTIME_RECEIPT_READ\n');
