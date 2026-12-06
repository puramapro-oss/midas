import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export function loadPins(file = path.join(here, 'pins.json')) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function sha256(buffer) {
  return `sha256:${createHash('sha256').update(buffer).digest('hex')}`;
}

async function readExact(response, limit) {
  if (!response.ok) throw new Error(`REGISTRY_HTTP_${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length === 0 || bytes.length > limit) throw new Error('REGISTRY_BODY_SIZE');
  return bytes;
}

export function assertParentDocuments(index, manifest, pins) {
  const amd64 = (index.manifests ?? []).filter(item =>
    item?.platform?.architecture === 'amd64' && item?.platform?.os === 'linux');
  if (amd64.length !== 1 || amd64[0].digest !== pins.parentManifest) throw new Error('PARENT_PLATFORM_PIN');
  if (manifest.config?.digest !== pins.parentConfig) throw new Error('PARENT_CONFIG_PIN');
  if (pins.parentManifest === pins.derivedManifest || manifest.config.digest === pins.derivedManifest) {
    throw new Error('DERIVED_IMAGE_IS_NOT_THE_PARENT');
  }
  return {
    status: 'PARENT_PINS_MATCH',
    parentManifest: pins.parentManifest,
    derivedManifest: pins.derivedManifest,
    derivedRuntime: 'NOT_RUN_BY_PIN_CHECK',
    productionImageUntouched: pins.productionImage,
  };
}

export async function checkPins(fetchImpl, pins, timeoutMs = 20000) {
  const tokenResponse = await fetchImpl(
    'https://auth.docker.io/token?service=registry.docker.io&scope=repository%3Asupabase%2Fpostgres%3Apull',
    { signal: AbortSignal.timeout(timeoutMs) },
  );
  const tokenBody = JSON.parse((await readExact(tokenResponse, 32768)).toString('utf8'));
  if (typeof tokenBody.token !== 'string' || tokenBody.token.length < 20) throw new Error('REGISTRY_TOKEN');
  const headers = {
    Authorization: `Bearer ${tokenBody.token}`,
    Accept: 'application/vnd.oci.image.index.v1+json, application/vnd.oci.image.manifest.v1+json',
  };
  async function manifest(digest, accept) {
    const response = await fetchImpl(`${pins.registry}manifests/${digest}`, {
      headers: { ...headers, Accept: accept },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const bytes = await readExact(response, 262144);
    const header = response.headers.get('docker-content-digest');
    if (header !== digest || sha256(bytes) !== digest) throw new Error(`PIN_MISMATCH:${digest}`);
    return JSON.parse(bytes.toString('utf8'));
  }
  const index = await manifest(pins.parentIndex, 'application/vnd.oci.image.index.v1+json');
  const parent = await manifest(pins.parentManifest, 'application/vnd.oci.image.manifest.v1+json');
  return assertParentDocuments(index, parent, pins);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await checkPins(globalThis.fetch, loadPins());
  process.stdout.write(`${JSON.stringify(result)}\n`);
}
