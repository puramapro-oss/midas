import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { candidateReceipt, verifyCandidateImage } from './verify-candidate-image.mjs';

const october = 'sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3';
const oci = 'sha256:3fafd370a91dae8c1613f507df8b32293d13eeeb25c804f41b62035bb3e20e2e';

const sourceSha = 'e12706ff8686a2bfbe20215c6daca5a66e867a33';
const digest = 'sha256:' + 'b'.repeat(64);

function image(overrides = {}) {
  return {
    Id: 'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    RepoTags: ['ghcr.io/puramapro-oss/midas:sha-e12706ff8686a2bfbe20215c6daca5a66e867a33'],
    RepoDigests: [],
    Config: {
      User: 'nextjs',
      Labels: { 'org.opencontainers.image.revision': sourceSha },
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

test('one image, one explicit false flag and a real image ID are required', () => {
  for (const Env of [
    ['LIVE_TRADING_ENABLED=true', 'LIVE_TRADING_ENABLED=false'],
    ['LIVE_TRADING_ENABLED=false', 'LIVE_TRADING_ENABLED=true'],
    ['LIVE_TRADING_ENABLED=false', 'LIVE_TRADING_ENABLED=false'],
    ['LIVE_TRADING_ENABLED', 'LIVE_TRADING_ENABLED=false'],
  ]) {
    const result = verifyCandidateImage(image({ Config: { ...image().Config, Env } }));
    assert.equal(result.ok, false);
    assert.equal(result.liveTradingEnabled, null);
  }
  assert.equal(verifyCandidateImage([image(), image({ Id: october })]).ok, false);
  assert.equal(verifyCandidateImage(image({ Id: 'not-an-image' })).ok, false);
});

test('disabled and malformed healthchecks are refused while Docker command forms pass', () => {
  const withTest = (Test) => image({ Config: { ...image().Config, Healthcheck: { Test } } });
  for (const check of [['NONE'], ['CMD'], ['CMD-SHELL', ' '], ['CMD', null], ['invalid', 'node']]) {
    assert.equal(verifyCandidateImage(withTest(check)).ok, false);
  }
  assert.equal(verifyCandidateImage(withTest(['CMD-SHELL', 'node health.js'])).ok, true);
  assert.equal(verifyCandidateImage(withTest(['CMD', 'node', 'health.js'])).ok, true);
});

test('CI must inspect the exact tag and revision it built', () => {
  assert.equal(verifyCandidateImage([image()], sourceSha).ok, true);
  for (const inspect of [
    image({ RepoTags: ['ghcr.io/puramapro-oss/midas:sha-' + '0'.repeat(40)] }),
    image({ Config: { ...image().Config, Labels: {} } }),
    image({ Config: { ...image().Config, Labels: { 'org.opencontainers.image.revision': '0'.repeat(40) } } }),
  ]) {
    assert.equal(verifyCandidateImage([inspect], sourceSha).ok, false);
    assert.equal(candidateReceipt({ sourceSha, digest, inspect }).digest, null);
  }
});

test('a failed or incomplete build produces diagnostics without a usable digest', () => {
  for (const input of [
    { inspect: null }, { inspect: [image(), image()] }, { sourceSha: null },
    { digest: undefined }, { digest: 'sha256:bad' }, { digest: october }, { digest: oci },
    { inspect: image({ Config: { ...image().Config, Env: ['LIVE_TRADING_ENABLED=true'] } }) },
  ]) {
    const receipt = candidateReceipt({ sourceSha, digest, inspect: image(), ...input });
    assert.equal(receipt.digest, null);
    assert.ok(receipt.errors.length > 0);
  }
});

test('the workflow CLI rejects a stale build and still writes the diagnostic receipt', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'midas-image-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cli = fileURLToPath(new URL('./verify-candidate-image.mjs', import.meta.url));
  const inspectPath = join(dir, 'inspect.json');
  const digestPath = join(dir, 'digest.txt');
  const output = join(dir, 'receipt.json');
  writeFileSync(inspectPath, JSON.stringify([image()]));
  writeFileSync(digestPath, digest + '\n');
  for (const [GITHUB_SHA, status] of [['0'.repeat(40), 1], [sourceSha, 0]]) {
    const run = (...args) => spawnSync(process.execPath, [cli, ...args], { env: { GITHUB_SHA }, encoding: 'utf8' });
    const check = run(inspectPath);
    assert.equal(check.status, status);
    assert.equal(JSON.parse(check.stdout).ok, status === 0);
    const record = run('--receipt', inspectPath, digestPath, output);
    assert.equal(record.status, status);
    const receipt = JSON.parse(readFileSync(output, 'utf8'));
    assert.equal(receipt.digest, status === 0 ? digest : null);
    assert.equal(receipt.errors.length === 0, status === 0);
  }
  const missing = spawnSync(process.execPath, [cli, '--receipt', join(dir, 'missing.json'), digestPath, output],
    { env: { GITHUB_SHA: sourceSha }, encoding: 'utf8' });
  assert.equal(missing.status, 1);
  const diagnostics = JSON.parse(readFileSync(output, 'utf8'));
  assert.equal(diagnostics.digest, null);
  assert.ok(diagnostics.errors.includes('SINGLE_IMAGE_REQUIRED'));
});
