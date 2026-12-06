import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'exact-runtime.sh');

test('exact load records a docker id mismatch and does not migrate', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'midas-oci-exact-'));
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  const archive = path.join(dir, 'archive.tar');
  fs.writeFileSync(archive, 'not-a-production-image');
  fs.writeFileSync(path.join(bin, 'docker'), `#!/bin/sh
printf '%s\\n' "$*" >> "$DOCKER_LOG"
if [ "$1" = "ps" ]; then exit 0; fi
if [ "$1" = "load" ]; then exit 0; fi
if [ "$1" = "image" ]; then printf '%s\\n' '[]'; exit 0; fi
if [ "$1" = "rm" ]; then exit 0; fi
exit 0
`, { mode: 0o755 });
  const receipt = path.join(dir, 'receipt.json');
  const result = spawnSync('bash', [script], {
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      DOCKER_LOG: path.join(dir, 'docker.log'),
      MIDAS_OCI_CONTAINER_NAME: 'midas-oci-exact-test',
      MIDAS_OCI_EXACT_ARCHIVE: archive,
      MIDAS_OCI_RECEIPT: receipt,
    },
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /EXACT_CONFIG_NOT_LOADED/);
  const parsed = JSON.parse(fs.readFileSync(receipt, 'utf8'));
  assert.equal(parsed.derivedMatched, false);
  assert.equal(parsed.migrations, 'NOT_RUN');
  assert.equal(parsed.satya, false);
  const log = fs.readFileSync(path.join(dir, 'docker.log'), 'utf8');
  assert.match(log, /load -i /);
  assert.equal(log.includes(' psql '), false);
  assert.equal(fs.readFileSync(script, 'utf8').includes('docker rmi'), false);
});

test('exact runtime refuses the production image tag', () => {
  const result = spawnSync('bash', [script], {
    env: { ...process.env, MIDAS_OCI_CONTAINER_NAME: 'midas-oci-exact-6356c2b9', MIDAS_OCI_RECEIPT: '/tmp/midas-oci-exact-receipt.json' },
    encoding: 'utf8',
  });
  assert.equal(result.status, 2);
  assert.match(result.stdout, /PRODUCTION_IMAGE_SELECTED/);
});
