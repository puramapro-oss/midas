const PUBLIC_URL_VARIABLES = ['AUTH_URL', 'NEXTAUTH_URL', 'SITE_URL', 'NEXT_PUBLIC_SITE_URL', 'NEXT_PUBLIC_APP_URL'] as const;

/** Browser cookie mutations require the application's exact origin, including sibling subdomains. */
export function isAllowedApiMutation(request: Request): boolean {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return true;
  const origin = request.headers.get('origin');
  if (request.headers.get('sec-fetch-site') === 'cross-site') return false;
  // Signed server-to-server transports have no browser cookies or Origin.
  // Their own signature/authentication checks remain mandatory in the handler.
  if (origin === null) return !request.headers.has('cookie');
  try {
    const supplied = new URL(origin);
    if (supplied.origin !== origin) return false;
    const configured = PUBLIC_URL_VARIABLES.map(name => process.env[name]?.trim()).find(Boolean);
    const target = new URL(configured ?? request.url);
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(target.hostname);
    if (target.username || target.password || (target.protocol !== 'https:' && !(loopback && target.protocol === 'http:'))) return false;
    return supplied.origin === target.origin;
  } catch {
    return false;
  }
}
