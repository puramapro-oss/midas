import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';

const LAYER_SHA256 = '93bf46f2f96684b9a30b2d45f0fa5e97529726ace184f7474957863473f37916';

function octalField(value, width) {
  if (!Number.isInteger(value) || value < 0) throw new Error('USTAR_INTEGER');
  const digits = value.toString(8);
  if (digits.length >= width) throw new Error('USTAR_NUMERIC_RANGE');
  return `${'0'.repeat(width - 1 - digits.length)}${digits}\0`;
}

export function nixStoreModeLayer(metadata, mode = 0o1755) {
  const header = Buffer.alloc(512);
  header.write('nix/store/', 0, 'ascii');
  header.write(octalField(mode, 8), 100, 'ascii');
  header.write(octalField(metadata.uid, 8), 108, 'ascii');
  header.write(octalField(metadata.gid, 8), 116, 'ascii');
  header.write(octalField(0, 12), 124, 'ascii');
  header.write(octalField(metadata.mtime, 12), 136, 'ascii');
  header.write('        ', 148, 'ascii');
  header[156] = 0x35;
  header.write('ustar\0', 257, 'ascii');
  header[263] = 0x30;
  header[264] = 0x30;
  header.write(octalField(0, 8), 329, 'ascii');
  header.write(octalField(0, 8), 337, 'ascii');
  const checksum = header.reduce((sum, byte) => sum + byte, 0);
  const digits = checksum.toString(8).padStart(6, '0');
  if (digits.length !== 6) throw new Error('USTAR_CHECKSUM_RANGE');
  header.write(`${digits}\0 `, 148, 'ascii');
  return Buffer.concat([header, Buffer.alloc(1024)]);
}

test('the published mode fix is the 1536-byte nix/store layer and not a runtime', () => {
  const layer = nixStoreModeLayer({ uid: 0, gid: 30000, mtime: 1746455484 });
  assert.equal(layer.length, 1536);
  assert.equal(createHash('sha256').update(layer).digest('hex'), LAYER_SHA256);
  assert.equal(layer.subarray(100, 108).toString('ascii'), '0001755\0');
  const parentMode = nixStoreModeLayer({ uid: 0, gid: 30000, mtime: 1746455484 }, 0o1775);
  assert.equal(parentMode.subarray(100, 108).toString('ascii'), '0001775\0');
  assert.notEqual(createHash('sha256').update(parentMode).digest('hex'), LAYER_SHA256);
});
