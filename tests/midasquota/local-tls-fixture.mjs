import { execFileSync } from 'node:child_process';
import { createHash, createPublicKey, X509Certificate } from 'node:crypto';

// Ephemeral test material only: inherited in memory by Playwright's own child,
// never persisted in config/report files, and excluded from the Next environment.
export function localTlsFixture(environment = process.env) {
  try {
    let value = environment.MIDAS_SYNTHETIC_TLS_FIXTURE;
    if (!value) {
      const pem = execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes',
        '-keyout', '/dev/stdout', '-out', '/dev/stdout', '-days', '1', '-subj', '/CN=127.0.0.1',
        '-config', '/dev/stdin', '-extensions', 'local_test'],
      { encoding: 'utf8', input: '[req]\ndistinguished_name=dn\n[dn]\n[local_test]\nsubjectAltName=IP:127.0.0.1\nbasicConstraints=critical,CA:TRUE\n',
        env: { PATH: environment.PATH ?? '/usr/bin:/bin' }, stdio: ['pipe', 'pipe', 'pipe'] });
      value = JSON.stringify({
        key: pem.match(/-----BEGIN (?:RSA )?PRIVATE KEY-----[\s\S]+?-----END (?:RSA )?PRIVATE KEY-----/)?.[0],
        cert: pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/)?.[0],
      });
      environment.MIDAS_SYNTHETIC_TLS_FIXTURE = value;
    }
    const { key, cert } = JSON.parse(value);
    if (typeof key !== 'string' || typeof cert !== 'string') throw new Error();
    const certificate = new X509Certificate(cert);
    const publicKey = certificate.publicKey.export({ type: 'spki', format: 'der' });
    const fromPrivateKey = createPublicKey(key).export({ type: 'spki', format: 'der' });
    if (!publicKey.equals(fromPrivateKey) || certificate.subject !== 'CN=127.0.0.1' ||
      Date.parse(certificate.validTo) < Date.now()) throw new Error();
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
