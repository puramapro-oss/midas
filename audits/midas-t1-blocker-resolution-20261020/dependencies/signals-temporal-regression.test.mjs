import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const originalEvidence = JSON.parse(readFileSync(
  new URL('./T07-temporal-contract.json', import.meta.url), 'utf8',
));
const source = readFileSync(new URL(
  '../../../src/app/dashboard/signals/signal-contract.ts', import.meta.url,
), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const contract = {};
vm.runInNewContext(compiled, { exports: contract }, { timeout: 500 });
const now = Date.parse(originalEvidence.now);
const results = [];

for (const entry of originalEvidence.results) {
  test(`previously reproduced ${entry.name} now fails closed without changing dates`, () => {
    const result = contract.parseSignalsPayload({ signals: [entry.input] }, now);
    assert.equal(result.rejected, 0);
    assert.equal(result.signals.length, 1);
    assert.equal(result.signals[0].freshness, 'unknown');
    assert.equal(result.signals[0].createdAt, entry.input.created_at);
    assert.equal(result.signals[0].expiresAt, entry.input.expires_at);
    results.push({
      name: entry.name,
      input: entry.input,
      previous_freshness: entry.result.signals[0].freshness,
      freshness: result.signals[0].freshness,
      dates_preserved: true,
    });
  });
}

test('a valid active interval remains active as a positive control', () => {
  const input = {
    ...originalEvidence.results[0].input,
    created_at: '2026-10-20T18:29:00.000Z',
    expires_at: '2026-10-20T18:31:00.000Z',
  };
  const result = contract.parseSignalsPayload({ signals: [input] }, now);
  assert.equal(result.signals[0].freshness, 'active');
  results.push({ name: 'valid_active_positive_control', freshness: 'active' });
});

after(() => {
  writeFileSync(new URL('./signals-temporal-regression.json', import.meta.url), JSON.stringify({
    source_commit: 'cfa43dd7f16a397549bf2f961fd98b8bebfab9d3',
    source_sha256: createHash('sha256').update(source).digest('hex'),
    prior_evidence: 'T07-temporal-contract.json',
    now: originalEvidence.now,
    results,
    network_calls: 0,
    simulated_inputs_only: true,
  }, null, 2) + '\n');
});
