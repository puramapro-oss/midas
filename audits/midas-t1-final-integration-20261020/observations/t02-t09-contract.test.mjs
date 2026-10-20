import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const output = resolve('audits/midas-t1-final-integration-20261020/observations');
const t02 = '/Users/matissdornier/purama/midas/.worktrees/midas-t02-osiris-global-20261020';
const t09 = '/Users/matissdornier/purama-worktrees/t09-osiris-midas-20261020';
const t02Sha = '3b48348cca8daf0137448fe46415851cce89661f';
const t09Sha = '9438a7e1443edd67528f57497136778516793493';
const schemaPath = 'audits/t09-osiris-midas-20261020/continuation-20261020/global-source.schema.json';
const pins = [];
for (const [repo, sha, paths] of [
  [t02, t02Sha, ['src/lib/osiris/global-observation.ts', 'src/lib/osiris/global-observation-contract.ts',
    'src/lib/osiris/observation-revisions.ts',
    'src/lib/data/read-transport.ts']],
  [t09, t09Sha, [schemaPath]],
]) for (const path of paths) {
  const expected = execFileSync('git', ['-C', repo, 'show', `${sha}:${path}`]);
  assert.deepEqual(readFileSync(resolve(repo, path)), expected);
  pins.push({ repo, sha, path, sha256: createHash('sha256').update(expected).digest('hex') });
}
writeFileSync(resolve(output, 't02-t09-source-pins.json'), JSON.stringify(pins, null, 2) + '\n');
const require = createRequire(resolve('package.json'));
const Ajv = require('ajv');
const ajv = new Ajv({ allErrors: true, coerceTypes: false, useDefaults: false, removeAdditional: false, jsonPointers: true });
const schema = JSON.parse(readFileSync(resolve(t09, schemaPath), 'utf8'));
const validate = ajv.compile(schema);
const { createGlobalObservationRuntime } = await import(pathToFileURL(resolve(t02, 'src/lib/osiris/global-observation.ts')));
globalThis.fetch = () => { throw new Error('NETWORK_FORBIDDEN_IN_T1_CONTRACT_QUALIFICATION'); };
const now = Date.parse('2026-10-20T18:00:00.000Z');
const cases = [
  ['noaa-alerts', { features: [{ id: 'fixture-alert', properties: {
    id: 'https://api.weather.gov/alerts/fixture-alert', event: 'Storm', headline: 'Isolated fixture',
    sent: '2026-10-20T17:00:00.000Z', onset: '2026-10-20T17:00:00.000Z',
    expires: '2026-10-20T19:00:00.000Z', description: 'Contract fixture only',
  }, geometry: null }] }],
  ['openalex-works-catalog', { results: [{ id: 'https://openalex.org/W123', doi: 'https://doi.org/10.1234/fixture',
    display_name: 'Isolated article fixture', publication_date: '2026-10-01', updated_date: '2026-10-20T17:00:00.000Z',
    type: 'article', primary_location: { license: 'cc-by' } }] }],
];

for (const [source, body] of cases) test(`CONTRACT T02 ${source} output accepted by delivered T09 profile`, async () => {
  const observe = createGlobalObservationRuntime({ now: () => now, reader: async () => ({
    state: 'confirmed', phases: ['sent', 'accepted', 'confirmed'], status: 200, body,
    attempts: 1, started_at: now, completed_at: now,
  }) });
  const actual = await observe(source);
  assert.equal(actual.status, 'live', 'Fixture normalization itself must succeed');
  assert.equal(actual.events.length, 1);
  const accepted = validate(actual);
  const report = { source, status: accepted ? 'PASS' : 'BLOCKED_SCHEMA_MISMATCH',
    providerUsed: false, t02: t02Sha, t09: t09Sha,
    diagnostics: validate.errors ? structuredClone(validate.errors) : [] };
  writeFileSync(resolve(output, `t09-${source}-compatibility.json`), JSON.stringify(report, null, 2) + '\n');
  assert.equal(accepted, true, `Delivered profile rejects actual T02 output: ${JSON.stringify(report.diagnostics)}`);
});
