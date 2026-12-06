import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { loadPins } from './qualify-pins.mjs';
import { nixStoreModeLayer } from './nix-store-layer.mjs';

function sha256(buffer) {
  return `sha256:${createHash('sha256').update(buffer).digest('hex')}`;
}

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
}

export function derivedDocumentBytes(parentManifest, parentConfigBytes, layerBytes, pins) {
  if (sha256(parentConfigBytes) !== pins.parentConfig) throw new Error('PARENT_CONFIG_PIN');
  if (sha256(layerBytes) !== pins.derivedLayer) throw new Error('LAYER_PIN');
  const config = JSON.parse(parentConfigBytes.toString('utf8'));
  config.created = pins.derivedCreated;
  if (!Array.isArray(config.history)) throw new Error('PARENT_CONFIG_PIN');
  config.history.push({ created: pins.derivedCreated, created_by: pins.derivedCreatedBy });
  if (!config.rootfs || !Array.isArray(config.rootfs.diff_ids)) throw new Error('PARENT_CONFIG_PIN');
  config.rootfs.diff_ids.push(pins.derivedLayer);
  const configBytes = Buffer.from(canonicalJson(config));
  const manifest = structuredClone(parentManifest);
  manifest.config = {
    digest: sha256(configBytes),
    mediaType: 'application/vnd.oci.image.config.v1+json',
    size: configBytes.length,
  };
  if (!Array.isArray(manifest.layers)) throw new Error('DERIVED_MANIFEST_MISMATCH');
  manifest.layers.push({
    digest: pins.derivedLayer,
    mediaType: 'application/vnd.oci.image.layer.v1.tar',
    size: layerBytes.length,
  });
  return { configBytes, manifestBytes: Buffer.from(canonicalJson(manifest)) };
}

export function deriveCandidate(parentManifest, parentConfigBytes, layerBytes, pins) {
  const documents = derivedDocumentBytes(parentManifest, parentConfigBytes, layerBytes, pins);
  if (sha256(documents.configBytes) !== pins.derivedConfig) throw new Error('DERIVED_CONFIG_MISMATCH');
  if (sha256(documents.manifestBytes) !== pins.derivedManifest) throw new Error('DERIVED_MANIFEST_MISMATCH');
  return {
    status: 'DERIVED_DOCUMENTS_MATCH',
    derivedConfig: pins.derivedConfig,
    derivedManifest: pins.derivedManifest,
    derivedLayer: pins.derivedLayer,
    derivedRuntime: 'NOT_RUN_BY_DOCUMENT_CHECK',
    migrations: 'NOT_RUN',
    productionImageUntouched: pins.productionImage,
    satya: false,
  };
}

async function readExact(response, limit) {
  if (!response.ok) throw new Error(`REGISTRY_HTTP_${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length === 0 || bytes.length > limit) throw new Error('REGISTRY_BODY_SIZE');
  return bytes;
}

export async function checkDerived(fetchImpl, pins, layerBytes, timeoutMs = 20000) {
  const tokenResponse = await fetchImpl(
    'https://auth.docker.io/token?service=registry.docker.io&scope=repository%3Asupabase%2Fpostgres%3Apull',
    { signal: AbortSignal.timeout(timeoutMs) },
  );
  const tokenBody = JSON.parse((await readExact(tokenResponse, 32768)).toString('utf8'));
  if (typeof tokenBody.token !== 'string' || tokenBody.token.length < 20) throw new Error('REGISTRY_TOKEN');
  const headers = { Authorization: `Bearer ${tokenBody.token}` };
  async function blob(digest, limit) {
    const response = await fetchImpl(`${pins.registry}blobs/${digest}`, {
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const bytes = await readExact(response, limit);
    if (sha256(bytes) !== digest) throw new Error(`PIN_MISMATCH:${digest}`);
    return bytes;
  }
  async function manifest(digest) {
    const response = await fetchImpl(`${pins.registry}manifests/${digest}`, {
      headers: {
        ...headers,
        Accept: 'application/vnd.oci.image.manifest.v1+json',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const bytes = await readExact(response, 262144);
    const header = response.headers.get('docker-content-digest');
    if (header !== digest || sha256(bytes) !== digest) throw new Error(`PIN_MISMATCH:${digest}`);
    return JSON.parse(bytes.toString('utf8'));
  }
  const parentManifest = await manifest(pins.parentManifest);
  const parentConfig = await blob(pins.parentConfig, 1048576);
  return deriveCandidate(parentManifest, parentConfig, layerBytes, pins);
}

export function publishedLayer() {
  return nixStoreModeLayer({ uid: 0, gid: 30000, mtime: 1746455484 });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await checkDerived(globalThis.fetch, loadPins(), publishedLayer());
  process.stdout.write(`${JSON.stringify(result)}\n`);
}
