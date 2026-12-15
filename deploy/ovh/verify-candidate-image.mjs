/** Rejects the October production image and any candidate that can trade. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const FORBIDDEN_IDS = new Set([
  'sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3',
  'b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3',
  'sha256:3fafd370a91dae8c1613f507df8b32293d13eeeb25c804f41b62035bb3e20e2e',
  '3fafd370a91dae8c1613f507df8b32293d13eeeb25c804f41b62035bb3e20e2e',
]);
const OCTOBER_TAG = '6356c2b9478bc730523c72c98f6a9f53a164e825';

const REGISTRY = 'ghcr.io/puramapro-oss/midas';

function singleImage(payload) {
  if (!Array.isArray(payload)) return payload;
  return payload.length === 1 ? payload[0] : null;
}

function liveTradingFlag(inspect) {
  const entries = inspect?.Config?.Env;
  if (!Array.isArray(entries)) return null;
  const flags = entries.filter((entry) => typeof entry === 'string'
    && (entry === 'LIVE_TRADING_ENABLED' || entry.startsWith('LIVE_TRADING_ENABLED=')));
  if (flags.length !== 1) return null;
  if (flags[0] === 'LIVE_TRADING_ENABLED=false') return 'false';
  return flags[0] === 'LIVE_TRADING_ENABLED=true' ? 'true' : null;
}

function hasHealthcheck(test) {
  if (!Array.isArray(test) || !test.every((arg) => typeof arg === 'string') || !test[1]?.trim()) return false;
  return test[0] === 'CMD' || (test[0] === 'CMD-SHELL' && test.length === 2);
}

function allowedDigest(value) {
  return typeof value === 'string' && /^sha256:[0-9a-f]{64}$/.test(value) && !FORBIDDEN_IDS.has(value);
}

export function verifyCandidateImage(payload, expectedSourceSha) {
  const inspect = singleImage(payload);
  const liveTradingEnabled = liveTradingFlag(inspect);
  const id = typeof inspect?.Id === 'string' ? inspect.Id : '';
  const user = inspect?.Config?.User;
  const tags = Array.isArray(inspect?.RepoTags) ? inspect.RepoTags : [];
  const digests = Array.isArray(inspect?.RepoDigests) ? inspect.RepoDigests : [];
  const errors = [];
  if (!inspect) errors.push('SINGLE_IMAGE_REQUIRED');
  if (liveTradingEnabled !== 'false') errors.push('LIVE_TRADING_NOT_FALSE');
  if (!allowedDigest(id)) errors.push('FORBIDDEN_IMAGE_ID');
  if (user !== 'nextjs') errors.push('USER_NOT_NEXTJS');
  if (!hasHealthcheck(inspect?.Config?.Healthcheck?.Test)) errors.push('HEALTHCHECK_MISSING');
  if ([...tags, ...digests].some((name) => typeof name === 'string' && name.includes(OCTOBER_TAG))) errors.push('OCTOBER_TAG');
  if (expectedSourceSha !== undefined) {
    if (typeof expectedSourceSha !== 'string' || !/^[0-9a-f]{40}$/.test(expectedSourceSha)) {
      errors.push('SOURCE_SHA_INVALID');
    } else {
      if (!tags.includes(REGISTRY + ':sha-' + expectedSourceSha)) errors.push('SOURCE_TAG_MISMATCH');
      if (inspect?.Config?.Labels?.['org.opencontainers.image.revision'] !== expectedSourceSha) {
        errors.push('SOURCE_REVISION_MISMATCH');
      }
    }
  }
  return Object.freeze({ ok: errors.length === 0, errors, id, user: user ?? null, liveTradingEnabled });
}

export function candidateReceipt({ sourceSha = null, digest = null, inspect = null }) {
  const image = singleImage(inspect);
  const result = verifyCandidateImage(inspect, sourceSha);
  const errors = [...result.errors];
  if (!allowedDigest(digest)) errors.push('REGISTRY_DIGEST_INVALID');
  // Keep diagnostics for invalid metadata without publishing a usable registry digest.
  return Object.freeze({
    sourceSha,
    registry: REGISTRY,
    digest: errors.length === 0 ? digest : null,
    imageId: result.id || null,
    user: result.user,
    liveTradingEnabled: result.liveTradingEnabled,
    repoTags: Array.isArray(image?.RepoTags) ? image.RepoTags : [],
    errors,
  });
}

function readJsonIfPresent(filePath) {
  if (!filePath || !existsSync(filePath)) return null;
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--receipt') {
    const digest = process.argv[4] && existsSync(process.argv[4])
      ? readFileSync(process.argv[4], 'utf8').trim() : null;
    const receipt = candidateReceipt({
      sourceSha: process.env.GITHUB_SHA ?? null,
      digest: digest || null,
      inspect: readJsonIfPresent(process.argv[3]),
    });
    writeFileSync(process.argv[5], `${JSON.stringify(receipt, null, 2)}\n`);
    process.stdout.write('CANDIDATE_RECEIPT_WRITTEN\n');
    if (receipt.errors.length > 0) process.exitCode = 1;
  } else {
    const result = verifyCandidateImage(JSON.parse(readFileSync(process.argv[2], 'utf8')), process.env.GITHUB_SHA);
    process.stdout.write(`${JSON.stringify({
      ok: result.ok,
      errors: result.errors,
      id: result.id,
      user: result.user,
      liveTradingEnabled: result.liveTradingEnabled,
    })}\n`);
    if (!result.ok) process.exit(1);
  }
}
