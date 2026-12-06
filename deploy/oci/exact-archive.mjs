import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { canonicalJson, derivedDocumentBytes, publishedLayer } from './derive-candidate.mjs';
import { loadPins } from './qualify-pins.mjs';

const MAX_UNCOMPRESSED = 7_000_000_000;

function sha256(buffer) {
  return `sha256:${createHash('sha256').update(buffer).digest('hex')}`;
}

function octalField(value, width) {
  if (!Number.isInteger(value) || value < 0) throw new Error('USTAR_INTEGER');
  const digits = value.toString(8);
  if (digits.length >= width) throw new Error('USTAR_NUMERIC_RANGE');
  return `${'0'.repeat(width - 1 - digits.length)}${digits}\0`;
}

export function diffBytes(blob, expected) {
  if (sha256(blob) === expected) return blob;
  let raw;
  try {
    raw = gunzipSync(blob);
  } catch {
    throw new Error(`DIFF_MISMATCH:${expected}`);
  }
  if (sha256(raw) !== expected) throw new Error(`DIFF_MISMATCH:${expected}`);
  return raw;
}

export function ociArchive(configBytes, manifestBytes, blobs, tag) {
  if (!/^midas-oci-exact:[A-Za-z0-9._:-]{1,120}$/.test(tag)) throw new Error('REFUSED_EXACT_TAG');
  if (tag.includes('purama-midas') || tag.includes('6356c2b9')) throw new Error('REFUSED_EXACT_TAG');
  const manifestDigest = sha256(manifestBytes);
  const configDigest = sha256(configBytes);
  const index = {
    schemaVersion: 2,
    mediaType: 'application/vnd.oci.image.index.v1+json',
    manifests: [{
      mediaType: 'application/vnd.oci.image.manifest.v1+json',
      digest: manifestDigest,
      size: manifestBytes.length,
      platform: { architecture: 'amd64', os: 'linux' },
      annotations: {
        'io.containerd.image.name': `docker.io/library/${tag}`,
        'org.opencontainers.image.ref.name': tag.slice(tag.indexOf(':') + 1),
      },
    }],
  };
  const entries = [
    { name: 'oci-layout', bytes: Buffer.from('{"imageLayoutVersion":"1.0.0"}') },
    { name: 'index.json', bytes: Buffer.from(canonicalJson(index)) },
    { name: `blobs/sha256/${manifestDigest.slice(7)}`, bytes: manifestBytes },
    { name: `blobs/sha256/${configDigest.slice(7)}`, bytes: configBytes },
    ...blobs.map((blob) => ({ name: `blobs/sha256/${blob.digest.slice(7)}`, bytes: blob.bytes })),
  ];
  const total = entries.reduce((sum, entry) => sum + entry.bytes.length, 0);
  if (total <= 0 || total > MAX_UNCOMPRESSED) throw new Error('EXACT_ARCHIVE_SIZE');
  return ustar(entries);
}

export function dockerArchive(configBytes, layers, tag) {
  if (!/^midas-oci-exact:[A-Za-z0-9._:-]{1,120}$/.test(tag)) throw new Error('REFUSED_EXACT_TAG');
  if (tag.includes('purama-midas') || tag.includes('6356c2b9')) throw new Error('REFUSED_EXACT_TAG');
  const total = layers.reduce((sum, layer) => sum + layer.length, configBytes.length);
  if (total <= 0 || total > MAX_UNCOMPRESSED) throw new Error('EXACT_ARCHIVE_SIZE');
  const manifest = [{
    Config: 'config.json',
    RepoTags: [tag],
    Layers: layers.map((_, index) => `layer-${index}.tar`),
  }];
  return ustar([
    { name: 'manifest.json', bytes: Buffer.from(JSON.stringify(manifest)) },
    { name: 'config.json', bytes: configBytes },
    ...layers.map((bytes, index) => ({ name: `layer-${index}.tar`, bytes })),
  ]);
}

function ustar(entries) {
  const parts = [];
  for (const entry of entries) {
    const header = Buffer.alloc(512);
    header.write(entry.name, 0, 'ascii');
    header.write(octalField(0o644, 8), 100, 'ascii');
    header.write(octalField(0, 8), 108, 'ascii');
    header.write(octalField(0, 8), 116, 'ascii');
    header.write(octalField(entry.bytes.length, 12), 124, 'ascii');
    header.write(octalField(0, 12), 136, 'ascii');
    header.write('        ', 148, 'ascii');
    header[156] = 0x30;
    header.write('ustar\0', 257, 'ascii');
    header[263] = 0x30;
    header[264] = 0x30;
    const checksum = header.reduce((sum, byte) => sum + byte, 0);
    const digits = checksum.toString(8).padStart(6, '0');
    if (digits.length !== 6) throw new Error('USTAR_CHECKSUM_RANGE');
    header.write(`${digits}\0 `, 148, 'ascii');
    const padding = (512 - (entry.bytes.length % 512)) % 512;
    parts.push(header, entry.bytes, Buffer.alloc(padding));
  }
  parts.push(Buffer.alloc(1024));
  return Buffer.concat(parts);
}

async function readExact(response, limit) {
  if (!response.ok) throw new Error(`REGISTRY_HTTP_${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length === 0 || bytes.length > limit) throw new Error('REGISTRY_BODY_SIZE');
  return bytes;
}

export async function buildExactArchive(fetchImpl, pins, layerBytes, tag, timeoutMs = 120000) {
  const tokenResponse = await fetchImpl(
    'https://auth.docker.io/token?service=registry.docker.io&scope=repository%3Asupabase%2Fpostgres%3Apull',
    { signal: AbortSignal.timeout(timeoutMs) },
  );
  const tokenBody = JSON.parse((await readExact(tokenResponse, 32768)).toString('utf8'));
  if (typeof tokenBody.token !== 'string' || tokenBody.token.length < 20) throw new Error('REGISTRY_TOKEN');
  const headers = { Authorization: `Bearer ${tokenBody.token}` };
  async function blob(digest, limit) {
    const response = await fetchImpl(`${pins.registry}blobs/${digest}`, { headers, signal: AbortSignal.timeout(timeoutMs) });
    const bytes = await readExact(response, limit);
    if (sha256(bytes) !== digest) throw new Error(`PIN_MISMATCH:${digest}`);
    return bytes;
  }
  async function manifest(digest) {
    const response = await fetchImpl(`${pins.registry}manifests/${digest}`, {
      headers: { ...headers, Accept: 'application/vnd.oci.image.manifest.v1+json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const bytes = await readExact(response, 262144);
    if (response.headers.get('docker-content-digest') !== digest || sha256(bytes) !== digest) throw new Error(`PIN_MISMATCH:${digest}`);
    return JSON.parse(bytes.toString('utf8'));
  }
  const parentManifest = await manifest(pins.parentManifest);
  const parentConfig = await blob(pins.parentConfig, 1048576);
  const config = JSON.parse(parentConfig.toString('utf8'));
  if (!Array.isArray(parentManifest.layers) || parentManifest.layers.length !== config.rootfs.diff_ids.length) {
    throw new Error('PARENT_LAYER_COUNT');
  }
  const blobs = [];
  for (let index = 0; index < parentManifest.layers.length; index += 1) {
    const compressed = await blob(parentManifest.layers[index].digest, MAX_UNCOMPRESSED);
    diffBytes(compressed, config.rootfs.diff_ids[index]);
    blobs.push({ digest: parentManifest.layers[index].digest, bytes: compressed });
  }
  blobs.push({ digest: sha256(layerBytes), bytes: layerBytes });
  const documents = derivedDocumentBytes(parentManifest, parentConfig, layerBytes, pins);
  if (sha256(documents.configBytes) !== pins.derivedConfig) throw new Error('DERIVED_CONFIG_MISMATCH');
  if (sha256(documents.manifestBytes) !== pins.derivedManifest) throw new Error('DERIVED_MANIFEST_MISMATCH');
  return {
    archive: ociArchive(documents.configBytes, documents.manifestBytes, blobs, tag),
    derivedConfig: pins.derivedConfig,
    derivedManifest: pins.derivedManifest,
    satya: false,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const output = process.argv[2];
  const tag = process.argv[3];
  if (!output || !tag) throw new Error('Usage: exact-archive.mjs <archive> <tag>');
  const result = await buildExactArchive(globalThis.fetch, loadPins(), publishedLayer(), tag);
  writeFileSync(output, result.archive);
  process.stdout.write(`${JSON.stringify({ status: 'EXACT_ARCHIVE_READY', bytes: result.archive.length, derivedConfig: result.derivedConfig, derivedManifest: result.derivedManifest, satya: false })}\n`);
}
