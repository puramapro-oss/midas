// Disposable Auth diagnostics: retain only ordinal correlations, never tokens.
export function authObserver() {
  const labels = new Map();
  const events = [];
  const label = token => {
    if (typeof token !== 'string' || !token) return null;
    if (!labels.has(token)) labels.set(token, `local-token-${labels.size + 1}`);
    return labels.get(token);
  };
  const cookies = value => {
    try {
      const parts = String(value ?? '').split(/;\s*/).map(part => part.split(/=(.*)/s))
        .filter(([name]) => /auth-token(?:\.\d+)?$/.test(name)).sort(([a], [b]) => a.localeCompare(b));
      const packed = parts.map(([, value]) => decodeURIComponent(value ?? '')).join('');
      if (!packed.startsWith('base64-')) return null;
      const session = JSON.parse(Buffer.from(packed.slice(7), 'base64url'));
      return { refresh: label(session.refresh_token), expiresAt: session.expires_at };
    } catch { return { invalidCookie: true }; }
  };
  return {
    events,
    request(request) {
      const path = new URL(request.url, 'http://127.0.0.1').pathname;
      const row = { path, method: request.method, at: new Date().toISOString(),
        caller: /^(?:node|undici)$/i.test(request.headers['user-agent'] ?? '') ? 'server' : 'browser', cookie: cookies(request.headers.cookie) };
      const auth = path === '/auth/v1/token';
      if (auth || path.startsWith('/api/')) events.push(row);
      if (auth) {
        const chunks = [];
        request.on('data', chunk => chunks.push(chunk));
        request.on('end', () => { try { row.refreshInput = label(JSON.parse(Buffer.concat(chunks)).refresh_token); } catch { row.invalidBody = true; } });
      }
      return result => {
        row.responseAt = new Date().toISOString(); row.status = result.statusCode;
        if (result.headers['set-cookie']) row.setCookie = cookies(result.headers['set-cookie'].map(line => line.split(';')[0]).join('; '));
        if (auth) {
          const chunks = [];
          result.on('data', chunk => chunks.push(chunk));
          result.on('end', () => { try { const body = JSON.parse(Buffer.concat(chunks)); row.refreshOutput = label(body.refresh_token); row.errorCode = body.error_code ?? body.code ?? null; } catch { row.invalidResponse = true; } });
        }
      };
    },
  };
}
