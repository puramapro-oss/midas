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

function environment(inspect) {
  const entries = Array.isArray(inspect?.Config?.Env) ? inspect.Config.Env : [];
  const values = new Map();
  for (const entry of entries) {
    if (typeof entry !== 'string') continue;
    const split = entry.indexOf('=');
    if (split <= 0) continue;
    values.set(entry.slice(0, split), entry.slice(split + 1));
  }
  return values;
}

export function verifyCandidateImage(payload) {
  const inspect = Array.isArray(payload) ? payload[0] : payload;
  const env = environment(inspect);
  const id = typeof inspect?.Id === 'string' ? inspect.Id : '';
  const user = inspect?.Config?.User;
  const names = [...(inspect?.RepoTags ?? []), ...(inspect?.RepoDigests ?? [])];
  const health = inspect?.Config?.Healthcheck?.Test;
  const errors = [];
  if (env.get('LIVE_TRADING_ENABLED') !== 'false') errors.push('LIVE_TRADING_NOT_FALSE');
  if (!id || FORBIDDEN_IDS.has(id)) errors.push('FORBIDDEN_IMAGE_ID');
  if (user !== 'nextjs') errors.push('USER_NOT_NEXTJS');
  if (!Array.isArray(health) || health.length === 0) errors.push('HEALTHCHECK_MISSING');
  if (names.some((name) => typeof name === 'string' && name.includes(OCTOBER_TAG))) errors.push('OCTOBER_TAG');
  return Object.freeze({
    ok: errors.length === 0,
    errors,
    id,
    user: user ?? null,
    liveTradingEnabled: env.get('LIVE_TRADING_ENABLED') ?? null,
  });
}

export function candidateReceipt({ sourceSha, digest = null, inspect = null }) {
  const image = Array.isArray(inspect) ? inspect[0] : inspect;
  const env = image ? environment(image) : new Map();
  return Object.freeze({
    sourceSha,
    registry: 'ghcr.io/puramapro-oss/midas',
    digest,
    imageId: image?.Id ?? null,
    user: image?.Config?.User ?? null,
    liveTradingEnabled: env.get('LIVE_TRADING_ENABLED') ?? null,
    repoTags: image?.RepoTags ?? [],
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
  } else {
    const result = verifyCandidateImage(JSON.parse(readFileSync(process.argv[2], 'utf8')));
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
