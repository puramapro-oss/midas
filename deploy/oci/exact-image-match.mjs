import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const REASONS = new Set([
  'INSPECT_ID_EQUALS_4e45305d',
  'INSPECT_ID_EQUALS_3fafd370',
  'INSPECT_CONTAINS_3fafd370_AND_4e45305d',
  'INSPECT_ID_DIFFERS_FROM_4e45305d',
]);

function digest(value) {
  return typeof value === 'string' && /^sha256:[0-9a-f]{64}$/.test(value) ? value : '';
}

function collect(value, found) {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) collect(item, found);
    return;
  }
  for (const [key, item] of Object.entries(value)) {
    if ((key === 'digest' || key === 'Digest' || key === 'Id') && digest(item)) found.add(item);
    collect(item, found);
  }
}

export function matchInspect(text, configDigest, manifestDigest) {
  const trimmed = String(text ?? '').trim();
  const direct = digest(trimmed);
  if (direct && direct === configDigest) {
    return { matched: true, reason: 'INSPECT_ID_EQUALS_4e45305d', observedId: direct };
  }
  if (direct && direct === manifestDigest) {
    return { matched: true, reason: 'INSPECT_ID_EQUALS_3fafd370', observedId: direct };
  }
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { matched: false, reason: 'INSPECT_ID_DIFFERS_FROM_4e45305d', observedId: 'UNAVAILABLE' };
  }
  const root = Array.isArray(parsed) ? parsed[0] : parsed;
  const observedId = digest(root?.Id) || 'UNAVAILABLE';
  if (observedId === configDigest) {
    return { matched: true, reason: 'INSPECT_ID_EQUALS_4e45305d', observedId };
  }
  if (observedId === manifestDigest) {
    return { matched: true, reason: 'INSPECT_ID_EQUALS_3fafd370', observedId };
  }
  const found = new Set();
  collect(parsed, found);
  if (found.has(manifestDigest) && found.has(configDigest)) {
    return { matched: true, reason: 'INSPECT_CONTAINS_3fafd370_AND_4e45305d', observedId };
  }
  return { matched: false, reason: 'INSPECT_ID_DIFFERS_FROM_4e45305d', observedId };
}

function writeResult(target, result) {
  if (!REASONS.has(result.reason)) throw new Error('REFUSED_MATCH_REASON');
  const observed = result.observedId === 'UNAVAILABLE' ? 'UNAVAILABLE' : digest(result.observedId);
  if (!observed) throw new Error('REFUSED_OBSERVED_ID');
  writeFileSync(target, `MATCHED=${result.matched ? 'true' : 'false'}\nREASON=${result.reason}\nOBSERVED=${observed}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const input = process.argv[2];
  const output = process.argv[3];
  if (!input || !output) throw new Error('Usage: exact-image-match.mjs <inspect> <result>');
  const configDigest = 'sha256:4e45305de8dcfd0e7f26dfd2dacb25c00200747fb1515bd11437ef5b106d2680';
  const manifestDigest = 'sha256:3fafd370a91dae8c1613f507df8b32293d13eeeb25c804f41b62035bb3e20e2e';
  writeResult(output, matchInspect(readFileSync(input, 'utf8'), configDigest, manifestDigest));
}
