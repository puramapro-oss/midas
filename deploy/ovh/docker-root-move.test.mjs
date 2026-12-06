import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'docker-root-move.sh');
const source = fs.readFileSync(script, 'utf8');

function run(args, env = {}) {
  return spawnSync('bash', [script, ...args], {
    env: { ...process.env, ...env },
    encoding: 'utf8',
  });
}

test('the mover refuses every production invocation', () => {
  const result = run([]);
  assert.equal(result.status, 2);
  assert.match(result.stdout, /PRODUCTION_MOVE_NOT_AUTHORIZED/);
  assert.equal(source.includes('ssh '), false);
  assert.equal(source.includes('systemctl'), false);
  assert.equal(source.includes('tune2fs'), false);
  assert.equal(source.includes('mkfs'), false);
  assert.equal(source.includes('docker system prune'), false);
  assert.equal(source.includes('--remove-source-files'), false);
  assert.match(source, /rsync/);
  assert.match(source, /-aH --numeric-ids/);
  assert.match(source, /openrsync/);
  assert.match(source, /--xattrs/);
  const commands = source.replace(/#[^\n]*/g, '');
  assert.equal(commands.includes('--extended-attributes'), false);
});

test('a missing or root-disk mount blocks the docker start guard', () => {
  const missing = run(['guard']);
  assert.equal(missing.status, 1);
  assert.match(missing.stdout, /REFUSED_MOUNT/);
  const rootDisk = run(['guard'], {
    MIDAS_MOUNT_SOURCE: '/dev/sda1',
    MIDAS_MOUNT_FSTYPE: 'ext4',
    MIDAS_MOUNT_OPTIONS: 'rw,relatime',
    MIDAS_MOUNT_TARGET: '/srv/purama-data',
  });
  assert.equal(rootDisk.status, 1);
  const readOnly = run(['guard'], {
    MIDAS_MOUNT_SOURCE: '/dev/sdb',
    MIDAS_MOUNT_FSTYPE: 'ext4',
    MIDAS_MOUNT_OPTIONS: 'ro,relatime',
    MIDAS_MOUNT_TARGET: '/srv/purama-data',
  });
  assert.equal(readOnly.status, 1);
  const accepted = run(['guard'], {
    MIDAS_MOUNT_SOURCE: 'UUID=eb97ed04-f6ad-43e4-b3f0-9d2b0d54d367',
    MIDAS_MOUNT_FSTYPE: 'ext4',
    MIDAS_MOUNT_OPTIONS: 'rw,relatime,errors=remount-ro',
    MIDAS_MOUNT_TARGET: '/srv/purama-data',
  });
  assert.equal(accepted.status, 0, accepted.stderr);
  assert.match(accepted.stdout, /MOUNT_ACCEPTED/);
});

test('the unit drop-in requires the data disk before docker starts', () => {
  const result = run(['unit']);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /RequiresMountsFor=\/srv\/purama-data/);
  assert.match(result.stdout, /ConditionPathIsMountPoint=\/srv\/purama-data/);
  assert.match(result.stdout, /midas-docker-root-guard/);
});

test('an isolated copy keeps hard links, the symlink, the mode, and the original', () => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'midas-docker-root-'));
  const result = run(['isolate'], { MIDAS_DOCKER_FIXTURE: fixture });
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const receipt = JSON.parse(result.stdout);
  assert.equal(receipt.status, 'ISOLATED_COPY_OK');
  assert.equal(receipt.hardlinkPreserved, true);
  assert.equal(receipt.symlinkPreserved, true);
  assert.equal(receipt.modePreserved, true);
  assert.equal(receipt.rollback, 'RESTORED_POINTER');
  assert.equal(receipt.originalRetained, true);
  assert.equal(receipt.productionMove, false);
  assert.equal(receipt.satya, false);
  assert.ok(receipt.xattr === 'preserved' || receipt.xattr === 'unsupported');
  const kept = path.join(fixture, 'src/docker/volumes/keep.txt');
  const linked = path.join(fixture, 'src/docker/volumes/keep-link.txt');
  const copied = path.join(fixture, 'dest/docker/volumes/keep.txt');
  const copiedLink = path.join(fixture, 'dest/docker/volumes/keep-link.txt');
  assert.equal(fs.readFileSync(kept, 'utf8'), 'layer\n');
  assert.equal(fs.readFileSync(copied, 'utf8'), 'layer\n');
  assert.equal(fs.readlinkSync(path.join(fixture, 'dest/docker/volumes/keep.symlink')), 'keep.txt');
  assert.equal(fs.statSync(copied).ino, fs.statSync(copiedLink).ino);
  assert.equal(fs.statSync(kept).ino, fs.statSync(linked).ino);
  assert.notEqual(fs.statSync(kept).ino, fs.statSync(copied).ino);
  assert.equal(fs.readFileSync(path.join(fixture, 'pointer'), 'utf8'), 'source\n');
  assert.equal(
    fs.readFileSync(path.join(fixture, 'dest/containerd/io.containerd.snapshotter.v1.overlayfs/layer'), 'utf8'),
    'snap\n',
  );
  fs.rmSync(fixture, { recursive: true, force: true });
});

test('a live docker path cannot be used as the isolated fixture', () => {
  const result = run(['isolate'], { MIDAS_DOCKER_FIXTURE: '/tmp/var/lib/docker/midas' });
  assert.equal(result.status, 2);
  assert.match(result.stdout, /REFUSED_LIVE_DOCKER_PATH/);
});
