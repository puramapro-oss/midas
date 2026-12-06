// TLS terminator for the production E2E server. CSP and application headers
// pass through unchanged; no remote target or user credential is accepted.
import { spawn } from 'node:child_process';
import http from 'node:http';
import https from 'node:https';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { localRuntimeEnvironment } from './local-runtime.mjs';
import { localChildReadiness } from './local-https-readiness.mjs';
import { localRedirectHeaders, localTlsFixture } from './local-tls-fixture.mjs';
import { relaunchIfNotNode24 } from './node24-bin.mjs';

if (relaunchIfNotNode24()) {
  // The parent stays a signal forwarder. The Node 24 child owns the ports.
} else {
await startLocalHttps();
}

async function startLocalHttps() {
if (Number(process.versions.node.split('.')[0]) !== 24) throw new Error('Local HTTPS proof requires Node 24');
const root = fileURLToPath(new URL('../../', import.meta.url));
const { key, cert } = localTlsFixture();

let readiness;
const server = https.createServer({ key, cert }, (request, response) => {
  if (request.headers.host !== '127.0.0.1:4612' || !request.url?.startsWith('/') || request.url.startsWith('//')) {
    response.writeHead(400).end(); return;
  }
  if (!readiness?.isReady()) { response.writeHead(503).end(); return; }
  const upstream = http.request({ hostname: '127.0.0.1', port: 4611, method: request.method,
    path: request.url, headers: { ...request.headers, 'x-forwarded-proto': 'https', 'x-forwarded-host': '127.0.0.1:4612' } }, result => {
    response.writeHead(result.statusCode ?? 502, localRedirectHeaders(result.headers));
    result.pipe(response);
  });
  upstream.on('error', () => { if (!response.headersSent) response.writeHead(502); response.end(); });
  request.on('aborted', () => upstream.destroy());
  request.pipe(upstream);
});
// Bind the reserved TLS port before creating a child; EADDRINUSE fails closed.
server.listen(4612, '127.0.0.1');
await once(server, 'listening');
const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', '4611'],
  { cwd: root, env: localRuntimeEnvironment(), stdio: ['ignore', 'pipe', 'inherit'] });
readiness = localChildReadiness(child);
child.stdout.pipe(process.stdout);
let stopping = false;
function stop(signal = 'SIGTERM') {
  if (stopping) return;
  stopping = true;
  readiness.revoke();
  server.close();
  server.closeAllConnections();
  child.kill(signal);
}
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => stop(signal));
child.on('error', () => { process.exitCode = 1; stop(); });
child.on('exit', code => {
  if (!stopping) process.exitCode = code ?? 1;
  server.close(); server.closeAllConnections();
});
}
