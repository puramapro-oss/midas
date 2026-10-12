// Node24, deterministic local T4 gate; dependency/provider boundaries in EVIDENCE.md.
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const pure = ['backtest-engine', 'backtest-position-capital', 'backtest-position-opening', 'backtest-position-closing', 'backtest-stats',
  'backtest-causality', 'backtest-ratios', 'recorded-performance', 'recorded-report'];
const handlers = ['recorded-routes', 'recorded-crons', 'backtest-api'];
const results = [];
for (const [name, files, loaders] of [
  ['pure', pure, ['--experimental-test-module-mocks', '--import', './test/register-test-loader.mjs']],
  ['handlers', handlers, []],
]) {
  const args = ['--experimental-strip-types', ...loaders, '--test', ...files.map(f => `src/lib/trading/${f}.test.ts`)];
  const run = spawnSync(process.execPath, args, { encoding: 'utf8' });
  writeFileSync(new URL(`./tests-final-${name}.txt`, import.meta.url), `${process.execPath} ${args.join(' ')}\n${run.stdout}\n${run.stderr}\nEXIT=${run.status}\n`);
  results.push({ name, command: [process.execPath, ...args], exit: run.status, signal: run.signal });
  if (run.status !== 0) process.exitCode = 1;
}
writeFileSync(new URL('./tests-final.json', import.meta.url), JSON.stringify({ runtime: process.version, results }, null, 2) + '\n');
console.log(JSON.stringify(results.map(({ name, exit, signal }) => ({ name, exit, signal }))));
