import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const workflow = readFileSync(new URL('../.github/workflows/production-image.yml', import.meta.url), 'utf8');

test('the candidate workflow builds on the existing runner and never deploys', () => {
  assert.match(workflow, /runs-on: ubuntu-latest/);
  assert.match(workflow, /ghcr\.io\/puramapro-oss\/midas:sha-/);
  assert.match(workflow, /verify-candidate-image\.mjs/);
  assert.match(workflow, /actions\/attest-build-provenance@v2/);
  assert.match(workflow, /BUILD_PUBLIC_URL_UNEXPECTED/);
  assert.match(workflow, /SYNTHETIC_ANON_REFUSED/);
  assert.equal(workflow.includes('144.217.14.210'), false);
  assert.equal(workflow.includes('midas.purama.dev'), false);
  assert.equal(workflow.includes('docker rmi'), false);
  assert.equal(workflow.includes('LIVE_TRADING_ENABLED=true'), false);
  assert.equal(workflow.includes('6356c2b9478bc730523c72c98f6a9f53a164e825'), true);
  assert.match(workflow, /OCTOBER_TAG_REFUSED/);
  assert.match(workflow, /FORBIDDEN_DIGEST/);
  assert.match(workflow, /\{\{json \.Manifest\.Digest\}\}/);
  assert.match(workflow, /DIGEST_MISMATCH/);
  assert.equal(workflow.includes('{{.Digest}}'), false);
});

test('public assets trigger image builds on pull requests and pushes to main', () => {
  for (const event of ['pull_request', 'push']) {
    assert.match(workflow, new RegExp(
      `^  ${event}:\\n(?:^ {4,}[^\\n]*\\n)*?^      - 'public/\\*\\*'$`, 'm',
    ));
  }
});
