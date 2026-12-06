import assert from 'node:assert/strict';
import test from 'node:test';
import { reportStorage } from './storage-report.mjs';

test('storage report refuses deletion and removes nothing', () => {
  assert.throws(() => reportStorage(['--delete']), /DELETION_REFUSED/);
  const result = reportStorage([]);
  assert.equal(result.deleted, 0);
  assert.ok(result.targets.includes('/'));
  assert.match(result.df, /Filesystem/);
});
