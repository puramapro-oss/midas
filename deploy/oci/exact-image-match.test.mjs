import assert from 'node:assert/strict';
import test from 'node:test';
import { matchInspect } from './exact-image-match.mjs';

const config = 'sha256:4e45305de8dcfd0e7f26dfd2dacb25c00200747fb1515bd11437ef5b106d2680';
const manifest = 'sha256:3fafd370a91dae8c1613f507df8b32293d13eeeb25c804f41b62035bb3e20e2e';
const wrapper = 'sha256:35728a78a406d910d031cf040a2ef4cd598308384a568fafcf2bfa40754a416c';

test('a containerd wrapper id matches only when both published digests are present', () => {
  const text = JSON.stringify([{
    Id: wrapper,
    Descriptor: { digest: manifest },
    ConfigDescriptor: { digest: config },
  }]);
  const result = matchInspect(text, config, manifest);
  assert.equal(result.matched, true);
  assert.equal(result.reason, 'INSPECT_CONTAINS_3fafd370_AND_4e45305d');
  assert.equal(result.observedId, wrapper);
});

test('the published manifest id and the classic config id are each sufficient', () => {
  assert.equal(matchInspect(manifest, config, manifest).reason, 'INSPECT_ID_EQUALS_3fafd370');
  assert.equal(matchInspect(config, config, manifest).reason, 'INSPECT_ID_EQUALS_4e45305d');
});

test('a wrapper id without the published digests stays unmatched', () => {
  const result = matchInspect(JSON.stringify([{ Id: wrapper }]), config, manifest);
  assert.equal(result.matched, false);
  assert.equal(result.observedId, wrapper);
  assert.equal(result.reason, 'INSPECT_ID_DIFFERS_FROM_4e45305d');
});
