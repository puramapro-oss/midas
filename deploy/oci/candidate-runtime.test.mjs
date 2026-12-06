import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'candidate-runtime.sh');

function run(env, dockerBody) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'midas-oci-candidate-'));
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

const healthy = `case "$1" in
  ps|pull|build|run) exit 0 ;;
  exec)
    case " $* " in
      *" pg_isready "*) exit 0 ;;
      *" psql "*) exit "$PSQL_RC" ;;
    esac
    printf '%s\\n' "$MODE"
    exit 0
    ;;
  image) printf '%s\\n' '[]'; exit 0 ;;
  rm) printf '%s\\n' "$3" >> "$DOCKER_LOG.removed"; exit 0 ;;
esac
exit 0`;

test('the candidate script refuses a foreign MIDAS container before pull', () => {
  const result = run(
    { MIDAS_OCI_CONTAINER_NAME: 'midas-oci-candidate-test' },
    'if [ "$1" = "ps" ]; then printf "%s\\n" "purama-midas-live"; fi\nexit 0',
  );
  assert.equal(result.status, 2);
  assert.match(result.stdout, /FOREIGN_CONTAINER/);
  assert.equal(result.log.includes('pull'), false);
  assert.equal(result.receipt, '');
});

test('mode 1755 applies the isolated migrations and stays off the published digest', () => {
  const result = run(
    { MIDAS_OCI_CONTAINER_NAME: 'midas-oci-candidate-test', MODE: '1755', PSQL_RC: '0' },
    healthy,
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /CANDIDATE_MIGRATIONS_APPLIED_PARTIEL/);
  const receipt = JSON.parse(result.receipt);
  assert.equal(receipt.derivedMatched, false);
  assert.match(receipt.migrations, /^APPLIED_ISOLATED:[1-9][0-9]*$/);
  const migrated = result.stderr.split('\n').filter((line) => line.startsWith('MIGRATE:'));
  const entraide = migrated.findIndex((line) => line.includes('v7.0-entraide.sql'));
  const permissions = migrated.findIndex((line) => line.includes('20261013010000_authenticated_permissions.sql'));
  const wallets = migrated.findIndex((line) => line.includes('schema.sql#wallets'));
  const atomic = migrated.findIndex((line) => line.includes('20261123020000_atomic_wallet_withdrawals.sql'));
  assert.ok(entraide >= 0 && permissions > entraide);
  assert.ok(wallets >= 0 && atomic > wallets);
  assert.equal(receipt.nixStoreMode, '1755');
  assert.equal(receipt.network, 'none');
  assert.equal(receipt.satya, false);
  assert.equal(receipt.derivedManifest, 'sha256:3fafd370a91dae8c1613f507df8b32293d13eeeb25c804f41b62035bb3e20e2e');
  assert.match(receipt.productionImageUntouched, /^purama-midas:6356c2b9478bc730523c72c98f6a9f53a164e825$/);
  const removed = fs.readFileSync(path.join(result.dir, 'docker.log.removed'), 'utf8');
  assert.match(removed, /midas-oci-candidate-test/);
  assert.equal(removed.includes('6356c2b9'), false);
  const source = fs.readFileSync(script, 'utf8');
  assert.equal(/docker (system prune|volume rm|rmi|compose)/.test(source), false);
});

test('mode 1775 does not run migrations', () => {
  const result = run(
    { MIDAS_OCI_CONTAINER_NAME: 'midas-oci-candidate-test', MODE: '1775', PSQL_RC: '0' },
    healthy,
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /CANDIDATE_LAYER_NOT_APPLIED/);
  const receipt = JSON.parse(result.receipt);
  assert.equal(receipt.nixStoreMode, '1775');
  assert.equal(receipt.derivedMatched, false);
  assert.equal(receipt.satya, false);
  assert.equal(receipt.migrations, 'NOT_RUN');
  assert.equal(result.log.includes(' psql '), false);
});

test('a failing migration stays partial and names the file', () => {
  const result = run(
    { MIDAS_OCI_CONTAINER_NAME: 'midas-oci-candidate-test', MODE: '1755', PSQL_RC: '1' },
    healthy,
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /CANDIDATE_MIGRATIONS_FAILED/);
  const receipt = JSON.parse(result.receipt);
  assert.match(receipt.migrations, /^FAILED_ISOLATED:001_initial_schema\.sql$/);
  assert.equal(receipt.derivedMatched, false);
  assert.equal(receipt.satya, false);
});
