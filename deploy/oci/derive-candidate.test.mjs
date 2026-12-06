import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  canonicalJson,
  checkDerived,
  deriveCandidate,
  derivedDocumentBytes,
  publishedLayer,
} from './derive-candidate.mjs';
import { loadPins } from './qualify-pins.mjs';

function sha256(buffer) {
  return `sha256:${createHash('sha256').update(buffer).digest('hex')}`;
}

const CREATED = '2026-12-01T00:00:00Z';
const CREATED_BY = 'PURAMA MIDAS: change /nix/store directory mode from 01775 to 01755';

function syntheticParent() {
  const config = {
    architecture: 'amd64',
    created: '2020-01-01T00:00:00Z',
    history: [{ created: '2020-01-01T00:00:00Z', created_by: 'base' }],
    os: 'linux',
    rootfs: { diff_ids: [`sha256:${'ab'.repeat(32)}`], type: 'layers' },
  };
  const configBytes = Buffer.from(canonicalJson(config));
  const manifest = {
    schemaVersion: 2,
    mediaType: 'application/vnd.oci.image.manifest.v1+json',
    config: {
      mediaType: 'application/vnd.oci.image.config.v1+json',
      digest: sha256(configBytes),
      size: configBytes.length,
    },
    layers: [{
      mediaType: 'application/vnd.oci.image.layer.v1.tar+gzip',
      digest: `sha256:${'cd'.repeat(32)}`,
      size: 4,
    }],
  };
  return { configBytes, manifest };
}

test('canonical JSON sorts nested keys', () => {
  const value = { b: 1, a: { d: 2, c: 3 } };
  assert.notEqual(JSON.stringify(value), canonicalJson(value));
  assert.equal(canonicalJson(value), '{"a":{"c":3,"d":2},"b":1}');
});

test('a synthetic parent plus the published layer pins both documents', () => {
  const parent = syntheticParent();
  const layer = publishedLayer();
  const pins = {
    parentConfig: sha256(parent.configBytes),
    derivedLayer: sha256(layer),
    derivedCreated: CREATED,
    derivedCreatedBy: CREATED_BY,
    derivedConfig: `sha256:${'00'.repeat(32)}`,
    derivedManifest: `sha256:${'11'.repeat(32)}`,
    productionImage: 'purama-midas:6356c2b9478bc730523c72c98f6a9f53a164e825',
  };
  assert.throws(() => deriveCandidate(parent.manifest, parent.configBytes, layer, pins), /DERIVED_CONFIG_MISMATCH/);
  const documents = derivedDocumentBytes(parent.manifest, parent.configBytes, layer, pins);
  assert.equal(sha256(documents.configBytes), 'sha256:f0a8c731e48d36a095c47e39a5c99ec91a2fb5bab6f96cc7b9737978c7a70d48');
  assert.equal(sha256(documents.manifestBytes), 'sha256:f364a2cda2509767a7dc1c895cd9a088f5b7c66bd585592e164104523a5e645b');
  const matched = {
    ...pins,
    derivedConfig: sha256(documents.configBytes),
    derivedManifest: sha256(documents.manifestBytes),
  };
  const result = deriveCandidate(parent.manifest, parent.configBytes, layer, matched);
  assert.equal(result.status, 'DERIVED_DOCUMENTS_MATCH');
  assert.equal(result.derivedRuntime, 'NOT_RUN_BY_DOCUMENT_CHECK');
  assert.equal(result.migrations, 'NOT_RUN');
  assert.equal(result.satya, false);
  assert.match(documents.configBytes.toString('utf8'), /01775 to 01755/);
  assert.equal(documents.manifestBytes.includes(pins.derivedLayer), true);
  assert.throws(() => derivedDocumentBytes(parent.manifest, parent.configBytes, Buffer.from('nope'), pins), /LAYER_PIN/);
  assert.throws(() => derivedDocumentBytes(parent.manifest, Buffer.from('{}'), layer, pins), /PARENT_CONFIG_PIN/);
});

test('published pins name the derived config, layer, and created_by', () => {
  const pins = loadPins();
  assert.equal(pins.derivedConfig, 'sha256:4e45305de8dcfd0e7f26dfd2dacb25c00200747fb1515bd11437ef5b106d2680');
  assert.equal(pins.derivedLayer, 'sha256:93bf46f2f96684b9a30b2d45f0fa5e97529726ace184f7474957863473f37916');
  assert.equal(pins.derivedManifest, 'sha256:3fafd370a91dae8c1613f507df8b32293d13eeeb25c804f41b62035bb3e20e2e');
  assert.equal(pins.derivedCreated, CREATED);
  assert.equal(pins.derivedCreatedBy, CREATED_BY);
  assert.equal(sha256(publishedLayer()), pins.derivedLayer);
});

test('checkDerived reads the parent documents and does not return the token', async () => {
  const parent = syntheticParent();
  const layer = publishedLayer();
  const documents = derivedDocumentBytes(parent.manifest, parent.configBytes, layer, {
    parentConfig: sha256(parent.configBytes),
    derivedLayer: sha256(layer),
    derivedCreated: CREATED,
    derivedCreatedBy: CREATED_BY,
  });
  const parentRaw = Buffer.from(canonicalJson(parent.manifest));
  const parentDigest = sha256(parentRaw);
  const pins = {
    registry: 'https://registry.test/v2/supabase/postgres/',
    parentManifest: parentDigest,
    parentConfig: sha256(parent.configBytes),
    derivedLayer: sha256(layer),
    derivedCreated: CREATED,
    derivedCreatedBy: CREATED_BY,
    derivedConfig: sha256(documents.configBytes),
    derivedManifest: sha256(documents.manifestBytes),
    productionImage: 'purama-midas:6356c2b9478bc730523c72c98f6a9f53a164e825',
  };
  const fetchImpl = async (url) => {
    const target = String(url);
    if (target.includes('auth.docker.io')) {
      return new Response(JSON.stringify({ token: 'synthetic-registry-token' }), { status: 200 });
    }
    if (target.endsWith(parentDigest)) {
      return new Response(parentRaw, { status: 200, headers: { 'docker-content-digest': parentDigest } });
    }
    if (target.endsWith(pins.parentConfig)) {
      return new Response(parent.configBytes, { status: 200 });
    }
    throw new Error(`unexpected ${target}`);
  };
  const result = await checkDerived(fetchImpl, pins, layer);
  assert.equal(result.status, 'DERIVED_DOCUMENTS_MATCH');
  assert.equal(JSON.stringify(result).includes('synthetic-registry-token'), false);
});
