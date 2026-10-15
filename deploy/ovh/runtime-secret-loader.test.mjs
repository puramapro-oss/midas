import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { loadProviderEnvironment, parseAllowedProviderEnvironment } from './runtime-secret-loader.mjs';

test('only allowlisted provider variables are parsed without logging values', () => {
  const parsed = parseAllowedProviderEnvironment([
    'METAAPI_TOKEN="provider-token"',
    'KRAKEN_API_KEY=kraken-key',
    'SUPABASE_SERVICE_ROLE_KEY=must-not-load',
    'LIVE_TRADING_ENABLED=true',
    'MALFORMED',
  ].join('\n'));
  assert.deepEqual(parsed, {
    METAAPI_TOKEN: 'provider-token',
    KRAKEN_API_KEY: 'kraken-key',
  });
});

test('mounted provider secrets do not overwrite explicit container variables', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'midas-provider-secret-'));
  try {
    const path = join(directory, 'provider.env');
    await writeFile(path, 'METAAPI_REGION=london\nKRAKEN_API_SECRET=secret\n', { mode: 0o600 });
    const environment = { METAAPI_REGION: 'explicit-region' };
    const loaded = await loadProviderEnvironment(path, environment);
    assert.deepEqual(loaded, ['KRAKEN_API_SECRET']);
    assert.deepEqual(environment, {
      METAAPI_REGION: 'explicit-region',
      KRAKEN_API_SECRET: 'secret',
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
