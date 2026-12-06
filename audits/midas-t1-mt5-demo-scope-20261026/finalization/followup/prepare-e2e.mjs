// Read-only readiness inventory. Never launches initdb, browsers, servers or
// builds, never installs/downloads, reads .env, or claims E2E from file presence.
import { access, readFile, stat, statfs } from 'node:fs/promises';
import { constants } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const bundle = '/private/tmp/midas-t1-auth-20261013.DRRYpD';
const valkey = '/private/tmp/midas-t1-valkey-20261013.0pGK2c/valkey-8.1.10/src';
const pinned = [
  ['authArchive', bundle + '/auth-v2.197.0-darwin-arm64.tar.gz', '3fb7998e7061e2c14f3f9555b1d94d447358c965395728e0d81eac82e0e5868b'],
  ['authBinary', bundle + '/auth', '54a5afe7997bd16ab5244ab12c02905048b270a8f76eebf95739a6d364ffe01f'],
];
const files = [
  ['postgres', '/opt/homebrew/opt/postgresql@18/bin/initdb'],
  ['postgrest', '/opt/homebrew/bin/postgrest'],
  ['valkeyServer', valkey + '/valkey-server'], ['valkeyCli', valkey + '/valkey-cli'],
  ['chrome', '/Users/matissdornier/Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell'],
  ['webkit', '/private/tmp/midas-t01-playwright-1.62.1/webkit-2336/pw_run.sh'],
];
const checks = [];
for (const [name, path, expected] of pinned) {
  try {
    const meta = await stat(path);
    if (!meta.isFile() || meta.size > 100 * 1024 * 1024) throw new Error('UNSAFE_SIZE_OR_KIND');
    const actual = createHash('sha256').update(await readFile(path)).digest('hex');
    checks.push({ name, path, expected, actual, status: expected === actual ? 'PIN_MATCH' : 'HASH_MISMATCH' });
  } catch (error) { checks.push({ name, path, expected, status: error.code === 'ENOENT' ? 'MISSING' : 'UNREADABLE_OR_UNSAFE' }); }
}
for (const [name, path] of files) {
  try { await access(path, constants.X_OK); checks.push({ name, path, status: 'PRESENT_NOT_RUNTIME_QUALIFIED' }); }
  catch { checks.push({ name, path, status: 'MISSING_OR_NOT_EXECUTABLE' }); }
}
const disk = await statfs(root);
const availableBytes = disk.bavail * disk.bsize;
const history = [];
for (const [file, key] of [['local-postgres-prerequisite.json', 'exit'], ['webkit-readiness.json', 'status'], ['browser-independent.json', 'passed']]) {
  const receipt = JSON.parse(await readFile(new URL('../' + file, import.meta.url), 'utf8'));
  history.push({ file, result: receipt[key], inherited: true, rerun: false });
}
const q = value => "'" + value.replaceAll("'", "'\\''") + "'";
const command = 'cd ' + q(root) + ' && env -i PATH=' + q(process.execPath.slice(0, process.execPath.lastIndexOf('/')) + ':/opt/homebrew/bin:/usr/bin:/bin') +
  ' TMPDIR=/private/tmp NEXT_TELEMETRY_DISABLED=1 MIDAS_AUTH_DIRECTORY=' + q(bundle) + ' MIDAS_VALKEY_DIRECTORY=' + q(valkey) +
  ' ' + q(process.execPath) + ' --import ./audits/midas-t1-mt5-demo-scope-20261026/finalization/modes-browser-loader.mjs tests/authenticated/run-local.mjs';
process.stdout.write(JSON.stringify({ checkedAt: new Date().toISOString(), node: process.version, baseSha: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  status: 'BLOCKED_NOT_EXECUTED', e2ePassed: false, checks, availableBytes, buildNotStarted: true, history,
  prerequisites: ['restore pinned Auth and Valkey bundles under T01 ownership', 'infrastructure: isolated native PostgreSQL without foreign SysV cleanup',
    'authorized browser-capable host (existing Chrome/WebKit failed before assertions)', 'capacity and exclusive T01 test ports 4611,4612,4643,4644,4645,5643,5644 before build'],
  commandAfterPrerequisites: command, productionWrites: 0, brokerRequests: 0, serverOrBrowserProcessesLaunched: 0 }, null, 2) + '\n');
process.exitCode = 2;
