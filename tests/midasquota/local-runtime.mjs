import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { resolveNode24 } from './node24-bin.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));

export function localRuntimeEnvironment(parent = process.env, mode = 'start') {
  // Explicit allowlist: never inherit provider credentials or NODE_OPTIONS.
  const env = Object.fromEntries(['PATH', 'TMPDIR', 'TMP', 'TEMP', 'SystemRoot', 'WINDIR']
    .filter(key => parent[key] !== undefined).map(key => [key, parent[key]]));
  return {
    ...env,
    NEXT_TELEMETRY_DISABLED: '1',
    MIDAS_STAGING_HTTP: '1',
    MIDAS_LOCAL_BUILD_IPC: mode === 'build' ? '1' : mode === 'dev' ? 'dev' : '0',
    NODE_OPTIONS: `--require ${JSON.stringify(path.join(root, 'tests/midasquota/build-guard.cjs'))}`,
    SITE_URL: 'https://127.0.0.1:4612',
    // Same origin as the TLS fixture. http://127.0.0.1:4643 is mixed content from
    // this page, and WebKit reports the blocked password grant as a page error.
    // No GoTrue process. /auth/v1/user answers one non-JWT token only when this
    // flag and the loopback origin are both present. Every other auth call fails closed.
    NEXT_PUBLIC_SUPABASE_URL: 'https://127.0.0.1:4612',
    // Server verification stays on the plain loopback listener. The public
    // https://127.0.0.1:4612 certificate is only for the browser fixture.
    SUPABASE_URL: 'http://127.0.0.1:4611',
    MIDAS_E2E_ISOLATED: '1',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'local-proof-synthetic-anon-not-a-credential',
    SUPABASE_SERVICE_ROLE_KEY: 'local-proof-synthetic-service-not-a-credential',
    STRIPE_SECRET_KEY: 'sk_test_local_proof_synthetic_not_a_credential',
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: 'pk_test_local_proof_synthetic',
    UPSTASH_REDIS_REST_URL: 'https://127.0.0.1:4643',
    UPSTASH_REDIS_REST_TOKEN: 'local-proof-synthetic-not-a-credential',
    CRON_SECRET: 'local-proof-synthetic-not-a-credential',
    ENCRYPTION_KEY: '0'.repeat(64),
  };
}

export function localRuntimeArgs(args) {
  const [command, rawPort = '4611', ...extra] = args;
  if (!['build', 'dev', 'start'].includes(command) || extra.length) {
    throw new Error('Usage: local-runtime.mjs build|dev|start [loopback-port]');
  }
  if (rawPort !== '4611') {
    throw new Error('Only the T1-reserved loopback port 4611 is allowed');
  }
  return command === 'build' ? ['build'] : [command, '--hostname', '127.0.0.1', '--port', rawPort];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const node24 = resolveNode24();
  if (process.execPath !== node24.bin) {
    process.stderr.write(`MIDAS_NODE24_RELAUNCH ${node24.version} ${node24.bin}\n`);
    const relaunch = spawn(node24.bin, process.argv.slice(1), { stdio: 'inherit' });
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => relaunch.kill(signal));
    relaunch.on('exit', (code, signal) => { process.exit(code ?? (signal ? 1 : 0)); });
  } else if (Number(process.versions.node.split('.')[0]) !== 24) {
    throw new Error('Local MIDAS proof requires Node 24');
  } else {
  const args = localRuntimeArgs(process.argv.slice(2));
  const child = spawn(process.execPath, [path.join(root, 'node_modules/next/dist/bin/next'), ...args], {
    cwd: root, env: localRuntimeEnvironment(process.env, args[0]), stdio: 'inherit',
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
  child.on('error', error => { console.error(error.message); process.exitCode = 1; });
  child.on('exit', (code, signal) => { process.exitCode = code ?? (signal ? 1 : 0); });
  }
}
