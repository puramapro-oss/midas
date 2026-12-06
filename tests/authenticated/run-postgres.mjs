// T1 adapter of T8's disposable-postgres protocol; original evidence immutable.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { access, constants, mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertFreePorts } from './backend.mjs';

assert.equal(Number(process.versions.node.split('.')[0]), 24);
const root = fileURLToPath(new URL('../../', import.meta.url));
const suite = process.env.MIDAS_PG_SUITE ?? 'all';
assert.ok(suite === 'all' || suite === 'osiris', 'MIDAS_PG_SUITE must be all or osiris');

async function runOsiris() {
  if (process.platform === 'darwin') {
    console.log(JSON.stringify({ suite: 'osiris', status: 'BLOCKED_INFRA:DARWIN_SYSTEMV_PRIOR_BLOCKER', stopped: true }));
    process.exitCode = 2;
    return;
  }
  const osirisBin = process.env.MIDAS_TEST_PG_BIN_DIR ?? '/opt/homebrew/opt/postgresql@18/bin';
  const tempInput = process.env.MIDAS_TEST_TMP_ROOT ?? '/private/tmp';
  assert.ok(path.isAbsolute(osirisBin) && path.isAbsolute(tempInput));
  const tempRoot = await realpath(tempInput); const repoRoot = await realpath(root); const home = await realpath(homedir());
  assert.ok(!['/', home, repoRoot].includes(tempRoot), 'unsafe MIDAS_TEST_TMP_ROOT'); await access(tempRoot, constants.W_OK);
  for (const name of ['initdb', 'pg_ctl', 'psql']) await access(path.join(osirisBin, name), constants.X_OK);
  const osirisPort = Number(process.env.MIDAS_OSIRIS_TEST_PG_PORT ?? '5843');
  assert.ok(Number.isInteger(osirisPort) && osirisPort >= 1024 && osirisPort <= 65535); await assertFreePorts([osirisPort]);
  const osirisDirectory = await mkdtemp(path.join(tempRoot, 'midas-osiris-t07-')); const osirisData = path.join(osirisDirectory, 'data');
  const osirisEnv = { PATH: path.dirname(process.execPath) + ':/usr/bin:/bin', LC_ALL: 'C', LANG: 'C', PGUSER: 'midas_t07' };
  const osirisReport = { sha: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(), suite: 'osiris',
    command: [process.execPath, 'tests/authenticated/osiris-mode-observations.postgres.mjs'], directory: osirisDirectory,
    startedAt: new Date().toISOString(), caseCount: 0, passed: 0, failed: 0, skipped: 0, stopped: false, exitCode: null };
  let osirisRunning = false;
  const osirisRun = async (name, command, args, extra = {}) => {
    const result = spawnSync(command, args, { cwd: root, env: { ...osirisEnv, ...extra }, encoding: 'utf8', timeout: 180000, maxBuffer: 16 * 1024 * 1024 });
    await writeFile(path.join(osirisDirectory, `${name}.log`), (result.stdout ?? '') + (result.stderr ?? ''), { flag: 'wx' });
    assert.equal(result.status, 0, `${name} failed; see ${osirisDirectory}`); return result.stdout ?? '';
  };
  try {
    await osirisRun('init', path.join(osirisBin, 'initdb'), ['-D', osirisData, '--auth=trust', '--encoding=UTF8', '--locale=C', '-U', 'midas_t07']);
    await osirisRun('start', path.join(osirisBin, 'pg_ctl'), ['-D', osirisData, '-l', path.join(osirisDirectory, 'postgres.log'), '-o', `-h 127.0.0.1 -p ${osirisPort} -k ${osirisDirectory}`, '-w', 'start']); osirisRunning = true;
    await osirisRun('create-db', path.join(osirisBin, 'psql'), ['-X', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-p', String(osirisPort), '-U', 'midas_t07', '-d', 'postgres', '-c', 'CREATE DATABASE midas_osiris_t07']);
    const output = await osirisRun('osiris', process.execPath, ['tests/authenticated/osiris-mode-observations.postgres.mjs'], {
      MIDAS_OSIRIS_PSQL: path.join(osirisBin, 'psql'), MIDAS_OSIRIS_TEST_PG_PORT: String(osirisPort),
      MIDAS_OSIRIS_TEST_DATABASE: 'midas_osiris_t07', MIDAS_OSIRIS_TEST_PG_USER: 'midas_t07',
    });
    const markers = [...output.matchAll(/^T07_OSIRIS_CASES=(\d+)$/gm)]; assert.equal(markers.length, 1);
    osirisReport.caseCount = Number(markers[0][1]); assert.ok(osirisReport.caseCount >= 1);
    osirisReport.passed = osirisReport.caseCount; osirisReport.exitCode = 0;
  } catch (error) { osirisReport.failed = 1; osirisReport.exitCode = 1; osirisReport.failure = error.message; process.exitCode = 1; }
  finally {
    if (osirisRunning) {
      const stopped = spawnSync(path.join(osirisBin, 'pg_ctl'), ['-D', osirisData, '-m', 'fast', '-w', 'stop'], { cwd: root, env: osirisEnv, encoding: 'utf8' });
      osirisReport.stopped = stopped.status === 0;
    }
    osirisReport.finishedAt = new Date().toISOString();
    if (!osirisReport.stopped) { osirisReport.failed = Math.max(1, osirisReport.failed); process.exitCode = 1; }
    await writeFile(path.join(osirisDirectory, 'report.json'), JSON.stringify(osirisReport, null, 2) + '\n', { flag: 'wx' });
    console.log(JSON.stringify({ passed: osirisReport.failed === 0 && osirisReport.stopped, report: path.join(osirisDirectory, 'report.json') }));
  }
}

if (suite === 'osiris') {
  await runOsiris();
}
if (suite === 'all') {
const bin = '/opt/homebrew/opt/postgresql@18/bin';
// The authenticated browser backend owns the default 5643 reservation. The
// SQL-only runner uses the established secondary PostgreSQL port so both
// proofs remain isolated and neither process is stopped by the other.
const paperPort = 5743;
const quotaPort = 55439;
await assertFreePorts([paperPort, quotaPort]);
const directory = await mkdtemp('/private/tmp/midasquota-t1-final-');
const data = path.join(directory, 'data');
const env = { PATH: path.dirname(process.execPath) + ':/usr/bin:/bin', LC_ALL: 'C', LANG: 'C', PGUSER: 'matissdornier' };
const report = { sha: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(), directory, steps: [], stopped: false };
let running = false;
async function run(name, command, args, extra = {}, input) {
  const startedAt = new Date().toISOString();
  const result = spawnSync(command, args, { cwd: root, env: { ...env, ...extra }, input, encoding: 'utf8', timeout: 180000, maxBuffer: 16 * 1024 * 1024 });
  await writeFile(path.join(directory, name + '.log'), (result.stdout ?? '') + (result.stderr ?? ''), { flag: 'wx' });
  report.steps.push({ name, startedAt, command: [command, ...args], exitCode: result.status, error: result.error?.message ?? null });
  console.log(name, result.status);
  assert.equal(result.status, 0, name + ' failed; see ' + directory);
}
const sql = (name, port, database, input) => run(name, path.join(bin, 'psql'), ['-X', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-p', String(port), '-d', database, '-At'], {}, input);
async function start(port) {
  await run('start-' + port, path.join(bin, 'pg_ctl'), ['-D', data, '-l', path.join(directory, port + '.log'), '-o', `-h 127.0.0.1 -p ${port} -k ${directory}`, '-w', 'start']);
  running = true;
}
async function stop(name) {
  if (!running) return;
  await run(name, path.join(bin, 'pg_ctl'), ['-D', data, '-m', 'fast', '-w', 'stop']);
  running = false;
}
try {
  await run('init', path.join(bin, 'initdb'), ['-D', data, '--auth=trust', '--encoding=UTF8', '--locale=C', '-U', 'matissdornier']);
  await start(paperPort);
  await sql('create-paper', paperPort, 'postgres', 'CREATE DATABASE midas_ci;');
  await run('paper', process.execPath, ['--test', 'tests/paper/postgres.integration.mjs'], {
    TEST_DATABASE_URL: `postgresql://matissdornier@127.0.0.1:${paperPort}/midas_ci`, MIDAS_TEST_DATABASE_IS_DISPOSABLE: 'true',
  });
  await stop('stop-paper');
  await start(quotaPort);
  await run('quota', process.execPath, ['--experimental-test-module-mocks', '--test', 'tests/midasquota/atomic-quota.test.mjs'], { MIDAS_TEST_PG_SOCKET: directory });
  await sql('create-daily', quotaPort, 'postgres', 'CREATE DATABASE midas_daily_t1;');
  await sql('schema-daily', quotaPort, 'midas_daily_t1', `CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY, raw_user_meta_data jsonb DEFAULT '{}');
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
 'SELECT nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
CREATE PUBLICATION supabase_realtime;
` + await readFile(path.join(root, 'supabase/migrations/001_initial_schema.sql'), 'utf8') + "\nINSERT INTO auth.users(id) VALUES ('4560c612-82f2-40cd-8f5f-36c936d4a340');");
  await run('daily', process.execPath, ['--experimental-test-module-mocks', '--import', './test/register-test-loader.mjs', '--test', 'src/app/api/cron/daily-report/route.schema.test.ts'], { PG_TEST_DSN: `postgresql://matissdornier@127.0.0.1:${quotaPort}/midas_daily_t1` });
  report.passed = true;
} catch (error) { report.passed = false; report.failure = error.message; process.exitCode = 1; }
finally {
  await stop('stop-final'); report.stopped = !running;
  await writeFile(path.join(directory, 'report.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ passed: report.passed, report: path.join(directory, 'report.json') }));
}
}
