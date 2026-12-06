import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gzipSync as gzip } from 'node:zlib';
import test from 'node:test';
import { canonicalJson, derivedDocumentBytes, publishedLayer } from './derive-candidate.mjs';
import { buildExactArchive, diffBytes, dockerArchive } from './exact-archive.mjs';
import { loadPins } from './qualify-pins.mjs';

function sha256(buffer) {
  return `sha256:${createHash('sha256').update(buffer).digest('hex')}`;
}

function syntheticParent(rawLayer) {
  const config = {
    architecture: 'amd64',
    created: '2020-01-01T00:00:00Z',
    history: [{ created: '2020-01-01T00:00:00Z', created_by: 'base' }],
    os: 'linux',
    rootfs: { diff_ids: [sha256(rawLayer)], type: 'layers' },
  };
  const configBytes = Buffer.from(canonicalJson(config));
  const compressed = gzip(rawLayer);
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
      digest: sha256(compressed),
      size: compressed.length,
    }],
  };
  return { configBytes, manifest, compressed };
}

test('gzip blobs become the pinned diff and the docker archive keeps the derived config bytes', () => {
  const raw = Buffer.from('parent-layer');
  const parent = syntheticParent(raw);
  const added = publishedLayer();
  assert.equal(diffBytes(parent.compressed, sha256(raw)).equals(raw), true);
  assert.throws(() => diffBytes(Buffer.from('nope'), sha256(raw)), /DIFF_MISMATCH/);
  const pins = {
    registry: 'https://registry.invalid/v2/supabase/postgres/',
    parentManifest: sha256(Buffer.from(canonicalJson(parent.manifest))),
    parentConfig: sha256(parent.configBytes),
    derivedLayer: sha256(added),
    derivedCreated: '2026-12-01T00:00:00Z',
    derivedCreatedBy: 'PURAMA MIDAS: change /nix/store directory mode from 01775 to 01755',
    productionImage: 'purama-midas:6356c2b9478bc730523c72c98f6a9f53a164e825',
  };
  const documents = derivedDocumentBytes(parent.manifest, parent.configBytes, added, pins);
  pins.derivedConfig = sha256(documents.configBytes);
  pins.derivedManifest = sha256(documents.manifestBytes);
  const archive = dockerArchive(documents.configBytes, [raw, added], 'midas-oci-exact:unit');
  assert.equal(archive.includes(documents.configBytes), true);
  assert.throws(() => dockerArchive(documents.configBytes, [raw], 'purama-midas:latest'), /REFUSED_EXACT_TAG/);
  const manifestBytes = Buffer.from(canonicalJson(parent.manifest));
  pins.parentManifest = sha256(manifestBytes);
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).includes('auth.docker.io')) return new Response(JSON.stringify({ token: 'synthetic-registry-token' }), { status: 200 });
    if (String(url).endsWith(pins.parentManifest)) {
      return new Response(manifestBytes, { status: 200, headers: { 'docker-content-digest': pins.parentManifest } });
    }
    if (String(url).endsWith(pins.parentConfig)) return new Response(parent.configBytes, { status: 200 });
    if (String(url).endsWith(parent.manifest.layers[0].digest)) return new Response(parent.compressed, { status: 200 });
    return new Response('no', { status: 404 });
  };
  return buildExactArchive(fetchImpl, pins, added, 'midas-oci-exact:unit').then((result) => {
    assert.equal(result.derivedConfig, pins.derivedConfig);
    assert.equal(result.archive.includes(documents.manifestBytes), true);
    assert.equal(result.archive.includes(documents.configBytes), true);
    assert.equal(result.archive.includes(Buffer.from('{"imageLayoutVersion":"1.0.0"}')), true);
    assert.equal(result.archive.includes(Buffer.from('"io.containerd.image.name":"docker.io/library/midas-oci-exact:unit"')), true);
    assert.equal(result.archive.includes(Buffer.from('"org.opencontainers.image.ref.name":"unit"')), true);
    assert.equal(result.satya, false);
    assert.equal(JSON.stringify(result).includes('synthetic-registry-token'), false);
    assert.equal(calls.some((url) => url.includes('synthetic-registry-token')), false);
    assert.match(loadPins().derivedCreatedBy, /01775 to 01755/);
  });
});

test('published mode gap stays a parent defect, not a candidate pass', () => {
  const pins = loadPins();
  assert.equal(pins.derivedConfig, 'sha256:4e45305de8dcfd0e7f26dfd2dacb25c00200747fb1515bd11437ef5b106d2680');
  assert.equal(pins.derivedManifest, 'sha256:3fafd370a91dae8c1613f507df8b32293d13eeeb25c804f41b62035bb3e20e2e');
  assert.match(pins.derivedCreatedBy, /from 01775 to 01755/);
});
