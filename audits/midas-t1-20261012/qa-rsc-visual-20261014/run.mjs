// Bounded public production RSC regression. Native Auth is independently T8-owned.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../../', import.meta.url));
const output = fileURLToPath(new URL('./', import.meta.url));
const env = { PATH: fileURLToPath(new URL('.', 'file://' + process.execPath)) + ':/usr/bin:/bin', NEXT_TELEMETRY_DISABLED: '1',
  PLAYWRIGHT_BROWSERS_PATH: '/private/tmp/midas-t1-node24-20261012.NRxe8k/playwright-browsers' };
const stamp = new Date().toISOString().replaceAll(/[:.]/g, '-');
env.PLAYWRIGHT_JSON_OUTPUT_FILE = output + stamp + '-public-links-results.json';
const args = ['node_modules/@playwright/test/cli.js', 'test', 'e2e/auth-links-rsc.spec.ts', '--reporter=list,json'];
const paths = spawnSync('/usr/bin/git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: root, env, encoding: 'utf8' }).stdout.split('\0');
const hash = value => createHash('sha256').update(value).digest('hex');
const inputs = Object.fromEntries([...new Set(paths)].filter(file => file && !file.split('/').some(part => part.startsWith('.env')) &&
  (/^(src|tests|test|e2e|public|scripts|supabase|migrations)\//.test(file) || /^(package(-lock)?\.json|.*\.config\.[cm]?[jt]s|tsconfig\.json)$/.test(file)))
  .sort().map(file => [file, hash(readFileSync(root + file))]));
const run = spawnSync(process.execPath, args, { cwd: root, env, encoding: 'utf8', timeout: 180_000, maxBuffer: 8 * 1024 * 1024 });
writeFileSync(output + stamp + '-public-links.log', (run.stdout ?? '') + '\nSTDERR\n' + (run.stderr ?? ''), { flag: 'wx' });
writeFileSync(output + stamp + '-public-links.json', JSON.stringify({ startedAt: stamp, finishedAt: new Date().toISOString(),
  command: [process.execPath, ...args], status: run.status, error: run.error?.message ?? null,
  head: spawnSync('/usr/bin/git', ['rev-parse', 'HEAD'], { cwd: root, env, encoding: 'utf8' }).stdout.trim(),
  scope: 'PRECOMMIT_PUBLIC_AUTH_LINKS_ONLY_NOT_NATIVE_AUTH', inputs, digest: hash(JSON.stringify(inputs)),
  installedLockSha256: hash(readFileSync(root + 'node_modules/.package-lock.json')) }, null, 2) + '\n', { flag: 'wx' });
process.stdout.write(JSON.stringify({ status: run.status, evidence: stamp + '-public-links' }) + '\n' + (run.stdout ?? '').slice(-1800));
process.stderr.write((run.stderr ?? '').slice(-1200));
process.exitCode = run.status ?? 1;
