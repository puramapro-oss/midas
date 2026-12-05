import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import fixtures from './fixtures.cjs';

const { ORIGIN } = fixtures;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

function assertFontBytes(bytes, expected) {
  assert(bytes.length >= 48 && bytes.subarray(0, 4).toString() === 'wOF2', 'Emitted asset is not WOFF2');
  assert.equal(bytes.readUInt32BE(8), bytes.length, 'WOFF2 declared length differs from emitted bytes');
  if (expected) {
    assert.equal(bytes.length, expected.bytes, 'Emitted font length differs from the pinned asset');
    assert.equal(digest(bytes), expected.sha256, 'Emitted font hash differs from the pinned asset');
  }
}

export function assertEmittedFontAssets(directory, manifest) {
  assert(lstatSync(directory).isDirectory(), 'Font output must be a real directory');
  const expected = new Map(manifest.files.map(font => [font.sha256, font]));
  assert(expected.size > 0 && expected.size === manifest.files.length, 'Pinned font hashes must be unique');
  const files = readdirSync(directory).filter(name => name.endsWith('.woff2')).sort().map(name => {
    assert.match(name, /^[a-zA-Z0-9._-]+\.woff2$/);
    const filename = path.join(directory, name);
    assert(lstatSync(filename).isFile(), 'Emitted fonts must be regular files, never symlinks');
    const bytes = readFileSync(filename);
    assertFontBytes(bytes);
    const sha256 = digest(bytes);
    const pinned = expected.get(sha256);
    assert(pinned, 'Emitted font is absent from the pinned manifest');
    assertFontBytes(bytes, pinned);
    return { file: pinned.file, asset: '/_next/static/media/' + name,
      sha256, bytes: bytes.length, family: pinned.family };
  });
  assert.deepEqual([...new Set(files.map(file => file.sha256))].sort(), [...expected.keys()].sort(),
    'Every pinned font must be present in the actual Next output');
  return { status: 'PASS', directory, files };
}

export async function verifyServedFontAssets(emitted) {
  const served = [];
  for (const asset of emitted.files) {
    assert.match(asset.asset, /^\/_next\/static\/media\/[a-zA-Z0-9._-]+\.woff2$/);
    const response = await fetch(ORIGIN + asset.asset, { redirect: 'manual', signal: AbortSignal.timeout(10000) });
    assert.equal(response.status, 200, 'The actual Next font must be served without a redirect');
    const chunks = [];
    let length = 0;
    for await (const chunk of response.body) {
      length += chunk.byteLength;
      assert(length <= asset.bytes, 'Served font exceeded its pinned length');
      chunks.push(Buffer.from(chunk));
    }
    const bytes = Buffer.concat(chunks);
    assertFontBytes(bytes, asset);
    served.push({ ...asset, status: 200, servedSha256: digest(bytes) });
  }
  return { status: 'PASS', files: served };
}
