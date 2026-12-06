import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { assertParentDocuments, checkPins, loadPins } from './qualify-pins.mjs';

const pins = loadPins();

test('parent documents stay distinct from the derived manifest and the live image', () => {
  const index = { manifests: [{ digest: pins.parentManifest, platform: { os: 'linux', architecture: 'amd64' } }] };
  const manifest = { config: { digest: pins.parentConfig } };
  const result = assertParentDocuments(index, manifest, pins);
  assert.equal(result.status, 'PARENT_PINS_MATCH');
  assert.equal(result.derivedRuntime, 'NOT_RUN_BY_PIN_CHECK');
  assert.notEqual(result.parentManifest, pins.derivedManifest);
  assert.equal(result.productionImageUntouched, 'purama-midas:6356c2b9478bc730523c72c98f6a9f53a164e825');
  assert.throws(() => assertParentDocuments(
    { manifests: [{ digest: pins.derivedManifest, platform: { os: 'linux', architecture: 'amd64' } }] },
    manifest,
    pins,
  ), /PARENT_PLATFORM_PIN/);
});

test('HTTP pin check accepts only bytes whose sha256 is the requested digest', async () => {
  const parent = { config: { digest: pins.parentConfig } };
  const parentRaw = Buffer.from(JSON.stringify(parent));
  const parentDigest = `sha256:${createHash('sha256').update(parentRaw).digest('hex')}`;
  const index = { manifests: [{ digest: parentDigest, platform: { os: 'linux', architecture: 'amd64' } }] };
  const indexRaw = Buffer.from(JSON.stringify(index));
  const indexDigest = `sha256:${createHash('sha256').update(indexRaw).digest('hex')}`;
  const localPins = { ...pins, parentIndex: indexDigest, parentManifest: parentDigest };
  const fetchImpl = async (url) => {
    const target = String(url);
    if (target.includes('auth.docker.io')) {
      return new Response(JSON.stringify({ token: 'synthetic-registry-token' }), { status: 200 });
    }
    if (target.endsWith(indexDigest)) {
      return new Response(indexRaw, { status: 200, headers: { 'docker-content-digest': indexDigest } });
    }
    if (target.endsWith(parentDigest)) {
      return new Response(parentRaw, { status: 200, headers: { 'docker-content-digest': parentDigest } });
    }
    throw new Error(`unexpected ${target}`);
  };
  const result = await checkPins(fetchImpl, localPins);
  assert.equal(result.status, 'PARENT_PINS_MATCH');
  await assert.rejects(checkPins(async (url) => {
    if (String(url).includes('auth.docker.io')) {
      return new Response(JSON.stringify({ token: 'synthetic-registry-token' }));
    }
    return new Response(parentRaw, {
      status: 200,
      headers: { 'docker-content-digest': `sha256:${'ab'.repeat(32)}` },
    });
  }, localPins), /PIN_MISMATCH/);
});
