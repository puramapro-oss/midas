import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'docker-root-space-release.sh');
const image = 'sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3';

function run(args, env = {}) {
  return spawnSync('bash', [script, ...args], {
    env: { ...process.env, ...env },
    encoding: 'utf8',
  });
}

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'midas-docker-root-'));
  const stamp = '20261206T200247Z';
  const liveDocker = path.join(root, 'live-docker');
  const liveContainerd = path.join(root, 'live-containerd');
  const copyDocker = path.join(root, 'copy-docker');
  const copyContainerd = path.join(root, 'copy-containerd');
  const rollbackDocker = path.join(root, `docker.rollback-${stamp}`);
  const rollbackContainerd = path.join(root, `containerd.rollback-${stamp}`);
  for (const dir of [liveDocker, liveContainerd, copyDocker, copyContainerd, rollbackDocker, rollbackContainerd]) {
    fs.mkdirSync(dir);
  }
  fs.writeFileSync(path.join(liveContainerd, 'blob'), 'image-bytes');
  fs.writeFileSync(path.join(copyContainerd, 'blob'), 'image-bytes');
  fs.writeFileSync(path.join(rollbackDocker, 'original'), 'keep-until-copy-matches');
  const proof = path.join(root, 'proof.txt');
  fs.writeFileSync(proof, `MOVE_OK stamp=${stamp} deleted=false\n`);
  return {
    root,
    env: {
      MIDAS_RELEASE_PROOF: proof,
      MIDAS_RELEASE_LIVE_DOCKER: liveDocker,
      MIDAS_RELEASE_LIVE_CONTAINERD: liveContainerd,
      MIDAS_RELEASE_COPY_DOCKER: copyDocker,
      MIDAS_RELEASE_COPY_CONTAINERD: copyContainerd,
      MIDAS_RELEASE_ROLLBACK_DOCKER: rollbackDocker,
      MIDAS_RELEASE_ROLLBACK_CONTAINERD: rollbackContainerd,
      MIDAS_RELEASE_IMAGE_ID: image,
      MIDAS_RELEASE_BLOB_REL: 'blob',
    },
    rollbackDocker,
    rollbackContainerd,
    copyDocker,
  };
}

test('release stays refused without an explicit flag', () => {
  const plain = run([]);
  assert.equal(plain.status, 2);
  assert.match(plain.stdout, /SPACE_RELEASE_NOT_AUTHORIZED/);
  const flagged = run(['release']);
  assert.equal(flagged.status, 2);
  assert.match(flagged.stdout, /SPACE_RELEASE_NOT_AUTHORIZED/);
});

test('plan keeps the recoverable copy and does not delete it', () => {
  const sample = fixture();
  const result = run(['plan'], sample.env);
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.match(result.stdout, /PLAN_OK/);
  assert.equal(fs.existsSync(sample.rollbackDocker), true);
  assert.equal(fs.existsSync(sample.copyDocker), true);
});

test('release removes only the rollback names after the copy matches', () => {
  const sample = fixture();
  const result = run(['release'], { ...sample.env, MIDAS_SPACE_RELEASE: '1' });
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.match(result.stdout, /SPACE_RELEASED/);
  assert.equal(fs.existsSync(sample.rollbackDocker), false);
  assert.equal(fs.existsSync(sample.rollbackContainerd), false);
  assert.equal(fs.existsSync(path.join(sample.copyDocker, '..', 'copy-docker')), true);
  assert.equal(fs.readFileSync(path.join(sample.env.MIDAS_RELEASE_COPY_CONTAINERD, 'blob'), 'utf8'), 'image-bytes');
});

test('a byte mismatch and a backup path are refused', () => {
  const sample = fixture();
  fs.writeFileSync(path.join(sample.env.MIDAS_RELEASE_COPY_DOCKER, 'extra'), 'x');
  const mismatch = run(['plan'], sample.env);
  assert.equal(mismatch.status, 2);
  assert.match(mismatch.stdout, /REFUSED_BYTES/);
  const backup = fixture();
  backup.env.MIDAS_RELEASE_COPY_DOCKER = '/srv/purama-data/backup-staging/docker';
  const refused = run(['plan'], backup.env);
  assert.equal(refused.status, 2);
  assert.match(refused.stdout, /REFUSED_BACKUP_PATH/);
});
