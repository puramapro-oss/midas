import assert from 'node:assert/strict';
import test from 'node:test';
import { candidateReceipt, verifyCandidateImage } from './verify-candidate-image.mjs';

const october = 'sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3';
const oci = 'sha256:3fafd370a91dae8c1613f507df8b32293d13eeeb25c804f41b62035bb3e20e2e';

function image(overrides = {}) {
  return {
    Id: 'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    RepoTags: ['ghcr.io/puramapro-oss/midas:sha-e12706ff8686a2bfbe20215c6daca5a66e867a33'],
    RepoDigests: [],
    Config: {
      User: 'nextjs',
      Env: ['NODE_ENV=production', 'LIVE_TRADING_ENABLED=false', 'PORT=3000'],
      Healthcheck: { Test: ['CMD', 'node', '-e', 'process.exit(0)'] },
    },
    ...overrides,
  };
}

test('a nextjs candidate with live trading disabled is distinct from the retained images', () => {
  const result = verifyCandidateImage(image());
  assert.equal(result.ok, true);
  assert.deepEqual(result.errors, []);
  assert.equal(result.liveTradingEnabled, 'false');
  assert.equal(result.user, 'nextjs');
});

test('the October image, the OCI archive, a root user, and live trading are refused', () => {
  assert.equal(verifyCandidateImage(image({ Id: october })).errors.includes('FORBIDDEN_IMAGE_ID'), true);
  assert.equal(verifyCandidateImage(image({ Id: oci })).errors.includes('FORBIDDEN_IMAGE_ID'), true);
  assert.equal(verifyCandidateImage(image({
    Config: { ...image().Config, User: 'root' },
  })).errors.includes('USER_NOT_NEXTJS'), true);
  assert.equal(verifyCandidateImage(image({
    Config: { ...image().Config, Env: ['LIVE_TRADING_ENABLED=true'] },
  })).errors.includes('LIVE_TRADING_NOT_FALSE'), true);
  assert.equal(verifyCandidateImage(image({
    RepoTags: ['purama-midas:6356c2b9478bc730523c72c98f6a9f53a164e825'],
  })).errors.includes('OCTOBER_TAG'), true);
  assert.equal(verifyCandidateImage(image({
    Config: { ...image().Config, Healthcheck: { Test: [] } },
  })).ok, false);
});

test('the receipt keeps only the live-trading flag from the image environment', () => {
  const receipt = candidateReceipt({
    sourceSha: 'e12706ff8686a2bfbe20215c6daca5a66e867a33',
    digest: 'sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    inspect: image({
      Config: {
        ...image().Config,
        Env: ['LIVE_TRADING_ENABLED=false', 'NEXT_PUBLIC_SUPABASE_ANON_KEY=public-anon-must-not-appear'],
      },
    }),
  });
  assert.equal(JSON.stringify(receipt).includes('public-anon-must-not-appear'), false);
  assert.equal(receipt.liveTradingEnabled, 'false');
  assert.equal(receipt.registry, 'ghcr.io/puramapro-oss/midas');
});
