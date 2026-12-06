import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'isolated-runtime.sh');

function run(env, dockerBody) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'midas-oci-'));
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'docker'), `#!/bin/sh\nprintf '%s\\n' "$*" >> "$DOCKER_LOG"\n${dockerBody}\n`, { mode: 0o755 });
  const receipt = path.join(dir, 'receipt.json');
  const result = spawnSync('bash', [script], {
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      DOCKER_LOG: path.join(dir, 'docker.log'),
      MIDAS_OCI_RECEIPT: receipt,
      ...env,
    },
    encoding: 'utf8',
  });
  return {
    ...result,
    dir,
    log: fs.existsSync(path.join(dir, 'docker.log')) ? fs.readFileSync(path.join(dir, 'docker.log'), 'utf8') : '',
    receipt: fs.existsSync(receipt) ? fs.readFileSync(receipt, 'utf8') : '',
  };
}

test('the script refuses a foreign MIDAS container before pull', () => {
  const result = run(
    { MIDAS_OCI_CONTAINER_NAME: 'midas-oci-qualify-test' },
    'if [ "$1" = "ps" ]; then printf "%s\\n" "purama-midas-live"; fi\nexit 0',
  );
  assert.equal(result.status, 2);
  assert.match(result.stdout, /FOREIGN_CONTAINER/);
  assert.equal(result.log.includes('pull'), false);
  assert.equal(result.receipt, '');
});

test('a healthy parent is recorded as partial and removed by name only', () => {
  const result = run(
    { MIDAS_OCI_CONTAINER_NAME: 'midas-oci-qualify-test' },
    `case "$1" in
      ps) exit 0 ;;
      pull|run) exit 0 ;;
      exec) if [ "$3" = "pg_isready" ]; then exit 0; fi; printf '%s\\n' 1775; exit 0 ;;
      image) printf '%s\\n' '["supabase/postgres@sha256:caae3d066f437332d593011e3e7ecf78ab005ce9b89378efd53f97f0410563ad"]'; exit 0 ;;
      rm) printf '%s\\n' "$3" >> "$DOCKER_LOG.removed"; exit 0 ;;
    esac
    exit 0`,
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /PARTIEL_PARENT_RUNTIME/);
  const receipt = JSON.parse(result.receipt);
  assert.equal(receipt.derivedMatched, false);
  assert.equal(receipt.migrations, 'NOT_RUN');
  assert.equal(receipt.nixStoreMode, '1775');
  assert.equal(receipt.satya, false);
  assert.match(receipt.productionImageUntouched, /^purama-midas:6356c2b9478bc730523c72c98f6a9f53a164e825$/);
  const removed = fs.readFileSync(path.join(result.dir, 'docker.log.removed'), 'utf8');
  assert.match(removed, /midas-oci-qualify-test/);
  assert.equal(removed.includes('6356c2b9'), false);
  assert.equal(receipt.derivedMatchedReason, 'PARENT_PULL_IS_NOT_DIGEST_3fafd370');
  const source = fs.readFileSync(script, 'utf8');
  assert.equal(/docker (system prune|volume rm|rmi|compose)/.test(source), false);
});

test('a parent mode other than upstream 1775 is unexpected', () => {
  const result = run(
    { MIDAS_OCI_CONTAINER_NAME: 'midas-oci-qualify-test' },
    `case "$1" in
      ps) exit 0 ;;
      pull|run) exit 0 ;;
      exec) if [ "$3" = "pg_isready" ]; then exit 0; fi; printf '%s\\n' 1755; exit 0 ;;
      image) printf '%s\\n' '["supabase/postgres@sha256:caae3d066f437332d593011e3e7ecf78ab005ce9b89378efd53f97f0410563ad"]'; exit 0 ;;
      rm) exit 0 ;;
    esac
    exit 0`,
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /PARENT_MODE_UNEXPECTED/);
  const receipt = JSON.parse(result.receipt);
  assert.equal(receipt.nixStoreMode, '1755');
  assert.equal(receipt.derivedMatched, false);
  assert.equal(receipt.satya, false);
});
