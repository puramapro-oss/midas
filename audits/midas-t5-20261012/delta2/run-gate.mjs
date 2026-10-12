// Reproducible T5 local gate. Requires the T1-installed Node 24 dependencies.
// No provider, database, browser, build, or real order is started here.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const dir = 'audits/midas-t5-20261012/delta2';
const tests = [
  'src/lib/data/read-transport-delta.test.ts', 'src/lib/data/legacy-read-contract.test.ts', 'src/lib/data/provider-errors.test.ts',
  'src/lib/cache/single-flight.test.ts', 'src/lib/exchange/candle-contract.test.ts',
  'src/lib/exchange/binance-public.test.ts', 'src/lib/exchange/binance-public-contract.test.ts',
  'src/lib/exchange/binance-public-history.test.ts', 'src/lib/data/read-transport.test.ts',
  'src/lib/data/binance.test.ts', 'src/lib/data/binance-contract.test.ts',
  'src/lib/data/market-prices.test.ts', 'src/lib/data/no-fallback.test.ts',
  'src/lib/brokers/binance/connector.test.ts', 'src/lib/brokers/binance/ccxt-errors.test.ts',
  'src/lib/brokers/metaapi/connector.test.ts', 'src/app/api/market/market.test.ts',
];
const source = [
  'src/lib/data/provider-validation.ts', 'src/lib/data/coingecko.ts', 'src/lib/data/fear-greed.ts',
  'src/lib/data/coinmarketcap.ts', 'src/lib/data/etherscan.ts', 'src/lib/data/defillama.ts',
  'src/lib/cache/single-flight.ts', 'src/lib/exchange/candle-contract.ts', 'src/lib/exchange/binance-public.ts',
  'src/lib/data/read-transport.ts', 'src/lib/data/broker-read.ts', 'src/lib/data/mt-read-contract.ts',
  'src/lib/data/binance.ts', 'src/lib/data/market-prices.ts', 'src/lib/data/api-manager.ts', 'src/lib/data/free-crypto-news.ts',
  'src/lib/brokers/binance/connector.ts', 'src/lib/brokers/binance/ccxt-errors.ts',
  'src/lib/brokers/metaapi/connector.ts', 'src/lib/brokers/fundednext/connector.ts',
  'src/app/api/market/candles/route.ts', 'src/app/api/market/prices/route.ts', 'src/app/api/market/pairs/route.ts',
];
const commands = [
  ['tests', ['--experimental-strip-types', '--experimental-test-module-mocks', '--import', './test/register-test-loader.mjs',
    '--import', './audits/midas-t5-20261012/register-market-tests.mjs', '--test', '--test-concurrency=1', '--test-reporter=tap', ...tests]],
  ['typecheck', ['node_modules/typescript/bin/tsc', '--noEmit', '--incremental', 'false']],
  ['lint', ['node_modules/eslint/bin/eslint.js', ...source, ...tests]],
];
const sha256 = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const result = { timestamp: new Date().toISOString(), node: process.version, provider_live: false,
  build: 'NOT_RUN_HEAVY_SLOT_RESERVED_T1_T3_T7',
  framework: 'Route unit tests substitute NextResponse.json with Response.json; no Next server',
  files: Object.fromEntries([...source, ...tests, 'package.json', 'package-lock.json',
    'test/register-test-loader.mjs', `${dir}/run-gate.mjs`, 'audits/midas-t5-20261012/register-market-tests.mjs']
    .filter((file, index, all) => all.indexOf(file) === index).map(file => [file, sha256(file)])),
  checks: [] };
for (const [name, args] of commands) {
  const started = performance.now();
  const run = spawnSync(process.execPath, args, { encoding: 'utf8', env: { PATH: '/usr/bin:/bin' }, maxBuffer: 16 * 1024 * 1024 });
  const log = `${run.stdout ?? ''}${run.stderr ?? ''}${run.error ? String(run.error) : ''}`;
  writeFileSync(`${dir}/final-${name}.txt`, log);
  const counts = name === 'tests' ? Object.fromEntries(['tests','pass','fail','cancelled','skipped','todo'].map(key =>
    [key, Number(log.match(new RegExp(`# ${key} ([0-9]+)`))?.[1] ?? NaN)])) : undefined;
  result.checks.push({ name, executable: process.execPath, args, exit_code: run.status,
    duration_ms: Math.round(performance.now() - started), counts, log: `${dir}/final-${name}.txt` });
  console.log(JSON.stringify(result.checks.at(-1)));
}
writeFileSync(`${dir}/gate-results.json`, JSON.stringify(result, null, 2) + '\n');
if (result.checks.some(check => check.exit_code !== 0)) process.exitCode = 1;
