import { execFileSync } from 'node:child_process';
import { createHash, createPublicKey, X509Certificate } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Ephemeral test material only: inherited in memory by Playwright's own child,
// never persisted in config/report files, and excluded from the Next environment.
export function localTlsFixture(environment = process.env) {
  try {
    let value = environment.MIDAS_SYNTHETIC_TLS_FIXTURE;
    if (!value) {
      const directory = mkdtempSync(join(tmpdir(), 'midas-local-tls-'));
      const keyPath = join(directory, 'key.pem');
      const certPath = join(directory, 'cert.pem');
      try {
        // Keep the system OpenSSL config. Ubuntu OpenSSL 3.0 does not load the
        // default provider when -config replaces it, and /dev/stdin is not a
        // seekable config file there. -addext adds only the loopback identity.
        execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes',
          '-keyout', keyPath, '-out', certPath, '-days', '1', '-subj', '/CN=127.0.0.1',
          '-addext', 'subjectAltName=IP:127.0.0.1',
          '-addext', 'basicConstraints=critical,CA:TRUE'],
        { encoding: 'utf8', env: { PATH: environment.PATH ?? '/usr/bin:/bin' }, stdio: ['ignore', 'pipe', 'pipe'] });
        value = JSON.stringify({ key: readFileSync(keyPath, 'utf8'), cert: readFileSync(certPath, 'utf8') });
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
      environment.MIDAS_SYNTHETIC_TLS_FIXTURE = value;
    }
    const { key, cert } = JSON.parse(value);
    if (typeof key !== 'string' || typeof cert !== 'string') throw new Error();
    const certificate = new X509Certificate(cert);
    const publicKey = certificate.publicKey.export({ type: 'spki', format: 'der' });
    const fromPrivateKey = createPublicKey(key).export({ type: 'spki', format: 'der' });
    const expiry = certificate.validToDate instanceof Date
      ? certificate.validToDate.getTime()
      : Date.parse(certificate.validTo);
    if (!publicKey.equals(fromPrivateKey) || certificate.subject !== 'CN=127.0.0.1' ||
      certificate.checkIP('127.0.0.1') !== '127.0.0.1' || !(expiry > Date.now())) throw new Error();
    return { key, cert, spki: createHash('sha256').update(publicKey).digest('base64') };
    // Deliberately generic errors: never include the ephemeral material in logs.
  } catch { throw new Error('Invalid synthetic local TLS fixture'); }
}

// Next normalizes loopback to localhost and constructs request.url with the
// internal server port. Translate that one upstream origin like a TLS proxy;
// never conceal an external, relative, malformed or credential-bearing redirect.
export function localRedirectHeaders(headers) {
  if (typeof headers.location !== 'string') return headers;
  try {
    const url = new URL(headers.location);
    if (url.origin !== 'https://localhost:4611' || url.username || url.password) return headers;
    url.hostname = '127.0.0.1';
    url.port = '4612';
    return { ...headers, location: url.href };
  } catch { return headers; }
}
