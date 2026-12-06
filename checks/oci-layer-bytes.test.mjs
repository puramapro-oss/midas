import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { nixStoreModeLayer } from '../deploy/oci/nix-store-layer.mjs';

const LAYER_SHA256 = '93bf46f2f96684b9a30b2d45f0fa5e97529726ace184f7474957863473f37916';

test('the published mode fix is the 1536-byte nix/store layer and not a runtime', () => {
  const layer = nixStoreModeLayer({ uid: 0, gid: 30000, mtime: 1746455484 });
  assert.equal(layer.length, 1536);
  assert.equal(createHash('sha256').update(layer).digest('hex'), LAYER_SHA256);
  assert.equal(layer.subarray(100, 108).toString('ascii'), '0001755\0');
  const parentMode = nixStoreModeLayer({ uid: 0, gid: 30000, mtime: 1746455484 }, 0o1775);
  assert.equal(parentMode.subarray(100, 108).toString('ascii'), '0001775\0');
  assert.notEqual(createHash('sha256').update(parentMode).digest('hex'), LAYER_SHA256);
});
