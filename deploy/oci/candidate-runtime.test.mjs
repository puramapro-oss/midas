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
      *" SELECT count(*) FROM pg_tables WHERE schemaname = 'public'"*) printf '%s\\n' 4; exit 0 ;;
      *" CREATE DATABASE "*|*" DROP DATABASE "*|*" pg_dump "*) exit 0 ;;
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
  assert.equal(receipt.isolatedRollback, 'SCHEMA_RESTORED:4');
  assert.equal(receipt.satya, false);
  assert.match(result.log, /pg_dump/);
  assert.match(result.log, /CREATE DATABASE midas_restore_probe/);
  assert.match(result.log, /DROP DATABASE IF EXISTS midas_restore_probe/);
  assert.equal(receipt.derivedManifest, 'sha256:3fafd370a91dae8c1613f507df8b32293d13eeeb25c804f41b62035bb3e20e2e');
  assert.match(receipt.productionImageUntouched, /^purama-midas:6356c2b9478bc730523c72c98f6a9f53a164e825$/);
  const removed = fs.readFileSync(path.join(result.dir, 'docker.log.removed'), 'utf8');
  assert.match(removed, /midas-oci-candidate-test/);
  assert.equal(removed.includes('6356c2b9'), false);
  const source = fs.readFileSync(script, 'utf8');
  assert.equal(/docker (system prune|volume rm|rmi|compose)/.test(source), false);
  const dump = source.split('\n').find((line) => line.includes('pg_dump -U'));
  assert.match(dump, /--schema-only --schema=extensions --schema=auth --schema=midas --schema=public --no-owner --no-acl/);
  assert.equal(dump.includes('--clean'), false);
  assert.equal(dump.includes('POSTGRES_PASSWORD'), true);
  assert.match(source, /DROP SCHEMA IF EXISTS public CASCADE/);
  assert.match(source, /CREATE SCHEMA public;/);
  assert.match(source, /CREATE DATABASE midas_restore_probe;/);
  assert.equal(source.includes('TEMPLATE postgres'), false);
  const commands = source.replace(/#[^\n]*/g, '');
  assert.equal(commands.includes('pg_terminate_backend'), false);
  assert.match(source, /pg_isready -q -h 127\.0\.0\.1/);
  assert.equal(source.includes('pg_isready -q;'), false);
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
  assert.equal(receipt.isolatedRollback, 'NOT_RUN');
  assert.equal(result.log.includes(' psql '), false);
  assert.equal(result.log.includes('pg_dump'), false);
});

test('an exact image id that is not the published config does not run migrations', () => {
  const result = run(
    { MIDAS_OCI_CONTAINER_NAME: 'midas-oci-exact-test', MIDAS_OCI_EXACT_IMAGE: 'midas-oci-exact:midas-oci-exact-test', MODE: '1755', PSQL_RC: '0' },
    healthy,
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /EXACT_CONFIG_NOT_LOADED/);
  const receipt = JSON.parse(result.receipt);
  assert.equal(receipt.derivedMatched, false);
  assert.equal(receipt.derivedMatchedReason, 'INSPECT_ID_DIFFERS_FROM_4e45305d');
  assert.equal(receipt.migrations, 'NOT_RUN');
  assert.equal(receipt.isolatedRollback, 'NOT_RUN');
  assert.equal(receipt.observedId, 'UNAVAILABLE');
  assert.equal(result.log.includes(' psql '), false);
  assert.equal(result.log.includes(' pull '), false);
});

test('an inspected id equal to 4e45305d is the only derivedMatched true path', () => {
  const exact = 'sha256:4e45305de8dcfd0e7f26dfd2dacb25c00200747fb1515bd11437ef5b106d2680';
  const needle = "image) printf '%s\\n' '[]'; exit 0 ;;";
  assert.notEqual(healthy.indexOf(needle), -1);
  const body = healthy.replace(needle, `image) printf '%s\\n' '${exact}'; exit 0 ;;`);
  const result = run(
    { MIDAS_OCI_CONTAINER_NAME: 'midas-oci-exact-match', MIDAS_OCI_EXACT_IMAGE: 'midas-oci-exact:midas-oci-exact-match', MODE: '1755', PSQL_RC: '0' },
    body,
  );
  assert.equal(result.status, 0, result.stderr);
  const receipt = JSON.parse(result.receipt);
  assert.equal(receipt.derivedMatched, true);
  assert.equal(receipt.derivedMatchedReason, 'INSPECT_ID_EQUALS_4e45305d');
  assert.match(receipt.migrations, /^APPLIED_ISOLATED:[1-9][0-9]*$/);
  assert.equal(receipt.isolatedRollback, 'SCHEMA_RESTORED:4');
  assert.equal(receipt.satya, false);
  assert.equal(result.log.includes(' pull '), false);
  assert.equal(result.log.includes(' build '), false);
});

test('a containerd wrapper id matches when inspect lists both published digests', () => {
  const wrapper = 'sha256:35728a78a406d910d031cf040a2ef4cd598308384a568fafcf2bfa40754a416c';
  const manifest = 'sha256:3fafd370a91dae8c1613f507df8b32293d13eeeb25c804f41b62035bb3e20e2e';
  const config = 'sha256:4e45305de8dcfd0e7f26dfd2dacb25c00200747fb1515bd11437ef5b106d2680';
  const payload = JSON.stringify([{ Id: wrapper, Descriptor: { digest: manifest }, ConfigDescriptor: { digest: config } }]);
  const needle = "image) printf '%s\\n' '[]'; exit 0 ;;";
  const body = healthy.replace(needle, `image) printf '%s\\n' '${payload}'; exit 0 ;;`);
  const result = run(
    { MIDAS_OCI_CONTAINER_NAME: 'midas-oci-exact-wrap', MIDAS_OCI_EXACT_IMAGE: 'midas-oci-exact:midas-oci-exact-wrap', MODE: '1755', PSQL_RC: '0' },
    body,
  );
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  const receipt = JSON.parse(result.receipt);
  assert.equal(receipt.derivedMatched, true);
  assert.equal(receipt.derivedMatchedReason, 'INSPECT_CONTAINS_3fafd370_AND_4e45305d');
  assert.equal(receipt.observedId, undefined);
  assert.match(receipt.migrations, /^APPLIED_ISOLATED:[1-9][0-9]*$/);
  assert.equal(receipt.isolatedRollback, 'SCHEMA_RESTORED:4');
  assert.equal(receipt.satya, false);
});

test('an exact config id with parent mode 1775 is not an image qualification', () => {
  const exact = 'sha256:4e45305de8dcfd0e7f26dfd2dacb25c00200747fb1515bd11437ef5b106d2680';
  const needle = "image) printf '%s\\n' '[]'; exit 0 ;;";
  const body = healthy.replace(needle, `image) printf '%s\\n' '${exact}'; exit 0 ;;`);
  const result = run(
    { MIDAS_OCI_CONTAINER_NAME: 'midas-oci-exact-mode', MIDAS_OCI_EXACT_IMAGE: 'midas-oci-exact:midas-oci-exact-mode', MODE: '1775', PSQL_RC: '0' },
    body,
  );
  assert.equal(result.status, 1);
  const receipt = JSON.parse(result.receipt);
  assert.equal(receipt.derivedMatched, true);
  assert.equal(receipt.derivedMatchedReason, 'INSPECT_ID_EQUALS_4e45305d');
  assert.equal(receipt.nixStoreMode, '1775');
  assert.equal(receipt.migrations, 'NOT_RUN');
  assert.equal(receipt.isolatedRollback, 'NOT_RUN');
  assert.equal(receipt.status, 'CANDIDATE_LAYER_NOT_APPLIED');
  assert.equal(receipt.satya, false);
  assert.equal(result.log.includes(' psql '), false);
  assert.equal(result.log.includes('pg_dump'), false);
});

test('the built candidate still records why its id is not the published digest', () => {
  const result = run(
    { MIDAS_OCI_CONTAINER_NAME: 'midas-oci-candidate-test', MODE: '1755', PSQL_RC: '0' },
    healthy,
  );
  assert.equal(result.status, 0, result.stderr);
  const receipt = JSON.parse(result.receipt);
  assert.equal(receipt.derivedMatched, false);
  assert.equal(receipt.derivedMatchedReason, 'DOCKER_BUILD_DOES_NOT_REPRODUCE_4e45305d');
  assert.equal(receipt.isolatedRollback, 'SCHEMA_RESTORED:4');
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
  assert.equal(receipt.isolatedRollback, 'NOT_RUN');
  assert.equal(receipt.derivedMatched, false);
  assert.equal(receipt.satya, false);
  assert.equal(result.log.includes('pg_dump'), false);
});

test('psql command tags stay out of the isolated rollback receipt', () => {
  const noisy = healthy.replace(
    '*" psql "*) exit "$PSQL_RC" ;;',
    '*" psql "*) printf \'%s\\n\' \'CREATE TABLE\'; exit "$PSQL_RC" ;;',
  );
  const result = run(
    { MIDAS_OCI_CONTAINER_NAME: 'midas-oci-candidate-test', MODE: '1755', PSQL_RC: '0' },
    noisy,
  );
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const receipt = JSON.parse(result.receipt);
  assert.equal(receipt.isolatedRollback, 'SCHEMA_RESTORED:4');
  assert.equal(receipt.status, 'CANDIDATE_MIGRATIONS_APPLIED_PARTIEL');
});

test('a public schema restore with unequal table counts fails closed', () => {
  const arm = `*" SELECT count(*) FROM pg_tables WHERE schemaname = 'public'"*) printf '%s\\n' 4; exit 0 ;;`;
  const flip = `*" SELECT count(*) FROM pg_tables WHERE schemaname = 'public'"*)
    if [ ! -f "$DOCKER_LOG.counts" ]; then printf '%s\\n' 4; else printf '%s\\n' 9; fi
    printf '%s\\n' x >> "$DOCKER_LOG.counts"
    exit 0 ;;`;
  assert.notEqual(healthy.indexOf(arm), -1);
  const result = run(
    { MIDAS_OCI_CONTAINER_NAME: 'midas-oci-candidate-test', MODE: '1755', PSQL_RC: '0' },
    healthy.replace(arm, flip),
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /CANDIDATE_RESTORE_FAILED/);
  const receipt = JSON.parse(result.receipt);
  assert.equal(receipt.status, 'CANDIDATE_RESTORE_FAILED');
  assert.equal(receipt.isolatedRollback, 'CANDIDATE_RESTORE_FAILED');
  assert.match(receipt.migrations, /^APPLIED_ISOLATED:[1-9][0-9]*$/);
  assert.match(result.log, /DROP DATABASE IF EXISTS midas_restore_probe/);
  assert.equal(receipt.satya, false);
  assert.equal(/docker (system prune|volume rm|rmi|compose)/.test(fs.readFileSync(script, 'utf8')), false);
});
