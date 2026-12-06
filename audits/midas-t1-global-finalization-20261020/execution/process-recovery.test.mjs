import { strict as assert } from 'node:assert';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { before, after, test } from 'node:test';
import ts from 'typescript';

const directory = fileURLToPath(new URL('.', import.meta.url));
const output = [];
let bundle;
before(async () => {
  const buildDirectory = mkdtempSync('/private/tmp/midas-t1-process-fixture-build-');
  bundle = join(buildDirectory, 'worker.mjs');
  const emitted = new Map();
  const compile = source => {
    if (emitted.has(source)) return emitted.get(source);
    const filename = basename(source) === 'process-worker.ts' ? 'worker.mjs' : basename(source).replace(/\.ts$/, '.mjs');
    if ([...emitted.values()].includes(filename)) throw new Error('FIXTURE_MODULE_NAME_COLLISION');
    emitted.set(source, filename);
    let javascript = ts.transpileModule(readFileSync(source, 'utf8'), { compilerOptions: {
      module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022,
    } }).outputText;
    javascript = javascript.replace(/from\s+(['"])(\.[^'"]+)\1/g, (_match, _quote, dependency) => {
      const target = resolve(dirname(source), dependency + '.ts');
      return "from './" + compile(target) + "'";
    });
    writeFileSync(join(buildDirectory, filename), javascript, { mode: 0o600 });
    return filename;
  };
  compile(join(directory, 'process-worker.ts'));
});
after(() => writeFileSync(join(directory, 'process-recovery-results.json'), JSON.stringify({
  mode: 'synthetic_provider_and_file_rpc_with_actual_child_process_death', postgres_validated: false,
  production_environment_modified: false, provider_network_requests: 0, runs: output,
}, null, 2) + '\n'));
const run = (folder, phase) => {
  const env = Object.fromEntries(['PATH', 'HOME', 'TMPDIR', 'LANG'].filter(key => process.env[key]).map(key => [key, process.env[key]]));
  const child = spawnSync(process.execPath, [bundle, folder, phase], { encoding: 'utf8', timeout: 10000, env });
  if (phase.startsWith('crash_')) {
    assert.equal(child.signal, 'SIGKILL', child.stderr);
    return child;
  }
  assert.equal(child.status, 0, child.stderr);
  const result = JSON.parse(child.stdout);
  assert.equal(result.networkAttempts, 0);
  return result;
};

test('SIGKILL after durable partial receipt recovers without a second fictitious submission', () => {
  const folder = mkdtempSync('/private/tmp/midas-t1-process-fixture-partial-');
  run(folder, 'crash_after_partial');
  const atCrash = JSON.parse(readFileSync(join(folder, 'ledger.json'), 'utf8'));
  const record = Object.values(atCrash.records)[0];
  assert.equal(record.state, 'submitted');
  assert.equal(record.receipt.filledQuantity, 0.005);
  assert.equal(record.receipt.providerPositionId, 'fictitious-position');
  const recovered = run(folder, 'recover');
  assert.equal(recovered.result.state, 'confirmed');
  assert.equal(recovered.result.replayed, true);
  assert.equal(recovered.provider.submissions, 1);
  assert.equal(recovered.provider.reads, 1);
  const stress = run(folder, 'replay_stress');
  assert.equal(stress.result.state, 'confirmed');
  assert.equal(stress.sample_count, 250);
  assert.equal(stress.provider.submissions, 1);
  assert.equal(stress.provider.reads, 1);
  const halted = run(folder, 'halted');
  assert.equal(halted.result.state, 'rejected');
  assert.equal(halted.result.reason, 'KILL_SWITCH_NOT_CLEAR');
  assert.equal(halted.provider.submissions, 1);
  assert.equal(halted.provider.reads, 1);
  output.push({ scenario: 'partial_receipt_then_process_death', folder, at_crash: record,
    recovered: recovered.result, provider: stress.provider, halted: halted.result,
    replay_samples: stress.sample_count, replay_median_ms: stress.median_ms, replay_p95_ms: stress.p95_ms });
});

test('SIGKILL after fictitious acceptance but before acknowledgement never resubmits an unknown order', () => {
  const folder = mkdtempSync('/private/tmp/midas-t1-process-fixture-unacknowledged-');
  run(folder, 'crash_before_receipt');
  const first = run(folder, 'recover');
  const second = run(folder, 'recover');
  assert.equal(first.result.state, 'unknown');
  assert.equal(second.result.state, 'unknown');
  assert.equal(second.result.reason, 'RECONCILIATION_UNAVAILABLE');
  assert.equal(second.provider.submissions, 1);
  assert.equal(second.provider.reads, 0);
  const record = Object.values(second.ledger.records)[0];
  assert.equal(record.providerOrderId, undefined);
  assert.equal(record.receipt, undefined);
  output.push({ scenario: 'acceptance_without_acknowledgement_then_process_death', folder,
    result: second.result, provider: second.provider,
    limitation: 'No provider identity persisted; uncertainty retained, no resubmission and no false recovery claim.' });
});
