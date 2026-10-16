import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

test('production encryption gate accepts only one complete AES-256 hex key without printing it', () => {
  const source = readFileSync(new URL('./production-preflight.sh', import.meta.url), 'utf8');
  const helper = source.match(/encryption_key_is_valid\(\) \{[\s\S]*?\n\}/)?.[0];
  assert.ok(helper);
  const directory = mkdtempSync(join(tmpdir(), 'midas-encryption-gate-'));
  const path = join(directory, 'fixture');
  try {
    for (const [content, expected] of [
      ['', false], ['ENCRYPTION_KEY=example\n', false],
      [`ENCRYPTION_KEY=${'a'.repeat(63)}\n`, false],
      [`ENCRYPTION_KEY=${'g'.repeat(64)}\n`, false],
      [`ENCRYPTION_KEY=${'ab'.repeat(32)}\n`, true],
      [`ENCRYPTION_KEY=${'ab'.repeat(32)}\nENCRYPTION_KEY=${'cd'.repeat(32)}\n`, false],
    ]) {
      writeFileSync(path, content, { mode: 0o600 });
      const result = spawnSync('bash', ['-c', helper + '\nencryption_key_is_valid "$1"', 'test', path], { encoding: 'utf8' });
      assert.equal(result.status === 0, expected); assert.equal(result.stdout, ''); assert.equal(result.stderr, '');
    }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
